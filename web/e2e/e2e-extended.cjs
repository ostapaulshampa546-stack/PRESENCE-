// Tests de bout en bout complémentaires de SMART PRESENCE.
// Couvre : gestion des membres, structure, horaires, régénération de QR, corrections manuelles,
// refus de demande, pièce jointe, exports, impression, temps réel, scans simultanés,
// réinitialisation du mot de passe (e-mail via Mailpit), changement d'organisation,
// super administration (abonnement payé directement), université et congés en entreprise.
// Prérequis : `supabase start` (avec Mailpit), `npm run dev` (port 5173), psql dans le PATH.
// Lancement : node web/e2e/e2e-extended.cjs
const { chromium } = require('playwright')
const { execSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const SHOTS = path.join(__dirname, '..', '..', 'docs', 'screenshots')

const BASE = 'http://127.0.0.1:5173'
const API = 'http://127.0.0.1:54321'
const MAILPIT = 'http://127.0.0.1:54324'
const KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const PWD = 'Motdepasse2026'
const stamp = Date.now()
const ORG = `Complexe Scolaire Lumière ${String(stamp).slice(-5)}`
const sql = (q) => execSync(`psql "${DB}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim()
const errors = []
let step = 0
const ok = (m) => console.log(`✔ ${++step}. ${m}`)
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }
const tmp = (name) => path.join(os.tmpdir(), `sp-e2e-${stamp}-${name}`)

// Petit PDF valide pour les justificatifs
const PDF = tmp('justificatif.pdf')
fs.writeFileSync(PDF, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1, acceptDownloads: true, ...opts })
  const page = await ctx.newPage()
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
  // Confirmations acceptées automatiquement ; les invites (motif de refus) reçoivent un texte
  page.on('dialog', (d) => d.type() === 'prompt' ? d.accept('Absence non justifiée par un document') : d.accept())
  return { ctx, page }
}
async function signup(page, name, email) {
  await page.goto(BASE + '/signup')
  await page.getByLabel('Nom complet').fill(name)
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PWD)
  await page.getByLabel('Confirmer le mot de passe').fill(PWD)
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
}
async function createOrg(page, typeLabel, name, { saturday = false, location = false } = {}) {
  await page.waitForURL('**/onboarding')
  if (typeLabel) await page.getByRole('button', { name: typeLabel }).click()
  await page.getByPlaceholder('Ex. École Sainte Marie').fill(name)
  if (location) {
    // 26 provinces de la RDC ; la province propose son chef-lieu et règle le fuseau (est : UTC+2, ouest : UTC+1)
    const prov = page.getByLabel('Province')
    assert((await prov.locator('option').count()) === 27, '26 provinces attendues')
    await prov.selectOption('Nord-Kivu')
    assert(await page.getByLabel('Ville / localité').inputValue() === 'Goma', 'chef-lieu non proposé')
    assert(await page.getByLabel('Fuseau horaire').inputValue() === 'Africa/Lubumbashi', 'fuseau de l\'est non appliqué')
    await prov.selectOption('Kongo-Central')
    assert(await page.getByLabel('Ville / localité').inputValue() === 'Matadi', 'chef-lieu non mis à jour')
    assert(await page.getByLabel('Fuseau horaire').inputValue() === 'Africa/Kinshasa', 'fuseau de l\'ouest non appliqué')
    await page.getByLabel('Ville / localité').fill('Boma')
  }
  if (saturday) await page.getByRole('checkbox', { name: 'Ouvert le samedi' }).click()
  await page.getByRole('button', { name: "Enregistrer l'établissement" }).click()
  await page.waitForURL('**/structure')
}
async function login(email, password = PWD) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
  const j = await r.json()
  assert(j.access_token, 'connexion API impossible pour ' + email)
  return j.access_token
}
async function rpc(token, fn, args) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  return { status: r.status, body: await r.json() }
}
const modal = (page) => page.getByRole('dialog')
const imagesLoadedOrQuiet = (page) => page.waitForTimeout(800)
async function addPerson(page, { last, first, unitLabel, unitField = /^Classe \*/, kind }) {
  await page.getByRole('button', { name: 'Nouveau' }).click()
  const d = modal(page)
  if (kind) await d.getByLabel(/^Type \*/).selectOption({ label: kind })
  await d.getByLabel(/^Nom \*/).fill(last)
  await d.getByLabel(/^Prénom \*/).fill(first)
  if (unitLabel) await d.getByLabel(unitField).selectOption({ label: unitLabel })
  await d.getByRole('button', { name: /Enregistrer/ }).click()
  await d.waitFor({ state: 'detached' })
}
const kinshasaNow = (offsetMin = 0) => sql(`select to_char((now() at time zone 'Africa/Kinshasa') + interval '${offsetMin} minutes', 'HH24:MI')`)

;(async () => {
  const browser = await chromium.launch()
  const ADMIN = `admin${stamp}@ecole.test`
  const { page } = await newPage(browser)
  await signup(page, 'Awa Admin', ADMIN)
  await createOrg(page, null, ORG)
  const orgId = sql(`select org_id from memberships m join auth.users u on u.id=m.user_id where u.email='${ADMIN}'`)

  // =====================================================================
  // 1. Structure : création, modification, suppression
  // =====================================================================
  for (const [name, code] of [['3ème Primaire', '3P'], ['Classe à supprimer', 'DEL']]) {
    await page.getByRole('button', { name: /Ajouter : classe/ }).click()
    await modal(page).getByPlaceholder('Ex. 1ère Primaire A').fill(name)
    await modal(page).locator('input.font-mono').fill(code)
    await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
    await modal(page).waitFor({ state: 'detached' })
  }
  await page.locator('div.rounded-2xl', { hasText: '3ème Primaire' }).getByLabel('Modifier').click()
  await modal(page).getByPlaceholder('Ex. 1ère Primaire A').fill('3ème Primaire A')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByText('3ème Primaire A').waitFor()
  await page.locator('div.rounded-2xl', { hasText: 'Classe à supprimer' }).getByLabel('Supprimer').click()
  await page.getByText('Unité supprimée').waitFor()
  assert(sql(`select string_agg(name, ',') from units where org_id='${orgId}'`) === '3ème Primaire A', 'structure inattendue')
  ok('structure : classe créée, renommée, autre classe supprimée')

  // Code de classe invalide refusé
  await page.getByRole('button', { name: /Ajouter : classe/ }).click()
  await modal(page).getByPlaceholder('Ex. 1ère Primaire A').fill('Invalide')
  await modal(page).locator('input.font-mono').fill('A B!')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).getByText('Code : lettres, chiffres et tirets').waitFor()
  await modal(page).getByLabel('Fermer').click()
  ok('structure : code invalide refusé par la validation')

  // =====================================================================
  // 2. Horaires depuis l'interface
  // =====================================================================
  await page.goto(BASE + '/schedules')
  await page.getByRole('button', { name: 'Nouvel horaire' }).click()
  let d = modal(page)
  await d.getByPlaceholder('Ex. Horaire du matin').fill('Cours du jour')
  await d.getByLabel("S'applique à").selectOption({ label: '3ème Primaire A (Classe)' })
  for (const day of ['Sam', 'Dim']) await d.getByRole('button', { name: day, exact: true }).click()
  // Heure de fin avant le début -> refusé
  await d.getByLabel('Début *').fill('10:00')
  await d.getByLabel('Fin *').fill('09:00')
  await d.getByRole('button', { name: 'Enregistrer' }).click()
  await d.getByText("L'heure de fin doit être après").waitFor()
  await d.getByLabel('Début *').fill(kinshasaNow(-30))
  await d.getByLabel('Fin *').fill('23:59')
  await d.getByLabel('Tolérance (min)').fill('10')
  await d.getByRole('button', { name: 'Enregistrer' }).click()
  await d.waitFor({ state: 'detached' })
  await page.getByText('Cours du jour').waitFor()
  assert(sql(`select weekdays::text || '|' || late_tolerance_minutes from schedules where org_id='${orgId}'`) === '{1,2,3,4,5,6,7}|10', 'horaire mal enregistré')
  // Modification puis seconde création / suppression
  await page.getByLabel('Modifier').first().click()
  await modal(page).getByLabel('Tolérance (min)').fill('5')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).waitFor({ state: 'detached' })
  assert(sql(`select late_tolerance_minutes from schedules where org_id='${orgId}'`) === '5', 'modification non enregistrée')
  await page.getByRole('button', { name: 'Nouvel horaire' }).click()
  await modal(page).getByPlaceholder('Ex. Horaire du matin').fill('Horaire temporaire')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).waitFor({ state: 'detached' })
  await page.locator('div.rounded-2xl', { hasText: 'Horaire temporaire' }).getByLabel('Supprimer').click()
  await page.getByText('Horaire temporaire').waitFor({ state: 'detached' })
  assert(sql(`select count(*) from schedules where org_id='${orgId}'`) === '1', 'suppression d\'horaire échouée')
  ok('horaires : création (7 jours, tolérance), validation des heures, modification, suppression')

  // =====================================================================
  // 3. Membres : création, modification, archivage, réactivation, suppression
  // =====================================================================
  await page.goto(BASE + '/people')
  for (const [last, first] of [['Ilunga', 'Patrick'], ['Kasongo', 'Ruth'], ['Mukendi', 'Joël'], ['Nsimba', 'Aline']]) {
    await addPerson(page, { last, first, unitLabel: '3ème Primaire A (Classe)' })
  }
  await page.getByText('Nsimba Aline').waitFor()
  // Modification
  await page.locator('tr', { hasText: 'Kasongo Ruth' }).getByTitle('Modifier').click()
  await modal(page).getByLabel(/^Prénom \*/).fill('Ruth-Esther')
  await modal(page).getByLabel(/^E-mail/).fill('pas-un-email')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).getByText('E-mail invalide').waitFor()
  await modal(page).getByLabel(/^E-mail/).fill('ruth@parents.test')
  // Domicile : province de la RDC, ville proposée (chef-lieu), adresse
  await modal(page).getByLabel('Province (domicile)').selectOption('Kasaï-Oriental')
  assert(await modal(page).getByLabel('Ville / localité (domicile)').inputValue() === 'Mbuji-Mayi', 'chef-lieu non proposé pour l\'élève')
  await modal(page).getByLabel(/^Adresse/).fill('Q. Bonzola, av. Kalala 7')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).waitFor({ state: 'detached' })
  await page.getByText('Kasongo Ruth-Esther').waitFor()
  ok('membres : 4 élèves créés ; modification avec validation de l\'e-mail')

  // Matricule en double refusé
  await page.getByRole('button', { name: 'Générer les matricules' }).click()
  await page.getByText('4 matricule(s) générés').waitFor()
  await page.locator('tr', { hasText: 'Nsimba Aline' }).getByTitle('Modifier').click()
  await modal(page).getByLabel(/^Matricule/).fill(sql(`select matricule from people where org_id='${orgId}' and last_name='Ilunga'`))
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).getByText('Ce matricule est déjà utilisé').waitFor()
  await modal(page).getByLabel('Fermer').click()
  ok('membres : matricule en double refusé avec un message clair')

  // Archivage -> le membre archivé ne peut plus pointer
  await page.locator('tr', { hasText: 'Mukendi Joël' }).getByTitle('Archiver').click()
  await page.getByText('Membre archivé').waitFor()
  const adminTok = await login(ADMIN)
  const mukendiToken = sql(`select qr_token from people where org_id='${orgId}' and last_name='Mukendi'`)
  let r = await rpc(adminTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + mukendiToken, p_method: 'qr' })
  assert(r.body.result === 'inactive', 'un membre archivé a pu pointer : ' + JSON.stringify(r.body))
  await page.getByLabel('Archivés').check()
  await page.locator('tr', { hasText: 'Mukendi Joël' }).getByTitle('Réactiver').click()
  await page.getByText('Membre réactivé').waitFor()
  await page.getByLabel('Archivés').uncheck()
  await page.getByText('Mukendi Joël').waitFor()
  ok('membres : archivage (pointage refusé « inactif ») puis réactivation')

  // Suppression définitive (uniquement après archivage)
  await page.locator('tr', { hasText: 'Nsimba Aline' }).getByTitle('Archiver').click()
  await page.getByText('Membre archivé').waitFor()
  await page.getByLabel('Archivés').check()
  await page.locator('tr', { hasText: 'Nsimba Aline' }).getByTitle('Supprimer').click()
  await page.getByText('Membre supprimé').waitFor()
  assert(sql(`select count(*) from people where org_id='${orgId}' and last_name='Nsimba'`) === '0', 'suppression échouée')
  await page.getByLabel('Archivés').uncheck()
  ok('membres : suppression définitive après archivage')

  // =====================================================================
  // 4. Export Excel des membres
  // =====================================================================
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter Excel' }).click()])
  const csv = fs.readFileSync(await dl.path(), 'utf8')
  assert(csv.charCodeAt(0) === 0xfeff, 'BOM UTF-8 absent (accents mal affichés dans Excel)')
  const lines = csv.slice(1).split('\r\n')
  assert(lines[0].startsWith('N°;Nom;Postnom;Prénom'), 'en-tête CSV inattendu : ' + lines[0])
  assert(lines.length === 4 && csv.includes('Kasongo;;Ruth-Esther') && csv.includes('3ème Primaire A'), 'contenu CSV inattendu')
  assert(/^membres-.+\.csv$/.test(dl.suggestedFilename()), 'nom de fichier inattendu : ' + dl.suggestedFilename())
  assert(lines[0].includes('Unité;Province;Ville / commune;Adresse') && csv.includes('Kasaï-Oriental;Mbuji-Mayi;Q. Bonzola, av. Kalala 7'), 'domicile absent de l\'export')
  assert(sql(`select province || '|' || city || '|' || address from people where org_id='${orgId}' and last_name='Kasongo'`) === 'Kasaï-Oriental|Mbuji-Mayi|Q. Bonzola, av. Kalala 7', 'domicile non enregistré')
  await page.locator('tr', { hasText: 'Kasongo Ruth-Esther' }).getByTestId('person-place').getByText('Mbuji-Mayi, Kasaï-Oriental').waitFor()
  await page.getByLabel('Province de domicile').selectOption('Kasaï-Oriental')
  assert(await page.locator('tbody tr').count() === 1, 'filtre par province incorrect')
  await page.getByLabel('Province de domicile').selectOption('')
  await page.getByRole('link', { name: 'Kasongo Ruth-Esther' }).click()
  await page.getByTestId('person-home').getByText('Domicile : Q. Bonzola, av. Kalala 7 — Mbuji-Mayi, Kasaï-Oriental').waitFor()
  await page.goto(BASE + '/people')
  await page.getByText('Kasongo Ruth-Esther').waitFor()
  ok(`export Excel des membres : ${dl.suggestedFilename()} (${lines.length - 1} lignes, accents et séparateur « ; » corrects) ; domicile (province, ville, adresse) affiché, filtrable et exporté`)

  // =====================================================================
  // 5. Scan avec horaire + régénération du QR (carte perdue)
  // =====================================================================
  const oldToken = sql(`select qr_token from people where org_id='${orgId}' and last_name='Ilunga'`)
  await page.goto(BASE + '/cards?person=' + sql(`select id from people where org_id='${orgId}' and last_name='Ilunga'`))
  await page.getByText('Carte perdue : régénérer le QR').click()
  await page.getByText('Nouveau QR code généré').waitFor()
  const newToken = sql(`select qr_token from people where org_id='${orgId}' and last_name='Ilunga'`)
  assert(newToken !== oldToken && newToken.length === 64, 'jeton non régénéré')
  await page.goto(BASE + '/scan')
  await page.getByLabel('Contenu du QR code').fill('SP1:' + oldToken)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Carte ou identifiant inconnu').waitFor()
  await page.getByLabel('Contenu du QR code').fill('SP1:' + newToken)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText(/Arrivée enregistrée \(retard de (29|30|31) min\)/).waitFor()
  await page.getByText('Cours du jour').waitFor()
  ok('carte perdue : ancien QR refusé, nouveau QR accepté ; retard calculé selon l\'horaire « Cours du jour » (~30 min)')

  // Badge depuis l'interface
  sql(`update people set badge_code='RFID-0042' where org_id='${orgId}' and last_name='Mukendi'`)
  await page.getByRole('button', { name: 'Badge' }).click()
  await page.locator('#manual').fill('RFID-0042')
  await page.keyboard.press('Enter')
  await page.getByText('Mukendi Joël').first().waitFor()
  ok('pointage par badge (saisie type lecteur USB + Entrée)')

  // =====================================================================
  // 6. Scans simultanés (10 appareils en même temps, même carte)
  // =====================================================================
  const kasongoToken = sql(`select qr_token from people where org_id='${orgId}' and last_name='Kasongo'`)
  const results = await Promise.all(Array.from({ length: 10 }, () => rpc(adminTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + kasongoToken, p_method: 'qr' })))
  const counts = results.reduce((a, x) => ({ ...a, [x.body.result]: (a[x.body.result] ?? 0) + 1 }), {})
  assert(counts.check_in === 1 && counts.duplicate === 9, 'scans simultanés : ' + JSON.stringify(counts))
  assert(sql(`select count(*) from attendance where person_id=(select id from people where org_id='${orgId}' and last_name='Kasongo')`) === '1', 'plusieurs lignes de présence créées')
  ok('10 scans simultanés de la même carte : 1 arrivée, 9 doublons refusés, 1 seule ligne de présence')

  // =====================================================================
  // 7. Temps réel : un pointage fait sur un autre appareil apparaît sans recharger
  // =====================================================================
  await page.goto(BASE + '/')
  await page.getByText('Historique des pointages').waitFor()
  await page.waitForTimeout(1500) // abonnement temps réel établi
  const presentBefore = await page.locator('div.text-2xl').nth(1).textContent()
  const mukendiTok = sql(`select qr_token from people where org_id='${orgId}' and last_name='Mukendi'`)
  sql(`update attendance set check_in = now() - interval '10 minutes' where person_id=(select id from people where org_id='${orgId}' and last_name='Mukendi')`)
  r = await rpc(adminTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + mukendiTok, p_method: 'qr' })
  assert(r.body.result === 'check_out', 'départ attendu : ' + JSON.stringify(r.body))
  await page.locator('li', { hasText: 'Mukendi Joël' }).filter({ hasText: 'Départ' }).waitFor({ timeout: 10000 })
  ok(`temps réel : le départ scanné ailleurs apparaît sur le tableau de bord sans rechargement (présents : ${presentBefore})`)

  // =====================================================================
  // 8. Correction manuelle d'un statut + clôture + export + impression
  // =====================================================================
  await page.goto(BASE + '/attendance')
  await page.getByLabel('Statut de Ilunga Patrick').selectOption({ label: 'Présent' })
  await page.waitForTimeout(800)
  assert(sql(`select status || '|' || note from attendance where person_id=(select id from people where org_id='${orgId}' and last_name='Ilunga')`) === 'present|Modifié manuellement', 'correction non enregistrée')
  assert(sql(`select count(*) from audit_logs where org_id='${orgId}' and entity='attendance' and action='update'`) !== '0', 'correction non journalisée')
  ok('présences : retard corrigé manuellement en « Présent », modification journalisée')

  // Colonnes « Présent » / « Absent » cochables
  const ilungaStatus = () => sql(`select status from attendance where person_id=(select id from people where org_id='${orgId}' and last_name='Ilunga')`)
  const presentBox = page.getByRole('checkbox', { name: 'Présent : Ilunga Patrick' })
  const absentBox = page.getByRole('checkbox', { name: 'Absent : Ilunga Patrick' })
  assert(await presentBox.getAttribute('aria-checked') === 'true' && await absentBox.getAttribute('aria-checked') === 'false', 'colonnes Présent/Absent incohérentes')
  await absentBox.click()
  await page.waitForFunction(() => document.querySelector('[aria-label="Absent : Ilunga Patrick"]')?.getAttribute('aria-checked') === 'true')
  assert(ilungaStatus() === 'absent' && await presentBox.getAttribute('aria-checked') === 'false', 'case Absent non enregistrée')
  await presentBox.click()
  await page.waitForFunction(() => document.querySelector('[aria-label="Présent : Ilunga Patrick"]')?.getAttribute('aria-checked') === 'true')
  assert(ilungaStatus() === 'present' && await absentBox.getAttribute('aria-checked') === 'false', 'case Présent non enregistrée')
  ok('présences : colonnes « Présent » et « Absent » cochables, une seule case active, statut enregistré en base')

  const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter Excel' }).click()])
  const csv2 = fs.readFileSync(await dl2.path(), 'utf8')
  assert(/^presences-\d{4}-\d{2}-\d{2}\.csv$/.test(dl2.suggestedFilename()), 'nom de fichier inattendu : ' + dl2.suggestedFilename())
  assert(csv2.includes('Ilunga Patrick') && csv2.includes('Présent') && csv2.includes('Badge'), 'export présences incomplet')
  const head2 = csv2.replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(';')
  const iP = head2.indexOf('Présent'), iA = head2.indexOf('Absent')
  const ilungaLine = csv2.split(/\r?\n/).find((l) => l.includes('Ilunga Patrick')).split(';')
  assert(iP > 0 && iA === iP + 1 && ilungaLine[iP] === 'X' && ilungaLine[iA] === '', 'colonnes Présent/Absent absentes de l\'export : ' + head2.join('|'))
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++ } })
  await page.getByRole('button', { name: 'Imprimer / PDF' }).click()
  assert(await page.evaluate(() => window.__printed) === 1, 'impression non déclenchée')
  ok('présences : export Excel du jour et impression / PDF déclenchée')

  // Navigation dans les dates : jour précédent vide, pas de date future
  await page.getByLabel('Jour précédent').click()
  await page.getByText('Non pointé').first().waitFor({ state: 'attached' })
  assert(await page.getByLabel('Jour suivant').isEnabled(), 'retour impossible')
  await page.getByLabel('Jour suivant').click()
  assert(await page.getByLabel('Jour suivant').isDisabled(), 'date future accessible')
  ok('présences : navigation entre les jours, date future bloquée')

  // Présence prise à tout moment : retour après un départ
  sql(`update attendance set check_out = now() - interval '10 minutes', check_in = now() - interval '40 minutes' where person_id=(select id from people where org_id='${orgId}' and last_name='Mukendi')`)
  await page.goto(BASE + '/scan')
  await page.getByRole('button', { name: 'Matricule' }).click()
  await page.locator('#manual').fill(sql(`select matricule from people where org_id='${orgId}' and last_name='Mukendi'`))
  await page.keyboard.press('Enter')
  await page.getByText('Retour enregistré : présence rouverte').waitFor()
  assert(sql(`select coalesce(check_out::text,'null') from attendance where person_id=(select id from people where org_id='${orgId}' and last_name='Mukendi')`) === 'null', 'présence non rouverte')
  ok('pointage à tout moment : une personne qui revient après son départ est acceptée (présence rouverte)')

  // Lecteur QR externe (USB / sans fil) : il « tape » le code puis Entrée, sans clic dans un champ
  const qwertyToAzerty = (str) => {
    const m = { '1': '&', '2': 'é', '3': '"', '4': "'", '5': '(', '6': '-', '7': 'è', '8': '_', '9': 'ç', '0': 'à', ':': 'M', a: 'q', q: 'a', w: 'z', z: 'w' }
    return [...str].map((c) => m[c] ?? c).join('')
  }
  const readerType = async (text) => { await page.keyboard.type(text, { delay: 8 }); await page.keyboard.press('Enter') }
  await page.getByRole('button', { name: 'Lecteur' }).click()
  await page.getByText('Prêt : scannez une carte avec le lecteur').waitFor()
  sql(`update attendance set check_in = now() - interval '40 minutes', check_out = null where person_id=(select id from people where org_id='${orgId}' and last_name='Mukendi')`)
  await readerType('SP1:' + sql(`select qr_token from people where org_id='${orgId}' and last_name='Mukendi'`))
  await page.getByText('Départ enregistré').waitFor()
  await page.getByTestId('reader-last').getByText(/QR SMART PRESENCE/).waitFor()
  // Lecteur réglé en QWERTY sur un poste AZERTY : « SP1:3fa… » arrive en « SP&M"fq… » et est corrigé
  sql(`update attendance set check_in = now() - interval '40 minutes', check_out = null where person_id=(select id from people where org_id='${orgId}' and last_name='Kasongo')`)
  const kasTok = sql(`select qr_token from people where org_id='${orgId}' and last_name='Kasongo'`)
  const garbled = qwertyToAzerty('SP1:' + kasTok)
  assert(garbled !== 'SP1:' + kasTok, 'jeton sans caractère sensible au clavier (test non probant)')
  // Envoi d'événements clavier réels (keydown) comme le ferait le lecteur sur un poste AZERTY
  await page.evaluate(async (text) => {
    for (const key of [...text, 'Enter']) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      await new Promise((r) => setTimeout(r, 4))
    }
  }, garbled)
  await page.locator('[role=status]', { hasText: 'Kasongo' }).getByText('Départ enregistré').waitFor()
  await page.getByText('Code corrigé automatiquement').waitFor()
  // Code-barres du matricule lu par le même lecteur (repli badge -> matricule)
  await page.waitForTimeout(300)
  await readerType(sql(`select matricule from people where org_id='${orgId}' and last_name='Ilunga'`))
  await page.locator('[role=status]', { hasText: 'Ilunga Patrick' }).waitFor()
  await readerType('CODE-INCONNU-123')
  await page.getByText('Carte ou identifiant inconnu').waitFor()
  // Poste d'accueil : le mode Lecteur s'ouvre directement
  await page.getByLabel(/Ouvrir directement le mode « Lecteur »/).check()
  await page.reload()
  assert(await page.getByRole('button', { name: 'Lecteur' }).getAttribute('aria-pressed') === 'true', 'mode Lecteur non mémorisé')
  await page.getByLabel(/Ouvrir directement le mode « Lecteur »/).uncheck()
  await page.screenshot({ path: path.join(SHOTS, '12-lecteur-externe.png') })
  ok('lecteur QR externe (USB / sans fil) : réception sans clic, QR, correction clavier QWERTY→AZERTY, code-barres matricule, code inconnu refusé, mode mémorisé sur le poste')

  // Feuille de présence mensuelle
  await page.goto(BASE + '/reports')
  await page.getByRole('tab', { name: 'Feuille mensuelle' }).click()
  await page.waitForURL(/vue=mensuelle/)
  const todayIso = sql(`select to_char((now() at time zone timezone)::date, 'YYYY-MM-DD') from organizations where id='${orgId}'`)
  const dayNum = String(Number(todayIso.slice(8)))
  const ilRow = page.locator('tbody tr', { hasText: 'Ilunga Patrick' })
  await ilRow.waitFor()
  const nbDays = await page.locator('thead th').count() - 6
  const expectedDays = new Date(Date.UTC(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)), 0)).getUTCDate()
  assert(nbDays === expectedDays, `colonnes de jours : ${nbDays} au lieu de ${expectedDays}`)
  const ilCodes = await ilRow.locator('[data-code]').allTextContents()
  assert(ilCodes.includes('P'), 'présence du jour absente de la feuille : ' + ilCodes.join(','))
  sql(`insert into attendance (org_id, person_id, day, status, method, note) select org_id, id, ('${todayIso}'::date - 1), 'absent', 'manual', 'test' from people where org_id='${orgId}' and last_name='Ilunga' on conflict do nothing`)
  await page.reload()
  await ilRow.waitFor()
  const ilCells = await ilRow.locator('td').allTextContents()
  // cellules : [nom, jours..., P, R, A, E/C, taux]
  const yIdx = Number(todayIso.slice(8)) - 1 // colonne de la veille (index 1 = jour 1)
  if (yIdx >= 1) assert(ilCells[yIdx] === 'A', `absence de la veille non affichée (cellule « ${ilCells[yIdx]} »)`)
  const [pTot, , aTot] = ilCells.slice(1 + expectedDays)
  assert(Number(pTot) >= 1 && Number(aTot) >= (yIdx >= 1 ? 1 : 0), `totaux incohérents : P=${pTot} A=${aTot}`)
  const [dl3] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter la feuille' }).click()])
  assert(dl3.suggestedFilename() === `feuille-presence-${todayIso.slice(0, 7)}.csv`, 'nom de fichier : ' + dl3.suggestedFilename())
  const csv3 = fs.readFileSync(await dl3.path(), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
  const h3 = csv3[0].split(';')
  assert(h3[4] === '1' && h3[3 + expectedDays] === String(expectedDays) && h3.includes('Taux de présence (%)'), 'en-tête export : ' + h3.join('|'))
  const ilCsv = csv3.find((l) => l.includes('Ilunga Patrick')).split(';')
  assert(ilCsv[3 + Number(dayNum)] === 'P', 'export : code du jour incorrect')
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++ } })
  await page.getByRole('button', { name: 'Imprimer la feuille' }).click()
  assert(await page.evaluate(() => window.__printed) === 1, 'impression de la feuille non déclenchée')
  await page.getByLabel('Mois précédent').click()
  await page.getByText('Feuille de présence —').waitFor()
  assert(await page.getByLabel('Mois suivant').isEnabled(), 'retour au mois courant impossible')
  await page.getByLabel('Mois suivant').click()
  assert(await page.getByLabel('Mois suivant').isDisabled(), 'mois futur accessible')
  await page.screenshot({ path: path.join(SHOTS, '11-feuille-mensuelle.png') })
  ok(`feuille mensuelle : ${expectedDays} colonnes de jours, codes P/A corrects, totaux, export ${dl3.suggestedFilename()}, impression, navigation par mois`)

  // Samedi facultatif : jours d'ouverture dans Paramètres
  assert(sql(`select working_days::text from organizations where id='${orgId}'`) === '{1,2,3,4,5}', 'jours par défaut : lundi-vendredi attendu')
  const satHead = () => page.locator('thead th').filter({ hasText: /^Sa\d/ }).first()
  assert((await satHead().getAttribute('class')).includes('bg-slate-100'), 'samedi non grisé alors que fermé')
  await page.goto(BASE + '/settings')
  const satBox = page.getByRole('checkbox', { name: 'Ouvert le samedi' })
  assert(await satBox.getAttribute('aria-checked') === 'false', 'samedi coché par défaut')
  await satBox.click()
  await page.getByText('Le samedi est un jour de cours / travail').waitFor()
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await page.getByText('Paramètres enregistrés.').waitFor()
  assert(sql(`select working_days::text from organizations where id='${orgId}'`) === '{1,2,3,4,5,6}', 'samedi non enregistré')
  await page.goto(BASE + '/reports?vue=mensuelle')
  await page.locator('tbody tr').first().waitFor()
  assert(!(await satHead().getAttribute('class')).includes('bg-slate-100'), 'samedi encore grisé alors qu\'ouvert')
  // Un samedi fermé : clôture désactivée et message ; ouvert : clôture possible
  const lastSat = (() => { const d = new Date(todayIso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7)); return d.toISOString().slice(0, 10) })()
  await page.goto(BASE + '/attendance')
  await page.locator('input[type=date]').fill(lastSat)
  await page.locator('tbody tr').first().waitFor()
  assert(await page.getByRole('button', { name: 'Clôturer la journée' }).isEnabled(), 'clôture impossible un samedi ouvert')
  sql(`update organizations set working_days='{1,2,3,4,5}' where id='${orgId}'`)
  await page.reload()
  await page.locator('input[type=date]').fill(lastSat)
  await page.getByText("Le samedi n'est pas un jour d'ouverture").waitFor()
  assert(await page.getByRole('button', { name: 'Clôturer la journée' }).isDisabled(), 'clôture possible un samedi fermé')
  // Un administrateur ne peut pas changer lui-même son offre (correctif de sécurité)
  const adminTok2 = await login(ADMIN)
  const r2 = await fetch(`${API}/rest/v1/organizations?id=eq.${orgId}`, { method: 'PATCH', headers: { apikey: KEY, Authorization: `Bearer ${adminTok2}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: 'premium', member_limit: 999999 }) })
  assert(r2.status === 403 && sql(`select plan || '|' || member_limit from organizations where id='${orgId}'`) === 'free|100', 'offre modifiable par l\'administrateur : HTTP ' + r2.status)
  ok('samedi facultatif : désactivé par défaut, activable dans Paramètres (et à la création), grisé ou non dans la feuille, clôture bloquée un samedi fermé ; offre non modifiable par l\'administrateur')

  // Après un scan : accès direct à la personne (fiche de présence + ligne dans le tableau)
  const kasId = sql(`select id from people where org_id='${orgId}' and last_name='Kasongo'`)
  sql(`update attendance set check_in = now() - interval '60 minutes', check_out = now() - interval '10 minutes' where person_id='${kasId}'`)
  await page.goto(BASE + '/scan')
  await page.getByRole('button', { name: 'Matricule' }).click()
  await page.locator('#manual').fill(sql(`select matricule from people where id='${kasId}'`))
  await page.keyboard.press('Enter')
  await page.getByText('Retour enregistré').waitFor()
  await page.getByRole('link', { name: 'Ouvrir sa fiche de présence' }).click()
  await page.waitForURL(`**/people/${kasId}`)
  await page.getByRole('heading', { name: 'Kasongo Ruth-Esther' }).waitFor()
  const todayCell = page.locator(`[data-day="${todayIso}"]`)
  await todayCell.waitFor()
  assert(['P', 'R'].includes(await todayCell.getAttribute('data-code')), 'présence du jour absente du calendrier de la fiche')
  await page.getByText('Historique des pointages').waitFor()
  assert(await page.locator('tbody tr').count() >= 1, 'historique vide')
  await page.screenshot({ path: path.join(SHOTS, '13-fiche-presence.png') })
  await page.getByRole('link', { name: 'Voir dans le tableau du jour' }).click()
  await page.waitForURL(/\/attendance\?focus=/)
  await page.locator(`#row-${kasId}[data-highlight="true"]`).waitFor()
  // Un scan fait sur un autre appareil met en évidence la ligne de la personne, en direct
  const mukId = sql(`select id from people where org_id='${orgId}' and last_name='Mukendi'`)
  sql(`update attendance set check_in = now() - interval '60 minutes', check_out = now() - interval '10 minutes' where person_id='${mukId}'`)
  await page.waitForTimeout(1000)
  const rr = await rpc(adminTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + sql(`select qr_token from people where id='${mukId}'`), p_method: 'qr' })
  assert(rr.body.result === 'return', 'scan distant : ' + JSON.stringify(rr.body))
  await page.locator(`#row-${mukId}[data-highlight="true"]`).waitFor({ timeout: 10000 })
  ok('après un scan : bouton vers la fiche de présence de la personne (calendrier, historique), ligne mise en évidence dans le tableau, et en direct quand un autre appareil scanne')

  // =====================================================================
  // Suivi parent par WhatsApp : lien personnel sans compte + messages pré-remplis
  await page.goto(BASE + '/people')
  await page.locator('tr', { hasText: 'Kasongo Ruth-Esther' }).getByTitle('Modifier').click()
  await modal(page).getByLabel(/^Parent \/ tuteur/).fill('Maman Esther')
  await modal(page).getByLabel(/^WhatsApp du parent/).fill('abc')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).getByText('Numéro invalide').waitFor()
  await modal(page).getByLabel(/^WhatsApp du parent/).fill('0970 000 001')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await modal(page).waitFor({ state: 'detached' })
  assert(sql(`select parent_name || '|' || parent_phone from people where id='${kasId}'`) === 'Maman Esther|0970 000 001', 'parent non enregistré')
  const token1 = sql(`select parent_token from people where id='${kasId}'`)
  assert(/^[0-9a-f]{64}$/.test(token1), 'jeton parent invalide')
  // Fiche : envoi du lien au parent
  await page.goto(BASE + `/people/${kasId}`)
  const wa = page.getByTestId('wa-link')
  await wa.waitFor()
  const waHref = await wa.getAttribute('href')
  assert(waHref.startsWith('https://wa.me/243970000001?text='), 'numéro WhatsApp mal normalisé : ' + waHref)
  const waText = decodeURIComponent(waHref.split('?text=')[1])
  assert(waText.includes('Maman Esther') && waText.includes('Kasongo') && waText.includes(`/suivi/${token1}`), 'message WhatsApp incomplet : ' + waText)
  // Scanner : bouton « Prévenir le parent » avec le bon message (départ)
  await page.goto(BASE + '/scan')
  await page.getByRole('button', { name: 'Matricule' }).click()
  await page.locator('#manual').fill(sql(`select matricule from people where id='${kasId}'`))
  await page.keyboard.press('Enter')
  await page.getByText(/Départ enregistré|départ/i).first().waitFor()
  const notify = page.getByTestId('wa-notify')
  await notify.waitFor()
  const notifyText = decodeURIComponent((await notify.getAttribute('href')).split('?text=')[1])
  assert(notifyText.includes('a quitté') && notifyText.includes(`/suivi/${token1}`), 'message de départ incorrect : ' + notifyText)
  // Page parent publique : sans compte, dans un navigateur vierge
  const pub = await newPage(browser, { viewport: { width: 390, height: 844 } })
  await pub.page.goto(BASE + `/suivi/${token1}`)
  await pub.page.getByRole('heading', { name: 'Ruth-Esther Kasongo' }).waitFor()
  await pub.page.getByText('Bonjour Maman Esther,').waitFor()
  await pub.page.getByText(ORG).waitFor()
  await pub.page.getByText(/Sorti\(e\) à \d\d:\d\d/).waitFor()
  assert(['P', 'R'].includes(await pub.page.locator(`[data-day="${todayIso}"]`).getAttribute('data-code')), 'calendrier parent : jour non marqué')
  const pubHtml = await pub.page.content()
  assert(!pubHtml.includes(sql(`select qr_token from people where id='${kasId}'`)), 'le QR de l\'élève ne doit pas être exposé au parent')
  await pub.page.screenshot({ path: path.join(SHOTS, '14-suivi-parent.png') })
  await pub.page.goto(BASE + '/suivi/' + 'f'.repeat(64))
  await pub.page.getByRole('heading', { name: 'Lien de suivi invalide' }).waitFor()
  // Tableau : prévenir les parents des absents
  const absId = sql(`select id from people where org_id='${orgId}' and active and kind='pupil' and id<>'${kasId}' order by last_name limit 1`)
  sql(`delete from attendance where person_id='${absId}' and day='${todayIso}'`)
  sql(`insert into attendance(org_id, person_id, day, status, method, note) values ('${orgId}','${absId}','${todayIso}','absent','manual','test')`)
  sql(`update people set parent_name='Papa Test', parent_phone='+243 81 234 5678' where id='${absId}'`)
  const absName = sql(`select last_name || ' ' || first_name from people where id='${absId}'`)
  await page.goto(BASE + '/attendance')
  await page.getByRole('button', { name: 'Prévenir les parents' }).click()
  const absLink = modal(page).getByRole('link', { name: `WhatsApp au parent de ${absName}` })
  await absLink.waitFor()
  const absHref = await absLink.getAttribute('href')
  assert(absHref.startsWith('https://wa.me/243812345678?text=') && decodeURIComponent(absHref).includes("n'est pas présent(e)"), 'message d\'absence incorrect : ' + absHref)
  await page.screenshot({ path: path.join(SHOTS, '15-prevenir-parents.png') })
  await modal(page).getByRole('button', { name: /Fermer/ }).click()
  // Régénération : l'ancien lien cesse de fonctionner
  await page.goto(BASE + `/people/${kasId}`)
  await page.getByRole('button', { name: 'Régénérer le lien' }).click()
  await page.getByText('Nouveau lien généré').waitFor()
  const token2 = sql(`select parent_token from people where id='${kasId}'`)
  assert(token2 !== token1, 'jeton non régénéré')
  await pub.page.goto(BASE + `/suivi/${token1}`)
  await pub.page.getByRole('heading', { name: 'Lien de suivi invalide' }).waitFor()
  await pub.page.goto(BASE + `/suivi/${token2}`)
  await pub.page.getByRole('heading', { name: 'Ruth-Esther Kasongo' }).waitFor()
  await pub.ctx.close()
  ok('suivi parent : WhatsApp du parent validé, lien envoyé (numéro +243 normalisé), « Prévenir le parent » après scan, page publique sans compte (statut, calendrier, aucun QR exposé), lien invalide refusé, parents des absents prévenus, régénération du lien')

  // =====================================================================
  // Invitations envoyées automatiquement par e-mail (reçues dans Mailpit)
  const mailTo = async (to) => {
    for (let k = 0; k < 30; k++) {
      const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + to)}`)).json()
      if (list.messages?.length) return (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json()
      await new Promise((res) => setTimeout(res, 500))
    }
    return null
  }
  const INVITED = `invite${stamp}@ecole.test`
  await page.goto(BASE + '/users')
  await page.getByRole('button', { name: 'Inviter' }).click()
  await modal(page).locator('input[type=email]').fill(INVITED)
  await modal(page).locator('select').first().selectOption({ label: 'Surveillant' })
  await modal(page).getByRole('button', { name: "Inviter et envoyer l'e-mail" }).click()
  await page.getByText(`Invitation envoyée par e-mail à ${INVITED}.`).waitFor({ timeout: 15000 })
  await page.getByTestId(`invite-${INVITED}`).getByText(/E-mail envoyé le/).waitFor()
  // Renvoi immédiat bloqué (anti-abus : 1 envoi par minute)
  await page.getByTestId(`invite-${INVITED}`).getByRole('button', { name: "Renvoyer l'e-mail" }).click()
  await page.getByText("E-mail déjà envoyé il y a moins d'une minute").waitFor()
  const mail = await mailTo(INVITED)
  assert(mail, "e-mail d'invitation non reçu")
  assert(mail.Subject === `Invitation à rejoindre ${ORG} sur SMART PRESENCE`, 'sujet inattendu : ' + mail.Subject)
  assert(mail.HTML.includes('Accepter l') && mail.HTML.includes('surveillant'), "contenu de l'e-mail inattendu")
  const inviteLink = mail.HTML.match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&')
  // La personne invitée clique sur le lien, choisit son mot de passe et arrive dans l'établissement
  const inv = await newPage(browser, { viewport: { width: 390, height: 844 } })
  await inv.page.goto(inviteLink)
  await inv.page.waitForURL('**/accept-invite**')
  await inv.page.getByText(ORG).waitFor()
  await inv.page.getByLabel('Nom complet').fill('Sylvie Surveillante')
  await inv.page.getByLabel('Mot de passe', { exact: true }).fill('Invite2026x')
  await inv.page.getByLabel('Confirmer le mot de passe').fill('Invite2027x')
  await inv.page.getByRole('button', { name: 'Activer mon compte' }).click()
  await inv.page.getByText('Les deux mots de passe ne correspondent pas.').waitFor()
  await inv.page.getByLabel('Confirmer le mot de passe').fill('Invite2026x')
  await inv.page.getByRole('button', { name: 'Activer mon compte' }).click()
  await inv.page.waitForURL((u) => !u.pathname.includes('accept-invite'))
  await inv.page.getByText('Effectif total').waitFor()
  await inv.page.screenshot({ path: path.join(SHOTS, '17-invitation-acceptee.png') })
  assert(sql(`select m.role || '|' || p.full_name from memberships m join auth.users u on u.id = m.user_id join profiles p on p.id = u.id where u.email = '${INVITED}' and m.org_id = '${orgId}'`) === 'supervisor|Sylvie Surveillante', 'rôle ou nom non enregistré')
  assert(sql(`select count(*) from invitations where email = '${INVITED}' and accepted_at is not null`) === '1', 'invitation non marquée acceptée')
  const invTok = await login(INVITED, 'Invite2026x') // le mot de passe choisi fonctionne
  // Un surveillant (non gestionnaire) ne peut pas déclencher d'envoi
  const otherInv = sql(`select id from invitations where org_id = '${orgId}' and accepted_at is null limit 1`) || sql(`select id from invitations where org_id = '${orgId}' limit 1`)
  const denied = await fetch(`${API}/functions/v1/send-invitation`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${invTok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ invitation_id: otherInv, app_url: BASE }) })
  assert(denied.status === 403, "un non-gestionnaire a pu envoyer une invitation : " + denied.status)
  await inv.ctx.close()
  // Le lien ne sert qu'une fois
  const reuse = await newPage(browser)
  await reuse.page.goto(inviteLink)
  await reuse.page.getByRole('heading', { name: "Lien d'invitation invalide" }).waitFor()
  await reuse.ctx.close()
  // Adresse ayant déjà un compte : pas d'e-mail, accès ajouté à la prochaine connexion
  const EXISTING = `existant${stamp}@ecole.test`
  await fetch(`${API}/auth/v1/signup`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EXISTING, password: PWD }) })
  await page.getByRole('button', { name: 'Inviter' }).click()
  await modal(page).locator('input[type=email]').fill(EXISTING)
  await modal(page).getByRole('button', { name: "Inviter et envoyer l'e-mail" }).click()
  await page.getByText(`${EXISTING} a déjà un compte`).waitFor({ timeout: 15000 })
  const exTok = await login(EXISTING)
  assert((await rpc(exTok, 'accept_invitations', {})).body === 1, "l'accès du compte existant n'a pas été ajouté")
  ok("invitations par e-mail : envoi automatique (modèle en français), renvoi limité à 1 par minute, lien → choix du mot de passe → accès direct avec le bon rôle, lien à usage unique, envoi refusé à un non-gestionnaire, compte existant rattaché sans e-mail")

  // =====================================================================
  // 9. Demandes : refus avec motif, justificatif joint et consultable
  // =====================================================================
  await page.goto(BASE + '/requests')
  await page.getByRole('button', { name: 'Nouvelle demande' }).click()
  d = modal(page)
  await d.locator('select').first().selectOption({ index: 1 })
  await d.locator('textarea').fill('Funérailles d\'un proche')
  await d.locator('input[type=file]').setInputFiles(PDF)
  await d.getByRole('button', { name: 'Envoyer' }).click()
  await d.waitFor({ state: 'detached' })
  const docPath = sql(`select document_path from absence_requests where org_id='${orgId}'`)
  assert(docPath.startsWith(orgId + '/requests/'), 'justificatif non enregistré')
  const [docResp] = await Promise.all([
    page.context().waitForEvent('response', (res) => res.request().method() === 'GET' && res.url().includes('/storage/v1/object/sign/media/') && res.url().includes('token=')),
    page.getByText('Pièce justificative').click(),
  ])
  const docFetch = await page.request.get(docResp.url())
  const body = await docFetch.body()
  assert(docFetch.status() === 200 && body.subarray(0, 5).toString() === '%PDF-', 'justificatif non servi correctement')
  for (const p of page.context().pages()) if (p !== page) await p.close()
  await page.getByRole('button', { name: 'Refuser' }).click()
  await page.getByText('Demande refusée').waitFor()
  assert(sql(`select status || '|' || review_note from absence_requests where org_id='${orgId}'`) === 'rejected|Absence non justifiée par un document', 'refus mal enregistré')
  await page.getByRole('button', { name: 'Toutes' }).click()
  await page.getByText('Réponse : Absence non justifiée par un document').waitFor()
  ok('demandes : justificatif PDF joint et ouvert via un lien signé ; refus avec motif visible')

  // =====================================================================
  // 10. Réinitialisation du mot de passe (e-mail réel reçu dans Mailpit)
  // =====================================================================
  const anon = await newPage(browser)
  await anon.page.goto(BASE + '/forgot-password')
  await anon.page.getByLabel('Adresse e-mail').fill(ADMIN)
  await anon.page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await anon.page.getByText('un lien de réinitialisation vient d\'être envoyé').waitFor()
  let link = null
  for (let i = 0; i < 20 && !link; i++) {
    await new Promise((res) => setTimeout(res, 500))
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + ADMIN)}`)).json()
    if (list.messages?.length) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json()
      link = (msg.HTML || msg.Text).match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? (msg.Text.match(/https?:\/\/\S+/) || [])[0]
    }
  }
  assert(link, 'e-mail de réinitialisation non reçu')
  await anon.page.goto(link)
  await anon.page.waitForURL('**/reset-password**')
  await anon.page.getByLabel('Nouveau mot de passe').fill('NouveauMdp2027')
  await anon.page.getByRole('button', { name: 'Enregistrer' }).click()
  await anon.page.waitForURL((u) => !u.pathname.includes('reset-password'))
  await login(ADMIN, 'NouveauMdp2027')
  let oldFails = false
  try { await login(ADMIN, PWD) } catch { oldFails = true }
  assert(oldFails, 'l\'ancien mot de passe fonctionne encore')
  await anon.ctx.close()
  ok('mot de passe oublié : e-mail reçu, lien suivi, nouveau mot de passe actif, ancien refusé')

  // =====================================================================
  // 11. Changement d'organisation (un utilisateur, deux établissements)
  // =====================================================================
  await page.goto(BASE + '/')
  await page.locator('aside button', { hasText: ORG }).click()
  await page.getByRole('button', { name: 'Nouvel établissement' }).click()
  await createOrg(page, /Entreprise/, 'Lumière Services SARL')
  await page.goto(BASE + '/people')
  await page.getByText('Aucun membre trouvé').waitFor()
  await page.locator('aside button', { hasText: 'Lumière Services SARL' }).click()
  await page.getByRole('button', { name: ORG }).click()
  await page.goto(BASE + '/people')
  await page.getByText('Ilunga Patrick').waitFor()
  ok('changement d\'organisation : 2 établissements pour un même compte, données séparées')

  // =====================================================================
  // 12. Super administration depuis l'interface
  // =====================================================================
  sql(`insert into platform_admins (user_id) select id from auth.users where email='${ADMIN}' on conflict do nothing`)
  sql(`update organizations set province = 'Haut-Katanga', city = 'Lubumbashi' where id='${orgId}'`)
  await page.reload()
  await page.getByRole('link', { name: 'Super administration' }).click()
  // Tarif et instructions de paiement (paiement direct, sans agrégateur)
  assert(await page.getByLabel('Prix mensuel').inputValue() === '30', 'prix par défaut différent de 30')
  await page.getByLabel('Instructions de paiement montrées aux clients').fill('Paiement au bureau SMART PRESENCE (test E2E)')
  await page.locator('form', { hasText: 'Prix mensuel' }).getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByText('Tarif et instructions de paiement enregistrés').waitFor()
  const row = page.locator('tr', { hasText: ORG })
  await row.waitFor()
  await row.getByTestId('org-place').getByText('Lubumbashi, Haut-Katanga').waitFor()
  // Paiement de 3 mois reçu en Mobile Money
  await row.getByRole('button', { name: 'Enregistrer un paiement' }).click()
  let pm = modal(page)
  await pm.getByLabel('Durée payée').selectOption('3')
  assert(await pm.getByLabel('Montant reçu (USD)').inputValue() === '90', 'montant non calculé (3 x 30)')
  await pm.getByLabel('Moyen de paiement').selectOption({ label: 'Mobile Money' })
  await pm.getByLabel('Référence (n° de transaction, reçu…)').fill('MP-E2E-001')
  await pm.getByRole('button', { name: 'Enregistrer le paiement' }).click()
  await page.getByText(`Paiement enregistré : ${ORG} est actif jusqu'au`).waitFor()
  await pm.waitFor({ state: 'detached' })
  assert(sql(`select subscription_status || '|' || (paid_until between now() + interval '88 days' and now() + interval '93 days') from organizations where id='${orgId}'`) === 'active|true', 'paiement de 3 mois non appliqué')
  await row.getByTestId('org-status').getByText('Actif').waitFor()
  // Second paiement saisi par erreur, puis annulé : la date de fin revient à 3 mois
  const until3 = sql(`select paid_until from organizations where id='${orgId}'`)
  await row.getByRole('button', { name: 'Enregistrer un paiement' }).click()
  pm = modal(page)
  await pm.getByLabel('Moyen de paiement').selectOption({ label: 'Espèces' })
  await pm.getByRole('button', { name: 'Enregistrer le paiement' }).click()
  await pm.waitFor({ state: 'detached' })
  assert(sql(`select paid_until > '${until3}'::timestamptz + interval '27 days' from organizations where id='${orgId}'`) === 't', 'second paiement non cumulé')
  await row.getByRole('button', { name: 'Historique' }).click()
  pm = modal(page)
  await pm.getByTestId('payment-history').getByText('MP-E2E-001', { exact: false }).waitFor()
  // Le gestionnaire global de la page répond aux invites avec un motif
  await pm.getByRole('button', { name: 'Annuler ce paiement' }).first().click()
  await page.getByText('Paiement annulé, date de fin recalculée').waitFor()
  await pm.getByText('annulé : Absence non justifiée par un document').waitFor()
  assert(sql(`select paid_until = '${until3}'::timestamptz from organizations where id='${orgId}'`) === 't', 'date de fin non recalculée après annulation')
  await pm.getByRole('button', { name: 'Fermer' }).click().catch(() => page.keyboard.press('Escape'))
  // Limite de membres
  await row.getByLabel(`Limite de membres de ${ORG}`).selectOption('5000')
  await page.getByText(`Abonnement de ${ORG} mis à jour`).waitFor()
  await page.waitForTimeout(400)
  assert(sql(`select member_limit || '|' || subscription_status from organizations where id='${orgId}'`) === '5000|active', 'limite non mise à jour')
  await page.screenshot({ path: path.join(SHOTS, 'super-admin-paiements.png'), fullPage: true })
  // Côté client : statut, date de fin, instructions et reçus
  await page.goto(BASE + '/settings')
  const card = page.getByTestId('subscription-card')
  await card.getByText('30 $ / mois').waitFor()
  await card.getByTestId('subscription-status').getByText('Actif').waitFor()
  await card.getByTestId('payment-instructions').getByText('Paiement au bureau SMART PRESENCE (test E2E)').waitFor()
  await card.getByTestId('payments-list').getByText('90 $').waitFor()
  await card.getByTestId('payments-list').getByText('Mobile Money', { exact: false }).first().waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'abonnement-client.png'), fullPage: true })
  // Rappel avant échéance puis expiration
  sql(`update organizations set paid_until = now() + interval '3 days' where id='${orgId}'`)
  await page.reload()
  await page.getByTestId('subscription-banner').getByText("L'abonnement se termine dans 3 jours").waitFor()
  sql(`update organizations set paid_until = now() - interval '1 hour' where id='${orgId}'`)
  await page.reload()
  await page.getByTestId('subscription-banner').getByText('Abonnement à renouveler').waitFor()
  await card.getByTestId('subscription-status').getByText('Paiement en retard').waitFor()
  assert(sql(`select subscription_status from organizations where id='${orgId}'`) === 'past_due', 'statut non passé en retard')
  sql(`update organizations set paid_until = '${until3}', subscription_status = 'active' where id='${orgId}'`)
  ok('abonnement 30 $/mois payé directement : paiement Mobile Money de 3 mois, annulation d\'une saisie, reçus et instructions côté client, rappel et expiration')

  // =====================================================================
  // Cartes : coordonnées modifiables depuis la carte, informations imprimées au choix
  // =====================================================================
  const ruthId = sql(`select id from people where org_id='${orgId}' and last_name='Kasongo'`)
  await page.goto(BASE + '/cards?person=' + ruthId)
  await page.getByRole('button', { name: 'Modifier les coordonnées' }).click()
  let cm = modal(page)
  await cm.getByLabel('Date de naissance').fill('2015-03-14')
  await cm.getByLabel(/^Parent \/ tuteur/).fill('Maman Kasongo')
  await cm.getByLabel('WhatsApp du parent').fill('+243 970 000 222')
  await cm.getByRole('button', { name: 'Enregistrer' }).click()
  await cm.waitFor({ state: 'detached' })
  const det = page.getByTestId('card-details')
  await det.getByText('Né(e) le 14/03/2015').waitFor()
  await det.getByText('Parent : Maman Kasongo · +243 970 000 222').waitFor()
  assert(await det.getByText('Domicile').count() === 0, 'domicile affiché sans être choisi')
  await page.getByLabel('Domicile (ville, province)').check()
  await det.getByText('Domicile : Mbuji-Mayi, Kasaï-Oriental').waitFor()
  assert(sql(`select array_to_string(card_fields, ',') from organizations where id='${orgId}'`) === 'birth_date,parent,home', 'choix des informations non enregistré')
  ok('cartes : coordonnées de l\'élève modifiées depuis sa carte (naissance, parent), domicile ajouté aux informations imprimées')

  // =====================================================================
  // Année scolaire : date de fin, expiration des cartes, nouvelle année
  // =====================================================================
  const oldYear = sql(`select academic_year from organizations where id='${orgId}'`)
  const endDate = sql(`select (current_date + 120)::text`)
  await page.goto(BASE + '/settings')
  await page.getByLabel("Fin de l'année (expiration des cartes)").fill(endDate)
  await page.getByRole('button', { name: 'Enregistrer la date' }).click()
  await page.getByText("Fin de l'année fixée au").waitFor()
  assert(sql(`select academic_year_end::text from organizations where id='${orgId}'`) === endDate, 'date de fin non enregistrée')
  await page.goto(BASE + '/cards?person=' + ruthId)
  await page.getByTestId('card-valid-until').waitFor()
  // L'année se termine : cartes expirées, pointage refusé, bandeau
  sql(`update organizations set academic_year_end = current_date - 1 where id='${orgId}'`)
  const oldTok = sql(`select qr_token from people where id='${ruthId}'`)
  const admTok = adminTok
  r = await rpc(admTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + oldTok, p_method: 'qr' })
  assert(r.body.result === 'expired' && /terminée le/.test(r.body.message), 'carte non expirée après la fin d\'année : ' + JSON.stringify(r.body))
  await page.goto(BASE + '/settings')
  await page.getByTestId('year-banner').getByText(`Année ${oldYear} terminée`).waitFor()
  await page.getByTestId('year-status').getByText('les cartes ont expiré').waitFor()
  // Nouvelle année : compte conservé, nouvelles cartes
  const next = `${Number(oldYear.slice(5))}-${Number(oldYear.slice(5)) + 1}`
  await page.getByRole('button', { name: `Démarrer l'année ${next}` }).click()
  const ym = modal(page)
  assert(await ym.getByLabel('Nouvelle année', { exact: true }).inputValue() === next, 'année suivante non proposée')
  assert(!(await ym.getByRole('button', { name: `Démarrer l'année ${next}` }).isEnabled()), 'confirmation non exigée')
  await ym.getByText('Je confirme').click()
  await ym.getByRole('button', { name: `Démarrer l'année ${next}` }).click()
  await ym.waitFor({ state: 'detached' })
  await page.getByText(`Année ${next} démarrée`).waitFor()
  await page.getByTestId('year-banner').waitFor({ state: 'detached' })
  const nPeople = sql(`select count(*) from people where org_id='${orgId}'`)
  assert(sql(`select academic_year || '|' || (academic_year_end > current_date) from organizations where id='${orgId}'`) === `${next}|true`, 'nouvelle année non enregistrée')
  assert(sql(`select (details->>'cards') from audit_logs where org_id='${orgId}' and action='new_academic_year'`) === nPeople, 'toutes les cartes ne sont pas renouvelées')
  r = await rpc(admTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + oldTok, p_method: 'qr' })
  assert(r.body.result === 'expired_card' && r.body.message.includes(oldYear), 'ancienne carte acceptée : ' + JSON.stringify(r.body))
  const newTok = sql(`select qr_token from people where id='${ruthId}'`)
  r = await rpc(admTok, 'record_scan', { p_org: orgId, p_value: 'SP1:' + newTok, p_method: 'qr' })
  assert(!['expired', 'expired_card', 'unknown'].includes(r.body.result), 'nouvelle carte refusée : ' + JSON.stringify(r.body))
  await page.getByRole('link', { name: 'Imprimer les nouvelles cartes' }).click()
  await page.waitForURL('**/cards')
  await page.getByTestId('card-valid-until').first().waitFor()
  await imagesLoadedOrQuiet(page)
  await page.screenshot({ path: path.join(SHOTS, '19-nouvelle-annee-cartes.png'), fullPage: true })
  ok(`année scolaire : fin fixée par l'école, cartes expirées et pointage refusé après la date, nouvelle année ${next} (${nPeople} nouvelles cartes, compte et élèves conservés), ancienne carte refusée, nouvelle acceptée`)

  // =====================================================================
  // 13. Université : facultés, départements, promotions, cours, présence au cours
  // =====================================================================
  const U = await newPage(browser)
  const UNI = `doyen${stamp}@univ.test`
  await signup(U.page, 'Doyen Mbala', UNI)
  await createOrg(U.page, /Université/, 'Université de Kinshasa — Test', { saturday: true, location: true })
  const uniId = sql(`select org_id from memberships m join auth.users u on u.id=m.user_id where u.email='${UNI}'`)
  assert(sql(`select working_days::text from organizations where id='${uniId}'`) === '{1,2,3,4,5,6}', 'samedi coché à la création non enregistré')
  assert(sql(`select province || '|' || city || '|' || timezone from organizations where id='${uniId}'`) === 'Kongo-Central|Boma|Africa/Kinshasa', 'localisation non enregistrée')
  const addUnit = async (tab, name, code, parent) => {
    await U.page.getByRole('button', { name: new RegExp('^' + tab) }).click()
    await U.page.getByRole('button', { name: /Ajouter :/ }).click()
    const m = modal(U.page)
    await m.getByLabel('Nom *').fill(name)
    await m.locator('input.font-mono').fill(code)
    if (parent) await m.getByLabel('Rattaché à').selectOption({ label: parent })
    await m.getByRole('button', { name: 'Enregistrer' }).click()
    await m.waitFor({ state: 'detached' })
  }
  await addUnit('Faculté', 'Sciences', 'FS')
  await addUnit('Département', 'Informatique', 'INFO', 'Sciences (Faculté)')
  await addUnit('Promotion', 'L1 Informatique', 'L1INF', 'Sciences › Informatique (Département)')
  await U.page.getByText('Sciences › Informatique').waitFor()
  await U.page.goto(BASE + '/people')
  await addPerson(U.page, { last: 'Mbala', first: 'Professeur', kind: 'Professeur' })
  await addPerson(U.page, { last: 'Tshala', first: 'Divine', unitLabel: 'Sciences › Informatique › L1 Informatique (Promotion)', unitField: /^Promotion/ })
  await U.page.getByRole('button', { name: 'Générer les matricules' }).click()
  await U.page.getByText('2 matricule(s) générés').waitFor()
  const stuMat = sql(`select matricule from people where org_id='${uniId}' and last_name='Tshala'`)
  assert(/^L1INF-001\//.test(stuMat), 'matricule étudiant inattendu : ' + stuMat)
  await U.page.goto(BASE + '/schedules')
  await U.page.getByRole('button', { name: 'Nouvel horaire' }).click()
  d = modal(U.page)
  await d.getByLabel('Nom *').fill('Algorithmique — CM')
  await d.getByLabel("S'applique à").selectOption({ label: 'Sciences › Informatique (Département)' })
  for (const day of ['Sam', 'Dim']) await d.getByRole('button', { name: day, exact: true }).click()
  await d.getByLabel('Début *').fill(kinshasaNow(-2))
  await d.getByLabel('Fin *').fill('23:59')
  await d.getByLabel('Salle').fill('Auditoire 2')
  await d.getByLabel('Professeur').selectOption({ label: 'Mbala Professeur' })
  await d.getByRole('button', { name: 'Enregistrer' }).click()
  await d.waitFor({ state: 'detached' })
  await U.page.getByText('salle Auditoire 2').waitFor()
  await U.page.goto(BASE + '/scan')
  await U.page.getByRole('button', { name: 'Matricule' }).click()
  await U.page.locator('#manual').fill(stuMat)
  await U.page.keyboard.press('Enter')
  await U.page.getByText('Algorithmique — CM').waitFor()
  await U.page.getByText('Présent(e)').waitFor()
  assert(sql(`select s.name from attendance a join schedules s on s.id=a.schedule_id where a.org_id='${uniId}'`) === 'Algorithmique — CM', 'présence non rattachée au cours')
  await U.page.goto(BASE + '/reports')
  await U.page.getByText('Taux de présence par unité').waitFor()
  ok('université (créée avec cours le samedi) : faculté › département › promotion, professeur, cours avec salle ; présence au cours rattachée à la séance (horaire hérité du département)')

  // =====================================================================
  // 14. Entreprise : responsable hiérarchique, demande de congé, clôture
  // =====================================================================
  const C = await newPage(browser)
  const HR = `rh${stamp}@entreprise.test`
  await signup(C.page, 'Grace RH', HR)
  await createOrg(C.page, /Entreprise/, 'Congo Logistique SA')
  sql(`update organizations set working_days='{1,2,3,4,5,6,7}' where name='Congo Logistique SA' and created_at > now() - interval '1 hour'`) // test indépendant du jour de la semaine
  const coId = sql(`select org_id from memberships m join auth.users u on u.id=m.user_id where u.email='${HR}'`)
  await C.page.getByRole('button', { name: /Ajouter : département/ }).click()
  await modal(C.page).getByLabel('Nom *').fill('Comptabilité')
  await modal(C.page).getByRole('button', { name: 'Enregistrer' }).click()
  await C.page.goto(BASE + '/people')
  await addPerson(C.page, { last: 'Lukusa', first: 'Chef', unitLabel: 'Comptabilité (Département)', unitField: /^Département/, kind: 'Employé' })
  await C.page.getByRole('button', { name: 'Nouveau' }).click()
  d = modal(C.page)
  await d.getByLabel(/^Nom \*/).fill('Ngoy')
  await d.getByLabel(/^Prénom \*/).fill('Sarah')
  await d.getByLabel(/^Fonction/).fill('Comptable')
  await d.getByLabel('Responsable hiérarchique').selectOption({ label: 'Lukusa Chef' })
  await d.getByRole('button', { name: /Enregistrer/ }).click()
  await d.waitFor({ state: 'detached' })
  assert(sql(`select m.last_name from people p join people m on m.id=p.manager_id where p.org_id='${coId}' and p.last_name='Ngoy'`) === 'Lukusa', 'responsable non enregistré')
  await C.page.goto(BASE + '/requests')
  await C.page.getByRole('button', { name: 'Nouvelle demande' }).click()
  d = modal(C.page)
  await d.locator('select').first().selectOption({ label: 'Ngoy Sarah' })
  await d.getByLabel('Type').selectOption({ label: 'Demande de congé' })
  await d.locator('textarea').fill('Congé annuel')
  await d.getByRole('button', { name: 'Envoyer' }).click()
  await d.waitFor({ state: 'detached' })
  await C.page.getByText('Congé', { exact: true }).waitFor()
  await C.page.getByRole('button', { name: 'Approuver' }).click()
  await C.page.getByText('Approuvée').waitFor()
  await C.page.goto(BASE + '/attendance')
  await C.page.getByRole('button', { name: 'Clôturer la journée' }).click()
  await C.page.getByText('2 absence(s) enregistrée(s)').waitFor()
  assert(sql(`select string_agg(p.last_name || ':' || a.status, ',' order by p.last_name) from attendance a join people p on p.id=a.person_id where a.org_id='${coId}'`) === 'Lukusa:absent,Ngoy:leave', 'statuts après clôture inattendus')
  // Heures supplémentaires : départ après l'heure de fin
  sql(`update organizations set default_start_time='00:00', default_end_time=greatest((now() at time zone 'Africa/Kinshasa')::time - interval '45 minutes', time '00:01'), min_scan_interval_minutes=0 where id='${coId}'`)
  sql(`delete from attendance where org_id='${coId}' and person_id=(select id from people where org_id='${coId}' and last_name='Lukusa')`)
  const hrTok = await login(HR)
  const lukusa = sql(`select qr_token from people where org_id='${coId}' and last_name='Lukusa'`)
  await rpc(hrTok, 'record_scan', { p_org: coId, p_value: lukusa, p_method: 'qr' })
  r = await rpc(hrTok, 'record_scan', { p_org: coId, p_value: lukusa, p_method: 'qr' })
  const ot = Number(sql(`select overtime_minutes from attendance where org_id='${coId}' and person_id=(select id from people where org_id='${coId}' and last_name='Lukusa')`))
  assert(r.body.result === 'check_out' && ot >= 44 && ot <= 46, `heures sup. attendues ~45 min, obtenu ${ot}`)
  ok('entreprise : responsable hiérarchique, congé approuvé -> statut « congé » à la clôture, heures supplémentaires calculées (' + ot + ' min)')

  await browser.close()
  const real = errors.filter((e) => !/Failed to load resource: the server responded with a status of (4\d\d|503)/.test(e))
  console.log(real.length ? '\nERREURS NAVIGATEUR :\n' + real.join('\n') : '\nAucune erreur JavaScript dans le navigateur.')
})().catch((e) => { console.error(`✘ ÉCHEC (après l'étape ${step}) :`, e.message); console.error(errors.join('\n')); process.exit(1) })
