-- =====================================================================
-- SMART PRESENCE — schéma principal (multi-tenant, RLS)
-- =====================================================================
-- gen_random_uuid() est natif (PG13+), aucune extension requise.

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.org_type as enum ('school', 'university', 'company');

create type public.app_role as enum (
  'org_admin',     -- Administrateur d'établissement
  'director',      -- Directeur
  'hr_manager',    -- Responsable RH
  'teacher',       -- Enseignant
  'professor',     -- Professeur
  'supervisor',    -- Surveillant
  'employee',      -- Employé
  'student',       -- Étudiant
  'pupil'          -- Élève
);

create type public.person_kind as enum ('pupil', 'student', 'teacher', 'professor', 'employee', 'staff');

create type public.attendance_status as enum ('present', 'late', 'absent', 'excused', 'leave');

create type public.scan_method as enum ('qr', 'matricule', 'badge', 'manual');

create type public.request_kind as enum ('justification', 'leave');

create type public.request_status as enum ('pending', 'approved', 'rejected');

create type public.subscription_plan as enum ('free', 'standard', 'premium', 'enterprise');

-- ---------------------------------------------------------------------
-- Plateforme
-- ---------------------------------------------------------------------
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Organisations (tenants)
-- ---------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 160),
  type public.org_type not null,
  address text,
  phone text,
  email text,
  country text default 'RDC',
  logo_path text,
  timezone text not null default 'Africa/Kinshasa',
  academic_year text, -- ex. 2026-2027
  -- Paramètres de pointage
  default_start_time time not null default '07:30',
  default_end_time time not null default '15:30',
  late_tolerance_minutes int not null default 10 check (late_tolerance_minutes between 0 and 240),
  min_scan_interval_minutes int not null default 5 check (min_scan_interval_minutes between 0 and 720),
  -- Abonnement
  plan public.subscription_plan not null default 'free',
  member_limit int not null default 100,
  subscription_status text not null default 'trialing'
    check (subscription_status in ('trialing', 'active', 'past_due', 'canceled')),
  trial_ends_at timestamptz default (now() + interval '30 days'),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.app_role not null,
  person_id uuid,
  invited_by uuid references auth.users (id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, email)
);

-- ---------------------------------------------------------------------
-- Structure : classes, sections, options, facultés, départements,
-- promotions, services, cours… (hiérarchie générique)
-- ---------------------------------------------------------------------
create table public.units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  parent_id uuid references public.units (id) on delete cascade,
  kind text not null check (kind in (
    'cycle', 'class', 'section', 'option',              -- école
    'faculty', 'department', 'promotion', 'course',     -- université (department partagé)
    'service'                                            -- entreprise
  )),
  name text not null check (char_length(name) between 1 and 120),
  code text check (code is null or char_length(code) <= 20),
  manager_person_id uuid, -- responsable / titulaire
  created_at timestamptz not null default now(),
  unique (org_id, kind, parent_id, name)
);
create index on public.units (org_id, kind);

-- ---------------------------------------------------------------------
-- Personnes suivies (élèves, étudiants, enseignants, employés…)
-- ---------------------------------------------------------------------
create table public.people (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind public.person_kind not null,
  last_name text not null check (char_length(last_name) between 1 and 80),
  middle_name text check (middle_name is null or char_length(middle_name) <= 80), -- postnom
  first_name text not null check (char_length(first_name) between 1 and 80),
  gender text check (gender in ('M', 'F')),
  birth_date date,
  phone text,
  email text,
  matricule text,
  badge_code text,
  qr_token text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  unit_id uuid references public.units (id) on delete set null,
  job_title text,
  manager_id uuid references public.people (id) on delete set null,
  photo_path text,
  active boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, matricule),
  unique (org_id, badge_code),
  unique (qr_token)
);
create index on public.people (org_id, unit_id);
create index on public.people (user_id);

alter table public.units
  add constraint units_manager_fk foreign key (manager_person_id) references public.people (id) on delete set null;
alter table public.invitations
  add constraint invitations_person_fk foreign key (person_id) references public.people (id) on delete set null;

