// SMART PRESENCE — Assistant IA (Supabase Edge Function, Deno)
// Analyse les statistiques de présence de l'organisation de l'utilisateur et répond en français.
// Les données sont lues AVEC le jeton de l'utilisateur : la RLS garantit qu'il ne voit que son organisation.
import Anthropic from 'npm:@anthropic-ai/sdk@^1.22.0'
import { createClient } from 'npm:@supabase/supabase-js@^2.120.1'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const SYSTEM = `Tu es l'assistant intelligent de SMART PRESENCE, une plateforme de gestion des présences pour écoles, universités et entreprises.
Tu aides les administrateurs, directeurs, responsables RH et enseignants à comprendre leurs données de présence.
Règles :
- Réponds toujours en français, de façon claire, structurée et concise (titres courts, listes à puces).
- Appuie-toi UNIQUEMENT sur les données JSON fournies. N'invente jamais de chiffre, de nom ou de tendance. Si une donnée manque, dis-le.
- Signale les absences répétitives et les retards fréquents en citant les personnes et les chiffres exacts.
- Propose des recommandations concrètes et réalistes (convocation des parents, entretien RH, ajustement des horaires, rappel du règlement…).
- Pour les questions administratives générales (procédures, bonnes pratiques), réponds de manière prudente et générale, en rappelant de vérifier le règlement intérieur ou la législation locale.
- Respecte la confidentialité : ne mentionne que les informations nécessaires.`

type ChatTurn = { role: 'user' | 'assistant'; content: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ error: "L'assistant IA n'est pas configuré (clé ANTHROPIC_API_KEY manquante côté serveur)." }, 503)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'Authentification requise' }, 401)

  let body: { org_id?: string; question?: string; from?: string; to?: string; history?: ChatTurn[] }
  try { body = await req.json() } catch { return json({ error: 'Requête invalide' }, 400) }
  const { org_id, question } = body
  if (!org_id || !question || typeof question !== 'string' || question.length > 2000) {
    return json({ error: 'Paramètres invalides (org_id et question requis, 2000 caractères max.)' }, 400)
  }
  const to = body.to ?? new Date().toISOString().slice(0, 10)
  const from = body.from ?? new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })

  const [org, stats, insights] = await Promise.all([
    supabase.from('organizations').select('name, type, timezone, late_tolerance_minutes, academic_year').eq('id', org_id).single(),
    supabase.rpc('dashboard_stats', { p_org: org_id }),
    supabase.rpc('attendance_insights', { p_org: org_id, p_from: from, p_to: to, p_min_absences: 2, p_min_lates: 2 }),
  ])
  // Les RPC refusent l'accès si l'utilisateur n'est pas membre du personnel de cette organisation
  if (org.error || stats.error || insights.error) return json({ error: 'Accès refusé à ces données' }, 403)

  const history = (body.history ?? []).filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string').slice(-8)

  const client = new Anthropic({ apiKey })
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `Données de l'organisation (JSON) :\n${JSON.stringify({ organisation: org.data, aujourd_hui: stats.data, periode: insights.data })}\n\nJe vais te poser des questions sur ces données.`,
        },
        { role: 'assistant', content: "Bien reçu. J'ai les données de présence de votre organisation. Quelle est votre question ?" },
        ...history,
        { role: 'user', content: question },
      ],
    })
    if (response.stop_reason === 'refusal') {
      return json({ error: "L'assistant n'a pas pu répondre à cette demande. Reformulez votre question." }, 422)
    }
    const answer = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim()
    return json({ answer, model: response.model })
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: "L'assistant est très sollicité, réessayez dans un instant." }, 429)
    if (err instanceof Anthropic.AuthenticationError) return json({ error: "Clé API de l'assistant invalide (configuration serveur)." }, 502)
    if (err instanceof Anthropic.APIError) return json({ error: `Erreur du service IA (${err.status ?? 'réseau'})` }, 502)
    return json({ error: 'Erreur interne' }, 500)
  }
})
