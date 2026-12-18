-- =====================================================================
-- Année scolaire / académique : l'établissement fixe la date de fin, les cartes expirent ce jour-là.
-- À la nouvelle année, le compte, les membres, les classes et l'historique sont conservés :
-- de nouvelles cartes (nouveaux QR) sont générées et les anciennes sont refusées avec un message clair.
-- =====================================================================

alter table public.organizations add column academic_year_end date;

-- Anciennes cartes (jetons QR retirés à chaque changement d'année)
create table public.retired_cards (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  qr_token text not null,
  academic_year text,
  retired_at timestamptz not null default now()
);
create index on public.retired_cards (org_id, qr_token);
alter table public.retired_cards enable row level security;
-- Aucun accès direct (jetons secrets) : uniquement via record_scan

-- Le journal d'activité ignore la régénération en masse des cartes (une seule ligne de synthèse est écrite)
create or replace function public.tg_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_org uuid;
begin
  if tg_table_name = 'people' and current_setting('sp.bulk_cards', true) = 'on' then return coalesce(new, old); end if;
  v_row := to_jsonb(coalesce(new, old));
  v_org := case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid else (v_row ->> 'org_id')::uuid end;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (
    v_org, auth.uid(), lower(tg_op), tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id'),
    case when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old) - 'qr_token', 'after', to_jsonb(new) - 'qr_token')
         else v_row - 'qr_token' end
  );
  return coalesce(new, old);
end;
$$;

