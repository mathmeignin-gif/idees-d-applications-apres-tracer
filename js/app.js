import * as core from './core.js';
import { ICONS } from './icons.js';
import { GROUPS } from './library.js';
import { db, load, put, remove, saveSettings, settings, state } from './store.js';

const { dateText, num, setText, UNITS } = core;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (name) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

const STEPS = [1, 1.25, 2, 2.5, 4, 5, 10];
const at = { view: 'home', client: null, seance: null, exo: null, modele: null };
let cur = 0; // exercice affiché pendant la séance
let edit = null; // série en cours de correction
let draft = { r: 10, x: 0, k: 0, rpe: null };
let more = false; // RPE et reps en plus dépliés
let filter = '';

const client = (id = at.client) => db.clients.find((c) => c.id === id);
const seance = (id = at.seance) => db.seances.find((s) => s.id === id);
const modele = (id = at.modele) => db.modeles.find((m) => m.id === id);
const exo = (id) => db.exos.get(id) ?? { id, name: 'Exercice supprimé', unit: 'reps', step: 2.5 };
const seancesOf = (id) => db.seances.filter((s) => s.client === id).sort((a, b) => core.byDate(b, a));
const pastOf = (s, exoId) => core.past(db.seances, s.client, exoId, s);
const chips = (sets, unit) => `<span class="sets">${sets.map((s) => `<b>${esc(setText(s, unit))}</b>`).join('')}</span>`;

/* ---------- Messages et questions ---------- */
let toastTimer;
function toast(text, ms = 3500) {
  $('#toast').textContent = text;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), ms);
}

