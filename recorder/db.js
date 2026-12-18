// Tiny IndexedDB wrapper. Everything the app keeps lives in the "dad-records" database on the phone.
// Stores:
//   stories: { id, title, text, textFr, ageFit, minutes, source, createdAt }
//   takes:   { id, storyId, title, createdAt, updatedAt, status, sampleRate, totalSamples, marks:[{para, sample}], lastPara, ageFit, exported }
//   chunks:  key [takeId, startSample] -> { takeId, start, pcm: ArrayBuffer (Int16 mono) }
//   clean:   { takeId, pcm: ArrayBuffer (Int16 mono), stats } — the automatically cleaned-up version
const DB = (() => {
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open('dad-records', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        const have = n => db.objectStoreNames.contains(n);
        if (!have('stories')) db.createObjectStore('stories', { keyPath: 'id' });
        if (!have('takes')) db.createObjectStore('takes', { keyPath: 'id' });
        if (!have('chunks')) db.createObjectStore('chunks', { keyPath: ['takeId', 'start'] });
        if (!have('clean')) db.createObjectStore('clean', { keyPath: 'takeId' }); // cleaned-up audio: { takeId, pcm, stats }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  function done(tx) {
    return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
  }
  function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

  async function get(store, key) { const db = await open(); return reqP(db.transaction(store).objectStore(store).get(key)); }
  async function all(store) { const db = await open(); return reqP(db.transaction(store).objectStore(store).getAll()); }
  async function put(store, val) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(val); await done(tx); return val; }
  async function del(store, key) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); await done(tx); }

  const range = (takeId, from = 0) => IDBKeyRange.bound([takeId, from], [takeId, Infinity]);

  async function chunks(takeId) { const db = await open(); return reqP(db.transaction('chunks').objectStore('chunks').getAll(range(takeId))); }
  async function chunksFrom(takeId, from) { const db = await open(); return reqP(db.transaction('chunks').objectStore('chunks').getAll(range(takeId, from))); }

  // Writes one chunk and the updated take record in a single transaction, so they always agree.
  async function appendChunk(take, start, int16) {
    const db = await open();
    const tx = db.transaction(['chunks', 'takes'], 'readwrite');
    tx.objectStore('chunks').put({ takeId: take.id, start, pcm: int16.buffer });
    tx.objectStore('takes').put(take);
    await done(tx);
  }

  // Cut a take back to `sample`: drop later chunks and shorten the one that spans it.
  async function truncate(take, sample) {
    const db = await open();
    const list = await chunks(take.id);
    const tx = db.transaction(['chunks', 'takes'], 'readwrite');
    const st = tx.objectStore('chunks');
    for (const c of list) {
      const len = c.pcm.byteLength / 2;
      if (c.start >= sample) st.delete([take.id, c.start]);
      else if (c.start + len > sample) st.put({ takeId: take.id, start: c.start, pcm: c.pcm.slice(0, (sample - c.start) * 2) });
    }
    take.totalSamples = sample;
    take.marks = (take.marks || []).filter(m => m.sample <= sample);
    take.updatedAt = Date.now();
    tx.objectStore('takes').put(take);
    await done(tx);
  }

  async function deleteTake(id) {
    const db = await open();
    const tx = db.transaction(['chunks', 'takes', 'clean'], 'readwrite');
    tx.objectStore('chunks').delete(range(id));
    tx.objectStore('takes').delete(id);
    tx.objectStore('clean').delete(id);
    await done(tx);
  }

  // After a crash the take record may lag the chunks by one write; the chunks are the truth.
  async function recount(take) {
    const list = await chunks(take.id);
    let end = 0;
    for (const c of list) end = Math.max(end, c.start + c.pcm.byteLength / 2);
    if (end !== take.totalSamples) { take.totalSamples = end; await put('takes', take); }
    return take;
  }

  return { open, get, all, put, del, chunks, chunksFrom, appendChunk, truncate, deleteTake, recount };
})();
