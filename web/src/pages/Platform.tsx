import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Banknote, History, MapPin, Save } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { Alert, Badge, Button, Card, Field, Modal, PageHeader, Spinner, useToast } from '../components/ui'
import { ORG_TYPE_LABELS, type OrgType } from '../lib/labels'
import { fmtDate } from '../lib/format'
import type { Enums } from '../lib/supabase'
import { placeLabel } from '../lib/rdc'
import { METHOD_LABELS, STATUS_CLASSES, STATUS_LABELS, daysLeft, money, type PaymentMethod, type SubPayment, type SubStatus } from '../lib/subscription'

type Row = {
  id: string; name: string; type: OrgType; plan: Enums<'subscription_plan'>; subscription_status: SubStatus; member_limit: number
  created_at: string; province: string | null; city: string | null; paid_until: string | null; trial_ends_at: string | null; people: number; users: number; scans_30d: number
  last_payment: { amount: number; currency: string; paid_on: string; method: PaymentMethod } | null
}
type PlatformSettings = { monthly_price: number; currency: string; payment_instructions: string }
const LIMITS = [100, 500, 1000, 2000, 5000, 100000]

export function PlatformPage() {
  const toast = useToast()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [settings, setSettings] = useState<PlatformSettings | null>(null)
  const [error, setError] = useState('')
  const [paying, setPaying] = useState<Row | null>(null)
  const [history, setHistory] = useState<Row | null>(null)

  const load = useCallback(async () => {
    const [ov, st] = await Promise.all([
      supabase.rpc('platform_overview'),
      supabase.from('platform_settings').select('monthly_price, currency, payment_instructions').single(),
    ])
    if (ov.error) return setError(errorMessage(ov.error))
    if (st.error) return setError(errorMessage(st.error))
    setRows(ov.data as unknown as Row[])
    setSettings(st.data as PlatformSettings)
  }, [])
  useEffect(() => { load() }, [load])

  async function update(r: Row, status: string, limit: number) {
    const { error } = await supabase.rpc('set_org_plan', { p_org: r.id, p_plan: r.plan, p_status: status, p_limit: limit })
    if (error) return toast('error', errorMessage(error))
    toast('success', `Abonnement de ${r.name} mis à jour.`)
    load()
  }

  return (
    <div>
      <PageHeader title="Super administration" subtitle="Organisations clientes et paiements reçus directement (espèces, Mobile Money, virement)." />
      {error && <Alert>{error}</Alert>}
      {settings && <PriceSettings settings={settings} onSaved={load} />}
      {!rows ? !error && <Spinner /> : (
        <Card className="mt-4 overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Organisation</th><th className="px-4 py-3">Membres</th><th className="px-4 py-3">Scans 30 j</th><th className="px-4 py-3">Abonnement</th><th className="px-4 py-3">Dernier paiement</th><th className="px-4 py-3">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const left = daysLeft(r.paid_until)
                return (
                  <tr key={r.id} data-testid={`org-row-${r.name}`}>
                    <td className="px-4 py-2"><div className="font-medium text-navy-900">{r.name}</div>{placeLabel(r) && <div className="flex items-center gap-1 text-xs font-medium text-electric-600" data-testid="org-place"><MapPin className="h-3 w-3" /> {placeLabel(r)}</div>}<div className="text-xs text-slate-500">{ORG_TYPE_LABELS[r.type]} · créée le {fmtDate(r.created_at)} · {r.users} utilisateur{r.users > 1 ? 's' : ''}</div></td>
                    <td className="px-4 py-2">
                      {r.people} / <select aria-label={`Limite de membres de ${r.name}`} className="input inline-block w-auto py-0.5 text-xs" value={r.member_limit} onChange={(e) => update(r, r.subscription_status, Number(e.target.value))}>
                        {[...new Set([...LIMITS, r.member_limit])].sort((a, b) => a - b).map((l) => <option key={l} value={l}>{l.toLocaleString('fr-FR')}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-2"><Badge>{r.scans_30d}</Badge></td>
                    <td className="px-4 py-2">
                      <Badge className={STATUS_CLASSES[r.subscription_status]}><span data-testid="org-status">{STATUS_LABELS[r.subscription_status]}</span></Badge>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {r.paid_until ? <>payé jusqu'au <span data-testid="org-paid-until">{fmtDate(r.paid_until)}</span>{left !== null && left > 0 && left <= 7 && <b className="text-amber-700"> ({left} j)</b>}</>
                          : r.subscription_status === 'trialing' && r.trial_ends_at ? <>essai jusqu'au {fmtDate(r.trial_ends_at)}</> : 'aucun paiement'}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-600">{r.last_payment ? <>{money(r.last_payment.amount, r.last_payment.currency)} · {METHOD_LABELS[r.last_payment.method]}<br />le {fmtDate(r.last_payment.paid_on)}</> : '—'}</td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button className="px-2.5 py-1 text-xs" onClick={() => setPaying(r)}><Banknote className="h-3.5 w-3.5" /> Enregistrer un paiement</Button>
                        <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => setHistory(r)}><History className="h-3.5 w-3.5" /> Historique</Button>
                        {r.subscription_status === 'canceled'
                          ? <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => update(r, r.paid_until && new Date(r.paid_until) > new Date() ? 'active' : !r.paid_until && r.trial_ends_at && new Date(r.trial_ends_at) > new Date() ? 'trialing' : 'past_due', r.member_limit)}>Lever la suspension</Button>
                          : <Button variant="ghost" className="px-2 py-1 text-xs text-rose-600" onClick={() => { if (window.confirm(`Suspendre ${r.name} ? Les pointages seront bloqués.`)) update(r, 'canceled', r.member_limit) }}>Suspendre</Button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
      {paying && settings && <PaymentModal org={paying} settings={settings} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); load() }} />}
      {history && <HistoryModal org={history} onClose={() => setHistory(null)} onChanged={load} />}
    </div>
  )
}

function PriceSettings({ settings, onSaved }: { settings: PlatformSettings; onSaved: () => void }) {
  const toast = useToast()
  const [price, setPrice] = useState(String(settings.monthly_price))
  const [currency, setCurrency] = useState(settings.currency)
  const [instructions, setInstructions] = useState(settings.payment_instructions)
  const [saving, setSaving] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { error } = await supabase.rpc('set_platform_settings', { p_monthly_price: Number(price), p_currency: currency, p_payment_instructions: instructions })
    setSaving(false)
    if (error) return toast('error', errorMessage(error))
    toast('success', 'Tarif et instructions de paiement enregistrés.')
    onSaved()
  }
  return (
    <Card>
      <form onSubmit={save} className="grid gap-3 md:grid-cols-[10rem_7rem_1fr_auto] md:items-end">
        <Field label="Prix mensuel"><input className="input" type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Devise"><input className="input uppercase" maxLength={3} required pattern="[A-Za-z]{3}" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></Field>
        <Field label="Instructions de paiement montrées aux clients" hint="Ex. numéro Mobile Money, adresse du bureau, coordonnées bancaires.">
          <textarea className="input min-h-[2.5rem]" rows={2} maxLength={2000} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Ex. M-Pesa au nom de … — ou au bureau, …" />
        </Field>
        <Button type="submit" loading={saving}><Save className="h-4 w-4" /> Enregistrer</Button>
      </form>
    </Card>
  )
}

function PaymentModal({ org, settings, onClose, onSaved }: { org: Row; settings: PlatformSettings; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [months, setMonths] = useState(1)
  const [amount, setAmount] = useState(String(settings.monthly_price))
  const [method, setMethod] = useState<PaymentMethod>('mobile_money')
  const [reference, setReference] = useState('')
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10))
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function changeMonths(m: number) {
    setMonths(m)
    setAmount(String(Math.round(m * settings.monthly_price * 100) / 100))
  }
  const start = org.paid_until && new Date(org.paid_until) > new Date() ? new Date(org.paid_until) : new Date()
  const end = new Date(start); end.setMonth(end.getMonth() + months)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(''); setSaving(true)
    const { data, error } = await supabase.rpc('record_subscription_payment', {
      p_org: org.id, p_months: months, p_amount: Number(amount), p_method: method, p_reference: reference, p_note: note, p_paid_on: paidOn,
    })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast('success', `Paiement enregistré : ${org.name} est actif jusqu'au ${fmtDate((data as unknown as SubPayment).period_end)}.`)
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={`Paiement reçu — ${org.name}`}>
      <form onSubmit={submit} className="space-y-3" data-testid="payment-form">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Durée payée">
            <select className="input" value={months} onChange={(e) => changeMonths(Number(e.target.value))}>
              {[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m} mois</option>)}
            </select>
          </Field>
          <Field label={`Montant reçu (${settings.currency})`}><input className="input" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Moyen de paiement">
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
            </select>
          </Field>
          <Field label="Date du paiement"><input className="input" type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
        </div>
        <Field label="Référence (n° de transaction, reçu…)"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Facultatif" /></Field>
        <Field label="Note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Facultatif" /></Field>
        <Alert kind="info">Période couverte : du {fmtDate(start.toISOString())} au <b>{fmtDate(end.toISOString())}</b>. L'organisation passe en « Actif ».</Alert>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={saving}><Banknote className="h-4 w-4" /> Enregistrer le paiement</Button>
        </div>
      </form>
    </Modal>
  )
}

