import { Segmenter, segmentLengths, type Segment } from "./segmenter";

export interface RecorderOptions {
  noiseSuppression: boolean;
  voiceBoost: boolean;
  keepAudio: boolean;
  /** Target segment length in seconds. */
  segmentSec?: number;
  onSegment: (segment: Segment) => void;
  onTick: (info: { level: number; elapsed: number }) => void;
  onArchivePart?: (blob: Blob, seq: number, mime: string) => void;
  onInterrupted?: (atSec: number) => void;
  onResumed?: () => void;
}

const ARCHIVE_TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];

export function microphoneSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof AudioWorkletNode !== "undefined"
  );
}

/**
 * Live microphone capture.
 * Graph: mic → high-pass (rumble) → low-pass (anti-alias) → [compressor + make-up gain] → 16 kHz worklet.
 * The full lecture is archived separately (natural sound, no compression) for playback.
 */
export class LiveRecorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private input: AudioNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private archiveDest: MediaStreamAudioDestinationNode | null = null;
  private segmenter: Segmenter;
  private paused = false;
  private stopped = false;
  private interrupted = false;
  private lastSamplesAt = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private levelSmooth = 0;
  private lastTick = 0;
  mime = "";

  constructor(private readonly opts: RecorderOptions) {
    this.segmenter = new Segmenter({ ...segmentLengths(opts.segmentSec ?? 30), onSegment: opts.onSegment });
  }

  get elapsed(): number {
    return this.segmenter.position;
  }

  /** Must be called from a user gesture (tap) so iOS lets audio start. */
  async start(): Promise<void> {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    this.ctx = ctx;
    void ctx.resume();
    try {
      await ctx.audioWorklet.addModule("/capture-worklet.js");
      await this.acquire();
      this.buildGraph();
      this.startArchive();
      if (ctx.state !== "running") await ctx.resume();
    } catch (error) {
      await this.teardown();
      throw error;
    }
    this.lastSamplesAt = performance.now();
    this.watchdog = setInterval(() => this.checkFlow(), 1000);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  pause() {
    if (this.paused || this.stopped) return;
    this.paused = true;
    this.segmenter.flush();
    if (this.mediaRecorder?.state === "recording") this.mediaRecorder.pause();
  }

  resume() {
    if (!this.paused || this.stopped) return;
    this.paused = false;
    if (this.mediaRecorder?.state === "paused") this.mediaRecorder.resume();
    void this.ctx?.resume();
  }

  get isPaused() {
    return this.paused;
  }

  /** Re-acquires the microphone after iOS suspended it (call from a tap). */
  async recover(): Promise<void> {
    if (!this.ctx || this.stopped) return;
    await this.ctx.resume();
    const track = this.stream?.getAudioTracks()[0];
    if (!track || track.readyState === "ended" || track.muted) {
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      await this.acquire();
      this.source = this.ctx.createMediaStreamSource(this.stream!);
      this.source.connect(this.input!);
    }
    this.lastSamplesAt = performance.now();
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.segmenter.flush();
    const mr = this.mediaRecorder;
    if (mr && mr.state !== "inactive") {
      await new Promise<void>((resolve) => {
        mr.addEventListener("stop", () => resolve(), { once: true });
        try {
          mr.stop();
        } catch {
          resolve();
        }
      });
    }
    await this.teardown();
  }

  private async acquire() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: this.opts.noiseSuppression,
        autoGainControl: true,
      },
    });
    const track = this.stream.getAudioTracks()[0];
    track?.addEventListener("ended", () => this.markInterrupted());
  }

  private buildGraph() {
    const ctx = this.ctx!;
    this.source = ctx.createMediaStreamSource(this.stream!);

    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 90;
    highpass.Q.value = 0.7;
    this.input = highpass;
    this.source.connect(highpass);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 7200;
    lowpass.Q.value = 0.7;
    highpass.connect(lowpass);

    let last: AudioNode = lowpass;
    if (this.opts.voiceBoost) {
      // Evens out a voice that moves closer to and further from the phone.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -45;
      comp.knee.value = 20;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.3;
      const makeup = ctx.createGain();
      makeup.gain.value = 2.5;
      lowpass.connect(comp);
      comp.connect(makeup);
      last = makeup;
    }

    this.worklet = new AudioWorkletNode(ctx, "dump-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.worklet.port.onmessage = (e: MessageEvent<Float32Array>) => this.onSamples(e.data);
    last.connect(this.worklet);
    // Keep the worklet pulled by the graph without playing anything.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.worklet.connect(mute);
    mute.connect(ctx.destination);

    if (this.opts.keepAudio) {
      this.archiveDest = ctx.createMediaStreamDestination();
      highpass.connect(this.archiveDest);
    }
  }

  private startArchive() {
    if (!this.opts.keepAudio || typeof MediaRecorder === "undefined") return;
    const mime = ARCHIVE_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const create = (stream: MediaStream) =>
      new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
    try {
      this.mediaRecorder = create(this.archiveDest?.stream ?? this.stream!);
    } catch {
      try {
        this.mediaRecorder = create(this.stream!);
      } catch {
        this.mediaRecorder = null;
        return;
      }
    }
    this.mime = (this.mediaRecorder.mimeType || mime || "audio/mp4").split(";")[0];
    this.mediaRecorder.addEventListener("dataavailable", (e) => {
      if (e.data && e.data.size > 0) this.opts.onArchivePart?.(e.data, this.seq++, this.mime);
    });
    this.mediaRecorder.start(10_000);
  }

  private onSamples(data: Float32Array) {
    const now = performance.now();
    this.lastSamplesAt = now;
    if (this.interrupted) {
      this.interrupted = false;
      this.opts.onResumed?.();
    }
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const level = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-8) + 60) / 54));
    this.levelSmooth = Math.max(level, this.levelSmooth * 0.85);
    if (!this.paused && !this.stopped) this.segmenter.push(data);
    if (now - this.lastTick > 80) {
      this.lastTick = now;
      this.opts.onTick({ level: this.paused ? 0 : this.levelSmooth, elapsed: this.segmenter.position });
    }
  }

  private checkFlow() {
    if (this.stopped || this.paused) return;
    if (!this.interrupted && performance.now() - this.lastSamplesAt > 2500) this.markInterrupted();
  }

  private markInterrupted() {
    if (this.interrupted || this.stopped) return;
    this.interrupted = true;
    this.segmenter.flush();
    this.opts.onInterrupted?.(this.segmenter.position);
  }

  private onVisibility = () => {
    if (document.visibilityState === "visible" && !this.stopped) {
      void this.recover().catch(() => {
        /* the UI offers a "Resume" button that retries from a tap */
      });
    }
  };

  private async teardown() {
    if (this.watchdog) clearInterval(this.watchdog);
    document.removeEventListener("visibilitychange", this.onVisibility);
    try {
      this.worklet?.port.close();
      this.worklet?.disconnect();
      this.source?.disconnect();
    } catch {
      /* ignore */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ctx && this.ctx.state !== "closed") await this.ctx.close().catch(() => undefined);
  }
}
