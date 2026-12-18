-- =====================================================================
-- Envoi automatique des invitations par e-mail (Edge Function « send-invitation »)
-- Suivi de l'envoi : date, nombre d'envois, dernière erreur. Ces colonnes ne sont écrites
-- que par la fonction serveur (clé de service) : aucune politique de mise à jour pour les utilisateurs.
-- =====================================================================
alter table public.invitations
  add column if not exists sent_at timestamptz,
  add column if not exists send_count int not null default 0,
  add column if not exists send_error text;
