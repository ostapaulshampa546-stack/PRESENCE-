import { placeLabel } from '../lib/rdc'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, IdCard, Download, ClipboardList, MessageCircle, Copy, RefreshCw, ExternalLink } from 'lucide-react'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Avatar, Badge, Card, Empty, Spinner, StatCard, confirmAction, useToast } from '../components/ui'
import { parentMessage, parentUrl, waLink, waNumber } from '../lib/parents'
import { can, KIND_LABELS, METHOD_LABELS, STATUS_COLORS, STATUS_LABELS, WEEKDAYS, type AttendanceStatus } from '../lib/labels'
import { downloadCsv, fmtDate, fmtMinutes, fmtTime, fullName, todayIn } from '../lib/format'
import { useUnits } from '../lib/hooks'
import { isoWeekday } from '../components/WorkingDays'

type Att = Tables<'attendance'> & { schedules: { name: string } | null }
const RANK: Record<AttendanceStatus, number> = { present: 1, late: 2, excused: 3, leave: 4, absent: 5 }
const CODE: Record<AttendanceStatus, string> = { present: 'P', late: 'R', excused: 'E', leave: 'C', absent: 'A' }
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

function shiftMonth(month: string, n: number) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function PersonPage() {
  const { id = '' } = useParams()
  const { org, role } = useOrg()
  const { label } = useUnits(org.id)
  const today = todayIn(org.timezone)
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const [person, setPerson] = useState<Tables<'people'> | null | undefined>(undefined)
  const [rows, setRows] = useState<Att[] | null>(null)
  const [error, setError] = useState('')

  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const from = `${month}-01`, to = `${month}-${String(lastDay).padStart(2, '0')}`

  const load = useCallback(async () => {
    setError('')
    const [p, a] = await Promise.all([
      supabase.from('people').select('*').eq('org_id', org.id).eq('id', id).maybeSingle(),
      supabase.from('attendance').select('*, schedules(name)').eq('org_id', org.id).eq('person_id', id).gte('day', from).lte('day', to).order('day', { ascending: false }).order('check_in', { ascending: false }),
    ])
    if (p.error || a.error) setError(errorMessage(p.error ?? a.error))
    setPerson(p.data ?? null)
    setRows((a.data ?? []) as Att[])
  }, [org.id, id, from, to])

  useEffect(() => {
    load()
    // Un scan de cette personne sur un autre appareil apparaît immédiatement
    const ch = supabase.channel(`person-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance', filter: `person_id=eq.${id}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, id])

  const byDay = useMemo(() => {
    const map: Record<string, AttendanceStatus> = {}
    for (const r of rows ?? []) if (!map[r.day] || RANK[r.status] < RANK[map[r.day]]) map[r.day] = r.status
    return map
  }, [rows])
  const stats = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, excused: 0, leave: 0 }
    for (const s of Object.values(byDay)) c[s]++
    const marked = Object.keys(byDay).length
    const lateMin = (rows ?? []).reduce((t, r) => t + r.late_minutes, 0)
    return { ...c, lateMin, rate: marked ? Math.round((1000 * (c.present + c.late)) / marked) / 10 : null }
  }, [byDay, rows])

  if (person === undefined) return <Spinner />
  if (person === null) return <Empty title="Personne introuvable">Cette fiche n'existe pas ou n'appartient pas à votre établissement. <Link to="/people" className="text-electric-600 underline">Retour à la liste</Link></Empty>

  const name = fullName(person)
  const todayStatus = byDay[today]
  const todayRow = (rows ?? []).find((r) => r.day === today)

  function exportCsv() {
    downloadCsv(`presences-${name}-${month}.csv`, ['Date', 'Séance', 'Statut', 'Arrivée', 'Départ', 'Retard (min)', 'Départ anticipé (min)', 'Heures sup. (min)', 'Méthode', 'Note'],
      (rows ?? []).map((r) => [r.day, r.schedules?.name, STATUS_LABELS[r.status], fmtTime(r.check_in, org.timezone), fmtTime(r.check_out, org.timezone), r.late_minutes, r.early_departure_minutes, r.overtime_minutes, r.method ? METHOD_LABELS[r.method] : '', r.note]))
  }

  return (
    <div>
      <Link to="/people" className="no-print mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy-900"><ArrowLeft className="h-4 w-4" /> Liste des membres</Link>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar path={person.photo_path} name={name} size={80} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-navy-900">{name}</h1>
            <p className="text-sm text-slate-500">{KIND_LABELS[person.kind]} · {label(person.unit_id)}{person.matricule ? <> · <span className="font-mono">{person.matricule}</span></> : ''}</p>
            {(person.province || person.city || person.address) && <p className="text-xs text-slate-500" data-testid="person-home">Domicile : {[person.address, placeLabel(person)].filter(Boolean).join(' — ')}</p>}
            {!person.active && <Badge className="mt-1 bg-slate-200 text-slate-600">Archivé</Badge>}
          </div>
          <div className="text-right" aria-label="Aujourd'hui">
            <div className="text-xs uppercase text-slate-500">Aujourd'hui</div>
            {todayStatus ? <Badge className={`text-sm ${STATUS_COLORS[todayStatus]}`}>{STATUS_LABELS[todayStatus]}</Badge> : <Badge>Non pointé</Badge>}
            {todayRow?.check_in && <div className="mt-1 text-sm text-slate-600">Arrivée {fmtTime(todayRow.check_in, org.timezone)}{todayRow.check_out ? ` · Départ ${fmtTime(todayRow.check_out, org.timezone)}` : ''}</div>}
          </div>
        </div>
        <div className="no-print mt-4 flex flex-wrap gap-2 text-sm">
          <Link to={`/attendance?focus=${person.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"><ClipboardList className="h-4 w-4" /> Voir dans le tableau du jour</Link>
          {can.manageMembers(role) && <Link to={`/cards?person=${person.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"><IdCard className="h-4 w-4" /> Carte QR</Link>}
          <button onClick={exportCsv} disabled={!rows?.length} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"><Download className="h-4 w-4" /> Exporter le mois</button>
        </div>
      </Card>

      {org.type !== 'company' && <ParentCard person={person} onChanged={load} />}

      <div className="no-print mb-4 flex items-center gap-2">
        <button onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg border border-slate-300 bg-white p-2" aria-label="Mois précédent"><ChevronLeft className="h-4 w-4" /></button>
        <span className="min-w-36 text-center font-semibold capitalize text-navy-900">{MONTHS[m - 1]} {y}</span>
        <button onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} className="rounded-lg border border-slate-300 bg-white p-2 disabled:opacity-40" aria-label="Mois suivant"><ChevronRight className="h-4 w-4" /></button>
      </div>
      {error && <Alert>{error}</Alert>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard icon={<span className="text-sm font-bold">%</span>} tone="green" label="Taux de présence" value={stats.rate === null ? '—' : `${stats.rate.toLocaleString('fr-FR')} %`} />
        <StatCard icon={<span className="text-sm font-bold">P</span>} label="Jours présents" value={stats.present + stats.late} />
        <StatCard icon={<span className="text-sm font-bold">R</span>} tone="amber" label="Retards" value={stats.late} hint={stats.lateMin ? `Total : ${fmtMinutes(stats.lateMin)}` : undefined} />
        <StatCard icon={<span className="text-sm font-bold">A</span>} tone="rose" label="Absences" value={stats.absent} />
        <StatCard icon={<span className="text-sm font-bold">E</span>} tone="violet" label="Excusé / congé" value={stats.excused + stats.leave} />
      </div>

      <Card className="mb-4">
        <h2 className="mb-3 font-semibold text-navy-900">Calendrier du mois</h2>
        <div className="grid grid-cols-7 gap-1.5 text-center text-xs" aria-label={`Calendrier ${MONTHS[m - 1]} ${y}`}>
          {WEEKDAYS.map((d) => <div key={d} className="font-semibold text-slate-500">{d}</div>)}
          {Array.from({ length: isoWeekday(from) - 1 }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: lastDay }, (_, i) => {
            const iso = `${month}-${String(i + 1).padStart(2, '0')}`
            const st = byDay[iso]
            const closed = !org.working_days.includes(isoWeekday(iso))
            return (
              <div key={iso} data-day={iso} data-code={st ? CODE[st] : ''} title={st ? STATUS_LABELS[st] : closed ? 'Jour fermé' : iso > today ? '' : 'Non pointé'}
                className={`rounded-lg py-1.5 ${st ? STATUS_COLORS[st] : closed ? 'bg-slate-100 text-slate-400' : 'bg-white text-slate-500 ring-1 ring-slate-200'} ${iso === today ? 'ring-2 ring-electric-500' : ''}`}>
                <div className="font-semibold">{i + 1}</div><div className="text-[10px] font-bold">{st ? CODE[st] : '·'}</div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card className="overflow-hidden p-0 sm:p-0">
        <h2 className="px-4 pt-4 font-semibold text-navy-900">Historique des pointages</h2>
        {!rows ? <Spinner /> : rows.length === 0 ? <p className="p-4 text-sm text-slate-500">Aucun pointage ce mois-ci.</p> : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-2">Date</th><th className="px-4 py-2">Statut</th><th className="px-4 py-2">Arrivée</th><th className="px-4 py-2">Départ</th><th className="hidden px-4 py-2 md:table-cell">Détails</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2">{fmtDate(r.day)}{r.schedules?.name && <div className="text-xs text-slate-500">{r.schedules.name}</div>}</td>
                    <td className="px-4 py-2"><Badge className={STATUS_COLORS[r.status]}>{STATUS_LABELS[r.status]}</Badge></td>
                    <td className="px-4 py-2">{fmtTime(r.check_in, org.timezone)}</td>
                    <td className="px-4 py-2">{fmtTime(r.check_out, org.timezone)}</td>
                    <td className="hidden px-4 py-2 text-xs text-slate-500 md:table-cell">
                      {r.late_minutes ? `Retard ${fmtMinutes(r.late_minutes)} · ` : ''}{r.early_departure_minutes ? `Départ anticipé ${fmtMinutes(r.early_departure_minutes)} · ` : ''}{r.overtime_minutes ? `Heures sup. ${fmtMinutes(r.overtime_minutes)} · ` : ''}{r.method ? METHOD_LABELS[r.method] : ''}{r.note ? ` · ${r.note}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/** Suivi parent : lien personnel (sans compte) + envoi par WhatsApp */
function ParentCard({ person, onChanged }: { person: Tables<'people'>; onChanged: () => void }) {
  const { org, role } = useOrg()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const url = parentUrl(person.parent_token)
  const number = waNumber(person.parent_phone, org.country)
  const message = parentMessage({ orgName: org.name, timezone: org.timezone, childName: `${person.first_name} ${person.last_name}`, parentName: person.parent_name, token: person.parent_token }, { kind: 'link' })

  async function copy() {
    try { await navigator.clipboard.writeText(url); toast('success', 'Lien copié') } catch { window.prompt('Copiez le lien :', url) }
  }
  async function regenerate() {
    if (!confirmAction("Générer un nouveau lien ? L'ancien lien cessera immédiatement de fonctionner.")) return
    setBusy(true)
    const { error } = await supabase.rpc('regenerate_parent_link', { p_person: person.id })
    setBusy(false)
    if (error) toast('error', errorMessage(error))
    else { toast('success', 'Nouveau lien généré'); onChanged() }
  }

  return (
    <Card className="no-print mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-navy-900"><MessageCircle className="h-5 w-5 text-emerald-600" /> Suivi parent</h2>
          <p className="text-sm text-slate-500">
            {person.parent_name || person.parent_phone
              ? <>Parent : <strong>{person.parent_name ?? '—'}</strong>{person.parent_phone ? ` · ${person.parent_phone}` : ''}</>
              : "Aucun parent renseigné : ajoutez son nom et son WhatsApp dans « Modifier » (liste des membres)."}
          </p>
          <p className="mt-1 text-xs text-slate-500">Le parent suit en direct l'arrivée, le départ et les absences, sans compte ni application.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {number
            ? <a href={waLink(number, message)} target="_blank" rel="noopener noreferrer" data-testid="wa-link" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"><MessageCircle className="h-4 w-4" /> Envoyer le lien au parent (WhatsApp)</a>
            : person.parent_phone && <Badge className="bg-amber-100 text-amber-800">Numéro WhatsApp invalide</Badge>}
          <button onClick={copy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"><Copy className="h-4 w-4" /> Copier le lien</button>
          <a href={url} target="_blank" rel="noopener noreferrer" data-testid="parent-url" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"><ExternalLink className="h-4 w-4" /> Aperçu parent</a>
          {can.manageMembers(role) && <button onClick={regenerate} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"><RefreshCw className="h-4 w-4" /> Régénérer le lien</button>}
        </div>
      </div>
    </Card>
  )
}
