-- =====================================================================
-- Tests SMART PRESENCE : isolation multi-tenant (RLS) et logique de pointage.
-- Exécution : psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/security_and_logic.sql
-- Tout est exécuté dans une transaction annulée à la fin (aucune donnée laissée).
-- =====================================================================
begin;

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.check(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'ÉCHEC : %', p_msg; end if;
  raise notice 'OK : %', p_msg;
end $$;

-- Utilisateurs de test
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin1@test.cd', '{"full_name":"Admin Un"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin2@test.cd', '{"full_name":"Admin Deux"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'prof@test.cd', '{"full_name":"Prof"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d1', 'eleve@test.cd', '{"full_name":"Eleve"}', 'authenticated', 'authenticated');

select pg_temp.check((select count(*) from public.profiles where email like '%@test.cd') = 4, 'profils créés automatiquement à l''inscription');

grant execute on function pg_temp.as_user(uuid), pg_temp.check(boolean, text) to authenticated, anon;
set local role authenticated;

-- ---------------- Organisations
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table ids (k text primary key, v uuid);
insert into ids values ('org1', public.create_organization('École Sainte Marie', 'school', 'Kinshasa, RDC', '+243971234567'));
select pg_temp.check((select role from public.memberships where org_id = (select v from ids where k = 'org1') and user_id = auth.uid()) = 'org_admin', 'le créateur devient administrateur');

-- Réglage du fuseau sur UTC pour un test déterministe des retards
update public.organizations set timezone = 'UTC', late_tolerance_minutes = 10, min_scan_interval_minutes = 5, working_days = '{1,2,3,4,5,6,7}' where id = (select v from ids where k = 'org1');

insert into public.units (org_id, kind, name, code) select v, 'class', '1ère Primaire A', '1P' from ids where k = 'org1' returning id;
insert into ids select 'unit1', id from public.units where name = '1ère Primaire A';

insert into public.people (org_id, kind, last_name, middle_name, first_name, unit_id)
select (select v from ids where k = 'org1'), 'pupil', n.l, n.m, n.f, (select v from ids where k = 'unit1')
from (values ('Kabila', 'Tshibanda', 'Grâce'), ('Luhata', null, 'Daniel'), ('Mbuyi', null, 'Esther')) n(l, m, f);
insert into ids select 'p_kabila', id from public.people where last_name = 'Kabila';
insert into ids select 'p_luhata', id from public.people where last_name = 'Luhata';
insert into ids select 'p_mbuyi', id from public.people where last_name = 'Mbuyi';

-- Horaire couvrant toute la journée, débutant il y a 30 minutes -> un scan maintenant = retard de ~30 min
insert into public.schedules (org_id, unit_id, name, weekdays, start_time, end_time)
select (select v from ids where k = 'org1'), (select v from ids where k = 'unit1'), 'Cours du jour', '{1,2,3,4,5,6,7}',
  greatest((now() at time zone 'UTC')::time - interval '30 minutes', time '00:00'),
  least((now() at time zone 'UTC')::time + interval '3 hours', time '23:59');

-- Génération des matricules
select pg_temp.check(public.generate_matricules((select v from ids where k = 'org1')) = 3, '3 matricules générés');
select pg_temp.check((select matricule from public.people where id = (select v from ids where k = 'p_kabila')) ~ '^1P-001/\d\d-\d\d$',
  'format de matricule 1P-001/AA-AA : ' || (select matricule from public.people where id = (select v from ids where k = 'p_kabila')));

-- ---------------- Pointage
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), 'SP1:' || (select qr_token from public.people where last_name = 'Kabila'), 'qr')) ->> 'result' = 'check_in',
  'scan QR : arrivée enregistrée');
select pg_temp.check((select status from public.attendance where person_id = (select v from ids where k = 'p_kabila')) = 'late'
  and (select late_minutes from public.attendance where person_id = (select v from ids where k = 'p_kabila')) >= 25,
  'retard détecté et calculé');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), 'SP1:' || (select qr_token from public.people where last_name = 'Kabila'), 'qr')) ->> 'result' = 'duplicate',
  'double pointage immédiat refusé');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), 'SP1:faux-jeton', 'qr')) ->> 'result' = 'unknown',
  'QR inconnu rejeté');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), lower((select matricule from public.people where last_name = 'Luhata')), 'matricule')) ->> 'result' = 'check_in',
  'pointage par matricule (insensible à la casse)');
