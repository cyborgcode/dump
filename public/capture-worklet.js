// Downmixes the microphone to mono and resamples it to 16 kHz for speech recognition.
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.pos = 0;
    this.prev = 0;
    this.size = 2048;
    this.out = new Float32Array(this.size);
    this.n = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) return true;
    const len = input[0].length;
    const channels = input.length;
    let mono = input[0];
    if (channels > 1) {
      mono = new Float32Array(len);
      for (let c = 0; c < channels; c++) {
        const ch = input[c];
        for (let i = 0; i < len; i++) mono[i] += ch[i] / channels;
      }
    }
    // Linear-interpolation resampler. Position 0 is the last sample of the previous block.
    let pos = this.pos;
    while (pos < len) {
      const i = Math.floor(pos);
      const frac = pos - i;
      const a = i === 0 ? this.prev : mono[i - 1];
      const b = mono[i];
      this.out[this.n++] = a + (b - a) * frac;
      if (this.n === this.size) {
        this.port.postMessage(this.out, [this.out.buffer]);
        this.out = new Float32Array(this.size);
        this.n = 0;
      }
      pos += this.step;
    }
    this.pos = pos - len;
    this.prev = mono[len - 1];
    return true;
  }
}

registerProcessor("dump-capture", CaptureProcessor);
