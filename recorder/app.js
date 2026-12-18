// Dad Records — screens and flow. Plain JS, no build step.
const $app = document.getElementById('app');
const LS = 'recorder:';
const settings = Object.assign({ wpm: 120, fontSize: 30 }, JSON.parse(localStorage.getItem(LS + 'settings') || '{}'));
const saveSettings = () => localStorage.setItem(LS + 'settings', JSON.stringify(settings));

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const words = t => (t.match(/\S+/g) || []).length;
const paragraphs = t => {
  const s = String(t || '').replace(/\r/g, '').trim();
  let parts = s.split(/\n\s*\n/);
  if (parts.length === 1) parts = s.split(/\n/);
  return parts.map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
};
const minutesFor = t => Math.max(1, Math.ceil(words(t) / 130));
const fmtDate = ts => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function modal(title, body, buttons) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal"><h3>${esc(title)}</h3>${body ? `<p class="muted">${esc(body)}</p>` : ''}</div>`;
    const m = wrap.firstChild;
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.className = 'big ' + (b.cls || 'secondary'); el.textContent = b.label;
      el.onclick = () => { wrap.remove(); resolve(b.value); };
      m.appendChild(el);
    });
    wrap.addEventListener('click', e => { if (e.target === wrap) { wrap.remove(); resolve(null); } });
    document.body.appendChild(wrap);
  });
}

// ---------- stories ----------
async function allStories() {
  const mine = await DB.all('stories');
  mine.sort((a, b) => b.createdAt - a.createdAt);
  return { starter: STARTER_STORIES, mine };
}
async function getStory(id) {
  return STARTER_STORIES.find(s => s.id === id) || await DB.get('stories', id);
}

// Accepts the shared "dad-stories" JSON (one story or a list), a bare {title,text} or array of them,
// or plain text where each story starts with a line "# Title".
function parseImport(raw) {
  raw = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  let list = null;
  if (raw[0] === '{' || raw[0] === '[') {
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error('This looks like a story file, but it is damaged or incomplete.'); }
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.stories)) list = data.stories;
    else list = [data];
  } else {
    list = [];
    let cur = null;
    for (const line of raw.replace(/\r/g, '').split('\n')) {
      const m = line.match(/^#\s+(.+)/);
      if (m) { cur = { title: m[1].trim(), text: '' }; list.push(cur); }
      else if (cur) cur.text += line + '\n';
    }
    if (!list.length) throw new Error('No stories found. Each story needs a first line starting with "# " and the title.');
  }
  const out = list.filter(s => s && typeof s.title === 'string' && typeof s.text === 'string' && s.text.trim())
    .map(s => ({
      id: 'my-' + (s.id ? String(s.id).replace(/[^\w-]/g, '').slice(0, 60) : uid()),
      title: s.title.trim().slice(0, 140), text: s.text.trim(), textFr: s.textFr || '',
      ageFit: ['both', 'older', 'younger'].includes(s.ageFit) ? s.ageFit : 'both',
      language: s.language || 'en', theme: s.theme || [], scary: s.scary || '', summary: s.summary || '',
      source: s.source || 'Imported', createdAt: Date.now()
    }));
  if (!out.length) throw new Error('No stories found in that file. Each story needs a title and its text.');
  return out;
}
async function saveImported(list) {
  for (const s of list) await DB.put('stories', s);
  return list.length;
}

// ---------- router ----------
const routes = {};
let leaveHook = null;
async function go(hash, replace) {
  if (replace) history.replaceState(null, '', '#' + hash); else location.hash = hash;
  if (replace) render();
}
async function render() {
  if (leaveHook) { const h = leaveHook; leaveHook = null; await h(); }
  const [name, ...rest] = (location.hash.slice(1) || 'home').split('/');
  const fn = routes[name] || routes.home;
  window.scrollTo(0, 0);
  await fn(...rest.map(decodeURIComponent));
}
window.addEventListener('hashchange', render);