select pg_temp.check((select count(*) from public.scan_events where org_id = (select v from ids where k = 'org1')) = 4, 'chaque tentative est journalisée');

-- Simule un scan d'arrivée il y a 10 minutes -> le scan suivant est un départ
reset role;
update public.attendance set check_in = now() - interval '10 minutes' where person_id = (select v from ids where k = 'p_kabila');
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where last_name = 'Kabila'), 'qr')) ->> 'result' = 'check_out',
  'second scan après l''intervalle minimal = départ');
select pg_temp.check((select early_departure_minutes from public.attendance where person_id = (select v from ids where k = 'p_kabila')) > 0, 'départ anticipé calculé');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where last_name = 'Kabila'), 'qr')) ->> 'result' = 'duplicate',
  'scan juste après le départ refusé (anti-doublon)');
-- Retour plus tard dans la journée : la présence est rouverte, puis un nouveau départ est pris
reset role;
update public.attendance set check_out = now() - interval '10 minutes', check_in = now() - interval '20 minutes' where person_id = (select v from ids where k = 'p_kabila');
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where last_name = 'Kabila'), 'qr')) ->> 'result' = 'return',
  'retour après départ accepté (présence prise à tout moment)');
select pg_temp.check((select check_out from public.attendance where person_id = (select v from ids where k = 'p_kabila')) is null, 'retour : présence rouverte (départ effacé)');
reset role;
update public.attendance set check_in = now() - interval '30 minutes' where person_id = (select v from ids where k = 'p_kabila');
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check(
  (public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where last_name = 'Kabila'), 'qr')) ->> 'result' = 'check_out',
  'nouveau départ après le retour');
select pg_temp.check((select count(*) from public.attendance where person_id = (select v from ids where k = 'p_kabila')) = 1, 'toujours une seule ligne de présence pour la journée');

-- Le jeton QR ne peut pas être modifié directement
do $$ begin
  update public.people set qr_token = 'abc' where last_name = 'Kabila';
  raise exception 'ÉCHEC : qr_token modifiable';
exception when insufficient_privilege then raise notice 'OK : qr_token non modifiable directement';
end $$;

