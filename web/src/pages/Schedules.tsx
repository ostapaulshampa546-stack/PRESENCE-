import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, Pencil, Trash2, Clock } from 'lucide-react'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Badge, Button, Card, Empty, Field, Modal, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { can, WEEKDAYS } from '../lib/labels'
import { unitOptions, useUnits } from '../lib/hooks'
import { fullName } from '../lib/format'

type Schedule = Tables<'schedules'>

export function SchedulesPage() {
  const { org, role } = useOrg()
  const toast = useToast()
  const { units, label } = useUnits(org.id)
  const [list, setList] = useState<Schedule[] | null>(null)
  const [editing, setEditing] = useState<Schedule | 'new' | null>(null)
  const manage = can.manageStructure(role)

  const load = useCallback(async () => {
    const { data } = await supabase.from('schedules').select('*').eq('org_id', org.id).order('start_time')
    setList(data ?? [])
  }, [org.id])
  useEffect(() => { load() }, [load])

  async function remove(s: Schedule) {
    if (!confirmAction(`Supprimer l'horaire « ${s.name} » ?`)) return
    const { error } = await supabase.from('schedules').delete().eq('id', s.id)
    if (error) return toast('error', errorMessage(error))
    load()
  }

  const title = org.type === 'university' ? 'Horaires des cours' : org.type === 'company' ? 'Horaires de travail' : 'Horaires des classes'

  return (
    <div>
      <PageHeader title={title}
        subtitle={`Sans horaire spécifique, l'horaire par défaut s'applique : ${org.default_start_time.slice(0, 5)} – ${org.default_end_time.slice(0, 5)}, tolérance ${org.late_tolerance_minutes} min.`}
        actions={manage && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Nouvel horaire</Button>} />
      {!list ? <Spinner /> : list.length === 0 ? <Empty title="Aucun horaire défini">L'horaire par défaut de l'établissement est utilisé pour calculer retards et départs anticipés.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((s) => (
            <Card key={s.id} className="flex gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-electric-50 text-electric-600"><Clock className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-navy-900">{s.name}</div>
                <div className="text-sm text-slate-600">{s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)} · tolérance {s.late_tolerance_minutes ?? org.late_tolerance_minutes} min{s.room ? ` · salle ${s.room}` : ''}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {WEEKDAYS.map((d, i) => <Badge key={d} className={s.weekdays.includes(i + 1) ? 'bg-electric-600 text-white' : 'bg-slate-100 text-slate-400'}>{d}</Badge>)}
                </div>
                <div className="mt-1 text-xs text-slate-500">{s.unit_id ? label(s.unit_id) : 'Toute l\'organisation'}</div>
              </div>
              {manage && <div className="flex flex-col">
                <button onClick={() => setEditing(s)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Modifier"><Pencil className="h-4 w-4" /></button>
                <button onClick={() => remove(s)} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>
              </div>}
            </Card>
          ))}
        </div>
      )}
      {editing && <ScheduleForm schedule={editing === 'new' ? null : editing} units={units} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

function ScheduleForm({ schedule, units, onClose, onSaved }: { schedule: Schedule | null; units: ReturnType<typeof useUnits>['units']; onClose: () => void; onSaved: () => void }) {
  const { org } = useOrg()
  const [instructors, setInstructors] = useState<Tables<'people'>[]>([])
  const [f, setF] = useState({
    name: schedule?.name ?? '', unit_id: schedule?.unit_id ?? '', weekdays: schedule?.weekdays ?? org.working_days,
    start_time: schedule?.start_time.slice(0, 5) ?? org.default_start_time.slice(0, 5), end_time: schedule?.end_time.slice(0, 5) ?? org.default_end_time.slice(0, 5),
    tolerance: schedule?.late_tolerance_minutes?.toString() ?? '', room: schedule?.room ?? '', instructor: schedule?.instructor_person_id ?? '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (org.type === 'company') return
    supabase.from('people').select('*').eq('org_id', org.id).in('kind', ['teacher', 'professor']).eq('active', true).order('last_name').then(({ data }) => setInstructors(data ?? []))
  }, [org.id, org.type])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setError('Le nom est obligatoire.')
    if (!f.weekdays.length) return setError('Choisissez au moins un jour.')
    if (f.end_time <= f.start_time) return setError("L'heure de fin doit être après l'heure de début.")
    const tol = f.tolerance === '' ? null : Number(f.tolerance)
    if (tol !== null && (isNaN(tol) || tol < 0 || tol > 240)) return setError('Tolérance entre 0 et 240 minutes.')
    setSaving(true)
    const row = { name: f.name.trim(), unit_id: f.unit_id || null, weekdays: [...f.weekdays].sort(), start_time: f.start_time, end_time: f.end_time, late_tolerance_minutes: tol, room: f.room.trim() || null, instructor_person_id: f.instructor || null }
    const { error } = schedule ? await supabase.from('schedules').update(row).eq('id', schedule.id) : await supabase.from('schedules').insert({ ...row, org_id: org.id })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    onSaved()
  }

  const toggleDay = (d: number) => setF({ ...f, weekdays: f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d] })

  return (
    <Modal open onClose={onClose} title={schedule ? "Modifier l'horaire" : 'Nouvel horaire'}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Nom *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={org.type === 'university' ? 'Ex. Algorithmique — CM' : 'Ex. Horaire du matin'} /></Field>
        <Field label="S'applique à">
          <select className="input" value={f.unit_id} onChange={(e) => setF({ ...f, unit_id: e.target.value })}>
            <option value="">Toute l'organisation</option>
            {unitOptions(units).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
        </Field>
        <div>
          <span className="label">Jours *</span>
          <div className="flex flex-wrap gap-2">{WEEKDAYS.map((d, i) => (
            <button type="button" key={d} onClick={() => toggleDay(i + 1)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${f.weekdays.includes(i + 1) ? 'bg-electric-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{d}</button>
          ))}</div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Début *"><input type="time" className="input" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
          <Field label="Fin *"><input type="time" className="input" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></Field>
          <Field label="Tolérance (min)"><input type="number" min={0} max={240} className="input" placeholder={String(org.late_tolerance_minutes)} value={f.tolerance} onChange={(e) => setF({ ...f, tolerance: e.target.value })} /></Field>
        </div>
        {org.type !== 'company' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Salle"><input className="input" value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} /></Field>
            <Field label={org.type === 'university' ? 'Professeur' : 'Enseignant'}>
              <select className="input" value={f.instructor} onChange={(e) => setF({ ...f, instructor: e.target.value })}>
                <option value="">—</option>
                {instructors.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
              </select>
            </Field>
          </div>
        )}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button type="submit" loading={saving}>Enregistrer</Button></div>
      </form>
    </Modal>
  )
}
