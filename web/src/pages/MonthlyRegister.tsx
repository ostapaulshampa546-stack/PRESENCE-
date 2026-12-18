import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Button, Card, Empty, Spinner } from '../components/ui'
import { WEEKDAYS } from '../lib/labels'
import { downloadCsv, todayIn } from '../lib/format'
import { unitOptions, useUnits } from '../lib/hooks'

type Code = 'P' | 'R' | 'A' | 'E' | 'C'
type Row = { person_id: string; name: string; matricule: string | null; unit: string | null; days: Record<string, Code> }

const CODE_STYLE: Record<Code, string> = {
  P: 'bg-emerald-100 text-emerald-700',
  R: 'bg-amber-100 text-amber-700',
  A: 'bg-rose-100 text-rose-700',
  E: 'bg-sky-100 text-sky-700',
  C: 'bg-violet-100 text-violet-700',
}
const LEGEND: [Code, string][] = [['P', 'Présent'], ['R', 'Retard (compté présent)'], ['A', 'Absent'], ['E', 'Excusé'], ['C', 'Congé']]
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

function shiftMonth(month: string, n: number) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function MonthlyRegister() {
  const { org } = useOrg()
  const { units, label } = useUnits(org.id)
  const today = todayIn(org.timezone)
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const [unit, setUnit] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setRows(null); setError('')
    const { data, error } = await supabase.rpc('monthly_register', { p_org: org.id, p_month: `${month}-01`, p_unit: unit || undefined })
    if (error) { setError(errorMessage(error)); setRows([]); return }
    setRows((data ?? []) as unknown as Row[])
  }, [org.id, month, unit])
  useEffect(() => { load() }, [load])

  // Jours du mois avec le jour de la semaine (1 = lundi … 7 = dimanche)
  const days = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return Array.from({ length: n }, (_, i) => {
      const iso = `${month}-${String(i + 1).padStart(2, '0')}`
      const dow = ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
      return { iso, num: i + 1, dow, weekend: !org.working_days.includes(dow), future: iso > today }
    })
  }, [month, today, org.working_days])

  const totals = useMemo(() => (rows ?? []).map((r) => {
    const c = { P: 0, R: 0, A: 0, E: 0, C: 0 }
    for (const v of Object.values(r.days)) c[v]++
    const marked = c.P + c.R + c.A + c.E + c.C
    return { ...c, rate: marked ? Math.round((1000 * (c.P + c.R)) / marked) / 10 : null }
  }), [rows])
  const perDayPresent = useMemo(() => days.map((d) => (rows ?? []).filter((r) => r.days[d.iso] === 'P' || r.days[d.iso] === 'R').length), [days, rows])

  const [y, m] = month.split('-').map(Number)
  const title = `${MONTHS[m - 1].charAt(0).toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`

  function exportCsv() {
    if (!rows) return
    downloadCsv(`feuille-presence-${month}.csv`,
      ['N°', 'Nom', 'Matricule', 'Unité', ...days.map((d) => String(d.num)), 'Présent', 'Retard', 'Absent', 'Excusé', 'Congé', 'Taux de présence (%)'],
      rows.map((r, i) => {
        const t = totals[i]
        return [i + 1, r.name, r.matricule, r.unit, ...days.map((d) => r.days[d.iso] ?? ''), t.P + t.R, t.R, t.A, t.E, t.C, t.rate ?? '']
      }))
  }

  function print() {
    const style = document.createElement('style')
    style.textContent = '@page { size: landscape; margin: 8mm; }'
    document.head.appendChild(style)
    window.print()
    setTimeout(() => style.remove(), 1000)
  }

  return (
    <div>
      <Card className="no-print mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg border border-slate-300 p-2" aria-label="Mois précédent"><ChevronLeft className="h-4 w-4" /></button>
          <input type="month" className="input w-auto" value={month} max={thisMonth} aria-label="Mois" onChange={(e) => e.target.value && e.target.value <= thisMonth && setMonth(e.target.value)} />
          <button onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} className="rounded-lg border border-slate-300 p-2 disabled:opacity-40" aria-label="Mois suivant"><ChevronRight className="h-4 w-4" /></button>
          <select className="input w-auto min-w-56 flex-1" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unité de la feuille">
            <option value="">Toute l'organisation</option>
            {unitOptions(units).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
          <Button variant="secondary" onClick={exportCsv} disabled={!rows?.length}><Download className="h-4 w-4" /> Exporter la feuille</Button>
          <Button variant="secondary" onClick={print} disabled={!rows?.length}><Printer className="h-4 w-4" /> Imprimer la feuille</Button>
        </div>
      </Card>
      {error && <Alert>{error}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty title="Aucun membre actif dans cette sélection" /> : (
        <Card className="overflow-hidden p-0 sm:p-0">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold text-navy-900">Feuille de présence — {title}</h2>
            <p className="text-xs text-slate-500">{org.name} · {unit ? label(unit) : "Toute l'organisation"} · {rows.length} membre(s)</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs" aria-label={`Feuille de présence ${title}`}>
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="sticky left-0 z-10 min-w-44 bg-slate-50 px-3 py-2 text-left">Nom</th>
                  {days.map((d) => (
                    <th key={d.iso} className={`w-7 px-0.5 py-1 text-center font-medium ${d.weekend ? 'bg-slate-100' : ''}`}>
                      <div className="text-[9px] uppercase">{WEEKDAYS[d.dow - 1].slice(0, 2)}</div><div className="text-navy-900">{d.num}</div>
                    </th>
                  ))}
                  <th className="px-1.5 py-2 text-center text-emerald-700" title="Présences (retards inclus)">P</th>
                  <th className="px-1.5 py-2 text-center text-amber-700">R</th>
                  <th className="px-1.5 py-2 text-center text-rose-700">A</th>
                  <th className="px-1.5 py-2 text-center text-sky-700" title="Excusé + congé">E/C</th>
                  <th className="px-2 py-2 text-center">Taux</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, i) => {
                  const t = totals[i]
                  return (
                    <tr key={r.person_id}>
                      <td className="sticky left-0 z-10 bg-white px-3 py-1.5">
                        <div className="truncate font-medium text-navy-900">{r.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">{r.matricule}</div>
                      </td>
                      {days.map((d) => {
                        const c = r.days[d.iso]
                        return (
                          <td key={d.iso} className={`px-0.5 py-1 text-center ${d.weekend ? 'bg-slate-50' : ''}`} title={c ? `${r.name} — ${d.num}/${m} : ${LEGEND.find(([k]) => k === c)?.[1]}` : undefined}>
                            {c ? <span data-code={c} className={`inline-flex h-5 w-5 items-center justify-center rounded font-bold ${CODE_STYLE[c]}`}>{c}</span>
                              : <span className={d.future ? 'text-slate-200' : 'text-slate-300'}>·</span>}
                          </td>
                        )
                      })}
                      <td className="px-1.5 text-center font-semibold text-emerald-700">{t.P + t.R}</td>
                      <td className="px-1.5 text-center text-amber-700">{t.R}</td>
                      <td className="px-1.5 text-center font-semibold text-rose-700">{t.A}</td>
                      <td className="px-1.5 text-center text-sky-700">{t.E + t.C}</td>
                      <td className="whitespace-nowrap px-2 text-center font-semibold text-navy-900">{t.rate === null ? '—' : `${t.rate.toLocaleString('fr-FR')} %`}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-slate-50 text-slate-600">
                <tr>
                  <td className="sticky left-0 z-10 bg-slate-50 px-3 py-2 font-semibold">Présents par jour</td>
                  {perDayPresent.map((n, i) => <td key={days[i].iso} className={`py-2 text-center font-semibold ${days[i].weekend ? 'bg-slate-100' : ''}`}>{n || ''}</td>)}
                  <td colSpan={5} />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
            {LEGEND.map(([k, l]) => <span key={k} className="flex items-center gap-1.5"><span className={`inline-flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold ${CODE_STYLE[k]}`}>{k}</span>{l}</span>)}
            <span className="flex items-center gap-1.5"><span className="text-slate-300">·</span> Non pointé</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-4 rounded-sm bg-slate-100" /> Jour fermé</span>
            <span className="text-slate-400">Plusieurs séances le même jour : une présence à l'une d'elles compte la journée.</span>
          </div>
        </Card>
      )}
    </div>
  )
}
