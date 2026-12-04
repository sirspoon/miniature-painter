// Tiny IndexedDB wrapper. Stores: minis (photos + parts), schemes, paints, projects (v4.6).
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('mini-painter', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ['minis', 'schemes', 'paints', 'projects']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}
export const put = (store, v) => tx(store, 'readwrite', s => { s.put(v); });
export const get = (store, id) => tx(store, 'readonly', s => s.get(id));
export const del = (store, id) => tx(store, 'readwrite', s => { s.delete(id); });
export const all = (store) => tx(store, 'readonly', s => s.getAll());
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
