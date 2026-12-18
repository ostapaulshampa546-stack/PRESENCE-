// Test de bout en bout de SMART PRESENCE (navigateur réel + pile Supabase locale).
// Prérequis : `supabase start`, `npm run dev` (port 5173), psql dans le PATH, Playwright installé.
// Lancement : node web/e2e/e2e.cjs
const { chromium } = require('playwright')
const fs = require('fs')
const zlib = require('zlib')
const { execSync } = require('child_process')
const BASE = 'http://127.0.0.1:5173'
const SHOTS = process.env.SHOTS_DIR || require('path').join(__dirname, '../../docs/screenshots')
const PHOTO = require('path').join(require('os').tmpdir(), 'sp-e2e-photo.png')
const sql = (q) => execSync(`psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim()
const stamp = Date.now()
const ADMIN = `admin${stamp}@ecole.test`, PROF = `prof${stamp}@ecole.test`, PUPIL = `eleve${stamp}@ecole.test`
const PWD = 'Motdepasse2026'
const errors = []
// Petite photo PNG générée pour tester l'envoi dans le stockage
;(function writePng() {
  const w = 120, h = 120
  const raw = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from([40, 90, 200]))])))
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  fs.writeFileSync(PHOTO, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
})()
let step = 0
const ok = (m) => console.log(`✔ ${++step}. ${m}`)

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1, ...opts })
  const page = await ctx.newPage()
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()} @ ${m.location().url}`) })
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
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
const modal = (page) => page.getByRole('dialog')
const imagesLoaded = (page) => page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 })

