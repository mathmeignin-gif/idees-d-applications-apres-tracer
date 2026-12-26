import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../js/core.js';
import { SEED } from '../js/library.js';

const exos = new Map(SEED.map((e) => [e.id, e]));
const set = (r, k, x = 0) => ({ r, k, x, rpe: null, t: null });
const ses = (id, date, items, more = {}) => ({ id, client: 'c1', date, start: null, end: 1, up: 1, items: items.map(([exo, sets, note = '']) => ({ exo, sets, note })), ...more });
const nbsp = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('bibliothèque : identifiants uniques et réglages valides', () => {
  assert.equal(new Set(SEED.map((e) => e.id)).size, SEED.length);
  for (const e of SEED) assert.ok(/^[\w-]+$/.test(e.id) && e.name && e.unit in core.UNITS && e.step > 0, e.id);
});

test('affichage des séries', () => {
  assert.equal(nbsp(core.setText(set(15, 27.5))), '15 × 27,5 kg');
  assert.equal(core.setText(set(16, 0, 2)), '16+2 × PDC');
  assert.equal(core.setText(set(null, null)), '? × ?');
  assert.equal(core.setText(set(45, 0), 'sec'), '45 s');
  assert.equal(core.setText(set(2, 0), 'ar'), '2 allers-retours');
  assert.equal(core.setText(set(1, 0), 'ar'), '1 aller-retour');
});

test('dernière perf : la plus récente, sans la séance en cours ni les suivantes', () => {
  const list = [
    ses('a', '2026-12-01', [['presse', [set(10, 20)], 'attention']]),
    ses('b', '2026-12-10', [['presse', [set(12, 30)]]]),
    ses('c', '2026-12-20', [['presse', [set(15, 40)]]]),
    ses('d', '2026-12-10', [['presse', [set(99, 99)]]], { client: 'autre' }),
  ];
  assert.equal(core.lastPerf(core.past(list, 'c1', 'presse')).seance.id, 'c');
  const before = core.past(list, 'c1', 'presse', list[2]);
  assert.equal(core.lastPerf(before).seance.id, 'b');
  assert.equal(core.lastNote(before).item.note, 'attention');
  assert.equal(core.lastPerf(core.past(list, 'c1', 'presse', list[0])), null);
});

test('valeurs proposées : même série la dernière fois, sinon la précédente', () => {
  const last = { item: { sets: [set(20, 20), set(15, 40)] } };
  assert.deepEqual(core.suggest([], last), { r: 20, k: 20, x: 0, rpe: null });
  assert.deepEqual(core.suggest([set(20, 25)], last), { r: 15, k: 40, x: 0, rpe: null });
  assert.deepEqual(core.suggest([set(20, 25), set(14, 45)], last), { r: 14, k: 45, x: 0, rpe: null });
  assert.deepEqual(core.suggest([], null), { r: 10, k: 0, x: 0, rpe: null });
});

test('progrès : charge, puis reps à charge égale, jamais de recul', () => {
  const p = (a, b, u) => nbsp(core.progress({ sets: a }, { sets: b }, u));
  assert.equal(p([set(10, 42.5)], [set(10, 40)]), '+2,5 kg');
  assert.equal(p([set(12, 40)], [set(10, 40)]), '+2 reps');
  assert.equal(p([set(12, 30)], [set(10, 40)]), '');
  assert.equal(p([set(12, null)], [set(10, 40)]), '');
  assert.equal(p([set(50, 0)], [set(45, 0)], 'sec'), '+5 s');
});

test('résumé client : regroupe les séries et ne montre ni remarque ni RPE', () => {
  const s = ses('b', '2026-12-28', [['leg-extension', [set(15, 27.5), set(15, 27.5), set(12, 30)], 'secret du coach'], ['crunch', [set(20, 0)]], ['presse', []]]);
  s.items[0].sets[0].rpe = 9;
  s.note = 'remarque du coach';
  const prev = ses('a', '2026-12-10', [['leg-extension', [set(15, 27.5)]]]);
  assert.equal(nbsp(core.recap(s, { clientName: 'Zoé', exos, seances: [prev, s] })),
    'Séance du lundi 28 décembre\n\n-> Leg extension : 2 × 15 reps à 27,5 kg, 12 reps à 30 kg (+2,5 kg par rapport à la dernière fois)\n-> Crunch au sol : 20 reps au poids du corps\n\nBravo Zoé !');
});

test('recherche : abréviations du coach, accents et ordre', () => {
  const first = (q) => core.search(SEED, q)[0]?.id;
  for (const [q, id] of Object.entries({
    bench: 'dc-barre', 'DC barre': 'dc-barre', 'Tir. Vers. large': 'tv-large', 'tir vers pro': 'tv-large', 'dips machine': 'dips-machine', 'Dips droit': 'dips-machine',
    'ext corde': 'ext-corde', SDT: 'sdt', 'leg curl assis': 'leg-curl-assis', developpe: 'dc-barre', 'curl pupitre hal': 'curl-pupitre', bucheron: 'bucheron', 'reverse fly': 'reverse-fly',
    'iso lateral row': 'iso-row-neutre', 'presse etage': 'presse',
  })) assert.equal(first(q), id, q);
  assert.deepEqual(core.search(SEED, 'zzz'), []);
});