-- ---------------------------------------------------------------------
-- Horaires (de classe, de cours, de travail)
-- ---------------------------------------------------------------------
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  unit_id uuid references public.units (id) on delete cascade, -- null = horaire global
  name text not null check (char_length(name) between 1 and 120),
  weekdays smallint[] not null default '{1,2,3,4,5}', -- ISO : 1 = lundi … 7 = dimanche
  start_time time not null,
  end_time time not null,
  late_tolerance_minutes int check (late_tolerance_minutes is null or late_tolerance_minutes between 0 and 240),
  instructor_person_id uuid references public.people (id) on delete set null,
  room text,
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(weekdays) > 0)
);
create index on public.schedules (org_id, unit_id);

-- ---------------------------------------------------------------------
-- Présences (une ligne par personne / jour / séance)
-- ---------------------------------------------------------------------
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  day date not null,
  schedule_id uuid references public.schedules (id) on delete set null,
  status public.attendance_status not null,
  check_in timestamptz,
  check_out timestamptz,
  late_minutes int not null default 0,
  early_departure_minutes int not null default 0,
  overtime_minutes int not null default 0,
  method public.scan_method,
  recorded_by uuid references auth.users (id),
  note text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (check_out is null or check_in is null or check_out >= check_in)
);
create unique index attendance_unique_session
  on public.attendance (person_id, day, coalesce(schedule_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index on public.attendance (org_id, day);

-- Journal brut et immuable de chaque tentative de pointage (anti-fraude)
create table public.scan_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid references public.people (id) on delete set null,
  scanned_value text,
  method public.scan_method not null,
  result text not null, -- check_in, check_out, duplicate, already_completed, unknown, inactive, forbidden
  scanned_by uuid references auth.users (id),
  device_info text,
  created_at timestamptz not null default now()
);
create index on public.scan_events (org_id, created_at desc);

-- ---------------------------------------------------------------------
-- Justifications d'absence et congés
-- ---------------------------------------------------------------------
create table public.absence_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  kind public.request_kind not null,
  date_from date not null,
  date_to date not null,
  reason text not null check (char_length(reason) between 3 and 1000),
  document_path text,
  status public.request_status not null default 'pending',
  submitted_by uuid references auth.users (id),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  check (date_to >= date_from)
);
create index on public.absence_requests (org_id, status);

-- ---------------------------------------------------------------------
-- Journal d'activité
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_logs (org_id, created_at desc);

-- =====================================================================
-- Fonctions d'autorisation (security definer pour éviter la récursion RLS)
-- =====================================================================
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.app_role[] default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  ) or public.is_super_admin();
$$;

-- Rôles de gestion (administration complète des membres)
create or replace function public.is_org_manager(p_org uuid)
returns boolean language sql stable as $$
  select public.has_org_role(p_org, array['org_admin', 'director', 'hr_manager']::public.app_role[]);
$$;

