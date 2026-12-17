import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Sparkles, Send, Lightbulb } from 'lucide-react'
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js'
import { supabase, errorMessage } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Button, Card, PageHeader } from '../components/ui'
import { VOCAB } from '../lib/labels'
import { addDays, todayIn } from '../lib/format'
import { localRecommendations, type Insights } from '../lib/insights'

type Turn = { role: 'user' | 'assistant'; content: string }

const SUGGESTIONS = [
  'Fais-moi un rapport de synthèse des présences du mois.',
  'Qui a des absences répétitives et que recommandes-tu ?',
  'Quels sont les retards les plus fréquents ?',
  'Quelle unité a le plus faible taux de présence ?',
]

/** Rendu minimal et sûr du texte (gras **x**, listes, titres) sans HTML injecté. */
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-sm leading-relaxed">
      {text.split('\n').map((line, i) => {
        const parts = line.replace(/^#+\s*/, '').split(/(\*\*[^*]+\*\*)/g).map((p, j) => p.startsWith('**') && p.endsWith('**') ? <b key={j}>{p.slice(2, -2)}</b> : <span key={j}>{p}</span>)
        if (/^#+\s/.test(line)) return <p key={i} className="pt-2 font-bold text-navy-900">{parts}</p>
        if (/^\s*[-*•]\s/.test(line)) return <p key={i} className="pl-4">• {line.replace(/^\s*[-*•]\s/, '').split(/(\*\*[^*]+\*\*)/g).map((p, j) => p.startsWith('**') ? <b key={j}>{p.slice(2, -2)}</b> : <span key={j}>{p}</span>)}</p>
        return line.trim() ? <p key={i}>{parts}</p> : <div key={i} className="h-1" />
      })}
    </div>
  )
}

export function AssistantPage() {
  const { org } = useOrg()
  const [turns, setTurns] = useState<Turn[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [local, setLocal] = useState<string[] | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const today = todayIn(org.timezone)

  useEffect(() => {
    supabase.rpc('attendance_insights', { p_org: org.id, p_from: addDays(today, -29), p_to: today, p_min_absences: 2, p_min_lates: 2 })
      .then(({ data }) => data && setLocal(localRecommendations(data as unknown as Insights, VOCAB[org.type].member)))
  }, [org.id, org.type, today])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [turns, busy])

  async function ask(question: string) {
    const text = question.trim()
    if (!text || busy) return
    setError(''); setQ('')
    const history = turns
    setTurns([...history, { role: 'user', content: text }])
    setBusy(true)
    const { data, error } = await supabase.functions.invoke('ai-assistant', {
      body: { org_id: org.id, question: text, from: addDays(today, -29), to: today, history },
    })
    setBusy(false)
    if (error) {
      let msg = errorMessage(error)
      if (error instanceof FunctionsHttpError) {
        const res = error.context as Response
        const body = await res.json().catch(() => null) as { error?: string } | null
        msg = body?.error ?? (res.status === 404
          ? "Le service d'assistant IA n'est pas déployé sur ce serveur. L'analyse automatique ci-contre reste disponible."
          : `Service d'assistant IA indisponible (erreur ${res.status}). L'analyse automatique ci-contre reste disponible.`)
      } else if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
        msg = "Impossible de joindre le service d'assistant IA. Vérifiez votre connexion."
      }
      setError(msg)
      setTurns(history)
      setQ(text)
      return
    }
    setTurns((t) => [...t, { role: 'assistant', content: (data as { answer: string }).answer }])
  }

  return (
    <div>
      <PageHeader title="Assistant intelligent" subtitle="Posez vos questions sur les présences : l'assistant analyse les données des 30 derniers jours de votre établissement." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex min-h-[60vh] flex-col lg:col-span-2">
          <div className="flex-1 space-y-3 overflow-y-auto">
            {turns.length === 0 && (
              <div className="py-6 text-center">
                <Sparkles className="mx-auto mb-2 h-10 w-10 text-electric-500" />
                <p className="font-semibold text-navy-900">Que voulez-vous savoir ?</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => <button key={s} onClick={() => ask(s)} className="rounded-full border border-electric-400/40 bg-electric-50 px-3 py-1.5 text-xs text-navy-800 hover:bg-electric-400/20">{s}</button>)}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${t.role === 'user' ? 'bg-electric-600 text-white' : 'bg-slate-100 text-slate-800'}`}>
                  {t.role === 'user' ? <p className="text-sm">{t.content}</p> : <Rich text={t.content} />}
                </div>
              </div>
            ))}
            {busy && <div className="flex"><div className="animate-pulse rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-500">L'assistant analyse vos données…</div></div>}
            <div ref={endRef} />
          </div>
          {error && <div className="mt-3"><Alert>{error}</Alert></div>}
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); ask(q) }} className="mt-3 flex gap-2">
            <input className="input" placeholder="Ex. : Quels élèves sont souvent en retard le lundi ?" value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} aria-label="Votre question" />
            <Button type="submit" loading={busy} aria-label="Envoyer"><Send className="h-4 w-4" /></Button>
          </form>
        </Card>
        <Card>
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><Lightbulb className="h-5 w-5 text-amber-500" /> Analyse automatique (30 j)</h2>
          <p className="mb-2 text-xs text-slate-500">Calculée directement à partir de vos données, sans service externe.</p>
          {!local ? <p className="text-sm text-slate-500">Calcul en cours…</p> : <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">{local.map((r, i) => <li key={i}>{r}</li>)}</ul>}
        </Card>
      </div>
    </div>
  )
}