;(async () => {
  const browser = await chromium.launch()
  const { page } = await newPage(browser)

  // ---- Validation du formulaire d'inscription
  await page.goto(BASE + '/signup')
  await page.getByLabel('Nom complet').fill('Jean Admin')
  await page.getByLabel('Adresse e-mail').fill(ADMIN)
  await page.getByLabel('Mot de passe', { exact: true }).fill('court')
  await page.getByLabel('Confirmer le mot de passe').fill('court')
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await page.getByText('au moins 8 caractères').waitFor()
  ok('validation : mot de passe trop court refusé')

  await signup(page, 'Jean Admin', ADMIN)
  await page.waitForURL('**/onboarding')
  ok('inscription -> page de création d\'établissement')

  await page.getByRole('button', { name: 'Enregistrer l\'établissement' }).click()
  if (!(await page.getByPlaceholder('Ex. École Sainte Marie').evaluate((el) => el.matches(':invalid')))) throw new Error('nom vide accepté')
  await page.getByPlaceholder('Ex. École Sainte Marie').fill('École Sainte Marie')
  await page.getByLabel('Province').selectOption('Kinshasa')
  await page.getByLabel('Commune').fill('Gombe')
  await page.getByPlaceholder('Ex. 12, av. de la Paix, Q. Matonge').fill('12, av. de la Paix')
  await page.getByPlaceholder('+243 97 123 4567').fill('+243 97 123 4567')
  await page.screenshot({ path: `${SHOTS}/01-creation-etablissement.png` })
  await page.getByRole('button', { name: 'Enregistrer l\'établissement' }).click()
  await page.waitForURL('**/structure')
  const orgId = sql(`select id from organizations where name='École Sainte Marie' and created_by=(select id from auth.users where email='${ADMIN}')`)
  // Horaire par défaut couvrant toute la journée pour un test déterministe (arrivée sans retard)
  sql(`update organizations set default_start_time=greatest((now() at time zone 'Africa/Kinshasa')::time - interval '5 minutes', time '00:00'), default_end_time='23:59', min_scan_interval_minutes=5, working_days='{1,2,3,4,5,6,7}' where id='${orgId}'`)
  ok('établissement créé (validation du nom vérifiée)')

  // ---- Structure
  await page.getByRole('button', { name: /Ajouter : classe/ }).click()
  await modal(page).getByPlaceholder('Ex. 1ère Primaire A').fill('1ère Primaire A')
  await modal(page).locator('input.font-mono').fill('1p')
  await modal(page).getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByText('1ère Primaire A').first().waitFor()
  ok('classe créée')

  // ---- Membres
  await page.goto(BASE + '/people')
  const pupils = [['Kabila', 'Tshibanda', 'Grâce'], ['Luhata', '', 'Daniel'], ['Mbuyi', '', 'Esther']]
  for (const [i, [l, m, f]] of pupils.entries()) {
    await page.getByRole('button', { name: 'Nouveau' }).click()
    const d = modal(page)
    if (i === 0) {
      await d.getByRole('button', { name: 'Enregistrer le membre' }).click()
      await d.getByText('Le nom est obligatoire').waitFor()
      await d.locator('input[type=file]').setInputFiles(PHOTO)
    }
    await d.getByLabel(/^Nom \*/).fill(l)
    if (m) await d.getByLabel(/^Postnom/).fill(m)
    await d.getByLabel(/^Prénom \*/).fill(f)
    await d.getByLabel(/^Classe \*/).selectOption({ label: '1ère Primaire A (Classe)' })
    await d.getByRole('button', { name: 'Enregistrer le membre' }).click()
    await d.waitFor({ state: 'detached' })
  }
  await page.getByText('Mbuyi Esther').waitFor()
  const photo = sql(`select photo_path from people where org_id='${orgId}' and last_name='Kabila'`)
  if (!photo) throw new Error('photo non enregistrée')
  ok('3 élèves enregistrés, photo envoyée dans le stockage : ' + photo.split('/').slice(1).join('/'))

  await page.getByRole('button', { name: 'Générer les matricules' }).click()
  await page.getByText('3 matricule(s) générés avec succès').waitFor()
  await page.getByText('1P-001/').first().waitFor()
  await page.screenshot({ path: `${SHOTS}/02-membres-matricules.png` })
  ok('matricules générés : ' + sql(`select string_agg(matricule, ', ' order by matricule) from people where org_id='${orgId}'`))

  // ---- Cartes
  await page.goto(BASE + '/cards')
  await page.locator('canvas').first().waitFor()
  await imagesLoaded(page)
  await page.screenshot({ path: `${SHOTS}/03-cartes-qr.png` })
  ok(`cartes QR affichées (${await page.locator('canvas').count()} QR codes)`)

  // ---- Scanner
  const token = sql(`select qr_token from people where org_id='${orgId}' and last_name='Kabila'`)
  await page.goto(BASE + '/scan')
  await page.getByLabel('Contenu du QR code').fill('SP1:' + token)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Arrivée enregistrée').waitFor()
  await imagesLoaded(page)
  await page.screenshot({ path: `${SHOTS}/04-scan-present.png` })
  ok('scan QR -> arrivée enregistrée')
  await page.getByLabel('Contenu du QR code').fill('SP1:' + token)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Double pointage refusé').waitFor()
  ok('second scan immédiat -> double pointage refusé')
  await page.getByLabel('Contenu du QR code').fill('SP1:faux')
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Carte ou identifiant inconnu').waitFor()
  ok('QR inconnu -> refusé')
  await page.getByRole('button', { name: 'Matricule' }).click()
  const mat = sql(`select matricule from people where org_id='${orgId}' and last_name='Luhata'`)
  await page.locator('#manual').fill(mat.toLowerCase())
  await page.keyboard.press('Enter')
  await page.getByText('Luhata Daniel').first().waitFor()
  ok('pointage par matricule (' + mat + ')')
  // Départ : simuler une arrivée il y a 10 min
  sql(`update attendance set check_in = now() - interval '10 minutes' where person_id=(select id from people where org_id='${orgId}' and last_name='Kabila')`)
  await page.getByRole('button', { name: 'QR code' }).click()
  await page.getByLabel('Contenu du QR code').fill('SP1:' + token)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Départ enregistré').waitFor()
  ok('scan après l\'intervalle -> départ enregistré')

  // ---- Présences
  await page.goto(BASE + '/attendance')
  await page.getByLabel('Statut de Mbuyi Esther').waitFor()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Clôturer la journée' }).click()
  await page.getByText('1 absence(s) enregistrée(s)').waitFor()
  await page.getByLabel('Statut de Mbuyi Esther').waitFor()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}/05-tableau-presences.png` })
  ok('clôture de journée : 1 absent enregistré')

  // ---- Demande de justification + approbation
  await page.goto(BASE + '/requests')
  await page.getByRole('button', { name: 'Nouvelle demande' }).click()
  await modal(page).locator('select').first().selectOption({ label: 'Mbuyi Esther (' + sql(`select matricule from people where org_id='${orgId}' and last_name='Mbuyi'`) + ')' })
  await modal(page).locator('textarea').fill('Rendez-vous médical')
  await modal(page).getByRole('button', { name: 'Envoyer' }).click()
  await page.getByText('Rendez-vous médical').waitFor()
  await page.getByRole('button', { name: 'Approuver' }).click()
  await page.getByText('Demande approuvée').first().waitFor()
  const st = sql(`select status from attendance where person_id=(select id from people where org_id='${orgId}' and last_name='Mbuyi')`)
  if (st !== 'excused') throw new Error('statut attendu excused, obtenu ' + st)
  ok('justification approuvée -> absence transformée en « excusé »')

  // ---- Tableau de bord
  await page.goto(BASE + '/')
  await page.getByText('Effectif total').waitFor()
  await page.getByText('Historique des pointages').waitFor()
  await page.waitForTimeout(2000)
  await imagesLoaded(page)
  const present = await page.locator('text=Présents').first().locator('..').locator('div.text-2xl').textContent()
  await page.screenshot({ path: `${SHOTS}/06-tableau-de-bord.png`, fullPage: true })
  ok('tableau de bord : présents = ' + present)

  const res = execSync(`curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:54321/rest/v1/rpc/dashboard_stats -H 'apikey: sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' -H 'Content-Type: application/json' -d '{"p_org":"${orgId}"}'`).toString()
  if (res === '200') throw new Error('statistiques accessibles sans connexion')
  ok('statistiques refusées à un visiteur non connecté (HTTP ' + res + ')')

  // ---- Rapports & assistant
  await page.goto(BASE + '/reports')
  await page.getByText('Analyse et recommandations').waitFor()
  await page.screenshot({ path: `${SHOTS}/07-rapports.png`, fullPage: true })
  ok('rapports affichés')
  await page.goto(BASE + '/assistant')
  await page.getByText('Analyse automatique (30 j)').waitFor()
  await page.getByText(/taux de présence/i).first().waitFor()
  await page.getByLabel('Votre question').fill('Résume les présences')
  await page.getByRole('button', { name: 'Envoyer' }).click()
  const aiMsg = await page.getByRole('alert').first().textContent({ timeout: 30000 })
  ok('assistant IA : analyse locale OK ; appel IA sans clé -> message : « ' + aiMsg.trim() + ' »')

  // ---- Paramètres
  await page.goto(BASE + '/settings')
  await page.getByLabel('Tolérance de retard (min)').fill('15')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await page.getByText('Paramètres enregistrés').waitFor()
  if (sql(`select late_tolerance_minutes from organizations where id='${orgId}'`) !== '15') throw new Error('paramètre non sauvegardé')
  await page.getByText("Journal d'activité").waitFor()
  await page.screenshot({ path: `${SHOTS}/08-parametres.png`, fullPage: true })
  ok('paramètres sauvegardés ; journal d\'activité : ' + sql(`select count(*) from audit_logs where org_id='${orgId}'`) + ' entrées')

  // ---- Invitations
  await page.goto(BASE + '/users')
  for (const [email, role, person] of [[PROF, 'Enseignant', null], [PUPIL, 'Élève', 'Kabila Tshibanda Grâce']]) {
    await page.getByRole('button', { name: 'Inviter' }).click()
    const d = modal(page)
    await d.locator('input[type=email]').fill(email)
    await d.locator('select').first().selectOption({ label: role })
    if (person) await d.locator('select').nth(1).selectOption({ label: new RegExp(person) }).catch(async () => {
      const opt = await d.locator('select').nth(1).locator('option', { hasText: person }).getAttribute('value')
      await d.locator('select').nth(1).selectOption(opt)
    })
    await d.getByRole('button', { name: 'Inviter' }).click()
    await d.waitFor({ state: 'detached' })
  }
  await page.getByText('Invitations en attente').waitFor()
  ok('2 invitations créées (enseignant, élève lié à sa fiche)')

  // ---- Enseignant
  const t = await newPage(browser)
  await signup(t.page, 'Paul Prof', PROF)
  await t.page.getByText('Effectif total').waitFor()
  const menu = await t.page.locator('aside nav').innerText()
  if (menu.includes('Utilisateurs') || menu.includes('Cartes QR')) throw new Error('menu enseignant trop large')
  await t.page.goto(BASE + '/users')
  await t.page.waitForURL(BASE + '/')
  ok('enseignant : accès au tableau de bord, pas aux utilisateurs/cartes (redirigé)')

  // ---- Élève (mobile)
  const s = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await signup(s.page, 'Grâce Kabila', PUPIL)
  await s.page.waitForURL('**/me')
  await s.page.getByText('Historique (90 derniers jours').waitFor()
  await s.page.locator('canvas').waitFor()
  await imagesLoaded(s.page)
  await s.page.screenshot({ path: `${SHOTS}/09-espace-eleve-mobile.png`, fullPage: true })
  await s.page.goto(BASE + '/people')
  await s.page.waitForURL('**/me')
  ok('élève (mobile) : voit sa carte et son historique, accès aux listes refusé')

  // ---- Isolation entre organisations (autre client SaaS)
  const o = await newPage(browser)
  await signup(o.page, 'Marie RH', `rh${stamp}@entreprise.test`)
  await o.page.waitForURL('**/onboarding')
  await o.page.getByRole('button', { name: /Entreprise/ }).click()
  await o.page.getByPlaceholder('Ex. École Sainte Marie').fill('Congo Services SA')
  await o.page.getByRole('button', { name: 'Enregistrer l\'établissement' }).click()
  await o.page.waitForURL('**/structure')
  await o.page.getByText('Départements & services').first().waitFor()
  await o.page.goto(BASE + '/people')
  await o.page.getByText('Aucun membre trouvé').waitFor()
  await o.page.goto(BASE + '/scan')
  await o.page.getByLabel('Contenu du QR code').fill('SP1:' + token)
  await o.page.getByRole('button', { name: 'Valider' }).click()
  await o.page.getByText('Carte ou identifiant inconnu').waitFor()
  ok('entreprise : vocabulaire adapté, aucune donnée de l\'école visible, carte de l\'école inconnue chez elle')

  // ---- Mobile : tableau de bord admin
  const m = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await m.page.goto(BASE + '/login')
  await m.page.getByLabel('Adresse e-mail').fill(ADMIN)
  await m.page.getByLabel('Mot de passe', { exact: true }).fill(PWD)
  await m.page.getByRole('button', { name: 'Se connecter' }).click()
  await m.page.getByText('Effectif total').waitFor()
  await m.page.waitForTimeout(600)
  await m.page.screenshot({ path: `${SHOTS}/10-tableau-de-bord-mobile.png` })
  await m.page.goto(BASE + '/login')
  ok('connexion admin sur mobile')

  await browser.close()
  const real = errors.filter((e) => !/Failed to load resource: the server responded with a status of (4\d\d|503)/.test(e))
  console.log(real.length ? '\nERREURS NAVIGATEUR :\n' + real.join('\n') : '\nAucune erreur JavaScript dans le navigateur.')
  console.log('Erreurs HTTP attendues (refus contrôlés) : ' + (errors.length - real.length))
  if (process.env.SHOW_EXPECTED) console.log(errors.filter((e) => !real.includes(e)).join('\n'))
})().catch((e) => { console.error('✘ ÉCHEC :', e.message); console.error(errors.join('\n')); process.exit(1) })
