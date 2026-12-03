export const SAMPLE_RATE = 16000;
const FRAME = 320; // 20 ms

export interface Segment {
  samples: Float32Array;
  startSec: number;
  durationSec: number;
  /** True when the segment holds no speech worth sending to the recognizer. */
  silent: boolean;
}

export interface SegmenterOptions {
  minSec?: number;
  targetSec?: number;
  maxSec?: number;
  onSegment: (segment: Segment) => void;
}

/** Segment bounds around a target length: 30 s gives segments of 20–40 s. */
export function segmentLengths(targetSec: number): { minSec: number; targetSec: number; maxSec: number } {
  const target = Math.min(90, Math.max(15, targetSec || 30));
  return { minSec: (target * 2) / 3, targetSec: target, maxSec: (target * 4) / 3 };
}

/**
 * Cuts a continuous 16 kHz stream into segments (20–40 s by default),
 * always at a pause in speech when one exists, so words are never split.
 */
export class Segmenter {
  private readonly min: number;
  private readonly target: number;
  private readonly max: number;
  private buf: Float32Array;
  private len = 0;
  private energies: number[] = [];
  private frameAcc = 0;
  private frameFill = 0;
  private startSample = 0;
  private noiseFloor = 0.01;
  private readonly onSegment: (s: Segment) => void;

  constructor(opts: SegmenterOptions) {
    this.min = Math.round((opts.minSec ?? 20) * SAMPLE_RATE);
    this.target = Math.round((opts.targetSec ?? 30) * SAMPLE_RATE);
    this.max = Math.round((opts.maxSec ?? 40) * SAMPLE_RATE);
    this.buf = new Float32Array(this.max + SAMPLE_RATE * 2);
    this.onSegment = opts.onSegment;
  }

  /** Total audio seconds consumed so far. */
  get position(): number {
    return (this.startSample + this.len) / SAMPLE_RATE;
  }

  push(samples: Float32Array) {
    let offset = 0;
    while (offset < samples.length) {
      const room = this.buf.length - this.len;
      const take = Math.min(room, samples.length - offset);
      this.buf.set(samples.subarray(offset, offset + take), this.len);
      for (let i = 0; i < take; i++) {
        const v = samples[offset + i];
        this.frameAcc += v * v;
        if (++this.frameFill === FRAME) {
          this.addFrame(Math.sqrt(this.frameAcc / FRAME));
          this.frameAcc = 0;
          this.frameFill = 0;
        }
      }
      this.len += take;
      offset += take;
      this.maybeCut();
      if (this.len >= this.buf.length) this.cutAt(this.bestCut(this.min, this.len));
    }
  }

  /** Emits whatever is buffered (end of recording, pause). */
  flush() {
    if (this.len >= SAMPLE_RATE * 0.5) this.cutAt(this.len);
    else this.discard();
  }

  private discard() {
    this.startSample += this.len;
    this.len = 0;
    this.energies = [];
    this.frameAcc = 0;
    this.frameFill = 0;
  }

  private addFrame(rms: number) {
    this.energies.push(rms);
    // Fast fall, slow rise: tracks the room's background level.
    if (rms < this.noiseFloor) this.noiseFloor = this.noiseFloor * 0.8 + rms * 0.2;
    else this.noiseFloor = this.noiseFloor * 0.9995 + rms * 0.0005;
    this.noiseFloor = Math.max(this.noiseFloor, 1e-4);
  }

  private maybeCut() {
    if (this.len < this.min) return;
    const frames = this.energies.length;
    const win = 15; // 300 ms
    if (frames < win) return;
    // After the target length, accept a shorter pause.
    const pauseFrames = this.len >= this.target ? 10 : win;
    const threshold = Math.max(this.noiseFloor * 2.2, 0.003);
    let quiet = true;
    for (let i = frames - pauseFrames; i < frames; i++) {
      if (this.energies[i] > threshold) {
        quiet = false;
        break;
      }
    }
    if (quiet) {
      this.cutAt((frames - Math.floor(pauseFrames / 2)) * FRAME);
    } else if (this.len >= this.max) {
      this.cutAt(this.bestCut(this.min, this.len));
    }
  }

  /** Sample index of the quietest 200 ms window between two positions. */
  private bestCut(from: number, to: number): number {
    const w = 10;
    const a = Math.floor(from / FRAME);
    const b = Math.min(this.energies.length, Math.floor(to / FRAME)) - w;
    let best = b;
    let bestSum = Infinity;
    for (let i = a; i <= b; i++) {
      let sum = 0;
      for (let j = 0; j < w; j++) sum += this.energies[i + j];
      if (sum < bestSum) {
        bestSum = sum;
        best = i;
      }
    }
    return Math.max(FRAME, Math.min(this.len, (best + w / 2) * FRAME));
  }

  private cutAt(sample: number) {
    const cut = Math.max(0, Math.min(this.len, Math.round(sample)));
    if (cut === 0) return;
    const samples = this.buf.slice(0, cut);
    const cutFrame = Math.floor(cut / FRAME);
    const segFrames = this.energies.slice(0, cutFrame);
    const speechThreshold = Math.max(this.noiseFloor * 3.5, 0.006);
    const speech = segFrames.filter((e) => e > speechThreshold).length;
    const silent = segFrames.length === 0 || speech / segFrames.length < 0.04;

    this.onSegment({
      samples,
      startSec: this.startSample / SAMPLE_RATE,
      durationSec: cut / SAMPLE_RATE,
      silent,
    });

    // Keep the remainder at the start of the buffer.
    this.buf.copyWithin(0, cut, this.len);
    this.len -= cut;
    this.startSample += cut;
    // Frame boundaries drift by < 20 ms after a cut, which does not matter for pause detection.
    this.energies = this.energies.slice(cutFrame);
  }
}
