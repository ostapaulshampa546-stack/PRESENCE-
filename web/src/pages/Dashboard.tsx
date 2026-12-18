import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Users, CheckCircle2, Clock, XCircle, LogOut as Leave, TrendingUp, ScanLine, FileCheck2, RefreshCw } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth, useOrg } from '../context/AuthContext'
import { Alert, Avatar, Badge, Card, PageHeader, Spinner, StatCard } from '../components/ui'
import { fmtTime, todayIn } from '../lib/format'
import { VOCAB, METHOD_LABELS } from '../lib/labels'
import { useUnits } from '../lib/hooks'

type Stats = {
  day: string; total: number; present: number; late: number; absent: number; excused: number
  early_departures: number; departed: number; rate: number; pending_requests: number
  week: { day: string; present: number; late: number; absent: number }[]
}

type ScanRow = { id: number; created_at: string; result: string; method: keyof typeof METHOD_LABELS; person: { last_name: string; first_name: string; middle_name: string | null; photo_path: string | null } | null }

const RESULT_LABEL: Record<string, [string, string]> = {
  check_in: ['Arrivée', 'bg-emerald-100 text-emerald-700'],
  check_out: ['Départ', 'bg-electric-50 text-electric-600'],
  duplicate: ['Doublon refusé', 'bg-amber-100 text-amber-700'],
  return: ['Retour', 'bg-emerald-100 text-emerald-700'],
  already_completed: ['Déjà complet', 'bg-slate-100 text-slate-600'],
  unknown: ['Inconnu', 'bg-rose-100 text-rose-700'],
  inactive: ['Inactif', 'bg-rose-100 text-rose-700'],
}

