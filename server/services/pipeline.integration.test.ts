import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  buildShots,
  computeShotMetrics,
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
} from '../../shared/analytics.js';
import type {
  AnalysisDetail,
  AnalysisGroup,
  AnalysisJobEvent,
  ApiErrorResponse,
} from '../../shared/types.js';
import {
  deleteAnalysis,
  getAnalysis,
  getAnalysisDir,
  getDefaultDbPath,
  insertAnalysis,
  listAnalyses,
  resetDefaultDb,
  restoreAnalysis,
  updateAnalysis,
} from '../db.js';
import { createApp } from '../index.js';
import { analyzeVideo, subscribeAllJobs } from './analyzer.js';
import { resolveFfmpegBin, resolveFfprobeBin } from './ffmpeg.js';
import { jobQueue } from './jobQueue.js';
import { getModelStatus } from './modelManager.js';
import { disposeTransNetSession } from './transnetv2.js';

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    const stderrChunks: Buffer[] = [];
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg exited with ${code}: ${Buffer.concat(stderrChunks).toString('utf8')}`));
        return;
      }
      resolve();
    });
  });
}

describe('CutScope backend pipeline integration (FFmpeg + TransNetV2 ONNX + SQLite + Hono)', () => {
  let tmpRoot = '';
  let videoPath = '';
  let prevDataDir: string | undefined;
  let prevCutawayDataDir: string | undefined;
  let prevModelPath: string | undefined;

  beforeAll(async () => {
    const status = getModelStatus();
    expect(status.ready).toBe(true);

    tmpRoot = path.join(os.tmpdir(), `cutscope-test-${crypto.randomUUID()}`);
    await fsp.mkdir(tmpRoot, { recursive: true });

    prevModelPath = process.env.TRANSNETV2_MODEL_PATH;
    process.env.TRANSNETV2_MODEL_PATH = status.path;

    prevDataDir = process.env.CUTSCOPE_DATA_DIR;
    prevCutawayDataDir = process.env.CUTAWAY_DATA_DIR;
    delete process.env.CUTAWAY_DATA_DIR;
    process.env.CUTSCOPE_DATA_DIR = path.join(tmpRoot, 'data');
    resetDefaultDb();

    videoPath = path.join(tmpRoot, 'synthetic_trailer.mp4');

    // Synthesize a 9.0-second 30fps MP4 with 4 starkly distinct visual scenes & audio tones:
    // Scene 1: 0.0s - 2.0s (60 frames)  -> testsrc2 + 220Hz sine
    // Scene 2: 2.0s - 4.5s (75 frames)  -> mandelbrot + 440Hz sine
    // Scene 3: 4.5s - 6.5s (60 frames)  -> life (Game of Life) + 660Hz sine
    // Scene 4: 6.5s - 9.0s (75 frames)  -> smptebars + 880Hz sine
    // Exact ground-truth cuts: [2.0s, 4.5s, 6.5s]
    const filterComplex = [
      'testsrc2=duration=2.0:size=320x180:rate=30,format=yuv420p[v0]',
      'mandelbrot=size=320x180:rate=30,trim=duration=2.5,setpts=PTS-STARTPTS,format=yuv420p[v1]',
      'life=size=320x180:rate=30:life_color=0x00ff88:death_color=0x111122:mold=10,trim=duration=2.0,setpts=PTS-STARTPTS,format=yuv420p[v2]',
      'smptebars=duration=2.5:size=320x180:rate=30,format=yuv420p[v3]',
      'sine=frequency=220:sample_rate=44100:duration=2.0[a0]',
      'sine=frequency=440:sample_rate=44100:duration=2.5[a1]',
      'sine=frequency=660:sample_rate=44100:duration=2.0[a2]',
      'sine=frequency=880:sample_rate=44100:duration=2.5[a3]',
      '[v0][a0][v1][a1][v2][a2][v3][a3]concat=n=4:v=1:a=1[v][a]',
    ].join(';');

    await runFfmpeg([
      '-y',
      '-filter_complex',
      filterComplex,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      videoPath,
    ]);
  }, 60_000);

  afterEach(() => {
    jobQueue.clear();
  });

  afterAll(async () => {
    jobQueue.clear();
    await disposeTransNetSession();
    resetDefaultDb();
    if (prevDataDir === undefined) {
      delete process.env.CUTSCOPE_DATA_DIR;
    } else {
      process.env.CUTSCOPE_DATA_DIR = prevDataDir;
    }
    if (prevCutawayDataDir === undefined) {
      delete process.env.CUTAWAY_DATA_DIR;
    } else {
      process.env.CUTAWAY_DATA_DIR = prevCutawayDataDir;
    }
    if (prevModelPath === undefined) {
      delete process.env.TRANSNETV2_MODEL_PATH;
    } else {
      process.env.TRANSNETV2_MODEL_PATH = prevModelPath;
    }
    if (tmpRoot) {
      await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('detects ground-truth cuts within <= 0.15s, emits preview events < 4KB, supports soft-delete/restore, and serves HTTP API', async () => {
    const events: AnalysisJobEvent[] = [];

    const detail: AnalysisDetail = await analyzeVideo({
      filePath: videoPath,
      sourceType: 'local-path',
      title: 'Synthetic Trailer',
      onEvent: (ev) => events.push(ev),
    });

    // Pipeline stage events emitted cleanly with messageKey and < 4KB payload
    const stages = new Set(events.map((e) => e.stage));
    expect(stages.has('probing')).toBe(true);
    expect(stages.has('decoding')).toBe(true);
    expect(stages.has('inference')).toBe(true);
    expect(stages.has('audio')).toBe(true);
    expect(stages.has('sprites')).toBe(true);
    expect(stages.has('saving')).toBe(true);
    expect(events[events.length - 1]?.stage).toBe('done');

    for (const ev of events) {
      expect(ev.messageKey).toBeTruthy();
      expect(Buffer.byteLength(JSON.stringify(ev), 'utf8')).toBeLessThan(4096);
    }

    // Preview streaming assertions: early coverUrl, incremental barcode, inference spikes & cutsSoFar
    expect(events.some((e) => e.stage === 'probing' && e.preview?.coverUrl === `/api/analyses/${detail.id}/cover`)).toBe(true);
    expect(events.some((e) => e.stage === 'decoding' && (e.preview?.barcode?.length ?? 0) > 0)).toBe(true);
    expect(
      events.some(
        (e) =>
          e.stage === 'inference' &&
          (e.preview?.spikes?.length ?? 0) > 0 &&
          (e.preview?.spikes?.length ?? 0) <= 240 &&
          typeof e.preview?.cutsSoFar === 'number',
      ),
    ).toBe(true);

    // Video metadata & predictions
    expect(detail.width).toBe(320);
    expect(detail.height).toBe(180);
    expect(detail.fps).toBeCloseTo(30, 0);
    expect(detail.durationSec).toBeCloseTo(9.0, 1);
    expect(detail.totalFrames).toBeGreaterThanOrEqual(268);
    expect(detail.totalFrames).toBeLessThanOrEqual(272);
    expect(detail.predictions.length).toBe(detail.totalFrames);

    // TransNetV2 ground-truth cut accuracy: [2.0, 4.5, 6.5] within <= 0.15s (<= 4 frames)
    const shots = buildShots(
      detail.totalFrames,
      detail.fps,
      detail.predictions,
      DEFAULT_CUT_CONFIG,
      EMPTY_MANUAL_EDITS,
    );
    const detectedCutTimes = shots.slice(1).map((s) => s.startSec);
    const expectedCutTimes = [2.0, 4.5, 6.5];

    expect(detectedCutTimes.length).toBe(expectedCutTimes.length);
    const maxDeltaSec = Math.max(
      ...expectedCutTimes.map((expected, idx) => Math.abs(detectedCutTimes[idx] - expected)),
    );
    console.log(
      `[integration] Detected cuts: [${detectedCutTimes.map((t) => t.toFixed(3)).join(', ')}]s vs ground truth [${expectedCutTimes.join(', ')}]s (max delta: ${(maxDeltaSec * 1000).toFixed(1)}ms)`,
    );
    for (let i = 0; i < expectedCutTimes.length; i += 1) {
      expect(Math.abs(detectedCutTimes[i] - expectedCutTimes[i])).toBeLessThanOrEqual(0.15);
    }

    const metrics = computeShotMetrics(shots, detail.durationSec);
    expect(detail.shotCount).toBe(4);
    expect(detail.asl).toBeCloseTo(metrics.asl, 3);
    expect(detail.asl).toBeCloseTo(2.25, 1);

    // Sprite sheet, cover, audio envelope, and color barcode
    const analysisDir = getAnalysisDir(detail.id);
    const spriteStat = fs.statSync(path.join(analysisDir, 'sprite.webp'));
    const coverStat = fs.statSync(path.join(analysisDir, 'cover.webp'));
    expect(spriteStat.size).toBeGreaterThan(500);
    expect(coverStat.size).toBeGreaterThan(200);
    expect(detail.sprite.url).toBe(`/api/analyses/${detail.id}/sprite`);
    expect(detail.sprite.intervalSec).toBeCloseTo(0.25, 3);
    expect(detail.sprite.frameCount).toBeGreaterThan(0);

    expect(detail.audio.hasAudio).toBe(true);
    expect(detail.audio.sampleCount).toBeGreaterThan(0);
    expect(detail.audio.rms.length).toBeGreaterThan(0);
    expect(detail.audio.peak.length).toBeGreaterThan(0);

    expect(detail.barcode.length).toBeGreaterThan(0);

    // SQLite persistence CRUD & metric recomputation
    const list = listAnalyses();
    expect(list.some((item) => item.id === detail.id)).toBe(true);

    const loaded = getAnalysis(detail.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe(detail.id);
    expect(loaded?.predictions.length).toBe(detail.totalFrames);

    const updated = updateAnalysis(detail.id, {
      title: 'Renamed Synthetic Trailer',
      manualEdits: { addedFrames: [30], removedFrames: [] },
      notes: { '1': 'Opening beat' },
    });
    expect(updated).not.toBeNull();
    expect(updated?.title).toBe('Renamed Synthetic Trailer');
    expect(updated?.shotCount).toBe(5);
    expect(updated?.notes['1']).toBe('Opening beat');

    // HTTP API verification via Hono app
    const app = createApp();

    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      ffmpeg: boolean;
      model: { ready: boolean };
      dataDir?: string;
    };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.ffmpeg).toBe(true);
    expect(healthJson.model.ready).toBe(true);
    expect(healthJson.dataDir).toBe(path.resolve(process.env.CUTSCOPE_DATA_DIR!));

    const rangeRes = await app.request(`/api/analyses/${detail.id}/video`, {
      headers: { Range: 'bytes=0-1023' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-type')).toBe('video/mp4');
    expect(rangeRes.headers.get('content-range')).toMatch(/^bytes 0-1023\/\d+$/);
    const rangeBuf = await rangeRes.arrayBuffer();
    expect(rangeBuf.byteLength).toBe(1024);

    const spriteRes = await app.request(`/api/analyses/${detail.id}/sprite`);
    expect(spriteRes.status).toBe(200);
    expect(spriteRes.headers.get('content-type')).toBe('image/webp');
    expect(spriteRes.headers.get('cache-control')).toContain('immutable');

    const frameRes = await app.request(`/api/analyses/${detail.id}/frame?t=3.0`);
    expect(frameRes.status).toBe(200);
    expect(frameRes.headers.get('content-type')).toBe('image/webp');
    const frameBuf = await frameRes.arrayBuffer();
    expect(frameBuf.byteLength).toBeGreaterThan(200);

    // Soft-delete: hides analysis from list/get/patch while preserving disk files
    const softDelRes = await app.request(`/api/analyses/${detail.id}`, { method: 'DELETE' });
    expect(softDelRes.status).toBe(200);
    expect(getAnalysis(detail.id)).toBeNull();
    expect(listAnalyses().some((item) => item.id === detail.id)).toBe(false);
    expect(updateAnalysis(detail.id, { title: 'Should Fail' })).toBeNull();
    expect(fs.existsSync(analysisDir)).toBe(true);
    expect(deleteAnalysis(detail.id)).toBe(false);

    const missingGetRes = await app.request(`/api/analyses/${detail.id}`);
    expect(missingGetRes.status).toBe(404);
    const missingGetErr = (await missingGetRes.json()) as ApiErrorResponse;
    expect(missingGetErr.code).toBe('ANALYSIS_NOT_FOUND');

    // Restore via POST /api/analyses/:id/restore
    const restoreRes = await app.request(`/api/analyses/${detail.id}/restore`, { method: 'POST' });
    expect(restoreRes.status).toBe(200);
    const restoredBody = (await restoreRes.json()) as { item: AnalysisDetail };
    expect(restoredBody.item.id).toBe(detail.id);
    expect(restoredBody.item.title).toBe('Renamed Synthetic Trailer');
    expect(getAnalysis(detail.id)?.id).toBe(detail.id);
    expect(listAnalyses().some((item) => item.id === detail.id)).toBe(true);
    expect(fs.existsSync(path.join(analysisDir, 'sprite.webp'))).toBe(true);
    expect(fs.existsSync(path.join(analysisDir, 'cover.webp'))).toBe(true);

    // Restoring an already-active analysis returns null / 404
    expect(restoreAnalysis(detail.id)).toBeNull();

    // Permanent delete removes DB record AND disk files
    const permDelRes = await app.request(`/api/analyses/${detail.id}?permanent=true`, { method: 'DELETE' });
    expect(permDelRes.status).toBe(200);
    expect(getAnalysis(detail.id)).toBeNull();
    expect(fs.existsSync(analysisDir)).toBe(false);

    const restoreAfterPerm = await app.request(`/api/analyses/${detail.id}/restore`, { method: 'POST' });
    expect(restoreAfterPerm.status).toBe(404);
    const restoreErr = (await restoreAfterPerm.json()) as ApiErrorResponse;
    expect(restoreErr.code).toBe('ANALYSIS_NOT_FOUND');
  }, 60_000);

  it('streams SSE job progress via POST /api/analyses/local-path, returns structured error codes, and PATCH updates metrics', async () => {
    const app = createApp();

    // Verify structured error codes on invalid requests
    const badJsonRes = await app.request('/api/analyses/local-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    });
    expect(badJsonRes.status).toBe(400);
    expect(((await badJsonRes.json()) as ApiErrorResponse).code).toBe('INVALID_JSON');

    const missingPathRes = await app.request('/api/analyses/local-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingPathRes.status).toBe(400);
    expect(((await missingPathRes.json()) as ApiErrorResponse).code).toBe('MISSING_PATH');

    const notFoundFileRes = await app.request('/api/analyses/local-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: path.join(tmpRoot, 'does-not-exist.mp4') }),
    });
    expect(notFoundFileRes.status).toBe(400);
    expect(((await notFoundFileRes.json()) as ApiErrorResponse).code).toBe('FILE_NOT_FOUND');

    const startRes = await app.request('/api/analyses/local-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: videoPath, title: 'SSE Job Test' }),
    });
    expect(startRes.status).toBe(200);
    const { jobId } = (await startRes.json()) as { jobId: string };
    expect(jobId).toBeTruthy();

    const sseRes = await app.request(`/api/analyses/jobs/${jobId}/events`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const sseBody = await sseRes.text();
    const parsedEvents: AnalysisJobEvent[] = sseBody
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => JSON.parse(line.slice(5).trim()) as AnalysisJobEvent);

    expect(parsedEvents.length).toBeGreaterThan(0);
    const finalEvent = parsedEvents[parsedEvents.length - 1];
    expect(finalEvent.stage).toBe('done');
    expect(finalEvent.analysisId).toBeTruthy();

    const analysisId = finalEvent.analysisId!;
    const detailRes = await app.request(`/api/analyses/${analysisId}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as AnalysisDetail;
    expect(detail.title).toBe('SSE Job Test');
    expect(detail.shotCount).toBe(4);

    const patchRes = await app.request(`/api/analyses/${analysisId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'SSE Job Updated',
        manualEdits: { addedFrames: [90], removedFrames: [] },
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as AnalysisDetail;
    expect(patched.title).toBe('SSE Job Updated');
    expect(patched.shotCount).toBe(5);

    const delRes = await app.request(`/api/analyses/${analysisId}?permanent=true`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
  }, 60_000);

  it('cancels a running uploaded job, terminates FFmpeg/pipeline, removes analysis directory, and emits cancelled', async () => {
    const app = createApp();
    const videoBytes = await fsp.readFile(videoPath);
    const formData = new FormData();
    formData.append('file', new File([videoBytes], 'upload_cancel.mp4', { type: 'video/mp4' }));
    formData.append('title', 'Cancel Me');

    const observedEvents: AnalysisJobEvent[] = [];
    let resolveStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });

    const unsubAll = subscribeAllJobs((ev) => {
      observedEvents.push(ev);
      if (ev.title === 'Cancel Me' && (ev.stage === 'probing' || ev.stage === 'decoding' || ev.stage === 'inference')) {
        resolveStarted();
      }
    }, { replay: false });

    const uploadRes = await app.request('/api/analyses/upload', {
      method: 'POST',
      body: formData,
    });
    expect(uploadRes.status).toBe(200);
    const { jobId } = (await uploadRes.json()) as { jobId: string };
    expect(jobId).toBeTruthy();

    // Find the created analysis directory (contains source.mp4)
    const analysesDir = path.join(process.env.CUTSCOPE_DATA_DIR!, 'analyses');
    const dirsBefore = (await fsp.readdir(analysesDir)).filter((name) =>
      fs.existsSync(path.join(analysesDir, name, 'source.mp4')),
    );
    expect(dirsBefore.length).toBeGreaterThanOrEqual(1);
    const uploadedDir = path.join(analysesDir, dirsBefore[dirsBefore.length - 1]);

    // Wait for job to enter active execution
    await startedPromise;

    const cancelRes = await app.request(`/api/jobs/${jobId}/cancel`, { method: 'POST' });
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as { ok: boolean; cancelled: boolean; event: AnalysisJobEvent };
    expect(cancelJson.ok).toBe(true);
    expect(cancelJson.cancelled).toBe(true);
    expect(cancelJson.event.stage).toBe('cancelled');
    expect(cancelJson.event.messageKey).toBe('jobs.stage.cancelled');

    // Directory (including uploaded source.mp4 and early cover.webp) must be cleaned up
    expect(fs.existsSync(uploadedDir)).toBe(false);

    // No analysis saved for cancelled job
    expect(listAnalyses().some((a) => a.title === 'Cancel Me')).toBe(false);

    // Per-job SSE closes immediately on cancelled job
    const perJobSse = await app.request(`/api/analyses/jobs/${jobId}/events`);
    expect(perJobSse.status).toBe(200);
    const sseText = await perJobSse.text();
    expect(sseText).toContain('"stage":"cancelled"');

    // Dismissing cancelled job succeeds
    const dismissRes = await app.request(`/api/jobs/${jobId}`, { method: 'DELETE' });
    expect(dismissRes.status).toBe(200);
    const missingDismissRes = await app.request(`/api/jobs/${jobId}`, { method: 'DELETE' });
    expect(missingDismissRes.status).toBe(404);
    expect(((await missingDismissRes.json()) as ApiErrorResponse).code).toBe('JOB_NOT_FOUND');

    unsubAll();
  }, 60_000);

  it('executes 3 queued jobs sequentially in FIFO order with queuePosition and streams them via global SSE /api/jobs/events', async () => {
    const app = createApp();

    // Open global SSE stream first
    const sseRes = await app.request('/api/jobs/events');
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    const streamedEvents: AnalysisJobEvent[] = [];
    let buffer = '';

    const submitJob = async (title: string): Promise<string> => {
      const res = await app.request('/api/analyses/local-path', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: videoPath, title }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { jobId: string };
      return body.jobId;
    };

    const job1 = await submitJob('Queue Job 1');
    const job2 = await submitJob('Queue Job 2');
    const job3 = await submitJob('Queue Job 3');

    // Check GET /api/jobs snapshot right after submission
    const jobsRes = await app.request('/api/jobs');
    expect(jobsRes.status).toBe(200);
    const jobsJson = (await jobsRes.json()) as { items: AnalysisJobEvent[] };
    const snap2 = jobsJson.items.find((j) => j.jobId === job2);
    const snap3 = jobsJson.items.find((j) => j.jobId === job3);
    expect(snap2?.stage).toBe('queued');
    expect(snap2?.queuePosition).toBe(1);
    expect(snap3?.stage).toBe('queued');
    expect(snap3?.queuePosition).toBe(2);

    // Read global SSE stream until all 3 jobs emit 'done'
    const doneJobIds: string[] = [];
    const analysisIds: string[] = [];

    while (doneJobIds.length < 3) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const ev = JSON.parse(line.slice(5).trim()) as AnalysisJobEvent;
        streamedEvents.push(ev);
        if (ev.stage === 'done' && !doneJobIds.includes(ev.jobId)) {
          doneJobIds.push(ev.jobId);
          if (ev.analysisId) analysisIds.push(ev.analysisId);
        }
      }
    }

    await reader.cancel();

    // FIFO completion order
    expect(doneJobIds).toEqual([job1, job2, job3]);

    // Verify job3 saw queuePosition 2 -> 1 in streamed events
    const job3QueuedPositions = streamedEvents
      .filter((e) => e.jobId === job3 && e.stage === 'queued' && e.queuePosition !== undefined)
      .map((e) => e.queuePosition);
    expect(job3QueuedPositions).toContain(2);
    expect(job3QueuedPositions).toContain(1);

    // Clean up created analyses
    for (const id of analysisIds) {
      await app.request(`/api/analyses/${id}?permanent=true`, { method: 'DELETE' });
    }
  }, 90_000);

  it('supports flat groups CRUD, reordering, batch assignment, and deleting a group preserves its analyses', async () => {
    const app = createApp();

    const makeFixture = (id: string, title: string): AnalysisDetail => {
      const now = new Date().toISOString();
      return {
        id,
        title,
        groupId: null,
        sourceType: 'local-path',
        videoPath,
        durationSec: 9.0,
        fps: 30,
        width: 320,
        height: 180,
        totalFrames: 270,
        shotCount: 4,
        asl: 2.25,
        cpm: 20,
        coverTimestampSec: 1.5,
        hasAudio: true,
        createdAt: now,
        updatedAt: now,
        predictions: new Array(270).fill(0),
        config: { ...DEFAULT_CUT_CONFIG },
        manualEdits: { ...EMPTY_MANUAL_EDITS },
        notes: {},
        audio: { hasAudio: true, sampleCount: 10, rms: [0.5], peak: [0.8] },
        barcode: [{ t: 0, r: 10, g: 20, b: 30, luma: 0.1 }],
        sprite: {
          url: `/api/analyses/${id}/sprite`,
          columns: 20,
          rows: 1,
          frameWidth: 192,
          frameHeight: 108,
          frameCount: 10,
          intervalSec: 0.25,
          fps: 4,
        },
      };
    };

    const a1 = insertAnalysis(makeFixture(crypto.randomUUID(), 'Trailer Alpha'));
    const a2 = insertAnalysis(makeFixture(crypto.randomUUID(), 'Trailer Beta'));

    // Initially empty groups list
    const initialGroupsRes = await app.request('/api/groups');
    expect(initialGroupsRes.status).toBe(200);
    const initialGroups = (await initialGroupsRes.json()) as { items: AnalysisGroup[] };
    expect(initialGroups.items).toEqual([]);

    // Create two groups
    const g1Res = await app.request('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Action Teasers', color: '#f97316' }),
    });
    expect(g1Res.status).toBe(201);
    const { item: g1 } = (await g1Res.json()) as { item: AnalysisGroup };
    expect(g1.name).toBe('Action Teasers');
    expect(g1.color).toBe('#f97316');
    expect(g1.sortOrder).toBe(0);

    const g2Res = await app.request('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sci-Fi Refs' }),
    });
    expect(g2Res.status).toBe(201);
    const { item: g2 } = (await g2Res.json()) as { item: AnalysisGroup };
    expect(g2.name).toBe('Sci-Fi Refs');
    expect(g2.color).toBeNull();
    expect(g2.sortOrder).toBe(1);

    // Rename & recolor g2
    const patchG2Res = await app.request(`/api/groups/${g2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sci-Fi Trailers', color: '#38bdf8' }),
    });
    expect(patchG2Res.status).toBe(200);
    const { item: patchedG2 } = (await patchG2Res.json()) as { item: AnalysisGroup };
    expect(patchedG2.name).toBe('Sci-Fi Trailers');
    expect(patchedG2.color).toBe('#38bdf8');

    // Reorder groups [g2, g1]
    const reorderRes = await app.request('/api/groups/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedIds: [g2.id, g1.id] }),
    });
    expect(reorderRes.status).toBe(200);
    const reordered = (await reorderRes.json()) as { items: AnalysisGroup[] };
    expect(reordered.items.map((g) => g.id)).toEqual([g2.id, g1.id]);
    expect(reordered.items.map((g) => g.sortOrder)).toEqual([0, 1]);

    // Assign both analyses to g1 via batch-group
    const batchRes = await app.request('/api/analyses/batch-group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [a1.id, a2.id], groupId: g1.id }),
    });
    expect(batchRes.status).toBe(200);
    expect(getAnalysis(a1.id)?.groupId).toBe(g1.id);
    expect(getAnalysis(a2.id)?.groupId).toBe(g1.id);

    // Move a2 to g2 via PATCH /api/analyses/:id
    const patchA2Res = await app.request(`/api/analyses/${a2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId: g2.id }),
    });
    expect(patchA2Res.status).toBe(200);
    const patchedA2 = (await patchA2Res.json()) as AnalysisDetail;
    expect(patchedA2.groupId).toBe(g2.id);

    // Delete g1 -> must preserve a1 and reset a1.groupId to null
    const delG1Res = await app.request(`/api/groups/${g1.id}`, { method: 'DELETE' });
    expect(delG1Res.status).toBe(200);
    expect(getAnalysis(a1.id)).not.toBeNull();
    expect(getAnalysis(a1.id)?.groupId).toBeNull();
    expect(getAnalysis(a2.id)?.groupId).toBe(g2.id);

    // Batch ungroup a2
    const ungroupRes = await app.request('/api/analyses/batch-group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [a2.id], groupId: null }),
    });
    expect(ungroupRes.status).toBe(200);
    expect(getAnalysis(a2.id)?.groupId).toBeNull();

    // Clean up
    await app.request(`/api/groups/${g2.id}`, { method: 'DELETE' });
    deleteAnalysis(a1.id, true);
    deleteAnalysis(a2.id, true);
  });

  it('resolves bundled ffmpeg/ffprobe asar paths and preserves legacy cutscope.db fallback', async () => {
    const prevFfmpeg = process.env.FFMPEG_PATH;
    const prevFfprobe = process.env.FFPROBE_PATH;
    try {
      process.env.FFMPEG_PATH = 'C:\\App\\resources\\app.asar\\bin\\ffmpeg.exe';
      process.env.FFPROBE_PATH = '/opt/Cutaway/resources/app.asar/bin/ffprobe';
      expect(resolveFfmpegBin()).toBe('C:\\App\\resources\\app.asar.unpacked\\bin\\ffmpeg.exe');
      expect(resolveFfprobeBin()).toBe('/opt/Cutaway/resources/app.asar.unpacked/bin/ffprobe');
    } finally {
      if (prevFfmpeg === undefined) delete process.env.FFMPEG_PATH;
      else process.env.FFMPEG_PATH = prevFfmpeg;
      if (prevFfprobe === undefined) delete process.env.FFPROBE_PATH;
      else process.env.FFPROBE_PATH = prevFfprobe;
    }

    // Legacy cutscope.db fallback check
    const legacyDir = path.join(tmpRoot, 'legacy-db-check');
    await fsp.mkdir(legacyDir, { recursive: true });
    const savedCutaway = process.env.CUTAWAY_DATA_DIR;
    try {
      process.env.CUTAWAY_DATA_DIR = legacyDir;
      expect(path.basename(getDefaultDbPath())).toBe('cutaway.db');

      await fsp.writeFile(path.join(legacyDir, 'cutscope.db'), '');
      expect(path.basename(getDefaultDbPath())).toBe('cutscope.db');

      await fsp.writeFile(path.join(legacyDir, 'cutaway.db'), '');
      expect(path.basename(getDefaultDbPath())).toBe('cutaway.db');
    } finally {
      if (savedCutaway === undefined) delete process.env.CUTAWAY_DATA_DIR;
      else process.env.CUTAWAY_DATA_DIR = savedCutaway;
    }
  });
});
