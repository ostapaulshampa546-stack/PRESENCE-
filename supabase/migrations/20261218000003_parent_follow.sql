-- Suivi des parents (WhatsApp, sans application)
--
-- Chaque élève peut avoir un parent / tuteur avec son numéro WhatsApp et un lien de
-- suivi secret (parent_token). Le parent ouvre ce lien sans compte et voit en direct
-- l'arrivée, le départ, les retards et le calendrier du mois de son enfant.
-- L'établissement prévient les parents en un clic (message WhatsApp pré-rempli).

alter table public.people
  add column parent_name text check (parent_name is null or char_length(parent_name) <= 120),
  add column parent_phone text check (parent_phone is null or parent_phone ~ '^\+?[0-9 ().-]{6,20}$'),
  add column parent_token text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
alter table public.people add constraint people_parent_token_key unique (parent_token);

-- Le lien parent ne peut être changé que par régénération (comme le QR)
create or replace function public.tg_protect_parent_token()
returns trigger language plpgsql as $$
begin
  if new.parent_token is distinct from old.parent_token and current_user in ('authenticated', 'anon') then
    raise exception 'Le lien parent ne peut être modifié que par régénération' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger protect_parent_token before update of parent_token on public.people
  for each row execute function public.tg_protect_parent_token();

create or replace function public.regenerate_parent_link(p_person uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_token text;
begin
  select org_id into v_org from public.people where id = p_person;
  if v_org is null or not public.is_org_manager(v_org) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.people set parent_token = v_token where id = p_person;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (v_org, auth.uid(), 'regenerate_parent_link', 'people', p_person, '{}'::jsonb);
  return v_token;
end;
$$;

-- Vue publique pour le parent : accessible sans compte avec le jeton secret.
-- Ne renvoie que le strict nécessaire (pas de photo, ni téléphone, ni QR).
create or replace function public.parent_view(p_token text, p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_p public.people%rowtype;
  v_o public.organizations%rowtype;
  v_today date;
  v_m1 date; v_m2 date;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into v_p from public.people where parent_token = p_token and active;
  if v_p.id is null then return null; end if;
  select * into v_o from public.organizations where id = v_p.org_id;
  if v_o.subscription_status = 'canceled' then return null; end if;
  v_today := (now() at time zone v_o.timezone)::date;
  v_m1 := date_trunc('month', coalesce(p_month, v_today))::date;
  v_m2 := (v_m1 + interval '1 month - 1 day')::date;
  return jsonb_build_object(
    'org', jsonb_build_object('name', v_o.name, 'type', v_o.type, 'timezone', v_o.timezone, 'working_days', v_o.working_days),
    'person', jsonb_build_object('first_name', v_p.first_name, 'last_name', v_p.last_name, 'middle_name', v_p.middle_name,
      'matricule', v_p.matricule, 'unit', (select name from public.units where id = v_p.unit_id), 'parent_name', v_p.parent_name),
    'today', v_today,
    'month', to_char(v_m1, 'YYYY-MM'),
    'today_sessions', coalesce((
      select jsonb_agg(jsonb_build_object('status', a.status, 'check_in', a.check_in, 'check_out', a.check_out,
        'late_minutes', a.late_minutes, 'schedule', s.name) order by a.check_in nulls last)
      from public.attendance a left join public.schedules s on s.id = a.schedule_id
      where a.person_id = v_p.id and a.day = v_today), '[]'::jsonb),
    'days', coalesce((
      select jsonb_object_agg(to_char(d.day, 'YYYY-MM-DD'), d.code) from (
        select a.day, case min(case a.status when 'present' then 1 when 'late' then 2 when 'excused' then 3 when 'leave' then 4 else 5 end)
          when 1 then 'P' when 2 then 'R' when 3 then 'E' when 4 then 'C' else 'A' end as code
        from public.attendance a where a.person_id = v_p.id and a.day between v_m1 and v_m2 group by a.day
      ) d), '{}'::jsonb),
    'late_minutes', coalesce((select sum(a.late_minutes) from public.attendance a where a.person_id = v_p.id and a.day between v_m1 and v_m2), 0)
  );
end;
$$;
revoke all on function public.parent_view(text, date) from public;
grant execute on function public.parent_view(text, date) to anon, authenticated;

create or replace function public.record_scan(
  p_org uuid, p_value text, p_method public.scan_method default 'qr', p_device text default null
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
begin
  if not public.has_org_role(p_org, array['org_admin', 'director', 'hr_manager', 'teacher', 'professor', 'supervisor']::public.app_role[]) then
    raise exception 'Vous n''êtes pas autorisé à enregistrer des présences pour cet établissement' using errcode = '42501';
  end if;
  if p_method not in ('qr', 'matricule', 'badge') then raise exception 'Méthode invalide'; end if;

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
    insert into public.scan_events (org_id, scanned_value, method, result, scanned_by, device_info)
    values (p_org, left(v_value, 120), p_method, 'unknown', auth.uid(), p_device);
    return jsonb_build_object('ok', false, 'result', 'unknown', 'message', 'Carte ou identifiant inconnu');
  end if;

  if not v_person.active then
    insert into public.scan_events (org_id, person_id, scanned_value, method, result, scanned_by, device_info)
    values (p_org, v_person.id, left(v_value, 120), p_method, 'inactive', auth.uid(), p_device);
    return jsonb_build_object('ok', false, 'result', 'inactive', 'message', 'Membre désactivé ou archivé',
      'person', jsonb_build_object('id', v_person.id, 'name', v_person.last_name || ' ' || coalesce(v_person.middle_name || ' ', '') || v_person.first_name));
  end if;

  v_local := v_now at time zone v_org.timezone;
  v_day := v_local::date;
  v_dow := extract(isodow from v_local)::int;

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

  insert into public.scan_events (org_id, person_id, scanned_value, method, result, scanned_by, device_info)
  values (p_org, v_person.id, left(v_value, 120), p_method, v_result, auth.uid(), p_device);

  return jsonb_build_object(
    'ok', v_result in ('check_in', 'check_out', 'return'),
    'result', v_result,
    'message', case v_result
      when 'check_in' then case when v_att.status = 'late' then 'Arrivée enregistrée (retard de ' || v_att.late_minutes || ' min)' else 'Arrivée enregistrée' end
      when 'check_out' then 'Départ enregistré'
      when 'duplicate' then 'Double pointage refusé : déjà enregistré il y a moins de ' || v_org.min_scan_interval_minutes || ' min'
      when 'return' then 'Retour enregistré : présence rouverte'
    end,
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
