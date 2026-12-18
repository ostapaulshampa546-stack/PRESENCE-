import { useCallback, useEffect, useState } from 'react'
import { Download, Printer, Lightbulb, BarChart3, CalendarDays } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { MonthlyRegister } from './MonthlyRegister'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import { supabase, errorMessage } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Button, Card, PageHeader, Spinner, StatCard } from '../components/ui'
import { VOCAB, WEEKDAYS } from '../lib/labels'
import { addDays, downloadCsv, fmtDate, fmtMinutes, todayIn } from '../lib/format'
import { localRecommendations, type Insights, type PersonInsight } from '../lib/insights'

export function ReportsPage() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('vue') === 'mensuelle' ? 'monthly' : 'stats'
  const tabs = [
    { id: 'stats', label: 'Statistiques', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'monthly', label: 'Feuille mensuelle', icon: <CalendarDays className="h-4 w-4" /> },
  ] as const
  return (
    <div>
      <div role="tablist" aria-label="Type de rapport" className="no-print mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setParams(t.id === 'monthly' ? { vue: 'mensuelle' } : {})}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === t.id ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>
      {tab === 'monthly' ? (
        <>
          <PageHeader title="Feuille de présence mensuelle" subtitle="Une ligne par membre, une colonne par jour du mois" />
          <MonthlyRegister />
        </>
      ) : <StatsReport />}
    </div>
  )
}

function StatsReport() {
  const { org } = useOrg()
  const today = todayIn(org.timezone)
  const [from, setFrom] = useState(addDays(today, -29))
  const [to, setTo] = useState(today)
  const [data, setData] = useState<Insights | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (to < from) return setError('La date de fin doit être postérieure à la date de début.')
    setLoading(true); setError('')
    const { data, error } = await supabase.rpc('attendance_insights', { p_org: org.id, p_from: from, p_to: to, p_min_absences: 2, p_min_lates: 2 })
    setLoading(false)
    if (error) return setError(errorMessage(error))
    setData(data as unknown as Insights)
  }, [org.id, from, to])
  useEffect(() => { load() }, [load])

  function exportPeople(list: PersonInsight[], name: string) {
    downloadCsv(`${name}-${from}_${to}.csv`, ['Nom', 'Matricule', 'Jours enregistrés', 'Absences', 'Retards', 'Minutes de retard', 'Départs anticipés', 'Excusé/congé', 'Heures sup. (min)'],
      list.map((p) => [p.name, p.matricule, p.records, p.absences, p.lates, p.late_minutes, p.early_departures, p.excused, p.overtime_minutes]))
  }

  const t = data?.totals
  return (
    <div>
      <PageHeader title="Rapports & statistiques" subtitle={`Période du ${fmtDate(from)} au ${fmtDate(to)}`}
        actions={<Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Imprimer / PDF</Button>} />
      <Card className="no-print mb-4 flex flex-wrap items-end gap-3">
        <label><span className="label">Du</span><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label><span className="label">Au</span><input type="date" className="input" value={to} max={today} onChange={(e) => setTo(e.target.value)} /></label>
        {[7, 30, 90].map((n) => <Button key={n} variant="secondary" onClick={() => { setFrom(addDays(today, -(n - 1))); setTo(today) }}>{n} jours</Button>)}
      </Card>
      {error && <Alert>{error}</Alert>}
      {loading || !data || !t ? <Spinner /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard icon={<span className="text-sm font-bold">%</span>} tone="green" label="Taux de présence" value={`${t.rate ?? 0} %`} />
            <StatCard icon={<span className="text-sm font-bold">P</span>} label="Présences" value={t.present} />
            <StatCard icon={<span className="text-sm font-bold">R</span>} tone="amber" label="Retards" value={t.late} />
            <StatCard icon={<span className="text-sm font-bold">A</span>} tone="rose" label="Absences" value={t.absent} />
            <StatCard icon={<span className="text-sm font-bold">E</span>} tone="violet" label="Excusés / congés" value={t.excused} hint={t.overtime_minutes ? `Heures sup. : ${fmtMinutes(t.overtime_minutes)}` : undefined} />
          </div>
          <Card>
            <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><Lightbulb className="h-5 w-5 text-amber-500" /> Analyse et recommandations</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{localRecommendations(data, VOCAB[org.type].member).map((r, i) => <li key={i}>{r}</li>)}</ul>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 font-semibold text-navy-900">Taux de présence par unité</h2>
              <div className="h-64"><ResponsiveContainer>
                <BarChart data={data.by_unit.map((u) => ({ ...u, unit: u.unit ?? 'Non affecté' }))} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                  <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="unit" width={110} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => `${v} %`} />
                  <Bar dataKey="rate" name="Présence" fill="#1557e6" radius={[0, 4, 4, 0]}  isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer></div>
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold text-navy-900">Absences et retards par jour de la semaine</h2>
              <div className="h-64"><ResponsiveContainer>
                <BarChart data={data.by_weekday.map((d) => ({ ...d, day: WEEKDAYS[d.weekday - 1] }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="day" tick={{ fontSize: 12 }} /><YAxis unit="%" tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => `${v} %`} /><Legend />
                  <Bar dataKey="absence_rate" name="Absences" fill="#e11d48" radius={[4, 4, 0, 0]}  isAnimationActive={false} />
                  <Bar dataKey="late_rate" name="Retards" fill="#f59e0b" radius={[4, 4, 0, 0]}  isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer></div>
            </Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <PeopleTable title="Absences répétitives (≥ 2)" list={data.repeated_absences} metric={(p) => `${p.absences} absence(s)`} onExport={() => exportPeople(data.repeated_absences, 'absences')} />
            <PeopleTable title="Retards fréquents (≥ 2)" list={data.frequent_lates} metric={(p) => `${p.lates} retard(s) · ${fmtMinutes(p.late_minutes)}`} onExport={() => exportPeople(data.frequent_lates, 'retards')} />
          </div>
        </div>
      )}
    </div>
  )
}

function PeopleTable({ title, list, metric, onExport }: { title: string; list: PersonInsight[]; metric: (p: PersonInsight) => string; onExport: () => void }) {
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold text-navy-900">{title}</h2>
        <button onClick={onExport} disabled={!list.length} className="no-print flex items-center gap-1 text-sm text-electric-600 disabled:opacity-40"><Download className="h-4 w-4" /> Excel</button>
      </div>
      {list.length === 0 ? <p className="text-sm text-slate-500">Aucune personne concernée sur la période. 👍</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {list.slice(0, 15).map((p) => <li key={p.person_id} className="flex justify-between gap-2 py-1.5"><span className="truncate">{p.name} <span className="font-mono text-xs text-slate-400">{p.matricule}</span></span><b className="shrink-0">{metric(p)}</b></li>)}
        </ul>
      )}
    </Card>
  )
}
