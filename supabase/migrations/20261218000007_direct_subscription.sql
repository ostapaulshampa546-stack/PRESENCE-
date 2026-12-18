-- Abonnement payé directement à SMART PRESENCE (espèces, Mobile Money, virement…),
-- sans agrégateur de paiement. Le super administrateur enregistre chaque paiement reçu,
-- ce qui prolonge l'abonnement de l'organisation.

alter table public.organizations add column paid_until timestamptz;

-- ---------------------------------------------------------------------
-- Paramètres de la plateforme (une seule ligne) : prix et instructions de paiement
-- ---------------------------------------------------------------------
create table public.platform_settings (
  id boolean primary key default true check (id),
  monthly_price numeric(10, 2) not null default 50 check (monthly_price >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  payment_instructions text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.platform_settings (id) values (true);
alter table public.platform_settings enable row level security;
-- Lecture par tout utilisateur connecté (le prix et les instructions sont affichés aux clients)
create policy platform_settings_select on public.platform_settings for select to authenticated using (true);
-- Aucune écriture directe : uniquement via set_platform_settings()

-- ---------------------------------------------------------------------
-- Historique des paiements reçus
-- ---------------------------------------------------------------------
create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  amount numeric(10, 2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  method text not null check (method in ('cash', 'mobile_money', 'bank_transfer', 'other')),
  reference text,
  note text,
  months int not null check (months between 1 and 36),
  period_start timestamptz not null,
  period_end timestamptz not null,
  paid_on date not null default current_date,
  recorded_by uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text
);
create index on public.subscription_payments (org_id, created_at desc);
alter table public.subscription_payments enable row level security;
create policy subscription_payments_select on public.subscription_payments for select using (
  public.is_super_admin()
  or public.has_org_role(org_id, array['org_admin', 'director', 'hr_manager']::public.app_role[])
);
-- Aucune écriture directe : uniquement via record_subscription_payment() / void_subscription_payment()

-- ---------------------------------------------------------------------
-- Statut effectif : un abonnement payé expire à paid_until, un essai à trial_ends_at.
-- 'canceled' (suspension manuelle) n'est jamais modifié automatiquement.
-- ---------------------------------------------------------------------
create or replace function public.effective_subscription_status(p_status text, p_paid_until timestamptz, p_trial_ends timestamptz)
returns text language sql immutable as $$
  select case
    when p_status = 'canceled' then 'canceled'
    when p_paid_until is not null and p_paid_until > now() then 'active'
    when p_paid_until is not null then 'past_due'
    -- Sans paiement enregistré : un statut fixé à la main (actif / en retard) est conservé,
    -- un essai échu passe en retard de paiement.
    when p_status = 'trialing' and p_trial_ends is not null and p_trial_ends <= now() then 'past_due'
    else p_status
  end;
$$;

create or replace function public.refresh_subscription_statuses()
returns int language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  update public.organizations o
     set subscription_status = public.effective_subscription_status(o.subscription_status, o.paid_until, o.trial_ends_at)
   where o.subscription_status is distinct from public.effective_subscription_status(o.subscription_status, o.paid_until, o.trial_ends_at);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Recalcule paid_until à partir des paiements non annulés
create or replace function public.recompute_paid_until(p_org uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_until timestamptz;
begin
  select max(period_end) into v_until from public.subscription_payments where org_id = p_org and voided_at is null;
  update public.organizations o set paid_until = v_until,
    subscription_status = public.effective_subscription_status(
      case when o.subscription_status = 'canceled' then 'canceled'
           when v_until is null and o.subscription_status in ('active', 'past_due') then 'trialing'
           else o.subscription_status end,
      v_until, o.trial_ends_at)
  where o.id = p_org;
  return v_until;
end;
$$;

-- ---------------------------------------------------------------------
-- Enregistrer un paiement reçu (super administrateur)
-- ---------------------------------------------------------------------
create or replace function public.record_subscription_payment(
  p_org uuid, p_months int, p_amount numeric, p_method text,
  p_reference text default null, p_note text default null, p_paid_on date default current_date)
returns public.subscription_payments
language plpgsql security definer set search_path = public as $$
declare
  v_org public.organizations;
  v_settings public.platform_settings;
  v_start timestamptz;
  v_pay public.subscription_payments;
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  select * into v_org from public.organizations where id = p_org for update;
  if not found then raise exception 'Organisation introuvable' using errcode = 'P0002'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'Durée invalide (1 à 36 mois)' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant invalide' using errcode = '22023'; end if;
  if p_method not in ('cash', 'mobile_money', 'bank_transfer', 'other') then raise exception 'Moyen de paiement invalide' using errcode = '22023'; end if;
  if p_paid_on is null or p_paid_on > current_date + 1 then raise exception 'Date de paiement invalide' using errcode = '22023'; end if;
  select * into v_settings from public.platform_settings;

  -- La nouvelle période commence à la fin de la période déjà payée (ou maintenant si elle est échue)
  v_start := greatest(coalesce(v_org.paid_until, now()), now());
  insert into public.subscription_payments (org_id, amount, currency, method, reference, note, months, period_start, period_end, paid_on, recorded_by)
  values (p_org, p_amount, v_settings.currency, p_method, nullif(trim(p_reference), ''), nullif(trim(p_note), ''),
          p_months, v_start, v_start + make_interval(months => p_months), p_paid_on, auth.uid())
  returning * into v_pay;

  update public.organizations set paid_until = v_pay.period_end,
    subscription_status = 'active', -- un paiement lève aussi une suspension
    plan = case when plan = 'free' then 'standard'::public.subscription_plan else plan end,
    member_limit = case when plan = 'free' and member_limit < 1000 then 1000 else member_limit end
  where id = p_org;

  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (p_org, auth.uid(), 'subscription_payment', 'subscription_payments', v_pay.id::text,
    jsonb_build_object('amount', p_amount, 'currency', v_settings.currency, 'method', p_method, 'months', p_months,
                       'reference', v_pay.reference, 'period_end', v_pay.period_end));
  return v_pay;
end;
$$;

-- Annuler un paiement saisi par erreur (super administrateur) : la date de fin est recalculée
create or replace function public.void_subscription_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_pay public.subscription_payments;
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indiquez la raison de l''annulation' using errcode = '22023'; end if;
  update public.subscription_payments set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = p_payment and voided_at is null returning * into v_pay;
  if not found then raise exception 'Paiement introuvable ou déjà annulé' using errcode = 'P0002'; end if;
  perform 1 from public.organizations where id = v_pay.org_id for update;
  perform public.recompute_paid_until(v_pay.org_id);
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, details)
  values (v_pay.org_id, auth.uid(), 'subscription_payment_void', 'subscription_payments', v_pay.id::text,
    jsonb_build_object('reason', trim(p_reason), 'amount', v_pay.amount, 'months', v_pay.months));
end;
$$;

-- Prix et instructions de paiement (super administrateur)
create or replace function public.set_platform_settings(p_monthly_price numeric, p_currency text, p_payment_instructions text)
returns public.platform_settings language plpgsql security definer set search_path = public as $$
declare v public.platform_settings;
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  if p_monthly_price is null or p_monthly_price < 0 then raise exception 'Prix invalide' using errcode = '22023'; end if;
  if upper(coalesce(p_currency, '')) !~ '^[A-Z]{3}$' then raise exception 'Devise invalide (ex. USD, CDF)' using errcode = '22023'; end if;
  if length(coalesce(p_payment_instructions, '')) > 2000 then raise exception 'Instructions trop longues' using errcode = '22023'; end if;
  update public.platform_settings set monthly_price = p_monthly_price, currency = upper(p_currency),
    payment_instructions = coalesce(trim(p_payment_instructions), ''), updated_at = now(), updated_by = auth.uid()
  where id
  returning * into v;
  insert into public.audit_logs (org_id, actor_id, action, entity, details)
  values (null, auth.uid(), 'platform_settings', 'platform_settings',
    jsonb_build_object('monthly_price', p_monthly_price, 'currency', upper(p_currency)));
  return v;
end;
$$;

-- Abonnement d'une organisation, vu par ses responsables
create or replace function public.org_subscription(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org public.organizations; v_s public.platform_settings;
begin
  if not (public.is_super_admin() or public.has_org_role(p_org, array['org_admin', 'director', 'hr_manager']::public.app_role[])) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  update public.organizations o
     set subscription_status = public.effective_subscription_status(o.subscription_status, o.paid_until, o.trial_ends_at)
   where o.id = p_org
     and o.subscription_status is distinct from public.effective_subscription_status(o.subscription_status, o.paid_until, o.trial_ends_at);
  select * into v_org from public.organizations where id = p_org;
  select * into v_s from public.platform_settings;
  return jsonb_build_object(
    'status', v_org.subscription_status, 'paid_until', v_org.paid_until, 'trial_ends_at', v_org.trial_ends_at,
    'member_limit', v_org.member_limit, 'monthly_price', v_s.monthly_price, 'currency', v_s.currency,
    'payment_instructions', v_s.payment_instructions,
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount', p.amount, 'currency', p.currency, 'method', p.method, 'reference', p.reference,
        'months', p.months, 'period_start', p.period_start, 'period_end', p.period_end, 'paid_on', p.paid_on,
        'voided_at', p.voided_at) order by p.created_at desc)
      from public.subscription_payments p where p.org_id = p_org), '[]'));
