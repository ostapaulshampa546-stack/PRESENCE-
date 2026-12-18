-- Tarif de l'abonnement : 30 $ par mois (payé directement à SMART PRESENCE).
alter table public.platform_settings alter column monthly_price set default 30;
update public.platform_settings set monthly_price = 30, updated_at = now() where id and monthly_price = 50;
