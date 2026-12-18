-- Localisation de l'établissement : province de la RDC (26 provinces) et ville / commune.
alter table public.organizations
  add column province text check (province is null or province in (
    'Bas-Uele', 'Équateur', 'Haut-Katanga', 'Haut-Lomami', 'Haut-Uele', 'Ituri', 'Kasaï', 'Kasaï-Central',
    'Kasaï-Oriental', 'Kinshasa', 'Kongo-Central', 'Kwango', 'Kwilu', 'Lomami', 'Lualaba', 'Mai-Ndombe',
    'Maniema', 'Mongala', 'Nord-Kivu', 'Nord-Ubangi', 'Sankuru', 'Sud-Kivu', 'Sud-Ubangi', 'Tanganyika',
    'Tshopo', 'Tshuapa')),
  add column city text check (city is null or char_length(trim(city)) between 1 and 80);

-- Vue super admin : ajoute la province et la ville
create or replace function public.platform_overview()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Réservé au super administrateur' using errcode = '42501'; end if;
  perform public.refresh_subscription_statuses();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'type', o.type, 'plan', o.plan, 'subscription_status', o.subscription_status,
      'member_limit', o.member_limit, 'created_at', o.created_at, 'paid_until', o.paid_until, 'trial_ends_at', o.trial_ends_at,
      'province', o.province, 'city', o.city,
      'people', (select count(*) from public.people p where p.org_id = o.id and p.active),
      'users', (select count(*) from public.memberships m where m.org_id = o.id),
      'scans_30d', (select count(*) from public.scan_events s where s.org_id = o.id and s.created_at > now() - interval '30 days'),
      'last_payment', (select jsonb_build_object('amount', sp.amount, 'currency', sp.currency, 'paid_on', sp.paid_on, 'method', sp.method)
                         from public.subscription_payments sp where sp.org_id = o.id and sp.voided_at is null
                         order by sp.created_at desc limit 1)
    ) order by o.created_at desc) from public.organizations o), '[]');
end;
$$;
