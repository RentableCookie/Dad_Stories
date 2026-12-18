// Automatic cleanup, run on the phone in the background after a recording is finished.
// Steps: remove low hum/rumble, reduce steady background noise, trim silence at the ends,
// shorten long pauses, even out the volume, and bring every story to the same loudness.
// Input/output: mono Int16 PCM.

const TARGET_DB = -20;      // loudness of speech in every story (RMS, dBFS): the same for all recordings
const CEILING = 0.89;       // peaks never above about -1 dBFS
const LONG_PAUSE = 2.5;     // pauses longer than this (seconds)...
const SHORT_PAUSE = 1.0;    // ...are shortened to this
const EDGE_KEEP = 0.35;     // silence kept at the very start and end (seconds)

self.onmessage = e => {
  const { pcm, rate } = e.data;
  try {
    const out = cleanup(new Int16Array(pcm), rate, p => self.postMessage({ progress: p }));
    self.postMessage({ done: true, pcm: out.pcm.buffer, stats: out.stats }, [out.pcm.buffer]);
  } catch (err) {
    self.postMessage({ error: String(err && err.message || err) });
  }
};

function cleanup(int16, rate, progress) {
  let x = new Float32Array(int16.length);
  for (let i = 0; i < x.length; i++) x[i] = int16[i] / 32768;
  const before = x.length / rate;
  progress(0.05);

  highPass(x, rate, 80);
  progress(0.1);
  x = denoise(x, rate, p => progress(0.1 + p * 0.55));
  progress(0.65);

  // Find speech vs. silence on 20 ms frames.
  const fl = Math.round(rate * 0.02);
  const nf = Math.floor(x.length / fl);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let s = 0; for (let i = f * fl; i < (f + 1) * fl; i++) s += x[i] * x[i];
    db[f] = 10 * Math.log10(s / fl + 1e-12);
  }
  const sorted = Float32Array.from(db).sort();
  const floor = sorted[Math.floor(nf * 0.1)] ?? -90;
  const loud = sorted[Math.floor(nf * 0.95)] ?? -20;
  const thr = Math.min(floor + 12, loud - 18, -38);
  const speech = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) speech[f] = db[f] > thr ? 1 : 0;
  // Bridge tiny gaps (under 200 ms) and drop tiny clicks (under 60 ms).
  fillRuns(speech, 0, 10, 1); fillRuns(speech, 1, 3, 0);
  progress(0.7);

  // Build the list of pieces to keep: trims the ends and shortens long pauses.
  let first = speech.indexOf(1), last = speech.lastIndexOf(1);
  if (first < 0) { first = 0; last = nf - 1; }
  const keep = [];
  const edge = Math.round(EDGE_KEEP * rate / fl);
  let start = Math.max(0, first - edge);
  let f = first;
  const longF = Math.round(LONG_PAUSE * rate / fl), halfShort = Math.round(SHORT_PAUSE / 2 * rate / fl);
  while (f <= last) {
    if (speech[f]) { f++; continue; }
    let g = f; while (g <= last && !speech[g]) g++;
    if (g - f > longF) { keep.push([start, f + halfShort]); start = g - halfShort; }
    f = g;
  }
  keep.push([start, Math.min(nf, last + 1 + edge)]);
  let pausesShortened = keep.length - 1;

  // Join pieces with a short crossfade so there are no clicks.
  const xf = Math.round(rate * 0.02);
  let total = 0; for (const [a, b] of keep) total += (b - a) * fl;
  let y = new Float32Array(total);
  let o = 0;
  keep.forEach(([a, b], n) => {
    const s0 = a * fl, s1 = Math.min(x.length, b * fl), len = s1 - s0;
    const at = n > 0 ? Math.max(0, o - Math.min(xf, len)) : 0;
    for (let i = 0; i < len; i++) {
      const v = x[s0 + i];
      if (n > 0 && i < xf && at + i < o) { const t = i / xf; y[at + i] = y[at + i] * (1 - t) + v * t; }
      else y[at + i] = v;
    }
    o = at + len;
  });
  y = y.subarray(0, o);
  progress(0.75);

  // Even out the volume: measure speech loudness over ~3 s stretches and gently
  // bring each stretch towards the target (at most ±10 dB), then a steady overall gain.
  level(y, rate, thr);
  progress(0.9);
  limit(y, rate);
  progress(0.97);

  const out = new Int16Array(y.length);
  for (let i = 0; i < y.length; i++) { const v = Math.max(-1, Math.min(1, y[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
  return { pcm: out, stats: { before, after: out.length / rate, pausesShortened, noiseFloorDb: Math.round(floor) } };
}

function fillRuns(arr, val, maxLen, fillWith) {
  let i = 0;
  while (i < arr.length) {
    if (arr[i] !== val) { i++; continue; }
    let j = i; while (j < arr.length && arr[j] === val) j++;
    if (i > 0 && j < arr.length && j - i <= maxLen) arr.fill(fillWith, i, j);
    i = j;
  }
}

// 2nd-order Butterworth high-pass.
function highPass(x, rate, fc) {
  const w = 2 * Math.PI * fc / rate, cs = Math.cos(w), al = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + al, b0 = (1 + cs) / 2 / a0, b1 = -(1 + cs) / a0, b2 = b0, a1 = -2 * cs / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], r = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = r; x[i] = r;
  }
}

// Spectral noise reduction: learns the steady background sound (fan, AC, hum) from the
// quietest moments, then turns that sound down by up to ~18 dB everywhere.
function denoise(x, rate, progress) {
  const N = 512, H = 256;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); // sqrt-Hann, analysis+synthesis
  const nFrames = Math.max(1, Math.ceil((x.length - N) / H) + 1);
  const bins = N / 2 + 1;
  const re = new Float32Array(N), im = new Float32Array(N);
  const fft = makeFFT(N);

  // 1) noise profile: 15th percentile of each bin's magnitude over a sample of frames
  const step = Math.max(1, Math.floor(nFrames / 1500));
  const samples = [];
  for (let f = 0; f < nFrames; f += step) {
    frameIn(x, f * H, win, re, im); fft(re, im);
    const m = new Float32Array(bins); for (let k = 0; k < bins; k++) m[k] = Math.hypot(re[k], im[k]);
    samples.push(m);
  }
  const noise = new Float32Array(bins), col = new Float32Array(samples.length);
  for (let k = 0; k < bins; k++) {
    for (let s = 0; s < samples.length; s++) col[s] = samples[s][k];
    col.sort(); noise[k] = col[Math.floor(col.length * 0.15)];
  }

  // 2) subtract
  const out = new Float32Array(x.length + N);
  const prevGain = new Float32Array(bins).fill(1);
  const FLOOR = 0.13, OVER = 1.6;
  for (let f = 0; f < nFrames; f++) {
    frameIn(x, f * H, win, re, im); fft(re, im);
    for (let k = 0; k < bins; k++) {
      const mag = Math.hypot(re[k], im[k]) + 1e-9;
      let g = 1 - OVER * noise[k] / mag;
      g = Math.max(FLOOR, g);
      g = Math.max(g, prevGain[k] * 0.6); // smooth decay over time: avoids "watery" artefacts
      prevGain[k] = g;
      re[k] *= g; im[k] *= g;
      if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    }
    for (let i = 0; i < N; i++) im[i] = -im[i]; // inverse via conjugate trick
    fft(re, im);
    const base = f * H;
    for (let i = 0; i < N; i++) out[base + i] += (re[i] / N) * win[i];
    if ((f & 1023) === 0) progress(f / nFrames);
  }
  return out.subarray(0, x.length);
}