-- Rôles du personnel encadrant (lecture des données de l'établissement, pointage)
create or replace function public.is_org_staff(p_org uuid)
returns boolean language sql stable as $$
  select public.has_org_role(p_org, array['org_admin', 'director', 'hr_manager', 'teacher', 'professor', 'supervisor']::public.app_role[]);
$$;

create or replace function public.is_own_person(p_person uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.people where id = p_person and user_id = auth.uid());
$$;

-- =====================================================================
-- Journalisation automatique
-- =====================================================================
create or replace function public.tg_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_org uuid;
begin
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

create trigger audit_organizations after update on public.organizations for each row execute function public.tg_audit();
create trigger audit_memberships after insert or update or delete on public.memberships for each row execute function public.tg_audit();
create trigger audit_people after insert or update or delete on public.people for each row execute function public.tg_audit();
create trigger audit_units after insert or update or delete on public.units for each row execute function public.tg_audit();
create trigger audit_schedules after insert or update or delete on public.schedules for each row execute function public.tg_audit();
create trigger audit_requests after insert or update or delete on public.absence_requests for each row execute function public.tg_audit();
create trigger audit_invitations after insert or delete on public.invitations for each row execute function public.tg_audit();
-- Les modifications manuelles de présence sont journalisées (pas les insertions faites par scan, déjà dans scan_events)
create trigger audit_attendance after update or delete on public.attendance for each row execute function public.tg_audit();

-- Limite d'abonnement : nombre de personnes actives
create or replace function public.tg_people_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_limit int; v_count int;
begin
  if new.active then
    select member_limit into v_limit from public.organizations where id = new.org_id;
    select count(*) into v_count from public.people where org_id = new.org_id and active and id <> new.id;
    if v_count >= v_limit then
      raise exception 'Limite de % membres atteinte pour votre abonnement. Passez à une offre supérieure.', v_limit
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger people_limit before insert or update of active on public.people
  for each row execute function public.tg_people_limit();

-- Empêche de déplacer une ligne vers une autre organisation
create or replace function public.tg_lock_org()
returns trigger language plpgsql as $$
begin
  if new.org_id <> old.org_id then
    raise exception 'Changement d''organisation interdit';
  end if;
  return new;
end;
$$;
create trigger lock_org_people before update on public.people for each row execute function public.tg_lock_org();
create trigger lock_org_units before update on public.units for each row execute function public.tg_lock_org();
create trigger lock_org_schedules before update on public.schedules for each row execute function public.tg_lock_org();
create trigger lock_org_attendance before update on public.attendance for each row execute function public.tg_lock_org();
create trigger lock_org_requests before update on public.absence_requests for each row execute function public.tg_lock_org();

-- Cohérence : unité / responsable de la même organisation
create or replace function public.tg_same_org_refs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'people' then
    if new.unit_id is not null and not exists (select 1 from public.units where id = new.unit_id and org_id = new.org_id) then
      raise exception 'Unité invalide pour cette organisation';
    end if;
    if new.manager_id is not null and not exists (select 1 from public.people where id = new.manager_id and org_id = new.org_id) then
      raise exception 'Responsable invalide pour cette organisation';
    end if;
  elsif tg_table_name = 'units' then
    if new.parent_id is not null and not exists (select 1 from public.units where id = new.parent_id and org_id = new.org_id) then
      raise exception 'Unité parente invalide';
    end if;
    if new.manager_person_id is not null and not exists (select 1 from public.people where id = new.manager_person_id and org_id = new.org_id) then
      raise exception 'Responsable invalide';
    end if;
  elsif tg_table_name = 'schedules' then
    if new.unit_id is not null and not exists (select 1 from public.units where id = new.unit_id and org_id = new.org_id) then
      raise exception 'Unité invalide';
    end if;
  elsif tg_table_name in ('attendance', 'absence_requests') then
    if not exists (select 1 from public.people where id = new.person_id and org_id = new.org_id) then
      raise exception 'Personne invalide pour cette organisation';
    end if;
  end if;
  return new;
end;
$$;
create trigger same_org_people before insert or update on public.people for each row execute function public.tg_same_org_refs();
create trigger same_org_units before insert or update on public.units for each row execute function public.tg_same_org_refs();
create trigger same_org_schedules before insert or update on public.schedules for each row execute function public.tg_same_org_refs();
create trigger same_org_attendance before insert or update on public.attendance for each row execute function public.tg_same_org_refs();
create trigger same_org_requests before insert or update on public.absence_requests for each row execute function public.tg_same_org_refs();

create or replace function public.tg_touch()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end; $$;
create trigger touch_attendance before update on public.attendance for each row execute function public.tg_touch();

-- Profil créé automatiquement à l'inscription
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.platform_admins enable row level security;
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.units enable row level security;
alter table public.people enable row level security;
alter table public.schedules enable row level security;
alter table public.attendance enable row level security;
alter table public.scan_events enable row level security;
alter table public.absence_requests enable row level security;
alter table public.audit_logs enable row level security;

-- platform_admins : lecture de sa propre ligne uniquement
create policy pa_select on public.platform_admins for select using (user_id = auth.uid());

-- profiles
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or public.is_super_admin() or exists (
    select 1 from public.memberships m
    where m.user_id = profiles.id and public.is_org_manager(m.org_id)
  )
);
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- organizations (création via RPC create_organization uniquement)
create policy org_select on public.organizations for select using (public.has_org_role(id));
create policy org_update on public.organizations for update
  using (public.has_org_role(id, array['org_admin']::public.app_role[]))
  with check (public.has_org_role(id, array['org_admin']::public.app_role[]));
