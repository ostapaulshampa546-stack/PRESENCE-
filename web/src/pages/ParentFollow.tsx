import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2, Clock, LogOut, XCircle, RefreshCw, ShieldCheck, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Logo } from '../components/Logo'
import { Spinner } from '../components/ui'
import { WEEKDAYS } from '../lib/labels'
import { fmtTime } from '../lib/format'
import { isoWeekday } from '../components/WorkingDays'

type Session = { status: 'present' | 'late' | 'absent' | 'excused' | 'leave'; check_in: string | null; check_out: string | null; late_minutes: number; schedule: string | null }
type View = {
  org: { name: string; type: string; timezone: string; working_days: number[] }
  person: { first_name: string; last_name: string; middle_name: string | null; matricule: string | null; unit: string | null; parent_name: string | null }
  today: string; month: string; today_sessions: Session[]; days: Record<string, 'P' | 'R' | 'A' | 'E' | 'C'>; late_minutes: number
}
const CODE_STYLE = { P: 'bg-emerald-100 text-emerald-700', R: 'bg-amber-100 text-amber-700', A: 'bg-rose-100 text-rose-700', E: 'bg-sky-100 text-sky-700', C: 'bg-violet-100 text-violet-700' }
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

function shiftMonth(month: string, n: number) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function ParentFollowPage() {
  const { token = '' } = useParams()
  const [view, setView] = useState<View | null | undefined>(undefined)
  const [month, setMonth] = useState<string | null>(null)
  const [updated, setUpdated] = useState<Date | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('parent_view', { p_token: token, p_month: month ? `${month}-01` : undefined })
    setLoading(false)
    setView(error ? null : ((data as unknown as View) ?? null))
    setUpdated(new Date())
  }, [token, month])

  useEffect(() => {
    load()
    const t = setInterval(load, 30000) // actualisation automatique
    return () => clearInterval(t)
  }, [load])

  if (view === undefined) return <div className="min-h-full bg-slate-50 p-10"><Spinner /></div>
  if (view === null) return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
      <Logo />
      <h1 className="text-xl font-bold text-navy-900">Lien de suivi invalide</h1>
      <p className="max-w-sm text-slate-600">Ce lien n'est plus valable (il a peut-être été renouvelé par l'établissement). Demandez un nouveau lien à l'école.</p>
    </div>
  )

  const p = view.person
  const child = [p.first_name, p.last_name].join(' ')
  const tz = view.org.timezone
  const s = view.today_sessions[0]
  const shownMonth = month ?? view.month
  const thisMonth = view.today.slice(0, 7)
  const [y, m] = shownMonth.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const counts = { P: 0, R: 0, A: 0, E: 0, C: 0 }
  for (const c of Object.values(view.days)) counts[c]++
  const marked = Object.values(counts).reduce((a, b) => a + b, 0)
  const rate = marked ? Math.round((1000 * (counts.P + counts.R)) / marked) / 10 : null
  const openToday = view.org.working_days.includes(isoWeekday(view.today))

  let status: { tone: string; icon: React.ReactNode; title: string; detail: string }
  if (!s) status = openToday
    ? { tone: 'border-slate-200 bg-white text-slate-700', icon: <Clock className="h-10 w-10 text-slate-400" />, title: 'Pas encore arrivé(e)', detail: "Aucun pointage pour l'instant aujourd'hui." }
    : { tone: 'border-slate-200 bg-white text-slate-700', icon: <Clock className="h-10 w-10 text-slate-400" />, title: "Pas de cours aujourd'hui", detail: "L'établissement est fermé ce jour-là." }
  else if (s.status === 'absent') status = { tone: 'border-rose-300 bg-rose-50 text-rose-800', icon: <XCircle className="h-10 w-10" />, title: 'Absent(e) aujourd\'hui', detail: "Contactez l'établissement si vous pensez qu'il s'agit d'une erreur." }
  else if (s.status === 'excused' || s.status === 'leave') status = { tone: 'border-sky-300 bg-sky-50 text-sky-800', icon: <ShieldCheck className="h-10 w-10" />, title: s.status === 'leave' ? 'En congé' : 'Absence excusée', detail: 'Absence justifiée auprès de l\'établissement.' }
  else if (s.check_out) status = { tone: 'border-electric-200 bg-electric-50 text-navy-900', icon: <LogOut className="h-10 w-10 text-electric-600" />, title: `Sorti(e) à ${fmtTime(s.check_out, tz)}`, detail: `Arrivé(e) à ${fmtTime(s.check_in, tz)}${s.late_minutes ? ` (retard de ${s.late_minutes} min)` : ''}.` }
  else status = s.status === 'late'
    ? { tone: 'border-amber-300 bg-amber-50 text-amber-800', icon: <Clock className="h-10 w-10" />, title: `Arrivé(e) en retard à ${fmtTime(s.check_in, tz)}`, detail: `Retard de ${s.late_minutes} min. Actuellement présent(e) à l'établissement.` }
    : { tone: 'border-emerald-300 bg-emerald-50 text-emerald-800', icon: <CheckCircle2 className="h-10 w-10" />, title: `Arrivé(e) à ${fmtTime(s.check_in, tz)}`, detail: "Actuellement présent(e) à l'établissement." }

  return (
    <div className="min-h-full bg-slate-50">
      <header className="bg-navy-900 px-5 py-4 text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <div className="min-w-0"><div className="text-xs text-electric-200">Suivi de présence</div><div className="truncate font-semibold">{view.org.name}</div></div>
          <button onClick={load} className="rounded-lg bg-white/10 p-2" aria-label="Actualiser"><RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <div>
          {p.parent_name && <p className="text-sm text-slate-500">Bonjour {p.parent_name},</p>}
          <h1 className="text-2xl font-bold text-navy-900">{child}</h1>
          <p className="text-sm text-slate-500">{p.unit ?? ''}{p.matricule ? ` · ${p.matricule}` : ''}</p>
        </div>

        <section aria-label="Aujourd'hui" className={`flex items-center gap-4 rounded-2xl border-2 p-5 ${status.tone}`}>
          {status.icon}
          <div><div className="text-xs font-semibold uppercase opacity-70">Aujourd'hui</div><div className="text-lg font-bold">{status.title}</div><div className="text-sm">{status.detail}</div></div>
        </section>
        {view.today_sessions.length > 1 && (
          <ul className="space-y-1 rounded-xl bg-white p-3 text-sm shadow-sm">
            {view.today_sessions.map((x, i) => <li key={i} className="flex justify-between"><span>{x.schedule ?? 'Séance'}</span><span>{x.check_in ? fmtTime(x.check_in, tz) : '—'} → {x.check_out ? fmtTime(x.check_out, tz) : '…'}</span></li>)}
          </ul>
        )}

        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <button onClick={() => setMonth(shiftMonth(shownMonth, -1))} className="rounded-lg border border-slate-200 p-1.5" aria-label="Mois précédent"><ChevronLeft className="h-4 w-4" /></button>
            <h2 className="font-semibold capitalize text-navy-900">{MONTHS[m - 1]} {y}</h2>
            <button onClick={() => setMonth(shiftMonth(shownMonth, 1))} disabled={shownMonth >= thisMonth} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-30" aria-label="Mois suivant"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="mb-3 grid grid-cols-4 gap-2 text-center text-xs">
            <div className="rounded-lg bg-emerald-50 p-2"><div className="text-lg font-bold text-emerald-700">{rate === null ? '—' : `${rate.toLocaleString('fr-FR')} %`}</div>Présence</div>
            <div className="rounded-lg bg-amber-50 p-2"><div className="text-lg font-bold text-amber-700">{counts.R}</div>Retards</div>
            <div className="rounded-lg bg-rose-50 p-2"><div className="text-lg font-bold text-rose-700">{counts.A}</div>Absences</div>
            <div className="rounded-lg bg-sky-50 p-2"><div className="text-lg font-bold text-sky-700">{counts.E + counts.C}</div>Justifiées</div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
            {WEEKDAYS.map((d) => <div key={d} className="font-semibold text-slate-400">{d}</div>)}
            {Array.from({ length: isoWeekday(`${shownMonth}-01`) - 1 }, (_, i) => <div key={`e${i}`} />)}
            {Array.from({ length: lastDay }, (_, i) => {
              const iso = `${shownMonth}-${String(i + 1).padStart(2, '0')}`
              const c = view.days[iso]
              const closed = !view.org.working_days.includes(isoWeekday(iso))
              return (
                <div key={iso} data-day={iso} data-code={c ?? ''} className={`rounded-md py-1 ${c ? CODE_STYLE[c] : closed ? 'bg-slate-100 text-slate-300' : 'text-slate-500 ring-1 ring-slate-200'} ${iso === view.today ? 'ring-2 ring-electric-500' : ''}`}>
                  <div className="font-semibold">{i + 1}</div><div className="font-bold">{c ?? '·'}</div>
                </div>
              )
            })}
          </div>
          <p className="mt-3 text-[11px] text-slate-500">P présent · R retard · A absent · E excusé · C congé{view.late_minutes ? ` · Retards cumulés : ${view.late_minutes} min` : ''}</p>
        </section>

        <p className="text-center text-xs text-slate-400">
          Actualisé à {updated?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · mise à jour automatique toutes les 30 s.<br />
          Ce lien est personnel : ne le partagez pas.
        </p>
        <footer className="flex flex-col items-center gap-1 pt-2 text-xs text-slate-400"><Logo /><span>Présence fiable, parents rassurés.</span></footer>
      </main>
    </div>
  )
}
