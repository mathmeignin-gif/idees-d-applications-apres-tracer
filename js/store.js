// Réglages dans localStorage, le reste dans IndexedDB. Rien ne quitte le téléphone.
import { SEED } from './library.js';

const DEFAULTS = { dark: false, rest: 60, sound: true, exported: 0, changed: 0 };
export const settings = {
  ...DEFAULTS,
  ...(() => { try { return JSON.parse(localStorage.getItem('seance') ?? '{}'); } catch { return {}; } })(),
};
export function saveSettings(patch) {
  Object.assign(settings, patch);
  try { localStorage.setItem('seance', JSON.stringify(settings)); } catch { /* stockage plein ou bloqué */ }
}

// Tout est gardé en mémoire et chaque fiche modifiée est réenregistrée aussitôt.
export const db = { clients: [], exos: new Map(), seances: [], modeles: [] };
export const state = { broken: false };
const STORES = ['clients', 'exos', 'seances', 'modeles'];

let idb = null;
const open = () => new Promise((ok, ko) => {
  const r = indexedDB.open('seance', 2);
  // Version 2 : ajoute les séances types, sans toucher au reste.
  r.onupgradeneeded = () => STORES.filter((s) => !r.result.objectStoreNames.contains(s)).forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
  r.onerror = () => ko(r.error);
});
const run = (stores, mode, fn) => new Promise((ok, ko) => {
  const tx = idb.transaction(stores, mode);
  const out = fn(tx);
  tx.oncomplete = () => ok(out);
  tx.onerror = tx.onabort = () => ko(tx.error);
});

// File d'écriture : une seule à la fois, avec la dernière version de chaque fiche. Rien ne s'accumule quand on tape vite.
let waiting = new Map(); // 'store/id' → [store, id, fiche ou null pour effacer]
let writing = null;
function write(entries) {
  for (const e of entries) waiting.set(`${e[0]}/${e[1]}`, e);
  return (writing ??= drain());
}
async function drain() {
  while (waiting.size) {
    const batch = waiting;
    waiting = new Map();
    const commit = () => run(STORES, 'readwrite', (tx) => {
      for (const [store, id, v] of batch.values()) { if (v) tx.objectStore(store).put(v); else tx.objectStore(store).delete(id); }
    });
    try {
      // iOS peut couper la connexion quand le téléphone se verrouille : on la rouvre et on recommence.
      await commit().catch(async () => { idb = await open(); await commit(); });
      state.broken = false;
    } catch {
      state.broken = true;
      waiting = new Map([...batch, ...waiting]); // retenté à la prochaine modification
      break;
    }
  }
  writing = null;
}

export async function load() {
  try {
    idb = await open();
    const [clients, exos, seances, modeles] = (await run(STORES, 'readonly', (tx) => STORES.map((s) => tx.objectStore(s).getAll()))).map((r) => r.result);
    Object.assign(db, { clients, seances, modeles, exos: new Map(exos.map((e) => [e.id, e])) });
  } catch { state.broken = true; }
  const gone = new Set([...db.exos.values()].flatMap((e) => e.merged ?? []));
  for (const e of SEED) if (!db.exos.has(e.id) && !gone.has(e.id)) db.exos.set(e.id, { ...e });
}

const place = (store, v) => {
  if (store === 'exos') return db.exos.set(v.id, v);
  const i = db[store].findIndex((o) => o.id === v.id);
  if (i < 0) db[store].push(v);
  else db[store][i] = v;
};

// `stamp: false` à l'import : la fiche garde sa date de modification.
export async function put(store, values, { stamp = true } = {}) {
  const list = [].concat(values);
  if (!list.length) return;
  const now = Date.now();
  for (const v of list) { if (stamp) v.up = now; place(store, v); }
  saveSettings({ changed: now });
  await write(list.map((v) => [store, v.id, v]));
}

export async function remove(store, id) {
  if (store === 'exos') db.exos.delete(id);
  else db[store] = db[store].filter((o) => o.id !== id);
  saveSettings({ changed: Date.now() });
  await write([[store, id, null]]);
}