create policy org_delete on public.organizations for delete using (public.is_super_admin());

-- memberships
create policy mem_select on public.memberships for select using (user_id = auth.uid() or public.is_org_manager(org_id));
create policy mem_update on public.memberships for update
  using (public.has_org_role(org_id, array['org_admin']::public.app_role[]) and user_id <> auth.uid())
  with check (public.has_org_role(org_id, array['org_admin']::public.app_role[]));
create policy mem_delete on public.memberships for delete
  using (public.has_org_role(org_id, array['org_admin']::public.app_role[]) and user_id <> auth.uid());

-- invitations
create policy inv_select on public.invitations for select using (public.is_org_manager(org_id));
create policy inv_insert on public.invitations for insert with check (
  public.is_org_manager(org_id)
  -- seul un administrateur peut inviter un administrateur
  and (role <> 'org_admin' or public.has_org_role(org_id, array['org_admin']::public.app_role[]))
);
create policy inv_delete on public.invitations for delete using (public.is_org_manager(org_id));

-- units
create policy units_select on public.units for select using (public.has_org_role(org_id));
create policy units_write on public.units for insert with check (public.is_org_manager(org_id));
create policy units_update on public.units for update using (public.is_org_manager(org_id)) with check (public.is_org_manager(org_id));
create policy units_delete on public.units for delete using (public.is_org_manager(org_id));

-- people
create policy people_select on public.people for select using (public.is_org_staff(org_id) or user_id = auth.uid());
create policy people_insert on public.people for insert with check (public.is_org_manager(org_id));
create policy people_update on public.people for update using (public.is_org_manager(org_id)) with check (public.is_org_manager(org_id));
create policy people_delete on public.people for delete using (public.has_org_role(org_id, array['org_admin', 'director']::public.app_role[]));

-- schedules
create policy sched_select on public.schedules for select using (public.has_org_role(org_id));
create policy sched_insert on public.schedules for insert with check (public.is_org_manager(org_id));
create policy sched_update on public.schedules for update using (public.is_org_manager(org_id)) with check (public.is_org_manager(org_id));
create policy sched_delete on public.schedules for delete using (public.is_org_manager(org_id));

-- attendance : lecture staff ou soi-même ; corrections manuelles par gestionnaires/surveillants.
create policy att_select on public.attendance for select using (public.is_org_staff(org_id) or public.is_own_person(person_id));
create policy att_insert on public.attendance for insert with check (
  public.has_org_role(org_id, array['org_admin', 'director', 'hr_manager', 'supervisor', 'teacher', 'professor']::public.app_role[])
);
create policy att_update on public.attendance for update
  using (public.has_org_role(org_id, array['org_admin', 'director', 'hr_manager', 'supervisor']::public.app_role[]))
  with check (public.has_org_role(org_id, array['org_admin', 'director', 'hr_manager', 'supervisor']::public.app_role[]));
create policy att_delete on public.attendance for delete using (public.has_org_role(org_id, array['org_admin', 'director']::public.app_role[]));

-- scan_events : lecture seule (écriture uniquement par la fonction record_scan)
create policy scan_select on public.scan_events for select using (public.is_org_staff(org_id));

-- absence_requests
create policy req_select on public.absence_requests for select using (public.is_org_staff(org_id) or public.is_own_person(person_id));
create policy req_insert on public.absence_requests for insert with check (
  status = 'pending' and submitted_by = auth.uid()
  and (public.is_org_staff(org_id) or public.is_own_person(person_id))
);
create policy req_update on public.absence_requests for update
  using (public.has_org_role(org_id, array['org_admin', 'director', 'hr_manager', 'supervisor']::public.app_role[]))
  with check (public.has_org_role(org_id, array['org_admin', 'director', 'hr_manager', 'supervisor']::public.app_role[]));