function frameIn(x, start, win, re, im) {
  for (let i = 0; i < win.length; i++) { const j = start + i; re[i] = j < x.length ? x[j] * win[i] : 0; im[i] = 0; }
}

function makeFFT(n) {
  const levels = Math.log2(n), rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b); rev[i] = r; }
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cos[k] + im[b] * sin[k], ti = -re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  };
}

function level(y, rate, thrDb) {
  const fl = Math.round(rate * 0.02), nf = Math.floor(y.length / fl);
  if (!nf) return;
  const e = new Float32Array(nf), act = new Uint8Array(nf);
  const thr = Math.pow(10, thrDb / 10);
  let allS = 0, allN = 0;
  for (let f = 0; f < nf; f++) {
    let s = 0; for (let i = f * fl; i < (f + 1) * fl; i++) s += y[i] * y[i];
    e[f] = s / fl; act[f] = e[f] > thr ? 1 : 0;
    if (act[f]) { allS += e[f]; allN++; }
  }
  if (!allN) return;
  const overall = 10 * Math.log10(allS / allN);
  // local speech loudness over a ±1.5 s window (speech frames only)
  const W = Math.round(1.5 * rate / fl);
  const local = new Float32Array(nf);
  let s = 0, n = 0;
  for (let f = 0; f < Math.min(nf, W); f++) if (act[f]) { s += e[f]; n++; }
  for (let f = 0; f < nf; f++) {
    const add = f + W, rem = f - W - 1;
    if (add < nf && act[add]) { s += e[add]; n++; }
    if (rem >= 0 && act[rem]) { s -= e[rem]; n--; }
    local[f] = n > 10 ? 10 * Math.log10(Math.max(s, 1e-12) / n) : overall;
  }
  // gain per frame: half-way correction of local swings (±8 dB) plus the overall move to target
  const gdb = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    const swing = Math.max(-10, Math.min(10, (overall - local[f]) * 0.85));
    gdb[f] = (TARGET_DB - overall) + swing;
  }
  // smooth the gain (~400 ms) so it never "pumps"
  const a = Math.exp(-1 / (0.4 * rate / fl));
  for (let f = 1; f < nf; f++) gdb[f] = a * gdb[f - 1] + (1 - a) * gdb[f];
  for (let f = nf - 2; f >= 0; f--) gdb[f] = a * gdb[f + 1] + (1 - a) * gdb[f];
  for (let f = 0; f < nf; f++) {
    const g0 = Math.pow(10, gdb[f] / 20), g1 = Math.pow(10, gdb[Math.min(nf - 1, f + 1)] / 20);
    for (let i = 0; i < fl; i++) y[f * fl + i] *= g0 + (g1 - g0) * i / fl;
  }
  const g = Math.pow(10, gdb[nf - 1] / 20);
  for (let i = nf * fl; i < y.length; i++) y[i] *= g;
}

