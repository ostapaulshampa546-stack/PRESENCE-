import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Building2, GraduationCap, School, LogOut } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Alert, Button, Card, Field } from '../components/ui'
import { Logo } from '../components/Logo'
import { ORG_TYPE_LABELS, type OrgType } from '../lib/labels'
import { DEFAULT_WORKING_DAYS, WorkingDaysPicker } from '../components/WorkingDays'
import { LocationFields } from '../components/LocationFields'

const TYPES: { type: OrgType; icon: typeof School; desc: string }[] = [
  { type: 'school', icon: School, desc: 'Élèves, enseignants, classes, sections, options' },
  { type: 'university', icon: GraduationCap, desc: 'Étudiants, professeurs, facultés, promotions, cours' },
  { type: 'company', icon: Building2, desc: 'Employés, départements, services, congés, heures sup.' },
]

const TIMEZONES = ['Africa/Kinshasa', 'Africa/Lubumbashi', 'Africa/Kigali', 'Africa/Douala', 'Africa/Abidjan', 'Africa/Dakar', 'Africa/Casablanca', 'Africa/Nairobi', 'Africa/Johannesburg', 'Europe/Paris', 'Europe/Brussels', 'America/Montreal', 'UTC']

export function OnboardingPage() {
  const { refresh, selectOrg, signOut, profile, memberships, isSuperAdmin } = useAuth()
  const [type, setType] = useState<OrgType>('school')
  const [form, setForm] = useState({ name: '', address: '', phone: '', email: '', timezone: 'Africa/Kinshasa', province: '', city: '' })
  const [days, setDays] = useState<number[]>(DEFAULT_WORKING_DAYS)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const nav = useNavigate()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (form.name.trim().length < 2) return setError("Le nom de l'établissement est obligatoire.")
    if (form.phone && !/^\+?[\d\s().-]{6,20}$/.test(form.phone)) return setError('Numéro de téléphone invalide.')
    setLoading(true)
    const { data, error } = await supabase.rpc('create_organization', {
      p_name: form.name.trim(), p_type: type, p_address: form.address || undefined, p_phone: form.phone || undefined,
      p_email: form.email || undefined, p_timezone: form.timezone,
    })
    if (error) { setLoading(false); return setError(errorMessage(error)) }
    if (days.join() !== DEFAULT_WORKING_DAYS.join() || form.province || form.city.trim()) {
      const { error: e2 } = await supabase.from('organizations')
        .update({ working_days: days, province: form.province || null, city: form.city.trim() || null }).eq('id', data as string)
      if (e2) setError(`Établissement créé, mais les jours d'ouverture ou la localisation n'ont pas été enregistrés : ${errorMessage(e2)}`)
    }
    selectOrg(data as string)
    await refresh()
    setLoading(false)
    nav('/structure')
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })

  return (
    <div className="min-h-full bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
        <Logo />
        <div className="flex items-center gap-2">
          {isSuperAdmin && <Link to="/platform" className="rounded-lg px-3 py-2 text-sm font-medium text-electric-600 hover:bg-slate-100">Super administration</Link>}
          <Button variant="ghost" onClick={signOut}><LogOut className="h-4 w-4" /> Déconnexion</Button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-5">
        <h1 className="text-2xl font-bold text-navy-900">Bienvenue{profile?.full_name ? `, ${profile.full_name}` : ''} 👋</h1>
        <p className="mt-1 text-slate-500">
          {memberships.length === 0
            ? "Votre compte n'est rattaché à aucune organisation. Si vous avez été invité, demandez à votre administrateur de vérifier l'adresse e-mail de l'invitation. Sinon, enregistrez votre établissement :"
            : 'Enregistrez un nouvel établissement :'}
        </p>
        <Card className="mt-6">
          <form onSubmit={submit} className="space-y-5">
            {error && <Alert>{error}</Alert>}
            <div>
              <span className="label">Type d'organisation *</span>
              <div className="grid gap-3 sm:grid-cols-3">
                {TYPES.map(({ type: t, icon: Icon, desc }) => (
                  <button type="button" key={t} onClick={() => setType(t)}
                    className={`rounded-xl border-2 p-4 text-left transition ${type === t ? 'border-electric-500 bg-electric-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <Icon className={`mb-2 h-6 w-6 ${type === t ? 'text-electric-600' : 'text-slate-400'}`} />
                    <div className="text-sm font-semibold text-navy-900">{ORG_TYPE_LABELS[t]}</div>
                    <div className="mt-1 text-xs text-slate-500">{desc}</div>
                  </button>
                ))}
              </div>
            </div>
            <Field label="Nom de l'établissement *"><input className="input" required value={form.name} onChange={set('name')} placeholder="Ex. École Sainte Marie" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <LocationFields province={form.province} city={form.city}
                onChange={(v) => setForm((f) => ({ ...f, ...v }))} onTimezone={(tz) => setForm((f) => ({ ...f, timezone: tz }))} />
              <Field label="Adresse (avenue, numéro, quartier)"><input className="input" value={form.address} onChange={set('address')} placeholder="Ex. 12, av. de la Paix, Q. Matonge" /></Field>
              <Field label="Contact téléphonique"><input className="input" value={form.phone} onChange={set('phone')} placeholder="+243 97 123 4567" /></Field>
              <Field label="E-mail de contact"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
              <Field label="Fuseau horaire" hint="Utilisé pour l'horodatage et le calcul des retards">
                <select className="input" value={form.timezone} onChange={set('timezone')}>
                  {TIMEZONES.map((tz) => <option key={tz}>{tz}</option>)}
                </select>
              </Field>
            </div>
            <div>
              <span className="label">Jours de cours / de travail</span>
              <WorkingDaysPicker value={days} onChange={setDays} />
              <p className="mt-1 text-xs text-slate-500">Du lundi au vendredi par défaut. Cochez « Sam » si vous avez cours le samedi (modifiable plus tard dans Paramètres).</p>
            </div>
            <Button type="submit" loading={loading} className="w-full sm:w-auto">Enregistrer l'établissement</Button>
            <p className="text-xs text-slate-500">Essai gratuit de 30 jours, jusqu'à 100 membres. Vous serez administrateur de cet espace.</p>
          </form>
        </Card>
      </main>
    </div>
  )
}
