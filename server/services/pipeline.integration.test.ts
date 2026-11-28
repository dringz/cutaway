import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildShots,
  computeShotMetrics,
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
} from '../../shared/analytics.js';
import type { AnalysisDetail, AnalysisJobEvent } from '../../shared/types.js';
import {
  deleteAnalysis,
  getAnalysis,
  getAnalysisDir,
  listAnalyses,
  resetDefaultDb,
  updateAnalysis,
} from '../db.js';
import { createApp } from '../index.js';
import { analyzeVideo } from './analyzer.js';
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

  beforeAll(async () => {
    const status = getModelStatus();
    expect(status.ready).toBe(true);

    tmpRoot = path.join(os.tmpdir(), `cutscope-test-${crypto.randomUUID()}`);
    await fsp.mkdir(tmpRoot, { recursive: true });

    prevDataDir = process.env.CUTSCOPE_DATA_DIR;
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

  afterAll(async () => {
    await disposeTransNetSession();
    resetDefaultDb();
    if (prevDataDir === undefined) {
      delete process.env.CUTSCOPE_DATA_DIR;
    } else {
      process.env.CUTSCOPE_DATA_DIR = prevDataDir;
    }
    if (tmpRoot) {
      await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('detects ground-truth cuts within <= 0.15s, extracts sprite/audio/barcode, persists to SQLite, and serves HTTP API', async () => {
    const events: AnalysisJobEvent[] = [];

    const detail: AnalysisDetail = await analyzeVideo({
      filePath: videoPath,
      sourceType: 'local-path',
      title: 'Synthetic Trailer',
      onEvent: (ev) => events.push(ev),
    });

    // Pipeline stage events emitted cleanly
    const stages = new Set(events.map((e) => e.stage));
    expect(stages.has('probing')).toBe(true);
    expect(stages.has('decoding')).toBe(true);
    expect(stages.has('inference')).toBe(true);
    expect(stages.has('audio')).toBe(true);
    expect(stages.has('sprites')).toBe(true);
    expect(stages.has('saving')).toBe(true);
    expect(events[events.length - 1]?.stage).toBe('done');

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
    const healthJson = (await healthRes.json()) as { ok: boolean; ffmpeg: boolean; model: { ready: boolean } };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.ffmpeg).toBe(true);
    expect(healthJson.model.ready).toBe(true);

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

    // Delete cleanup
    const delRes = await app.request(`/api/analyses/${detail.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect(getAnalysis(detail.id)).toBeNull();
    expect(fs.existsSync(analysisDir)).toBe(false);
    expect(deleteAnalysis(detail.id)).toBe(false);
  }, 60_000);

  it('streams SSE job progress via POST /api/analyses/local-path and PATCH updates metrics', async () => {
    const app = createApp();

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

    const delRes = await app.request(`/api/analyses/${analysisId}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
  }, 60_000);
});
