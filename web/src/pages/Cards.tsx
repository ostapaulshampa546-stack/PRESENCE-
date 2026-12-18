import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { QRCodeCanvas } from 'qrcode.react'
import { Printer, Download, RefreshCw, Pencil } from 'lucide-react'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useAuth, useOrg } from '../context/AuthContext'
import { Avatar, Button, Card, Empty, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { can, KIND_LABELS } from '../lib/labels'
import { fmtDate, fullName, QR_PREFIX } from '../lib/format'
import { placeLabel } from '../lib/rdc'
import { PersonForm } from './People'
import { unitOptions, useUnits } from '../lib/hooks'
import type { Org } from '../context/AuthContext'

type Person = Tables<'people'>

export function PersonCard({ person, org, unitLabel }: { person: Person; org: Org; unitLabel: string }) {
  const name = fullName(person)
  function downloadQr() {
    const canvas = document.getElementById(`qr-${person.id}`) as HTMLCanvasElement | null
    if (!canvas) return
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = `QR-${person.matricule?.replace(/\//g, '_') ?? person.last_name}.png`
    a.click()
  }
  return (
    <div className="print-area break-inside-avoid overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm" style={{ width: 340 }}>
      <div className="bg-electric-600 px-3 py-2 text-center text-sm font-bold text-white">{org.name}</div>
      <div className="flex gap-3 p-3">
        <div className="overflow-hidden rounded-lg border border-slate-200"><Avatar path={person.photo_path} name={name} size={86} /></div>
        <div className="min-w-0 flex-1 text-xs">
          <div className="text-sm leading-tight font-bold text-navy-900">{name}</div>
          <div className="mt-1 text-slate-600">{unitLabel !== '—' ? unitLabel : KIND_LABELS[person.kind]}</div>
          {org.academic_year && <div className="text-slate-600">{org.academic_year}</div>}
          <div className="mt-1 font-semibold">Matricule : <span className="font-mono">{person.matricule ?? '—'}</span></div>
          <div data-testid="card-details" className="mt-0.5 space-y-px text-[11px] text-slate-600">
            {org.card_fields.includes('birth_date') && person.birth_date && <div>Né(e) le {fmtDate(person.birth_date)}</div>}
            {org.card_fields.includes('home') && placeLabel(person) && <div>Domicile : {placeLabel(person)}</div>}
            {org.card_fields.includes('phone') && person.phone && <div>Tél. : {person.phone}</div>}
            {org.card_fields.includes('parent') && (person.parent_name || person.parent_phone) && <div>Parent : {[person.parent_name, person.parent_phone].filter(Boolean).join(' · ')}</div>}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-dashed border-slate-300 p-3">
        <QRCodeCanvas id={`qr-${person.id}`} value={QR_PREFIX + person.qr_token} size={96} level="M" marginSize={1} />
        <div className="text-[10px] text-slate-500">
          Carte personnelle et incessible.<br />
          {org.type === 'company' ? 'À présenter à l\'entrée et à la sortie.' : org.academic_year_end ? <>Valable jusqu'au <b data-testid="card-valid-until">{fmtDate(org.academic_year_end)}</b>.</> : `Valable pour l'année ${org.academic_year ?? 'en cours'}.`}<br />
          {org.phone && <>En cas de perte : {org.phone}</>}
          <button onClick={downloadQr} className="no-print mt-1 flex items-center gap-1 text-electric-600"><Download className="h-3 w-3" /> Télécharger le QR</button>
        </div>
      </div>
    </div>
  )
}

export function CardsPage() {
  const { org, role } = useOrg()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { units, label } = useUnits(org.id)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [editing, setEditing] = useState<Person | null>(null)
  const unit = params.get('unit') ?? ''
  const personId = params.get('person') ?? ''

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('people').select('*').eq('org_id', org.id).eq('active', true).order('last_name').order('first_name')
    if (error) toast('error', errorMessage(error))
    setPeople(data ?? [])
  }, [org.id, toast])
  useEffect(() => { load() }, [load])

  const list = useMemo(() => (people ?? []).filter((p) => (personId ? p.id === personId : !unit || p.unit_id === unit)), [people, unit, personId])

  async function regenerate(p: Person) {
    if (!confirmAction(`Régénérer le QR code de ${fullName(p)} ? L'ancienne carte ne fonctionnera plus (à utiliser en cas de perte ou de vol).`)) return
    const { error } = await supabase.rpc('regenerate_qr', { p_person: p.id })
    if (error) return toast('error', errorMessage(error))
    toast('success', 'Nouveau QR code généré. Imprimez la nouvelle carte.')
    load()
  }

  return (
    <div>
      <PageHeader title="Cartes QR" subtitle="Chaque carte contient un jeton secret unique (non devinable), différent du matricule."
        actions={<Button onClick={() => window.print()} disabled={!list.length}><Printer className="h-4 w-4" /> Imprimer ({list.length})</Button>} />
      <Card className="no-print mb-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <select className="input" value={unit} onChange={(e) => setParams(e.target.value ? { unit: e.target.value } : {})} aria-label="Unité">
            <option value="">Toutes les unités</option>
            {unitOptions(units).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
          <select className="input" value={personId} onChange={(e) => setParams(e.target.value ? { person: e.target.value } : {})} aria-label="Personne">
            <option value="">Toutes les personnes</option>
            {(people ?? []).map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
          </select>
        </div>
      </Card>
      {role === 'org_admin' && <CardFieldsPanel />}
      {!people ? <Spinner /> : list.length === 0 ? <Empty title="Aucune carte à afficher" /> : (
        <div className="flex flex-wrap gap-4">
          {list.map((p) => (
            <div key={p.id}>
              <PersonCard person={p} org={org} unitLabel={label(p.unit_id)} />
              {can.manageMembers(role) && (
                <div className="no-print mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  <button onClick={() => setEditing(p)} className="flex items-center gap-1 font-medium text-electric-600 hover:underline"><Pencil className="h-3 w-3" /> Modifier les coordonnées</button>
                  <button onClick={() => regenerate(p)} className="flex items-center gap-1 text-slate-500 hover:text-rose-600"><RefreshCw className="h-3 w-3" /> Carte perdue : régénérer le QR</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {editing && <PersonForm person={editing} people={people ?? []} units={units} defaultUnit="" onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

const CARD_FIELDS: { id: string; label: string }[] = [
  { id: 'birth_date', label: 'Date de naissance' },
  { id: 'parent', label: 'Parent / tuteur et son numéro' },
  { id: 'home', label: 'Domicile (ville, province)' },
  { id: 'phone', label: 'Téléphone du membre' },
]

/** Choix des informations imprimées sur les cartes (administrateur). */
function CardFieldsPanel() {
  const { org, refresh } = useAuth()
  const toast = useToast()
  const [fields, setFields] = useState<string[]>(org?.card_fields ?? [])
  if (!org) return null
  async function toggle(id: string, on: boolean) {
    if (!org) return
    const before = fields
    const next = on ? [...fields, id] : fields.filter((f) => f !== id)
    setFields(next)
    const { error, count } = await supabase.from('organizations').update({ card_fields: next }, { count: 'exact' }).eq('id', org.id)
    if (error || !count) { setFields(before); return toast('error', error ? errorMessage(error) : 'Modification non autorisée.') }
    await refresh()
  }
  return (
    <Card className="no-print mb-4">
      <p className="text-sm font-semibold text-navy-900">Informations imprimées sur les cartes</p>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {CARD_FIELDS.map((f) => (
          <label key={f.id} className="flex items-center gap-1.5"><input type="checkbox" checked={fields.includes(f.id)} onChange={(e) => toggle(f.id, e.target.checked)} /> {f.label}</label>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500">Les coordonnées de chaque membre se corrigent avec « Modifier les coordonnées » sous sa carte.</p>
    </Card>
  )
}
