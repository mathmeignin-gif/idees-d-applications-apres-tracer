// Une séance complète dans un iPhone simulé. Usage : node tests/e2e.mjs [dossier captures] [fichier à importer]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium, devices: { 'iPhone 13': { defaultBrowserType, ...iphone } } } = createRequire(import.meta.url)('playwright');

const [shots, extra] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const PORT = +(process.env.E2E_PORT ?? 8124);
const server = spawn(process.execPath, [new URL('../tools/serve.mjs', import.meta.url).pathname], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch();
const errors = [];
const set = (r, k) => ({ r, k, x: 0, rpe: null, t: null });
const FILE = { app: 'seance', v: 1, exos: [], clients: [{ id: 'c-zoe', name: 'Zoé <b>', avoid: { 'chest-guidee-etage': 'Cervicales' }, tune: { presse: 'Siège 3' }, up: 1 }],
  seances: [{ id: 's-1', client: 'c-zoe', date: '2026-01-05', start: null, end: 1, up: 1, items: [{ exo: 'presse', note: 'Genoux dans l’axe', sets: [set(20, 20), set(15, 40), set(16, 55)] }, { exo: 'crunch', note: '', sets: [set(20, 0)] }] }] };

try {
  const ctx = await browser.newContext({ ...iphone, viewport: { width: 390, height: 797 }, locale: 'fr-FR', acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    window.links = [];
    indexedDB.open = (...a) => { const r = open(...a); r.addEventListener('success', () => window.links.push(r.result)); return r; };
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const act = (name, more = '') => page.locator(`[data-act="${name}"]${more}`).first();
  const see = (text) => page.waitForFunction((t) => document.body.innerText.replace(/[\u00a0\u202f]/g, ' ').toLowerCase().includes(t), text.toLowerCase(), { timeout: 3000 })
    .catch(() => assert.fail(`on doit lire « ${text} »`));
  const series = (n) => page.waitForFunction((k) => document.querySelectorAll('.done li').length === k, n, { timeout: 3000 }).catch(() => assert.fail(`on attend ${n} série(s)`));
  const holds = (sel, v) => page.waitForFunction(([q, x]) => document.querySelector(q)?.value === x, [sel, v], { timeout: 3000 }).catch(async () => assert.fail(`${sel} : ${await page.inputValue(sel)} au lieu de ${v}`));
  const wide = async () => assert.ok(await page.evaluate(() => document.querySelector('#view').scrollWidth <= innerWidth), 'rien ne dépasse en largeur');
  const importJson = (buffer) => page.locator('[data-change=import]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer });
  const quick = () => page.waitForTimeout(520); // délai anti double appui

  // Premier lancement et import
  await page.goto(`http://localhost:${PORT}/`);
  await see('Ajoute ton premier client');
  await importJson(Buffer.from('pas une sauvegarde'));
  await see('Import impossible');
  await importJson(Buffer.from(JSON.stringify(FILE)));
  await see('Importé : 1 client, 1 séance');
  await see('Zoé <b>');
  await act('client').click();
  await see('Cervicales');

  // Séance : l'exercice à éviter demande une confirmation
  await act('start').click();
  await act('next').click();
  await page.locator('[data-input=pick]').fill('chest guidée');
  await act('picked').click();
  await see('À éviter pour Zoé');
  await page.getByRole('button', { name: 'Choisir un autre exercice' }).click();
  await page.locator('[data-input=pick]').fill('presse etage');
  await act('picked').click();
  await see('20 × 20 kg');
  await see('Genoux dans l’axe');
  await see('Réglages : Siège 3');
  await holds('#k', '20');
  await holds('#r', '20');

  // Première série, minuteur de 60 s, double appui ignoré
  await act('bump', '[data-f=k][data-d="1"]').click();
  await holds('#k', '22,5');
  await act('validate').dblclick();
  await series(1);
  assert.match(await page.textContent('#left'), /^(1:00|0:5\d)$/);
  await holds('#k', '40');
  await quick();

  // Saisie au clavier, avec une virgule
  await page.fill('#k', '42,5');
  await page.fill('#r', '14');
  await act('more').click();
  await act('rpe', '[data-v="8"]').click();
  await act('extra', '[data-v="2"]').click();
  await act('validate').click();
  await see('14+2 × 42,5 kg');
  await see('RPE 8');
  await quick();

  // Correction et suppression d'une série
  await act('validate').click();
  await series(3);
  await act('edit-set', '[data-i="0"]').click();
  await page.fill('#r', '18');
  await quick();
  await act('validate').click();
  await see('18 × 22,5 kg');
  await act('edit-set', '[data-i="2"]').click();
  await act('edit-delete').click();
  await series(2);
  await page.fill('[data-save=note]', 'Bien mieux');
  await see('Enregistré');
  await wide();

  // Pas de charge, puis ajout à la liste « à éviter » en pleine séance
  await see('par 2,5');
  await act('step-size').click();
  await see('par 4');
  await act('avoid-this').click();
  await page.fill('#ask-input', 'Genou droit');
  await page.locator('#ask .main').click();
  await see('À éviter pour Zoé <b>. Genou droit');

  // Fermeture brutale : tout est encore là
  await page.reload();
  await see('Séance en cours');
  await act('resume').click();
  await see('14+2 × 42,5 kg');
  await holds('[data-save=note]', 'Bien mieux');
  assert.equal(await page.locator('#rest').getAttribute('data-mode'), 'on', 'le repos continue après un redémarrage');

  // Nouvel exercice, au poids du corps, puis retour au premier (superset)
  await act('next').click();
  await see('Avec Zoé');
  await page.locator('[data-input=pick]').fill('Gainage oblique');
  await act('pick-new').click();
  await holds('#k', 'PDC');
  await act('validate').click();
  await see('10 × PDC');
  await act('switch').click();
  await see('Genoux dans l’axe');

  // Fin du repos
  await page.evaluate(() => { for (let i = 0; i < 4; i++) document.querySelector('[data-act="rest-add"][data-d="-15"]')?.click(); });
  await page.waitForTimeout(400);
  await see('Repos terminé');
  await act('rest-stop').click();
  await see('Lancer le repos');

  // Résumé : ni remarque ni RPE. Comme sur iPhone, « Terminer » est touché sans que le champ perde le curseur.
  const iosTap = (name) => page.evaluate((n) => document.querySelector(`[data-act="${n}"]`).click(), name);
  await page.locator('[data-save=note]').press('End');
  await page.locator('[data-save=note]').pressSequentially(' au tempo');
  await iosTap('finish');
  await see('Bien mieux au tempo');
  await see('Bien mieux');
  const recap = (await page.inputValue('#recap')).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(recap, /-> Presse inclinée : 18 reps à 22,5 kg, 14\+2 reps à 42,5 kg/);
  assert.match(recap, /-> Gainage oblique : 10 reps au poids du corps/);
  assert.ok(!/Bien mieux|RPE/.test(recap));
  await wide();

  // Téléphone verrouillé : iOS coupe le stockage, l'appli doit s'en remettre
  await page.evaluate(() => window.links.forEach((l) => l.close()));

  // Remarque de fin de séance et résumé réécrit : gardés après une fermeture brutale
  await page.locator('[data-save=seance]').pressSequentially('Fatigué <i>ce soir</i>');
  await see('Enregistré');
  await page.fill('#recap', 'Super séance Zoé');
  await iosTap('to-client');
  await see('Fatigué <i>ce soir</i>');
  await page.reload();
  await act('client').click();
  await see('Ta remarque');
  await act('open').click();
  await holds('[data-save=seance]', 'Fatigué <i>ce soir</i>');
  await holds('#recap', 'Super séance Zoé');
  await act('fix').click();
  await act('validate').click();
  await act('finish').click();
  await see('La séance a changé');
  await act('auto-recap').click();
  await page.locator('#ask .main').click();
  await page.waitForFunction(() => document.querySelector('#recap').value.startsWith('Séance du'));
  assert.ok(!(await page.inputValue('#recap')).includes('Fatigué'));
  await holds('[data-save=seance]', 'Fatigué <i>ce soir</i>');
  await wide();

  // Refaire la séance, puis l'abandonner vide
  await act('redo').click();
  await see('À faire');
  await see('Genou droit');
  await act('finish').click();
  await see('Aucune série notée');
  await page.locator('#ask .main').click();
  await see('Commencer la séance');

  // Sauvegarde, effacement, restauration
  await page.locator('[data-go=settings]').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), act('export').click()]);
  const saved = readFileSync(await dl.path());
  assert.equal(JSON.parse(saved).seances.length, 2);
  await page.locator('[data-go=home]').click();
  await act('client').click();
  await act('del-client').click();
  await page.locator('#ask .main').click();
  await see('Ajoute ton premier client');
  await importJson(saved);
  await see('Importé : 1 client, 2 séances');
  await act('client').click();
  await see('Gainage oblique');
  await see('Fatigué <i>ce soir</i>');

  // Exercices : recherche et regroupement d'un doublon
  await page.locator('[data-go=exos]').click();
  await page.locator('[data-input=filter]').fill('gainage obl');
  await act('exo').click();
  await act('merge').click();
  await page.locator('[data-input=pick]').fill('planche');
  await act('picked').click();
  await page.locator('#ask .main').click();
  await see('Gainage oblique');
  await see('Planche');
  await page.locator('[data-go=home]').click();
  await act('client').click();
  await act('open').click();
  await see('Planche');
  assert.deepEqual(errors, []);

  // Hors ligne
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  await page.reload();
  await see('Mes clients');
  await ctx.setOffline(false);
  await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
  await page.reload();
  await see('Mes clients');
  await page.waitForLoadState('networkidle');
  await ctx.setOffline(true);
  await page.reload();
  await see('Mes clients');
  await ctx.setOffline(false);
  await ctx.close();

  if (shots && extra) {
    const c2 = await browser.newContext({ ...iphone, viewport: { width: 390, height: 797 }, deviceScaleFactor: 1, locale: 'fr-FR', serviceWorkers: 'block' });
    const p = await c2.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    const tap = (name, more = '') => p.locator(`[data-act="${name}"]${more}`).first().click();
    const shot = (n) => p.screenshot({ path: `${shots}/${n}.png` });
    await p.goto(`http://localhost:${PORT}/`);
    await shot('1-vide');
    await p.locator('[data-change=import]').setInputFiles(extra);
    await p.waitForTimeout(200);
    await shot('2-accueil');
    await tap('client');
    await shot('3-client');
    await tap('start');
    await tap('next');
    await shot('4-choix');
    await p.locator('[data-input=pick]').fill('tir');
    await shot('5-recherche');
    await tap('picked', '[data-id=th-neutre]');
    await shot('6-seance');
    await tap('validate');
    await p.waitForTimeout(520);
    await tap('validate');
    await shot('7-repos');
    await tap('next');
    await p.locator('[data-input=pick]').fill('buch');
    await tap('picked');
    await shot('8-alerte');
    await p.locator('#ask .plain').first().click();
    await tap('more');
    await shot('9-options');
    await p.waitForTimeout(520);
    await tap('validate');
    await tap('finish');
    await p.locator('[data-save=seance]').pressSequentially('Un peu fatigué, cervicales ok. Prévoir plus de tempo sur le tirage.');
    await shot('10-fin');
    await p.evaluate(() => { document.querySelector('#view').scrollTop = 9999; });
    await shot('11-resume');
    await tap('to-client');
    await shot('11b-client');
    await p.locator('[data-go=exos]').click();
    await shot('12-exos');
    await tap('exo');
    await shot('13-exo');
    await p.locator('[data-go=settings]').click();
    await tap('dark');
    await shot('14-reglages');
    await p.locator('[data-go=home]').click();
    await tap('client');
    await tap('open', ' >> nth=1').catch(() => {});
    await shot('15-sombre');
  }
  assert.deepEqual(errors, []);
  console.log('Parcours complet : tout est bon');
} finally {
  await browser.close();
  server.kill();
}
