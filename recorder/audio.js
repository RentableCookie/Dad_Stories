// Recording, crash-safe storage of audio, and turning stored audio back into something playable.
const RATE = 24000; // mono 24 kHz: plenty for a speaking voice, small files.

class Recorder {
  // take: the take record (mutated as audio is written). hooks: { onLevel(0..1), onInterrupt(reason) }
  constructor(take, hooks = {}) {
    this.take = take; this.hooks = hooks;
    this.pending = []; this.pendingLen = 0;
    this.armed = false; this.running = false;
    this.writeChain = Promise.resolve();
  }

  // Opens the mic right away (call from a tap), but nothing is kept until arm().
  async open() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: true }
    });
    try { this.ctx = new AudioContext({ sampleRate: RATE }); }
    catch { this.ctx = new AudioContext(); }
    if (!this.take.sampleRate) this.take.sampleRate = this.ctx.sampleRate;
    if (this.take.sampleRate !== this.ctx.sampleRate) {
      // Should never happen on one phone; refuse rather than mix speeds in one file.
      await this.close(); throw new Error('rate-mismatch');
    }
    await this.ctx.audioWorklet.addModule('recorder-worklet.js');
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'recorder-processor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    this.mute = this.ctx.createGain(); this.mute.gain.value = 0;
    this.src.connect(this.node); this.node.connect(this.mute); this.mute.connect(this.ctx.destination);
    this.node.port.onmessage = e => this._onData(e.data);
    const track = this.stream.getAudioTracks()[0];
    track.onended = () => this.hooks.onInterrupt && this.hooks.onInterrupt('mic-ended');
    track.onmute = () => this.hooks.onInterrupt && this.hooks.onInterrupt('mic-muted');
    this.ctx.onstatechange = () => {
      if (this.running && this.ctx.state !== 'running') this.hooks.onInterrupt && this.hooks.onInterrupt('audio-' + this.ctx.state);
    };
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.running = true;
  }

  arm() { this.armed = true; this.pending = []; this.pendingLen = 0; }

  get samples() { return this.take.totalSamples + this.pendingLen; }

  _onData(d) {
    if (d === 'flushed') { this._flushResolve && this._flushResolve(); return; }
    let peak = 0;
    for (let i = 0; i < d.length; i += 8) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    this.hooks.onLevel && this.hooks.onLevel(peak);
    if (!this.armed) return;
    this.pending.push(d); this.pendingLen += d.length;
    if (this.pendingLen >= this.take.sampleRate) this._write(); // write to storage about every second
  }

  _write() {
    if (!this.pendingLen) return this.writeChain;
    const out = new Int16Array(this.pendingLen);
    let o = 0;
    for (const b of this.pending) for (let i = 0; i < b.length; i++) {
      const v = Math.max(-1, Math.min(1, b[i])); out[o++] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    this.pending = []; this.pendingLen = 0;
    const take = this.take, start = take.totalSamples;
    take.totalSamples = start + out.length;
    take.updatedAt = Date.now();
    const snapshot = { ...take, marks: [...(take.marks || [])] };
    this.writeChain = this.writeChain.then(() => DB.appendChunk(snapshot, start, out)).catch(err => {
      console.error('write failed', err);
      this.hooks.onInterrupt && this.hooks.onInterrupt('storage');
    });
    return this.writeChain;
  }

  // Stops keeping audio and saves everything captured so far.
  async pause() {
    if (!this.armed) return;
    if (this.node && this.ctx.state === 'running') {
      await Promise.race([new Promise(r => { this._flushResolve = r; this.node.port.postMessage('flush'); }), sleep(500)]);
    }
    this.armed = false;
    await this._write();
  }

  async close() {
    try { await this.pause(); } catch {}
    this.running = false;
    try { this.stream && this.stream.getTracks().forEach(t => t.stop()); } catch {}
    try { this.ctx && await this.ctx.close(); } catch {}
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- reading stored audio ----------
async function loadPCM(takeId, total) {
  const list = await DB.chunks(takeId);
  const out = new Int16Array(total);
  for (const c of list) {
    const a = new Int16Array(c.pcm);
    const room = total - c.start;
    if (room <= 0) continue;
    out.set(room < a.length ? a.subarray(0, room) : a, c.start);
  }
  return out;
}

function wavHeader(numSamples, rate) {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); h.setUint32(4, 36 + numSamples * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  w(36, 'data'); h.setUint32(40, numSamples * 2, true);
  return h.buffer;
}

async function takeToWav(take) {
  await DB.recount(take);
  const pcm = await loadPCM(take.id, take.totalSamples);
  return new Blob([wavHeader(pcm.length, take.sampleRate), pcm.buffer], { type: 'audio/wav' });
}

// Find a natural pause near `sample` (looks from 4 s before to 1 s after) so a paragraph
// retake cuts between sentences rather than mid-word. Returns a sample position.
async function nearestPause(take, sample) {
  const rate = take.sampleRate;
  const from = Math.max(0, sample - 4 * rate), to = Math.min(take.totalSamples, sample + rate);
  if (to - from < rate / 2) return Math.min(sample, take.totalSamples);
  const list = await DB.chunksFrom(take.id, Math.max(0, from - 3 * rate));
  const seg = new Int16Array(to - from);
  for (const c of list) {
    const a = new Int16Array(c.pcm);
    for (let i = 0; i < a.length; i++) { const p = c.start + i - from; if (p >= 0 && p < seg.length) seg[p] = a[i]; }
  }
  const win = Math.round(rate * 0.05); // 50 ms frames
  const n = Math.floor(seg.length / win);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) { let s = 0; for (let i = f * win; i < (f + 1) * win; i++) s += seg[i] * seg[i]; rms[f] = Math.sqrt(s / win) / 32768; }
  let best = -1, bestScore = Infinity;
  for (let f = 3; f < n - 3; f++) {
    const quiet = (rms[f - 3] + rms[f - 2] + rms[f - 1] + rms[f] + rms[f + 1] + rms[f + 2]) / 6; // 300 ms
    const dist = Math.abs(from + f * win - sample) / rate; // seconds from the mark
    const score = quiet + dist * 0.004;
    if (score < bestScore) { bestScore = score; best = f; }
  }
  return best < 0 ? sample : from + best * win;
}

function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + String(s).padStart(2, '0');
}

// Runs the automatic cleanup in a background worker and saves the result.
async function cleanTake(take, onProgress) {
  await DB.recount(take);
  const pcm = await loadPCM(take.id, take.totalSamples);
  const res = await new Promise((resolve, reject) => {
    const w = new Worker('cleanup-worker.js');
    w.onmessage = e => {
      const d = e.data;
      if (d.progress != null) onProgress && onProgress(d.progress);
      else if (d.error) { w.terminate(); reject(new Error(d.error)); }
      else if (d.done) { w.terminate(); resolve(d); }
    };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'cleanup failed')); };
    w.postMessage({ pcm: pcm.buffer, rate: take.sampleRate }, [pcm.buffer]);
  });
  const rec = { takeId: take.id, pcm: res.pcm, stats: res.stats, at: Date.now() };
  await DB.put('clean', rec);
  return rec;
}

function pcmToWav(buf, rate) {
  return new Blob([wavHeader(buf.byteLength / 2, rate), buf], { type: 'audio/wav' });
}
