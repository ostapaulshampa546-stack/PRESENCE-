// Suivi des parents par WhatsApp : liens « wa.me » avec message pré-rempli.
// Aucun service payant ni application à installer : le message part du WhatsApp
// de l'appareil utilisé par l'établissement.

import { fmtTime } from './format'

const COUNTRY_CODES: Record<string, string> = {
  rdc: '243', 'rd congo': '243', 'congo-kinshasa': '243', congo: '242', 'congo-brazzaville': '242', rwanda: '250', burundi: '257',
  cameroun: '237', "côte d'ivoire": '225', 'cote d\'ivoire': '225', sénégal: '221', senegal: '221', bénin: '229', benin: '229',
  togo: '228', gabon: '241', mali: '223', 'burkina faso': '226', niger: '227', guinée: '224', tchad: '235', centrafrique: '236',
  angola: '244', zambie: '260', ouganda: '256', kenya: '254', tanzanie: '255', maroc: '212', tunisie: '216', algérie: '213',
  belgique: '32', france: '33', suisse: '41', canada: '1',
}

/** Numéro au format international sans « + » (ex. 243970000001), ou null si inutilisable */
export function waNumber(phone: string | null | undefined, country?: string | null): string | null {
  if (!phone) return null
  const raw = phone.trim()
  let digits = raw.replace(/\D/g, '')
  if (raw.startsWith('+')) return digits.length >= 8 ? digits : null
  if (digits.startsWith('00')) digits = digits.slice(2)
  else if (digits.startsWith('0')) {
    const cc = COUNTRY_CODES[(country ?? 'RDC').trim().toLowerCase()] ?? '243'
    digits = cc + digits.slice(1)
  }
  return digits.length >= 8 ? digits : null
}

export const waLink = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`
export const parentUrl = (token: string) => `${window.location.origin}/suivi/${token}`

type Ctx = { orgName: string; timezone: string; childName: string; parentName?: string | null; token: string }
const hello = (c: Ctx) => `Bonjour${c.parentName ? ` ${c.parentName}` : ''},`
const follow = (c: Ctx) => `\n\nSuivez sa présence en direct : ${parentUrl(c.token)}\n— ${c.orgName} (SMART PRESENCE)`

export type ParentEvent =
  | { kind: 'arrival'; at?: string | null; lateMinutes?: number }
  | { kind: 'departure'; at?: string | null }
  | { kind: 'return'; at?: string | null }
  | { kind: 'absent' }
  | { kind: 'link' }

export function parentMessage(c: Ctx, e: ParentEvent): string {
  const t = (at?: string | null) => (at ? fmtTime(at, c.timezone) : '')
  switch (e.kind) {
    case 'arrival':
      return e.lateMinutes
        ? `${hello(c)} ${c.childName} est arrivé(e) à ${c.orgName} à ${t(e.at)}, avec ${e.lateMinutes} min de retard.${follow(c)}`
        : `${hello(c)} ${c.childName} est bien arrivé(e) à ${c.orgName} à ${t(e.at)}.${follow(c)}`
    case 'departure':
      return `${hello(c)} ${c.childName} a quitté ${c.orgName} à ${t(e.at)}.${follow(c)}`
    case 'return':
      return `${hello(c)} ${c.childName} est revenu(e) à ${c.orgName} à ${t(e.at)}.${follow(c)}`
    case 'absent':
      return `${hello(c)} ${c.childName} n'est pas présent(e) aujourd'hui à ${c.orgName}. Merci de nous indiquer le motif de l'absence (vous pouvez répondre à ce message).${follow(c)}`
    case 'link':
      return `${hello(c)} ${c.orgName} utilise SMART PRESENCE. Avec ce lien personnel, vous pouvez voir à tout moment l'arrivée, le départ et les absences de ${c.childName} (gardez-le pour vous).${follow(c)}`
  }
}
