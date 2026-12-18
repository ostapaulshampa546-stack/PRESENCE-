// Abonnement payé directement à SMART PRESENCE (sans agrégateur de paiement).
export type PaymentMethod = 'cash' | 'mobile_money' | 'bank_transfer' | 'other'
export type SubStatus = 'trialing' | 'active' | 'past_due' | 'canceled'

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  mobile_money: 'Mobile Money',
  bank_transfer: 'Virement bancaire',
  other: 'Autre',
}

export const STATUS_LABELS: Record<SubStatus, string> = {
  trialing: "Période d'essai",
  active: 'Actif',
  past_due: 'Paiement en retard',
  canceled: 'Suspendu',
}

export const STATUS_CLASSES: Record<SubStatus, string> = {
  trialing: 'bg-sky-100 text-sky-700',
  active: 'bg-emerald-100 text-emerald-700',
  past_due: 'bg-amber-100 text-amber-800',
  canceled: 'bg-rose-100 text-rose-700',
}

export type SubPayment = {
  id: string; amount: number; currency: string; method: PaymentMethod; reference: string | null
  months: number; period_start: string; period_end: string; paid_on: string; voided_at: string | null
}

export type OrgSubscription = {
  status: SubStatus; paid_until: string | null; trial_ends_at: string | null; member_limit: number
  monthly_price: number; currency: string; payment_instructions: string; payments: SubPayment[]
}

export function money(amount: number | string, currency: string) {
  const n = Number(amount)
  const txt = n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
  return currency === 'USD' ? `${txt} $` : `${txt} ${currency}`
}

/** Même règle que la fonction SQL effective_subscription_status. */
export function effectiveStatus(o: { subscription_status: string; paid_until?: string | null; trial_ends_at?: string | null }, now = Date.now()): SubStatus {
  const s = o.subscription_status as SubStatus
  if (s === 'canceled') return 'canceled'
  if (o.paid_until) return new Date(o.paid_until).getTime() > now ? 'active' : 'past_due'
  if (s === 'trialing' && o.trial_ends_at && new Date(o.trial_ends_at).getTime() <= now) return 'past_due'
  return s
}

/** Date de fin de la période en cours (payée ou d'essai), ou null. */
export function periodEnd(o: { subscription_status: string; paid_until?: string | null; trial_ends_at?: string | null }) {
  if (o.paid_until) return o.paid_until
  if (o.subscription_status === 'trialing') return o.trial_ends_at ?? null
  return null
}

export function daysLeft(iso: string | null, now = Date.now()) {
  if (!iso) return null
  return Math.ceil((new Date(iso).getTime() - now) / 86_400_000)
}