// Look-ahead peak limiter: nothing ever clips, and loud moments are caught smoothly.
function limit(y, rate) {
  const look = Math.round(rate * 0.005), rel = Math.exp(-1 / (rate * 0.08));
  const need = new Float32Array(y.length);
  for (let i = 0; i < y.length; i++) { const a = Math.abs(y[i]); need[i] = a > CEILING ? CEILING / a : 1; }
  // minimum of need[i..i+look] (block prefix/suffix minima, linear time)
  const n = y.length, B = look + 1, pre = new Float32Array(n), suf = new Float32Array(n), gmin = new Float32Array(n);
  for (let i = 0; i < n; i++) pre[i] = i % B === 0 ? need[i] : Math.min(pre[i - 1], need[i]);
  for (let i = n - 1; i >= 0; i--) suf[i] = (i % B === B - 1 || i === n - 1) ? need[i] : Math.min(suf[i + 1], need[i]);
  for (let i = 0; i < n; i++) { const j = Math.min(n - 1, i + look); gmin[i] = Math.min(suf[i], pre[j]); }
  let g = 1;
  for (let i = 0; i < y.length; i++) {
    g = gmin[i] < g ? gmin[i] : rel * g + (1 - rel) * gmin[i];
    y[i] *= Math.min(g, gmin[i]);
  }
}