function HistoryModal({ org, onClose, onChanged }: { org: Row; onClose: () => void; onChanged: () => void }) {
  const toast = useToast()
  const [list, setList] = useState<(SubPayment & { void_reason: string | null })[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('subscription_payments')
      .select('id, amount, currency, method, reference, months, period_start, period_end, paid_on, voided_at, void_reason')
      .eq('org_id', org.id).order('created_at', { ascending: false })
    if (error) return setError(errorMessage(error))
    setList(data as unknown as (SubPayment & { void_reason: string | null })[])
  }, [org.id])
  useEffect(() => { load() }, [load])

  async function voidPayment(p: SubPayment) {
    const reason = window.prompt(`Annuler le paiement de ${money(p.amount, p.currency)} ? Indiquez la raison :`)
    if (!reason?.trim()) return
    const { error } = await supabase.rpc('void_subscription_payment', { p_payment: p.id, p_reason: reason })
    if (error) return toast('error', errorMessage(error))
    toast('success', 'Paiement annulé, date de fin recalculée.')
    load(); onChanged()
  }

  return (
    <Modal open onClose={onClose} title={`Paiements — ${org.name}`} wide>
      {error && <Alert>{error}</Alert>}
      {!list ? !error && <Spinner /> : list.length === 0 ? <p className="text-sm text-slate-500">Aucun paiement enregistré.</p> : (
        <ul className="divide-y divide-slate-100 text-sm" data-testid="payment-history">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className={p.voided_at ? 'text-slate-400' : ''}>
                <b className={p.voided_at ? 'line-through' : ''}>{money(p.amount, p.currency)}</b> · {METHOD_LABELS[p.method]} · {p.months} mois · reçu le {fmtDate(p.paid_on)}{p.reference && <> · réf. {p.reference}</>}
                <div className="text-xs text-slate-500">Du {fmtDate(p.period_start)} au {fmtDate(p.period_end)}{p.voided_at && <> — annulé : {p.void_reason}</>}</div>
              </div>
              {!p.voided_at && <Button variant="ghost" className="px-2 py-1 text-xs text-rose-600" onClick={() => voidPayment(p)}>Annuler ce paiement</Button>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
