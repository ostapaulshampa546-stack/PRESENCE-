// Lecteurs externes (douchette QR / code-barres / RFID), filaires USB ou sans fil
// (dongle 2,4 GHz, Bluetooth en mode HID). Ils se comportent comme un clavier :
// ils « tapent » le contenu lu puis Entrée (ou Tab).
//
// Problème fréquent : lecteur réglé en clavier américain (QWERTY) branché sur un
// ordinateur en AZERTY. « SP1:3fa9… » arrive alors sous la forme « SP&M"fq(… ».
// decodeReaderInput corrige ce cas automatiquement.

import { QR_PREFIX } from './format'

export type ReaderDecoded = {
  /** Méthode à envoyer au serveur */
  method: 'qr' | 'badge'
  value: string
  /** true si le code a été corrigé (lecteur QWERTY sur poste AZERTY) */
  layoutFixed: boolean
}

// Caractère obtenu sur un poste AZERTY -> caractère réellement envoyé par un lecteur QWERTY
const AZERTY_TO_QWERTY: Record<string, string> = {
  '&': '1', 'é': '2', '"': '3', "'": '4', '(': '5', '-': '6', 'è': '7', '_': '8', 'ç': '9', 'à': '0',
  '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  ')': '-', '°': '_',
  a: 'q', q: 'a', z: 'w', w: 'z', A: 'Q', Q: 'A', Z: 'W', W: 'Z',
  m: ';', M: ':', ',': 'm', '?': 'M', ';': ',', '.': '<', ':': '.', '/': '>', '!': '/', '§': '?',
}

export function azertyToQwerty(s: string) {
  return [...s].map((c) => AZERTY_TO_QWERTY[c] ?? c).join('')
}

const QR_RE = /^SP1:[0-9a-f]{64}$/i
const AZERTY_HINT = /[&éèçà"'§°]/

export function decodeReaderInput(raw: string): ReaderDecoded | null {
  const v = raw.trim()
  if (!v) return null
  if (QR_RE.test(v)) return { method: 'qr', value: QR_PREFIX + v.slice(4).toLowerCase(), layoutFixed: false }
  const fixed = azertyToQwerty(v)
  if (QR_RE.test(fixed)) return { method: 'qr', value: QR_PREFIX + fixed.slice(4).toLowerCase(), layoutFixed: true }
  // Badge / code-barres / matricule : on ne corrige que si le texte trahit un décalage de clavier
  if (AZERTY_HINT.test(v) && !AZERTY_HINT.test(fixed)) return { method: 'badge', value: fixed, layoutFixed: true }
  return { method: 'badge', value: v, layoutFixed: false }
}

/** Code tapé par un lecteur QWERTY sur un poste AZERTY (utilisé par les tests) */
export function qwertyToAzerty(s: string) {
  const rev = Object.fromEntries(Object.entries(AZERTY_TO_QWERTY).map(([k, v]) => [v, k]))
  return [...s].map((c) => rev[c] ?? c).join('')
}
