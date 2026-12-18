import type { ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { Button, Spinner, ToastProvider } from './components/ui'
import { Logo } from './components/Logo'
import { Layout } from './components/Layout'
import { supabaseConfigured } from './lib/supabase'
import { can, type Role } from './lib/labels'
import { AcceptInvitePage, ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/AuthPages'
import { OnboardingPage } from './pages/Onboarding'
import { DashboardPage } from './pages/Dashboard'
import { PeoplePage } from './pages/People'
import { PersonPage } from './pages/Person'
import { StructurePage } from './pages/Structure'
import { SchedulesPage } from './pages/Schedules'
import { ScannerPage } from './pages/Scanner'
import { CardsPage } from './pages/Cards'
import { AttendancePage } from './pages/Attendance'
import { RequestsPage } from './pages/Requests'
import { ReportsPage } from './pages/Reports'
import { AssistantPage } from './pages/Assistant'
import { UsersPage } from './pages/Users'
import { SettingsPage } from './pages/Settings'
import { MySpacePage } from './pages/MySpace'
import { PlatformPage } from './pages/Platform'
import { ParentFollowPage } from './pages/ParentFollow'

function Protected({ children }: { children: ReactNode }) {
  const { loading, session, org, isSuperAdmin } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" replace />
  // Un super administrateur n'a pas besoin d'établissement : il arrive sur la super administration
  if (!org) return <Navigate to={isSuperAdmin ? '/platform' : '/onboarding'} replace />
  return <>{children}</>
}

/** Restreint une page à certains rôles (le contrôle effectif reste côté base de données). */
function Allow({ when, children }: { when: (r?: Role) => boolean; children: ReactNode }) {
  const { role, isSuperAdmin } = useAuth()
  if (!when(role) && !isSuperAdmin) return <Navigate to={can.isSelfService(role) ? '/me' : '/'} replace />
  return <>{children}</>
}

function Home() {
  const { role } = useAuth()
  return can.isSelfService(role) ? <Navigate to="/me" replace /> : <DashboardPage />
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { loading, session } = useAuth()
  if (loading) return <Spinner />
  return session ? <Navigate to="/" replace /> : <>{children}</>
}

/** Super administration pour un compte qui n'appartient à aucun établissement. */
function PlatformShell() {
  const { loading, session, isSuperAdmin, signOut } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" replace />
  if (!isSuperAdmin) return <Navigate to="/onboarding" replace />
  return (
    <div className="min-h-full bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
        <Logo />
        <div className="flex items-center gap-2">
          <Link to="/onboarding" className="rounded-lg px-3 py-2 text-sm font-medium text-electric-600 hover:bg-slate-100">Créer un établissement</Link>
          <Button variant="ghost" onClick={signOut}><LogOut className="h-4 w-4" /> Déconnexion</Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6"><PlatformPage /></main>
    </div>
  )
}

function Routing() {
  const { loading, session, isSuperAdmin, org } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
      <Route path="/suivi/:token" element={<ParentFollowPage />} />
      <Route path="/accept-invite" element={<AcceptInvitePage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {isSuperAdmin && !org && <Route path="/platform" element={<PlatformShell />} />}
      <Route path="/onboarding" element={loading ? <Spinner /> : session ? <OnboardingPage /> : <Navigate to="/login" replace />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route index element={<Home />} />
        <Route path="me" element={<MySpacePage />} />
        <Route path="scan" element={<Allow when={can.scan}><ScannerPage /></Allow>} />
        <Route path="attendance" element={<Allow when={can.viewOrgData}><AttendancePage /></Allow>} />
        <Route path="people" element={<Allow when={can.viewOrgData}><PeoplePage /></Allow>} />
        <Route path="people/:id" element={<Allow when={can.viewOrgData}><PersonPage /></Allow>} />
        <Route path="structure" element={<Allow when={can.viewOrgData}><StructurePage /></Allow>} />
        <Route path="schedules" element={<Allow when={can.viewOrgData}><SchedulesPage /></Allow>} />
        <Route path="cards" element={<Allow when={can.manageMembers}><CardsPage /></Allow>} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="reports" element={<Allow when={can.viewOrgData}><ReportsPage /></Allow>} />
        <Route path="assistant" element={<Allow when={can.viewOrgData}><AssistantPage /></Allow>} />
        <Route path="users" element={<Allow when={can.manageUsers}><UsersPage /></Allow>} />
        <Route path="settings" element={<Allow when={(r) => can.settings(r) || can.auditLog(r)}><SettingsPage /></Allow>} />
        {isSuperAdmin && org && <Route path="platform" element={<PlatformPage />} />}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  if (!supabaseConfigured) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <h1 className="text-xl font-bold text-navy-900">Configuration requise</h1>
        <p className="mt-2 text-slate-600">Définissez <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> dans <code>web/.env.local</code> (voir <code>.env.example</code>).</p>
      </div>
    )
  }
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routing />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
