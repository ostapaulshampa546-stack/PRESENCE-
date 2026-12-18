import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Save, ShieldCheck, CreditCard, History } from 'lucide-react'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useAuth, useOrg } from '../context/AuthContext'
import { Alert, Badge, Button, Card, Field, PageHeader, useToast } from '../components/ui'
import { can, ORG_TYPE_LABELS } from '../lib/labels'
import { fmtDate, fmtDateTime } from '../lib/format'
import { WorkingDaysPicker } from '../components/WorkingDays'

const PLANS = [
  { id: 'free', name: 'Essai / Gratuit', limit: 100, price: '0 $' },
  { id: 'standard', name: 'Standard', limit: 1000, price: '29 $ / mois' },
  { id: 'premium', name: 'Premium', limit: 5000, price: '79 $ / mois' },
  { id: 'enterprise', name: 'Entreprise', limit: 100000, price: 'Sur devis' },
] as const

const ACTIONS: Record<string, string> = { insert: 'Création', update: 'Modification', delete: 'Suppression', close_day: 'Clôture de journée', generate_matricules: 'Génération de matricules', set_plan: "Changement d'abonnement" }
const ENTITIES: Record<string, string> = { people: 'Membre', units: 'Unité', schedules: 'Horaire', memberships: 'Accès utilisateur', organizations: 'Organisation', absence_requests: 'Demande', invitations: 'Invitation', attendance: 'Présence' }

