// Runs on the audio thread: copies mic samples out in ~170 ms blocks and reports a level.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super(); this.buf = new Float32Array(4096); this.n = 0;
    this.port.onmessage = () => { // 'flush': hand over the partial block, then confirm
      this.port.postMessage(this.buf.slice(0, this.n)); this.n = 0; this.port.postMessage('flushed');
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const k = Math.min(ch.length - i, this.buf.length - this.n);
        this.buf.set(ch.subarray(i, i + k), this.n);
        this.n += k; i += k;
        if (this.n === this.buf.length) {
          this.port.postMessage(this.buf, [this.buf.buffer]);
          this.buf = new Float32Array(4096); this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('recorder-processor', RecorderProcessor);
