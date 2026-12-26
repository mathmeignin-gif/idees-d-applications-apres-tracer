// Règles de l'appli, sans affichage : perfs, alertes, résumé, sauvegarde. Testé par tests/core.test.mjs.

export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const num = (v) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 });

/* ---------- Dates : toujours AAAA-MM-JJ, à l'heure du téléphone ---------- */
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const local = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d); };
export function dateText(s, long = false) {
  if (s.undated) return `${local(s.date).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}, jour non noté`;
  return local(s.date).toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
}

/* ---------- Séries : { r: reps, x: reps en plus, k: charge (0 = poids du corps, null = pas notée), rpe } ---------- */
export const UNITS = { reps: 'Reps', sec: 'Secondes', ar: 'Allers-retours' };

export function setText(s, unit = 'reps') {
  const r = `${s.r ?? '?'}${s.x ? `+${s.x}` : ''}`;
  const load = s.k === null || s.k === undefined ? '?' : s.k === 0 ? 'PDC' : `${num(s.k)} kg`;
  if (unit === 'reps') return `${r} × ${load}`;
  const amount = unit === 'sec' ? `${r} s` : `${r} aller${s.r > 1 ? 's' : ''}-retour${s.r > 1 ? 's' : ''}`;
  return s.k ? `${amount} × ${load}` : amount;
}

// Même chose, écrit pour le client.
function plainSet(s, unit) {
  if (s.r === null || s.r === undefined) return null;
  const amount = unit === 'reps' ? `${s.r}${s.x ? `+${s.x}` : ''} reps` : setText({ ...s, k: 0 }, unit);
  if (s.k === null || s.k === undefined) return amount;
  if (s.k === 0) return unit === 'reps' ? `${amount} au poids du corps` : amount;
  return `${amount} à ${num(s.k)} kg`;
}

// Consigne tirée d'une séance déjà faite, pour en créer une séance type : « 3 × 12-20 ». Les charges dépendent du client, elles n'y sont pas.
export function planText(sets, unit = 'reps') {
  const r = sets.map((s) => s.r).filter((v) => v !== null && v !== undefined);
  if (!r.length) return '';
  const [min, max] = [Math.min(...r), Math.max(...r)];
  return `${sets.length} × ${min === max ? min : `${min}-${max}`}${{ sec: ' s', ar: max > 1 ? ' allers-retours' : ' aller-retour' }[unit] ?? ''}`;
}

export const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.start ?? 0) - (b.start ?? 0));

/* ---------- Ce que le client a déjà fait ---------- */
// Passages précédents d'un exercice, du plus récent au plus ancien. `before` : la séance en cours, à ne pas compter.
export function past(seances, client, exo, before = null) {
  return seances
    .filter((s) => s.client === client && s.id !== before?.id && (!before || byDate(s, before) <= 0))
    .sort((a, b) => byDate(b, a))
    .flatMap((s) => s.items.filter((i) => i.exo === exo && (i.sets.length || i.note)).map((item) => ({ seance: s, item })));
}
export const lastPerf = (list) => list.find((p) => p.item.sets.length) ?? null;
export const lastNote = (list) => list.find((p) => p.item.note) ?? null;

// Valeurs proposées pour la prochaine série : la même série la dernière fois, sinon la série juste avant.
export function suggest(sets, last) {
  const same = last?.item.sets[sets.length];
  const prev = sets.at(-1) ?? last?.item.sets.at(-1);
  const from = same ?? prev;
  return { r: from?.r ?? prev?.r ?? 10, k: from?.k ?? prev?.k ?? 0, x: 0, rpe: null };
}

