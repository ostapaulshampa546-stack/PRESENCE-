-- Jours d'ouverture configurables (samedi facultatif) + protection des champs d'abonnement
--
-- 1. organizations.working_days : jours d'ouverture (ISO 1 = lundi … 7 = dimanche),
--    lundi-vendredi par défaut ; le samedi (et le dimanche) peuvent être activés.
--    - la clôture de journée refuse un jour non ouvert (pas d'absences le samedi
--      pour une école fermée le samedi) ;
--    - le graphique « 7 derniers jours » du tableau de bord n'affiche que les jours ouverts.
--    Le pointage reste possible tous les jours (activités exceptionnelles).
-- 2. Correctif de sécurité : un administrateur d'établissement ne peut plus modifier
--    lui-même son offre, sa limite de membres ni le statut de son abonnement
--    (réservé au super administrateur via set_org_plan).

alter table public.organizations
  add column working_days smallint[] not null default '{1,2,3,4,5}'
  check (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(working_days) > 0);

create or replace function public.close_day(p_org uuid, p_day date, p_unit uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  if not public.has_org_role(p_org, array['org_admin', 'director', 'hr_manager', 'supervisor', 'teacher', 'professor']::public.app_role[]) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_day > (now() at time zone (select timezone from public.organizations where id = p_org))::date then
    raise exception 'Impossible de clôturer une date future';
  end if;
  if not (extract(isodow from p_day)::smallint = any (coalesce((select working_days from public.organizations where id = p_org), '{}'::smallint[]))) then
    raise exception 'Le % n''est pas un jour d''ouverture de l''établissement : aucune absence n''est enregistrée ce jour-là (modifiable dans Paramètres → Jours d''ouverture).',
      (array['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'])[extract(isodow from p_day)::int]
      using errcode = 'P0001';
  end if;
  insert into public.attendance (org_id, person_id, day, status, recorded_by, note)
  select p.org_id, p.id, p_day,
    case when r.kind = 'leave' then 'leave'::public.attendance_status
         when r.kind = 'justification' then 'excused'::public.attendance_status
         else 'absent'::public.attendance_status end,
    auth.uid(), case when r.id is not null then 'Demande approuvée' end
  from public.people p
  left join lateral (
    select ar.id, ar.kind from public.absence_requests ar
    where ar.person_id = p.id and ar.status = 'approved' and p_day between ar.date_from and ar.date_to
    order by ar.kind limit 1
  ) r on true
  where p.org_id = p_org and p.active
    and (p_unit is null or p.unit_id = p_unit)
    and not exists (select 1 from public.attendance a where a.person_id = p.id and a.day = p_day)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  insert into public.audit_logs (org_id, actor_id, action, entity, details)
  values (p_org, auth.uid(), 'close_day', 'attendance', jsonb_build_object('day', p_day, 'unit', p_unit, 'absents', v_count));
  return v_count;
end;
$$;

create or replace function public.dashboard_stats(p_org uuid, p_day date default null, p_unit uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date; v_tz text; v jsonb;
begin
  if not public.is_org_staff(p_org) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select timezone into v_tz from public.organizations where id = p_org;
  v_day := coalesce(p_day, (now() at time zone v_tz)::date);

  with pop as (
    select id from public.people where org_id = p_org and active and (p_unit is null or unit_id = p_unit)
  ), today as (
    select distinct on (a.person_id) a.* from public.attendance a join pop on pop.id = a.person_id
    where a.day = v_day order by a.person_id, a.check_in nulls last
  ), counts as (
    select
      (select count(*) from pop) as total,
      count(*) filter (where status in ('present', 'late')) as present,
      count(*) filter (where status = 'late') as late,
      count(*) filter (where status = 'absent') as absent_marked,
      count(*) filter (where status in ('excused', 'leave')) as excused,
      count(*) filter (where early_departure_minutes > 0 and check_out is not null) as early,
      count(*) filter (where check_out is not null) as departed
    from today
  ), week as (
    select d::date as day,
      count(a.*) filter (where a.status in ('present', 'late')) as present,
      count(a.*) filter (where a.status = 'late') as late,
      count(a.*) filter (where a.status = 'absent') as absent
    from generate_series(v_day - 6, v_day, interval '1 day') d
    left join public.attendance a on a.day = d::date and a.org_id = p_org
      and a.person_id in (select id from pop)
    where extract(isodow from d)::smallint = any (coalesce((select working_days from public.organizations where id = p_org), '{}'::smallint[]))
    group by d order by d
  )
  select jsonb_build_object(
    'day', v_day,
    'total', c.total,
    'present', c.present,
    'late', c.late,
    'excused', c.excused,
    'absent', greatest(c.total - c.present - c.excused, 0),
    'absent_marked', c.absent_marked,
    'early_departures', c.early,
    'departed', c.departed,
    'rate', case when c.total > 0 then round(100.0 * c.present / c.total, 1) else 0 end,
    'week', (select jsonb_agg(jsonb_build_object('day', day, 'present', present, 'late', late, 'absent', absent)) from week),
    'pending_requests', (select count(*) from public.absence_requests where org_id = p_org and status = 'pending')
  ) into v from counts c;
  return v;
end;
$$;

create or replace function public.tg_protect_subscription()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_super_admin()
     and (new.plan, new.member_limit, new.subscription_status, new.trial_ends_at, new.created_by)
         is distinct from (old.plan, old.member_limit, old.subscription_status, old.trial_ends_at, old.created_by) then
    raise exception 'L''offre et l''abonnement ne peuvent être modifiés que par SMART PRESENCE.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger protect_subscription before update on public.organizations
  for each row execute function public.tg_protect_subscription();
