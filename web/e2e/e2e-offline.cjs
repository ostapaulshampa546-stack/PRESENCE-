// Tests de bout en bout du mode hors-ligne du scanner, sur la version de production (service worker actif).
// Prérequis : `supabase start`, `npm run build` puis `npx vite preview --port 4173 --strictPort`, psql dans le PATH.
// Lancement : node web/e2e/e2e-offline.cjs
const { chromium } = require('playwright')
const { execSync } = require('child_process')
const path = require('path')
const SHOTS = path.join(__dirname, '..', '..', 'docs', 'screenshots')

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173'
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const PWD = 'Motdepasse2026'
const stamp = Date.now()
const ORG = `École Hors-Ligne ${String(stamp).slice(-5)}`
const sql = (q) => execSync(`psql "${DB}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim()
const errors = []
let expectedHttp = 0
let step = 0
const ok = (m) => console.log(`✔ ${++step}. ${m}`)
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  global.__page = page
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
  page.on('console', (m) => {
    if (m.type() !== 'error' || /Failed to fetch|ERR_INTERNET_DISCONNECTED|ERR_FAILED|net::/.test(m.text())) return
    if (/status of 400/.test(m.text())) { expectedHttp++; return } // refus contrôlé du scan de plus de 72 h (étape 6)
    errors.push(`[console] ${m.text()}`)
  })

  // --- Mise en place : compte, établissement, 3 élèves
  const ADMIN = `offline${stamp}@ecole.test`
  await page.goto(BASE + '/signup')
  await page.getByLabel('Nom complet').fill('Olivier Offline')
  await page.getByLabel('Adresse e-mail').fill(ADMIN)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PWD)
  await page.getByLabel('Confirmer le mot de passe').fill(PWD)
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await page.waitForURL('**/onboarding')
  await page.getByPlaceholder('Ex. École Sainte Marie').fill(ORG)
  await page.getByRole('button', { name: "Enregistrer l'établissement" }).click()
  await page.waitForURL('**/structure')
  const orgId = sql(`select org_id from memberships m join auth.users u on u.id = m.user_id where u.email = '${ADMIN}'`)
  sql(`update organizations set working_days = '{1,2,3,4,5,6,7}', min_scan_interval_minutes = 5 where id = '${orgId}'`)
  sql(`insert into people (org_id, kind, last_name, first_name, matricule, badge_code) values
    ('${orgId}', 'pupil', 'Ngoma', 'Paul', 'OFF-001-${stamp}', null),
    ('${orgId}', 'pupil', 'Lukusa', 'Marie', 'OFF-002-${stamp}', 'BADGE-${stamp}'),
    ('${orgId}', 'pupil', 'Tshimanga', 'Joseph', 'OFF-003-${stamp}', null)`)
  const pid = (last) => sql(`select id from people where org_id = '${orgId}' and last_name = '${last}'`)
  const [p1, p2, p3] = [pid('Ngoma'), pid('Lukusa'), pid('Tshimanga')]

  // --- 1. En ligne : service worker installé, application et annuaire mis en cache
  await page.goto(BASE + '/scan')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.waitForFunction(async () => {
    if (!navigator.serviceWorker.controller) return false
    const c = await caches.open('sp-app-v1')
    const keys = (await c.keys()).map((r) => new URL(r.url).pathname)
    return keys.includes('/index.html') && keys.some((k) => /\/assets\/scanner-.*\.js$/.test(k))
  }, null, { timeout: 20000 })
  await page.getByText('Annuaire hors-ligne : 3 membre(s)').waitFor()
  await page.getByText('En ligne', { exact: true }).waitFor()
  ok("en ligne : service worker actif, application (y compris le module caméra) et annuaire de 3 membres gardés sur l'appareil")

  // --- 2. Coupure du réseau : scans gardés sur l'appareil
  await ctx.setOffline(true)
  await page.getByText('Pas de connexion internet.').waitFor()
  await page.getByText('Hors-ligne : le scanner continue de fonctionner').waitFor()
  await page.getByRole('button', { name: 'Matricule' }).click()
  const t1 = Date.now()
  await page.locator('#manual').fill(`OFF-001-${stamp}`)
  await page.keyboard.press('Enter')
  await page.getByText('Hors-ligne : en attente').waitFor()
  await page.getByRole('status').getByText('Ngoma Paul').waitFor()
  await page.getByTestId('pending-count').getByText('1 en attente').waitFor()
  await page.locator('#manual').fill(`off-001-${stamp}`)
  await page.keyboard.press('Enter')
  await page.getByText(/déjà enregistré hors-ligne à \d\d:\d\d/).waitFor()
  await page.locator('#manual').fill('INCONNU-999')
  await page.keyboard.press('Enter')
  await page.getByText("Code absent de l'annuaire hors-ligne").waitFor()
  await page.getByTestId('pending-count').getByText('2 en attente').waitFor()
  assert(sql(`select count(*) from attendance where person_id = '${p1}'`) === '0', 'rien ne doit être envoyé sans réseau')
  await page.screenshot({ path: path.join(SHOTS, '16-scanner-hors-ligne.png') })
  ok('hors-ligne : scan gardé avec le nom de l\'élève, double scan bloqué localement, code inconnu mis en attente, rien envoyé au serveur')

  // --- 3. Rechargement de la page sans réseau, avec un jeton de connexion expiré
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.+-auth-token$/.test(x))
    const v = JSON.parse(localStorage.getItem(k))
    v.expires_at = Math.floor(Date.now() / 1000) - 120
    localStorage.setItem(k, JSON.stringify(v))
  })
  await page.reload()
  await page.getByRole('heading', { name: 'Scanner une carte' }).waitFor({ timeout: 15000 })
  await page.getByTestId('pending-count').getByText('2 en attente').waitFor()
  await page.getByRole('button', { name: 'Badge' }).click()
  await page.locator('#manual').fill(`BADGE-${stamp}`)
  await page.keyboard.press('Enter')
  await page.getByRole('status').getByText('Lukusa Marie').waitFor()
  await page.getByTestId('pending-count').getByText('3 en attente').waitFor()
  ok("hors-ligne : l'application se rouvre sans réseau (session expirée gardée), file d'attente conservée, badge reconnu par l'annuaire local")

  // --- 4. Retour du réseau : envoi automatique, à l'heure réelle des scans
  await page.waitForTimeout(4000) // l'envoi a lieu plusieurs secondes après les scans
  const tSync = Date.now()
  await ctx.setOffline(false)
  await page.getByText(/3 pointage\(s\) hors-ligne envoyé\(s\) dont 1 refusé/).waitFor({ timeout: 20000 })
  await page.getByTestId('pending-count').waitFor({ state: 'detached' })
  await page.getByText('En ligne', { exact: true }).waitFor()
  const checkIn = Number(sql(`select extract(epoch from check_in) * 1000 from attendance where person_id = '${p1}'`))
  assert(Math.abs(checkIn - t1) < 3000 && tSync - checkIn > 3500, `heure d'arrivée = heure du scan attendue (écart ${checkIn - t1} ms)`)
  assert(sql(`select count(*) from attendance where person_id in ('${p1}', '${p2}') and check_in is not null`) === '2', 'arrivées non enregistrées')
  assert(sql(`select count(*) from scan_events where org_id = '${orgId}' and offline and client_id is not null`) === '3', 'journal hors-ligne incomplet')
  assert(sql(`select count(*) from scan_events where org_id = '${orgId}' and result = 'unknown'`) === '1', 'code inconnu non journalisé')
  ok("retour du réseau : 3 scans envoyés automatiquement (dont l'inconnu, refusé), arrivées enregistrées à l'heure réelle du scan et non à l'heure d'envoi, marquées « hors-ligne » dans le journal")

  // --- 5. Réponse perdue (le serveur a enregistré, l'appareil ne l'a pas su) : pas de double comptage
  await page.route('**/rest/v1/rpc/record_scan', async (route) => { await route.fetch(); await route.abort('internetdisconnected') }, { times: 1 })
  await page.getByRole('button', { name: 'Matricule' }).click()
  await page.locator('#manual').fill(`OFF-003-${stamp}`)
  await page.keyboard.press('Enter')
  await page.getByText('Hors-ligne : en attente').waitFor()
  await page.getByTestId('pending-count').getByText('1 en attente').waitFor()
  assert(sql(`select count(*) from attendance where person_id = '${p3}'`) === '1', 'le serveur aurait dû enregistrer le scan')
  await page.getByRole('button', { name: 'Synchroniser maintenant' }).click()
  await page.getByTestId('pending-count').waitFor({ state: 'detached' })
  await page.getByText('Derniers envois').click()
  await page.getByText('Pointage hors-ligne déjà synchronisé').waitFor()
  assert(sql(`select count(*) from attendance where person_id = '${p3}'`) === '1', 'double ligne de présence')
  assert(sql(`select count(*) from scan_events where person_id = '${p3}'`) === '1', 'double scan journalisé')
  ok('réponse perdue en cours de route : le scan renvoyé est reconnu par son identifiant, aucun double comptage')

  // --- 6. Scan trop ancien (plus de 72 h) : refusé par le serveur, signalé, retirable
  await page.evaluate(([org, mat]) => {
    const k = `sp.offline.queue.${org}`
    const q = JSON.parse(localStorage.getItem(k) || '[]')
    q.push({ id: crypto.randomUUID(), value: mat, method: 'matricule', device: 'test', at: new Date(Date.now() - 4 * 86400000).toISOString(), name: 'Ngoma Paul', personId: 'x' })
    localStorage.setItem(k, JSON.stringify(q))
    window.dispatchEvent(new CustomEvent('sp-offline-queue'))
  }, [orgId, `OFF-001-${stamp}`])
  await page.getByRole('button', { name: 'Synchroniser maintenant' }).click()
  const refused = page.getByRole('list', { name: 'Pointages refusés' })
  await refused.getByText(/plus de 72 h/).waitFor()
  await refused.getByRole('button', { name: 'Retirer le pointage de Ngoma Paul' }).click()
  await refused.waitFor({ state: 'detached' })
  assert(sql(`select count(*) from attendance where person_id = '${p1}'`) === '1', 'scan antidaté enregistré')
  ok('scan de plus de 72 h refusé par le serveur (anti-antidatage), signalé à l\'utilisateur puis retiré')

  await browser.close()
  assert(expectedHttp === 1, `une seule erreur HTTP attendue (refus de l'étape 6), reçu ${expectedHttp}`)
  console.log(errors.length ? '\nERREURS NAVIGATEUR :\n' + errors.join('\n') : '\nAucune erreur JavaScript dans le navigateur.')
  if (errors.length) process.exit(1)
})().catch(async (e) => { console.error('ÉCHEC :', e.message); try { await global.__page.screenshot({ path: require('path').join(require('os').tmpdir(), 'sp-offline-fail.png') }); console.error('URL', global.__page.url(), (await global.__page.locator('body').innerText()).slice(0, 500)) } catch (x) { console.error(x.message) } console.error(errors.join('\n')); process.exit(1) })
