import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Download, Printer, Lock, ChevronLeft, ChevronRight, Check, X, MessageCircle } from 'lucide-react'
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Badge, Button, Card, Empty, Modal, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { parentMessage, waLink, waNumber, type ParentEvent } from '../lib/parents'
import { can, METHOD_LABELS, STATUS_COLORS, STATUS_LABELS, type AttendanceStatus } from '../lib/labels'
import { addDays, downloadCsv, fmtDate, fmtMinutes, fmtTime, fullName, todayIn } from '../lib/format'
import { unitOptions, useUnits } from '../lib/hooks'
import { DAY_NAMES, isoWeekday } from '../components/WorkingDays'

type Att = Tables<'attendance'>
type Person = Tables<'people'>

const PRESENT_STATUSES: AttendanceStatus[] = ['present', 'late']
const isPresent = (st?: AttendanceStatus) => !!st && PRESENT_STATUSES.includes(st)
const isAbsent = (st?: AttendanceStatus) => !!st && !PRESENT_STATUSES.includes(st)

export function AttendancePage() {
  const { org, role } = useOrg()
  const toast = useToast()
  const { units, label } = useUnits(org.id)
  const today = todayIn(org.timezone)
  const [day, setDay] = useState(today)
  const [unit, setUnit] = useState('')
  const [people, setPeople] = useState<Person[] | null>(null)
  const [att, setAtt] = useState<Att[]>([])
  const [closing, setClosing] = useState(false)
  const editable = can.editAttendance(role)
  const [params] = useSearchParams()
  const focusId = params.get('focus')
  // Lignes mises en évidence : personne qui vient de pointer, ou personne demandée (?focus=)
  const [flash, setFlash] = useState<Record<string, number>>({})
  const [notifyOpen, setNotifyOpen] = useState(false)
  const highlight = useCallback((pid: string) => {
    const t = Date.now()
    setFlash((f) => ({ ...f, [pid]: t }))
    setTimeout(() => setFlash((f) => (f[pid] === t ? Object.fromEntries(Object.entries(f).filter(([k]) => k !== pid)) : f)), 6000)
  }, [])
  const dow = isoWeekday(day)
  const openDay = org.working_days.includes(dow)

  const load = useCallback(async () => {
    let pq = supabase.from('people').select('*').eq('org_id', org.id).eq('active', true).order('last_name').order('first_name')
    if (unit) pq = pq.eq('unit_id', unit)
    const [p, a] = await Promise.all([pq, supabase.from('attendance').select('*').eq('org_id', org.id).eq('day', day).order('check_in')])
    if (p.error || a.error) toast('error', errorMessage(p.error ?? a.error))
    setPeople(p.data ?? []); setAtt(a.data ?? [])
  }, [org.id, unit, day, toast])

  useEffect(() => {
    load()
    const ch = supabase.channel(`att-${org.id}-${day}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance', filter: `org_id=eq.${org.id}` }, (payload) => {
        const pid = (payload.new as { person_id?: string; day?: string } | null)?.person_id
        if (pid && (payload.new as { day?: string }).day === day) highlight(pid)
        load()
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, org.id, day, highlight])

  // ?focus=<personne> : défile jusqu'à sa ligne et la met en évidence
  const focusReady = !!people && !!focusId && people.some((p) => p.id === focusId)
  useEffect(() => {
    if (!focusReady || !focusId) return
    document.getElementById(`row-${focusId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    highlight(focusId)
  }, [focusReady, focusId, highlight])

  const rows = useMemo(() => (people ?? []).map((p) => ({ p, a: att.filter((x) => x.person_id === p.id) })), [people, att])
  const summary = useMemo(() => {
    const s = { present: 0, late: 0, absent: 0, excused: 0, leave: 0, none: 0 }
    for (const r of rows) {
      const st = r.a[0]?.status
      if (!st) s.none++; else s[st]++
    }
    return s
  }, [rows])
  const total = rows.length
  const rate = total ? Math.round((1000 * (summary.present + summary.late)) / total) / 10 : 0

  async function setStatus(p: Person, a: Att | undefined, status: AttendanceStatus) {
    if (a?.status === status) return
    const { error } = a
      ? await supabase.from('attendance').update({ status, note: 'Modifié manuellement', late_minutes: status === 'late' ? a.late_minutes : 0 }).eq('id', a.id)
      : await supabase.from('attendance').insert({ org_id: org.id, person_id: p.id, day, status, method: 'manual', note: 'Saisie manuelle', check_in: isPresent(status) && day === today ? new Date().toISOString() : null })
    if (error) return toast('error', errorMessage(error))
    load()
  }

  async function closeDay() {
    if (!confirmAction(`Clôturer la journée du ${fmtDate(day)} ? Toutes les personnes sans pointage${unit ? ' de cette unité' : ''} seront enregistrées absentes (ou excusées / en congé si une demande approuvée couvre cette date).`)) return
    setClosing(true)
    const { data, error } = await supabase.rpc('close_day', { p_org: org.id, p_day: day, p_unit: unit || undefined })
    setClosing(false)
    if (error) return toast('error', errorMessage(error))
    toast('success', `${data} absence(s) enregistrée(s).`)
    load()
  }

  function exportCsv() {
    downloadCsv(`presences-${day}.csv`, ['N°', 'Nom', 'Matricule', 'Unité', 'Présent', 'Absent', 'Statut', 'Arrivée', 'Départ', 'Retard (min)', 'Départ anticipé (min)', 'Heures sup. (min)', 'Méthode', 'Note'],
      rows.map(({ p, a }, i) => {
        const x = a[0]
        return [i + 1, fullName(p), p.matricule, label(p.unit_id), isPresent(x?.status) ? 'X' : '', isAbsent(x?.status) ? 'X' : '', x ? STATUS_LABELS[x.status] : 'Non pointé', fmtTime(x?.check_in, org.timezone), fmtTime(x?.check_out, org.timezone), x?.late_minutes, x?.early_departure_minutes, x?.overtime_minutes, x?.method ? METHOD_LABELS[x.method] : '', x?.note]
      }))
  }

  const pie = [
    { name: 'Présents', value: summary.present, color: '#10b981' },
    { name: 'Retards', value: summary.late, color: '#f59e0b' },
    { name: 'Absents', value: summary.absent + summary.none, color: '#e11d48' },
    { name: 'Excusés / congés', value: summary.excused + summary.leave, color: '#0ea5e9' },
  ]

  return (
    <div>
      <PageHeader title="Tableau des présences" subtitle={`${unit ? label(unit) : "Toute l'organisation"} — ${fmtDate(day)}`}
        actions={<>
          <Button variant="secondary" onClick={exportCsv} disabled={!rows.length}><Download className="h-4 w-4" /> Exporter Excel</Button>
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Imprimer / PDF</Button>
          {org.type !== 'company' && day === today && <Button variant="secondary" onClick={() => setNotifyOpen(true)} disabled={!rows.length}><MessageCircle className="h-4 w-4 text-emerald-600" /> Prévenir les parents</Button>}
          {can.scan(role) && <Button onClick={closeDay} loading={closing} disabled={day > today || !openDay} title={openDay ? undefined : `Le ${DAY_NAMES[dow - 1]} n'est pas un jour d'ouverture`}><Lock className="h-4 w-4" /> Clôturer la journée</Button>}
        </>} />
      <Card className="no-print mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setDay(addDays(day, -1))} className="rounded-lg border border-slate-300 p-2" aria-label="Jour précédent"><ChevronLeft className="h-4 w-4" /></button>
          <input type="date" className="input w-auto" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button onClick={() => setDay(addDays(day, 1))} disabled={day >= today} className="rounded-lg border border-slate-300 p-2 disabled:opacity-40" aria-label="Jour suivant"><ChevronRight className="h-4 w-4" /></button>
          <select className="input w-auto min-w-56 flex-1" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unité">
            <option value="">Toute l'organisation</option>
            {unitOptions(units).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
        </div>
      </Card>
      {!openDay && <div className="no-print mb-4"><Alert kind="info">Le {DAY_NAMES[dow - 1]} n'est pas un jour d'ouverture de l'établissement : aucune absence n'est enregistrée automatiquement. Vous pouvez quand même pointer ou marquer une présence (activité exceptionnelle). Pour avoir cours le {DAY_NAMES[dow - 1]}, activez-le dans Paramètres → Jours d'ouverture.</Alert></div>}
      {!people ? <Spinner /> : rows.length === 0 ? <Empty title="Aucun membre actif dans cette sélection" /> : (
        <div className="grid gap-4 xl:grid-cols-4">
          <Card className="overflow-hidden p-0 sm:p-0 xl:col-span-3">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr><th className="px-3 py-3">N°</th><th className="px-3 py-3">Nom</th><th className="px-2 py-3 text-center">Présent</th><th className="px-2 py-3 text-center">Absent</th><th className="px-3 py-3">Statut</th><th className="px-3 py-3">Arrivée</th><th className="px-3 py-3">Départ</th><th className="hidden px-3 py-3 md:table-cell">Détails</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(({ p, a }, i) => {
                    const x = a[0]
                    return (
                      <tr key={p.id} id={`row-${p.id}`} data-highlight={flash[p.id] ? 'true' : undefined} className={`transition-colors duration-700 ${flash[p.id] ? 'bg-emerald-50 outline outline-2 -outline-offset-2 outline-emerald-400' : ''}`}>
                        <td className="px-3 py-2 text-slate-400">{i + 1}</td>
                        <td className="px-3 py-2"><Link to={`/people/${p.id}`} className="font-medium text-navy-900 hover:text-electric-600 hover:underline">{fullName(p)}</Link><div className="font-mono text-xs text-slate-400">{p.matricule}</div></td>
                        <td className="px-2 py-2 text-center">
                          <MarkCell kind="present" on={isPresent(x?.status)} editable={editable} name={fullName(p)}
                            hint={x?.status === 'late' ? `retard ${fmtMinutes(x.late_minutes)}` : undefined}
                            onClick={() => setStatus(p, x, 'present')} />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <MarkCell kind="absent" on={isAbsent(x?.status)} editable={editable} name={fullName(p)}
                            hint={x?.status === 'excused' ? 'excusé' : x?.status === 'leave' ? 'congé' : undefined}
                            onClick={() => setStatus(p, x, 'absent')} />
                        </td>
                        <td className="px-3 py-2">
                          {editable ? (
                            <select className={`rounded-full border-0 px-2 py-1 text-xs font-semibold ${x ? STATUS_COLORS[x.status] : 'bg-slate-100 text-slate-500'}`} value={x?.status ?? ''}
                              onChange={(e) => e.target.value && setStatus(p, x, e.target.value as AttendanceStatus)} aria-label={`Statut de ${fullName(p)}`}>
                              {!x && <option value="">Non pointé</option>}
                              {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                            </select>
                          ) : x ? <Badge className={STATUS_COLORS[x.status]}>{STATUS_LABELS[x.status]}</Badge> : <Badge>Non pointé</Badge>}
                          {a.length > 1 && <span className="ml-1 text-xs text-slate-400">+{a.length - 1} séance(s)</span>}
                        </td>
                        <td className="px-3 py-2">{fmtTime(x?.check_in, org.timezone)}</td>
                        <td className="px-3 py-2">{fmtTime(x?.check_out, org.timezone)}</td>
                        <td className="hidden px-3 py-2 text-xs text-slate-500 md:table-cell">
                          {x?.late_minutes ? `Retard ${fmtMinutes(x.late_minutes)} · ` : ''}
                          {x?.early_departure_minutes ? `Départ anticipé ${fmtMinutes(x.early_departure_minutes)} · ` : ''}
                          {x?.overtime_minutes ? `Heures sup. ${fmtMinutes(x.overtime_minutes)} · ` : ''}
                          {x?.method ? METHOD_LABELS[x.method] : ''}{x?.note ? ` · ${x.note}` : ''}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card>
            <div className="relative h-44">
              <ResponsiveContainer>
                <PieChart><Pie data={pie} dataKey="value" innerRadius={50} outerRadius={70} paddingAngle={2} isAnimationActive={false}>{pie.map((d) => <Cell key={d.name} fill={d.color} />)}</Pie></PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-bold text-navy-900">{rate.toLocaleString('fr-FR')} %</span><span className="text-xs text-slate-500">Présence</span></div>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {pie.map((d) => <li key={d.name} className="flex justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />{d.name}</span><b>{d.value}</b></li>)}
              {summary.none > 0 && <li className="pt-1 text-xs text-slate-400">dont {summary.none} non pointé(s), journée non clôturée</li>}
            </ul>
          </Card>
        </div>
      )}
      <Modal open={notifyOpen} onClose={() => setNotifyOpen(false)} title="Prévenir les parents (WhatsApp)" wide>
        <NotifyParents rows={rows} openDay={openDay} />
      </Modal>
    </div>
  )
}

/** Liste des absents, non pointés et retardataires du jour, avec un message WhatsApp prêt à envoyer à chaque parent. */
function NotifyParents({ rows, openDay }: { rows: { p: Person; a: Att[] }[]; openDay: boolean }) {
  const { org } = useOrg()
  const [sent, setSent] = useState<Record<string, boolean>>({})
  const list = rows.flatMap(({ p, a }) => {
    const x = a[0]
    const event: ParentEvent | null = !x ? (openDay ? { kind: 'absent' } : null)
      : x.status === 'absent' ? { kind: 'absent' }
      : x.status === 'late' ? { kind: 'arrival', at: x.check_in, lateMinutes: x.late_minutes }
      : null
    if (!event) return []
    const label = !x ? 'Non pointé' : x.status === 'absent' ? 'Absent' : `Retard ${fmtMinutes(x.late_minutes)}`
    return [{ p, event, label, number: waNumber(p.parent_phone, org.country) }]
  })
  if (!list.length) return <p className="text-sm text-slate-600">Aucun absent ni retardataire pour l'instant. 👍</p>
  const missing = list.filter((l) => !l.number).length
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">Chaque bouton ouvre WhatsApp avec un message pré-rempli et le lien de suivi personnel du parent. Envoi depuis le WhatsApp de l'établissement : aucun abonnement SMS nécessaire.</p>
      {missing > 0 && <div className="mb-3"><Alert kind="info">{missing} élève(s) sans numéro WhatsApp de parent : complétez-le via « Membres » → « Modifier ».</Alert></div>}
      <ul className="divide-y divide-slate-100" aria-label="Parents à prévenir">
        {list.map(({ p, event, label, number }) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="font-medium text-navy-900">{fullName(p)}</div>
              <div className="text-xs text-slate-500"><Badge className={event.kind === 'absent' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}>{label}</Badge> {p.parent_name ?? ''} {p.parent_phone ?? ''}</div>
            </div>
            {number
              ? <a href={waLink(number, parentMessage({ orgName: org.name, timezone: org.timezone, childName: `${p.first_name} ${p.last_name}`, parentName: p.parent_name, token: p.parent_token }, event))}
                  target="_blank" rel="noopener noreferrer" onClick={() => setSent((s) => ({ ...s, [p.id]: true }))}
                  aria-label={`WhatsApp au parent de ${fullName(p)}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-white ${sent[p.id] ? 'bg-emerald-800' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
                  <MessageCircle className="h-4 w-4" /> {sent[p.id] ? 'Ouvert ✓' : 'WhatsApp'}
                </a>
              : <span className="text-xs text-amber-700">Pas de numéro</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function MarkCell({ kind, on, editable, name, hint, onClick }: { kind: 'present' | 'absent'; on: boolean; editable: boolean; name: string; hint?: string; onClick: () => void }) {
  const word = kind === 'present' ? 'Présent' : 'Absent'
  const onCls = kind === 'present' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-rose-500 bg-rose-500 text-white'
  const icon = kind === 'present' ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />
  const box = `inline-flex h-7 w-7 items-center justify-center rounded-md border-2 ${on ? onCls : 'border-slate-300 bg-white text-transparent'}`
  return (
    <div className="inline-flex flex-col items-center">
      {editable ? (
        <button type="button" role="checkbox" aria-checked={on} aria-label={`${word} : ${name}`} onClick={onClick}
          className={`${box} transition hover:border-slate-500`}>{icon}</button>
      ) : (
        <span role="img" aria-label={`${word} : ${on ? 'oui' : 'non'}`} className={box}>{icon}</span>
      )}
      {on && hint && <span className="mt-0.5 text-[10px] text-slate-500">{hint}</span>}
    </div>
  )
}
