import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search, Download, Hash, Pencil, Camera, IdCard, Archive, RotateCcw, Trash2 } from 'lucide-react'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, Empty, Field, Modal, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { can, KIND_LABELS, KINDS_BY_ORG, VOCAB, type PersonKind } from '../lib/labels'
import { downloadCsv, fullName } from '../lib/format'
import { LocationFields } from '../components/LocationFields'
import { RDC_PROVINCES, placeLabel } from '../lib/rdc'
import { unitOptions, useUnits } from '../lib/hooks'

type Person = Tables<'people'>

export function PeoplePage() {
  const { org, role } = useOrg()
  const toast = useToast()
  const { units, label } = useUnits(org.id)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState('')
  const [kind, setKind] = useState('')
  const [province, setProvince] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<Person | 'new' | null>(null)
  const [genBusy, setGenBusy] = useState(false)
  const vocab = VOCAB[org.type]
  const manage = can.manageMembers(role)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('people').select('*').eq('org_id', org.id).order('last_name').order('first_name')
    if (error) toast('error', errorMessage(error))
    setPeople(data ?? [])
  }, [org.id, toast])
  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (people ?? []).filter((p) =>
      (showArchived ? !p.active : p.active) &&
      (!unit || p.unit_id === unit) && (!kind || p.kind === kind) && (!province || (province === '-' ? !p.province : p.province === province)) &&
      (!term || `${fullName(p)} ${p.matricule ?? ''} ${p.badge_code ?? ''} ${p.email ?? ''} ${p.city ?? ''}`.toLowerCase().includes(term)))
  }, [people, q, unit, kind, province, showArchived])

  async function generate() {
    setGenBusy(true)
    const { data, error } = await supabase.rpc('generate_matricules', { p_org: org.id, p_unit: unit || undefined })
    setGenBusy(false)
    if (error) return toast('error', errorMessage(error))
    toast('success', data ? `${data} matricule(s) générés avec succès.` : 'Tous les membres ont déjà un matricule.')
    load()
  }

  function exportCsv() {
    downloadCsv(`membres-${org.name}.csv`, ['N°', 'Nom', 'Postnom', 'Prénom', 'Type', 'Matricule', 'Badge', 'Unité', 'Province', 'Ville / commune', 'Adresse', 'Téléphone', 'E-mail', 'Statut'],
      filtered.map((p, i) => [i + 1, p.last_name, p.middle_name, p.first_name, KIND_LABELS[p.kind], p.matricule, p.badge_code, label(p.unit_id), p.province, p.city, p.address, p.phone, p.email, p.active ? 'Actif' : 'Archivé']))
  }

  async function toggleActive(p: Person) {
    if (!confirmAction(p.active ? `Archiver ${fullName(p)} ? Il ne pourra plus pointer.` : `Réactiver ${fullName(p)} ?`)) return
    const { error } = await supabase.from('people').update({ active: !p.active, archived_at: p.active ? new Date().toISOString() : null }).eq('id', p.id)
    if (error) return toast('error', errorMessage(error))
    toast('success', p.active ? 'Membre archivé.' : 'Membre réactivé.')
    load()
  }

  async function remove(p: Person) {
    if (!confirmAction(`Supprimer définitivement ${fullName(p)} et tout son historique de présence ? Cette action est irréversible.`)) return
    const { error } = await supabase.from('people').delete().eq('id', p.id)
    if (error) return toast('error', errorMessage(error))
    toast('success', 'Membre supprimé.')
    load()
  }

  return (
    <div>
      <PageHeader
        title={`${vocab.members} & personnel`}
        subtitle={`${people?.filter((p) => p.active).length ?? 0} membre(s) actif(s) — limite de l'abonnement : ${org.member_limit}`}
        actions={
          <>
            {manage && <Button variant="secondary" onClick={generate} loading={genBusy}><Hash className="h-4 w-4" /> Générer les matricules</Button>}
            <Button variant="secondary" onClick={exportCsv} disabled={!filtered.length}><Download className="h-4 w-4" /> Exporter Excel</Button>
            {manage && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Nouveau</Button>}
          </>
        }
      />
      <Card className="mb-4">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="Rechercher (nom, matricule, badge, e-mail, ville)" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unité">
            <option value="">Toutes les unités</option>
            {unitOptions(units).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
          <select className="input" value={province} onChange={(e) => setProvince(e.target.value)} aria-label="Province de domicile">
            <option value="">Toutes les provinces</option>
            {RDC_PROVINCES.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
            <option value="-">Province non renseignée</option>
          </select>
          <div className="flex gap-2">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
              <option value="">Tous les types</option>
              {KINDS_BY_ORG[org.type].map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
            </select>
            <label className="flex shrink-0 items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Archivés</label>
          </div>
        </div>
      </Card>

      {!people ? <Spinner /> : filtered.length === 0 ? (
        <Empty title="Aucun membre trouvé">
          {manage && people.length === 0 && <>Commencez par créer vos <Link className="text-electric-600 underline" to="/structure">{vocab.units.toLowerCase()}</Link>, puis ajoutez vos membres.</>}
        </Empty>
      ) : (
        <Card className="overflow-hidden p-0 sm:p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-3">N°</th><th className="px-4 py-3">Nom</th><th className="px-4 py-3">Matricule</th><th className="hidden px-4 py-3 md:table-cell">Unité</th><th className="hidden px-4 py-3 sm:table-cell">Type</th><th className="px-4 py-3 text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p, i) => (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2 text-slate-400">{i + 1}</td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-3">
                        <Avatar path={p.photo_path} name={fullName(p)} size={36} />
                        <div><Link to={`/people/${p.id}`} className="font-medium text-navy-900 hover:text-electric-600 hover:underline" title="Fiche de présence">{fullName(p)}</Link>{p.job_title && <div className="text-xs text-slate-500">{p.job_title}</div>}{placeLabel(p) && <div className="text-xs text-slate-500" data-testid="person-place">{placeLabel(p)}</div>}</div>
                      </div>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{p.matricule ?? <span className="text-slate-400">—</span>}</td>
                    <td className="hidden px-4 py-2 md:table-cell">{label(p.unit_id)}</td>
                    <td className="hidden px-4 py-2 sm:table-cell"><Badge>{KIND_LABELS[p.kind]}</Badge></td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        <Link to={`/cards?person=${p.id}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Carte QR"><IdCard className="h-4 w-4" /></Link>
                        {manage && <button onClick={() => setEditing(p)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Modifier"><Pencil className="h-4 w-4" /></button>}
                        {manage && <button onClick={() => toggleActive(p)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title={p.active ? 'Archiver' : 'Réactiver'}>{p.active ? <Archive className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}</button>}
                        {can.deleteMembers(role) && !p.active && <button onClick={() => remove(p)} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" title="Supprimer"><Trash2 className="h-4 w-4" /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {editing && (
        <PersonForm person={editing === 'new' ? null : editing} people={people ?? []} units={units} defaultUnit={unit}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
      )}
    </div>
  )
}

export function PersonForm({ person, people, units, defaultUnit, onClose, onSaved }: {
  person: Person | null; people: Person[]; units: ReturnType<typeof useUnits>['units']; defaultUnit: string; onClose: () => void; onSaved: () => void
}) {
  const { org } = useOrg()
  const toast = useToast()
  const kinds = KINDS_BY_ORG[org.type]
  const [f, setF] = useState({
    kind: (person?.kind ?? kinds[0]) as PersonKind,
    last_name: person?.last_name ?? '', middle_name: person?.middle_name ?? '', first_name: person?.first_name ?? '',
    gender: person?.gender ?? '', birth_date: person?.birth_date ?? '', phone: person?.phone ?? '', email: person?.email ?? '',
    matricule: person?.matricule ?? '', badge_code: person?.badge_code ?? '', unit_id: person?.unit_id ?? defaultUnit,
    job_title: person?.job_title ?? '', manager_id: person?.manager_id ?? '',
    parent_name: person?.parent_name ?? '', parent_phone: person?.parent_phone ?? '',
    // Nouveau membre : domicile proposé dans la province et la ville de l'établissement
    province: person ? person.province ?? '' : org.province ?? '', city: person ? person.city ?? '' : org.city ?? '', address: person?.address ?? '',
  })
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })

  function pickPhoto(file: File | undefined) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setError('Format photo accepté : JPG, PNG ou WebP.')
    if (file.size > 5 * 1024 * 1024) return setError('La photo ne doit pas dépasser 5 Mo.')
    setPhoto(file); setPreview(URL.createObjectURL(file)); setError('')
  }

  function validate() {
    const e: Record<string, string> = {}
    if (!f.last_name.trim()) e.last_name = 'Le nom est obligatoire.'
    if (!f.first_name.trim()) e.first_name = 'Le prénom est obligatoire.'
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = 'E-mail invalide.'
    if (f.phone && !/^\+?[\d\s().-]{6,20}$/.test(f.phone)) e.phone = 'Téléphone invalide.'
    if (f.parent_phone && !/^\+?[\d\s().-]{6,20}$/.test(f.parent_phone)) e.parent_phone = 'Numéro invalide (ex. +243 97 123 4567).'
    if (f.matricule && !/^[A-Za-z0-9/_-]{2,30}$/.test(f.matricule)) e.matricule = 'Lettres, chiffres, - / _ uniquement.'
    if (['pupil', 'student'].includes(f.kind) && !f.unit_id) e.unit_id = 'La classe / promotion est obligatoire.'
    if (f.birth_date && f.birth_date > new Date().toISOString().slice(0, 10)) e.birth_date = 'Date future invalide.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setError('')
    if (!validate()) return
    setSaving(true)
    const row = {
      kind: f.kind, last_name: f.last_name.trim(), middle_name: f.middle_name.trim() || null, first_name: f.first_name.trim(),
      gender: f.gender || null, birth_date: f.birth_date || null, phone: f.phone.trim() || null, email: f.email.trim() || null,
      matricule: f.matricule.trim() || null, badge_code: f.badge_code.trim() || null, unit_id: f.unit_id || null,
      job_title: f.job_title.trim() || null, manager_id: f.manager_id || null,
      parent_name: f.parent_name.trim() || null, parent_phone: f.parent_phone.trim() || null,
      province: f.province || null, city: f.city.trim() || null, address: f.address.trim() || null,
    }
    const res = person
      ? await supabase.from('people').update(row).eq('id', person.id).select().single()
      : await supabase.from('people').insert({ ...row, org_id: org.id }).select().single()
    if (res.error) { setSaving(false); return setError(errorMessage(res.error)) }
    if (photo) {
      const ext = photo.type.split('/')[1]
      const path = `${org.id}/photos/${res.data.id}-${Date.now()}.${ext}`
      const up = await supabase.storage.from('media').upload(path, photo, { upsert: true, contentType: photo.type })
      if (up.error) { setSaving(false); return setError(`Fiche enregistrée, mais la photo n'a pas pu être envoyée : ${errorMessage(up.error)}`) }
      await supabase.from('people').update({ photo_path: path }).eq('id', res.data.id)
      if (person?.photo_path) await supabase.storage.from('media').remove([person.photo_path])
    }
    setSaving(false)
    toast('success', person ? 'Fiche mise à jour.' : 'Membre enregistré avec succès.')
    onSaved()
  }

  const managers = people.filter((p) => p.active && p.id !== person?.id && p.kind !== 'pupil' && p.kind !== 'student')

  return (
    <Modal open onClose={onClose} title={person ? 'Modifier la fiche' : `Nouveau membre`} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <div className="flex items-center gap-4">
          {preview ? <img src={preview} alt="Aperçu" className="h-20 w-20 rounded-xl object-cover" /> : <Avatar path={person?.photo_path} name={`${f.last_name} ${f.first_name}`.trim() || '?'} size={80} />}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-electric-600 px-4 py-2 text-sm font-semibold text-white hover:bg-electric-500">
            <Camera className="h-4 w-4" /> Photo
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="user" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nom *" error={errors.last_name}><input className="input" value={f.last_name} onChange={set('last_name')} /></Field>
          <Field label="Postnom"><input className="input" value={f.middle_name} onChange={set('middle_name')} /></Field>
          <Field label="Prénom *" error={errors.first_name}><input className="input" value={f.first_name} onChange={set('first_name')} /></Field>
          <Field label="Type *">
            <select className="input" value={f.kind} onChange={set('kind')}>{kinds.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}</select>
          </Field>
          <Field label={org.type === 'school' ? 'Classe *' : org.type === 'university' ? 'Promotion / département' : 'Département / service'} error={errors.unit_id}>
            <select className="input" value={f.unit_id} onChange={set('unit_id')}>
              <option value="">—</option>
              {unitOptions(units).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </Field>
          <Field label="Sexe">
            <select className="input" value={f.gender} onChange={set('gender')}><option value="">—</option><option value="M">Masculin</option><option value="F">Féminin</option></select>
          </Field>
          <Field label="Date de naissance" error={errors.birth_date}><input type="date" className="input" value={f.birth_date} onChange={set('birth_date')} /></Field>
          <Field label="Téléphone" error={errors.phone}><input className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="E-mail" error={errors.email}><input type="email" className="input" value={f.email} onChange={set('email')} /></Field>
          <Field label="Matricule" error={errors.matricule} hint="Laisser vide pour le générer automatiquement"><input className="input font-mono" value={f.matricule} onChange={set('matricule')} /></Field>
          <Field label="Code badge" hint="Badge RFID / code-barres (facultatif)"><input className="input font-mono" value={f.badge_code} onChange={set('badge_code')} /></Field>
          {org.type !== 'school' || !['pupil'].includes(f.kind) ? (
            <Field label="Fonction / titre"><input className="input" value={f.job_title} onChange={set('job_title')} /></Field>
          ) : <div />}
          {org.type !== 'company' && (
            <>
              <Field label="Parent / tuteur" hint="Ex. Maman Esther, M. Mukendi"><input className="input" value={f.parent_name} onChange={set('parent_name')} /></Field>
              <Field label="WhatsApp du parent" error={errors.parent_phone} hint="Pour prévenir le parent en un clic"><input className="input" inputMode="tel" placeholder="+243 97 123 4567" value={f.parent_phone} onChange={set('parent_phone')} /></Field>
            </>
          )}
          <LocationFields province={f.province} city={f.city} suffix=" (domicile)" onChange={(v) => setF((x) => ({ ...x, ...v }))} />
          <Field label="Adresse (quartier, avenue, n°)"><input className="input" maxLength={200} value={f.address} onChange={set('address')} placeholder="Ex. Q. Matonge, av. Kabinda 12" /></Field>
          {org.type === 'company' && (
            <Field label="Responsable hiérarchique">
              <select className="input" value={f.manager_id} onChange={set('manager_id')}>
                <option value="">—</option>
                {managers.map((m) => <option key={m.id} value={m.id}>{fullName(m)}</option>)}
              </select>
            </Field>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={saving}>{person ? 'Enregistrer' : `Enregistrer le membre`}</Button>
        </div>
      </form>
    </Modal>
  )
}