// ---------- home ----------
routes.home = async () => {
  const takes = (await DB.all('takes')).sort((a, b) => b.updatedAt - a.updatedAt);
  const unfinished = takes.filter(t => t.status !== 'done');
  const done = takes.filter(t => t.status === 'done');
  const cleanLen = {};
  for (const t of done) { const c = await DB.get('clean', t.id); if (c) cleanLen[t.id] = c.stats.after; }
  $app.innerHTML = `<section class="screen">
    <div class="topbar"><h1>Dad Records</h1><button class="back" id="about" aria-label="About">ⓘ</button></div>
    ${unfinished.map(t => `<button class="card tap banner" data-resume="${t.id}">
        <span class="t">Unfinished: ${esc(t.title)}</span>
        <span class="s">${fmtTime(t.totalSamples / t.sampleRate)} saved · tap to continue</span></button>`).join('')}
    <button class="big primary" id="new">● Record a story</button>
    <h2>My recordings</h2>
    <div class="list">${done.length ? done.map(t => `<button class="card tap" data-play="${t.id}">
        <span class="t">${esc(t.title)}</span>
        <span class="s">${fmtDate(t.createdAt)} · ${fmtTime(cleanLen[t.id] ?? t.totalSamples / t.sampleRate)}</span></button>`).join('')
      : '<p class="muted">Nothing recorded yet. Tap “Record a story” to start.</p>'}</div>
  </section>`;
  $app.querySelector('#new').onclick = () => go('pick');
  $app.querySelector('#about').onclick = () => go('about');
  $app.querySelectorAll('[data-play]').forEach(b => b.onclick = () => go('play/' + b.dataset.play));
  $app.querySelectorAll('[data-resume]').forEach(b => b.onclick = () => resumeTake(b.dataset.resume));
};

async function resumeTake(id) {
  const take = await DB.recount(await DB.get('takes', id));
  const choice = await modal(take.title, `${fmtTime(take.totalSamples / take.sampleRate)} is saved. What would you like to do?`, [
    { label: 'Continue where I stopped', value: 'continue', cls: 'primary' },
    { label: 'Redo the last paragraph', value: 'redo' },
    { label: 'Finish — keep what I have', value: 'finish' },
    { label: 'Delete this recording', value: 'delete', cls: 'danger' },
  ]);
  if (!choice) return;
  if (choice === 'continue') return go(`record/${take.storyId}/${take.id}`);
  if (choice === 'redo') { await cutToParagraph(take, take.lastPara || 0); return go(`record/${take.storyId}/${take.id}`); }
  if (choice === 'finish') { take.status = 'done'; take.updatedAt = Date.now(); await DB.put('takes', take); return go('clean/' + take.id); }
  if (choice === 'delete') {
    const ok = await modal('Delete this recording?', 'This cannot be undone.', [{ label: 'Delete', value: true, cls: 'danger' }, { label: 'Keep it', value: false }]);
    if (ok) { await DB.deleteTake(take.id); toast('Deleted'); render(); }
  }
}

// Cut the take back to where paragraph `para` began (snapped to a nearby pause).
async function cutToParagraph(take, para) {
  const marks = (take.marks || []).filter(m => m.para <= para);
  let at = 0;
  if (marks.length) {
    const m = marks[marks.length - 1];
    at = m.sample > 0 ? await nearestPause(take, m.sample) : 0;
    para = m.para;
  }
  at = Math.min(at, take.totalSamples);
  await DB.truncate(take, at);
  take.lastPara = para;
  await DB.put('takes', take);
  return para;
}

