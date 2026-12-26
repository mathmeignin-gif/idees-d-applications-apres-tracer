// Les séances types dans un iPhone simulé. Usage : node tests/e2e-types.mjs [dossier captures]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium, devices: { 'iPhone 13': { defaultBrowserType, ...iphone } } } = createRequire(import.meta.url)('playwright');

const [shots] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const PORT = +(process.env.E2E_PORT ?? 8125);
const server = spawn(process.execPath, [new URL('../tools/serve.mjs', import.meta.url).pathname], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch();
const set = (r, k) => ({ r, k, x: 0, rpe: null, t: null });
const FILE = { app: 'seance', v: 1, exos: [], clients: [{ id: 'c-zoe', name: 'Zoé', avoid: { bucheron: 'Cervicales' }, tune: {}, up: 1 }, { id: 'c-max', name: 'Max', avoid: {}, tune: {}, up: 1 }],
  seances: [{ id: 's-1', client: 'c-zoe', date: '2026-01-05', start: null, end: 1, up: 1, items: [{ exo: 'presse', note: 'secret', sets: [set(20, 20), set(15, 40), set(15, 55)] }, { exo: 'iso-chaise', note: '', sets: [set(45, 0), set(45, 0)] }] }] };

try {
  const page = await (await browser.newContext({ ...iphone, viewport: { width: 390, height: 797 }, deviceScaleFactor: 1, locale: 'fr-FR', serviceWorkers: 'block' })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const act = (name, more = '') => page.locator(`[data-act="${name}"]${more}`).first();
  const text = () => page.evaluate(() => document.body.innerText.replace(/[\u00a0\u202f]/g, ' '));
  const see = (t) => page.waitForFunction((x) => document.body.innerText.replace(/[\u00a0\u202f]/g, ' ').toLowerCase().includes(x), t.toLowerCase(), { timeout: 3000 }).catch(() => assert.fail(`on doit lire « ${t} »`));
  const cards = (names) => page.waitForFunction((n) => [...document.querySelectorAll('.card strong')].map((e) => e.innerText).join() === n, names.join(), { timeout: 3000 })
    .catch(async () => assert.fail(`${names.join()} attendu, ${await page.locator('.card strong').allInnerTexts()} affiché`));
  const wide = async () => assert.ok(await page.evaluate(() => document.querySelector('#view').scrollWidth <= innerWidth), 'rien ne dépasse en largeur');
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
  const add = async (q) => { await page.fill('[data-input=pick]', q); await act('picked').click(); };
  const open = async (name) => { if (await act('leave').count()) await act('leave').click(); await page.locator('[data-go=home]').click(); await page.locator('[data-act=client]', { hasText: name }).click(); };

  await page.goto(`http://localhost:${PORT}/`);
  await page.locator('[data-change=import]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FILE)) });
  await see('Importé : 2 clients, 1 séance');

  // Sans séance type, le bouton du client propose d'en créer une
  await open('Zoé');
  await act('use-modele').click();
  await see('Pas encore de séance type');
  await page.locator('#ask .main').click();
  await page.fill('#ask-input', 'Full body <A>');
  await page.locator('#ask .main').click();

  // Plusieurs exercices à la suite ; un second appui annule une erreur
  await add('leg extension');
  await add('presse etage');
  await add('crunch au sol');
  await add('crunch au sol');
  await add('bucheron');
  await see('Terminé (3)');
  await shot('t1-choix');
  await page.locator('.pickbar button').click();
  await cards(['Leg extension', 'Presse inclinée', 'Rowing à l’haltère (bûcheron)']);
  await act('move', '[data-n="1"][data-d="-1"]').click();
  await cards(['Presse inclinée', 'Leg extension', 'Rowing à l’haltère (bûcheron)']);
  await page.locator('[data-save=plan]').first().pressSequentially('3 × 12, tempo lent');
  await see('Enregistré');
  await wide();
  await page.reload();
  await page.locator('[data-go=modeles]').click();
  await see('Presse inclinée, Leg extension, Rowing');
  await act('modele').click();
  assert.equal(await page.locator('[data-save=plan]').first().inputValue(), '3 × 12, tempo lent');
  await shot('t2-type');

  // Import chez un client : l'exercice à éviter est signalé, et enlevé
  await open('Zoé');
  await shot('t3-client');
  await act('use-modele').click();
  await shot('t4-import');
  await act('picked-modele').click();
  await see('Rowing à l’haltère (bûcheron) (Cervicales)');
  await shot('t5-alerte');
  await page.getByRole('button', { name: 'L’enlever de la séance' }).click();
  await see('Prévu : 3 × 12, tempo lent');
  await see('20 × 20 kg');
  assert.ok(!(await text()).toLowerCase().includes('bûcheron'));
  assert.equal(await page.inputValue('#k'), '20', 'la charge vient de la dernière séance du client');
  await shot('t6-seance');
  await wide();
  await act('validate').click();
  await act('next').click();
  await page.waitForFunction(() => document.querySelector('.exo').innerText.toLowerCase() === 'leg extension');

  // Séance en cours : seuls les exercices manquants s'ajoutent, cette fois en gardant celui à éviter
  await act('leave').click();
  await see('Ajouter une séance type');
  await act('use-modele').click();
  await act('picked-modele').click();
  await page.getByRole('button', { name: 'Le garder quand même' }).click();
  await see('Rowing à l’haltère (bûcheron)');
  await act('leave').click();
  await act('use-modele').click();
  await act('picked-modele').click();
  await see('Tous ces exercices sont déjà dans la séance');
  await act('start').click();
  await act('finish').click();
  await page.locator('#ask .main').click();
  assert.ok(!(await page.inputValue('#recap')).includes('tempo lent'), 'la consigne ne part pas au client');

  // Un autre client, depuis une séance vide : rien à éviter, et la séance type est intacte
  await open('Max');
  await act('start').click();
  await see('Choisir un exercice');
  await act('use-modele').click();
  await act('picked-modele').click();
  await see('Première fois avec Max');
  await see('Prévu : 3 × 12, tempo lent');
  assert.ok((await text()).includes('bûcheron'));

  // Depuis une séance déjà faite : reps copiées, sans charge ni remarque
  await open('Zoé');
  await page.locator('[data-act=open]').last().click();
  await act('to-modele').click();
  await page.fill('#ask-input', 'Jambes');
  await page.locator('#ask .main').click();
  await cards(['Presse inclinée', 'Gainage ISO à la chaise romaine']);
  assert.deepEqual(await page.locator('[data-save=plan]').evaluateAll((l) => l.map((i) => i.value)), ['3 × 15-20', '2 × 45 s']);
  assert.ok(!(await text()).includes('secret'));

  // Retirer, renommer, supprimer
  await act('pull', '[data-n="1"]').click();
  await see('Retirer cet exercice');
  await page.locator('#ask .main').click();
  await cards(['Presse inclinée']);
  await act('name-modele').click();
  await page.fill('#ask-input', 'Bas du corps');
  await page.locator('#ask .main').click();
  await see('Bas du corps');
  await page.locator('[data-go=modeles]').click();
  await shot('t7-liste');
  await wide();

  // Sauvegarde et restauration
  await page.locator('[data-go=settings]').click();
  await see('2 séances types');
  const [dl] = await Promise.all([page.waitForEvent('download'), act('export').click()]);
  const saved = readFileSync(await dl.path());
  await page.locator('[data-go=modeles]').click();
  for (let i = 0; i < 2; i++) { await act('modele').click(); await act('del-modele').click(); await page.locator('#ask .main').click(); await see('Nouvelle séance type'); }
  await see('Prépare ici');
  await page.locator('[data-go=settings]').click();
  await page.locator('[data-change=import]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: saved });
  await see('2 séances types');
  await page.locator('[data-go=modeles]').click();
  await see('Full body <A>');
  assert.deepEqual(errors, []);
  console.log('Séances types : tout est bon');
} finally {
  await browser.close();
  server.kill();
}