create policy req_delete on public.absence_requests for delete using (
  (public.is_own_person(person_id) and status = 'pending') or public.is_org_manager(org_id)
);

-- audit_logs : lecture par administrateur / directeur
create policy audit_select on public.audit_logs for select using (
  public.has_org_role(org_id, array['org_admin', 'director']::public.app_role[])
);

-- =====================================================================
-- RPC : création d'organisation (inscription d'un nouveau client SaaS)
-- =====================================================================
create or replace function public.create_organization(
  p_name text, p_type public.org_type, p_address text default null, p_phone text default null,
  p_email text default null, p_timezone text default 'Africa/Kinshasa'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise'; end if;
  if p_name is null or char_length(trim(p_name)) < 2 then raise exception 'Nom d''organisation invalide'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then
    raise exception 'Fuseau horaire inconnu : %', p_timezone;
  end if;
  insert into public.organizations (name, type, address, phone, email, timezone, created_by, academic_year)
  values (trim(p_name), p_type, p_address, p_phone, p_email, p_timezone, auth.uid(),
          case when p_type <> 'company' then
            case when extract(month from now()) >= 9
                 then extract(year from now())::int || '-' || (extract(year from now())::int + 1)
                 else (extract(year from now())::int - 1) || '-' || extract(year from now())::int end
          end)
  returning id into v_org;
  insert into public.memberships (org_id, user_id, role) values (v_org, auth.uid(), 'org_admin');
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (v_org, auth.uid(), 'insert', 'organizations', v_org::text, jsonb_build_object('name', p_name, 'type', p_type));
  return v_org;
end;
$$;

-- Accepte les invitations correspondant à l'e-mail de l'utilisateur connecté
create or replace function public.accept_invitations()
returns int language plpgsql security definer set search_path = public as $$
declare v_email text; v_count int := 0; r record;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  for r in select * from public.invitations where lower(email) = v_email and accepted_at is null loop
    insert into public.memberships (org_id, user_id, role) values (r.org_id, auth.uid(), r.role)
      on conflict (org_id, user_id) do update set role = excluded.role;
    if r.person_id is not null then
      update public.people set user_id = auth.uid() where id = r.person_id and org_id = r.org_id and user_id is null;
    end if;
    update public.invitations set accepted_at = now() where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- =====================================================================
-- RPC : pointage (QR, matricule, badge) avec contrôle anti-fraude
-- =====================================================================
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
    v_result := 'already_completed';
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
    'ok', v_result in ('check_in', 'check_out'),
    'result', v_result,
    'message', case v_result
      when 'check_in' then case when v_att.status = 'late' then 'Arrivée enregistrée (retard de ' || v_att.late_minutes || ' min)' else 'Arrivée enregistrée' end
      when 'check_out' then 'Départ enregistré'
      when 'duplicate' then 'Double pointage refusé : déjà enregistré il y a moins de ' || v_org.min_scan_interval_minutes || ' min'
      when 'already_completed' then 'Arrivée et départ déjà enregistrés aujourd''hui'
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
      'unit', (select name from public.units where id = v_person.unit_id)
    )
  );
end;
$$;

-- =====================================================================
-- RPC : clôture d'une journée — marque les absents (ou excusés / en congé)
-- =====================================================================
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

-- Lors de l'approbation d'une demande : met à jour les absences déjà saisies
create or replace function public.tg_request_approved()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update public.attendance set status = case when new.kind = 'leave' then 'leave' else 'excused' end::public.attendance_status,
      note = 'Demande approuvée'
    where person_id = new.person_id and day between new.date_from and new.date_to and status = 'absent';
  end if;
  return new;
end;
$$;
create trigger request_approved after update of status on public.absence_requests
  for each row execute function public.tg_request_approved();