-- ---------------- Demandes / clôture de journée
insert into public.absence_requests (org_id, person_id, kind, date_from, date_to, reason, submitted_by)
select (select v from ids where k = 'org1'), (select v from ids where k = 'p_mbuyi'), 'justification',
  (now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'Rendez-vous médical', auth.uid();
update public.absence_requests set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where person_id = (select v from ids where k = 'p_mbuyi');
select pg_temp.check(public.close_day((select v from ids where k = 'org1'), (now() at time zone 'UTC')::date) = 1, 'clôture : 1 personne sans pointage traitée');
-- Jours d'ouverture : un jour non ouvert (ex. samedi) ne peut pas être clôturé
update public.organizations set working_days = (select array_agg(d)::smallint[] from generate_series(1, 7) d where d <> extract(isodow from (now() at time zone 'UTC')::date))
  where id = (select v from ids where k = 'org1');
do $$ begin
  perform public.close_day((select v from ids where k = 'org1'), (now() at time zone 'UTC')::date);
  raise exception 'ÉCHEC : clôture d''un jour non ouvert';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'OK : clôture refusée un jour non ouvert (%)', left(sqlerrm, 60);
end $$;
select pg_temp.check((select working_days from public.organizations where id = (select v from ids where k = 'org1')) is not null, 'jours d''ouverture modifiables par l''administrateur');
update public.organizations set working_days = '{1,2,3,4,5,6,7}' where id = (select v from ids where k = 'org1');
-- L'administrateur ne peut pas modifier lui-même son offre ni sa limite
do $$ begin
  update public.organizations set plan = 'premium', member_limit = 999999 where id = (select v from ids where k = 'org1');
  raise exception 'ÉCHEC : l''administrateur peut changer son offre';
exception when insufficient_privilege then raise notice 'OK : offre et limite non modifiables par l''administrateur';
end $$;
select pg_temp.check((select status from public.attendance where person_id = (select v from ids where k = 'p_mbuyi')) = 'excused', 'absence justifiée approuvée => excusé');

select pg_temp.check((public.dashboard_stats((select v from ids where k = 'org1')) ->> 'present')::int = 2
  and (public.dashboard_stats((select v from ids where k = 'org1')) ->> 'late')::int = 2
  and (public.dashboard_stats((select v from ids where k = 'org1')) ->> 'early_departures')::int = 1, 'statistiques du tableau de bord');
select pg_temp.check(jsonb_array_length(public.attendance_insights((select v from ids where k = 'org1'), current_date - 30, current_date + 1, 1, 1) -> 'frequent_lates') = 2, 'analyse : retards fréquents');
select pg_temp.check(
  (select days ->> to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD') from public.monthly_register((select v from ids where k = 'org1'), current_date) where matricule = (select matricule from public.people where last_name = 'Kabila')) = 'R',
  'feuille mensuelle : retard du jour codé « R »');

-- Invitations : un enseignant et un élève lié à sa fiche
insert into public.invitations (org_id, email, role) select v, 'prof@test.cd', 'teacher' from ids where k = 'org1';
insert into public.invitations (org_id, email, role, person_id) select v, 'ELEVE@test.cd', 'pupil', (select v from ids where k = 'p_kabila') from ids where k = 'org1';

-- ---------------- Organisation 2 : isolation
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into ids values ('org2', public.create_organization('Entreprise Congo SA', 'company'));
select pg_temp.check((select count(*) from public.organizations) = 1, 'org2 ne voit que sa propre organisation');
select pg_temp.check((select count(*) from public.people) = 0, 'org2 ne voit aucune personne de org1');
select pg_temp.check((select count(*) from public.attendance) = 0, 'org2 ne voit aucune présence de org1');
select pg_temp.check((select count(*) from public.scan_events) = 0, 'org2 ne voit aucun scan de org1');
select pg_temp.check((select count(*) from public.monthly_register((select v from ids where k = 'org1'), current_date)) = 0, 'org2 ne voit pas la feuille mensuelle de org1');
select pg_temp.check((select count(*) from public.audit_logs where org_id = (select v from ids where k = 'org1')) = 0, 'org2 ne voit pas le journal de org1');
do $$ begin
  insert into public.people (org_id, kind, last_name, first_name) values ((select v from ids where k = 'org1'), 'employee', 'Intrus', 'X');
  raise exception 'ÉCHEC : insertion inter-organisation possible';
exception when insufficient_privilege then raise notice 'OK : insertion dans org1 refusée à org2';
end $$;
do $$ begin
  perform public.record_scan((select v from ids where k = 'org1'), 'x', 'qr');
  raise exception 'ÉCHEC : scan inter-organisation possible';
exception when insufficient_privilege then raise notice 'OK : scan pour org1 refusé à org2';
end $$;
do $$ begin
  perform public.dashboard_stats((select v from ids where k = 'org1'));
  raise exception 'ÉCHEC : stats inter-organisation';
exception when insufficient_privilege then raise notice 'OK : statistiques de org1 refusées à org2';
end $$;
update public.organizations set name = 'Piraté' where id = (select v from ids where k = 'org1');
select pg_temp.check(true, 'mise à jour inter-organisation sans effet (vérifiée plus bas)');

-- ---------------- Enseignant (invitation acceptée)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.check(public.accept_invitations() = 1, 'invitation de l''enseignant acceptée');
select pg_temp.check((select count(*) from public.people) = 3, 'l''enseignant voit les élèves de son école');
do $$ begin
  insert into public.people (org_id, kind, last_name, first_name) values ((select v from ids where k = 'org1'), 'pupil', 'Nouveau', 'X');
  raise exception 'ÉCHEC : enseignant peut créer des élèves';
exception when insufficient_privilege then raise notice 'OK : l''enseignant ne peut pas créer de fiche';
end $$;
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), 'inconnu', 'badge')) ->> 'result' = 'unknown', 'l''enseignant peut pointer');
update public.attendance set status = 'absent', note = 'Appel en classe' where person_id = (select v from ids where k = 'p_luhata');
select pg_temp.check((select status from public.attendance where person_id = (select v from ids where k = 'p_luhata')) = 'absent', 'l''enseignant peut marquer présent / absent (appel)');
select pg_temp.check((select count(*) from public.monthly_register((select v from ids where k = 'org1'), current_date)) = 3, 'feuille mensuelle : une ligne par membre');

