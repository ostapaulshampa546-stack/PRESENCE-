import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, Check, X, Paperclip, Trash2 } from 'lucide-react'
import { supabase, errorMessage, mediaUrl, type Tables } from '../lib/supabase'
import { useAuth, useOrg } from '../context/AuthContext'
import { Alert, Badge, Button, Card, Empty, Field, Modal, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { can } from '../lib/labels'
import { fmtDate, fullName, todayIn } from '../lib/format'

type Req = Tables<'absence_requests'> & { person: Pick<Tables<'people'>, 'last_name' | 'middle_name' | 'first_name' | 'matricule'> | null }

const STATUS = { pending: ['En attente', 'bg-amber-100 text-amber-700'], approved: ['Approuvée', 'bg-emerald-100 text-emerald-700'], rejected: ['Refusée', 'bg-rose-100 text-rose-700'] } as const

export function RequestsPage() {
  const { org, role, userId } = useOrg()
  const { myPerson } = useAuth()
  const toast = useToast()
  const [list, setList] = useState<Req[] | null>(null)
  const [filter, setFilter] = useState<'pending' | 'all'>('pending')
  const [creating, setCreating] = useState(false)
  const reviewer = can.reviewRequests(role)

  const load = useCallback(async () => {
    let q = supabase.from('absence_requests').select('*, person:people(last_name, middle_name, first_name, matricule)').eq('org_id', org.id).order('created_at', { ascending: false }).limit(200)
    if (filter === 'pending') q = q.eq('status', 'pending')
    const { data, error } = await q
    if (error) toast('error', errorMessage(error))
    setList((data ?? []) as unknown as Req[])
  }, [org.id, filter, toast])
  useEffect(() => { load() }, [load])

  async function review(r: Req, status: 'approved' | 'rejected') {
    const note = status === 'rejected' ? window.prompt('Motif du refus (facultatif) :') ?? '' : ''
    const { error } = await supabase.from('absence_requests').update({ status, reviewed_by: userId, reviewed_at: new Date().toISOString(), review_note: note || null }).eq('id', r.id)
    if (error) return toast('error', errorMessage(error))
    toast('success', status === 'approved' ? 'Demande approuvée : les absences concernées sont désormais excusées.' : 'Demande refusée.')
    load()
  }

  async function remove(r: Req) {
    if (!confirmAction('Supprimer cette demande ?')) return
    const { error } = await supabase.from('absence_requests').delete().eq('id', r.id)
    if (error) return toast('error', errorMessage(error))
    load()
  }

  async function openDoc(path: string) {
    // Fenêtre ouverte immédiatement (pendant le clic) pour ne pas être bloquée par les navigateurs mobiles
    const win = window.open('', '_blank')
    const url = await mediaUrl(path)
    if (url && win) { win.opener = null; win.location.href = url }
    else if (url) window.location.href = url
    else { win?.close(); toast('error', 'Document inaccessible.') }
  }

  const canCreate = can.viewOrgData(role) || !!myPerson

  return (
    <div>
      <PageHeader title={org.type === 'company' ? 'Justifications & congés' : "Justifications d'absence"}
        subtitle={reviewer ? 'Examinez les demandes : une demande approuvée transforme automatiquement les absences en « excusé » ou « congé ».' : 'Déposez et suivez vos demandes.'}
        actions={canCreate && <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> Nouvelle demande</Button>} />
      <div className="mb-4 flex gap-2">
        {(['pending', 'all'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${filter === f ? 'bg-electric-600 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{f === 'pending' ? 'En attente' : 'Toutes'}</button>)}
      </div>
      {!list ? <Spinner /> : list.length === 0 ? <Empty title="Aucune demande" /> : (
        <div className="space-y-3">
          {list.map((r) => (
            <Card key={r.id} className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-navy-900">{r.person ? fullName(r.person) : '—'}</span>
                  <Badge className={r.kind === 'leave' ? 'bg-violet-100 text-violet-700' : 'bg-sky-100 text-sky-700'}>{r.kind === 'leave' ? 'Congé' : 'Justification'}</Badge>
                  <Badge className={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                </div>
                <div className="mt-1 text-sm text-slate-600">Du {fmtDate(r.date_from)} au {fmtDate(r.date_to)} — {r.reason}</div>
                {r.review_note && <div className="mt-1 text-xs text-slate-500">Réponse : {r.review_note}</div>}
                {r.document_path && <button onClick={() => openDoc(r.document_path!)} className="mt-1 flex items-center gap-1 text-xs text-electric-600"><Paperclip className="h-3 w-3" /> Pièce justificative</button>}
              </div>
              <div className="flex gap-2">
                {reviewer && r.status === 'pending' && <>
                  <Button variant="success" onClick={() => review(r, 'approved')}><Check className="h-4 w-4" /> Approuver</Button>
                  <Button variant="danger" onClick={() => review(r, 'rejected')}><X className="h-4 w-4" /> Refuser</Button>
                </>}
                {(r.status === 'pending' && r.submitted_by === userId || can.manageMembers(role)) && <button onClick={() => remove(r)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {creating && <RequestForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load() }} />}
    </div>
  )
}

function RequestForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { org, role, userId } = useOrg()
  const { myPerson } = useAuth()
  const toast = useToast()
  const staff = can.viewOrgData(role)
  const [people, setPeople] = useState<Tables<'people'>[]>([])
  const today = todayIn(org.timezone)
  const [f, setF] = useState({ person_id: myPerson?.id ?? '', kind: 'justification' as 'justification' | 'leave', date_from: today, date_to: today, reason: '' })
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (staff) supabase.from('people').select('*').eq('org_id', org.id).eq('active', true).order('last_name').then(({ data }) => setPeople(data ?? []))
  }, [staff, org.id])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.person_id) return setError('Choisissez la personne concernée.')
    if (f.date_to < f.date_from) return setError('La date de fin doit être postérieure à la date de début.')
    if (f.reason.trim().length < 3) return setError('Précisez le motif.')
    if (file && file.size > 5 * 1024 * 1024) return setError('Le justificatif ne doit pas dépasser 5 Mo.')
    setSaving(true)
    let document_path: string | null = null
    if (file) {
      const path = `${org.id}/requests/${userId}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`
      const up = await supabase.storage.from('media').upload(path, file, { contentType: file.type })
      if (up.error) { setSaving(false); return setError(`Envoi du justificatif impossible : ${errorMessage(up.error)}`) }
      document_path = path
    }
    const { error } = await supabase.from('absence_requests').insert({ org_id: org.id, person_id: f.person_id, kind: f.kind, date_from: f.date_from, date_to: f.date_to, reason: f.reason.trim(), document_path, submitted_by: userId })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast('success', 'Demande envoyée.')
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title="Nouvelle demande">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {staff ? (
          <Field label="Personne concernée *">
            <select className="input" value={f.person_id} onChange={(e) => setF({ ...f, person_id: e.target.value })}>
              <option value="">—</option>
              {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}{p.matricule ? ` (${p.matricule})` : ''}</option>)}
            </select>
          </Field>
        ) : <p className="text-sm text-slate-600">Demande pour : <b>{myPerson ? fullName(myPerson) : '—'}</b></p>}
        {org.type === 'company' && (
          <Field label="Type"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'justification' | 'leave' })}><option value="justification">Justification d'absence</option><option value="leave">Demande de congé</option></select></Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Du *"><input type="date" className="input" value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value })} /></Field>
          <Field label="Au *"><input type="date" className="input" value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} /></Field>
        </div>
        <Field label="Motif *"><textarea className="input min-h-24" maxLength={1000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <Field label="Pièce justificative" hint="PDF, JPG ou PNG — 5 Mo max."><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button type="submit" loading={saving}>Envoyer</Button></div>
      </form>
    </Modal>
  )
}