-- =====================================================================
-- RPC : génération des matricules (ex. 1P-001/26-27)
-- =====================================================================
create or replace function public.generate_matricules(p_org uuid, p_unit uuid default null, p_prefix text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_org public.organizations%rowtype;
  v_suffix text; v_count int := 0; r record; v_prefix text; v_seq int;
begin
  if not public.is_org_manager(p_org) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select * into v_org from public.organizations where id = p_org;
  v_suffix := case
    when v_org.academic_year ~ '^\d{4}-\d{4}$' then substr(v_org.academic_year, 3, 2) || '-' || substr(v_org.academic_year, 8, 2)
    else to_char(now(), 'YY') end;

  for r in
    select p.id, p.unit_id, u.code, u.name from public.people p left join public.units u on u.id = p.unit_id
    where p.org_id = p_org and p.matricule is null and (p_unit is null or p.unit_id = p_unit)
    order by u.name nulls last, p.last_name, p.middle_name, p.first_name
  loop
    v_prefix := upper(coalesce(nullif(trim(p_prefix), ''), r.code,
      case v_org.type when 'company' then 'EMP' when 'university' then 'ETU' else 'ELV' end));
    v_prefix := regexp_replace(v_prefix, '[^A-Z0-9]', '', 'g');
    select coalesce(max(substring(matricule from '^' || v_prefix || '-(\d+)/')::int), 0) + 1 into v_seq
      from public.people where org_id = p_org and matricule like v_prefix || '-%';
    update public.people set matricule = v_prefix || '-' || lpad(v_seq::text, 3, '0') || '/' || v_suffix where id = r.id;
    v_count := v_count + 1;
  end loop;
  insert into public.audit_logs (org_id, actor_id, action, entity, details)
  values (p_org, auth.uid(), 'generate_matricules', 'people', jsonb_build_object('unit', p_unit, 'count', v_count));
  return v_count;
end;
$$;

-- Régénère le jeton QR d'une personne (carte perdue / volée)
create or replace function public.regenerate_qr(p_person uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_token text;
begin
  select org_id into v_org from public.people where id = p_person;
  if v_org is null or not public.is_org_manager(v_org) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.people set qr_token = v_token where id = p_person;
  return v_token;
end;
$$;

-- =====================================================================
-- RPC : statistiques du tableau de bord
-- =====================================================================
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

-- =====================================================================
-- RPC : analyses (absences répétitives, retards fréquents)
-- =====================================================================
create or replace function public.attendance_insights(p_org uuid, p_from date, p_to date,
  p_min_absences int default 3, p_min_lates int default 3)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_org_staff(p_org) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 366 then raise exception 'Période invalide (max. 1 an)'; end if;
  with a as (
    select a.*, p.last_name, p.middle_name, p.first_name, p.matricule, p.unit_id
    from public.attendance a join public.people p on p.id = a.person_id
    where a.org_id = p_org and a.day between p_from and p_to
  ), per_person as (
    select person_id, max(last_name || ' ' || coalesce(middle_name || ' ', '') || first_name) as name,
      max(matricule) as matricule, max(unit_id::text) as unit_id,
      count(*) as records,
      count(*) filter (where status = 'absent') as absences,
      count(*) filter (where status = 'late') as lates,
      coalesce(sum(late_minutes), 0) as late_minutes,
      count(*) filter (where early_departure_minutes > 0) as early_departures,
      coalesce(sum(overtime_minutes), 0) as overtime_minutes,
      count(*) filter (where status in ('excused', 'leave')) as excused
    from a group by person_id
  ), per_unit as (
    select u.name as unit, count(*) as records,
      round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0), 1) as rate,
      count(*) filter (where a.status = 'late') as lates,
      count(*) filter (where a.status = 'absent') as absences
    from a left join public.units u on u.id = a.unit_id group by u.name
  ), per_weekday as (
    select extract(isodow from day)::int as weekday,
      round(100.0 * count(*) filter (where status = 'absent') / nullif(count(*), 0), 1) as absence_rate,
      round(100.0 * count(*) filter (where status = 'late') / nullif(count(*), 0), 1) as late_rate
    from a group by 1
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', (select jsonb_build_object(
        'records', count(*),
        'present', count(*) filter (where status in ('present', 'late')),
        'late', count(*) filter (where status = 'late'),
        'absent', count(*) filter (where status = 'absent'),
        'excused', count(*) filter (where status in ('excused', 'leave')),
        'overtime_minutes', coalesce(sum(overtime_minutes), 0),
        'rate', round(100.0 * count(*) filter (where status in ('present', 'late')) / nullif(count(*), 0), 1)) from a),
    'repeated_absences', coalesce((select jsonb_agg(to_jsonb(pp) order by pp.absences desc) from per_person pp where pp.absences >= p_min_absences), '[]'),
    'frequent_lates', coalesce((select jsonb_agg(to_jsonb(pp) order by pp.lates desc) from per_person pp where pp.lates >= p_min_lates), '[]'),
    'by_unit', coalesce((select jsonb_agg(to_jsonb(pu) order by pu.rate nulls last) from per_unit pu), '[]'),
    'by_weekday', coalesce((select jsonb_agg(to_jsonb(pw) order by pw.weekday) from per_weekday pw), '[]')
  ) into v;
  return v;