// ---------- pick a story ----------
routes.pick = async (tab = 'starter') => {
  const { starter, mine } = await allStories();
  const storyBtn = s => `<button class="card tap" data-story="${esc(s.id)}"><span class="t">${esc(s.title)}</span>
     <span class="s">About ${minutesFor(s.text)} min${s.summary ? ' · ' + esc(s.summary) : ''}</span></button>`;
  let body = '';
  if (tab === 'starter') {
    body = `${mine.length ? `<h2>My stories</h2><div class="list">${mine.map(storyBtn).join('')}</div>` : ''}
      <h2>Starter stories</h2><div class="list">${starter.map(storyBtn).join('')}</div>`;
  } else if (tab === 'paste') {
    body = `<p class="muted">Paste a story. Leave a blank line between paragraphs.</p>
      <input type="text" id="title" placeholder="Story title" maxlength="140">
      <textarea id="text" placeholder="Paste the story text here"></textarea>
      <button class="big primary" id="save">Use this story</button>`;
  } else {
    body = `<p class="muted">Bring in stories from the Story Finder app or a file someone sent you.</p>
      <button class="big primary" id="file">Choose a story file</button>
      <input type="file" id="fileIn" accept=".json,.txt,application/json,text/plain" hidden multiple>
      <p class="muted">Or paste a story list here:</p>
      <textarea id="raw" placeholder='# First story title&#10;Story text…&#10;&#10;# Second story title&#10;Story text…'></textarea>
      <button class="big secondary" id="imp">Add these stories</button>`;
  }
  $app.innerHTML = `<section class="screen">
    <div class="topbar"><button class="back" id="back" aria-label="Back">←</button><h1>Pick a story</h1></div>
    <div class="tabs"><button data-tab="starter" class="${tab === 'starter' ? 'on' : ''}">Stories</button>
      <button data-tab="paste" class="${tab === 'paste' ? 'on' : ''}">Paste</button>
      <button data-tab="import" class="${tab === 'import' ? 'on' : ''}">Import</button></div>
    ${body}</section>`;
  $app.querySelector('#back').onclick = () => go('home');
  $app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => go('pick/' + b.dataset.tab, true));
  $app.querySelectorAll('[data-story]').forEach(b => b.onclick = () => storyMenu(b.dataset.story));
  if (tab === 'paste') $app.querySelector('#save').onclick = async () => {
    const title = $app.querySelector('#title').value.trim(), text = $app.querySelector('#text').value.trim();
    if (!text) return toast('Paste the story text first');
    const s = { id: 'my-' + uid(), title: title || 'My story', text, ageFit: 'both', language: 'en', source: 'Pasted', createdAt: Date.now() };
    await DB.put('stories', s);
    go('record/' + s.id);
  };
  if (tab === 'import') {
    const fileIn = $app.querySelector('#fileIn');
    $app.querySelector('#file').onclick = () => fileIn.click();
    fileIn.onchange = async () => {
      let n = 0;
      try { for (const f of fileIn.files) n += await saveImported(parseImport(await f.text())); toast(`Added ${n} ${n === 1 ? 'story' : 'stories'}`); go('pick/starter', true); }
      catch (e) { modal('Could not read that file', e.message, [{ label: 'OK', value: 1 }]); }
    };
    $app.querySelector('#imp').onclick = async () => {
      try { const n = await saveImported(parseImport($app.querySelector('#raw').value)); toast(`Added ${n} ${n === 1 ? 'story' : 'stories'}`); go('pick/starter', true); }
      catch (e) { modal('Could not add those stories', e.message, [{ label: 'OK', value: 1 }]); }
    };
  }
};

async function storyMenu(id) {
  const s = await getStory(id);
  const isMine = id.startsWith('my-');
  const btns = [{ label: '● Record this story', value: 'rec', cls: 'primary' }];
  if (isMine) btns.push({ label: 'Remove from my stories', value: 'del', cls: 'danger' });
  btns.push({ label: 'Back', value: null });
  const c = await modal(s.title, `About ${minutesFor(s.text)} minutes to read.`, btns);
  if (c === 'rec') go('record/' + id);
  if (c === 'del') { await DB.del('stories', id); toast('Removed'); render(); }
}

// Files shared to the app from another app (Story Finder's "Send to recorder").
routes.shared = async () => {
  try {
    const cache = await caches.open('share-inbox');
    const reqs = await cache.keys();
    let n = 0;
    for (const r of reqs) { const res = await cache.match(r); n += await saveImported(parseImport(await res.text())); await cache.delete(r); }
    if (n) toast(`Added ${n} ${n === 1 ? 'story' : 'stories'}`);
  } catch (e) { await modal('Could not read the shared story', e.message, [{ label: 'OK', value: 1 }]); }
  go('pick/starter', true);
};

