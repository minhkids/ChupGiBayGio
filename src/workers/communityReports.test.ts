import { afterEach, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from './index';

const databases: DatabaseSync[] = [];
afterEach(() => databases.splice(0).forEach(db => db.close()));

function environment() {
  const sqlite = new DatabaseSync(':memory:');
  databases.push(sqlite);
  sqlite.exec(readFileSync('migrations/0001_initial_schema.sql', 'utf8'));
  sqlite.exec(`INSERT INTO spots (id, region_id, name, slug, address, lat, lng, best_time_of_day, best_time_description, cost_type, cover_image_url, description, is_active)
    VALUES ('spot-1', 'hanoi', 'Hồ Gươm', 'ho-guom', 'Hoàn Kiếm', 21.02, 105.85, 'DAYLIGHT', 'Sáng', 'FREE', '', 'Mô tả nội bộ', 1)`);
  const cache = new Map<string, string>();
  const DB = { prepare(sql: string) {
    let values: (string | number | null)[] = [];
    return {
      bind(...args: (string | number | null)[]) { values = args; return this; },
      async run() { return { success: true, meta: sqlite.prepare(sql).run(...values) }; },
      async first() { return sqlite.prepare(sql).get(...values) ?? null; },
      async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    };
  } } as unknown as D1Database;
  return {
    DB,
    CACHE: { get: async (key: string) => cache.get(key) ?? null, put: async (key: string, value: string) => { cache.set(key, value); } } as unknown as KVNamespace,
    ADMIN_PASSWORD: 'review-test-password',
    ADMIN_SESSION_SECRET: 'review-test-session-secret',
  };
}

const report = (env: ReturnType<typeof environment>, body: unknown, headers: Record<string, string> = {}) => worker.request('/api/community/reports', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://chupgibaygio.com', ...headers }, body: JSON.stringify(body),
}, env);

it('stores a spot correction the way community contributions are stored, for an admin to read', async () => {
  const env = environment();
  expect((await report(env, { spotId: 'missing', reason: 'wrong_info' })).status).toBe(404);
  expect((await report(env, { spotId: 'spot-1', reason: 'nope' })).status).toBe(400);
  expect((await report(env, { spotId: 'spot-1', reason: 'out_of_season', note: 'Hoa đã tàn <script>' }, { Origin: 'https://evil.example' })).status).toBe(403);

  const created = await report(env, { spotId: 'spot-1', reason: 'out_of_season', note: 'Hoa đã tàn <script>' });
  expect(created.status).toBe(201);
  const row = await env.DB.prepare('SELECT * FROM community_reports').first<Record<string, unknown>>();
  expect(row?.spot_id).toBe('spot-1');
  expect(row.author_name).toBe('Ẩn danh');
  expect(JSON.parse(String(row.notes))).toEqual({ reason: 'out_of_season', note: 'Hoa đã tàn script' });

  expect((await worker.request('/api/admin/spot-reports', {}, env)).status).toBe(401);
  const login = await worker.request('/api/admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  }, env);
  const { token } = await login.json() as { token: string };
  const listed = await worker.request('/api/admin/spot-reports', { headers: { Authorization: `Bearer ${token}` } }, env);
  expect(await listed.json()).toEqual([expect.objectContaining({ spotId: 'spot-1', spotName: 'Hồ Gươm', reason: 'out_of_season', note: 'Hoa đã tàn script' })]);
});
