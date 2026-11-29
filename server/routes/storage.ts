import { Hono } from 'hono';
import type { ApiErrorResponse, StorageDirsResponse } from '../../shared/types.js';
import {
  addStorageDir,
  getDb,
  listStorageDirs,
  removeStorageDir,
  setPrimaryStorageDir,
  StorageDirError,
} from '../db.js';

function apiError(
  error: string,
  code: string,
  params?: Record<string, string | number>,
): ApiErrorResponse {
  return params ? { error, code, params } : { error, code };
}

function buildDirsPayload(): StorageDirsResponse {
  return {
    dirs: listStorageDirs(),
    dbPath: getDb().dbPath,
  };
}

export function createStorageRoutes(): Hono {
  const routes = new Hono();

  routes.get('/storage-dirs', (c) => {
    return c.json(buildDirsPayload());
  });

  routes.post('/storage-dirs', async (c) => {
    let body: { path?: unknown; makePrimary?: unknown };
    try {
      body = (await c.req.json()) as { path?: unknown; makePrimary?: unknown };
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (typeof body.path !== 'string' || body.path.trim().length === 0) {
      return c.json(apiError('Storage directory path is required', 'INVALID_STORAGE_DIR'), 400);
    }

    try {
      const item = addStorageDir(body.path, Boolean(body.makePrimary));
      return c.json({ item, ...buildDirsPayload() }, 201);
    } catch (err) {
      if (err instanceof StorageDirError) {
        return c.json(apiError(err.message, err.code), err.status as 400 | 404 | 409 | 500);
      }
      const message = err instanceof Error ? err.message : 'Failed to add storage directory';
      return c.json(apiError(message, 'STORAGE_DIR_ERROR'), 500);
    }
  });

  routes.patch('/storage-dirs/:id/primary', (c) => {
    const id = c.req.param('id');
    const item = setPrimaryStorageDir(id);
    if (!item) {
      return c.json(apiError('Storage directory not found', 'STORAGE_DIR_NOT_FOUND', { id }), 404);
    }
    return c.json({ item, ...buildDirsPayload() });
  });

  routes.delete('/storage-dirs/:id', (c) => {
    const id = c.req.param('id');
    try {
      const removed = removeStorageDir(id);
      if (!removed) {
        return c.json(
          apiError('Storage directory not found', 'STORAGE_DIR_NOT_FOUND', { id }),
          404,
        );
      }
      return c.json({ ok: true, ...buildDirsPayload() });
    } catch (err) {
      if (err instanceof StorageDirError) {
        return c.json(apiError(err.message, err.code), err.status as 400 | 404 | 409 | 500);
      }
      const message = err instanceof Error ? err.message : 'Failed to remove storage directory';
      return c.json(apiError(message, 'STORAGE_DIR_ERROR'), 500);
    }
  });

  return routes;
}
