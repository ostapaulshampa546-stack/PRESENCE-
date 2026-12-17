import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth, useOrg } from '../context/AuthContext'
import { Badge, Card, Empty, PageHeader, Spinner, StatCard } from '../components/ui'
import { STATUS_COLORS, STATUS_LABELS } from '../lib/labels'
import { fmtDate, fmtMinutes, fmtTime } from '../lib/format'
import { PersonCard } from './Cards'
import { useUnits } from '../lib/hooks'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'

export function MySpacePage() {
  const { org } = useOrg()
  const { myPerson } = useAuth()
  const { label } = useUnits(org.id)
  const [rows, setRows] = useState<Tables<'attendance'>[] | null>(null)

  useEffect(() => {
    if (!myPerson) return
    supabase.from('attendance').select('*').eq('person_id', myPerson.id).order('day', { ascending: false }).limit(90).then(({ data }) => setRows(data ?? []))
  }, [myPerson])

  if (!myPerson) return <Empty title="Aucune fiche liée à votre compte">Demandez à l'administration de lier votre compte à votre fiche (invitation avec « Lier à une fiche membre »).</Empty>

  const present = rows?.filter((r) => r.status === 'present' || r.status === 'late').length ?? 0
  const late = rows?.filter((r) => r.status === 'late').length ?? 0
  const absent = rows?.filter((r) => r.status === 'absent').length ?? 0

  return (
    <div>
      <PageHeader title="Mon espace" subtitle="Votre carte et votre historique de présence." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3">
          <PersonCard person={myPerson} org={org} unitLabel={label(myPerson.unit_id)} />
          <Link to="/requests" className="block text-sm text-electric-600 hover:underline">Déposer une justification{org.type === 'company' ? ' ou une demande de congé' : ''} →</Link>
        </div>
        <div className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-3 gap-3">
            <StatCard icon={<CheckCircle2 className="h-5 w-5" />} tone="green" label="Présences" value={present} />
            <StatCard icon={<Clock className="h-5 w-5" />} tone="amber" label="Retards" value={late} />
            <StatCard icon={<XCircle className="h-5 w-5" />} tone="rose" label="Absences" value={absent} />
          </div>
          <Card>
            <h2 className="mb-2 font-semibold text-navy-900">Historique (90 derniers jours enregistrés)</h2>
            {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-slate-500">Aucun pointage pour l'instant.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="font-medium">{fmtDate(r.day)}</span>
                    <span className="text-slate-500">{fmtTime(r.check_in, org.timezone)} → {fmtTime(r.check_out, org.timezone)}{r.late_minutes ? ` · retard ${fmtMinutes(r.late_minutes)}` : ''}</span>
                    <Badge className={STATUS_COLORS[r.status]}>{STATUS_LABELS[r.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