// ---------- teleprompter + recording ----------
routes.record = async (storyId, takeId) => {
  const story = await getStory(storyId);
  if (!story) return go('home', true);
  const paras = paragraphs(story.text);
  let take = takeId ? await DB.get('takes', takeId) : null;
  if (take) { await DB.recount(take); if (take.status === 'recording') { take.status = 'paused'; await DB.put('takes', take); } }

  $app.innerHTML = `<div class="prompter">
    <div class="head"><button class="back" id="back" aria-label="Back">←</button>
      <div class="title">${esc(story.title)}</div><div class="time" id="time">0:00</div></div>
    <div class="scroller" id="sc" style="--fs:${settings.fontSize}px">
      <div class="pad-top"></div>
      ${paras.map((p, i) => `<p class="para" data-i="${i}">${esc(p)}</p>`).join('')}
      <div class="pad-bot"></div>
    </div>
    <div class="marker" id="mk"></div>
    <div class="controls">
      <div class="paused-note" id="pn">Tap the words to start or stop scrolling</div>
      <div class="meter"><i id="lv"></i></div>
      <div class="ctl-row">
        <button id="slow" aria-label="Slower">Slower</button>
        <div class="speed" id="spd"></div>
        <button id="fast" aria-label="Faster">Faster</button>
        <button id="aminus" aria-label="Smaller text">A−</button>
        <button id="aplus" aria-label="Bigger text">A+</button>
      </div>
      <div class="ctl-row">
        <button id="redo">↺ Restart paragraph</button>
        <button id="finish" hidden>✓ Finished</button>
      </div>
      <button class="recbtn idle" id="rec"><span class="dot"></span><span id="recl">Record</span></button>
    </div></div>`;

  const sc = $app.querySelector('#sc'), mk = $app.querySelector('#mk'), pn = $app.querySelector('#pn');
  const recBtn = $app.querySelector('#rec'), recL = $app.querySelector('#recl'), timeEl = $app.querySelector('#time');
  const finishBtn = $app.querySelector('#finish'), lv = $app.querySelector('#lv');
  const paraEls = [...sc.querySelectorAll('.para')];
  let pos = 0, scrolling = false, manualUntil = 0, cur = -1, raf = 0, last = 0;
  let rec = null, state = take && take.totalSamples > 0 ? 'paused' : 'idle'; // idle | starting | recording | paused | busy
  let wakeLock = null, alive = true;

  const padTop = () => sc.querySelector('.pad-top').offsetHeight;
  const placeMarker = () => { mk.style.top = (sc.offsetTop + padTop()) + 'px'; };
  const paraTop = i => paraEls[i].offsetTop - sc.querySelector('.pad-top').offsetTop - padTop();
  const pxPerSec = () => {
    const h = paraEls.length ? paraEls[paraEls.length - 1].offsetTop + paraEls[paraEls.length - 1].offsetHeight - paraEls[0].offsetTop : 1;
    return (settings.wpm / 60) * (h / Math.max(1, words(story.text)));
  };
  const showSpeed = () => { $app.querySelector('#spd').textContent = `${settings.wpm} words/min`; };
  const setScrolling = on => { scrolling = on; pn.textContent = on ? 'Tap the words to pause scrolling' : 'Scrolling paused — tap the words to go on'; };
  const jumpTo = i => { pos = Math.max(0, paraTop(i) - 4); sc.scrollTop = pos; updateCur(); };

  function updateCur() {
    let c = 0;
    const line = settings.fontSize * 1.55; // the line just under the marker is the one being read
    for (let i = 0; i < paraEls.length; i++) if (paraTop(i) <= pos + line * 0.9) c = i;
    if (c !== cur) {
      paraEls.forEach((el, i) => { el.classList.toggle('cur', i === c); el.classList.toggle('past', i < c); });
      cur = c;
      if (state === 'recording' && rec && rec.armed) { take.marks.push({ para: c, sample: rec.samples }); take.lastPara = c; }
    }
  }

  function frame(t) {
    if (!alive) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0; last = t;
    if (performance.now() < manualUntil) pos = sc.scrollTop;
    else if (scrolling) { pos = Math.min(pos + pxPerSec() * dt, sc.scrollHeight - sc.clientHeight); sc.scrollTop = pos; }
    updateCur();
    if (rec && take) timeEl.textContent = fmtTime(rec.samples / take.sampleRate);
    raf = requestAnimationFrame(frame);
  }

  // Finger scrolling takes over; a plain tap toggles auto-scroll.
  ['touchstart', 'touchmove', 'wheel'].forEach(ev => sc.addEventListener(ev, () => { manualUntil = performance.now() + 600; }, { passive: true }));
  sc.addEventListener('scroll', () => { if (performance.now() < manualUntil) pos = sc.scrollTop; }, { passive: true });
  sc.addEventListener('click', () => setScrolling(!scrolling));

  $app.querySelector('#slow').onclick = () => { settings.wpm = Math.max(60, settings.wpm - 10); saveSettings(); showSpeed(); };
  $app.querySelector('#fast').onclick = () => { settings.wpm = Math.min(220, settings.wpm + 10); saveSettings(); showSpeed(); };
  const resize = d => { const keep = cur; settings.fontSize = Math.max(20, Math.min(48, settings.fontSize + d)); saveSettings(); sc.style.setProperty('--fs', settings.fontSize + 'px'); jumpTo(Math.max(0, keep)); };
  $app.querySelector('#aminus').onclick = () => resize(-3);
  $app.querySelector('#aplus').onclick = () => resize(3);

  async function lockScreenOn() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.onrelease = () => { wakeLock = null; }; } } catch {}
  }

  async function countdown() {
    const el = document.createElement('div'); el.className = 'countdown'; document.body.appendChild(el);
    for (const n of [3, 2, 1]) { el.textContent = n; await sleep(800); if (!alive) break; }
    el.remove();
  }

  function setUI() {
    recBtn.className = 'recbtn ' + (state === 'recording' ? 'on' : 'idle');
    recL.textContent = state === 'recording' ? 'Pause' : state === 'paused' ? 'Continue recording' : state === 'idle' ? 'Record' : '…';
    timeEl.classList.toggle('rec', state === 'recording');
    finishBtn.hidden = !(state === 'recording' || state === 'paused');
  }

  async function startRecording() {
    if (!take) {
      take = { id: uid(), storyId, title: story.title, createdAt: Date.now(), updatedAt: Date.now(), status: 'paused',
        sampleRate: 0, totalSamples: 0, marks: [], lastPara: 0, ageFit: story.ageFit || 'both', exported: false };
    }
    state = 'starting'; setUI();
    rec = new Recorder(take, { onLevel: p => { lv.style.width = Math.min(100, p * 140) + '%'; }, onInterrupt: why => interrupted(why) });
    try { await rec.open(); }
    catch (e) {
      rec = null; state = take.totalSamples ? 'paused' : 'idle'; setUI();
      const msg = e && e.name === 'NotAllowedError' ? 'Dad Records needs the microphone. Tap the lock icon by the address bar, or open your phone’s app settings, and allow the microphone.' : 'The microphone could not start. Close other apps that might be using it and try again.';
      return modal('Microphone not available', msg, [{ label: 'OK', value: 1 }]);
    }
    await DB.put('takes', take);
    await countdown();
    if (!alive || state !== 'starting') return;
    rec.arm();
    take.status = 'recording';
    const lm = take.marks[take.marks.length - 1];
    if (!lm || lm.sample !== take.totalSamples) take.marks.push({ para: Math.max(0, cur), sample: take.totalSamples });
    take.lastPara = Math.max(0, cur);
    state = 'recording'; setUI(); setScrolling(true);
  }

  async function pauseRecording(note) {
    if (!rec || (state !== 'recording' && state !== 'starting')) return;
    state = 'busy'; setUI(); setScrolling(false);
    const r = rec; rec = null;
    await r.close();
    take.status = 'paused'; take.lastPara = Math.max(0, cur); take.updatedAt = Date.now();
    await DB.put('takes', take);
    lv.style.width = '0';
    state = 'paused'; setUI();
    timeEl.textContent = fmtTime(take.totalSamples / take.sampleRate);
    if (note) toast(note, 4000);
  }

  function interrupted() { pauseRecording('Paused — everything so far is saved'); }

  recBtn.onclick = () => {
    if (state === 'recording') pauseRecording();
    else if (state === 'idle' || state === 'paused') startRecording();
  };

  $app.querySelector('#redo').onclick = async () => {
    if (state === 'busy' || state === 'starting') return;
    const wasRecording = state === 'recording';
    if (wasRecording) await pauseRecording();
    if (take && take.totalSamples > 0 && (wasRecording || state === 'paused')) {
      state = 'busy'; setUI();
      const p = await cutToParagraph(take, Math.max(0, cur));
      jumpTo(p);
      timeEl.textContent = fmtTime(take.totalSamples / take.sampleRate);
      state = take.totalSamples ? 'paused' : 'idle'; setUI();
      if (wasRecording) { toast('Going back to the start of this paragraph'); startRecording(); }
      else toast('Cut back to the start of this paragraph. Tap Continue when ready.');
    } else {
      jumpTo(Math.max(0, cur));
    }
  };

  finishBtn.onclick = async () => {
    if (state === 'recording') await pauseRecording();
    if (!take || !take.totalSamples) return;
    take.status = 'done'; take.updatedAt = Date.now();
    await DB.put('takes', take);
    go('clean/' + take.id);
  };

  $app.querySelector('#back').onclick = async () => {
    if (state === 'recording') await pauseRecording();
    if (take && take.status !== 'done' && take.totalSamples > 0) toast('Saved. You can continue it from the home screen.', 3500);
    else if (take && !take.totalSamples) await DB.deleteTake(take.id);
    go('home');
  };

  const onVis = () => {
    if (document.visibilityState === 'hidden') pauseRecording('Paused when the screen turned off — everything so far is saved');
    else lockScreenOn();
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', onVis);

  leaveHook = async () => {
    alive = false; cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', onVis);
    if (state === 'recording') await pauseRecording();
    if (rec) await rec.close();
    try { wakeLock && await wakeLock.release(); } catch {}
  };

  // initial layout
  showSpeed(); placeMarker(); setScrolling(false); lockScreenOn();
  pn.textContent = state === 'paused' ? 'Saved so far: ' + fmtTime(take.totalSamples / take.sampleRate) + '. Tap Continue when ready.' : 'Tap the words to start or stop scrolling';
  if (take) timeEl.textContent = fmtTime(take.totalSamples / take.sampleRate);
  jumpTo(take ? (take.lastPara || 0) : 0);
  setUI();
  window.addEventListener('resize', placeMarker);
  raf = requestAnimationFrame(frame);
};