-- ---------------- Élève (lié à sa fiche)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.check(public.accept_invitations() = 1, 'invitation de l''élève acceptée (e-mail insensible à la casse)');
select pg_temp.check((select count(*) from public.people) = 1, 'l''élève ne voit que sa propre fiche');
select pg_temp.check((select count(*) from public.attendance) = 1, 'l''élève ne voit que ses présences');
select pg_temp.check((select count(*) from public.monthly_register((select v from ids where k = 'org1'), current_date)) = 1, 'l''élève ne voit que sa ligne de la feuille mensuelle');
select pg_temp.check((select count(*) from public.memberships) = 1, 'l''élève ne voit que sa propre appartenance');
do $$ begin
  perform public.record_scan((select v from ids where k = 'org1'), 'x', 'qr');
  raise exception 'ÉCHEC : élève peut pointer';
exception when insufficient_privilege then raise notice 'OK : l''élève ne peut pas pointer';
end $$;
do $$ begin
  perform public.dashboard_stats((select v from ids where k = 'org1'));
  raise exception 'ÉCHEC : élève voit les statistiques';
exception when insufficient_privilege then raise notice 'OK : statistiques refusées à l''élève';
end $$;
update public.attendance set status = 'present';
reset role;
select pg_temp.check((select status from public.attendance where person_id = (select v from ids where k = 'p_kabila')) = 'late', 'l''élève ne peut pas modifier sa présence');
select pg_temp.check((select name from public.organizations where id = (select v from ids where k = 'org1')) = 'École Sainte Marie', 'org2 n''a pas pu renommer org1');
set local role authenticated;
-- L'élève peut déposer une justification pour lui-même, pas pour un autre
insert into public.absence_requests (org_id, person_id, kind, date_from, date_to, reason, submitted_by)
select (select v from ids where k = 'org1'), (select v from ids where k = 'p_kabila'), 'justification', current_date, current_date, 'Malade', auth.uid();
do $$ begin
  insert into public.absence_requests (org_id, person_id, kind, date_from, date_to, reason, submitted_by)
  select (select v from ids where k = 'org1'), (select v from ids where k = 'p_luhata'), 'justification', current_date, current_date, 'Faux', auth.uid();
  raise exception 'ÉCHEC : justification pour autrui';
exception when insufficient_privilege then raise notice 'OK : justification pour un autre élève refusée';
end $$;

-- ---------------- Limite d'abonnement
reset role;
update public.organizations set member_limit = 3 where id = (select v from ids where k = 'org1');
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  insert into public.people (org_id, kind, last_name, first_name) values ((select v from ids where k = 'org1'), 'pupil', 'Ntumba', 'Kevin');
  raise exception 'ÉCHEC : limite d''abonnement ignorée';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'OK : limite d''abonnement appliquée (%)', sqlerrm;
end $$;

-- Abonnement résilié : pointage suspendu
reset role;
update public.organizations set subscription_status = 'canceled' where id = (select v from ids where k = 'org1');
set local role authenticated;
do $$ begin
  perform public.record_scan((select v from ids where k = 'org1'), 'x', 'qr');
  raise exception 'ÉCHEC : pointage possible avec abonnement résilié';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'OK : pointage suspendu si abonnement résilié';
end $$;
reset role;
update public.organizations set subscription_status = 'active' where id = (select v from ids where k = 'org1');
set local role authenticated;

-- Journal d'activité
select pg_temp.check((select count(*) from public.audit_logs where org_id = (select v from ids where k = 'org1')) >= 5, 'journal d''activité alimenté');

-- ---------------- Localisation (26 provinces de la RDC)
update public.organizations set province = 'Nord-Kivu', city = 'Goma' where id = (select v from ids where k = 'org1');
select pg_temp.check((select province || '|' || city from public.organizations where id = (select v from ids where k = 'org1')) = 'Nord-Kivu|Goma', 'localisation : province et ville enregistrées par l''administrateur');
do $$ begin
  update public.organizations set province = 'Katanga' where id = (select v from ids where k = 'org1');
  raise exception 'ÉCHEC : province inexistante acceptée';
exception when check_violation then raise notice 'OK : localisation : ancienne province (Katanga) refusée';
end $$;

