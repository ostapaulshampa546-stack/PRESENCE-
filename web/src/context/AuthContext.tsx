import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Tables } from '../lib/supabase'
import { isNetworkError } from '../lib/offline'
import type { Role } from '../lib/labels'

export type Org = Tables<'organizations'>
export type Membership = { role: Role; org: Org }

type AuthState = {
  loading: boolean
  session: Session | null
  profile: Tables<'profiles'> | null
  memberships: Membership[]
  org: Org | null
  role: Role | undefined
  isSuperAdmin: boolean
  /** Fiche « personne » liée au compte dans l'organisation courante (élève, étudiant, employé…) */
  myPerson: Tables<'people'> | null
  offline: boolean
  selectOrg: (id: string) => void
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

/** Session enregistrée par Supabase sur l'appareil (lecture directe, utilisée seulement hors-ligne). */
function storedSession(): Session | null {
  try {
    const key = Object.keys(localStorage).find((k) => /^sb-.+-auth-token$/.test(k))
    const v = key ? JSON.parse(localStorage.getItem(key) ?? 'null') : null
    return v?.user?.id && v.refresh_token ? (v as Session) : null
  } catch { return null }
}
const ORG_KEY = 'sp.currentOrg'
const CACHE_KEY = 'sp.authCache'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null)
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [orgId, setOrgId] = useState<string | null>(() => localStorage.getItem(ORG_KEY))
  const [isSuperAdmin, setSuperAdmin] = useState(false)
  const [myPerson, setMyPerson] = useState<Tables<'people'> | null>(null)
  /** Accès chargés depuis le cache de l'appareil (pas de réseau au démarrage) */
  const [offline, setOffline] = useState(false)

  const loadedUser = useRef<string | null>(null)

  const load = useCallback(async (s: Session | null) => {
    loadedUser.current = s?.user.id ?? null
    if (!s) {
      setProfile(null); setMemberships([]); setSuperAdmin(false); setMyPerson(null)
      return
    }
    const cacheKey = `${CACHE_KEY}.${s.user.id}`
    const fromCache = () => {
      // Hors-ligne (rechargement de la page sans réseau) : derniers accès connus sur cet appareil
      try {
        const c = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as { profile: Tables<'profiles'> | null; memberships: Membership[]; isSuperAdmin: boolean } | null
        if (c) { setProfile(c.profile); setMemberships(c.memberships); setSuperAdmin(c.isSuperAdmin); setOffline(true) }
      } catch { /* cache illisible */ }
    }
    if (!navigator.onLine) return fromCache()
    // Rattache automatiquement les invitations envoyées à cet e-mail
    await supabase.rpc('accept_invitations')
    const [{ data: prof }, { data: mems, error: memErr }, { data: sa }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('memberships').select('role, org:organizations(*)').eq('user_id', s.user.id),
      supabase.rpc('is_super_admin'),
    ])
    if (memErr && isNetworkError(memErr)) return fromCache()
    setOffline(false)
    setProfile(prof ?? null)
    const list = (mems ?? []).filter((m) => m.org).map((m) => ({ role: m.role, org: m.org as unknown as Org }))
    list.sort((a, b) => a.org.name.localeCompare(b.org.name))
    setMemberships(list)
    setSuperAdmin(Boolean(sa))
    localStorage.setItem(cacheKey, JSON.stringify({ profile: prof ?? null, memberships: list, isSuperAdmin: Boolean(sa) }))
  }, [])

  useEffect(() => {
    // Sans réseau, un jeton expiré ne peut pas être renouvelé (Supabase réessaie pendant ~30 s) :
    // on reprend directement la session gardée sur l'appareil, renouvelée au retour du réseau.
    const initial = navigator.onLine
      ? supabase.auth.getSession().then(({ data, error }) => data.session ?? (error && isNetworkError(error) ? storedSession() : null))
      : Promise.resolve(storedSession())
    initial.then(async (s) => {
      setSession(s)
      await load(s)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!s && event !== 'SIGNED_OUT' && !navigator.onLine) return // pas de déconnexion faute de réseau
      setSession(s)
      const userChanged = (s?.user.id ?? null) !== loadedUser.current
      if (userChanged) {
        // Nouvel utilisateur : on bloque l'affichage tant que ses accès ne sont pas chargés
        // (sinon redirection prématurée vers la création d'établissement).
        setLoading(true)
        loadedUser.current = s?.user.id ?? null
        // différé pour éviter un appel Supabase dans le callback (verrou interne)
        setTimeout(() => { load(s).finally(() => setLoading(false)) }, 0)
      } else if (event === 'USER_UPDATED') {
        setTimeout(() => { load(s) }, 0)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [load])

  // Retour du réseau après un démarrage hors-ligne : renouvellement de la session et des accès
  useEffect(() => {
    if (!offline) return
    const h = () => {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) { setSession(data.session); load(data.session) }
      })
    }
    window.addEventListener('online', h)
    return () => window.removeEventListener('online', h)
  }, [offline, load])

  const current = useMemo(
    () => memberships.find((m) => m.org.id === orgId) ?? memberships[0] ?? null,
    [memberships, orgId],
  )

  useEffect(() => {
    if (!current || !session) { setMyPerson(null); return }
    if (!navigator.onLine) return
    supabase.from('people').select('*').eq('org_id', current.org.id).eq('user_id', session.user.id).maybeSingle()
      .then(({ data }) => setMyPerson(data ?? null))
  }, [current, session])

  const selectOrg = useCallback((id: string) => {
    localStorage.setItem(ORG_KEY, id)
    setOrgId(id)
  }, [])

  const value: AuthState = {
    loading,
    session,
    profile,
    memberships,
    org: current?.org ?? null,
    role: current?.role,
    isSuperAdmin,
    myPerson,
    offline,
    selectOrg,
    refresh: () => load(session),
    signOut: async () => {
      if (session) localStorage.removeItem(`${CACHE_KEY}.${session.user.id}`)
      await supabase.auth.signOut()
      localStorage.removeItem(ORG_KEY)
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth hors AuthProvider')
  return c
}

/** Organisation courante (garantie non nulle dans les pages protégées). */
export function useOrg() {
  const { org, role, session } = useAuth()
  if (!org || !session) throw new Error('Aucune organisation sélectionnée')
  return { org, role: role!, userId: session.user.id }
}