export function DashboardPage() {
  const { org } = useOrg()
  const { profile } = useAuth()
  const { units } = useUnits(org.id)
  const [unit, setUnit] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [scans, setScans] = useState<ScanRow[]>([])
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const vocab = VOCAB[org.type]

  const load = useCallback(async () => {
    const [s, e] = await Promise.all([
      supabase.rpc('dashboard_stats', { p_org: org.id, p_unit: unit || undefined }),
      supabase.from('scan_events').select('id, created_at, result, method, person:people(last_name, first_name, middle_name, photo_path)')
        .eq('org_id', org.id).order('created_at', { ascending: false }).limit(12),
    ])
    if (s.error) setError(errorMessage(s.error))
    else { setStats(s.data as unknown as Stats); setError('') }
    setScans((e.data ?? []) as unknown as ScanRow[])
    setUpdatedAt(new Date())
  }, [org.id, unit])

  useEffect(() => {
    load()
    // Actualisation automatique : temps réel + rafraîchissement périodique de secours
    const channel = supabase.channel(`dash-${org.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance', filter: `org_id=eq.${org.id}` }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scan_events', filter: `org_id=eq.${org.id}` }, () => load())
      .subscribe()
    const timer = setInterval(load, 60_000)
    return () => { supabase.removeChannel(channel); clearInterval(timer) }
  }, [load, org.id])

  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir'
  const week = (stats?.week ?? []).map((w) => ({ ...w, label: new Date(w.day + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', timeZone: 'UTC' }) }))

  return (
    <div>
      <PageHeader
        title={`${greet}${profile?.full_name ? ', ' + profile.full_name.split(' ')[0] : ''}`}
        subtitle={`${org.name} — ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: org.timezone })}`}
        actions={
          <>
            <select className="input w-auto" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Filtrer par unité">
              <option value="">Toute l'organisation</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <button onClick={load} className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Actualiser"><RefreshCw className="h-4 w-4" /></button>
          </>
        }
      />
      {error && <Alert>{error}</Alert>}
      {!stats ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard icon={<Users className="h-5 w-5" />} label="Effectif total" value={stats.total.toLocaleString('fr-FR')} />
            <StatCard icon={<CheckCircle2 className="h-5 w-5" />} tone="green" label="Présents" value={stats.present} />
            <StatCard icon={<XCircle className="h-5 w-5" />} tone="rose" label="Absents / non pointés" value={stats.absent} hint={stats.excused ? `+ ${stats.excused} excusé(s) / congé` : undefined} />
            <StatCard icon={<Clock className="h-5 w-5" />} tone="amber" label="Retards" value={stats.late} />
            <StatCard icon={<Leave className="h-5 w-5" />} tone="violet" label="Départs anticipés" value={stats.early_departures} />
            <StatCard icon={<TrendingUp className="h-5 w-5" />} tone="green" label="Taux de présence" value={`${stats.rate.toLocaleString('fr-FR')} %`} />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Link to="/scan" className="flex items-center gap-3 rounded-2xl bg-electric-600 p-4 text-white shadow-sm hover:bg-electric-500"><ScanLine className="h-6 w-6" /><span className="font-semibold">Scanner une carte</span></Link>
            <Link to="/people" className="flex items-center gap-3 rounded-2xl bg-emerald-600 p-4 text-white shadow-sm hover:bg-emerald-500"><Users className="h-6 w-6" /><span className="font-semibold">Gérer les {vocab.members.toLowerCase()}</span></Link>
            <Link to="/requests" className="flex items-center gap-3 rounded-2xl bg-navy-800 p-4 text-white shadow-sm hover:bg-navy-700"><FileCheck2 className="h-6 w-6" /><span className="font-semibold">Demandes en attente : {stats.pending_requests}</span></Link>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <h2 className="mb-3 font-semibold text-navy-900">Présences des 7 derniers jours</h2>
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={week}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="present" name="Présents" fill="#1557e6" radius={[4, 4, 0, 0]}  isAnimationActive={false} />
                    <Bar dataKey="late" name="dont retards" fill="#f59e0b" radius={[4, 4, 0, 0]}  isAnimationActive={false} />
                    <Bar dataKey="absent" name="Absents (clôturés)" fill="#e11d48" radius={[4, 4, 0, 0]}  isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold text-navy-900">Taux de présence (7 j)</h2>
              <div className="h-64">
                <ResponsiveContainer>
                  <AreaChart data={week.map((w) => ({ ...w, rate: stats.total ? Math.round((1000 * w.present) / stats.total) / 10 : 0 }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v) => `${v} %`} />
                    <Area type="monotone" dataKey="rate" name="Taux" stroke="#1557e6" fill="#2f7bff33"  isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card className="mt-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-navy-900">Historique des pointages</h2>
              <span className="text-xs text-slate-400">Actualisé à {updatedAt?.toLocaleTimeString('fr-FR', { timeZone: org.timezone })}</span>
            </div>
            {scans.length === 0 ? <p className="text-sm text-slate-500">Aucun pointage pour l'instant.</p> : (
              <ul className="divide-y divide-slate-100">
                {scans.map((s) => {
                  const name = s.person ? `${s.person.last_name} ${s.person.middle_name ?? ''} ${s.person.first_name}`.replace(/\s+/g, ' ') : 'Identifiant inconnu'
                  const [lbl, cls] = RESULT_LABEL[s.result] ?? [s.result, '']
                  return (
                    <li key={s.id} className="flex items-center gap-3 py-2">
                      <Avatar path={s.person?.photo_path} name={name} size={34} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{name}</div>
                        <div className="text-xs text-slate-500">{METHOD_LABELS[s.method]} · {fmtTime(s.created_at, org.timezone)}</div>
                      </div>
                      <Badge className={cls}>{lbl}</Badge>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
          <p className="mt-3 text-xs text-slate-400">Journée du {todayIn(org.timezone)} — les « absents » incluent les personnes non encore pointées ; utilisez « Clôturer la journée » dans Présences pour les enregistrer officiellement.</p>
        </>
      )}
    </div>
  )
}