// Progrès par rapport à la fois d'avant, ou '' s'il n'y en a pas.
export function progress(item, prev, unit = 'reps') {
  const top = (sets) => {
    const k = Math.max(...sets.map((s) => s.k ?? -1));
    return { k, r: Math.max(...sets.filter((s) => (s.k ?? -1) === k).map((s) => s.r ?? 0)) };
  };
  if (!prev?.sets.length || !item.sets.length) return '';
  const a = top(item.sets);
  const b = top(prev.sets);
  if (a.k < 0 || b.k < 0) return '';
  if (a.k > b.k) return `+${num(a.k - b.k)} kg`;
  if (a.k === b.k && a.r > b.r) return `+${a.r - b.r} ${unit === 'sec' ? 's' : unit === 'ar' ? `aller-retour` : a.r - b.r > 1 ? 'reps' : 'rep'}`;
  return '';
}

/* ---------- Message pour le client. Les remarques et le RPE restent chez le coach. ---------- */
export function recap(seance, { clientName, exos, seances }) {
  const lines = seance.items.filter((i) => i.sets.length).map((i) => {
    const exo = exos.get(i.exo);
    const unit = exo?.unit ?? 'reps';
    const parts = [];
    for (const text of i.sets.map((s) => plainSet(s, unit)).filter(Boolean)) {
      if (parts.at(-1)?.text === text) parts.at(-1).n++;
      else parts.push({ text, n: 1 });
    }
    const up = progress(i, lastPerf(past(seances, seance.client, i.exo, seance))?.item, unit);
    return `-> ${exo?.name ?? 'Exercice'} : ${parts.map((p) => (p.n > 1 ? `${p.n} × ${p.text}` : p.text)).join(', ')}${up ? ` (${up} par rapport à la dernière fois)` : ''}`;
  });
  return `Séance du ${dateText(seance, true)}\n\n${lines.join('\n')}\n\nBravo ${clientName} !`;
}

/* ---------- Exercices ---------- */
// Chaque mot tapé doit être le début d'un mot du nom ou d'une abréviation.
export function search(list, query) {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return list;
  const score = (e) => {
    const name = fold(e.name).split(' ');
    const all = [...name, ...(e.alias ?? []).flatMap((a) => fold(a).split(' '))];
    if (!words.every((w) => all.some((n) => n.startsWith(w)))) return -1;
    return words.filter((w) => name.some((n) => n.startsWith(w))).length + ((e.alias ?? []).some((a) => fold(a) === fold(query)) ? 5 : 0);
  };
  return list.map((e) => [score(e), e]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).map(([, e]) => e);
}

// Réunit deux exercices qui n'en font qu'un. Renvoie seulement les fiches à réenregistrer.
export function mergeExos({ clients, seances, exos, modeles = [] }, from, into) {
  const a = exos.get(from);
  const b = exos.get(into);
  const target = { ...b, alias: [...new Set([...(b.alias ?? []), a.name, ...(a.alias ?? [])])], merged: [...new Set([...(b.merged ?? []), from, ...(a.merged ?? [])])] };
  const swap = (o) => {
    if (!o || !(from in o)) return o;
    const { [from]: old, ...rest } = o;
    return { ...rest, [into]: rest[into] || old };
  };
  return {
    exo: target,
    clients: clients.filter((c) => from in (c.avoid ?? {}) || from in (c.tune ?? {})).map((c) => ({ ...c, avoid: swap(c.avoid), tune: swap(c.tune) })),
    seances: seances.filter((s) => s.items.some((i) => i.exo === from)).map((s) => ({ ...s, items: joinItems(s.items.map((i) => (i.exo === from ? { ...i, exo: into } : i))) })),
    modeles: modeles.filter((m) => m.items.some((i) => i.exo === from)).map((m) => ({ ...m, items: once(m.items.map((i) => (i.exo === from ? { ...i, exo: into } : i))) })),
  };
}
const once = (items) => items.filter((i, n) => items.findIndex((o) => o.exo === i.exo) === n);
function joinItems(items) {
  const out = [];
  for (const i of items) {
    const same = out.find((o) => o.exo === i.exo);
    if (!same) out.push({ ...i });
    else Object.assign(same, { sets: [...same.sets, ...i.sets], note: [same.note, i.note].filter(Boolean).join(' / '), plan: same.plan || i.plan || '' });
  }
  return out;
}