update public.people set province = 'Kasaï-Oriental', city = 'Mbuji-Mayi', address = 'Q. Bonzola' where id = (select v from ids where k = 'p_kabila');
select pg_temp.check((select province || '|' || city from public.people where id = (select v from ids where k = 'p_kabila')) = 'Kasaï-Oriental|Mbuji-Mayi', 'localisation : domicile de l''élève enregistré');
do $$ begin
  update public.people set province = 'Bandundu' where id = (select v from ids where k = 'p_kabila');
  raise exception 'ÉCHEC : province inexistante acceptée pour un élève';
exception when check_violation then raise notice 'OK : localisation : ancienne province (Bandundu) refusée pour un élève';
end $$;

-- ---------------- Abonnement payé directement (sans agrégateur)
select pg_temp.check((select monthly_price = 30 and currency = 'USD' from public.platform_settings), 'abonnement : 30 USD par mois, lisible par les clients');
do $$ begin
  perform public.record_subscription_payment((select v from ids where k = 'org1'), 1, 30, 'cash');
  raise exception 'ÉCHEC : un administrateur d''organisation enregistre son propre paiement';
exception when insufficient_privilege then raise notice 'OK : abonnement : seul SMART PRESENCE enregistre un paiement';
end $$;
do $$ begin
  update public.organizations set paid_until = now() + interval '5 years' where id = (select v from ids where k = 'org1');
  raise exception 'ÉCHEC : paid_until modifié directement';
exception when insufficient_privilege then raise notice 'OK : abonnement : date de fin non modifiable par le client';
end $$;
do $$ begin
  perform public.set_platform_settings(0, 'USD', 'gratuit');
  raise exception 'ÉCHEC : prix modifié par un client';
exception when insufficient_privilege then raise notice 'OK : abonnement : prix non modifiable par un client';
end $$;
do $$ begin
  insert into public.subscription_payments (org_id, amount, currency, method, months, period_start, period_end)
  values ((select v from ids where k = 'org1'), 50, 'USD', 'cash', 12, now(), now() + interval '1 year');
  raise exception 'ÉCHEC : insertion directe d''un paiement';
exception when insufficient_privilege then raise notice 'OK : abonnement : pas d''insertion directe de paiement';
end $$;
select pg_temp.check(public.org_subscription((select v from ids where k = 'org1')) ->> 'status' = 'active' and public.org_subscription((select v from ids where k = 'org1')) ->> 'monthly_price' = '30.00', 'abonnement : statut et prix visibles par l''administrateur');

-- Super admin
do $$ begin
  perform public.platform_overview();
  raise exception 'ÉCHEC : vue plateforme accessible';
