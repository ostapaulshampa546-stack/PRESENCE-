import { useCallback, useEffect, useState } from 'react'
import { supabase, errorMessage } from '../lib/supabase'
import { Alert, Badge, Card, PageHeader, Spinner, useToast } from '../components/ui'
import { ORG_TYPE_LABELS, type OrgType } from '../lib/labels'
import { fmtDate } from '../lib/format'
import type { Enums } from '../lib/supabase'

type Row = { id: string; name: string; type: OrgType; plan: Enums<'subscription_plan'>; subscription_status: string; member_limit: number; created_at: string; people: number; users: number; scans_30d: number }
const LIMITS = { free: 100, standard: 1000, premium: 5000, enterprise: 100000 }

export function PlatformPage() {
  const toast = useToast()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('platform_overview')
    if (error) return setError(errorMessage(error))
    setRows(data as unknown as Row[])
  }, [])
  useEffect(() => { load() }, [load])

  async function update(r: Row, plan: Row['plan'], status: string) {
    const { error } = await supabase.rpc('set_org_plan', { p_org: r.id, p_plan: plan, p_status: status, p_limit: LIMITS[plan] })
    if (error) return toast('error', errorMessage(error))
    toast('success', `Abonnement de ${r.name} mis à jour.`)
    load()
  }

  return (
    <div>
      <PageHeader title="Super administration" subtitle="Toutes les organisations clientes de la plateforme." />
      {error && <Alert>{error}</Alert>}
      {!rows ? !error && <Spinner /> : (
        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Organisation</th><th className="px-4 py-3">Membres</th><th className="px-4 py-3">Utilisateurs</th><th className="px-4 py-3">Scans 30 j</th><th className="px-4 py-3">Offre</th><th className="px-4 py-3">Statut</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2"><div className="font-medium text-navy-900">{r.name}</div><div className="text-xs text-slate-500">{ORG_TYPE_LABELS[r.type]} · créée le {fmtDate(r.created_at)}</div></td>
                  <td className="px-4 py-2">{r.people} / {r.member_limit}</td>
                  <td className="px-4 py-2">{r.users}</td>
                  <td className="px-4 py-2"><Badge>{r.scans_30d}</Badge></td>
                  <td className="px-4 py-2"><select className="input w-auto py-1" value={r.plan} onChange={(e) => update(r, e.target.value as Row['plan'], r.subscription_status)}>{Object.keys(LIMITS).map((p) => <option key={p}>{p}</option>)}</select></td>
                  <td className="px-4 py-2"><select className="input w-auto py-1" value={r.subscription_status} onChange={(e) => update(r, r.plan, e.target.value)}>{['trialing', 'active', 'past_due', 'canceled'].map((s) => <option key={s}>{s}</option>)}</select></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
