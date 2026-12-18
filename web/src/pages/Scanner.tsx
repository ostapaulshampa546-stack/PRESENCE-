import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, CameraOff, CheckCircle2, AlertTriangle, XCircle, Hash, CreditCard, QrCode, RotateCcw } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Avatar, Button, Card, PageHeader } from '../components/ui'
import { fmtTime } from '../lib/format'

type ScanResult = {
  ok: boolean; result: string; message: string; status?: string; late_minutes?: number; check_in?: string; check_out?: string; schedule?: string
  person?: { id: string; name: string; matricule: string | null; photo_path: string | null; unit: string | null }
}
type Mode = 'qr' | 'matricule' | 'badge'

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.frequency.value = ok ? 880 : 220; o.connect(g); g.connect(ctx.destination)
    g.gain.value = 0.08; o.start(); o.stop(ctx.currentTime + (ok ? 0.15 : 0.4))
    navigator.vibrate?.(ok ? 80 : [80, 60, 80])
  } catch { /* audio indisponible */ }
}

export function ScannerPage() {
  const { org } = useOrg()
  const [mode, setMode] = useState<Mode>('qr')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [camOn, setCamOn] = useState(false)
  const [manual, setManual] = useState('')
  const [history, setHistory] = useState<(ScanResult & { at: Date })[]>([])
  const scannerRef = useRef<import('html5-qrcode').Html5Qrcode | null>(null)
  const lastRef = useRef<{ value: string; at: number }>({ value: '', at: 0 })
  const busyRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const submit = useCallback(async (value: string, method: Mode) => {
    const v = value.trim()
    if (!v || busyRef.current) return
    // Anti-rebond côté appareil : même code lu dans les 4 s = ignoré (le serveur contrôle aussi les doublons)
    if (lastRef.current.value === v && Date.now() - lastRef.current.at < 4000) return
    lastRef.current = { value: v, at: Date.now() }
    busyRef.current = true; setBusy(true); setError('')
    const { data, error } = await supabase.rpc('record_scan', { p_org: org.id, p_value: v, p_method: method, p_device: navigator.userAgent.slice(0, 120) })
    busyRef.current = false; setBusy(false)
    if (error) { setError(errorMessage(error)); beep(false); return }
    const r = data as unknown as ScanResult
    setResult(r)
    setHistory((h) => [{ ...r, at: new Date() }, ...h].slice(0, 10))
    beep(r.ok)
  }, [org.id])

  const stopCamera = useCallback(async () => {
    const s = scannerRef.current
    scannerRef.current = null
    if (s) { try { await s.stop(); s.clear() } catch { /* déjà arrêté */ } }
    setCamOn(false)
  }, [])

  async function startCamera() {
    setError('')
    try {
      const { Html5Qrcode } = await import('html5-qrcode')
      const s = new Html5Qrcode('qr-reader', { verbose: false })
      scannerRef.current = s
      await s.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, (text) => submit(text, 'qr'), () => {})
      setCamOn(true)
    } catch (e) {
      scannerRef.current = null
      setError(`Caméra indisponible : ${e instanceof Error ? e.message : String(e)}. Autorisez l'accès à la caméra (HTTPS requis) ou utilisez la saisie manuelle.`)
    }
  }

  useEffect(() => () => { stopCamera() }, [stopCamera])
  useEffect(() => { if (mode !== 'qr') { stopCamera(); setTimeout(() => inputRef.current?.focus(), 50) } }, [mode, stopCamera])

  function onManual(e: FormEvent) {
    e.preventDefault()
    lastRef.current = { value: '', at: 0 } // la saisie manuelle n'est pas soumise à l'anti-rebond local
    submit(manual, mode)
    setManual('')
  }

  const tone = !result ? '' : result.ok ? (result.status === 'late' && result.result === 'check_in' ? 'amber' : 'green') : result.result === 'duplicate' || result.result === 'already_completed' ? 'amber' : 'red'
  const toneCls = { green: 'bg-emerald-50 border-emerald-300 text-emerald-800', amber: 'bg-amber-50 border-amber-300 text-amber-800', red: 'bg-rose-50 border-rose-300 text-rose-800', '': '' }[tone]
  const Icon = tone === 'green' ? CheckCircle2 : tone === 'amber' ? AlertTriangle : XCircle

  return (
    <div>
      <PageHeader title="Scanner une carte" subtitle="Premier scan = arrivée, scan suivant = départ. Les doubles pointages sont bloqués automatiquement." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-4 grid grid-cols-3 gap-2">
            {([['qr', QrCode, 'QR code'], ['matricule', Hash, 'Matricule'], ['badge', CreditCard, 'Badge']] as const).map(([m, I, l]) => (
              <button key={m} onClick={() => setMode(m)} className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold ${mode === m ? 'bg-electric-600 text-white' : 'bg-slate-100 text-slate-600'}`}><I className="h-4 w-4" />{l}</button>
            ))}
          </div>
          {mode === 'qr' ? (
            <div>
              <div className="relative mx-auto aspect-square max-w-sm overflow-hidden rounded-2xl bg-navy-950">
                <div id="qr-reader" className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
                {!camOn && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-300"><QrCode className="h-16 w-16 opacity-40" /><span className="text-sm">Caméra arrêtée</span></div>}
                {camOn && <div className="pointer-events-none absolute inset-10 rounded-2xl border-4 border-emerald-400/80" />}
              </div>
              <div className="mt-4 flex justify-center gap-2">
                {camOn ? <Button variant="secondary" onClick={stopCamera}><CameraOff className="h-4 w-4" /> Arrêter</Button> : <Button onClick={startCamera}><Camera className="h-4 w-4" /> Activer la caméra</Button>}
              </div>
              <form onSubmit={onManual} className="mt-4 flex gap-2">
                <input className="input" placeholder="…ou collez le contenu du QR code (lecteur externe)" value={manual} onChange={(e) => setManual(e.target.value)} aria-label="Contenu du QR code" />
                <Button type="submit" loading={busy}>Valider</Button>
              </form>
            </div>
          ) : (
            <form onSubmit={onManual} className="space-y-3">
              <label className="label" htmlFor="manual">{mode === 'matricule' ? 'Numéro matricule' : 'Code du badge (lecteur RFID / code-barres)'}</label>
              <input id="manual" ref={inputRef} autoFocus className="input py-3 font-mono text-lg" placeholder={mode === 'matricule' ? 'Ex. 1P-001/26-27' : 'Passez le badge sur le lecteur'} value={manual} onChange={(e) => setManual(e.target.value)} autoComplete="off" />
              <Button type="submit" className="w-full py-3" loading={busy}>Enregistrer le pointage</Button>
              <p className="text-xs text-slate-500">Les lecteurs de badges USB fonctionnent comme un clavier : le pointage est validé automatiquement à la touche Entrée.</p>
            </form>
          )}
          {error && <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">{error}</p>}
        </Card>

        <div className="space-y-4">
          {result ? (
            <div className={`rounded-2xl border-2 p-5 ${toneCls}`} role="status" aria-live="polite">
              <div className="flex items-center gap-4">
                {result.person ? <Avatar path={result.person.photo_path} name={result.person.name} size={72} /> : <Icon className="h-14 w-14" />}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xl font-bold"><Icon className="h-6 w-6 shrink-0" /> {result.result === 'check_in' ? (result.status === 'late' ? 'En retard' : 'Présent(e)') : result.result === 'check_out' ? 'Départ' : result.result === 'return' ? 'Retour' : 'Refusé'}</div>
                  {result.person && <div className="truncate text-lg font-semibold">{result.person.name}</div>}
                  {result.person?.unit && <div className="text-sm">{result.person.unit}{result.person.matricule ? ` · ${result.person.matricule}` : ''}</div>}
                </div>
              </div>
              <p className="mt-3 text-sm font-medium">{result.message}</p>
              {(result.check_in || result.check_out) && (
                <p className="mt-1 text-sm">Arrivée : {fmtTime(result.check_in, org.timezone)} · Départ : {fmtTime(result.check_out, org.timezone)}{result.schedule ? ` · ${result.schedule}` : ''}</p>
              )}
              <Button variant="secondary" className="mt-4" onClick={() => { setResult(null); lastRef.current = { value: '', at: 0 }; inputRef.current?.focus() }}><RotateCcw className="h-4 w-4" /> Nouveau scan</Button>
            </div>
          ) : (
            <Card className="text-center text-sm text-slate-500">Le résultat du pointage s'affichera ici.</Card>
          )}
          {history.length > 0 && (
            <Card>
              <h2 className="mb-2 font-semibold text-navy-900">Scans de cette session</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {history.map((h, i) => (
                  <li key={i} className="flex justify-between gap-2 py-1.5">
                    <span className="truncate">{h.person?.name ?? 'Inconnu'}</span>
                    <span className={h.ok ? 'text-emerald-600' : 'text-rose-600'}>{h.result === 'check_in' ? 'Arrivée' : h.result === 'check_out' ? 'Départ' : h.result === 'return' ? 'Retour' : 'Refusé'} · {h.at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