exception when insufficient_privilege then raise notice 'OK : vue plateforme réservée au super administrateur';
end $$;
reset role;
insert into public.platform_admins values ('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select pg_temp.check(jsonb_array_length(public.platform_overview()) >= 2, 'le super administrateur voit toutes les organisations');

-- Paiements reçus, enregistrés par le super administrateur
create temp table pay (k text primary key, v uuid);
grant select, insert on pay to authenticated;
insert into pay select 'p1', (public.record_subscription_payment((select v from ids where k = 'org2'), 1, 30, 'mobile_money', 'MP-0001')).id;
select pg_temp.check((select subscription_status = 'active' and paid_until between now() + interval '27 days' and now() + interval '32 days' from public.organizations where id = (select v from ids where k = 'org2')),
  'abonnement : 1 mois payé -> actif jusqu''à dans un mois');
insert into pay select 'p2', (public.record_subscription_payment((select v from ids where k = 'org2'), 2, 60, 'cash')).id;
select pg_temp.check((select paid_until between now() + interval '88 days' and now() + interval '93 days' from public.organizations where id = (select v from ids where k = 'org2')),
  'abonnement : un nouveau paiement prolonge à partir de la fin déjà payée (3 mois)');
select pg_temp.check((select period_start = (select period_end from public.subscription_payments where id = (select v from pay where k = 'p1')) from public.subscription_payments where id = (select v from pay where k = 'p2')),
  'abonnement : les périodes se suivent sans trou ni chevauchement');
do $$ begin
  perform public.record_subscription_payment((select v from ids where k = 'org2'), 0, 50, 'cash');
  raise exception 'ÉCHEC : durée nulle acceptée';
exception when invalid_parameter_value then raise notice 'OK : abonnement : durée invalide refusée';
end $$;
do $$ begin
  perform public.record_subscription_payment((select v from ids where k = 'org2'), 1, 50, 'carte_bancaire');
  raise exception 'ÉCHEC : moyen de paiement inconnu accepté';
exception when invalid_parameter_value then raise notice 'OK : abonnement : moyen de paiement inconnu refusé';
end $$;
select public.void_subscription_payment((select v from pay where k = 'p2'), 'Saisie en double');
select pg_temp.check((select paid_until = (select period_end from public.subscription_payments where id = (select v from pay where k = 'p1')) from public.organizations where id = (select v from ids where k = 'org2')),
  'abonnement : paiement annulé -> date de fin recalculée');
select pg_temp.check((select count(*) from public.audit_logs where org_id = (select v from ids where k = 'org2') and action in ('subscription_payment', 'subscription_payment_void')) = 3,
  'abonnement : chaque paiement et annulation est journalisé');
select pg_temp.check((select monthly_price = 60 and payment_instructions = 'M-Pesa : voir contrat' from public.set_platform_settings(60, 'usd', ' M-Pesa : voir contrat ')), 'abonnement : le super administrateur fixe le prix et les instructions');
select public.set_platform_settings(30, 'USD', '');
-- Expiration automatique : période échue -> paiement en retard
reset role;
update public.organizations set paid_until = now() - interval '1 day' where id = (select v from ids where k = 'org2');
set local role authenticated;
select pg_temp.check((select (o ->> 'subscription_status') = 'past_due' from jsonb_array_elements(public.platform_overview()) o where (o ->> 'id')::uuid = (select v from ids where k = 'org2')),
  'abonnement : période échue -> paiement en retard');
reset role;
select pg_temp.check(public.effective_subscription_status('trialing', null, now() - interval '1 day') = 'past_due'
  and public.effective_subscription_status('trialing', null, now() + interval '1 day') = 'trialing'
  and public.effective_subscription_status('canceled', now() + interval '1 month', null) = 'canceled',
  'abonnement : essai échu -> en retard ; essai en cours conservé ; suspension conservée');
-- Le client voit ses paiements, pas ceux des autres
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
reset role;
delete from public.platform_admins where user_id = '00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp.check((select count(*) from public.subscription_payments) = 2 and jsonb_array_length(public.org_subscription((select v from ids where k = 'org2')) -> 'payments') = 2,
  'abonnement : l''administrateur voit l''historique de ses paiements');
do $$ begin
  perform public.org_subscription((select v from ids where k = 'org1'));
  raise exception 'ÉCHEC : abonnement d''une autre organisation visible';
exception when insufficient_privilege then raise notice 'OK : abonnement : celui d''une autre organisation est inaccessible';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); -- enseignant de org1
select pg_temp.check((select count(*) from public.subscription_payments) = 0, 'abonnement : un enseignant ne voit pas les paiements');
reset role;
insert into public.platform_admins values ('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');

-- ---------------- Suivi des parents
reset role;
update public.organizations set subscription_status = 'active' where id = (select v from ids where k = 'org1');
update public.people set parent_name = 'Maman Kabila', parent_phone = '+243 970 000 001' where id = (select v from ids where k = 'p_kabila');
create temp table ptok as select parent_token as t from public.people where id = (select v from ids where k = 'p_kabila');
grant select on ptok to anon, authenticated;
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); -- enseignant
do $$ begin
  perform public.regenerate_parent_link((select v from ids where k = 'p_kabila'));
  raise exception 'ÉCHEC : l''enseignant régénère le lien parent';
exception when insufficient_privilege then raise notice 'OK : régénération du lien parent réservée aux gestionnaires';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  update public.people set parent_token = repeat('a', 64) where id = (select v from ids where k = 'p_kabila');
  raise exception 'ÉCHEC : lien parent modifiable directement';
exception when insufficient_privilege then raise notice 'OK : lien parent non modifiable directement';
end $$;
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_kabila')), 'qr')) -> 'person' ->> 'parent_phone' = '+243 970 000 001',
  'le résultat du scan contient le WhatsApp du parent');

-- ---------------- Mode hors-ligne du scanner
reset role;
update public.organizations set member_limit = 100 where id = (select v from ids where k = 'org1');
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.people (org_id, kind, last_name, first_name, unit_id)
select (select v from ids where k = 'org1'), 'pupil', n.l, n.f, (select v from ids where k = 'unit1')
from (values ('Horsligne', 'Paul'), ('Reseau', 'Marie')) n(l, f);
insert into ids select 'p_off', id from public.people where last_name = 'Horsligne';
insert into ids select 'p_res', id from public.people where last_name = 'Reseau';
insert into ids values ('c1', '11111111-1111-4111-8111-111111111111'), ('c2', '22222222-2222-4222-8222-222222222222');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_off')), 'qr', 'test',
  now() - interval '20 minutes', (select v from ids where k = 'c1'))) ->> 'result' = 'check_in', 'hors-ligne : scan synchronisé accepté');