test('réunir deux exercices : séances, alertes et réglages suivent', () => {
  const db = {
    exos: new Map([['a', { id: 'a', name: 'Tir large', alias: [] }], ['b', { id: 'b', name: 'Tirage', alias: ['tv'] }]]),
    clients: [{ id: 'c1', avoid: { a: 'épaule' }, tune: {} }, { id: 'c2', avoid: {}, tune: {} }],
    seances: [ses('1', '2026-12-01', [['a', [set(10, 20)], 'x'], ['b', [set(8, 25)], 'y']]), ses('2', '2026-12-02', [['b', [set(9, 9)]]])],
  };
  const m = core.mergeExos(db, 'a', 'b');
  assert.deepEqual(m.exo.alias, ['tv', 'Tir large']);
  assert.deepEqual(m.exo.merged, ['a']);
  assert.deepEqual(m.clients.map((c) => c.avoid), [{ b: 'épaule' }]);
  assert.equal(m.seances.length, 1);
  assert.deepEqual(m.seances[0].items.map((i) => [i.exo, i.sets.length, i.note]), [['b', 2, 'x / y']]);
  assert.equal(db.seances[0].items[0].sets.length, 1, 'les fiches d’origine ne bougent pas');
});

test('sauvegarde : aller-retour fidèle, et l’import n’efface rien de plus récent', () => {
  const db = { clients: [{ id: 'c1', name: 'Zoé', avoid: { presse: 'genou' }, tune: { presse: 'siège 3' }, up: 5 }], exos, seances: [{ ...ses('s1', '2026-12-01', [['presse', [set(10, 20, 2)], 'note']]), undated: false, note: 'fatigué', msg: 'mon texte', auto: 'texte auto' }],
    modeles: [{ id: 'm1', name: 'Full body A', up: 3, items: [{ exo: 'presse', plan: '3 × 12' }, { exo: 'crunch', plan: '' }] }] };
  db.seances[0].items[0].plan = '3 × 10';
  const file = core.readBackup(JSON.stringify(core.backup(db)));
  assert.deepEqual(file.clients, db.clients);
  assert.deepEqual(file.seances, db.seances);
  assert.deepEqual(file.exos, SEED);
  assert.deepEqual(file.modeles, db.modeles);
  const empty = core.planImport({ clients: [], exos, seances: [] }, file);
  assert.deepEqual([empty.clients.length, empty.exos.length, empty.seances.length, empty.modeles.length], [1, 0, 1, 1]);
  const newer = core.planImport({ clients: [{ ...db.clients[0], name: 'Zoé B', up: 9 }], exos, seances: db.seances }, file);
  assert.deepEqual([newer.clients.length, newer.seances.length], [0, 0]);
});

test('import : un exercice déjà réuni est reconnu', () => {
  const mine = new Map([['b', { id: 'b', name: 'B', alias: [], merged: ['a'] }]]);
  const file = { clients: [{ id: 'c', avoid: { a: '' }, tune: {}, up: 1 }], exos: [{ id: 'a', up: 9 }], seances: [ses('1', '2026-12-01', [['a', [set(1, 1)]]])] };
  const plan = core.planImport({ clients: [], exos: mine, seances: [] }, file);
  assert.deepEqual(plan.exos, []);
  assert.deepEqual(plan.clients[0].avoid, { b: '' });
  assert.equal(plan.seances[0].items[0].exo, 'b');
});

test('import : refuse un autre fichier ou un fichier abîmé', () => {
  for (const raw of ['', '{}', '[]', '{"app":"autre"}', 'null']) assert.throws(() => core.readBackup(raw), /pas une sauvegarde/);
  const bad = (seances, clients = []) => JSON.stringify({ app: 'seance', clients, exos: [], seances });
  assert.throws(() => core.readBackup(bad([{ id: 's', client: 'c', date: 'hier', items: [] }])), /abîmé/);
  assert.throws(() => core.readBackup(bad([], [{ id: '"><img src=x>', name: 'x' }])), /abîmé/);
  const ok = core.readBackup(bad([{ id: 's', client: 'c', date: '2026-01-01', items: [{ exo: 'x', sets: [{ r: '<b>', k: -4 }] }] }]));
  assert.deepEqual(ok.seances[0].items[0].sets[0], { r: null, x: 0, k: null, rpe: null, t: null });
});

test('consigne tirée d’une séance : séries et reps, jamais la charge', () => {
  assert.equal(core.planText([set(12, 40), set(12, 45), set(12, 50)]), '3 × 12');
  assert.equal(core.planText([set(20, 40), set(15, 45), set(null, 50)]), '3 × 15-20');
  assert.equal(core.planText([set(45, 0), set(45, 0)], 'sec'), '2 × 45 s');
  assert.equal(core.planText([set(null, 0)]), '');
  assert.equal(core.planText([]), '');
});

test('séances types : suivent un exercice réuni, et une vieille sauvegarde sans elles s’importe', () => {
  const two = new Map([['a', { id: 'a', name: 'A', alias: [] }], ['b', { id: 'b', name: 'B', alias: [] }]]);
  const modeles = [{ id: 'm', name: 'M', items: [{ exo: 'a', plan: '3 × 8' }, { exo: 'b', plan: '' }, { exo: 'c', plan: '' }] }, { id: 'n', name: 'N', items: [{ exo: 'c', plan: '' }] }];
  const m = core.mergeExos({ clients: [], seances: [], exos: two, modeles }, 'a', 'b');
  assert.deepEqual(m.modeles.map((x) => [x.id, x.items]), [['m', [{ exo: 'b', plan: '3 × 8' }, { exo: 'c', plan: '' }]]]);
  assert.deepEqual(core.readBackup('{"app":"seance","clients":[],"exos":[],"seances":[]}').modeles, []);
});
