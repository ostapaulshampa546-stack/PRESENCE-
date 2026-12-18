import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, CameraOff, CheckCircle2, AlertTriangle, XCircle, Hash, CreditCard, QrCode, RotateCcw, ScanLine, Usb, Bluetooth, Radio, MessageCircle, WifiOff, Wifi, CloudUpload, Trash2 } from 'lucide-react'
import { supabase, errorMessage } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Avatar, Button, Card, PageHeader, useToast } from '../components/ui'
import { fmtDate, fmtTime } from '../lib/format'
import { yearEnded } from '../lib/academicYear'
import { Link } from 'react-router-dom'
import { decodeReaderInput } from '../lib/reader'
import { enqueue, isNetworkError, loadQueue, lookupOffline, onQueueChange, refreshRoster, removeQueued, rosterInfo, syncQueue, type QueuedScan, type SyncedScan } from '../lib/offline'
import { parentMessage, waLink, waNumber, type ParentEvent } from '../lib/parents'

type ScanResult = {
  ok: boolean; result: string; message: string; status?: string; late_minutes?: number; check_in?: string; check_out?: string; schedule?: string
  person?: { id: string; name: string; matricule: string | null; photo_path: string | null; unit: string | null; parent_name?: string | null; parent_phone?: string | null; parent_token?: string | null }
}
type Mode = 'qr' | 'reader' | 'matricule' | 'badge'
type Method = 'qr' | 'matricule' | 'badge'
const MODE_KEY = 'sp-scan-mode'
const savedMode = (): Mode => { const m = localStorage.getItem(MODE_KEY); return m === 'reader' || m === 'matricule' || m === 'badge' ? m : 'qr' }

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
  const [mode, setMode] = useState<Mode>(savedMode)
  const [defaultMode, setDefaultMode] = useState(savedMode() === 'reader')
  const [focused, setFocused] = useState(() => document.hasFocus())
  const [lastCode, setLastCode] = useState<{ raw: string; value: string; fixed: boolean; at: Date } | null>(null)
  const bufRef = useRef<{ text: string; at: number }>({ text: '', at: 0 })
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
  const toast = useToast()
  const [online, setOnline] = useState(() => navigator.onLine)
  const [queue, setQueue] = useState<QueuedScan[]>(() => loadQueue(org.id))
  const [syncLog, setSyncLog] = useState<SyncedScan[]>([])
  const [syncing, setSyncing] = useState(false)
  const [roster, setRoster] = useState(() => rosterInfo(org.id))

  const runSync = useCallback(async () => {
    if (!navigator.onLine || !loadQueue(org.id).some((x) => !x.error)) return
    setSyncing(true)
    const r = await syncQueue(org.id)
    setSyncing(false)
    if (r.synced.length) {
      setSyncLog((l) => [...r.synced, ...l].slice(0, 20))
      const refused = r.synced.filter((x) => !x.ok).length
      toast(refused ? 'info' : 'success', `${r.synced.length} pointage(s) hors-ligne envoyé(s)${refused ? ` dont ${refused} refusé(s)` : ''}${r.remaining ? ` · ${r.remaining} en attente` : ''}`)
    }
  }, [org.id, toast])

  useEffect(() => {
    setQueue(loadQueue(org.id))
    const offQ = onQueueChange(() => setQueue(loadQueue(org.id)))
    const goOnline = () => { setOnline(true); runSync(); refreshRoster(org.id).then(() => setRoster(rosterInfo(org.id))) }
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    // Annuaire hors-ligne à jour + envoi de ce qui attend, puis nouvelle tentative régulière
    if (navigator.onLine) { refreshRoster(org.id).then(() => setRoster(rosterInfo(org.id))); runSync() }
    const t = setInterval(runSync, 20000)
    return () => { offQ(); window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); clearInterval(t) }
  }, [org.id, runSync])

  const submit = useCallback(async (value: string, method: Method, opts: { device?: string; fallbackMatricule?: boolean } = {}) => {
    const v = value.trim()
    if (!v || busyRef.current) return
    // Anti-rebond côté appareil : même code lu dans les 4 s = ignoré (le serveur contrôle aussi les doublons)
    if (lastRef.current.value === v && Date.now() - lastRef.current.at < 4000) return
    lastRef.current = { value: v, at: Date.now() }
    busyRef.current = true; setBusy(true); setError('')
    const scannedAt = new Date()
    // Identifiant unique du scan, même en ligne : si la réponse se perd, le renvoi n'est pas compté deux fois
    const clientId = crypto.randomUUID()
    const fallbackId = opts.fallbackMatricule ? crypto.randomUUID() : undefined
    const device = `${opts.device ? opts.device + ' · ' : ''}${navigator.userAgent}`.slice(0, 120)
    // Sans réseau : le scan est gardé sur l'appareil avec son heure réelle, puis envoyé automatiquement
    const recordOffline = async () => {
      const { person, method: m } = await lookupOffline(org.id, v, method, !!opts.fallbackMatricule)
      const key = person?.id ?? `${m}:${v.toUpperCase()}`
      const recent = loadQueue(org.id).find((x) => (x.personId ?? `${x.method}:${x.value.toUpperCase()}`) === key
        && scannedAt.getTime() - Date.parse(x.at) < org.min_scan_interval_minutes * 60000)
      const p = person ? { id: person.id, name: person.name, matricule: null, photo_path: null, unit: person.unit } : undefined
      let r: ScanResult
      if (yearEnded(org)) {
        // Hors-ligne aussi : après la fin de l'année, les cartes ont expiré
        r = { ok: false, result: 'expired', person: p, message: `Année ${org.academic_year ?? ''} terminée le ${fmtDate(org.academic_year_end)} : carte expirée.` }
      } else if (recent) {
        r = { ok: false, result: 'duplicate', person: p, message: `Double pointage refusé : déjà enregistré hors-ligne à ${fmtTime(recent.at, org.timezone)}` }
      } else {
        enqueue(org.id, { id: m === method ? clientId : fallbackId, value: v, method: m, device: device.slice(0, 100) + ' · hors-ligne', at: scannedAt.toISOString(), name: person?.name, personId: person?.id,
          fallbackId: m === 'badge' ? fallbackId : undefined })
        r = person
          ? { ok: true, result: 'queued', person: p, message: `Enregistré hors-ligne à ${fmtTime(scannedAt.toISOString(), org.timezone)} : envoi automatique dès le retour du réseau` }
          : { ok: false, result: 'queued', message: "Code absent de l'annuaire hors-ligne de cet appareil : gardé en attente, il sera vérifié au retour du réseau" }
      }
      busyRef.current = false; setBusy(false)
      setResult(r)
      setHistory((h) => [{ ...r, at: scannedAt }, ...h].slice(0, 10))
      beep(r.ok)
    }
    if (!navigator.onLine) return recordOffline()
    let { data, error } = await supabase.rpc('record_scan', { p_org: org.id, p_value: v, p_method: method, p_device: device, p_client_id: clientId })
    if (error && isNetworkError(error)) return recordOffline()
    // Lecteur externe : un code inconnu comme badge est essayé comme matricule (code-barres du matricule)
    if (!error && opts.fallbackMatricule && (data as unknown as ScanResult)?.result === 'unknown') {
      ({ data, error } = await supabase.rpc('record_scan', { p_org: org.id, p_value: v, p_method: 'matricule', p_device: device, p_client_id: fallbackId }))
      if (error && isNetworkError(error)) return recordOffline()
    }
    busyRef.current = false; setBusy(false)
    if (error) { setError(errorMessage(error)); beep(false); return }
    const r = data as unknown as ScanResult
    setResult(r)
    setHistory((h) => [{ ...r, at: new Date() }, ...h].slice(0, 10))
    beep(r.ok)
  }, [org])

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

  // Lecteur externe (USB ou sans fil) : il tape le code puis Entrée. On écoute tout le clavier
  // de la page, sans avoir à cliquer dans un champ.
  useEffect(() => {
    if (mode !== 'reader') return
    const onFocus = () => setFocused(true)
    const onBlur = () => setFocused(false)
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      if (e.metaKey || (e.ctrlKey && !e.altKey)) return // raccourcis clavier (AltGr = Ctrl+Alt reste accepté)
      const now = Date.now()
      if (now - bufRef.current.at > 1500) bufRef.current.text = '' // fragment abandonné
      bufRef.current.at = now
      if (e.key === 'Enter' || e.key === 'Tab') {
        const raw = bufRef.current.text
        bufRef.current.text = ''
        if (!raw) return
        e.preventDefault()
        const d = decodeReaderInput(raw)
        if (!d) return
        setLastCode({ raw, value: d.value, fixed: d.layoutFixed, at: new Date() })
        submit(d.value, d.method, { device: 'Lecteur externe', fallbackMatricule: d.method === 'badge' })
      } else if (e.key.length === 1) {
        bufRef.current.text += e.key
        if (e.key === ' ' || e.key === "'" || e.key === '/') e.preventDefault() // évite défilement / recherche rapide
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    setFocused(document.hasFocus())
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('focus', onFocus); window.removeEventListener('blur', onBlur) }
  }, [mode, submit])

  function chooseMode(m: Mode) {
    setMode(m)
    if (defaultMode) localStorage.setItem(MODE_KEY, m)
  }
  function toggleDefault(on: boolean) {
    setDefaultMode(on)
    if (on) localStorage.setItem(MODE_KEY, 'reader'); else localStorage.removeItem(MODE_KEY)
  }
  useEffect(() => { if (mode !== 'qr') { stopCamera(); setTimeout(() => inputRef.current?.focus(), 50) } }, [mode, stopCamera])
  // focus du mode lecteur : on retire le focus des boutons pour que la touche Entrée du lecteur ne les « clique » pas
  useEffect(() => { if (mode === 'reader') (document.activeElement as HTMLElement | null)?.blur() }, [mode])

  function onManual(e: FormEvent) {
    e.preventDefault()
    lastRef.current = { value: '', at: 0 } // la saisie manuelle n'est pas soumise à l'anti-rebond local
    submit(manual, mode === 'reader' ? 'qr' : mode)
    setManual('')
  }

  const tone = !result ? '' : result.result === 'queued' ? (result.ok ? 'blue' : 'amber') : result.ok ? (result.status === 'late' && result.result === 'check_in' ? 'amber' : 'green') : result.result === 'duplicate' || result.result === 'already_completed' ? 'amber' : 'red'
  const toneCls = { blue: 'bg-sky-50 border-sky-300 text-sky-800', green: 'bg-emerald-50 border-emerald-300 text-emerald-800', amber: 'bg-amber-50 border-amber-300 text-amber-800', red: 'bg-rose-50 border-rose-300 text-rose-800', '': '' }[tone]
  const Icon = tone === 'blue' ? WifiOff : tone === 'green' ? CheckCircle2 : tone === 'amber' ? AlertTriangle : XCircle

  return (
    <div>
      <PageHeader title="Scanner une carte" subtitle="Premier scan = arrivée, scan suivant = départ. Les doubles pointages sont bloqués automatiquement." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([['qr', QrCode, 'QR code'], ['reader', ScanLine, 'Lecteur'], ['matricule', Hash, 'Matricule'], ['badge', CreditCard, 'Badge']] as const).map(([m, I, l]) => (
              <button key={m} onClick={() => chooseMode(m)} aria-pressed={mode === m} title={m === 'reader' ? 'Lecteur QR externe, filaire USB ou sans fil' : undefined} className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold ${mode === m ? 'bg-electric-600 text-white' : 'bg-slate-100 text-slate-600'}`}><I className="h-4 w-4" />{l}</button>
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
          ) : mode === 'reader' ? (
            <ReaderPanel focused={focused} busy={busy} lastCode={lastCode} defaultMode={defaultMode} onDefault={toggleDefault} />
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
          <OfflinePanel online={online} queue={queue} syncing={syncing} syncLog={syncLog} roster={roster} timezone={org.timezone}
            onSync={runSync} onRemove={(id) => removeQueued(org.id, id)} />
          {result ? (
            <div className={`rounded-2xl border-2 p-5 ${toneCls}`} role="status" aria-live="polite">
              <div className="flex items-center gap-4">
                {result.person ? <Avatar path={result.person.photo_path} name={result.person.name} size={72} /> : <Icon className="h-14 w-14" />}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xl font-bold"><Icon className="h-6 w-6 shrink-0" /> {result.result === 'check_in' ? (result.status === 'late' ? 'En retard' : 'Présent(e)') : result.result === 'check_out' ? 'Départ' : result.result === 'return' ? 'Retour' : result.result === 'queued' ? 'Hors-ligne : en attente' : result.result === 'expired' || result.result === 'expired_card' ? 'Carte expirée' : 'Refusé'}</div>
                  {result.person && <div className="truncate text-lg font-semibold">{result.person.name}</div>}
                  {result.person?.unit && <div className="text-sm">{result.person.unit}{result.person.matricule ? ` · ${result.person.matricule}` : ''}</div>}
                </div>
              </div>
              <p className="mt-3 text-sm font-medium">{result.message}</p>
              {(result.check_in || result.check_out) && (
                <p className="mt-1 text-sm">Arrivée : {fmtTime(result.check_in, org.timezone)} · Départ : {fmtTime(result.check_out, org.timezone)}{result.schedule ? ` · ${result.schedule}` : ''}</p>
              )}
              {result.person && result.result !== 'queued' && !(result.result === 'duplicate' && !navigator.onLine) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link to={`/people/${result.person.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-2 text-sm font-semibold text-white hover:bg-navy-800">Ouvrir sa fiche de présence</Link>
                  <Link to={`/attendance?focus=${result.person.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-current/30 bg-white/70 px-3 py-2 text-sm font-semibold hover:bg-white">Voir dans le tableau</Link>
                  {(() => {
                    const pp = result.person
                    const number = waNumber(pp.parent_phone, org.country)
                    if (!result.ok || !number || !pp.parent_token) return null
                    const event: ParentEvent = result.result === 'check_out' ? { kind: 'departure', at: result.check_out }
                      : result.result === 'return' ? { kind: 'return', at: new Date().toISOString() }
                      : { kind: 'arrival', at: result.check_in, lateMinutes: result.status === 'late' ? result.late_minutes : 0 }
                    const text = parentMessage({ orgName: org.name, timezone: org.timezone, childName: pp.name, parentName: pp.parent_name, token: pp.parent_token }, event)
                    return <a href={waLink(number, text)} target="_blank" rel="noopener noreferrer" data-testid="wa-notify" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"><MessageCircle className="h-4 w-4" /> Prévenir le parent (WhatsApp)</a>
                  })()}
                </div>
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
                    <span className={h.result === 'queued' ? 'text-sky-700' : h.ok ? 'text-emerald-600' : 'text-rose-600'}>{h.result === 'check_in' ? 'Arrivée' : h.result === 'check_out' ? 'Départ' : h.result === 'return' ? 'Retour' : h.result === 'queued' ? 'En attente (hors-ligne)' : h.result === 'duplicate' ? 'Doublon' : h.result === 'expired' || h.result === 'expired_card' ? 'Carte expirée' : 'Refusé'} · {fmtTime(h.at.toISOString(), org.timezone)}</span>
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

function ReaderPanel({ focused, busy, lastCode, defaultMode, onDefault }: {
  focused: boolean; busy: boolean; lastCode: { raw: string; value: string; fixed: boolean; at: Date } | null; defaultMode: boolean; onDefault: (on: boolean) => void
}) {
  return (
    <div className="space-y-4">
      <div role="status" aria-label="État du lecteur" onClick={() => window.focus()}
        className={`flex items-center gap-3 rounded-2xl border-2 p-4 ${focused ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'cursor-pointer border-amber-300 bg-amber-50 text-amber-800'}`}>
        <span className="relative flex h-3.5 w-3.5 shrink-0">
          {focused && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
          <span className={`relative inline-flex h-3.5 w-3.5 rounded-full ${focused ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        </span>
        <div>
          <div className="font-semibold">{busy ? 'Enregistrement…' : focused ? 'Prêt : scannez une carte avec le lecteur' : 'En pause : cliquez ici pour réactiver la réception'}</div>
          <div className="text-xs opacity-80">{focused ? 'Aucun clic nécessaire : chaque code lu est enregistré automatiquement.' : "La page doit être au premier plan pour recevoir les codes du lecteur."}</div>
        </div>
      </div>

      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <div className="text-xs font-semibold uppercase text-slate-500">Dernier code reçu</div>
        {lastCode ? (
          <div className="mt-1">
            <span className="break-all font-mono text-navy-900" data-testid="reader-last">{lastCode.value.startsWith('SP1:') ? `QR SMART PRESENCE (…${lastCode.value.slice(-6)})` : lastCode.value}</span>
            <span className="ml-2 text-xs text-slate-500">à {lastCode.at.toLocaleTimeString('fr-FR')}</span>
            {lastCode.fixed && <p className="mt-1 text-xs text-amber-700">Code corrigé automatiquement : le lecteur est réglé en clavier QWERTY alors que l'ordinateur est en AZERTY. Pour éviter la correction, réglez le lecteur sur « clavier français » (voir sa notice).</p>}
          </div>
        ) : <p className="mt-1 text-slate-500">Rien pour l'instant. Scannez une carte pour tester le lecteur.</p>}
      </div>

      <details className="rounded-xl border border-slate-200 p-3 text-sm text-slate-700" open={!lastCode}>
        <summary className="cursor-pointer font-semibold text-navy-900">Brancher un lecteur QR (filaire ou sans fil)</summary>
        <ul className="mt-3 space-y-3">
          <li className="flex gap-3"><Usb className="mt-0.5 h-5 w-5 shrink-0 text-electric-600" /><span><b>Filaire USB</b> : branchez le lecteur sur l'ordinateur ou la tablette (adaptateur USB-C / OTG pour un téléphone). Aucun pilote à installer.</span></li>
          <li className="flex gap-3"><Radio className="mt-0.5 h-5 w-5 shrink-0 text-electric-600" /><span><b>Sans fil 2,4 GHz</b> : branchez le petit récepteur USB (dongle) fourni, puis allumez le lecteur. Il est appairé d'usine ; sinon, scannez le code « appairage » de sa notice.</span></li>
          <li className="flex gap-3"><Bluetooth className="mt-0.5 h-5 w-5 shrink-0 text-electric-600" /><span><b>Bluetooth</b> : mettez le lecteur en mode <b>HID / clavier</b> (code à scanner dans sa notice), puis appairez-le dans les réglages Bluetooth de l'appareil, comme un clavier.</span></li>
        </ul>
        <p className="mt-3 font-semibold text-navy-900">Réglages conseillés du lecteur</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-slate-600">
          <li>Suffixe : <b>Entrée</b> (CR), réglage d'usine de la plupart des lecteurs.</li>
          <li>Langue du clavier : <b>français (AZERTY)</b> si l'ordinateur est en français. Sinon SMART PRESENCE corrige automatiquement les cartes QR.</li>
          <li>Codes lus : QR code (cartes SMART PRESENCE), et si besoin code-barres du matricule ou badge.</li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">Compatible avec tout lecteur qui fonctionne « comme un clavier » : USB, dongle sans fil, Bluetooth HID. Les lecteurs en mode « port série / COM » ne sont pas pris en charge : passez-les en mode clavier.</p>
      </details>

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={defaultMode} onChange={(e) => onDefault(e.target.checked)} />
        Ouvrir directement le mode « Lecteur » sur cet appareil (poste d'accueil)
      </label>
    </div>
  )
}

function OfflinePanel({ online, queue, syncing, syncLog, roster, timezone, onSync, onRemove }: {
  online: boolean; queue: QueuedScan[]; syncing: boolean; syncLog: SyncedScan[]; roster: { count: number; updatedAt: string } | null
  timezone: string; onSync: () => void; onRemove: (id: string) => void
}) {
  const pending = queue.filter((x) => !x.error)
  const failed = queue.filter((x) => x.error)
  return (
    <section aria-label="Mode hors-ligne" data-testid="offline-panel" className={`rounded-2xl border p-4 text-sm ${online ? 'border-slate-200 bg-white' : 'border-sky-300 bg-sky-50'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          {online ? <><Wifi className="h-4 w-4 text-emerald-600" /> <span className="text-navy-900">En ligne</span></> : <><WifiOff className="h-4 w-4 text-sky-700" /> <span className="text-sky-800">Hors-ligne : le scanner continue de fonctionner</span></>}
        </div>
        {pending.length > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800" data-testid="pending-count">{pending.length} en attente d'envoi</span>}
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {roster ? `Annuaire hors-ligne : ${roster.count} membre(s), mis à jour à ${fmtTime(roster.updatedAt, timezone)}.` : "Annuaire hors-ligne pas encore téléchargé (ouvrez cette page une fois avec du réseau)."}
        {' '}Sans réseau, chaque scan est gardé sur cet appareil avec son heure exacte et envoyé automatiquement au retour de la connexion.
      </p>
      {pending.length > 0 && (
        <div className="mt-3">
          <ul className="max-h-40 space-y-1 overflow-auto" aria-label="Pointages en attente">
            {pending.map((x) => <li key={x.id} className="flex justify-between gap-2 rounded bg-white/70 px-2 py-1"><span className="truncate">{x.name ?? x.value}</span><span className="shrink-0 text-slate-500">{fmtTime(x.at, timezone)}</span></li>)}
          </ul>
          <Button variant="secondary" className="mt-2 w-full" onClick={onSync} loading={syncing} disabled={!online}><CloudUpload className="h-4 w-4" /> Synchroniser maintenant</Button>
        </div>
      )}
      {failed.length > 0 && (
        <ul className="mt-3 space-y-1" aria-label="Pointages refusés">
          {failed.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-2 rounded bg-rose-50 px-2 py-1 text-rose-800">
              <span><b>{x.name ?? x.value}</b> ({fmtTime(x.at, timezone)}) : {x.error}</span>
              <button onClick={() => onRemove(x.id)} className="shrink-0 rounded p-1 hover:bg-rose-100" aria-label={`Retirer le pointage de ${x.name ?? x.value}`}><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {syncLog.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-slate-600">Derniers envois ({syncLog.length})</summary>
          <ul className="mt-1 space-y-1 text-xs" aria-label="Pointages envoyés">
            {syncLog.map((x) => <li key={x.id} className={x.ok ? 'text-emerald-700' : 'text-amber-700'}>{fmtTime(x.at, timezone)} · {x.name ?? 'Code inconnu'} : {x.message}</li>)}
          </ul>
        </details>
      )}
    </section>
  )
}
