import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Alert, Button, Spinner } from '../components/ui'
import { Logo } from '../components/Logo'

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      <div className="relative hidden flex-1 flex-col justify-between overflow-hidden bg-navy-900 p-10 text-white lg:flex">
        <Logo dark />
        <div className="relative z-10 max-w-md">
          <h2 className="text-3xl font-bold leading-tight">La présence fiable, en un scan.</h2>
          <p className="mt-4 text-slate-300">
            Écoles, universités et entreprises : cartes QR, pointage horodaté anti-fraude, retards, justifications,
            congés et rapports en temps réel, dans un espace sécurisé propre à votre organisation.
          </p>
          <ul className="mt-6 space-y-2 text-sm text-slate-300">
            <li>✓ Données isolées par organisation (Row Level Security)</li>
            <li>✓ Pointage par QR code, matricule ou badge</li>
            <li>✓ Tableaux de bord et analyses intelligentes</li>
          </ul>
        </div>
        <p className="text-xs text-slate-400">© {new Date().getFullYear()} SMART PRESENCE</p>
        <div className="absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-electric-500/20 blur-3xl" />
      </div>
      <div className="flex flex-1 items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex justify-center lg:hidden"><Logo /></div>
          <h1 className="mb-6 text-2xl font-bold text-navy-900">{title}</h1>
          {children}
        </div>
      </div>
    </div>
  )
}

function IconInput({ icon, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { icon: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400">{icon}</span>
      <input {...props} className="input pl-10" />
    </div>
  )
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400"><Lock className="h-4 w-4" /></span>
      <input {...props} type={show ? 'text' : 'password'} className="input pl-10 pr-10" />
      <button type="button" onClick={() => setShow(!show)} className="absolute inset-y-0 right-3 flex items-center text-slate-500" aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const nav = useNavigate()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(''); setLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setLoading(false)
    if (error) return setError(errorMessage(error))
    nav('/')
  }

  return (
    <AuthShell title="Se connecter">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <IconInput icon={<Mail className="h-4 w-4" />} type="email" required autoComplete="email" placeholder="Adresse e-mail" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Adresse e-mail" />
        <PasswordInput required autoComplete="current-password" placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Mot de passe" />
        <Button type="submit" loading={loading} className="w-full py-2.5">Se connecter</Button>
        <div className="flex justify-between text-sm">
          <Link to="/forgot-password" className="text-electric-600 hover:underline">Mot de passe oublié ?</Link>
          <Link to="/signup" className="font-semibold text-electric-600 hover:underline">Créer un compte</Link>
        </div>
      </form>
    </AuthShell>
  )
}

export function SignupPage() {
  const [form, setForm] = useState({ fullName: '', email: '', password: '', confirm: '' })
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)
  const nav = useNavigate()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (form.fullName.trim().length < 3) return setError('Veuillez saisir votre nom complet.')
    if (form.password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.')
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) return setError('Le mot de passe doit contenir des lettres et des chiffres.')
    if (form.password !== form.confirm) return setError('Les mots de passe ne correspondent pas.')
    setLoading(true)
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: { data: { full_name: form.fullName.trim() }, emailRedirectTo: window.location.origin },
    })
    if (error) {
      setLoading(false)
      return setError(errorMessage(error) + (/existe déjà/.test(errorMessage(error)) ? " Si vous avez été invité par e-mail, utilisez le lien reçu ou « Mot de passe oublié »." : ''))
    }
    // Adresse déjà invitée par e-mail : le compte existe sans mot de passe, on enregistre celui choisi ici
    if (data.session && data.user?.invited_at) await supabase.auth.updateUser({ password: form.password })
    setLoading(false)
    if (data.session) nav('/')
    else setInfo('Compte créé. Un e-mail de confirmation vous a été envoyé : cliquez sur le lien pour activer votre compte.')
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })

  return (
    <AuthShell title="Créer un compte">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {info && <Alert kind="success">{info}</Alert>}
        <IconInput icon={<User className="h-4 w-4" />} required placeholder="Nom complet" value={form.fullName} onChange={set('fullName')} aria-label="Nom complet" />
        <IconInput icon={<Mail className="h-4 w-4" />} type="email" required autoComplete="email" placeholder="Adresse e-mail" value={form.email} onChange={set('email')} aria-label="Adresse e-mail" />
        <PasswordInput required autoComplete="new-password" placeholder="Mot de passe (8 caractères min.)" value={form.password} onChange={set('password')} aria-label="Mot de passe" />
        <PasswordInput required autoComplete="new-password" placeholder="Confirmer le mot de passe" value={form.confirm} onChange={set('confirm')} aria-label="Confirmer le mot de passe" />
        <Button type="submit" loading={loading} className="w-full py-2.5">Créer mon compte</Button>
        <p className="text-center text-sm text-slate-500">
          Déjà inscrit ? <Link to="/login" className="font-semibold text-electric-600 hover:underline">Se connecter</Link>
        </p>
        <p className="text-center text-xs text-slate-400">
          Vous avez été invité par votre établissement ? Cliquez sur le lien de l'e-mail d'invitation, ou inscrivez-vous ici avec la même adresse : votre accès sera activé automatiquement.
        </p>
      </form>
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setLoading(true); setError('')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
    setLoading(false)
    if (error) return setError(errorMessage(error))
    setSent(true)
  }
  return (
    <AuthShell title="Mot de passe oublié">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {sent ? <Alert kind="success">Si un compte existe pour cette adresse, un lien de réinitialisation vient d'être envoyé.</Alert> : (
          <>
            <IconInput icon={<Mail className="h-4 w-4" />} type="email" required placeholder="Adresse e-mail" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Adresse e-mail" />
            <Button type="submit" loading={loading} className="w-full">Envoyer le lien</Button>
          </>
        )}
        <Link to="/login" className="block text-center text-sm text-electric-600 hover:underline">Retour à la connexion</Link>
      </form>
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const nav = useNavigate()
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.')
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (error) return setError(errorMessage(error))
    nav('/')
  }
  return (
    <AuthShell title="Nouveau mot de passe">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <PasswordInput required autoComplete="new-password" placeholder="Nouveau mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Nouveau mot de passe" />
        <Button type="submit" loading={loading} className="w-full">Enregistrer</Button>
      </form>
    </AuthShell>
  )
}