select pg_temp.check((select check_in from public.attendance where person_id = (select v from ids where k = 'p_off')) = now() - interval '20 minutes',
  'hors-ligne : heure réelle du scan conservée (pas l''heure de synchronisation)');
select pg_temp.check((select offline and created_at = now() - interval '20 minutes' from public.scan_events where client_id = (select v from ids where k = 'c1')),
  'hors-ligne : scan marqué « hors-ligne » dans le journal, à son heure réelle');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_off')), 'qr', 'test',
  now() - interval '20 minutes', (select v from ids where k = 'c1'))) @> '{"result": "already_synced", "synced_result": "check_in", "ok": true}', 'hors-ligne : renvoi du même scan reconnu (avec son résultat d''origine)');
select pg_temp.check((select count(*) from public.scan_events where client_id = (select v from ids where k = 'c1')) = 1
  and (select count(*) from public.attendance where person_id = (select v from ids where k = 'p_off')) = 1, 'hors-ligne : aucun double comptage après renvoi');
do $$ begin
  perform public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_res')), 'qr', 'test', now() + interval '1 hour', gen_random_uuid());
  raise exception 'ÉCHEC : scan daté dans le futur accepté';
exception when invalid_parameter_value then raise notice 'OK : hors-ligne : heure future refusée';
end $$;
do $$ begin
  perform public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_res')), 'qr', 'test', now() - interval '4 days', gen_random_uuid());
  raise exception 'ÉCHEC : scan de plus de 72 h accepté';
exception when invalid_parameter_value then raise notice 'OK : hors-ligne : antidatage de plus de 72 h refusé';
end $$;
-- Arrivée enregistrée en ligne maintenant (retard ~30 min), puis un scan hors-ligne plus ancien arrive : l'arrivée est corrigée
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_res')), 'qr')) ->> 'status' = 'late', 'hors-ligne : arrivée en ligne en retard');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_res')), 'qr', 'test',
  now() - interval '25 minutes', (select v from ids where k = 'c2'))) ->> 'result' = 'check_in', 'hors-ligne : scan antérieur accepté comme arrivée');
select pg_temp.check((select status = 'present' and late_minutes = 0 and check_in = now() - interval '25 minutes' and check_out is null from public.attendance where person_id = (select v from ids where k = 'p_res')),
  'hors-ligne : arrivée corrigée à l''heure la plus ancienne, retard recalculé (dans la tolérance)');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), 'carte-inconnue', 'badge', 'test', now() - interval '5 minutes', '33333333-3333-4333-8333-333333333333')) ->> 'result' = 'unknown'
  and (public.record_scan((select v from ids where k = 'org1'), 'carte-inconnue', 'badge', 'test', now() - interval '5 minutes', '33333333-3333-4333-8333-333333333333')) ->> 'result' = 'already_synced',
  'hors-ligne : carte inconnue refusée une seule fois');

do $$ begin
  update public.organizations set card_fields = '{birth_date,mot_de_passe}' where id = (select v from ids where k = 'org1');
  raise exception 'ÉCHEC : information de carte inconnue acceptée';
exception when check_violation then raise notice 'OK : cartes : seules les informations prévues peuvent être imprimées';
end $$;
-- ---------------- Année scolaire : expiration des cartes et nouvelle année
create temp table oldcard as select qr_token as t, (select count(*) from public.audit_logs where entity = 'people') as audits from public.people where id = (select v from ids where k = 'p_kabila');
update public.organizations set academic_year = '2026-2027', academic_year_end = current_date - 1 where id = (select v from ids where k = 'org1');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select t from oldcard), 'qr')) ->> 'result' = 'expired'
  and (public.record_scan((select v from ids where k = 'org1'), (select matricule from public.people where id = (select v from ids where k = 'p_kabila')), 'matricule')) ->> 'result' = 'expired',
  'année scolaire : après la date de fin, cartes et matricules refusés (carte expirée)');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select t from oldcard), 'qr')) ->> 'message' like 'Année 2026-2027 terminée le %',
  'année scolaire : message indiquant l''année et la date de fin');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
