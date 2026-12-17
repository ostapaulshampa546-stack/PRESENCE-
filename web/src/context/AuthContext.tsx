import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Tables } from '../lib/supabase'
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
  selectOrg: (id: string) => void
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)
const ORG_KEY = 'sp.currentOrg'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null)
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [orgId, setOrgId] = useState<string | null>(() => localStorage.getItem(ORG_KEY))
  const [isSuperAdmin, setSuperAdmin] = useState(false)
  const [myPerson, setMyPerson] = useState<Tables<'people'> | null>(null)

  const loadedUser = useRef<string | null>(null)

  const load = useCallback(async (s: Session | null) => {
    loadedUser.current = s?.user.id ?? null
    if (!s) {
      setProfile(null); setMemberships([]); setSuperAdmin(false); setMyPerson(null)
      return
    }
    // Rattache automatiquement les invitations envoyées à cet e-mail
    await supabase.rpc('accept_invitations')
    const [{ data: prof }, { data: mems }, { data: sa }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('memberships').select('role, org:organizations(*)').eq('user_id', s.user.id),
      supabase.rpc('is_super_admin'),
    ])
    setProfile(prof ?? null)
    const list = (mems ?? []).filter((m) => m.org).map((m) => ({ role: m.role, org: m.org as unknown as Org }))
    list.sort((a, b) => a.org.name.localeCompare(b.org.name))
    setMemberships(list)
    setSuperAdmin(Boolean(sa))
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await load(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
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

  const current = useMemo(
    () => memberships.find((m) => m.org.id === orgId) ?? memberships[0] ?? null,
    [memberships, orgId],
  )

  useEffect(() => {
    if (!current || !session) { setMyPerson(null); return }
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
    selectOrg,
    refresh: () => load(session),
    signOut: async () => {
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