// ---------- automatic cleanup ----------
routes.clean = async takeId => {
  const take = await DB.get('takes', takeId);
  if (!take) return go('home', true);
  $app.innerHTML = `<section class="screen">
    <div class="topbar"><h1>${esc(take.title)}</h1></div>
    <div class="card"><p class="t"><b>Tidying up your recording…</b></p>
      <p class="muted">Removing background hum and hiss, evening out the volume, and shortening long pauses. This stays on your phone.</p>
      <div class="meter" style="height:14px;margin-top:14px"><i id="bar"></i></div></div>
  </section>`;
  const bar = $app.querySelector('#bar');
  let alive = true; leaveHook = async () => { alive = false; };
  try {
    await cleanTake(take, p => { bar.style.width = Math.round(p * 100) + '%'; });
  } catch (e) {
    console.error(e);
    if (alive) await modal('Could not tidy up this recording', 'Your original recording is safe. You can play it as it is.', [{ label: 'OK', value: 1 }]);
  }
  if (alive) go('play/' + take.id, true);
};

// ---------- playback ----------
routes.play = async takeId => {
  const take = await DB.get('takes', takeId);
  if (!take) return go('home', true);
  const clean = await DB.get('clean', takeId);
  if (!clean && take.status === 'done') return go('clean/' + takeId, true);
  const st = clean && clean.stats;
  $app.innerHTML = `<section class="screen">
    <div class="topbar"><button class="back" id="back" aria-label="Back">←</button><h1>${esc(take.title)}</h1></div>
    <p class="muted">Recorded ${fmtDate(take.createdAt)}</p>
    ${st ? `<div class="card"><p><b>Tidied up</b>: ${fmtTime(st.before)} → ${fmtTime(st.after)}</p>
      <p class="muted">Background noise turned down, volume evened out${st.pausesShortened ? `, ${st.pausesShortened} long ${st.pausesShortened === 1 ? 'pause' : 'pauses'} shortened` : ''}.</p></div>
      <div class="tabs"><button data-v="clean" class="on">Tidied up</button><button data-v="orig">Original</button></div>` : ''}
    <div class="player">
      <button class="bigplay" id="pp">Loading…</button>
      <input type="range" class="progress" id="seek" min="0" max="1000" value="0">
      <div class="times"><span id="cur">0:00</span><span id="tot"></span></div>
      <div class="row"><button class="big secondary" id="b10">⟲ 10 sec</button><button class="big secondary" id="f10">10 sec ⟳</button></div>
    </div>
    <h2>Not happy with it?</h2>
    <button class="big secondary" id="again">Record it again</button>
    <button class="big danger" id="del">Delete this recording</button>
  </section>`;
  const audio = new Audio();
  const origUrl = URL.createObjectURL(await takeToWav(take));
  const cleanUrl = clean ? URL.createObjectURL(pcmToWav(clean.pcm, take.sampleRate)) : null;
  const pp = $app.querySelector('#pp'), seek = $app.querySelector('#seek'), curEl = $app.querySelector('#cur'), totEl = $app.querySelector('#tot');
  const use = v => {
    audio.pause(); audio.src = v === 'orig' || !cleanUrl ? origUrl : cleanUrl;
    $app.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    seek.value = 0; curEl.textContent = '0:00';
  };
  $app.querySelectorAll('[data-v]').forEach(b => b.onclick = () => use(b.dataset.v));
  use('clean');
  const label = () => { pp.textContent = audio.paused ? '▶ Play' : '❚❚ Pause'; };
  audio.oncanplay = label; audio.onplay = label; audio.onpause = label; audio.onended = label;
  audio.onloadedmetadata = () => { totEl.textContent = fmtTime(audio.duration); };
  audio.ontimeupdate = () => { curEl.textContent = fmtTime(audio.currentTime); if (audio.duration) seek.value = Math.round(1000 * audio.currentTime / audio.duration); };
  seek.oninput = () => { if (audio.duration) audio.currentTime = audio.duration * seek.value / 1000; };
  pp.onclick = () => audio.paused ? audio.play() : audio.pause();
  $app.querySelector('#b10').onclick = () => { audio.currentTime = Math.max(0, audio.currentTime - 10); };
  $app.querySelector('#f10').onclick = () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10); };
  $app.querySelector('#back').onclick = () => go('home');
  $app.querySelector('#again').onclick = async () => {
    const ok = await modal('Record it again?', 'This recording will be deleted and you’ll start fresh.', [{ label: 'Yes, start again', value: true, cls: 'primary' }, { label: 'Keep this one', value: false }]);
    if (ok) { await DB.deleteTake(take.id); go('record/' + take.storyId); }
  };
  $app.querySelector('#del').onclick = async () => {
    const ok = await modal('Delete this recording?', 'This cannot be undone.', [{ label: 'Delete', value: true, cls: 'danger' }, { label: 'Keep it', value: false }]);
    if (ok) { await DB.deleteTake(take.id); toast('Deleted'); go('home'); }
  };
  leaveHook = async () => { audio.pause(); URL.revokeObjectURL(origUrl); cleanUrl && URL.revokeObjectURL(cleanUrl); };
};

// ---------- about ----------
routes.about = async () => {
  $app.innerHTML = `<section class="screen about">
    <div class="topbar"><button class="back" id="back" aria-label="Back">←</button><h1>About Dad Records</h1></div>
    <div class="card"><p><b>Your recordings stay on this phone.</b></p>
    <p>Dad Records works with no internet at all. It has no account, no sign-in, no ads and no tracking. Nothing you record or type is sent anywhere.</p>
    <p>The only time anything leaves the phone is when you choose to save or share a file yourself.</p></div>
    <div class="card"><p class="muted">If you uninstall the app or clear Chrome's data for it, your recordings are deleted too.</p></div>
    <p class="muted">Version ${APP_VERSION}</p>
  </section>`;
  $app.querySelector('#back').onclick = () => go('home');
};

const APP_VERSION = '0.2 (stage 1 + automatic cleanup)';

// ---------- start ----------
(async () => {
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    // When an update arrives, switch to it right away unless a recording screen is open.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !location.hash.startsWith('#record')) location.reload();
    });
    try { await navigator.serviceWorker.register('sw.js'); } catch (e) { console.warn(e); }
  }
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
  render();
})();
