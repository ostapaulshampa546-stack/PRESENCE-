# SMART PRESENCE

**Plateforme SaaS de gestion intelligente des présences** pour écoles, universités et entreprises.
Pointage par carte QR, matricule ou badge, horodaté et protégé contre les doubles pointages, avec
tableaux de bord en temps réel, justifications, congés, rapports et assistant IA.

![Tableau de bord](docs/screenshots/06-tableau-de-bord.png)

## Fonctionnalités

| Domaine | Ce qui est implémenté |
|---|---|
| **Multi-tenant** | Chaque organisation crée son compte et son espace. Isolation stricte par **Row Level Security** PostgreSQL (vérifiée par des tests). |
| **Types d'organisation** | École (classes, sections, options, cycles), Université (facultés, départements, promotions, cours), Entreprise (départements, services, responsables hiérarchiques). Le vocabulaire de l'interface s'adapte. |
| **Pointage** | Caméra (QR), lecteur externe, matricule, badge RFID/code-barres (lecteur USB en mode clavier). 1er scan = arrivée, scan suivant = départ. Calcul automatique des **retards**, **départs anticipés** et **heures supplémentaires** selon l'horaire applicable. |
| **Mode hors-ligne** | Sans réseau, le scanner continue : chaque scan (caméra, lecteur, matricule, badge) est gardé sur l'appareil avec son **heure exacte**, le nom de l'élève s'affiche grâce à un annuaire local (jetons QR et badges stockés uniquement en empreinte SHA-256), les doubles scans sont bloqués localement. Au retour du réseau, envoi automatique dans l'ordre ; le serveur enregistre l'heure réelle du scan, refuse l'heure future et les scans de plus de 72 h, et un **identifiant unique par scan** empêche tout double comptage même si une réponse se perd. L'application se rouvre sans réseau (service worker) une fois visitée en ligne. |
| **Anti-fraude** | QR code = jeton secret aléatoire (≠ matricule), régénérable en cas de perte. Intervalle anti-double pointage configurable, verrou transactionnel par personne, **journal de toutes les tentatives** (y compris refusées). Le pointage est exécuté côté serveur (fonction SQL), jamais par le navigateur. |
| **Membres** | Élèves, étudiants, enseignants, professeurs, employés : fiche complète, photo, archivage, recherche, filtres, export Excel (CSV). **Génération des matricules** (ex. `1P-001/26-27`). |
| **Cartes** | Cartes recto/verso avec photo et QR code, impression en lot ou à l'unité, téléchargement du QR. |
| **Horaires** | Par unité ou globaux, jours de la semaine, tolérance de retard, salle, enseignant. |
| **Présences** | Registre journalier par unité, correction manuelle, **clôture de journée** (enregistre les absents ; excusés ou en congé si une demande approuvée couvre la date), export Excel, impression / PDF. |
| **Suivi parent (WhatsApp)** | Chaque élève a un **lien de suivi personnel** pour son parent : page publique sans compte ni application (arrivée, départ, retard, calendrier du mois, taux de présence), actualisée automatiquement, sans photo ni QR exposés, révocable (« Régénérer le lien »). Bouton **« Prévenir le parent »** après chaque scan et **« Prévenir les parents »** des absents / retardataires depuis le tableau : WhatsApp s'ouvre avec le message pré-rempli (numéro local converti en +243…), envoyé depuis le WhatsApp de l'école — aucun abonnement SMS. |
| **Justifications & congés** | Dépôt avec pièce justificative (PDF/image), approbation / refus. Une approbation transforme automatiquement les absences en « excusé » / « congé ». |
| **Tableau de bord** | Effectif, présents, absents, retards, départs anticipés, taux de présence, graphiques sur 7 jours, historique des pointages. **Actualisation en temps réel** (Supabase Realtime) et rafraîchissement périodique de secours. |
| **Rapports** | Période libre : taux par unité, par jour de semaine, absences répétitives, retards fréquents, recommandations automatiques, export. |
| **Assistant IA** | Analyse automatique locale (sans service externe) + assistant conversationnel (Claude, via une Edge Function) qui répond en français sur les données de l'organisation, avec la RLS appliquée. |
| **Rôles** | Super administrateur, administrateur d'établissement, directeur, responsable RH, enseignant, professeur, surveillant, employé, étudiant, élève. Permissions appliquées **dans la base** (RLS + fonctions), l'interface ne fait que masquer. |
| **Utilisateurs** | Invitations **envoyées automatiquement par e-mail** (modèle en français, Edge Function `send-invitation`) : la personne clique sur le lien, choisit son mot de passe et arrive directement dans l'établissement avec son rôle (et sa fiche, pour un élève ou un employé). Suivi de l'envoi, bouton « Renvoyer » (1 envoi par minute au plus), compte déjà existant rattaché sans e-mail à sa prochaine connexion. |
| **Espace personnel** | L'élève, l'étudiant ou l'employé voit sa carte, son historique et dépose ses demandes. |
| **Localisation (RDC)** | Les **26 provinces** de la RDC et leurs villes / localités (chef-lieu proposé automatiquement, communes pour Kinshasa, saisie libre possible). Le choix de la province règle le fuseau horaire (ouest : UTC+1, est : UTC+2). Province et ville visibles par le super administrateur pour chaque client. Chaque élève / membre a aussi son **domicile** (province, ville ou commune, adresse), proposé par défaut dans la province de l'établissement, affiché sur sa fiche, filtrable par province et inclus dans l'export Excel. |
| **Année scolaire et cartes** | L'établissement fixe la **date de fin d'année** (Paramètres) : après cette date les cartes expirent et tout pointage est refusé (« Carte expirée »), y compris hors-ligne, avec un bandeau pour l'équipe. **« Démarrer la nouvelle année »** (administrateur ou directeur) conserve le compte, les membres, classes, matricules et l'historique, génère une nouvelle carte (nouveau QR) pour chaque membre, et refuse les anciennes cartes avec un message clair. Sur la page des cartes, l'école **modifie les coordonnées** d'un élève directement sous sa carte et choisit les informations imprimées (date de naissance, parent et son numéro, domicile, téléphone). La carte indique « Valable jusqu'au … ». |
| **Abonnement (30 $ / mois, payé directement)** | Pas d'agrégateur ni de paiement en ligne : le client paie directement SMART PRESENCE (espèces, Mobile Money, virement). Le super administrateur **enregistre le paiement reçu** (durée, montant, moyen, référence) : l'abonnement est prolongé à partir de la fin déjà payée, sans trou ni chevauchement. Une saisie erronée peut être annulée (motif obligatoire, date de fin recalculée). Tout est journalisé. Le client voit dans Paramètres son statut, la date de fin, les **instructions de paiement** (saisies par le super administrateur) et ses reçus ; un bandeau le prévient 7 jours avant l'échéance puis à l'expiration (« Paiement en retard »). Le prix, la devise et la limite de membres sont modifiables par le super administrateur ; une suspension bloque les pointages. |
| **Sécurité / traçabilité** | Journal d'activité automatique (créations, modifications, suppressions, clôtures), sessions Supabase Auth, validation des formulaires côté client **et** contraintes côté base. |