do $$ begin
  perform public.start_new_academic_year((select v from ids where k = 'org1'), '2027-2028', current_date + 300);
  raise exception 'ÉCHEC : un enseignant démarre la nouvelle année';
exception when insufficient_privilege then raise notice 'OK : année scolaire : seul l''administrateur ou le directeur démarre la nouvelle année';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.start_new_academic_year((select v from ids where k = 'org1'), '2027-2029', current_date + 300);
  raise exception 'ÉCHEC : année invalide acceptée';
exception when invalid_parameter_value then raise notice 'OK : année scolaire : format d''année invalide refusé';
end $$;
do $$ begin
  perform public.start_new_academic_year((select v from ids where k = 'org1'), '2027-2028', current_date - 1);
  raise exception 'ÉCHEC : date de fin passée acceptée';
exception when invalid_parameter_value then raise notice 'OK : année scolaire : date de fin passée refusée';
end $$;
select pg_temp.check((public.start_new_academic_year((select v from ids where k = 'org1'), '2027-2028', current_date + 300) ->> 'cards')::int
  = (select count(*) from public.people where org_id = (select v from ids where k = 'org1')), 'année scolaire : nouvelle carte pour chaque membre');
select pg_temp.check((select academic_year = '2027-2028' and academic_year_end = current_date + 300 from public.organizations where id = (select v from ids where k = 'org1'))
  and (select count(*) from public.people where id = (select v from ids where k = 'p_kabila') and active and matricule is not null) = 1,
  'année scolaire : compte, membres et matricules conservés, nouvelle période enregistrée');
select pg_temp.check((select qr_token <> (select t from oldcard) from public.people where id = (select v from ids where k = 'p_kabila')), 'année scolaire : QR de la carte changé');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select t from oldcard), 'qr')) ->> 'result' = 'expired_card'
  and (public.record_scan((select v from ids where k = 'org1'), (select t from oldcard), 'qr')) ->> 'message' like 'Ancienne carte (année 2026-2027)%',
  'année scolaire : l''ancienne carte est refusée avec un message clair');
select pg_temp.check((public.record_scan((select v from ids where k = 'org1'), (select qr_token from public.people where id = (select v from ids where k = 'p_kabila')), 'qr')) ->> 'result'
  not in ('expired', 'expired_card', 'unknown'), 'année scolaire : la nouvelle carte est acceptée');
select pg_temp.check((select count(*) from public.retired_cards) = 0, 'année scolaire : anciens jetons non lisibles directement');
select pg_temp.check((select count(*) from public.audit_logs where entity = 'people') = (select audits from oldcard)
  and (select count(*) from public.audit_logs where action = 'new_academic_year' and org_id = (select v from ids where k = 'org1')) = 1,
  'année scolaire : une seule ligne de journal pour le changement d''année');
reset role;
set local role authenticated;

-- Anonyme : aucun accès, sauf la vue parent avec le bon jeton
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.check((select count(*) from public.people) = 0, 'anonyme : aucune donnée');
select pg_temp.check(public.parent_view((select t from ptok)) -> 'person' ->> 'first_name' = 'Grâce', 'parent : vue de son enfant avec le lien secret');
select pg_temp.check(public.parent_view((select t from ptok)) -> 'person' ->> 'parent_name' = 'Maman Kabila', 'parent : salutation personnalisée');
select pg_temp.check(public.parent_view((select t from ptok))::text not like '%qr_token%' and public.parent_view((select t from ptok))::text not like '%970%', 'parent : ni QR ni téléphone dans la vue publique');
select pg_temp.check(jsonb_array_length(public.parent_view((select t from ptok)) -> 'today_sessions') = 1, 'parent : pointage du jour visible');
select pg_temp.check(public.parent_view(repeat('0', 64)) is null and public.parent_view('x'' or 1=1') is null, 'parent : jeton inconnu ou invalide refusé');
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check(public.regenerate_parent_link((select v from ids where k = 'p_kabila')) <> (select t from ptok), 'gestionnaire : lien parent régénéré');
select pg_temp.check(public.parent_view((select t from ptok)) is null, 'ancien lien parent désactivé après régénération');
reset role;

rollback;
\echo '=== TOUS LES TESTS SONT PASSÉS ==='
