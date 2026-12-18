import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigured = Boolean(url && key)

// Lien d'invitation : si Supabase a renvoyé vers l'accueil (adresse de redirection non autorisée),
// on ouvre quand même la page où la personne choisit son mot de passe.
if (typeof window !== 'undefined' && /[#&]type=invite\b/.test(window.location.hash) && window.location.pathname !== '/accept-invite') {
  window.history.replaceState(null, '', '/accept-invite' + window.location.hash)
}

export const supabase = createClient<Database>(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row']
export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T]

/** Message d'erreur lisible en français à partir d'une erreur Supabase / Postgres. */
export function errorMessage(err: unknown): string {
  if (!err) return 'Erreur inconnue'
  const e = err as { message?: string; code?: string }
  const msg = e.message ?? String(err)
  if (e.code === '23505' || msg.includes('duplicate key')) {
    if (msg.includes('matricule')) return 'Ce matricule est déjà utilisé.'
    if (msg.includes('badge')) return 'Ce code badge est déjà utilisé.'
    if (msg.includes('invitations')) return 'Une invitation existe déjà pour cet e-mail.'
    return 'Cet élément existe déjà.'
  }
  if (e.code === '42501' || msg.includes('row-level security')) return msg.includes('row-level security') ? 'Action non autorisée pour votre rôle.' : msg
  if (msg === 'Invalid login credentials') return 'Identifiants incorrects.'
  if (msg.includes('Email not confirmed')) return 'Adresse e-mail non confirmée. Vérifiez votre boîte de réception.'
  if (msg.includes('User already registered')) return 'Un compte existe déjà avec cet e-mail.'
  if (msg.includes('Password should be at least')) return 'Le mot de passe doit contenir au moins 8 caractères.'
  if (msg.includes('Failed to fetch')) return 'Connexion au serveur impossible. Vérifiez votre réseau.'
  return msg
}

/** URL signée temporaire pour un fichier privé du bucket « media ». */
const urlCache = new Map<string, { url: string; exp: number }>()
export async function mediaUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null
  const cached = urlCache.get(path)
  if (cached && cached.exp > Date.now()) return cached.url
  const { data } = await supabase.storage.from('media').createSignedUrl(path, 3600)
  if (!data?.signedUrl) return null
  urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 })
  return data.signedUrl
}
