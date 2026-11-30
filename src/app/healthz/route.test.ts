import { afterEach, describe, expect, it, vi } from 'vitest';

const execute = vi.fn();

vi.mock('@/db/client', () => ({
  getDb: () => ({ execute }),
}));

/**
 * `GET /healthz` backs the container health check (Dockerfile) and the go-live
 * checklist, so both branches matter: a reachable database is 200 with
 * `database: "ok"`, and an unreachable one must be 503 rather than an
 * unhandled throw — Docker restarts a container on a failing check, not on a
 * 200 that lies.
 */
describe('GET /healthz', () => {
  afterEach(() => {
    execute.mockReset();
    vi.restoreAllMocks();
  });

  it('reports ok when the database answers', async () => {
    execute.mockResolvedValueOnce([{ '?column?': 1 }]);
    const { GET } = await import('@/app/healthz/route');

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: 'ok', database: 'ok' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('reports 503 when the database is unreachable', async () => {
    const error = new Error('connect ECONNREFUSED');
    execute.mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { GET } = await import('@/app/healthz/route');

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: 'error',
      database: 'unreachable',
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(log).toHaveBeenCalledWith('health check failed', error);
  });
});
