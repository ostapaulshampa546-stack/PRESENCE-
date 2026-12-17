import { useCallback, useEffect, useState } from 'react'
import { supabase, type Tables } from './supabase'
import { UNIT_LABELS, type UnitKind } from './labels'

export type Unit = Tables<'units'>

/** Liste des unités (classes, départements…) d'une organisation, avec libellé complet. */
export function useUnits(orgId: string) {
  const [units, setUnits] = useState<Unit[]>([])
  const [loading, setLoading] = useState(true)
  const reload = useCallback(async () => {
    const { data } = await supabase.from('units').select('*').eq('org_id', orgId).order('name')
    setUnits(data ?? [])
    setLoading(false)
  }, [orgId])
  useEffect(() => { reload() }, [reload])
  return { units, loading, reload, label: (id: string | null | undefined) => unitPath(units, id) }
}

export function unitPath(units: Unit[], id: string | null | undefined): string {
  if (!id) return '—'
  const parts: string[] = []
  let cur = units.find((u) => u.id === id)
  let guard = 0
  while (cur && guard++ < 6) {
    parts.unshift(cur.name)
    cur = cur.parent_id ? units.find((u) => u.id === cur!.parent_id) : undefined
  }
  return parts.join(' › ') || '—'
}

export function unitOptions(units: Unit[]) {
  return units
    .map((u) => ({ id: u.id, label: `${unitPath(units, u.id)} (${UNIT_LABELS[u.kind as UnitKind] ?? u.kind})` }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
}
