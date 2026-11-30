import { BlobSource, EncodedPacketSink, Input, MP4, UnsupportedInputFormatError } from 'mediabunny';
import { buildShots, computeShotMetrics, DEFAULT_CUT_CONFIG } from '@shared/analytics';
import type { AnalysisDetail, AnalysisJobPreview, AnalysisJobStage } from '@shared/types';
import { analyzeAudio, analyzeFrames, createCover } from './engineMedia';
import { loadModel, predictWindow } from './engineModel';
import { FrameWindows } from './engineWindows';
import { EngineError, type BrowserAnalysisResult, type WorkerRequest, type WorkerResponse } from './protocol';

function send(response: WorkerResponse) {
  self.postMessage(response);
}

async function analyze({ file, title, jobId, analysisId, manifestUrl, singleThread = false }: WorkerRequest): Promise<BrowserAnalysisResult> {
  if (typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined' ||
      typeof DecompressionStream === 'undefined' || !crypto.subtle || typeof WebAssembly === 'undefined') {
    throw new EngineError('UNSUPPORTED_BROWSER', 'Analysis requires WebCodecs, WebAssembly, worker canvas, and gzip decompression.');
  }
  const preview: AnalysisJobPreview = {};
  let lastStage: AnalysisJobStage | undefined;
  let lastEmit = -Infinity;
  function emit(stage: AnalysisJobStage, progress: number, params?: Record<string, number>, cover?: Blob) {
    const now = performance.now();
    if (lastStage === stage && now - lastEmit < 250 && !cover) return;
    lastEmit = now;
    lastStage = stage;
    send({
      type: 'progress',
      event: { jobId, analysisId, title, stage, progress: Math.round(progress), params, messageKey: 'jobs:stage.' + stage, message: stage, preview },
      previewCover: cover,
    });
  }
  emit('probing', 1);
  const input = new Input({ formats: [MP4], source: new BlobSource(file) });
  let session: Awaited<ReturnType<typeof loadModel>> | undefined;
  try {
    const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    if (!video) throw new EngineError('ANALYSIS_FAILED', 'The MP4 contains no readable video track.');
    if (await video.getCodec() !== 'avc' || !await video.canDecode()) {
      throw new EngineError('UNSUPPORTED_MEDIA', 'Choose an MP4 with an H.264 video track supported by this browser.');
    }
    if (audio && (await audio.getCodec() !== 'aac' || !await audio.canDecode())) {
      throw new EngineError('UNSUPPORTED_MEDIA', 'The MP4 audio track requires an available AAC decoder.');
    }
    const [trackEnd, width, height, stats, lastPacket] = await Promise.all([
      input.computeDuration(audio ? [video, audio] : [video]),
      video.getDisplayWidth(), video.getDisplayHeight(), video.computePacketStats(),
      new EncodedPacketSink(video).getPacket(Infinity, { metadataOnly: true }),
    ]);
    // A muxer can omit the final packet duration. Keep a real presentation
    // interval for that frame even when the declared track end equals its PTS.
    const lastFrameDuration = stats.averagePacketRate > 0 && Number.isFinite(stats.averagePacketRate) ? 1 / stats.averagePacketRate : 1 / 30;
    const duration = lastPacket && lastPacket.duration <= 0
      ? Math.max(trackEnd, lastPacket.timestamp + lastFrameDuration)
      : trackEnd;
    if (!(duration > 0 && Number.isFinite(duration) && width > 0 && height > 0 && stats.packetCount > 0)) {
      throw new EngineError('ANALYSIS_FAILED', 'The file contains no usable video frames.');
    }
    const fps = Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0 ? stats.averagePacketRate : stats.packetCount / duration;
    Object.assign(preview, { durationSec: duration, width, height, fps });
    const { cover, coverTimestampSec } = await createCover(video, duration);
    emit('probing', 4, undefined, cover);
    emit('model', 5, { pct: 0 });
    session = await loadModel(
      manifestUrl, singleThread,
      (pct) => emit('model', 5 + pct * 0.05, { pct }),
      () => send({ type: 'starting-thread-pool' }),
    );
    const model = session;
    const totalFrames = stats.packetCount;
    emit('decoding', 10, { pct: 0, frames: 0 });
    let fraction = 0;
    let predicting = false;
    const windows = new FrameWindows((pixels) => {
      predicting = true;
      emit('inference', 10 + 68 * fraction, { pct: Math.round(fraction * 100), frames: windows.predictions.length, totalFrames, cuts: preview.cutsSoFar || 0 });
      return predictWindow(model, pixels);
    });
    const spikeCount = Math.min(160, totalFrames);
    const spikes: number[] = [];
    let consumed = 0;
    let peakFrame = -1;
    let cuts = 0;
    function updateSpikes() {
      while (consumed < windows.predictions.length) {
        const value = windows.predictions[consumed];
        const bin = Math.min(spikeCount - 1, Math.floor(consumed / totalFrames * spikeCount));
        spikes[bin] = Math.max(spikes[bin] || 0, Math.round(value * 1000) / 1000);
        if (value >= DEFAULT_CUT_CONFIG.threshold) {
          if (peakFrame < 0 || value > windows.predictions[peakFrame]) peakFrame = consumed;
        } else if (peakFrame >= 0) {
          if (peakFrame > 0) cuts++;
          peakFrame = -1;
        }
        consumed++;
      }
      preview.spikes = spikes;
      preview.cutsSoFar = cuts;
    }
    const frames = await analyzeFrames(video, duration, totalFrames, windows, (part, count, barcode) => {
      fraction = part;
      if (performance.now() - lastEmit < 250) return;
      updateSpikes();
      preview.barcode = barcode();
      emit(predicting ? 'inference' : 'decoding', 10 + 68 * part, {
        pct: Math.round(part * 100), frames: count, totalFrames, cuts,
      });
    });
    updateSpikes();
    if (peakFrame > 0 && peakFrame < consumed - 1) preview.cutsSoFar = cuts + 1;
    const predictions = windows.predictions;
    const { frameTimesSec, sprite, barcode } = frames;
    preview.barcode = barcode.filter((_, i) => i % Math.ceil(barcode.length / 48) === 0);
    await session.release();
    session = undefined;
    emit('audio', 78);
    const envelope = await analyzeAudio(audio, duration, (part) => emit('audio', 78 + 14 * part));
    emit('sprites', 92);
    const spriteBlob = await frames.sheet.convertToBlob({ type: 'image/webp', quality: 0.72 });
    emit('saving', 96);
    const config = { ...DEFAULT_CUT_CONFIG };
    const manualEdits = { addedFrames: [], removedFrames: [] };
    const shots = buildShots(predictions.length, fps, predictions, config, manualEdits, frameTimesSec);
    const { shotCount, asl, cpm } = computeShotMetrics(shots, duration);
    const now = new Date().toISOString();
    const detail: AnalysisDetail = {
      id: analysisId, title, groupId: null, sourceType: 'browser-file', videoPath: file.name,
      createdAt: now, updatedAt: now, width, height, fps, durationSec: duration, totalFrames: predictions.length,
      frameTimesSec, hasAudio: envelope.hasAudio, coverTimestampSec, predictions, config, manualEdits, notes: {}, structure: [],
      audio: envelope, barcode, sprite, shotCount, asl, cpm,
    };
    return { detail, cover, sprite: spriteBlob };
  } catch (error) {
    if (error instanceof UnsupportedInputFormatError) {
      throw new EngineError('ANALYSIS_FAILED', 'Could not read an MP4 container from this file.');
    }
    throw error;
  } finally {
    input.dispose();
    if (session) await session.release();
  }
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    send({ type: 'done', result: await analyze(data) });
  } catch (error) {
    send({
      type: 'error', code: error instanceof EngineError ? error.code : 'ANALYSIS_FAILED',
      message: error instanceof Error ? error.message : 'Local analysis failed.',
    });
  }
};
