import { WEEKDAYS } from '../lib/labels'

export const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5]
export const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']

/** ISO : 1 = lundi … 7 = dimanche */
export const isoWeekday = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1

export function WorkingDaysPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const toggle = (d: number) => {
    const next = value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort()
    if (next.length) onChange(next)
  }
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Jours d'ouverture">
      {WEEKDAYS.map((d, i) => {
        const on = value.includes(i + 1)
        return (
          <button type="button" key={d} role="checkbox" aria-checked={on} aria-label={`Ouvert le ${DAY_NAMES[i]}`} onClick={() => toggle(i + 1)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${on ? 'bg-electric-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>{d}</button>
        )
      })}
    </div>
  )
}
