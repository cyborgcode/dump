import { SAMPLE_RATE, Segmenter, segmentLengths, type Segment } from "./segmenter";

/**
 * Decodes an audio file (Voice Memos .m4a, .mp3, .wav, …), resamples it to 16 kHz mono
 * and cuts it at pauses, exactly like a live recording.
 */
export async function importAudioFile(
  file: Blob,
  onSegment: (segment: Segment) => void | Promise<void>,
  onProgress?: (fraction: number) => void,
  segmentSec = 30,
): Promise<number> {
  const data = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
  const decoded = await ctx.decodeAudioData(data);

  const length = decoded.length;
  const mono = new Float32Array(length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < length; i++) mono[i] += ch[i] / decoded.numberOfChannels;
  }

  const pending: Segment[] = [];
  const segmenter = new Segmenter({ ...segmentLengths(segmentSec), onSegment: (s) => pending.push(s) });
  const step = SAMPLE_RATE * 10;
  for (let offset = 0; offset < length; offset += step) {
    segmenter.push(mono.subarray(offset, Math.min(length, offset + step)));
    while (pending.length) await onSegment(pending.shift()!);
    onProgress?.(Math.min(1, (offset + step) / length));
    await new Promise((r) => setTimeout(r, 0));
  }
  segmenter.flush();
  while (pending.length) await onSegment(pending.shift()!);
  onProgress?.(1);
  return length / SAMPLE_RATE;
}
