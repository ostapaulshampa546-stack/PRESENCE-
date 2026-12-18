import { useCallback, useEffect, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { Alert, Badge, Card, Spinner } from './ui'
import { fmtDate } from '../lib/format'
import { METHOD_LABELS, STATUS_CLASSES, STATUS_LABELS, daysLeft, money, periodEnd, type OrgSubscription } from '../lib/subscription'

export function SubscriptionCard({ orgId }: { orgId: string }) {
  const [sub, setSub] = useState<OrgSubscription | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('org_subscription', { p_org: orgId })
    if (error) return setError(errorMessage(error))
    setSub(data as unknown as OrgSubscription)
  }, [orgId])
  useEffect(() => { load() }, [load])

  const end = sub ? periodEnd({ subscription_status: sub.status, paid_until: sub.paid_until, trial_ends_at: sub.trial_ends_at }) : null
  const left = daysLeft(end)
  const price = sub ? money(sub.monthly_price, sub.currency) : ''

  return (
    <Card>
      <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><CreditCard className="h-5 w-5 text-electric-600" /> Abonnement</h2>
      {error && <Alert>{error}</Alert>}
      {!sub ? !error && <Spinner /> : (
        <div data-testid="subscription-card">
          <p className="text-sm">
            <b>SMART PRESENCE — {price} / mois</b>{' '}
            <Badge className={STATUS_CLASSES[sub.status]}><span data-testid="subscription-status">{STATUS_LABELS[sub.status]}</span></Badge>
          </p>
          {sub.status === 'active' && end && <p className="mt-1 text-sm text-slate-600">Payé jusqu'au <b data-testid="paid-until">{fmtDate(end)}</b>{left !== null && left <= 7 && <> — <span className="font-semibold text-amber-700">plus que {left} jour{left > 1 ? 's' : ''}</span></>}</p>}
          {sub.status === 'trialing' && end && <p className="mt-1 text-sm text-slate-600">Essai gratuit jusqu'au <b>{fmtDate(end)}</b>{left !== null && <> ({left} jour{left > 1 ? 's' : ''})</>}</p>}
          {sub.status === 'past_due' && <p className="mt-1 text-sm font-medium text-amber-800">{end ? <>La période payée s'est terminée le {fmtDate(end)}.</> : <>La période d'essai est terminée.</>} Réglez l'abonnement pour continuer.</p>}
          {sub.status === 'canceled' && <p className="mt-1 text-sm font-medium text-rose-700">Compte suspendu : les pointages sont bloqués. Contactez SMART PRESENCE.</p>}
          <p className="mt-1 text-sm text-slate-600">Limite : {sub.member_limit.toLocaleString('fr-FR')} membres actifs</p>

          <div className="mt-3 rounded-lg border border-slate-200 bg-electric-50 p-3 text-sm">
            <p className="font-semibold text-navy-900">Comment payer</p>
            <p className="mt-1 text-slate-600">Le paiement se fait directement auprès de SMART PRESENCE (pas de paiement en ligne). Dès réception, votre abonnement est prolongé et le reçu apparaît ci-dessous.</p>
            {sub.payment_instructions
              ? <p className="mt-2 whitespace-pre-line text-navy-900" data-testid="payment-instructions">{sub.payment_instructions}</p>
              : <p className="mt-2 text-slate-500">Contactez l'équipe SMART PRESENCE pour connaître les coordonnées de paiement.</p>}
          </div>

          <h3 className="mt-4 text-sm font-semibold text-navy-900">Paiements reçus</h3>
          {sub.payments.length === 0 ? <p className="text-xs text-slate-500">Aucun paiement enregistré pour le moment.</p> : (
            <ul className="mt-1 divide-y divide-slate-100 text-xs" data-testid="payments-list">
              {sub.payments.map((p) => (
                <li key={p.id} className={`py-1.5 ${p.voided_at ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
                  <b>{money(p.amount, p.currency)}</b> · {METHOD_LABELS[p.method]} · {p.months} mois · le {fmtDate(p.paid_on)}
                  {p.reference && <> · réf. {p.reference}</>}
                  <span className="block text-slate-500">Période du {fmtDate(p.period_start)} au {fmtDate(p.period_end)}{p.voided_at && ' — annulé'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}
