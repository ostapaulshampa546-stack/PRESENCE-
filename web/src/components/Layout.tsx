import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Network, Clock, ScanLine, IdCard, ClipboardList, FileCheck2, BarChart3, Sparkles,
  UserCog, Settings, Shield, LogOut, Menu, X, ChevronDown, Plus, User,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { can, ROLE_LABELS, VOCAB, type Role } from '../lib/labels'
import { Logo } from './Logo'
import { daysLeft, effectiveStatus, periodEnd } from '../lib/subscription'
import { daysToYearEnd, yearEnded } from '../lib/academicYear'
import { fmtDate } from '../lib/format'

type Item = { to: string; label: string; icon: typeof Users; show: (r?: Role) => boolean; mobile?: boolean }

export function Layout() {
  const { org, role, profile, memberships, selectOrg, signOut, isSuperAdmin } = useAuth()
  const [open, setOpen] = useState(false)
  const [switcher, setSwitcher] = useState(false)
  const nav = useNavigate()
  const vocab = VOCAB[org!.type]

  const items: Item[] = [
    { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, show: can.viewOrgData, mobile: true },
    { to: '/me', label: 'Mon espace', icon: User, show: (r) => can.isSelfService(r), mobile: true },
    { to: '/scan', label: 'Scanner', icon: ScanLine, show: can.scan, mobile: true },
    { to: '/attendance', label: 'Présences', icon: ClipboardList, show: can.viewOrgData, mobile: true },
    { to: '/people', label: `${vocab.members} & personnel`, icon: Users, show: can.viewOrgData },
    { to: '/structure', label: vocab.units, icon: Network, show: can.viewOrgData },
    { to: '/schedules', label: 'Horaires', icon: Clock, show: can.viewOrgData },
    { to: '/cards', label: 'Cartes QR', icon: IdCard, show: can.manageMembers },
    { to: '/requests', label: org!.type === 'company' ? 'Justifications & congés' : 'Justifications', icon: FileCheck2, show: () => true, mobile: true },
    { to: '/reports', label: 'Rapports', icon: BarChart3, show: can.viewOrgData },
    { to: '/assistant', label: 'Assistant IA', icon: Sparkles, show: can.viewOrgData },
    { to: '/users', label: 'Utilisateurs & rôles', icon: UserCog, show: can.manageUsers },
    { to: '/settings', label: 'Paramètres', icon: Settings, show: (r) => can.settings(r) || can.auditLog(r) },
  ]
  const visible = items.filter((i) => i.show(role))
  if (isSuperAdmin) visible.push({ to: '/platform', label: 'Super administration', icon: Shield, show: () => true })

  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-electric-600 text-white' : 'text-slate-300 hover:bg-navy-800 hover:text-white'}`

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="p-4"><Logo dark /></div>
      <div className="relative px-3">
        <button onClick={() => setSwitcher(!switcher)} className="flex w-full items-center justify-between rounded-lg bg-navy-800 px-3 py-2 text-left text-sm text-white">
          <span className="min-w-0">
            <span className="block truncate font-semibold">{org!.name}</span>
            <span className="block truncate text-xs text-electric-400">{role && ROLE_LABELS[role]}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0" />
        </button>
        {switcher && (
          <div className="absolute inset-x-3 z-20 mt-1 rounded-lg bg-white p-1 shadow-xl">
            {memberships.map((m) => (
              <button key={m.org.id} onClick={() => { selectOrg(m.org.id); setSwitcher(false); setOpen(false); nav('/') }}
                className={`block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 ${m.org.id === org!.id ? 'font-bold text-electric-600' : 'text-slate-700'}`}>
                {m.org.name}<span className="block text-xs font-normal text-slate-500">{ROLE_LABELS[m.role]}</span>
              </button>
            ))}
            <button onClick={() => { setSwitcher(false); setOpen(false); nav('/onboarding') }} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-electric-600 hover:bg-slate-100">
              <Plus className="h-4 w-4" /> Nouvel établissement
            </button>
          </div>
        )}
      </div>
      <nav className="mt-4 flex-1 space-y-1 overflow-y-auto px-3">
        {visible.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className={link} onClick={() => setOpen(false)}>
            <i.icon className="h-4 w-4" /> {i.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-navy-800 p-3">
        <div className="mb-2 truncate px-3 text-xs text-slate-400">{profile?.full_name || profile?.email}</div>
        <button onClick={async () => { await signOut(); nav('/login') }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-navy-800 hover:text-white">
          <LogOut className="h-4 w-4" /> Déconnexion
        </button>
      </div>
    </div>
  )

  const mobileItems = visible.filter((i) => i.mobile).slice(0, 4)

  return (
    <div className="flex h-full">
      <aside className="no-print hidden w-64 shrink-0 bg-navy-900 lg:block">{sidebar}</aside>
      {open && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-navy-900">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex items-center justify-between bg-electric-600 px-4 py-3 text-white lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu className="h-6 w-6" /></button>
          <span className="font-bold tracking-wide">SMART PRESENCE</span>
          <span className="w-6">{open && <X className="h-6 w-6" />}</span>
        </header>
        <main className="flex-1 overflow-y-auto p-4 pb-24 sm:p-6 lg:pb-6">
          <OfflineBanner />
          <SubscriptionBanner />
          <YearEndBanner />
          <div className="mx-auto max-w-7xl"><Outlet /></div>
        </main>
        <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white lg:hidden">
          {mobileItems.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${isActive ? 'text-electric-600' : 'text-slate-500'}`}>
              <i.icon className="h-5 w-5" /> {i.label.split(' ')[0]}
            </NavLink>
          ))}
          <button onClick={() => setOpen(true)} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500"><Menu className="h-5 w-5" /> Plus</button>
        </nav>
      </div>
    </div>
  )
}

/** Bandeau affiché quand l'appareil n'a plus de réseau. */
function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  if (online) return null
  return (
    <div role="status" className="no-print mx-auto mb-4 max-w-7xl rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-sm text-sky-800">
      <b>Pas de connexion internet.</b> Le <NavLink to="/scan" className="font-semibold underline">scanner</NavLink> continue de fonctionner : les pointages sont gardés sur cet appareil et envoyés automatiquement au retour du réseau. Les autres pages ont besoin du réseau.
    </div>
  )
}

/** Rappel d'abonnement pour les responsables (paiement direct à SMART PRESENCE). */
function SubscriptionBanner() {
  const { org, role } = useAuth()
  if (!org || !(role === 'org_admin' || role === 'director' || role === 'hr_manager')) return null
  const status = effectiveStatus(org)
  const left = daysLeft(periodEnd(org))
  const link = role === 'hr_manager' ? null : <NavLink to="/settings" className="font-semibold underline">Voir comment payer</NavLink>
  let text: ReactNode = null, tone = 'border-amber-300 bg-amber-50 text-amber-900'
  if (status === 'canceled') { text = <><b>Compte suspendu.</b> Les pointages sont bloqués. Contactez SMART PRESENCE pour régulariser l'abonnement.</>; tone = 'border-rose-300 bg-rose-50 text-rose-800' }
  else if (status === 'past_due') text = <><b>Abonnement à renouveler.</b> {org.paid_until ? "La période payée est terminée." : "La période d'essai est terminée."} Réglez l'abonnement directement auprès de SMART PRESENCE. {link}</>
  else if (status === 'active' && left !== null && left <= 7) text = <><b>L'abonnement se termine dans {left} jour{left > 1 ? 's' : ''}.</b> Pensez à le renouveler. {link}</>
  else if (status === 'trialing' && left !== null && left <= 7) text = <><b>Fin de l'essai gratuit dans {left} jour{left > 1 ? 's' : ''}.</b> {link}</>
  if (!text) return null
  return <div role="status" data-testid="subscription-banner" className={`no-print mx-auto mb-4 max-w-7xl rounded-xl border px-4 py-2 text-sm ${tone}`}>{text}</div>
}

/** Fin de l'année scolaire / académique : cartes expirées, nouvelle année à démarrer. */
function YearEndBanner() {
  const { org, role } = useAuth()
  if (!org || !role || !['org_admin', 'director', 'hr_manager', 'teacher', 'professor', 'supervisor'].includes(role)) return null
  const left = daysToYearEnd(org)
  const canStart = role === 'org_admin' || role === 'director'
  const action = canStart ? <NavLink to="/settings" className="font-semibold underline">Démarrer la nouvelle année</NavLink> : <>Prévenez l'administrateur.</>
  if (yearEnded(org)) return (
    <div role="status" data-testid="year-banner" className="no-print mx-auto mb-4 max-w-7xl rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-800">
      <b>Année {org.academic_year ?? ''} terminée le {fmtDate(org.academic_year_end)}.</b> Les cartes ont expiré : les pointages sont refusés. {action}
    </div>
  )
  if (left !== null && left <= 14 && canStart) return (
    <div role="status" data-testid="year-banner" className="no-print mx-auto mb-4 max-w-7xl rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-sm text-sky-800">
      <b>Fin de l'année {org.academic_year ?? ''} {left === 0 ? "aujourd'hui" : `dans ${left} jour${left > 1 ? 's' : ''}`}</b> ({fmtDate(org.academic_year_end)}) : les cartes expireront ensuite. Préparez la nouvelle année et ses cartes.
    </div>
  )
  return null
}
