import { Hono } from 'hono';
import type { ApiErrorResponse } from '../../shared/types.js';
import {
  assignAnalysesGroup,
  createGroup,
  deleteGroup,
  getGroup,
  listGroups,
  reorderGroups,
  updateGroup,
} from '../db.js';

function apiError(
  error: string,
  code: string,
  params?: Record<string, string | number>,
): ApiErrorResponse {
  return params ? { error, code, params } : { error, code };
}

export function createGroupRoutes(): Hono {
  const routes = new Hono();

  routes.get('/groups', (c) => {
    const items = listGroups();
    return c.json({ items });
  });

  routes.post('/groups', async (c) => {
    let body: { name?: unknown; color?: unknown };
    try {
      body = (await c.req.json()) as { name?: unknown; color?: unknown };
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      return c.json(apiError('Group name is required', 'INVALID_GROUP_NAME'), 400);
    }

    const color =
      body.color === null || body.color === undefined
        ? null
        : typeof body.color === 'string'
          ? body.color
          : null;

    const item = createGroup(body.name, color);
    return c.json({ item }, 201);
  });

  routes.put('/groups/reorder', async (c) => {
    let body: { orderedIds?: unknown };
    try {
      body = (await c.req.json()) as { orderedIds?: unknown };
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (!Array.isArray(body.orderedIds)) {
      return c.json(apiError('orderedIds must be an array of group IDs', 'INVALID_REQUEST'), 400);
    }

    const orderedIds = body.orderedIds.filter((id): id is string => typeof id === 'string');
    const items = reorderGroups(orderedIds);
    return c.json({ items });
  });

  routes.patch('/groups/:id', async (c) => {
    const id = c.req.param('id');
    let body: { name?: unknown; color?: unknown; sortOrder?: unknown };
    try {
      body = (await c.req.json()) as { name?: unknown; color?: unknown; sortOrder?: unknown };
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (body.name !== undefined && (typeof body.name !== 'string' || body.name.trim().length === 0)) {
      return c.json(apiError('Group name must be a non-empty string', 'INVALID_GROUP_NAME'), 400);
    }

    const patch: { name?: string; color?: string | null; sortOrder?: number } = {};
    if (typeof body.name === 'string') {
      patch.name = body.name;
    }
    if (body.color !== undefined) {
      patch.color = typeof body.color === 'string' ? body.color : null;
    }
    if (typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
      patch.sortOrder = body.sortOrder;
    }

    const item = updateGroup(id, patch);
    if (!item) {
      return c.json(apiError('Group not found', 'GROUP_NOT_FOUND', { id }), 404);
    }
    return c.json({ item });
  });

  routes.delete('/groups/:id', (c) => {
    const id = c.req.param('id');
    const deleted = deleteGroup(id);
    if (!deleted) {
      return c.json(apiError('Group not found', 'GROUP_NOT_FOUND', { id }), 404);
    }
    return c.json({ ok: true });
  });

  routes.post('/analyses/batch-group', async (c) => {
    let body: { ids?: unknown; groupId?: unknown };
    try {
      body = (await c.req.json()) as { ids?: unknown; groupId?: unknown };
    } catch {
      return c.json(apiError('Invalid JSON request body', 'INVALID_JSON'), 400);
    }

    if (!Array.isArray(body.ids)) {
      return c.json(apiError('ids must be an array of analysis IDs', 'INVALID_REQUEST'), 400);
    }

    if (body.groupId !== null && body.groupId !== undefined && typeof body.groupId !== 'string') {
      return c.json(apiError('groupId must be a string or null', 'INVALID_REQUEST'), 400);
    }

    const groupId =
      typeof body.groupId === 'string' && body.groupId.trim().length > 0
        ? body.groupId.trim()
        : null;

    if (groupId !== null && !getGroup(groupId)) {
      return c.json(apiError('Group not found', 'GROUP_NOT_FOUND', { id: groupId }), 404);
    }

    const ids = body.ids.filter((id): id is string => typeof id === 'string');
    assignAnalysesGroup(ids, groupId);
    return c.json({ ok: true });
  });

  return routes;
}
