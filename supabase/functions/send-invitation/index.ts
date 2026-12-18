// SMART PRESENCE — Envoi d'une invitation par e-mail (Supabase Edge Function, Deno, sans dépendance).
// 1. L'invitation est lue AVEC le jeton de l'appelant : la RLS garantit qu'il est gestionnaire de
//    l'établissement concerné (sinon elle est invisible et rien n'est envoyé).
// 2. L'e-mail part par Supabase Auth (modèle « Invite user », SMTP configuré dans Supabase) avec un
//    lien personnel vers /accept-invite où la personne choisit son mot de passe.
// 3. Si l'adresse a déjà un compte, aucun e-mail n'est nécessaire : l'accès est ajouté
//    automatiquement à sa prochaine connexion (fonction accept_invitations).

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const ROLE_LABELS: Record<string, string> = {
  org_admin: "administrateur d'établissement", director: 'directeur', hr_manager: 'responsable RH', teacher: 'enseignant',
  professor: 'professeur', supervisor: 'surveillant', employee: 'employé', student: 'étudiant', pupil: 'élève',
}
const RESEND_DELAY_MS = 60_000 // anti-abus : un envoi par minute et par invitation

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  // Clés historiques (JWT) ou nouvelles clés (sb_publishable_… / sb_secret_…) selon le projet
  const firstKey = (name: string) => { try { return Object.values(JSON.parse(Deno.env.get(name) ?? '{}'))[0] as string | undefined } catch { return undefined } }
  const ANON = Deno.env.get('SUPABASE_ANON_KEY') || firstKey('SUPABASE_PUBLISHABLE_KEYS')
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || firstKey('SUPABASE_SECRET_KEYS')
  if (!SERVICE || !ANON) return json({ error: 'Envoi des e-mails non configuré côté serveur.' }, 503)

  const auth = req.headers.get('Authorization')
  if (!auth?.startsWith('Bearer ')) return json({ error: 'Authentification requise' }, 401)

  let body: { invitation_id?: string; app_url?: string }
  try { body = await req.json() } catch { return json({ error: 'Requête invalide' }, 400) }
  const id = body.invitation_id ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Invitation invalide' }, 400)
  let appOrigin: string
  try { appOrigin = new URL(body.app_url ?? req.headers.get('origin') ?? '').origin } catch { return json({ error: "Adresse de l'application invalide" }, 400) }

  // 1. Lecture avec les droits de l'appelant (RLS : gestionnaires de l'établissement uniquement)
  const r = await fetch(`${SUPABASE_URL}/rest/v1/invitations?id=eq.${id}&select=id,email,role,accepted_at,sent_at,send_count,org:organizations(name)`, {
    headers: { apikey: ANON, Authorization: auth },
  })
  if (r.status === 401) return json({ error: 'Session expirée : reconnectez-vous.' }, 401)
  const rows = r.ok ? await r.json() : []
  const inv = rows[0]
  if (!inv) return json({ error: 'Invitation introuvable ou non autorisée.' }, 403)
  if (inv.accepted_at) return json({ status: 'accepted', message: 'Invitation déjà acceptée.' })
  if (inv.sent_at && Date.now() - Date.parse(inv.sent_at) < RESEND_DELAY_MS) {
    return json({ error: "E-mail déjà envoyé il y a moins d'une minute : patientez avant de le renvoyer." }, 429)
  }

  // Une clé secrète « sb_secret_… » n'est pas un JWT : elle passe seulement dans l'en-tête apikey
  const admin: Record<string, string> = SERVICE.startsWith('eyJ')
    ? { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
    : { apikey: SERVICE, 'Content-Type': 'application/json' }
  const record = (patch: Record<string, unknown>) =>
    fetch(`${SUPABASE_URL}/rest/v1/invitations?id=eq.${id}`, { method: 'PATCH', headers: { ...admin, Prefer: 'return=minimal' }, body: JSON.stringify(patch) })

  // 2. Envoi par Supabase Auth (crée le compte « invité » et envoie le lien personnel)
  const orgName = inv.org?.name ?? 'SMART PRESENCE'
  const send = await fetch(`${SUPABASE_URL}/auth/v1/invite?redirect_to=${encodeURIComponent(appOrigin + '/accept-invite')}`, {
    method: 'POST',
    headers: admin,
    body: JSON.stringify({ email: inv.email, data: { invited_org: orgName, invited_role: ROLE_LABELS[inv.role] ?? inv.role } }),
  })
  if (send.ok) {
    await record({ sent_at: new Date().toISOString(), send_count: (inv.send_count ?? 0) + 1, send_error: null })
    return json({ status: 'sent', message: `Invitation envoyée par e-mail à ${inv.email}.` })
  }
  const err = await send.json().catch(() => ({}))
  const code = err.error_code ?? err.code
  const msg = String(err.msg ?? err.message ?? err.error_description ?? send.statusText)
  // 3. Compte déjà existant : accès ajouté à la prochaine connexion
  if (code === 'email_exists' || /already been registered|already registered/i.test(msg)) {
    await record({ send_error: null })
    return json({ status: 'existing_user', message: `${inv.email} a déjà un compte : l'accès sera ajouté automatiquement à sa prochaine connexion.` })
  }
  const reason = code === 'over_email_send_rate_limit' || send.status === 429
    ? "Limite d'envoi d'e-mails atteinte sur le serveur (configurez un service SMTP dans Supabase pour lever la limite)."
    : `Envoi refusé par le serveur d'e-mails : ${msg}`
  await record({ send_error: reason })
  return json({ error: reason }, 502)
})
