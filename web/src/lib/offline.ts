// Mode hors-ligne du scanner.
// - File d'attente des scans faits sans réseau (localStorage, par établissement), envoyée au retour
//   de la connexion avec l'heure réelle du scan et un identifiant unique (jamais compté deux fois).
// - Annuaire local minimal pour afficher le nom de la personne scannée sans réseau. Les jetons QR et
//   codes de badge n'y sont stockés que sous forme d'empreinte SHA-256 (jamais en clair).

import { supabase, errorMessage } from './supabase'

export type Method = 'qr' | 'matricule' | 'badge'
export type QueuedScan = {
  id: string // identifiant unique envoyé au serveur (p_client_id)
  fallbackId?: string // 2e tentative « matricule » d'un code de lecteur externe inconnu comme badge
  value: string
  method: Method
  device: string
  at: string // heure réelle du scan (ISO)
  name?: string // nom trouvé dans l'annuaire local
  personId?: string
  error?: string // refus définitif du serveur (ex. scan de plus de 72 h)
}
export type SyncedScan = { id: string; name?: string; at: string; ok: boolean; message: string }
type RosterEntry = { id: string; name: string; unit: string | null }
type Roster = { updatedAt: string; people: RosterEntry[]; qr: Record<string, number>; badge: Record<string, number>; matricule: Record<string, number> }

const qKey = (org: string) => `sp.offline.queue.${org}`
const rKey = (org: string) => `sp.offline.roster.${org}`
const EVT = 'sp-offline-queue'

export function loadQueue(org: string): QueuedScan[] {
  try { return JSON.parse(localStorage.getItem(qKey(org)) ?? '[]') } catch { return [] }
}
function saveQueue(org: string, q: QueuedScan[]) {
  localStorage.setItem(qKey(org), JSON.stringify(q))
  window.dispatchEvent(new CustomEvent(EVT, { detail: org }))
}
export function onQueueChange(cb: () => void) {
  const h = () => cb()
  window.addEventListener(EVT, h)
  window.addEventListener('storage', h) // autre onglet
  return () => { window.removeEventListener(EVT, h); window.removeEventListener('storage', h) }
}
export function enqueue(org: string, scan: Omit<QueuedScan, 'id'> & { id?: string }): QueuedScan {
  const item = { ...scan, id: scan.id ?? crypto.randomUUID() }
  saveQueue(org, [...loadQueue(org), item])
  return item
}
export function removeQueued(org: string, id: string) {
  saveQueue(org, loadQueue(org).filter((x) => x.id !== id))
}

/** Erreur due au réseau (et non un refus du serveur) : le scan doit être mis en attente. */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const msg = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err)
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|ERR_INTERNET|ERR_NETWORK/i.test(msg)
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}
const normQr = (v: string) => (v.startsWith('SP1:') ? v.slice(4) : v).trim()

/** Télécharge l'annuaire des membres actifs pour l'affichage hors-ligne. */
export async function refreshRoster(org: string): Promise<number | null> {
  const [p, u] = await Promise.all([
    supabase.from('people').select('id, last_name, middle_name, first_name, matricule, badge_code, qr_token, unit_id').eq('org_id', org).eq('active', true),
    supabase.from('units').select('id, name').eq('org_id', org),
  ])
  if (p.error || !p.data) return null
  const units = new Map((u.data ?? []).map((x) => [x.id, x.name]))
  const roster: Roster = { updatedAt: new Date().toISOString(), people: [], qr: {}, badge: {}, matricule: {} }
  await Promise.all(p.data.map(async (x, i) => {
    roster.people[i] = { id: x.id, name: [x.last_name, x.middle_name, x.first_name].filter(Boolean).join(' '), unit: x.unit_id ? units.get(x.unit_id) ?? null : null }
    roster.qr[await sha256(x.qr_token)] = i
    if (x.badge_code) roster.badge[await sha256(x.badge_code)] = i
    if (x.matricule) roster.matricule[x.matricule.toUpperCase()] = i
  }))
  localStorage.setItem(rKey(org), JSON.stringify(roster))
  return roster.people.length
}
export function rosterInfo(org: string): { count: number; updatedAt: string } | null {
  try {
    const r = JSON.parse(localStorage.getItem(rKey(org)) ?? 'null') as Roster | null
    return r ? { count: r.people.length, updatedAt: r.updatedAt } : null
  } catch { return null }
}

/** Recherche hors-ligne. `method` est corrigé si un code de lecteur externe est en fait un matricule. */
export async function lookupOffline(org: string, value: string, method: Method, fallbackMatricule = false): Promise<{ person: RosterEntry | null; method: Method }> {
  let r: Roster | null = null
  try { r = JSON.parse(localStorage.getItem(rKey(org)) ?? 'null') } catch { /* annuaire illisible */ }
  if (!r) return { person: null, method }
  const v = value.trim()
  if (method === 'qr') { const i = r.qr[await sha256(normQr(v))]; return { person: i === undefined ? null : r.people[i], method } }
  if (method === 'badge') {
    const i = r.badge[await sha256(v)]
    if (i !== undefined) return { person: r.people[i], method }
    if (fallbackMatricule) { const j = r.matricule[v.toUpperCase()]; if (j !== undefined) return { person: r.people[j], method: 'matricule' } }
    return { person: null, method }
  }
  const i = r.matricule[v.toUpperCase()]
  return { person: i === undefined ? null : r.people[i], method }
}

type RpcResult = { ok: boolean; result: string; message: string; synced_result?: string }
let syncing = false

/** Envoie la file d'attente dans l'ordre chronologique. S'arrête à la première coupure réseau. */
export async function syncQueue(org: string): Promise<{ synced: SyncedScan[]; remaining: number; networkDown: boolean }> {
  const synced: SyncedScan[] = []
  if (syncing) return { synced, remaining: loadQueue(org).length, networkDown: false }
  syncing = true
  try {
    const items = loadQueue(org).filter((x) => !x.error).sort((a, b) => a.at.localeCompare(b.at))
    // Session pas encore renouvelée au retour du réseau : on réessaiera (sinon refus « non autorisé » à tort)
    const { data: auth } = await supabase.auth.getSession()
    if (items.length && !auth.session) return { synced, remaining: loadQueue(org).length, networkDown: true }
    for (const it of items) {
      const call = (method: Method, clientId: string) => supabase.rpc('record_scan', { p_org: org, p_value: it.value, p_method: method, p_device: it.device, p_at: it.at, p_client_id: clientId })
      let { data, error } = await call(it.method, it.id)
      const first = data as unknown as RpcResult | null
      if (!error && it.fallbackId && (first?.result === 'unknown' || (first?.result === 'already_synced' && first.synced_result === 'unknown'))) {
        ({ data, error } = await call('matricule', it.fallbackId))
      }
      if (error) {
        if (isNetworkError(error)) return { synced, remaining: loadQueue(org).length, networkDown: true }
        // Refus définitif (scan trop ancien, droits retirés…) : conservé et signalé, pas renvoyé en boucle
        saveQueue(org, loadQueue(org).map((x) => (x.id === it.id ? { ...x, error: errorMessage(error) } : x)))
        synced.push({ id: it.id, name: it.name, at: it.at, ok: false, message: errorMessage(error) })
        continue
      }
      const r = data as unknown as RpcResult
      removeQueued(org, it.id)
      synced.push({ id: it.id, name: it.name, at: it.at, ok: r.ok, message: r.message })
    }
    return { synced, remaining: loadQueue(org).length, networkDown: false }
  } finally {
    syncing = false
  }
}
