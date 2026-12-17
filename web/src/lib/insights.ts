import { WEEKDAYS } from './labels'

export type PersonInsight = { person_id: string; name: string; matricule: string | null; records: number; absences: number; lates: number; late_minutes: number; early_departures: number; overtime_minutes: number; excused: number }
export type Insights = {
  from: string; to: string
  totals: { records: number; present: number; late: number; absent: number; excused: number; overtime_minutes: number; rate: number | null }
  repeated_absences: PersonInsight[]
  frequent_lates: PersonInsight[]
  by_unit: { unit: string | null; records: number; rate: number | null; lates: number; absences: number }[]
  by_weekday: { weekday: number; absence_rate: number | null; late_rate: number | null }[]
}

/** Analyse locale à base de règles : fonctionne sans service IA externe. */
export function localRecommendations(ins: Insights, memberWord: string): string[] {
  const out: string[] = []
  const t = ins.totals
  if (!t.records) return ["Aucune donnée de présence sur la période. Commencez par scanner les cartes et clôturer les journées."]
  const rate = t.rate ?? 0
  if (rate >= 95) out.push(`Excellent taux de présence (${rate} %). Maintenez les bonnes pratiques actuelles.`)
  else if (rate >= 85) out.push(`Taux de présence correct (${rate} %), mais perfectible : ciblez les personnes les plus absentes.`)
  else out.push(`Taux de présence faible (${rate} %) : un plan d'action est recommandé (communication, rappels, suivi individuel).`)

  const lateShare = t.present ? Math.round((100 * t.late) / t.present) : 0
  if (lateShare >= 15) out.push(`${lateShare} % des arrivées sont en retard : vérifiez la pertinence des horaires ou la tolérance, et rappelez le règlement.`)

  const top = ins.repeated_absences.slice(0, 3)
  if (top.length) out.push(`Absences répétitives : ${top.map((p) => `${p.name} (${p.absences})`).join(', ')}. Prévoyez un entretien ${memberWord === 'employé' ? 'RH' : 'avec la personne ou ses parents'}.`)
  const lates = ins.frequent_lates.slice(0, 3)
  if (lates.length) out.push(`Retards fréquents : ${lates.map((p) => `${p.name} (${p.lates} retards, ${p.late_minutes} min cumulées)`).join(', ')}.`)

  const worstUnit = [...ins.by_unit].filter((u) => u.rate != null && u.records >= 5).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0))[0]
  if (worstUnit && (worstUnit.rate ?? 100) < rate - 5) out.push(`L'unité « ${worstUnit.unit ?? 'non affectée'} » est en dessous de la moyenne (${worstUnit.rate} %).`)

  const worstDay = [...ins.by_weekday].filter((d) => d.absence_rate != null).sort((a, b) => (b.absence_rate ?? 0) - (a.absence_rate ?? 0))[0]
  if (worstDay && (worstDay.absence_rate ?? 0) >= 10) out.push(`Le ${WEEKDAYS[worstDay.weekday - 1].toLowerCase()} concentre le plus d'absences (${worstDay.absence_rate} %).`)

  if (t.overtime_minutes > 0) out.push(`Heures supplémentaires cumulées : ${Math.round(t.overtime_minutes / 60)} h sur la période.`)
  return out
}