// Pose une question. `buttons` : [[valeur, texte, style]]. Avec `input`, renvoie le texte saisi.
function ask({ title, text = '', input = null, buttons = [['ok', 'Valider', 'main']] }) {
  const d = $('#ask');
  d.setAttribute('aria-label', title);
  d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
    ${input ? `<label class="field"><span class="sr">${esc(input.label)}</span><input id="ask-input" value="${esc(input.value ?? '')}" placeholder="${esc(input.placeholder ?? '')}" maxlength="${input.max ?? 80}" autocomplete="off" enterkeyhint="done"></label>` : ''}
    ${buttons.map(([v, t, cls = 'plain']) => `<button class="${cls}" value="${v}">${esc(t)}</button>`).join('')}
    <button class="quiet" value="">Annuler</button></form>`;
  d.showModal();
  if (input) $('#ask-input').focus();
  return new Promise((ok) => {
    d.onclose = () => ok(d.returnValue ? (input && d.returnValue === 'ok' ? $('#ask-input').value.trim() : d.returnValue) : null);
    d.oncancel = () => { d.returnValue = ''; };
  });
}

/* ---------- Navigation ---------- */
const TAB = { home: 'home', client: 'home', live: null, done: 'home', modeles: 'modeles', modele: 'modeles', exos: 'exos', exo: 'exos', settings: 'settings' };
function go(view, params = {}) {
  Object.assign(at, params, { view });
  $('#toast').classList.remove('show');
  if (view !== 'exos' && view !== 'exo') filter = '';
  render();
  $('#view').scrollTop = 0;
}
function render() {
  document.body.dataset.view = at.view;
  for (const b of document.querySelectorAll('#nav button')) {
    if (b.dataset.go === TAB[at.view]) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  $('#view').innerHTML = VIEWS[at.view]();
  paintRest();
  wake(at.view === 'live' && !seance().end);
}
const head = (title, back, extra = '') => `<header class="head"><button class="icon-btn" data-act="${back}" aria-label="Retour">${icon('chevron-left')}</button><h1>${esc(title)}</h1>${extra}</header>`;

/* ---------- Écrans ---------- */
const VIEWS = { home, client: clientView, live, done, modeles: modelesView, modele: modeleView, exos, exo: exoView, settings: settingsView };

function home() {
  const live = db.seances.filter((s) => !s.end).sort((a, b) => core.byDate(b, a));
  const list = db.clients.map((c) => ({ c, last: seancesOf(c.id).find((s) => s.end) })).sort((a, b) => a.c.name.localeCompare(b.c.name, 'fr'));
  const days = Math.floor((Date.now() - settings.exported) / 86400_000);
  const late = db.seances.length && settings.changed > settings.exported && days >= 7;
  return `<h1>Mes clients</h1>
    ${state.broken ? `<p class="note">${icon('alert')}<span>Ce navigateur n’enregistre pas les données : elles seront perdues à la fermeture. Ouvre l’appli depuis Safari, hors navigation privée.</span></p>` : ''}
    ${live.map((s) => `<button class="going" data-act="resume" data-id="${s.id}"><span><small>Séance en cours</small><strong>${esc(client(s.client)?.name)}</strong></span>${icon('play')}</button>`).join('')}
    ${late ? `<button class="note" data-act="export">${icon('export-variant')}<span><b>Pense à sauvegarder tes séances.</b> ${settings.exported ? `Dernière sauvegarde : il y a ${days} jours.` : 'Aucune sauvegarde pour l’instant.'}</span></button>` : ''}
    ${list.length ? `<div class="rows">${list.map(({ c, last }) => `<button class="row" data-act="client" data-id="${c.id}"><span><strong>${esc(c.name)}</strong><small>${last ? `Dernière séance : ${esc(dateText(last))}` : 'Pas encore de séance'}</small></span>${icon('chevron-right')}</button>`).join('')}</div>`
      : `<div class="empty"><p>Ajoute ton premier client, ou importe un fichier si tu en as un.</p></div>`}
    <div class="stack">
      <button class="${list.length ? 'plain' : 'main'}" data-act="add-client">${icon('plus')}Ajouter un client</button>
      ${list.length ? '' : `<label class="plain">Importer un fichier<input type="file" class="sr" data-change="import" accept=".json,application/json"></label>`}
    </div>`;
}

function clientView() {
  const c = client();
  const list = seancesOf(c.id);
  const live = list.find((s) => !s.end);
  const avoid = Object.entries(c.avoid);
  const last = list.find((s) => s.end);
  return `${head(c.name, 'home')}
    <button class="main" data-act="start">${icon('play')}${live ? 'Reprendre la séance' : 'Commencer la séance'}</button>
    <button class="plain wide under" data-act="use-modele">${icon('clipboard-text')}${live ? 'Ajouter une séance type' : 'Partir d’une séance type'}</button>
    ${last?.note ? `<div class="last recall"><small>Ta remarque, ${esc(dateText(last))}</small><p>${esc(last.note)}</p></div>` : ''}
    <section class="block"><h2>À éviter</h2>
      ${avoid.length ? `<div class="rows">${avoid.map(([id, why]) => `<div class="row"><button class="pick" data-act="why" data-id="${id}"><span><strong>${esc(exo(id).name)}</strong><small>${esc(why) || 'Ajouter la raison'}</small></span></button><button class="icon-btn" data-act="unavoid" data-id="${id}" aria-label="Retirer ${esc(exo(id).name)} de la liste">${icon('close')}</button></div>`).join('')}</div>` : '<p class="hint">Aucun exercice à éviter pour l’instant.</p>'}
      <button class="plain" data-act="avoid">${icon('plus')}Ajouter un exercice à éviter</button>
    </section>
    <section class="block"><h2>Séances</h2>
      ${list.filter((s) => s.end).map((s) => `<button class="row solo" data-act="open" data-id="${s.id}"><span><strong>${esc(dateText(s))}</strong><small>${esc(s.items.map((i) => exo(i.exo).name).join(', '))}</small>${s.note ? `<small>« ${esc(s.note)} »</small>` : ''}</span>${icon('chevron-right')}</button>`).join('') || '<p class="hint">Les séances terminées s’affichent ici.</p>'}
    </section>
    <div class="stack end"><button class="plain" data-act="rename">${icon('pencil')}Renommer</button><button class="quiet" data-act="del-client">Supprimer ce client</button></div>`;
}

const clock = (s) => {
  const min = Math.floor((Date.now() - s.start) / 60_000);
  return min < 240 ? `${min} min` : dateText(s);
};

function live() {
  const s = seance();
  const c = client(s.client);
  const it = s.items[cur];
  const others = s.items.map((i, n) => ({ i, n })).filter(({ n }) => n !== cur);
  return `<header class="head live-head"><button class="icon-btn" data-act="leave" aria-label="Retour">${icon('chevron-left')}</button><h1>${esc(c.name)}<small id="clock">${esc(s.end ? dateText(s) : clock(s))}</small></h1><button class="plain" data-act="finish">Terminer</button></header>
    ${it ? panel(s, c, it) : `<button class="main" data-act="next">${icon('plus')}Choisir un exercice</button><button class="plain wide under" data-act="use-modele">${icon('clipboard-text')}Partir d’une séance type</button>`}
    ${others.length ? `<section class="block"><h2>Dans cette séance</h2><div class="rows">${others.map(({ i, n }) => `<button class="row" data-act="switch" data-n="${n}"><span><strong>${esc(exo(i.exo).name)}</strong>${i.sets.length ? chips(i.sets, exo(i.exo).unit) : `<small>À faire${i.plan ? ` : ${esc(i.plan)}` : ''}</small>`}</span>${i.exo in c.avoid ? `<em class="tag">À éviter</em>` : icon('chevron-right')}</button>`).join('')}</div></section>` : ''}`;
}

const loadText = () => (draft.k ? num(draft.k) : 'PDC');
const wide = (v) => `${Math.max(2, String(v).length) + 0.4}ch`;

function panel(s, c, it) {
  const e = exo(it.exo);
  const before = pastOf(s, it.exo);
  const last = core.lastPerf(before);
  const note = core.lastNote(before);
  const tune = c.tune[it.exo];
  const n = edit ?? it.sets.length;
  return `<section class="panel">
    <h2 class="exo">${esc(e.name)}</h2>
    ${it.plan ? `<p class="plan"><b>Prévu :</b> ${esc(it.plan)}</p>` : ''}
    ${it.exo in c.avoid ? `<p class="stop">${icon('alert')}<span><b>À éviter pour ${esc(c.name)}.</b> ${esc(c.avoid[it.exo])}</span></p>` : ''}
    <div class="last">${last ? `<small>Dernière fois, ${esc(dateText(last.seance))}</small>${chips(last.item.sets, e.unit)}` : `<small>Première fois avec ${esc(c.name)}</small>`}
      ${note ? `<p>« ${esc(note.item.note)} »${note.seance === last?.seance ? '' : ` <small>(${esc(dateText(note.seance))})</small>`}</p>` : ''}
      <button class="link" data-act="tune">${tune ? `Réglages : ${esc(tune)}` : 'Noter les réglages de la machine'}</button></div>
    <div class="step"><label for="k">Charge<button class="link" data-act="step-size" aria-label="Pas de ${num(e.step)} kg, toucher pour changer">par ${num(e.step)}</button></label>
      <button data-act="bump" data-f="k" data-d="-1" aria-label="Moins de charge">${icon('minus')}</button>
      <span><input id="k" inputmode="decimal" data-input="k" value="${loadText()}" style="width:${wide(loadText())}" autocomplete="off" enterkeyhint="done"><i id="k-unit">${draft.k ? 'kg' : ''}</i></span>
      <button data-act="bump" data-f="k" data-d="1" aria-label="Plus de charge">${icon('plus')}</button></div>
    <div class="step"><label for="r">${UNITS[e.unit]}</label>
      <button data-act="bump" data-f="r" data-d="-1" aria-label="Moins">${icon('minus')}</button>
      <span><input id="r" inputmode="numeric" data-input="r" value="${draft.r}" style="width:${wide(draft.r)}" autocomplete="off" enterkeyhint="done"></span>
      <button data-act="bump" data-f="r" data-d="1" aria-label="Plus">${icon('plus')}</button></div>
    ${more ? `<div class="opts"><span>RPE</span>${[6, 7, 8, 9, 10].map((v) => `<button data-act="rpe" data-v="${v}" aria-pressed="${draft.rpe === v}">${v}</button>`).join('')}</div>
      <div class="opts"><span>Reps en plus</span>${[1, 2, 3, 4, 5].map((v) => `<button data-act="extra" data-v="${v}" aria-pressed="${draft.x === v}">+${v}</button>`).join('')}</div>`
      : `<button class="link" data-act="more">RPE, reps en plus</button>`}
    <button class="main" data-act="validate">${icon('check')}${edit === null ? `Valider la série ${n + 1}` : `Corriger la série ${n + 1}`}</button>
    ${edit !== null ? `<div class="two"><button class="plain" data-act="edit-cancel">Annuler</button><button class="plain" data-act="edit-delete">${icon('delete-outline')}Supprimer</button></div>` : ''}
    ${it.sets.length ? `<ol class="done">${it.sets.map((x, i) => `<li><button data-act="edit-set" data-i="${i}" aria-pressed="${edit === i}" aria-label="Corriger la série ${i + 1}"><small>${i + 1}</small>${esc(setText(x, e.unit))}${x.rpe ? `<small>RPE ${x.rpe}</small>` : ''}</button></li>`).join('')}</ol>` : ''}
    <button class="plain" data-act="next">Exercice suivant${icon('chevron-right')}</button>
    <label class="field"><span class="sr">Remarque</span><input data-save="note" value="${esc(it.note)}" maxlength="500" placeholder="Remarque pour la prochaine fois" autocomplete="off" enterkeyhint="done"></label>
    <small class="saved" data-saved="note" role="status"></small>
    <div class="links">${it.exo in c.avoid ? '' : `<button class="link" data-act="avoid-this">À éviter la prochaine fois</button>`}${it.sets.length ? '' : `<button class="link" data-act="drop">Retirer de la séance</button>`}</div>
  </section>`;
}

const autoRecap = (s) => core.recap(s, { clientName: client(s.client).name, exos: db.exos, seances: db.seances });
function done() {
  const s = seance();
  const c = client(s.client);
  const auto = autoRecap(s);
  return `${head(c.name, 'to-client')}
    <label class="date"><span>${esc(dateText(s, true))}</span><input type="date" data-change="date" value="${s.date}" aria-label="Changer la date"></label>
    <section class="block"><div class="rows">${s.items.map((i) => {
      const up = core.progress(i, core.lastPerf(pastOf(s, i.exo))?.item, exo(i.exo).unit);
      return `<div class="row"><span><strong>${esc(exo(i.exo).name)}</strong>${chips(i.sets, exo(i.exo).unit)}${i.note ? `<small>« ${esc(i.note)} »</small>` : ''}</span>${up ? `<em class="up">${esc(up)}</em>` : ''}</div>`;
    }).join('')}</div></section>
    <section class="block"><h2>Ma remarque</h2>
      <p class="hint">Pour toi seulement. Elle s’affichera avant la prochaine séance avec ${esc(c.name)}.</p>
      <textarea data-save="seance" rows="3" maxlength="2000" aria-label="Ma remarque sur la séance" placeholder="Fatigue, douleurs, à prévoir la prochaine fois…">${esc(s.note)}</textarea>
      <small class="saved" data-saved="seance" role="status"></small></section>
    <section class="block"><h2>Résumé pour ${esc(c.name)}</h2>
      <p class="hint">Tes remarques et le RPE n’y sont pas. Tu peux modifier le texte avant de l’envoyer.</p>
      ${s.msg && s.auto !== auto ? `<p class="stop">${icon('alert')}<span>La séance a changé depuis que tu as écrit ce texte : relis-le avant de l’envoyer.</span></p>` : ''}
      <textarea id="recap" data-save="recap" rows="9" maxlength="5000" aria-label="Résumé à envoyer">${esc(s.msg || auto)}</textarea>
      <small class="saved" data-saved="recap" role="status"></small>
      <button class="link" data-act="auto-recap" ${s.msg ? '' : 'hidden'}>Revenir au résumé automatique</button>
      <button class="main" data-act="send">${icon('export-variant')}Envoyer</button></section>
    <div class="stack end"><button class="plain" data-act="redo">${icon('refresh')}Refaire cette séance</button><button class="plain" data-act="to-modele">${icon('clipboard-text')}En faire une séance type</button><button class="plain" data-act="fix">${icon('pencil')}Corriger</button><button class="quiet" data-act="del-seance">Supprimer cette séance</button></div>`;
}

const exoNames = (items) => items.map((i) => exo(i.exo).name).join(', ');
const modeleRows = (act) => `<div class="rows">${[...db.modeles].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true })).map((m) => `<button class="row" data-act="${act}" data-id="${m.id}"><span><strong>${esc(m.name)}</strong><small>${esc(exoNames(m.items)) || 'Aucun exercice pour l’instant'}</small></span>${icon('chevron-right')}</button>`).join('')}</div>`;
function modelesView() {
  const some = db.modeles.length;
  return `<h1>Séances types</h1>
    ${some ? modeleRows('modele') : `<div class="empty"><p>Prépare ici les séances que tu refais souvent. Ensuite, ouvre un client et touche « Partir d’une séance type ».</p></div>`}
    <div class="stack"><button class="${some ? 'plain' : 'main'}" data-act="new-modele">${icon('plus')}Nouvelle séance type</button></div>
    <p class="hint under">Tu peux aussi partir d’une séance déjà faite : ouvre-la depuis la fiche du client, puis touche « En faire une séance type ».</p>`;
}
function modeleView() {
  const m = modele();
  const last = m.items.length - 1;
  return `${head(m.name, 'modeles')}
    ${m.items.map((i, n) => {
      const name = esc(exo(i.exo).name);
      return `<div class="card"><div><strong>${name}</strong>
        <button class="icon-btn" data-act="move" data-n="${n}" data-d="-1" aria-label="Monter ${name}" ${n ? '' : 'disabled'}>${icon('arrow-up')}</button>
        <button class="icon-btn" data-act="move" data-n="${n}" data-d="1" aria-label="Descendre ${name}" ${n < last ? '' : 'disabled'}>${icon('arrow-down')}</button>
        <button class="icon-btn" data-act="pull" data-n="${n}" aria-label="Retirer ${name}">${icon('close')}</button></div>
        <label class="field"><span class="sr">Consigne pour ${name}</span><input data-save="plan" data-n="${n}" value="${esc(i.plan)}" maxlength="200" placeholder="Consigne : 3 × 12, tempo lent…" autocomplete="off" enterkeyhint="done"></label></div>`;
    }).join('') || '<p class="hint">Ajoute les exercices dans l’ordre de la séance.</p>'}
    ${m.items.length ? '<small class="saved" data-saved="plan" role="status"></small>' : ''}
    <button class="${m.items.length ? 'plain' : 'main under'} wide" data-act="fill-modele">${icon('plus')}Ajouter des exercices</button>
    ${m.items.length ? '<p class="hint under">Les charges se remplissent toutes seules avec la dernière séance de chaque client.</p>' : ''}
    <div class="stack end"><button class="plain" data-act="name-modele">${icon('pencil')}Renommer</button><button class="quiet" data-act="del-modele">Supprimer cette séance type</button></div>`;
}

const visible = () => [...db.exos.values()].filter((e) => !e.off);
const grouped = (list, row) => [...GROUPS, 'Mes ajouts'].map((g) => [g, list.filter((e) => (GROUPS.includes(e.group) ? e.group : 'Mes ajouts') === g)]).filter(([, l]) => l.length)
  .map(([g, l]) => `<section class="block"><h2>${esc(g)}</h2><div class="rows">${l.map(row).join('')}</div></section>`).join('');

const exoRow = (e) => `<button class="row" data-act="exo" data-id="${e.id}"><span><strong>${esc(e.name)}</strong></span>${icon('chevron-right')}</button>`;
const exoList = () => (filter ? `<div class="rows">${core.search(visible(), filter).map(exoRow).join('') || '<p class="hint row">Aucun exercice ne correspond.</p>'}</div>` : grouped(visible(), exoRow));
function exos() {
  return `<h1>Exercices</h1>
    <label class="searchbox">${icon('magnify')}<input type="search" data-input="filter" value="${esc(filter)}" placeholder="Bench, tir vers, curl…" aria-label="Chercher un exercice" autocomplete="off" enterkeyhint="search"></label>
    <button class="plain wide" data-act="new-exo">${icon('plus')}Nouvel exercice</button>
    <div id="list">${exoList()}</div>`;
}

function exoView() {
  const e = exo(at.exo);
  return `${head(e.name, 'exos')}
    <button class="plain wide" data-act="exo-name">${icon('pencil')}Changer le nom</button>
    <section class="block"><h2>On compte en</h2><div class="tiles" role="radiogroup" aria-label="Unité">${Object.entries(UNITS).map(([v, t]) => `<button role="radio" class="tile" data-act="unit" data-v="${v}" aria-checked="${e.unit === v}">${t}</button>`).join('')}</div></section>
    <section class="block"><h2>Boutons + et − de la charge</h2><div class="tiles many" role="radiogroup" aria-label="Pas de charge">${STEPS.map((v) => `<button role="radio" class="tile" data-act="step" data-v="${v}" aria-checked="${e.step === v}">${num(v)} kg</button>`).join('')}</div></section>
    <section class="block"><h2>Autres noms</h2><p class="hint">${e.alias.length ? `${esc(e.alias.join(', '))}.` : 'Aucun.'} Ils servent à retrouver l’exercice quand tu cherches.</p><button class="plain" data-act="alias">${icon('plus')}Ajouter un autre nom</button></section>
    <section class="block"><h2>Un doublon ?</h2><p class="hint">Réunis deux exercices qui n’en font qu’un : leurs séances sont regroupées.</p><button class="plain" data-act="merge">Réunir avec un autre exercice</button></section>
    <div class="stack end"><button class="quiet" data-act="hide-exo">Retirer de la liste</button></div>`;
}

function settingsView() {
  return `<h1>Réglages</h1>
    <section class="block"><h2>Temps de repos</h2><div class="step bare"><button data-act="rest-set" data-d="-15" aria-label="15 secondes de moins">${icon('minus')}</button><span><b>${settings.rest}</b><i>s</i></span><button data-act="rest-set" data-d="15" aria-label="15 secondes de plus">${icon('plus')}</button></div></section>
    <section class="block"><div class="rows">
      <button class="row" role="switch" data-act="sound" aria-checked="${settings.sound}"><span><strong>Son à la fin du repos</strong><small>L’iPhone ne doit pas être en silencieux.</small></span><i class="switch"></i></button>
      <button class="row" role="switch" data-act="dark" aria-checked="${settings.dark}"><span><strong>Mode sombre</strong></span><i class="switch"></i></button></div></section>
    <section class="block"><h2>Sauvegarde</h2>
      <p class="hint">Tes données sont seulement sur ce téléphone : ${plural(db.clients.length, 'client')}, ${plural(db.seances.length, 'séance')}${db.modeles.length ? `, ${plural(db.modeles.length, 'séance type', 'séances types')}` : ''}. ${settings.exported ? `Dernière sauvegarde le ${new Date(settings.exported).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.` : 'Aucune sauvegarde pour l’instant.'}</p>
      <div class="stack"><button class="main" data-act="export">${icon('export-variant')}Sauvegarder</button>
      <label class="plain">Importer un fichier<input type="file" class="sr" data-change="import" accept=".json,application/json"></label></div></section>`;
}

/* ---------- Choix d'un exercice ---------- */
let picking = null; // { c, s, into, ok, query }. `into` : la séance type à remplir, on peut alors en choisir plusieurs à la suite.
function pick({ c = null, s = null, into = null, title = 'Choisir un exercice' }) {
  return new Promise((ok) => {
    picking = { c, s, into, ok, query: '' };
    const d = $('#picker');
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div><header class="head"><button class="icon-btn" data-act="pick-close" aria-label="Fermer">${icon('close')}</button><h1>${esc(title)}</h1></header>
      <label class="searchbox">${icon('magnify')}<input type="search" data-input="pick" placeholder="Bench, tir vers, curl…" aria-label="Chercher un exercice" autocomplete="off" enterkeyhint="search"></label><div id="picks"></div>${into ? '<div class="pickbar"><button class="main" data-act="pick-close"></button></div>' : ''}</div>`;
    paintPicks();
    d.oncancel = () => closePick(null);
    d.showModal();
    d.scrollTop = 0;
  });
}
// Même fenêtre, pour choisir une séance type.
function pickModele(title) {
  return new Promise((ok) => {
    picking = { ok, query: '' };
    const d = $('#picker');
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div><header class="head"><button class="icon-btn" data-act="pick-close" aria-label="Fermer">${icon('close')}</button><h1>${esc(title)}</h1></header>${modeleRows('picked-modele')}</div>`;
    d.oncancel = () => closePick(null);
    d.showModal();
    d.scrollTop = 0;
  });
}
function closePick(id) {
  const p = picking;
  picking = null;
  if ($('#picker').open) $('#picker').close();
  p?.ok(id);
}
function paintPicks() {
  const { c, s, into, query } = picking;
  const bar = $('.pickbar button');
  if (bar) bar.textContent = into.items.length ? `Terminé (${into.items.length})` : 'Terminé';
  const row = (e) => {
    const last = c && s ? core.lastPerf(pastOf(s, e.id)) : null;
    return `<button class="row" data-act="picked" data-id="${e.id}"><span><strong>${esc(e.name)}</strong>${last ? chips(last.item.sets, e.unit) : ''}</span>${c && e.id in c.avoid ? '<em class="tag">À éviter</em>' : (s ?? into)?.items.some((i) => i.exo === e.id) ? `<small class="${into ? 'in' : ''}">${into ? 'Ajouté' : 'Déjà ajouté'}</small>` : ''}</button>`;
  };
  if (query.trim()) {
    const found = core.search(visible(), query);
    const exact = found.some((e) => [e.name, ...e.alias].some((n) => core.fold(n) === core.fold(query)));
    $('#picks').innerHTML = `${found.length ? `<div class="rows">${found.map(row).join('')}</div>` : ''}${exact ? '' : `<button class="plain wide" data-act="pick-new">${icon('plus')}Créer « ${esc(query.trim())} »</button>`}`;
    return;
  }
  const recent = s ? [...new Set(seancesOf(s.client).flatMap((x) => x.items.map((i) => i.exo)))].map((id) => db.exos.get(id)).filter((e) => e && !e.off) : [];
  $('#picks').innerHTML = `${recent.length ? `<section class="block"><h2>Avec ${esc(c.name)}</h2><div class="rows">${recent.map(row).join('')}</div></section>` : ''}${grouped(visible(), row)}`;
}
async function createExo(name) {
  const e = { id: core.uid('x'), name: name.trim().slice(0, 120), alias: [], group: 'Mes ajouts', unit: 'reps', step: 2.5, merged: [], off: false };
  await put('exos', e);
  return e.id;
}

/* ---------- Repos, son, écran allumé ---------- */
let audio = null;
let rang = true;
function startRest(sec = settings.rest) {
  try { audio ??= new AudioContext(); audio.resume(); } catch { /* pas de son sur cet appareil */ }
  rang = false;
  saveSettings({ restEnd: Date.now() + sec * 1000 });
  paintRest();
}
function stopRest() { saveSettings({ restEnd: 0 }); paintRest(); }
function ring() {
  navigator.vibrate?.([200, 100, 200]);
  if (!settings.sound || audio?.state !== 'running') return;
  [0, 0.22, 0.44].forEach((d, i) => {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = i === 2 ? 1320 : 880;
    g.gain.setValueAtTime(0.35, audio.currentTime + d);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + d + 0.18);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + d);
    o.stop(audio.currentTime + d + 0.2);
  });
}
function paintRest() {
  const el = $('#rest');
  const s = seance();
  el.hidden = at.view !== 'live' || !s?.items.length || !!s.end;
  if (el.hidden) return;
  const left = Math.ceil(((settings.restEnd ?? 0) - Date.now()) / 1000);
  const mode = !settings.restEnd || left < -20 ? 'off' : left > 0 ? 'on' : 'over';
  if (mode === 'over' && !rang) { rang = true; ring(); }
  if (el.dataset.mode !== mode) {
    el.dataset.mode = mode;
    el.innerHTML = {
      off: `<button class="wide" data-act="rest-start">${icon('timer-outline')}Lancer le repos</button>`,
      on: `<span>Repos<b id="left"></b></span><button data-act="rest-add" data-d="-15" aria-label="15 secondes de moins">−15</button><button data-act="rest-add" data-d="15" aria-label="15 secondes de plus">+15</button><button data-act="rest-stop">Passer</button>`,
      over: `<button class="wide" data-act="rest-stop">${icon('check')}Repos terminé, c’est reparti</button>`,
    }[mode];
  }
  if (mode === 'on') $('#left').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
setInterval(() => {
  paintRest();
  const s = seance();
  if (at.view === 'live' && s && !s.end) $('#clock').textContent = clock(s);
}, 250);

let lock = null;
let wanted = false;
async function wake(on) {
  wanted = on;
  if (!on) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released) return;
  try { lock = await navigator.wakeLock.request('screen'); if (!wanted) wake(false); } catch { lock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (wanted) wake(true);
  try { navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {}); } catch { /* indisponible */ }
});

/* ---------- Séance ---------- */
const item = () => seance().items[cur];
const save = () => put('seances', seance());
// Chaque lettre est enregistrée : sur iPhone, toucher un bouton ne fait pas toujours quitter le champ.
let savedTimer;
async function keep(t) {
  const s = seance();
  const kind = t.dataset.save;
  const v = t.value.trim();
  if (kind === 'plan') modele().items[+t.dataset.n].plan = v;
  if (kind === 'note') item().note = v;
  if (kind === 'seance') s.note = v;
  if (kind === 'recap') {
    const auto = autoRecap(s);
    const own = !!v && v !== auto;
    Object.assign(s, { msg: own ? v : '', auto: own ? auto : '' });
    $('[data-act="auto-recap"]').hidden = !own;
  }
  const tag = $(`[data-saved="${kind}"]`);
  tag.textContent = 'Enregistrement…';
  clearTimeout(savedTimer);
  await (kind === 'plan' ? put('modeles', modele()) : save());
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => { tag.textContent = state.broken ? 'Pas enregistré. Ferme l’appli puis rouvre-la depuis son icône.' : 'Enregistré'; }, 250);
}
function select(n) {
  cur = n;
  edit = null;
  more = false;
  const it = item();
  if (it) draft = core.suggest(it.sets, core.lastPerf(pastOf(seance(), it.exo)));
}
function enter(s) {
  at.seance = s.id;
  at.client = s.client;
  const todo = s.items.findIndex((i) => !i.sets.length);
  select(todo >= 0 ? todo : Math.max(0, s.items.length - 1));
  go('live');
}
async function begin(c, items = []) {
  const s = { id: core.uid('s'), client: c.id, date: core.ymd(), undated: false, start: Date.now(), end: null, items };
  await put('seances', s);
  try { navigator.storage?.persist?.(); } catch { /* indisponible */ }
  enter(s);
}
async function addExo() {
  const s = seance();
  const c = client(s.client);
  const id = await pick({ c, s });
  if (!id) return;
  if (id in c.avoid) {
    const ok = await ask({ title: `À éviter pour ${c.name}`, text: `${exo(id).name}${c.avoid[id] ? ` : ${c.avoid[id]}` : ''}`, buttons: [['other', 'Choisir un autre exercice', 'main'], ['ok', 'Le faire quand même']] });
    if (ok === 'other') return addExo();
    if (!ok) return;
  }
  const n = s.items.findIndex((i) => i.exo === id);
  if (n < 0) { s.items.push({ exo: id, sets: [], note: '' }); await save(); }
  select(n < 0 ? s.items.length - 1 : n);
  go('live');
}

// Copie une séance type dans la séance du client. La séance type, elle, ne change pas.
async function useModele(c, s) {
  if (!db.modeles.length) {
    const ok = await ask({ title: 'Pas encore de séance type', text: 'Crée la première : tu pourras la réutiliser avec tous tes clients.', buttons: [['ok', 'Créer une séance type', 'main']] });
    return ok ? ACTS['new-modele']() : undefined;
  }
  const m = modele(await pickModele(`Pour ${c.name}`));
  if (!m) return;
  if (!m.items.length) return toast(`« ${m.name} » n’a pas encore d’exercice.`);
  let items = m.items.filter((i) => !s?.items.some((x) => x.exo === i.exo));
  if (!items.length) return toast('Tous ces exercices sont déjà dans la séance.');
  const bad = items.filter((i) => i.exo in c.avoid);
  if (bad.length) {
    const one = bad.length === 1;
    const text = bad.map((i) => `${exo(i.exo).name}${c.avoid[i.exo] ? ` (${c.avoid[i.exo]})` : ''}`).join(', ');
    const choice = await ask({ title: `À éviter pour ${c.name}`, text: `Dans « ${m.name} » : ${text}.`, buttons: [['without', one ? 'L’enlever de la séance' : 'Les enlever de la séance', 'main'], ['ok', one ? 'Le garder quand même' : 'Les garder quand même']] });
    if (!choice) return;
    if (choice === 'without') items = items.filter((i) => !bad.includes(i));
    if (!items.length) return toast('Il ne reste aucun exercice à ajouter.');
  }
  items = items.map((i) => ({ exo: i.exo, sets: [], note: '', plan: i.plan }));
  if (!s) return begin(c, items);
  s.items.push(...items);
  await put('seances', s);
  enter(s);
}

/* ---------- Sauvegarde ---------- */
async function exportAll() {
  const file = new File([JSON.stringify(core.backup(db))], `seance-sauvegarde-${core.ymd()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; return toast('Le partage a échoué. Réessaie.'); }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }
  saveSettings({ exported: Date.now() });
  render();
  toast('Sauvegarde créée');
}
async function importFile(file) {
  try {
    const plan = core.planImport(db, core.readBackup(await file.text()));
    for (const store of ['exos', 'clients', 'seances', 'modeles']) await put(store, plan[store], { stamp: false });
    for (const e of plan.exos) for (const id of e.merged) db.exos.delete(id);
    toast(plan.clients.length + plan.seances.length + plan.exos.length + plan.modeles.length ? `Importé : ${plural(plan.clients.length, 'client')}, ${plural(plan.seances.length, 'séance')}${plan.modeles.length ? `, ${plural(plan.modeles.length, 'séance type', 'séances types')}` : ''}` : 'Tout ce fichier est déjà dans l’appli');
  } catch (e) { toast(`Import impossible : ${e.message}.`, 6000); }
  render();
}

/* ---------- Actions ---------- */
let lastTap = 0;
const ACTS = {
  home: () => go('home'),
  exos: () => go('exos'),
  modeles: () => go('modeles'),
  client: ({ id }) => go('client', { client: id }),
  'to-client': () => go('client'),
  open: ({ id }) => go('done', { seance: id }),
  resume: ({ id }) => enter(seance(id)),
  leave: () => (seance().end ? go('done') : go('client')),

  async 'add-client'() {
    const name = await ask({ title: 'Nouveau client', input: { label: 'Prénom', placeholder: 'Prénom' }, buttons: [['ok', 'Ajouter', 'main']] });
    if (!name) return;
    const c = { id: core.uid('c'), name, avoid: {}, tune: {} };
    await put('clients', c);
    go('client', { client: c.id });
  },
  async rename() {
    const c = client();
    const name = await ask({ title: 'Renommer', input: { label: 'Prénom', value: c.name } });
    if (name) { await put('clients', { ...c, name }); render(); }
  },
  async 'del-client'() {
    const c = client();
    const list = seancesOf(c.id);
    if (!(await ask({ title: `Supprimer ${c.name} ?`, text: `Ses ${plural(list.length, 'séance')} seront effacées aussi. Impossible de revenir en arrière.`, buttons: [['ok', 'Supprimer', 'main']] }))) return;
    for (const s of list) await remove('seances', s.id);
    await remove('clients', c.id);
    go('home');
  },
  async avoid() {
    const c = client();
    const id = await pick({ c, title: 'À éviter' });
    if (!id) return;
    if (!(id in c.avoid)) { c.avoid[id] = ''; await put('clients', c); }
    render();
    return ACTS.why({ id });
  },
  async why({ id }) {
    const c = client();
    const why = await ask({ title: exo(id).name, text: 'Pourquoi l’éviter ?', input: { label: 'Raison', value: c.avoid[id], placeholder: 'Cervicales, épaule…', max: 200 } });
    if (why !== null) { c.avoid[id] = why; await put('clients', c); render(); }
  },
  async 'avoid-this'() {
    const c = client(seance().client);
    const id = item().exo;
    const why = await ask({ title: `À éviter pour ${c.name}`, text: exo(id).name, input: { label: 'Raison', placeholder: 'Pourquoi ? Cervicales, épaule…', max: 200 }, buttons: [['ok', 'Ajouter à la liste', 'main']] });
    if (why === null) return;
    c.avoid[id] = why;
    await put('clients', c);
    render();
    toast('Ajouté : l’appli te préviendra la prochaine fois');
  },
  async unavoid({ id }) {
    const c = client();
    if (!(await ask({ title: 'Plus à éviter ?', text: exo(id).name, buttons: [['ok', 'Retirer de la liste', 'main']] }))) return;
    delete c.avoid[id];
    await put('clients', c);
    render();
  },

  start() {
    const open = seancesOf(at.client).find((s) => !s.end);
    return open ? enter(open) : begin(client());
  },
  redo() {
    const open = seancesOf(at.client).find((s) => !s.end);
    if (open) { toast('Une séance est déjà en cours avec ce client.'); return enter(open); }
    return begin(client(), seance().items.map((i) => ({ exo: i.exo, sets: [], note: '', plan: i.plan ?? '' })));
  },
  fix: () => enter(seance()),
  switch({ n }) { select(+n); go('live'); },
  next() {
    const s = seance();
    const todo = s.items.findIndex((i, n) => n !== cur && !i.sets.length);
    if (item() && todo >= 0) { select(todo); return go('live'); }
    return addExo();
  },
  async drop() {
    seance().items.splice(cur, 1);
    await save();
    select(Math.max(0, cur - 1));
    render();
  },
  bump({ f, d }) {
    const e = exo(item().exo);
    const step = f === 'k' ? e.step : e.unit === 'sec' ? 5 : 1;
    draft[f] = Math.max(f === 'k' ? 0 : 1, Math.round((draft[f] + step * d) * 100) / 100);
    paintDraft();
  },
  async 'step-size'() {
    const e = exo(item().exo);
    await put('exos', { ...e, step: STEPS[(STEPS.indexOf(e.step) + 1) % STEPS.length] });
    render();
  },
  more() { more = true; render(); },
  rpe({ v }) { draft.rpe = draft.rpe === +v ? null : +v; render(); },
  extra({ v }) { draft.x = draft.x === +v ? 0 : +v; render(); },
  async validate() {
    if (Date.now() - lastTap < 500) return; // double appui
    lastTap = Date.now();
    const s = seance();
    const it = item();
    if (edit !== null) Object.assign(it.sets[edit], draft);
    else {
      it.sets.push({ ...draft, t: Date.now() });
      if (!s.end) startRest();
    }
    await save();
    select(cur);
    render();
  },
  'edit-set'({ i }) {
    edit = +i;
    const x = item().sets[edit];
    draft = { r: x.r ?? 10, x: x.x ?? 0, k: x.k ?? 0, rpe: x.rpe ?? null };
    more = !!(draft.x || draft.rpe);
    render();
  },
  'edit-cancel'() { select(cur); render(); },
  async 'edit-delete'() { item().sets.splice(edit, 1); await save(); select(cur); render(); },
  async tune() {
    const c = client(seance().client);
    const id = item().exo;
    const text = await ask({ title: 'Réglages de la machine', text: `${exo(id).name}, pour ${c.name}`, input: { label: 'Réglages', value: c.tune[id] ?? '', placeholder: 'Siège 3, tibia M…', max: 200 } });
    if (text === null) return;
    if (text) c.tune[id] = text;
    else delete c.tune[id];
    await put('clients', c);
    render();
  },
  async finish() {
    const s = seance();
    const kept = s.items.filter((i) => i.sets.length);
    if (!kept.length) {
      if (await ask({ title: 'Aucune série notée', text: 'Supprimer cette séance ?', buttons: [['ok', 'Supprimer', 'main']] })) { stopRest(); await remove('seances', s.id); go('client'); }
      return;
    }
    const left = s.items.length - kept.length;
    if (left && !(await ask({ title: 'Terminer la séance ?', text: `${plural(left, 'exercice')} sans série : ${left > 1 ? 'ils ne seront pas gardés' : 'il ne sera pas gardé'}.`, buttons: [['ok', 'Terminer', 'main']] }))) return;
    s.items = kept;
    s.end ??= Date.now();
    await save();
    stopRest();
    go('done');
  },
  async send() {
    const text = $('#recap').value;
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Résumé copié : colle-le dans ta conversation'); } catch { $('#recap').select(); toast('Copie le texte sélectionné'); }
  },
  async 'auto-recap'() {
    if (!(await ask({ title: 'Revenir au résumé automatique ?', text: 'Le texte que tu as écrit sera effacé.', buttons: [['ok', 'Effacer mon texte', 'main']] }))) return;
    Object.assign(seance(), { msg: '', auto: '' });
    await save();
    render();
  },
  async 'del-seance'() {
    if (!(await ask({ title: 'Supprimer cette séance ?', text: dateText(seance(), true), buttons: [['ok', 'Supprimer', 'main']] }))) return;
    await remove('seances', at.seance);
    go('client');
  },

  'use-modele'() {
    const s = at.view === 'live' ? seance() : seancesOf(at.client).find((x) => !x.end);
    return useModele(client(), s);
  },
  modele: ({ id }) => go('modele', { modele: id }),
  async 'new-modele'() {
    const name = await ask({ title: 'Nouvelle séance type', input: { label: 'Nom', placeholder: 'Full body A, Haut du corps…' }, buttons: [['ok', 'Créer', 'main']] });
    if (!name) return;
    const m = { id: core.uid('m'), name, items: [] };
    await put('modeles', m);
    go('modele', { modele: m.id });
    return ACTS['fill-modele']();
  },
  async 'to-modele'() {
    const from = seance();
    const name = await ask({ title: 'En faire une séance type', text: 'Les exercices et le nombre de reps sont copiés, pas les charges ni tes remarques.', input: { label: 'Nom', placeholder: 'Full body A, Haut du corps…' }, buttons: [['ok', 'Créer', 'main']] });
    if (!name) return;
    const m = { id: core.uid('m'), name, items: from.items.map((i) => ({ exo: i.exo, plan: i.plan || core.planText(i.sets, exo(i.exo).unit) })) };
    await put('modeles', m);
    go('modele', { modele: m.id });
    toast('Séance type créée');
  },
  async 'fill-modele'() { await pick({ into: modele(), title: 'Ajouter des exercices' }); render(); },
  async 'name-modele'() {
    const name = await ask({ title: 'Renommer', input: { label: 'Nom', value: modele().name } });
    if (name) { modele().name = name; await put('modeles', modele()); render(); }
  },
  async 'del-modele'() {
    if (!(await ask({ title: `Supprimer « ${modele().name} » ?`, text: 'Les séances déjà faites avec tes clients ne changent pas.', buttons: [['ok', 'Supprimer', 'main']] }))) return;
    await remove('modeles', at.modele);
    go('modeles');
  },
  async move({ n, d }) {
    const { items } = modele();
    items.splice(+n + +d, 0, ...items.splice(+n, 1));
    render();
    await put('modeles', modele());
  },
  async pull({ n }) {
    const i = modele().items[+n];
    if (i.plan && !(await ask({ title: 'Retirer cet exercice ?', text: `${exo(i.exo).name} : ${i.plan}`, buttons: [['ok', 'Retirer', 'main']] }))) return;
    modele().items = modele().items.filter((x) => x !== i);
    render();
    await put('modeles', modele());
  },

  'pick-close': () => closePick(null),
  'picked-modele': ({ id }) => closePick(id),
  async picked({ id }) {
    const m = picking.into;
    if (!m) return closePick(id);
    const n = m.items.findIndex((i) => i.exo === id);
    if (n < 0) m.items.push({ exo: id, plan: '' });
    else if (!m.items[n].plan) m.items.splice(n, 1); // touché par erreur
    if (picking.query) { picking.query = ''; $('#picker input').value = ''; $('#picker').scrollTop = 0; }
    paintPicks();
    await put('modeles', m);
  },
  async 'pick-new'() { const id = await createExo(picking.query); return ACTS.picked({ id }); },

  exo: ({ id }) => go('exo', { exo: id }),
  async 'new-exo'() {
    const name = await ask({ title: 'Nouvel exercice', input: { label: 'Nom', placeholder: 'Nom de l’exercice', value: filter, max: 120 }, buttons: [['ok', 'Créer', 'main']] });
    if (name) go('exo', { exo: await createExo(name) });
  },
  async 'exo-name'() {
    const name = await ask({ title: 'Changer le nom', input: { label: 'Nom', value: exo(at.exo).name, max: 120 } });
    if (name) { await put('exos', { ...exo(at.exo), name }); render(); }
  },
  async unit({ v }) { await put('exos', { ...exo(at.exo), unit: v }); render(); },
  async step({ v }) { await put('exos', { ...exo(at.exo), step: +v }); render(); },
  async alias() {
    const name = await ask({ title: 'Autre nom', input: { label: 'Autre nom', placeholder: 'Bench, SDT…', max: 120 }, buttons: [['ok', 'Ajouter', 'main']] });
    const e = exo(at.exo);
    if (name) { await put('exos', { ...e, alias: [...new Set([...e.alias, name])] }); render(); }
  },
  async merge() {
    const from = at.exo;
    const into = await pick({ title: 'Réunir avec' });
    if (!into || into === from) return;
    if (!(await ask({ title: 'Réunir les deux ?', text: `« ${exo(from).name} » disparaît et ses séances passent dans « ${exo(into).name} ». Impossible de revenir en arrière.`, buttons: [['ok', 'Réunir', 'main']] }))) return;
    const m = core.mergeExos(db, from, into);
    await put('exos', m.exo);
    await put('clients', m.clients);
    await put('seances', m.seances);
    await put('modeles', m.modeles);
    await remove('exos', from);
    go('exo', { exo: into });
    toast('C’est réuni');
  },
  async 'hide-exo'() {
    if (!(await ask({ title: 'Retirer de la liste ?', text: 'Les séances déjà notées ne changent pas.', buttons: [['ok', 'Retirer', 'main']] }))) return;
    await put('exos', { ...exo(at.exo), off: true });
    go('exos');
  },

  'rest-start': () => startRest(),
  'rest-stop': stopRest,
  'rest-add'({ d }) { saveSettings({ restEnd: Math.max(Date.now(), settings.restEnd + d * 1000) }); paintRest(); },
  'rest-set'({ d }) { saveSettings({ rest: Math.min(600, Math.max(15, settings.rest + +d)) }); render(); },
  sound() { saveSettings({ sound: !settings.sound }); render(); },
  dark() { saveSettings({ dark: !settings.dark }); theme(); render(); },
  export: exportAll,
};

function paintDraft() {
  $('#k').value = loadText();
  $('#k-unit').textContent = draft.k ? 'kg' : '';
  $('#r').value = draft.r;
  for (const id of ['#k', '#r']) $(id).style.width = wide($(id).value);
}
function theme() {
  document.documentElement.classList.toggle('dark', settings.dark);
  $('meta[name=theme-color]').content = settings.dark ? '#0B0B0C' : '#F3E9D8';
}

document.addEventListener('click', (ev) => {
  const nav = ev.target.closest('[data-go]');
  if (nav) return go(nav.dataset.go);
  const b = ev.target.closest('[data-act]');
  if (b) ACTS[b.dataset.act](b.dataset);
});
document.addEventListener('input', ({ target: t }) => {
  if (t.dataset.save) keep(t);
  if (t.dataset.input === 'filter') { filter = t.value; $('#list').innerHTML = exoList(); }
  if (t.dataset.input === 'pick' && picking) { picking.query = t.value; paintPicks(); }
  if (t.dataset.input === 'k' || t.dataset.input === 'r') {
    const v = parseFloat(t.value.replace(',', '.'));
    const max = t.dataset.input === 'k' ? 1000 : 3600;
    if (Number.isFinite(v) && v >= 0) draft[t.dataset.input] = Math.min(max, t.dataset.input === 'k' ? v : Math.max(1, Math.round(v)));
    else if (t.dataset.input === 'k') draft.k = 0;
    if (t.dataset.input === 'k') $('#k-unit').textContent = draft.k ? 'kg' : '';
    t.style.width = wide(t.value);
  }
});
document.addEventListener('focusin', ({ target: t }) => { if (t.id === 'k' || t.id === 'r') setTimeout(() => t.select()); });
document.addEventListener('focusout', ({ target: t }) => { if (t.id === 'k' || t.id === 'r') paintDraft(); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('#view input')) ev.target.blur(); });
document.addEventListener('change', async ({ target: t }) => {
  if (t.dataset.change === 'date' && t.value) { Object.assign(seance(), { date: t.value, undated: false }); await save(); render(); }
  if (t.dataset.change === 'import' && t.files[0]) { const f = t.files[0]; t.value = ''; await importFile(f); }
});

for (const i of document.querySelectorAll('[data-icon]')) i.outerHTML = icon(i.dataset.icon);
await load();
theme();
render();

try {
  // Nouvelle version trouvée à l'ouverture : elle s'affiche tout de suite, sauf pendant une action.
  const known = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (known && at.view === 'home' && !$('dialog[open]') && performance.now() < 20_000) location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
} catch { /* pas de mode hors ligne ici */ }
