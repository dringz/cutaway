import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { getDb } from './db.js';
import { createApiRoutes } from './routes/analyses.js';
import { createGroupRoutes } from './routes/groups.js';
import { createJobRoutes } from './routes/jobs.js';
import { createStorageRoutes } from './routes/storage.js';

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

export interface StartedServer {
  server: ReturnType<typeof serve>;
  port: number;
  host: string;
  close: () => Promise<void>;
}

export function createApp(): Hono {
  // Ensure SQLite database and data directory are initialized
  getDb();

  const app = new Hono();
  app.route('/api', createApiRoutes());
  app.route('/api', createGroupRoutes());
  app.route('/api', createJobRoutes());
  app.route('/api', createStorageRoutes());

  // Production static asset serving & SPA fallback when client dist index.html exists
  const clientDistDir = process.env.CUTAWAY_CLIENT_DIST_DIR
    ? path.resolve(process.env.CUTAWAY_CLIENT_DIST_DIR)
    : path.resolve(process.cwd(), 'dist', 'client');
  const indexHtmlPath = path.join(clientDistDir, 'index.html');

  app.get('*', async (c, next) => {
    if (c.req.path.startsWith('/api/')) {
      return next();
    }
    if (!fs.existsSync(indexHtmlPath)) {
      return next();
    }

    const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
    const normalized = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const candidate = path.resolve(clientDistDir, `.${path.sep}${normalized}`);

    if (candidate.startsWith(clientDistDir)) {
      try {
        const stat = await fsp.stat(candidate);
        if (stat.isFile()) {
          const ext = path.extname(candidate).toLowerCase();
          const data = await fsp.readFile(candidate);
          return new Response(data, {
            status: 200,
            headers: {
              'Content-Type': STATIC_MIME[ext] ?? 'application/octet-stream',
              'Content-Length': String(data.byteLength),
              'Cache-Control':
                ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
            },
          });
        }
      } catch {
        // Fall through to SPA index.html
      }
    }

    const html = await fsp.readFile(indexHtmlPath);
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': String(html.byteLength),
        'Cache-Control': 'no-cache',
      },
    });
  });

  return app;
}

export function startServer(
  options: { host?: string; port?: number } = {},
): Promise<StartedServer> {
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const port = options.port ?? Number(process.env.PORT ?? 3179);
  const app = createApp();

  return new Promise<StartedServer>((resolve, reject) => {
    const onError = (err: Error) => {
      reject(err);
    };

    const server = serve(
      {
        fetch: app.fetch,
        hostname: host,
        port,
      },
      (info) => {
        server.off('error', onError);
        console.log(`[cutaway] Server listening on http://${info.address}:${info.port}`);
        resolve({
          server,
          port: info.port,
          host: info.address,
          close: () =>
            new Promise<void>((res, rej) => {
              server.close((err) => (err ? rej(err) : res()));
            }),
        });
      },
    );

    server.once('error', onError);
  });
}

const isMainModule =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule && !process.env.VITEST) {
  void startServer().catch((err) => {
    console.error('[cutaway] Failed to start server:', err);
    process.exit(1);
  });
}
