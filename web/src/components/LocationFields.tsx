import { Field } from './ui'
import { RDC_PROVINCES, provinceByName } from '../lib/rdc'

/**
 * Province (26 provinces de la RDC) + ville / commune avec suggestions.
 * Choisir une province propose son chef-lieu et ajuste le fuseau horaire (UTC+1 à l'ouest, UTC+2 à l'est).
 */
export function LocationFields({ province, city, onChange, onTimezone, suffix = '' }: {
  province: string; city: string; suffix?: string
  onChange: (v: { province: string; city: string }) => void
  onTimezone?: (tz: string) => void
}) {
  const p = provinceByName(province)
  function pickProvince(name: string) {
    const np = provinceByName(name)
    const keepCity = np && city && np.cities.some((c) => c.toLowerCase() === city.trim().toLowerCase())
    onChange({ province: name, city: keepCity ? city : np?.capital ?? '' })
    if (np && onTimezone) onTimezone(np.timezone)
  }
  return (
    <>
      <Field label={`Province${suffix}`}>
        <select className="input" value={province} onChange={(e) => pickProvince(e.target.value)}>
          <option value="">— Choisir la province —</option>
          {RDC_PROVINCES.map((x) => <option key={x.name} value={x.name}>{x.name} (chef-lieu : {x.capital})</option>)}
        </select>
      </Field>
      <Field label={(province === 'Kinshasa' ? 'Commune' : 'Ville / localité') + suffix} hint={p ? 'Choisissez dans la liste ou saisissez une autre localité.' : undefined}>
        <input className="input" list="rdc-cities" value={city} maxLength={80} onChange={(e) => onChange({ province, city: e.target.value })}
          placeholder={p ? p.capital : 'Ex. Kinshasa'} />
        <datalist id="rdc-cities">
          {(p ? p.cities : RDC_PROVINCES.map((x) => x.capital)).map((c) => <option key={c} value={c} />)}
        </datalist>
      </Field>
    </>
  )
}