## Architecture

```
web/                      Application React + TypeScript + Tailwind CSS (Vite)
  src/pages/              Écrans (tableau de bord, scanner, membres, présences, …)
  src/context/            Session, organisation courante, rôle
  src/lib/                Client Supabase typé, libellés/permissions, formatage, analyses
  e2e/e2e.cjs             Test de bout en bout (Playwright)
  e2e/e2e-extended.cjs    Test de bout en bout étendu (modules, cas limites)
supabase/
  migrations/             Schéma PostgreSQL, RLS, fonctions métier (pointage, clôture, stats…)
  functions/ai-assistant/ Edge Function de l'assistant IA (Claude)
  functions/send-invitation/ Edge Function d'envoi des invitations par e-mail (sans dépendance)
  templates/invite.html   Modèle d'e-mail d'invitation en français
  tests/                  Tests SQL de sécurité et de logique métier
docs/screenshots/         Captures produites par le test de bout en bout
```

Principe : **toute règle métier sensible vit dans la base** (`record_scan`, `close_day`,
`generate_matricules`, `dashboard_stats`, `attendance_insights`…), en `security definer` avec
vérification explicite du rôle. Le navigateur ne peut ni fabriquer un pointage, ni lire les
données d'une autre organisation, même en appelant l'API directement.

## Démarrage en local

