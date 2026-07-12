// IndexedDB-backed key/value storage — the family pattern (Read Later →
// Mutoscope): IDB for durability, localStorage as the quiet fallback so the
// app still works where IDB is missing (jsdom, lockdown browsers).

const DB_NAME = "devoir";
const STORE = "kv";

const STATE_KEY = "dv_state";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadKV(key) {
  try {
    const v = await idbGet(key);
    if (v !== undefined) return v;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export async function saveKV(key, value) {
  try {
    await idbSet(key, value);
  } catch {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  }
}

// The whole app state travels as one document — it's small (text, no media).
export const loadState = () => loadKV(STATE_KEY);
export const saveState = (state) => saveKV(STATE_KEY, state);
