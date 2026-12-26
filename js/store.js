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
export const db = { clients: [], exos: new Map(), seances: [] };
export const state = { broken: false };
const STORES = ['clients', 'exos', 'seances'];

let idb = null;
const open = () => new Promise((ok, ko) => {
  const r = indexedDB.open('seance', 1);
  r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const run = (stores, mode, fn) => new Promise((ok, ko) => {
  const tx = idb.transaction(stores, mode);
  const out = fn(tx);
  tx.oncomplete = () => ok(out);
  tx.onerror = tx.onabort = () => ko(tx.error);
});

export async function load() {
  try {
    idb = await open();
    const [clients, exos, seances] = (await run(STORES, 'readonly', (tx) => STORES.map((s) => tx.objectStore(s).getAll()))).map((r) => r.result);
    Object.assign(db, { clients, seances, exos: new Map(exos.map((e) => [e.id, e])) });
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
  if (idb) await run(store, 'readwrite', (tx) => { for (const v of list) tx.objectStore(store).put(v); }).catch(() => { state.broken = true; });
}

export async function remove(store, id) {
  if (store === 'exos') db.exos.delete(id);
  else db[store] = db[store].filter((o) => o.id !== id);
  saveSettings({ changed: Date.now() });
  if (idb) await run(store, 'readwrite', (tx) => { tx.objectStore(store).delete(id); }).catch(() => { state.broken = true; });
}