export function SettingsPage() {
  const { org, role } = useOrg()
  const { refresh } = useAuth()
  const toast = useToast()
  const [f, setF] = useState({
    name: org.name, address: org.address ?? '', phone: org.phone ?? '', email: org.email ?? '', timezone: org.timezone,
    academic_year: org.academic_year ?? '', default_start_time: org.default_start_time.slice(0, 5), default_end_time: org.default_end_time.slice(0, 5),
    late_tolerance_minutes: String(org.late_tolerance_minutes), min_scan_interval_minutes: String(org.min_scan_interval_minutes),
  })
  const [days, setDays] = useState<number[]>(org.working_days)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [logs, setLogs] = useState<Tables<'audit_logs'>[]>([])

  const loadLogs = useCallback(async () => {
    if (!can.auditLog(role)) return
    const { data } = await supabase.from('audit_logs').select('*').eq('org_id', org.id).order('created_at', { ascending: false }).limit(50)
    setLogs(data ?? [])
  }, [org.id, role])
  useEffect(() => { loadLogs() }, [loadLogs])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const tol = Number(f.late_tolerance_minutes), gap = Number(f.min_scan_interval_minutes)
    if (f.name.trim().length < 2) return setError('Nom invalide.')
    if (!Number.isInteger(tol) || tol < 0 || tol > 240) return setError('Tolérance : entier entre 0 et 240.')
    if (!Number.isInteger(gap) || gap < 0 || gap > 720) return setError('Intervalle anti-doublon : entier entre 0 et 720.')
    if (f.default_end_time <= f.default_start_time) return setError("L'heure de fin doit être après l'heure de début.")
    if (f.academic_year && !/^\d{4}-\d{4}$/.test(f.academic_year)) return setError('Année scolaire au format 2026-2027.')
    try { new Intl.DateTimeFormat('fr', { timeZone: f.timezone }) } catch { return setError('Fuseau horaire inconnu.') }
    setSaving(true)
    const { error, count } = await supabase.from('organizations').update({
      name: f.name.trim(), address: f.address || null, phone: f.phone || null, email: f.email || null, timezone: f.timezone,
      academic_year: f.academic_year || null, default_start_time: f.default_start_time, default_end_time: f.default_end_time,
      late_tolerance_minutes: tol, min_scan_interval_minutes: gap, working_days: days,
    }, { count: 'exact' }).eq('id', org.id)
    setSaving(false)
    if (error || !count) return setError(error ? errorMessage(error) : 'Modification non autorisée.')
    toast('success', 'Paramètres enregistrés.')
    refresh()
    loadLogs()
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const plan = PLANS.find((p) => p.id === org.plan)

  return (
    <div>
      <PageHeader title="Paramètres & sécurité" subtitle={`${ORG_TYPE_LABELS[org.type]} — ${org.name}`} />
      <div className="grid gap-4 xl:grid-cols-3">
        {can.settings(role) && (
          <Card className="xl:col-span-2">
            <form onSubmit={submit} className="space-y-4">
              <h2 className="font-semibold text-navy-900">Établissement et règles de pointage</h2>
              {error && <Alert>{error}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nom"><input className="input" value={f.name} onChange={set('name')} /></Field>
                <Field label="Adresse"><input className="input" value={f.address} onChange={set('address')} /></Field>
                <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
                <Field label="E-mail"><input type="email" className="input" value={f.email} onChange={set('email')} /></Field>
                <Field label="Fuseau horaire"><input className="input" value={f.timezone} onChange={set('timezone')} /></Field>
                {org.type !== 'company' && <Field label="Année scolaire / académique"><input className="input" placeholder="2026-2027" value={f.academic_year} onChange={set('academic_year')} /></Field>}
                <Field label="Heure d'arrivée par défaut"><input type="time" className="input" value={f.default_start_time} onChange={set('default_start_time')} /></Field>
                <Field label="Heure de départ par défaut"><input type="time" className="input" value={f.default_end_time} onChange={set('default_end_time')} /></Field>
                <Field label="Tolérance de retard (min)"><input type="number" min={0} max={240} className="input" value={f.late_tolerance_minutes} onChange={set('late_tolerance_minutes')} /></Field>
                <Field label="Intervalle anti-double pointage (min)" hint="Un 2e scan avant ce délai est refusé (et journalisé)."><input type="number" min={0} max={720} className="input" value={f.min_scan_interval_minutes} onChange={set('min_scan_interval_minutes')} /></Field>
              </div>
              <div>
                <span className="label">Jours d'ouverture</span>
                <WorkingDaysPicker value={days} onChange={setDays} />
                <p className="mt-1 text-xs text-slate-500">
                  {days.includes(6) ? 'Le samedi est un jour de cours / travail : il compte dans la clôture des absences et les rapports.' : 'Le samedi est facultatif : activez-le si votre établissement a cours le samedi.'}
                  {' '}Les jours fermés ne génèrent aucune absence ; le pointage y reste possible pour une activité exceptionnelle. Pensez à cocher les mêmes jours dans vos horaires.
                </p>
              </div>
              <Button type="submit" loading={saving}><Save className="h-4 w-4" /> Enregistrer</Button>
            </form>
          </Card>
        )}
        <div className="space-y-4">
          <Card>
            <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><CreditCard className="h-5 w-5 text-electric-600" /> Abonnement</h2>
            <p className="text-sm">Offre : <b>{plan?.name}</b> <Badge className={org.subscription_status === 'active' ? 'bg-emerald-100 text-emerald-700' : org.subscription_status === 'trialing' ? 'bg-sky-100 text-sky-700' : 'bg-rose-100 text-rose-700'}>{{ trialing: 'Essai', active: 'Actif', past_due: 'Paiement en retard', canceled: 'Annulé' }[org.subscription_status]}</Badge></p>
            <p className="mt-1 text-sm text-slate-600">Limite : {org.member_limit.toLocaleString('fr-FR')} membres actifs</p>
            {org.subscription_status === 'trialing' && org.trial_ends_at && <p className="text-sm text-slate-600">Fin de l'essai : {fmtDate(org.trial_ends_at)}</p>}
            <ul className="mt-3 space-y-1 text-xs text-slate-600">{PLANS.map((p) => <li key={p.id} className={p.id === org.plan ? 'font-bold text-electric-600' : ''}>{p.name} — {p.limit.toLocaleString('fr-FR')} membres — {p.price}</li>)}</ul>
            <p className="mt-3 text-xs text-slate-500">Pour changer d'offre, contactez l'équipe SMART PRESENCE : le changement est appliqué par le super administrateur (le paiement en ligne n'est pas encore intégré).</p>
          </Card>
          <Card>
            <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><ShieldCheck className="h-5 w-5 text-emerald-600" /> Sécurité</h2>
            <ul className="space-y-1 text-sm text-slate-600">
              <li>✓ Données isolées par organisation (Row Level Security PostgreSQL)</li>
              <li>✓ QR codes à jeton secret, régénérables en cas de perte</li>
              <li>✓ Tentatives de pointage journalisées (y compris refusées)</li>
              <li>✓ Sessions sécurisées par Supabase Auth (jetons expirants)</li>
              <li>✓ Sauvegardes : gérées par l'hébergement Supabase (à activer selon l'offre du projet)</li>
            </ul>
          </Card>
        </div>
      </div>
      {can.auditLog(role) && (
        <Card className="mt-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><History className="h-5 w-5" /> Journal d'activité (50 derniers)</h2>
          {logs.length === 0 ? <p className="text-sm text-slate-500">Aucune activité enregistrée.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {logs.map((l) => {
                const d = (l.details ?? {}) as Record<string, unknown>
                const after = (d.after ?? d) as Record<string, unknown>
                const what = (after.last_name ? `${after.last_name} ${after.first_name ?? ''}` : after.name ?? after.email ?? (d.count != null ? `${d.count} élément(s)` : d.absents != null ? `${d.absents} absent(s)` : '')) as string
                return <li key={l.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span><b>{ACTIONS[l.action] ?? l.action}</b> · {ENTITIES[l.entity] ?? l.entity} {what && <span className="text-slate-500">— {what}</span>}</span><span className="text-xs text-slate-400">{fmtDateTime(l.created_at, org.timezone)}</span></li>
              })}
            </ul>
          )}
        </Card>
      )}
    </div>
  )
}
