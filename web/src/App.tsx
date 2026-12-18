import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { Spinner, ToastProvider } from './components/ui'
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
  const { loading, session, org } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" replace />
  if (!org) return <Navigate to="/onboarding" replace />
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

function Routing() {
  const { loading, session, isSuperAdmin } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
      <Route path="/suivi/:token" element={<ParentFollowPage />} />
      <Route path="/accept-invite" element={<AcceptInvitePage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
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
        {isSuperAdmin && <Route path="platform" element={<PlatformPage />} />}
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