/* ---------- Sauvegarde ---------- */
export const backup = ({ clients, exos, seances, modeles = [] }) => ({ app: 'seance', v: 1, date: new Date().toISOString(), clients, exos: [...exos.values()], seances, modeles });

const text = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
const number = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const ident = (v) => { if (typeof v !== 'string' || !/^[\w-]{1,60}$/.test(v)) throw new Error('fichier abîmé'); return v; };
const dict = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [ident(k), text(v)]));

// Vérifie un fichier importé et ne garde que ce que l'appli connaît.
export function readBackup(raw) {
  let d;
  try { d = JSON.parse(raw); } catch { throw new Error('ce fichier n’est pas une sauvegarde de Séance'); }
  if (d?.app !== 'seance' || !Array.isArray(d.clients) || !Array.isArray(d.exos) || !Array.isArray(d.seances)) throw new Error('ce fichier n’est pas une sauvegarde de Séance');
  return {
    clients: d.clients.map((c) => ({ id: ident(c.id), name: text(c.name, 80) || 'Client', avoid: dict(c.avoid), tune: dict(c.tune), up: number(c.up) ?? 0 })),
    exos: d.exos.map((e) => ({
      id: ident(e.id), name: text(e.name, 120) || 'Exercice', alias: (e.alias ?? []).map((a) => text(a, 120)), group: text(e.group, 60),
      unit: e.unit in UNITS ? e.unit : 'reps', step: number(e.step) || 2.5, merged: (e.merged ?? []).map(ident), off: e.off === true, up: number(e.up) ?? 0,
    })),
    seances: d.seances.map((s) => {
      if (!/^\d{4}-\d\d-\d\d$/.test(s.date)) throw new Error('fichier abîmé');
      return {
        id: ident(s.id), client: ident(s.client), date: s.date, undated: s.undated === true, start: number(s.start), end: number(s.end), up: number(s.up) ?? 0,
        note: text(s.note, 2000), msg: text(s.msg, 5000), auto: text(s.auto, 9000), // remarque du coach, résumé réécrit, et le résumé automatique qu'il remplace
        items: (s.items ?? []).map((i) => ({
          exo: ident(i.exo), note: text(i.note), plan: text(i.plan, 200),
          sets: (i.sets ?? []).map((x) => ({ r: number(x.r), x: number(x.x) ?? 0, k: number(x.k), rpe: number(x.rpe), t: number(x.t) })),
        })),
      };
    }),
    // Absentes des sauvegardes d'avant les séances types.
    modeles: (Array.isArray(d.modeles) ? d.modeles : []).map((m) => ({
      id: ident(m.id), name: text(m.name, 80) || 'Séance type', up: number(m.up) ?? 0,
      items: (m.items ?? []).map((i) => ({ exo: ident(i.exo), plan: text(i.plan, 200) })),
    })),
  };
}

// Ajoute un fichier aux données du téléphone : rien n'est effacé, et la version la plus récente de chaque fiche gagne.
export function planImport(db, file) {
  const merged = new Map([...db.exos.values()].flatMap((e) => (e.merged ?? []).map((id) => [id, e.id])));
  const real = (id) => merged.get(id) ?? id;
  const keys = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [real(k), v]));
  const newer = (list, inc) => { const old = list.find((o) => o.id === inc.id); return !old || inc.up > (old.up ?? 0); };
  return {
    clients: file.clients.filter((c) => newer(db.clients, c)).map((c) => ({ ...c, avoid: keys(c.avoid), tune: keys(c.tune) })),
    exos: file.exos.filter((e) => !merged.has(e.id) && newer([...db.exos.values()], e)),
    seances: file.seances.filter((s) => newer(db.seances, s)).map((s) => ({ ...s, items: joinItems(s.items.map((i) => ({ ...i, exo: real(i.exo) }))) })),
    modeles: (file.modeles ?? []).filter((m) => newer(db.modeles ?? [], m)).map((m) => ({ ...m, items: once(m.items.map((i) => ({ ...i, exo: real(i.exo) }))) })),
  };
}