/** Arrivée depuis l'e-mail d'invitation : la personne est connectée par le lien et choisit son mot de passe. */
export function AcceptInvitePage() {
  const { loading, session, refresh } = useAuth()
  const meta = (session?.user.user_metadata ?? {}) as { invited_org?: string; invited_role?: string; full_name?: string }
  const [name, setName] = useState(meta.full_name ?? '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const nav = useNavigate()
  // Lien expiré ou déjà utilisé : Supabase renvoie l'erreur dans l'adresse
  const linkError = new URLSearchParams(window.location.hash.slice(1)).get('error_description')

  if (loading) return <Spinner />
  if (!session) return (
    <AuthShell title="Lien d'invitation invalide">
      <Alert>{linkError ? "Ce lien d'invitation a expiré ou a déjà été utilisé." : "Ce lien d'invitation n'est pas valide."}</Alert>
      <p className="mt-4 text-sm text-slate-600">Demandez à l'établissement de vous renvoyer l'invitation, ou connectez-vous si vous avez déjà choisi votre mot de passe.</p>
      <Link to="/login" className="mt-4 block text-center text-sm font-semibold text-electric-600 hover:underline">Se connecter</Link>
    </AuthShell>
  )

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (name.trim().length < 2) return setError('Indiquez votre nom complet.')
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.')
    if (password !== confirm) return setError('Les deux mots de passe ne correspondent pas.')
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password, data: { full_name: name.trim() } })
    if (!error) await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', session!.user.id)
    setSaving(false)
    if (error) return setError(errorMessage(error))
    await refresh() // rattache l'invitation (rôle, fiche) puis ouvre l'espace
    nav('/', { replace: true })
  }

  return (
    <AuthShell title="Bienvenue sur SMART PRESENCE">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-600">
          {meta.invited_org ? <><b>{meta.invited_org}</b> vous a invité{meta.invited_role ? <> en tant que <b>{meta.invited_role}</b></> : null}. </> : null}
          Choisissez votre mot de passe pour activer votre compte <b>{session.user.email}</b>.
        </p>
        {error && <Alert>{error}</Alert>}
        <input className="input" required autoComplete="name" placeholder="Nom complet" aria-label="Nom complet" value={name} onChange={(e) => setName(e.target.value)} />
        <PasswordInput required autoComplete="new-password" placeholder="Mot de passe (8 caractères minimum)" aria-label="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordInput required autoComplete="new-password" placeholder="Confirmer le mot de passe" aria-label="Confirmer le mot de passe" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button type="submit" loading={saving} className="w-full">Activer mon compte</Button>
      </form>
    </AuthShell>
  )
}
