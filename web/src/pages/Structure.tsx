import { useEffect, useState, type FormEvent } from 'react'
import { Plus, Pencil, Trash2, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { supabase, errorMessage } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Button, Card, Empty, Field, Modal, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { can, UNIT_LABELS, UNITS_BY_ORG, VOCAB, type UnitKind } from '../lib/labels'
import { unitPath, useUnits, type Unit } from '../lib/hooks'

export function StructurePage() {
  const { org, role } = useOrg()
  const toast = useToast()
  const kinds = UNITS_BY_ORG[org.type]
  const [tab, setTab] = useState<UnitKind>(org.type === 'school' ? 'class' : kinds[0])
  const { units, loading, reload } = useUnits(org.id)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [editing, setEditing] = useState<Unit | 'new' | null>(null)
  const manage = can.manageStructure(role)

  useEffect(() => {
    supabase.from('people').select('unit_id').eq('org_id', org.id).eq('active', true).then(({ data }) => {
      const c: Record<string, number> = {}
      for (const r of data ?? []) if (r.unit_id) c[r.unit_id] = (c[r.unit_id] ?? 0) + 1
      setCounts(c)
    })
  }, [org.id, units])

  const list = units.filter((u) => u.kind === tab)

  async function remove(u: Unit) {
    const children = units.filter((x) => x.parent_id === u.id).length
    if (!confirmAction(`Supprimer « ${u.name} »${children ? ` et ses ${children} sous-unité(s)` : ''} ? Les membres rattachés seront détachés (non supprimés).`)) return
    const { error } = await supabase.from('units').delete().eq('id', u.id)
    if (error) return toast('error', errorMessage(error))
    toast('success', 'Unité supprimée.')
    reload()
  }

  return (
    <div>
      <PageHeader title={VOCAB[org.type].units} subtitle="Organisez votre structure : chaque membre est rattaché à une unité, qui détermine ses horaires."
        actions={manage && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Ajouter : {UNIT_LABELS[tab].toLowerCase()}</Button>} />
      <div className="mb-4 flex gap-2 overflow-x-auto">
        {kinds.map((k) => (
          <button key={k} onClick={() => setTab(k)} className={`shrink-0 rounded-lg px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-electric-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}>
            {UNIT_LABELS[k]}s <span className="ml-1 opacity-70">({units.filter((u) => u.kind === k).length})</span>
          </button>
        ))}
      </div>
      {loading ? <Spinner /> : list.length === 0 ? <Empty title={`Aucun(e) ${UNIT_LABELS[tab].toLowerCase()} pour l'instant`}>{manage && 'Utilisez le bouton « Ajouter » pour commencer.'}</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((u) => {
            const subs = units.filter((x) => x.parent_id === u.id)
            return (
              <Card key={u.id} className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-electric-50 text-sm font-bold text-electric-600">{(u.code ?? u.name).slice(0, 3)}</div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-navy-900">{u.name}</div>
                  {u.parent_id && <div className="text-xs text-slate-500">{unitPath(units, u.parent_id)}</div>}
                  {subs.length > 0 && <div className="mt-1 text-xs text-slate-500">{UNIT_LABELS[subs[0].kind as UnitKind]}s : {subs.map((s) => s.name).join(', ')}</div>}
                  <Link to={`/people`} className="mt-1 inline-block text-xs text-electric-600">{counts[u.id] ?? 0} membre(s)</Link>
                </div>
                {manage && (
                  <div className="flex">
                    <button onClick={() => setEditing(u)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Modifier"><Pencil className="h-4 w-4" /></button>
                    <button onClick={() => remove(u)} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>
                  </div>
                )}
                {!manage && <ChevronRight className="h-4 w-4 text-slate-300" />}
              </Card>
            )
          })}
        </div>
      )}
      {editing && <UnitForm unit={editing === 'new' ? null : editing} kind={tab} units={units} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </div>
  )
}

function UnitForm({ unit, kind, units, onClose, onSaved }: { unit: Unit | null; kind: UnitKind; units: Unit[]; onClose: () => void; onSaved: () => void }) {
  const { org } = useOrg()
  const toast = useToast()
  const [f, setF] = useState({ kind: (unit?.kind ?? kind) as UnitKind, name: unit?.name ?? '', code: unit?.code ?? '', parent_id: unit?.parent_id ?? '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const order = UNITS_BY_ORG[org.type]
  // parents possibles : unités d'un niveau plus général (ou n'importe quelle unité pour les sections)
  const parents = units.filter((u) => u.id !== unit?.id && order.indexOf(u.kind as UnitKind) < order.indexOf(f.kind))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setError('Le nom est obligatoire.')
    if (f.code && !/^[A-Za-z0-9-]{1,20}$/.test(f.code)) return setError('Code : lettres, chiffres et tirets (20 max.).')
    setSaving(true)
    const row = { kind: f.kind, name: f.name.trim(), code: f.code.trim().toUpperCase() || null, parent_id: f.parent_id || null }
    const { error } = unit ? await supabase.from('units').update(row).eq('id', unit.id) : await supabase.from('units').insert({ ...row, org_id: org.id })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast('success', 'Enregistré.')
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={unit ? 'Modifier' : `Ajouter : ${UNIT_LABELS[f.kind].toLowerCase()}`}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Type"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as UnitKind, parent_id: '' })}>{order.map((k) => <option key={k} value={k}>{UNIT_LABELS[k]}</option>)}</select></Field>
        <Field label="Nom *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={org.type === 'school' ? 'Ex. 1ère Primaire A' : org.type === 'university' ? 'Ex. L1 Informatique' : 'Ex. Comptabilité'} /></Field>
        <Field label="Code" hint="Utilisé comme préfixe des matricules (ex. 1P → 1P-001/26-27)"><input className="input font-mono uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        {parents.length > 0 && (
          <Field label="Rattaché à">
            <select className="input" value={f.parent_id} onChange={(e) => setF({ ...f, parent_id: e.target.value })}>
              <option value="">— Aucun —</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{unitPath(units, p.id)} ({UNIT_LABELS[p.kind as UnitKind]})</option>)}
            </select>
          </Field>
        )}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button type="submit" loading={saving}>Enregistrer</Button></div>
      </form>
    </Modal>
  )
}