end;
$$;

-- Vue d'ensemble super admin : met d'abord les statuts à jour, ajoute la date de fin payée
drop function if exists public.platform_overview();
create function public.platform_overview()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  perform public.refresh_subscription_statuses();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'type', o.type, 'plan', o.plan, 'subscription_status', o.subscription_status,
      'member_limit', o.member_limit, 'created_at', o.created_at, 'paid_until', o.paid_until, 'trial_ends_at', o.trial_ends_at,
      'people', (select count(*) from public.people p where p.org_id = o.id and p.active),
      'users', (select count(*) from public.memberships m where m.org_id = o.id),
      'scans_30d', (select count(*) from public.scan_events s where s.org_id = o.id and s.created_at > now() - interval '30 days'),
      'last_payment', (select jsonb_build_object('amount', sp.amount, 'currency', sp.currency, 'paid_on', sp.paid_on, 'method', sp.method)
                         from public.subscription_payments sp where sp.org_id = o.id and sp.voided_at is null
                         order by sp.created_at desc limit 1)
    ) order by o.created_at desc) from public.organizations o), '[]');
end;
$$;

-- paid_until est protégé comme les autres champs d'abonnement
create or replace function public.tg_protect_subscription()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_super_admin()
     and (new.plan, new.member_limit, new.subscription_status, new.trial_ends_at, new.created_by, new.paid_until)
         is distinct from (old.plan, old.member_limit, old.subscription_status, old.trial_ends_at, old.created_by, old.paid_until) then
    raise exception 'L''offre et l''abonnement ne peuvent être modifiés que par SMART PRESENCE.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.effective_subscription_status(text, timestamptz, timestamptz), public.refresh_subscription_statuses(),
  public.recompute_paid_until(uuid), public.record_subscription_payment(uuid, int, numeric, text, text, text, date),
  public.void_subscription_payment(uuid, text), public.set_platform_settings(numeric, text, text),
  public.org_subscription(uuid), public.platform_overview() from public, anon;
grant execute on function public.record_subscription_payment(uuid, int, numeric, text, text, text, date),
  public.void_subscription_payment(uuid, text), public.set_platform_settings(numeric, text, text),
  public.org_subscription(uuid), public.platform_overview() to authenticated;
grant select on public.platform_settings, public.subscription_payments to authenticated;
