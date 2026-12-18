import { todayIn } from './format'

type OrgYear = { type: string; academic_year?: string | null; academic_year_end?: string | null; timezone: string }

/** L'année scolaire / académique est terminée (date de fin dépassée) : les cartes ont expiré. */
export function yearEnded(org: OrgYear, today = todayIn(org.timezone)) {
  return org.type !== 'company' && !!org.academic_year_end && today > org.academic_year_end
}

/** Jours restants avant la fin d'année (null si aucune date fixée). */
export function daysToYearEnd(org: OrgYear, today = todayIn(org.timezone)) {
  if (org.type === 'company' || !org.academic_year_end) return null
  return Math.round((Date.parse(org.academic_year_end + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000)
}

/** 2026-2027 -> 2027-2028 (ou l'année en cours si aucune n'est définie). */
export function nextAcademicYear(year: string | null | undefined, today = new Date()) {
  const m = /^(\d{4})-(\d{4})$/.exec(year ?? '')
  const start = m ? Number(m[2]) : today.getMonth() >= 6 ? today.getFullYear() : today.getFullYear() - 1
  return `${start}-${start + 1}`
}

/** Fin proposée : un an après la fin précédente, sinon le 2 juillet de la 2e année. */
export function suggestedYearEnd(year: string, previousEnd?: string | null) {
  if (previousEnd) {
    const d = new Date(previousEnd + 'T12:00:00Z')
    d.setUTCFullYear(d.getUTCFullYear() + 1)
    return d.toISOString().slice(0, 10)
  }
  return `${year.slice(5)}-07-02`
}