end;
$$;

-- =====================================================================
-- Super administrateur : vue d'ensemble des organisations
-- =====================================================================
create or replace function public.platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'type', o.type, 'plan', o.plan, 'subscription_status', o.subscription_status,
      'member_limit', o.member_limit, 'created_at', o.created_at,
      'people', (select count(*) from public.people p where p.org_id = o.id and p.active),
      'users', (select count(*) from public.memberships m where m.org_id = o.id),
      'scans_30d', (select count(*) from public.scan_events s where s.org_id = o.id and s.created_at > now() - interval '30 days')
    ) order by o.created_at desc) from public.organizations o), '[]');
end;
$$;

create or replace function public.set_org_plan(p_org uuid, p_plan public.subscription_plan, p_status text, p_limit int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  update public.organizations set plan = p_plan, subscription_status = p_status, member_limit = p_limit where id = p_org;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (p_org, auth.uid(), 'set_plan', 'organizations', p_org::text, jsonb_build_object('plan', p_plan, 'status', p_status, 'limit', p_limit));
end;
$$;

-- Liste des membres (utilisateurs) d'une organisation avec leur profil
create or replace function public.org_users(p_org uuid)
returns table (user_id uuid, role public.app_role, full_name text, email text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.role, p.full_name, p.email, m.created_at
  from public.memberships m left join public.profiles p on p.id = m.user_id
  where m.org_id = p_org and public.is_org_manager(p_org)
  order by m.created_at;
$$;

-- =====================================================================
-- Droits d'exécution
-- =====================================================================
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_super_admin(), public.has_org_role(uuid, public.app_role[]), public.is_org_manager(uuid),
  public.is_org_staff(uuid), public.is_own_person(uuid),
  public.create_organization(text, public.org_type, text, text, text, text), public.accept_invitations(),
  public.record_scan(uuid, text, public.scan_method, text), public.close_day(uuid, date, uuid),
  public.generate_matricules(uuid, uuid, text), public.regenerate_qr(uuid),
  public.dashboard_stats(uuid, date, uuid), public.attendance_insights(uuid, date, date, int, int),
  public.platform_overview(), public.set_org_plan(uuid, public.subscription_plan, text, int), public.org_users(uuid)
to authenticated;

-- Les fonctions d'autorisation utilisées par les politiques RLS doivent être exécutables par anon (elles renvoient false)
grant execute on function public.is_super_admin(), public.has_org_role(uuid, public.app_role[]), public.is_org_manager(uuid),
  public.is_org_staff(uuid), public.is_own_person(uuid) to anon;

-- Le jeton QR n'est pas modifiable directement (uniquement via regenerate_qr, security definer)
create or replace function public.tg_protect_qr()
returns trigger language plpgsql as $$
begin
  if new.qr_token is distinct from old.qr_token and current_user in ('authenticated', 'anon') then
    raise exception 'Le jeton QR ne peut être modifié que par régénération' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger protect_qr before update of qr_token on public.people for each row execute function public.tg_protect_qr();

-- Temps réel pour le tableau de bord
alter publication supabase_realtime add table public.attendance, public.scan_events;