Prérequis : Node.js 20+, Docker, [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
# 1. Base de données, authentification, stockage, temps réel
supabase start                 # applique automatiquement supabase/migrations
# 2. Application web
cd web
cp .env.example .env.local     # renseigner l'URL et la clé publique affichées par `supabase start`
npm install
npm run dev                    # http://127.0.0.1:5173
```

Créez un compte, puis enregistrez votre établissement : vous en devenez administrateur.

**Super administrateur de la plateforme** (accès à toutes les organisations et aux abonnements) :

```sql
insert into public.platform_admins (user_id)
select id from auth.users where email = 'votre-email@exemple.com';
```

## Assistant IA

L'analyse automatique fonctionne sans configuration. Pour l'assistant conversationnel :

```bash
supabase secrets set ANTHROPIC_API_KEY=...     # clé API Anthropic (console.anthropic.com)
supabase functions deploy ai-assistant
```

Sans clé, l'interface affiche un message clair et l'analyse automatique reste disponible.

## Tests

```bash
# Sécurité (isolation multi-tenant, rôles) et logique de pointage — 115 vérifications
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/security_and_logic.sql

# Parcours complet dans un vrai navigateur — 24 étapes (nécessite `supabase start` et `npm run dev`)
node web/e2e/e2e.cjs

# Parcours étendu — 31 étapes : structure, horaires, édition/archivage/suppression de membres,
# exports CSV, carte perdue (QR régénéré), badge, 10 scans simultanés, temps réel,
# correction manuelle, colonnes Présent / Absent, impression, retour après départ, feuille mensuelle, samedi facultatif, lecteur QR externe (USB / sans fil), fiche de présence après scan, suivi parent WhatsApp (page publique, lien révocable), invitations par e-mail (lu dans Mailpit), justificatif PDF + refus, mot de passe oublié (e-mail lu
# dans Mailpit, http://127.0.0.1:54324), multi-organisation, abonnement payé directement (paiement enregistré, annulation, reçus, rappel), université, entreprise
node web/e2e/e2e-extended.cjs

# Mode hors-ligne — 6 étapes, sur la version de production (service worker actif)
npm --prefix web run build && (cd web && npx vite preview --port 4173 --strictPort) &
node web/e2e/e2e-offline.cjs

# Typage + build de production
cd web && npm run build
```

## Mise en production

1. Créez un projet sur [supabase.com](https://supabase.com), puis `supabase link --project-ref <ref>` et `supabase db push`.
2. Dans *Authentication → URL Configuration*, définissez l'URL du site (et activez la confirmation des e-mails, avec un fournisseur SMTP).
3. Déployez `web/` sur Vercel, Netlify ou tout hébergement statique (`npm run build` → `dist/`), avec `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. Configurez la réécriture de toutes les routes vers `index.html`.
4. La caméra du scanner nécessite **HTTPS** (fourni par ces hébergeurs).
5. Activez les sauvegardes (Point-in-Time Recovery) selon votre offre Supabase.

## Limites actuelles (prochaines étapes)

- **Paiement en ligne** volontairement absent : les abonnements sont payés directement et enregistrés par le super administrateur. Un compte « Paiement en retard » continue de pointer ; seule la suspension (manuelle) bloque les pointages.
- **E-mails en production** : le serveur d'e-mails intégré de Supabase n'envoie qu'aux membres de l'équipe du projet Supabase, avec une limite très basse (quelques e-mails par heure). Pour inviter de vrais utilisateurs, configurez un SMTP (Brevo, Resend, Mailjet…) dans Supabase → Authentication → Emails → SMTP Settings, et collez le modèle `supabase/templates/invite.html` dans « Invite user » (sujet : `Invitation à rejoindre {{ .Data.invited_org }} sur SMART PRESENCE`).
- **Double authentification (2FA)** : non activée dans l'interface (Supabase Auth la prend en charge, à brancher).
- **Export Excel** au format CSV (s'ouvre dans Excel) ; export PDF via l'impression du navigateur.
- **Assistant IA** : les cas d'erreur ont été testés (clé absente, clé invalide, accès à une autre organisation) ; une réponse complète n'a pas pu être testée ici faute de clé API.
- **Suivi parent** : les messages WhatsApp sont préparés (liens `wa.me` vérifiés par les tests) mais l'envoi lui-même est fait par une personne de l'école, depuis son téléphone ; pas d'envoi automatique (cela nécessiterait l'API WhatsApp Business, payante).
- **Mode hors-ligne** : réservé au scanner (les autres pages ont besoin du réseau). L'appareil doit avoir ouvert l'application une fois avec du réseau. Testé dans Chromium (coupure réseau simulée), pas encore sur un vrai téléphone en zone sans couverture.
