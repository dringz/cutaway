import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type {
  AnalysisJobEvent,
  ApiErrorResponse,
  UpdateAnalysisPatch,
} from '../../shared/types.js';
import {
  deleteAnalysis,
  getAnalysis,
  getAnalysisDirInRoot,
  getDataDir,
  getGroup,
  getPrimaryStorageDir,
  listAnalyses,
  resolveAnalysisDir,
  restoreAnalysis,
  updateAnalysis,
} from '../db.js';
import {
  getInFlightAnalysisDir,
  getJobEvent,
  startAnalysisJob,
  subscribeToJob,
} from '../services/analyzer.js';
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

function apiError(
  error: string,
  code: string,
  params?: Record<string, string | number>,
): ApiErrorResponse {
  return params ? { error, code, params } : { error, code };
}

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

function createFileWebStream(
  filePath: string,
  options?: { start?: number; end?: number },
): ReadableStream<Uint8Array> {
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
    return c.json({ ok: true, ffmpeg, model, dataDir: getDataDir() });
  });

  api.get('/model/status', (c) => {
    return c.json(getModelStatus());
  });

  api.post('/model/download', async (c) => {
    const status = await downloadModel();
    if (status.error && !status.ready) {
      return c.json(
        {
          ...status,
          code: 'MODEL_DOWNLOAD_FAILED',
        },
        500,
      );
    }
    return c.json(status, 200);
  });

  api.get('/analyses', (c) => {
    const items = listAnalyses();
    return c.json({ items });
  });

  api.post('/analyses/upload', async (c) => {
    let createdAnalysisDir: string | null = null;
    try {
      const formData = await c.req.formData();
      const fileEntry = formData.get('file');
      const titleEntry = formData.get('title');

      if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
        return c.json(apiError('Missing or empty video file', 'MISSING_FILE'), 400);
      }

      const analysisId = crypto.randomUUID();
      const primaryStorage = getPrimaryStorageDir();
      const analysisDir = getAnalysisDirInRoot(primaryStorage.path, analysisId);
      await fsp.mkdir(analysisDir, { recursive: true });
      createdAnalysisDir = analysisDir;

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
        storageDir: primaryStorage.path,
      });
      createdAnalysisDir = null;

      return c.json({ jobId });
    } catch (err) {
      if (createdAnalysisDir) {
        await fsp.rm(createdAnalysisDir, { recursive: true, force: true }).catch(() => undefined);
      }
      const message = err instanceof Error ? err.message : 'Failed to process uploaded video';
      return c.json(apiError(message, 'UPLOAD_FAILED'), 500);
    }
  });

  api.post('/analyses/local-path', async (c) => {
    let body: { filePath?: unknown; title?: unknown };
    try {
      body = (await c.req.json()) as { filePath?: unknown; title?: unknown };
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (typeof body.filePath !== 'string' || body.filePath.trim().length === 0) {
      return c.json(apiError('filePath is required', 'MISSING_PATH'), 400);
    }

    const cleanedPath = stripOuterQuotes(body.filePath);
    const resolvedPath = path.resolve(cleanedPath);

    try {
      await fsp.access(resolvedPath, fs.constants.R_OK);
      const stat = await fsp.stat(resolvedPath);
      if (!stat.isFile()) {
        return c.json(
          apiError('Provided path is not a file', 'NOT_A_FILE', { path: resolvedPath }),
          400,
        );
      }
    } catch {
      return c.json(
        apiError(`Video file not found or not readable: ${resolvedPath}`, 'FILE_NOT_FOUND', {
          path: resolvedPath,
        }),
        400,
      );
    }

    const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
    const title = rawTitle || path.basename(resolvedPath, path.extname(resolvedPath));

    const primaryStorage = getPrimaryStorageDir();
    const jobId = startAnalysisJob({
      filePath: resolvedPath,
      sourceType: 'local-path',
      title,
      storageDir: primaryStorage.path,
    });

    return c.json({ jobId });
  });

  api.get('/analyses/jobs/:jobId/events', (c) => {
    const jobId = c.req.param('jobId');
    const latest = getJobEvent(jobId);
    if (!latest) {
      return c.json(apiError('Job not found', 'JOB_NOT_FOUND', { jobId }), 404);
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
            if (
              event.stage === 'done' ||
              event.stage === 'error' ||
              event.stage === 'cancelled'
            ) {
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
      heartbeat.unref?.();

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
      return c.json(apiError('Analysis not found', 'ANALYSIS_NOT_FOUND', { id }), 404);
    }
    return c.json(analysis);
  });

  api.patch('/analyses/:id', async (c) => {
    const id = c.req.param('id');
    let patch: UpdateAnalysisPatch;
    try {
      patch = (await c.req.json()) as UpdateAnalysisPatch;
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (typeof patch.groupId === 'string' && patch.groupId.trim().length > 0) {
      if (!getGroup(patch.groupId.trim())) {
        return c.json(
          apiError('Group not found', 'GROUP_NOT_FOUND', { id: patch.groupId.trim() }),
          404,
        );
      }
    }

    const updated = updateAnalysis(id, patch);
    if (!updated) {
      return c.json(apiError('Analysis not found', 'ANALYSIS_NOT_FOUND', { id }), 404);
    }
    return c.json(updated);
  });

  api.delete('/analyses/:id', async (c) => {
    const id = c.req.param('id');
    const permanentParam = c.req.query('permanent');
    const permanent = permanentParam === 'true' || permanentParam === '1';

    const analysisDir = permanent ? resolveAnalysisDir(id) : null;
    const deleted = deleteAnalysis(id, permanent);
    if (!deleted) {
      return c.json(apiError('Analysis not found', 'ANALYSIS_NOT_FOUND', { id }), 404);
    }
    if (permanent && analysisDir) {
      await fsp.rm(analysisDir, { recursive: true, force: true }).catch(() => undefined);
    }
    return c.json({ ok: true });
  });

  api.post('/analyses/:id/restore', (c) => {
    const id = c.req.param('id');
    const restored = restoreAnalysis(id);
    if (!restored) {
      return c.json(apiError('Analysis not found', 'ANALYSIS_NOT_FOUND', { id }), 404);
    }
    return c.json({ item: restored });
  });

  api.get('/analyses/:id/video', async (c) => {
    const id = c.req.param('id');
    const analysis = getAnalysis(id);
    if (!analysis) {
      return c.json(apiError('Analysis not found', 'ANALYSIS_NOT_FOUND', { id }), 404);
    }

    let stat: fs.Stats;
    try {
      stat = await fsp.stat(analysis.videoPath);
      if (!stat.isFile()) {
        return c.json(apiError('Source video file is unavailable', 'VIDEO_UNAVAILABLE'), 404);
      }
    } catch {
      return c.json(apiError('Source video file not found on disk', 'VIDEO_UNAVAILABLE'), 404);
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
    const spritePath = path.join(resolveAnalysisDir(id, getInFlightAnalysisDir(id)), 'sprite.webp');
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
      return c.json(apiError('Sprite sheet not found', 'SPRITE_NOT_FOUND'), 404);
    }
  });

  api.get('/analyses/:id/cover', async (c) => {
    const id = c.req.param('id');
    const coverPath = path.join(resolveAnalysisDir(id, getInFlightAnalysisDir(id)), 'cover.webp');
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
      return c.json(apiError('Cover image not found', 'COVER_NOT_FOUND'), 404);
    }
  });

  api.get('/analyses/:id/frame', async (c) => {
    const id = c.req.param('id');
    const analysis = getAnalysis(id);
    if (!analysis) {
      return c.json(apiError('Analysis not found', 'ANALYSIS_NOT_FOUND', { id }), 404);
    }

    const tParam = Number(c.req.query('t') ?? '0');
    const rawTs = Number.isFinite(tParam) ? tParam : 0;
    const clampedTs = Math.max(0, Math.min(analysis.durationSec, rawTs));
    const bucketMs = Math.round(clampedTs * 50) * 20;
    const framePath = path.join(
      resolveAnalysisDir(id, getInFlightAnalysisDir(id)),
      'frames',
      `frame_${bucketMs}ms.webp`,
    );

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
      return c.json(apiError(message, 'FRAME_EXTRACT_FAILED'), 500);
    }
  });

  return api;
}
