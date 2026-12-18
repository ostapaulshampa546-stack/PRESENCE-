import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CalendarRange, IdCard } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Alert, Button, Card, Field, Modal, useToast } from './ui'
import { fmtDate, todayIn } from '../lib/format'
import { daysToYearEnd, nextAcademicYear, suggestedYearEnd, yearEnded } from '../lib/academicYear'

/** Année scolaire / académique : date de fin (expiration des cartes) et passage à la nouvelle année. */
export function AcademicYearCard() {
  const { org, role, refresh } = useAuth()
  const toast = useToast()
  const [end, setEnd] = useState(org?.academic_year_end ?? '')
  const [saving, setSaving] = useState(false)
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<{ year: string; cards: number } | null>(null)
  if (!org || org.type === 'company') return null
  const label = org.type === 'school' ? 'scolaire' : 'académique'
  const ended = yearEnded(org)
  const left = daysToYearEnd(org)

  async function saveEnd(e: FormEvent) {
    e.preventDefault()
    if (!org) return
    setSaving(true)
    const { error, count } = await supabase.from('organizations').update({ academic_year_end: end || null }, { count: 'exact' }).eq('id', org.id)
    setSaving(false)
    if (error || !count) return toast('error', error ? errorMessage(error) : 'Modification non autorisée.')
    toast('success', end ? `Fin de l'année fixée au ${fmtDate(end)} : les cartes expireront après cette date.` : 'Date de fin retirée.')
    refresh()
  }

  return (
    <Card>
      <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><CalendarRange className="h-5 w-5 text-electric-600" /> Année {label}</h2>
      <div data-testid="academic-year">
        <p className="text-sm">Année en cours : <b>{org.academic_year ?? '—'}</b></p>
        {org.academic_year_end
          ? ended
            ? <p className="mt-1 text-sm font-semibold text-rose-700" data-testid="year-status">Terminée le {fmtDate(org.academic_year_end)} : les cartes ont expiré, les pointages sont refusés.</p>
            : <p className="mt-1 text-sm text-slate-600" data-testid="year-status">Les cartes sont valables jusqu'au <b>{fmtDate(org.academic_year_end)}</b>{left !== null && left <= 30 && <span className="font-semibold text-amber-700"> ({left} jour{left > 1 ? 's' : ''})</span>}.</p>
          : <p className="mt-1 text-sm text-amber-700" data-testid="year-status">Aucune date de fin : fixez-la pour que les cartes expirent à la fin de l'année.</p>}
      </div>
      {role === 'org_admin' && <form onSubmit={saveEnd} className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-[10rem] flex-1"><Field label="Fin de l'année (expiration des cartes)"><input type="date" className="input" value={end} min={todayIn(org.timezone)} onChange={(e) => setEnd(e.target.value)} /></Field></div>
        <Button type="submit" variant="secondary" loading={saving} disabled={end === (org.academic_year_end ?? '')}>Enregistrer la date</Button>
      </form>}
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
        <p className="font-semibold text-navy-900">Nouvelle année</p>
        <p className="mt-1 text-slate-600">Le compte, les membres, les classes, les matricules et tout l'historique sont conservés. Chaque membre reçoit une nouvelle carte (nouveau QR) ; les anciennes cartes sont refusées au scanner.</p>
        <Button className="mt-2" variant={ended ? 'primary' : 'secondary'} onClick={() => setOpen(true)}>Démarrer l'année {nextAcademicYear(org.academic_year)}</Button>
        {done && (
          <Alert kind="success">
            Année {done.year} démarrée : {done.cards} nouvelle{done.cards > 1 ? 's' : ''} carte{done.cards > 1 ? 's' : ''}.{' '}
            <Link to="/cards" className="inline-flex items-center gap-1 font-semibold underline"><IdCard className="h-4 w-4" /> Imprimer les nouvelles cartes</Link>
          </Alert>
        )}
      </div>
      {open && <NewYearModal onClose={() => setOpen(false)} onDone={(r) => { setOpen(false); setDone(r); refresh() }} />}
    </Card>
  )
}

function NewYearModal({ onClose, onDone }: { onClose: () => void; onDone: (r: { year: string; cards: number }) => void }) {
  const { org } = useAuth()
  const [year, setYear] = useState(() => nextAcademicYear(org?.academic_year))
  const [end, setEnd] = useState(() => suggestedYearEnd(nextAcademicYear(org?.academic_year), org?.academic_year_end))
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!org) return null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!org) return
    setError('')
    if (!/^\d{4}-\d{4}$/.test(year) || Number(year.slice(5)) !== Number(year.slice(0, 4)) + 1) return setError('Année au format 2027-2028 (deux années qui se suivent).')
    if (!end || end <= todayIn(org.timezone)) return setError('La date de fin doit être dans le futur.')
    setBusy(true)
    const { data, error } = await supabase.rpc('start_new_academic_year', { p_org: org.id, p_year: year, p_end: end })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone(data as unknown as { year: string; cards: number })
  }

  return (
    <Modal open onClose={onClose} title="Démarrer la nouvelle année">
      <form onSubmit={submit} className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nouvelle année"><input className="input" value={year} onChange={(e) => { setYear(e.target.value); if (/^\d{4}-\d{4}$/.test(e.target.value)) setEnd(suggestedYearEnd(e.target.value)) }} placeholder="2027-2028" /></Field>
          <Field label="Fin de la nouvelle année"><input type="date" className="input" value={end} min={todayIn(org.timezone)} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <Alert kind="info">Toutes les cartes actuelles ({org.academic_year ?? 'année en cours'}) seront désactivées et de nouvelles cartes générées pour tous les membres. Pensez à les imprimer et les distribuer.</Alert>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Je confirme : les anciennes cartes ne fonctionneront plus.</label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={busy} disabled={!confirm}>Démarrer l'année {year}</Button>
        </div>
      </form>
    </Modal>
  )
}