-- Démarrer une nouvelle année : nouvelle période, nouvelles cartes pour tous les membres
create or replace function public.start_new_academic_year(p_org uuid, p_year text, p_end date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org public.organizations;
  v_cards int;
begin
  if not public.has_org_role(p_org, array['org_admin', 'director']::public.app_role[]) then
    raise exception 'Réservé à l''administrateur ou au directeur' using errcode = '42501';
  end if;
  select * into v_org from public.organizations where id = p_org for update;
  if v_org.type = 'company' then raise exception 'Les entreprises n''ont pas d''année scolaire' using errcode = '22023'; end if;
  if p_year !~ '^\d{4}-\d{4}$' or split_part(p_year, '-', 2)::int <> split_part(p_year, '-', 1)::int + 1 then
    raise exception 'Année au format 2027-2028 (deux années qui se suivent)' using errcode = '22023';
  end if;
  if p_year = v_org.academic_year then raise exception 'L''année % est déjà l''année en cours', p_year using errcode = '22023'; end if;
  if p_end is null or p_end <= (now() at time zone v_org.timezone)::date or p_end > (now() at time zone v_org.timezone)::date + 550 then
    raise exception 'Date de fin invalide : elle doit être dans le futur (moins de 18 mois)' using errcode = '22023';
  end if;

  -- Les cartes actuelles deviennent d'anciennes cartes, puis chaque membre reçoit un nouveau QR
  insert into public.retired_cards (org_id, person_id, qr_token, academic_year)
  select org_id, id, qr_token, v_org.academic_year from public.people where org_id = p_org;
  perform set_config('sp.bulk_cards', 'on', true);
  update public.people set qr_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
   where org_id = p_org;
  get diagnostics v_cards = row_count;
  perform set_config('sp.bulk_cards', 'off', true);

  update public.organizations set academic_year = p_year, academic_year_end = p_end where id = p_org;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (p_org, auth.uid(), 'new_academic_year', 'organizations', p_org::text,
    jsonb_build_object('previous_year', v_org.academic_year, 'year', p_year, 'end', p_end, 'cards', v_cards));
  return jsonb_build_object('year', p_year, 'end', p_end, 'cards', v_cards);
end;
$$;
revoke execute on function public.start_new_academic_year(uuid, text, date) from public, anon;
grant execute on function public.start_new_academic_year(uuid, text, date) to authenticated;

-- La date de fin est fixée par l'administrateur / le directeur (Paramètres) : modifiable par la mise à jour habituelle (RLS org_update)

create or replace function public.record_scan(
  p_org uuid, p_value text, p_method public.scan_method default 'qr', p_device text default null,
  p_at timestamptz default null, p_client_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org public.organizations%rowtype;
  v_person public.people%rowtype;
  v_now timestamptz := now();
  v_local timestamp;
  v_day date;
  v_dow int;
  v_sched public.schedules%rowtype;
  v_start time; v_end time; v_tol int;
  v_att public.attendance%rowtype;
  v_late int := 0;
  v_result text;
  v_value text := trim(coalesce(p_value, ''));
  v_unit_chain uuid[];
  v_offline boolean := p_at is not null;
  v_retired_year text;
  v_retired_person uuid;
begin
  if not public.has_org_role(p_org, array['org_admin', 'director', 'hr_manager', 'teacher', 'professor', 'supervisor']::public.app_role[]) then
    raise exception 'Vous n''êtes pas autorisé à enregistrer des présences pour cet établissement' using errcode = '42501';
  end if;
  if p_method not in ('qr', 'matricule', 'badge') then raise exception 'Méthode invalide'; end if;

  -- Pointage hors-ligne : chaque scan porte un identifiant unique (renvoi sans double comptage)
  if p_client_id is not null then
    select result into v_result from public.scan_events where client_id = p_client_id and org_id = p_org;
    if found then
      return jsonb_build_object('ok', v_result in ('check_in', 'check_out', 'return'), 'result', 'already_synced', 'synced_result', v_result,
        'message', 'Pointage hors-ligne déjà synchronisé');
    end if;
  end if;
  -- … et son heure réelle, bornée pour éviter les antidatages
  if v_offline then
    if p_at > now() + interval '5 minutes' then
      raise exception 'Heure de pointage dans le futur : vérifiez l''horloge de l''appareil' using errcode = '22023';
    end if;
    if p_at < now() - interval '72 hours' then
      raise exception 'Pointage hors-ligne de plus de 72 h : à saisir manuellement dans le tableau des présences' using errcode = '22023';
    end if;
    v_now := least(p_at, now());
  end if;

  select * into v_org from public.organizations where id = p_org;
  if v_org.subscription_status = 'canceled' then
    raise exception 'Abonnement résilié : le pointage est suspendu. Contactez SMART PRESENCE.' using errcode = 'P0001';
  end if;

  -- Les QR codes portent le préfixe SP1: suivi du jeton secret (non devinable)
  if p_method = 'qr' then
    if v_value like 'SP1:%' then v_value := substr(v_value, 5); end if;
    select * into v_person from public.people where org_id = p_org and qr_token = v_value;
  elsif p_method = 'matricule' then
    select * into v_person from public.people where org_id = p_org and upper(matricule) = upper(v_value);
  else
    select * into v_person from public.people where org_id = p_org and badge_code = v_value;
  end if;

  if v_person.id is null then
    -- Ancienne carte d'une année scolaire terminée : message explicite
    if p_method = 'qr' then
      select r.academic_year, r.person_id into v_retired_year, v_retired_person
        from public.retired_cards r
       where r.org_id = p_org and r.qr_token = v_value order by r.retired_at desc limit 1;
      if v_retired_person is not null then select * into v_person from public.people where id = v_retired_person; end if;
      if v_person.id is not null then
        insert into public.scan_events (org_id, person_id, scanned_value, method, result, scanned_by, device_info, created_at, offline, client_id)
        values (p_org, v_person.id, left(v_value, 120), p_method, 'expired_card', auth.uid(), p_device, v_now, v_offline, p_client_id);
        return jsonb_build_object('ok', false, 'result', 'expired_card',
          'message', 'Ancienne carte' || coalesce(' (année ' || v_retired_year || ')', '') || ' : elle a expiré. Utilisez la nouvelle carte.',
          'person', jsonb_build_object('id', v_person.id, 'name', v_person.last_name || ' ' || coalesce(v_person.middle_name || ' ', '') || v_person.first_name));
      end if;
    end if;
    insert into public.scan_events (org_id, scanned_value, method, result, scanned_by, device_info, created_at, offline, client_id)
    values (p_org, left(v_value, 120), p_method, 'unknown', auth.uid(), p_device, v_now, v_offline, p_client_id);
    return jsonb_build_object('ok', false, 'result', 'unknown', 'message', 'Carte ou identifiant inconnu');
  end if;

  if not v_person.active then
    insert into public.scan_events (org_id, person_id, scanned_value, method, result, scanned_by, device_info, created_at, offline, client_id)
    values (p_org, v_person.id, left(v_value, 120), p_method, 'inactive', auth.uid(), p_device, v_now, v_offline, p_client_id);
    return jsonb_build_object('ok', false, 'result', 'inactive', 'message', 'Membre désactivé ou archivé',
      'person', jsonb_build_object('id', v_person.id, 'name', v_person.last_name || ' ' || coalesce(v_person.middle_name || ' ', '') || v_person.first_name));
  end if;

  v_local := v_now at time zone v_org.timezone;
  v_day := v_local::date;
  v_dow := extract(isodow from v_local)::int;

  -- Fin de l'année scolaire / académique fixée par l'établissement : les cartes ont expiré
  if v_org.type <> 'company' and v_org.academic_year_end is not null and v_day > v_org.academic_year_end then
    insert into public.scan_events (org_id, person_id, scanned_value, method, result, scanned_by, device_info, created_at, offline, client_id)
    values (p_org, v_person.id, left(v_value, 120), p_method, 'expired', auth.uid(), p_device, v_now, v_offline, p_client_id);
    return jsonb_build_object('ok', false, 'result', 'expired',
      'message', 'Année ' || coalesce(v_org.academic_year || ' ', '') || 'terminée le ' || to_char(v_org.academic_year_end, 'DD/MM/YYYY')
                 || ' : carte expirée. L''administrateur doit démarrer la nouvelle année (Paramètres).',
      'person', jsonb_build_object('id', v_person.id, 'name', v_person.last_name || ' ' || coalesce(v_person.middle_name || ' ', '') || v_person.first_name));
  end if;

  -- Horaire applicable : celui de l'unité de la personne (ou de ses parents), sinon global, sinon défaut
  with recursive chain as (
    select u.id, u.parent_id, 0 as depth from public.units u where u.id = v_person.unit_id
    union all
    select u.id, u.parent_id, c.depth + 1 from public.units u join chain c on u.id = c.parent_id where c.depth < 10
  )
  select array_agg(id order by depth) into v_unit_chain from chain;

  select s.* into v_sched from public.schedules s
  where s.org_id = p_org and v_dow = any (s.weekdays)
    and (s.unit_id is null or s.unit_id = any (coalesce(v_unit_chain, '{}')))
  order by
    -- priorité : séance en cours ou à venir la plus proche, sur l'unité la plus spécifique
    case when v_local::time between s.start_time - interval '60 minutes' and s.end_time then 0 else 1 end,
    coalesce(array_position(v_unit_chain, s.unit_id), 999),
    abs(extract(epoch from (v_local::time - s.start_time)))
  limit 1;

  if v_sched.id is not null then
    v_start := v_sched.start_time; v_end := v_sched.end_time;
    v_tol := coalesce(v_sched.late_tolerance_minutes, v_org.late_tolerance_minutes);
  else
    v_start := v_org.default_start_time; v_end := v_org.default_end_time; v_tol := v_org.late_tolerance_minutes;
  end if;

  -- Verrou par personne pour éviter les doubles insertions concurrentes
  perform pg_advisory_xact_lock(hashtext(v_person.id::text || v_day::text));

  select * into v_att from public.attendance
  where person_id = v_person.id and day = v_day
    and coalesce(schedule_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_sched.id, '00000000-0000-0000-0000-000000000000'::uuid)
  for update;

  if v_att.id is null or (v_att.check_in is null and v_att.status in ('absent')) then
    -- Arrivée
    v_late := greatest(0, floor(extract(epoch from (v_local::time - v_start)) / 60)::int);
    if v_late <= v_tol then v_late := 0; end if;
    if v_att.id is null then
      insert into public.attendance (org_id, person_id, day, schedule_id, status, check_in, late_minutes, method, recorded_by)
      values (p_org, v_person.id, v_day, v_sched.id, (case when v_late > 0 then 'late' else 'present' end)::public.attendance_status,
              v_now, v_late, p_method, auth.uid())
      returning * into v_att;
    else
      update public.attendance set status = (case when v_late > 0 then 'late' else 'present' end)::public.attendance_status,
        check_in = v_now, late_minutes = v_late, method = p_method, recorded_by = auth.uid()
      where id = v_att.id returning * into v_att;
    end if;
    v_result := 'check_in';
  elsif v_att.check_in is null then
    -- Ligne existante sans arrivée (excusé, congé) : on enregistre l'arrivée sans changer le statut
    update public.attendance set check_in = v_now, method = p_method, recorded_by = auth.uid()
    where id = v_att.id returning * into v_att;
    v_result := 'check_in';
  elsif v_offline and v_now < v_att.check_in then
    -- Scan hors-ligne antérieur à l'arrivée déjà connue (autre appareil) : l'arrivée réelle est la plus ancienne
    v_late := greatest(0, floor(extract(epoch from (v_local::time - v_start)) / 60)::int);
    if v_late <= v_tol then v_late := 0; end if;
    update public.attendance set check_in = v_now, late_minutes = v_late,
      status = case when status in ('present', 'late') then (case when v_late > 0 then 'late' else 'present' end)::public.attendance_status else status end
    where id = v_att.id returning * into v_att;
    v_result := 'check_in';
  elsif v_att.check_out is not null then
    -- La personne revient après être partie : on rouvre la présence (le départ sera repris au prochain scan)
    if v_now - v_att.check_out < make_interval(mins => v_org.min_scan_interval_minutes) then
      v_result := 'duplicate';
    else
      update public.attendance set check_out = null, early_departure_minutes = 0, overtime_minutes = 0
      where id = v_att.id returning * into v_att;
      v_result := 'return';
    end if;
  elsif v_now - v_att.check_in < make_interval(mins => v_org.min_scan_interval_minutes) then
    v_result := 'duplicate';
  else
    -- Départ
    update public.attendance set
      check_out = v_now,
      early_departure_minutes = greatest(0, floor(extract(epoch from (v_end - v_local::time)) / 60)::int),
      overtime_minutes = greatest(0, floor(extract(epoch from (v_local::time - v_end)) / 60)::int)
    where id = v_att.id returning * into v_att;
    v_result := 'check_out';
  end if;

  insert into public.scan_events (org_id, person_id, scanned_value, method, result, scanned_by, device_info, created_at, offline, client_id)
  values (p_org, v_person.id, left(v_value, 120), p_method, v_result, auth.uid(), p_device, v_now, v_offline, p_client_id);

  return jsonb_build_object(
    'ok', v_result in ('check_in', 'check_out', 'return'),
    'result', v_result,
    'message', case v_result
      when 'check_in' then case when v_att.status = 'late' then 'Arrivée enregistrée (retard de ' || v_att.late_minutes || ' min)' else 'Arrivée enregistrée' end
      when 'check_out' then 'Départ enregistré'
      when 'duplicate' then 'Double pointage refusé : déjà enregistré il y a moins de ' || v_org.min_scan_interval_minutes || ' min'
      when 'return' then 'Retour enregistré : présence rouverte'
    end || case when v_offline and v_result <> 'duplicate' then ' (hors-ligne, ' || to_char(v_local, 'HH24:MI') || ')' else '' end,
    'offline', v_offline,
    'status', v_att.status,
    'check_in', v_att.check_in,
    'check_out', v_att.check_out,
    'late_minutes', v_att.late_minutes,
    'schedule', v_sched.name,
    'person', jsonb_build_object(
      'id', v_person.id,
      'name', v_person.last_name || ' ' || coalesce(v_person.middle_name || ' ', '') || v_person.first_name,
      'matricule', v_person.matricule,
      'photo_path', v_person.photo_path,
      'unit', (select name from public.units where id = v_person.unit_id),
      'parent_name', v_person.parent_name,
      'parent_phone', v_person.parent_phone,
      'parent_token', v_person.parent_token
    )
  );
end;
$$;
grant execute on function public.record_scan(uuid, text, public.scan_method, text, timestamptz, uuid) to authenticated;

-- Informations imprimées sur les cartes (choisies par l'établissement)
alter table public.organizations add column card_fields text[] not null default '{birth_date,parent}'
  check (card_fields <@ array['birth_date', 'parent', 'home', 'phone']::text[]);
