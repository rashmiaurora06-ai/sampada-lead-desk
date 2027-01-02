// Keeps model answers in this browser, so a lead is paid for once.
const open = () => new Promise((ok, fail) => {
  // Version 2 also repairs a browser where the store was never created.
  const r = indexedDB.open('sampada-lead-desk', 2);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('scores')) r.result.createObjectStore('scores'); };
  // An older tab still holding the store must not leave this one waiting.
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
  r.onerror = () => fail(r.error);
  r.onblocked = () => fail(new Error('Close other tabs of this app'));
});
export async function loadScores() {
  try {
    const store = (await open()).transaction('scores').objectStore('scores');
    const get = (req) => new Promise((ok) => (req.onsuccess = () => ok(req.result)));
    const [keys, values] = await Promise.all([get(store.getAllKeys()), get(store.getAll())]);
    return new Map(keys.map((k, i) => [k, values[i]]));
  } catch { return new Map(); }
}
export async function saveScore(key, value) {
  try { (await open()).transaction('scores', 'readwrite').objectStore('scores').put(value, key); } catch {}
}
