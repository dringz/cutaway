import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AnalysisJobEvent, UpdateAnalysisPatch } from '../../shared/types.js';
import {
  deleteAnalysis,
  getAnalysis,
  getAnalysisDir,
  listAnalyses,
  updateAnalysis,
} from '../db.js';
import { getJobEvent, startAnalysisJob, subscribeToJob } from '../services/analyzer.js';
import { checkFfmpegAvailable, extractSingleFrame } from '../services/ffmpeg.js';
import { downloadModel, getModelStatus } from '../services/modelManager.js';

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
};

function getVideoMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function sanitizeVideoExtension(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (/^\.[a-z0-9]{1,8}$/.test(ext)) {
    return ext;
  }
  return '.mp4';
}

function stripOuterQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function createFileWebStream(filePath: string, options?: { start?: number; end?: number }): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(filePath, options);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', (chunk: Buffer | string) => {
        const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        controller.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      });
      nodeStream.on('end', () => {
        controller.close();
      });
      nodeStream.on('error', (err) => {
        controller.error(err);
      });
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

export function createApiRoutes(): Hono {
  const api = new Hono();

  api.get('/health', async (c) => {
    const ffmpeg = await checkFfmpegAvailable();
    const model = getModelStatus();
    return c.json({ ok: true, ffmpeg, model });
  });

  api.get('/model/status', (c) => {
    return c.json(getModelStatus());
  });

  api.post('/model/download', async (c) => {
    const status = await downloadModel();
    return c.json(status, status.error && !status.ready ? 500 : 200);
  });

  api.get('/analyses', (c) => {
    const items = listAnalyses();
    return c.json({ items });
  });

  api.post('/analyses/upload', async (c) => {
    try {
      const formData = await c.req.formData();
      const fileEntry = formData.get('file');
      const titleEntry = formData.get('title');

      if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
        return c.json({ error: 'Missing or empty video file' }, 400);
      }

      const analysisId = crypto.randomUUID();
      const analysisDir = getAnalysisDir(analysisId);
      await fsp.mkdir(analysisDir, { recursive: true });

      const ext = sanitizeVideoExtension(fileEntry.name || 'video.mp4');
      const targetPath = path.join(analysisDir, `source${ext}`);

      const webStream = fileEntry.stream() as unknown as WebReadableStream<Uint8Array>;
      await pipeline(Readable.fromWeb(webStream), fs.createWriteStream(targetPath));

      const rawTitle = typeof titleEntry === 'string' ? titleEntry.trim() : '';
      const fallbackTitle = path.basename(fileEntry.name || 'Untitled Trailer', ext);
      const title = rawTitle || fallbackTitle || 'Untitled Trailer';

      const jobId = startAnalysisJob({
        filePath: targetPath,
        sourceType: 'upload',
        title,
        analysisId,
      });

      return c.json({ jobId });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process uploaded video';
      return c.json({ error: message }, 500);
    }
  });

  api.post('/analyses/local-path', async (c) => {
    let body: { filePath?: unknown; title?: unknown };
    try {
      body = (await c.req.json()) as { filePath?: unknown; title?: unknown };
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    if (typeof body.filePath !== 'string' || body.filePath.trim().length === 0) {
      return c.json({ error: 'filePath is required' }, 400);
    }

    const cleanedPath = stripOuterQuotes(body.filePath);
    const resolvedPath = path.resolve(cleanedPath);

    try {
      await fsp.access(resolvedPath, fs.constants.R_OK);
      const stat = await fsp.stat(resolvedPath);
      if (!stat.isFile()) {
        return c.json({ error: 'Provided path is not a file' }, 400);
      }
    } catch {
      return c.json({ error: `Video file not found or not readable: ${resolvedPath}` }, 400);
    }

    const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
    const title = rawTitle || path.basename(resolvedPath, path.extname(resolvedPath));

    const jobId = startAnalysisJob({
      filePath: resolvedPath,
      sourceType: 'local-path',
      title,
    });

    return c.json({ jobId });
  });

  api.get('/analyses/jobs/:jobId/events', (c) => {
    const jobId = c.req.param('jobId');
    const latest = getJobEvent(jobId);
    if (!latest) {
      return c.json({ error: 'Job not found' }, 404);
    }

    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('Connection', 'keep-alive');
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      let closed = false;
      let resolveDone: (() => void) | null = null;
      const donePromise = new Promise<void>((resolve) => {
        resolveDone = resolve;
      });

      let writeChain = Promise.resolve();

      const enqueueEvent = (event: AnalysisJobEvent) => {
        if (closed) return;
        writeChain = writeChain
          .then(async () => {
            if (closed) return;
            await stream.writeSSE({
              data: JSON.stringify(event),
            });
            if (event.stage === 'done' || event.stage === 'error') {
              closed = true;
              resolveDone?.();
            }
          })
          .catch(() => {
            closed = true;
            resolveDone?.();
          });
      };

      const unsubscribe = subscribeToJob(jobId, enqueueEvent);

      const heartbeat = setInterval(() => {
        if (closed) return;
        writeChain = writeChain
          .then(async () => {
            if (closed) return;
            await stream.write(': heartbeat\n\n');
          })
          .catch(() => {
            closed = true;
            resolveDone?.();
          });
      }, 15_000);

      stream.onAbort(() => {
        closed = true;
        resolveDone?.();
      });

      await donePromise;
      clearInterval(heartbeat);
      unsubscribe?.();
      await writeChain;
    });
  });

  api.get('/analyses/:id', (c) => {
    const id = c.req.param('id');
    const analysis = getAnalysis(id);
    if (!analysis) {
      return c.json({ error: 'Analysis not found' }, 404);
    }
    return c.json(analysis);
  });

  api.patch('/analyses/:id', async (c) => {
    const id = c.req.param('id');
    let patch: UpdateAnalysisPatch;
    try {
      patch = (await c.req.json()) as UpdateAnalysisPatch;
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const updated = updateAnalysis(id, patch);
    if (!updated) {
      return c.json({ error: 'Analysis not found' }, 404);
    }
    return c.json(updated);
  });

  api.delete('/analyses/:id', async (c) => {
    const id = c.req.param('id');
    const deleted = deleteAnalysis(id);
    if (!deleted) {
      return c.json({ error: 'Analysis not found' }, 404);
    }
    await fsp.rm(getAnalysisDir(id), { recursive: true, force: true }).catch(() => undefined);
    return c.json({ ok: true });
  });

  api.get('/analyses/:id/video', async (c) => {
    const id = c.req.param('id');
    const analysis = getAnalysis(id);
    if (!analysis) {
      return c.json({ error: 'Analysis not found' }, 404);
    }

    let stat: fs.Stats;
    try {
      stat = await fsp.stat(analysis.videoPath);
      if (!stat.isFile()) {
        return c.json({ error: 'Source video file is unavailable' }, 404);
      }
    } catch {
      return c.json({ error: 'Source video file not found on disk' }, 404);
    }

    const fileSize = stat.size;
    const mimeType = getVideoMimeType(analysis.videoPath);
    const rangeHeader = c.req.header('range');

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        return new Response(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${fileSize}`,
          },
        });
      }

      const startRaw = match[1];
      const endRaw = match[2];
      let start: number;
      let end: number;

      if (startRaw === '' && endRaw !== '') {
        const suffixLength = Number(endRaw);
        start = Math.max(0, fileSize - suffixLength);
        end = fileSize - 1;
      } else {
        start = Number(startRaw);
        end = endRaw === '' ? fileSize - 1 : Math.min(fileSize - 1, Number(endRaw));
      }

      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        start >= fileSize ||
        end < start
      ) {
        return new Response(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${fileSize}`,
          },
        });
      }

      const chunkSize = end - start + 1;
      const bodyStream = createFileWebStream(analysis.videoPath, { start, end });
      return new Response(bodyStream, {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Content-Type': mimeType,
          'Cache-Control': 'no-cache',
        },
      });
    }

    const bodyStream = createFileWebStream(analysis.videoPath);
    return new Response(bodyStream, {
      status: 200,
      headers: {
        'Accept-Ranges': 'bytes',
        'Content-Length': String(fileSize),
        'Content-Type': mimeType,
        'Cache-Control': 'no-cache',
      },
    });
  });

  api.get('/analyses/:id/sprite', async (c) => {
    const id = c.req.param('id');
    const spritePath = path.join(getAnalysisDir(id), 'sprite.webp');
    try {
      const data = await fsp.readFile(spritePath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': 'image/webp',
          'Content-Length': String(data.byteLength),
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    } catch {
      return c.json({ error: 'Sprite sheet not found' }, 404);
    }
  });

  api.get('/analyses/:id/cover', async (c) => {
    const id = c.req.param('id');
    const coverPath = path.join(getAnalysisDir(id), 'cover.webp');
    try {
      const data = await fsp.readFile(coverPath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': 'image/webp',
          'Content-Length': String(data.byteLength),
          'Cache-Control': 'public, max-age=3600',
        },
      });
    } catch {
      return c.json({ error: 'Cover image not found' }, 404);
    }
  });

  api.get('/analyses/:id/frame', async (c) => {
    const id = c.req.param('id');
    const analysis = getAnalysis(id);
    if (!analysis) {
      return c.json({ error: 'Analysis not found' }, 404);
    }

    const tParam = Number(c.req.query('t') ?? '0');
    const rawTs = Number.isFinite(tParam) ? tParam : 0;
    const clampedTs = Math.max(0, Math.min(analysis.durationSec, rawTs));
    const bucketMs = Math.round(clampedTs * 50) * 20;
    const framePath = path.join(getAnalysisDir(id), 'frames', `frame_${bucketMs}ms.webp`);

    try {
      if (!fs.existsSync(framePath)) {
        await extractSingleFrame(analysis.videoPath, clampedTs, framePath);
      }
      const data = await fsp.readFile(framePath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': 'image/webp',
          'Content-Length': String(data.byteLength),
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to extract frame';
      return c.json({ error: message }, 500);
    }
  });

  return api;
}
