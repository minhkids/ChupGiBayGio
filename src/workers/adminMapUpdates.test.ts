import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import worker from './index';

const databases: DatabaseSync[] = [];
function makeEnv() {
  const sqlite = new DatabaseSync(':memory:');
  databases.push(sqlite);
  sqlite.exec(readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(sql: string) {
      let values: SQLInputValue[] = [];
      return {
        bind(...args: SQLInputValue[]) { values = args; return this; },
        async run() { return { meta: sqlite.prepare(sql).run(...values) }; },
        async first() { return sqlite.prepare(sql).get(...values) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...values) }; },
      };
    },
  } as unknown as D1Database;
  return { DB, ADMIN_PASSWORD: 'test-password', ADMIN_SESSION_SECRET: 'test-session-secret' };
}
afterEach(() => { databases.splice(0).forEach((db) => db.close()); });

async function fixture() {
  const env = makeEnv();
  const login = await worker.request('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: env.ADMIN_PASSWORD }) }, env);
  const { token } = await login.json() as { token: string };
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const body = { name: 'Old spot', slug: 'old-spot', address: 'Hà Nội', lat: 21, lng: 105, bestMonths: [3, 4], spotStatus: 'ACTIVE', goldenHour: 'Old light' };
  const created = await worker.request('/api/admin/spots', { method: 'POST', headers, body: JSON.stringify(body) }, env);
  expect(created.status).toBe(201);
  const { id } = await created.json() as { id: string };
  await env.DB.prepare("UPDATE spots SET seasonal_trend = json_set(seasonal_trend, '$.conceptTags', json('[\"SUNSET\"]'), '$.trendScore', 88) WHERE id = ?").bind(id).run();
  return { env, headers, body, id };
}

async function publicSpot(env: ReturnType<typeof makeEnv>, id: string) {
  const response = await worker.request('/api/spots', {}, env);
  expect(response.status).toBe(200);
  const rows = await response.json() as Record<string, unknown>[];
  return rows.find((row) => row.id === id)!;
}

describe('admin spot edits read back by the map', () => {
  it('persists candidate metadata and preserves it for older clients', async () => {
    const { env, headers, body } = await fixture();
    const created = await worker.request('/api/admin/spots', { method: 'POST', headers, body: JSON.stringify({ ...body, slug: 'candidate', upcoming: true, expectedMonths: [12, 1] }) }, env);
    expect(created.status).toBe(201);
    const { id } = await created.json() as { id: string };
    expect(JSON.parse(String((await publicSpot(env, id)).seasonal_trend))).toMatchObject({ upcoming: true, expectedMonths: [12, 1], status: 'ACTIVE' });
    await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...body, slug: 'candidate' }) }, env);
    expect(JSON.parse(String((await publicSpot(env, id)).seasonal_trend))).toMatchObject({ upcoming: true, expectedMonths: [12, 1] });
    await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...body, slug: 'candidate', upcoming: true, expectedMonths: [11] }) }, env);
    expect(JSON.parse(String((await publicSpot(env, id)).seasonal_trend))).toMatchObject({ upcoming: true, expectedMonths: [11] });
    await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...body, slug: 'candidate', upcoming: false, expectedMonths: [] }) }, env);
    expect(JSON.parse(String((await publicSpot(env, id)).seasonal_trend))).toMatchObject({ upcoming: false, expectedMonths: [] });
  });
  it.each([{ upcoming: 'yes', expectedMonths: [11] }, { upcoming: true, expectedMonths: [] }, { upcoming: true, expectedMonths: [13] }, { expectedMonths: ['11'] }])('rejects invalid candidate metadata on both write routes: %j', async (invalid) => {
    const { env, headers, body, id } = await fixture();
    for (const [path, method] of [['/api/admin/spots', 'POST'], [`/api/admin/cms/spots/${id}`, 'PUT']]) {
      const response = await worker.request(path, { method, headers, body: JSON.stringify({ ...body, slug: 'invalid-candidate', ...invalid }) }, env);
      expect(response.status).toBe(400);
    }
  });
  it.each([
    { spotStatus: 'INVALID', statusValidUntil: '2026-11-30' },
    { spotStatus: 'PEAK' },
    { spotStatus: 'ENDING_SOON', statusValidUntil: 'tomorrow' },
  ])('rejects invalid seasonal edits without modifying the public record: %j', async (invalid) => {
    const { env, headers, body, id } = await fixture();
    const before = await publicSpot(env, id);
    const response = await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...body, ...invalid }) }, env);
    expect(response.status).toBe(400);
    expect(await publicSpot(env, id)).toEqual(before);
  });

  it('clears the seasonal expiry when returning to ACTIVE and supports all-year months', async () => {
    const { env, headers, body, id } = await fixture();
    await env.DB.prepare("UPDATE spots SET seasonal_trend = json_set(seasonal_trend, '$.status', 'PEAK', '$.statusValidUntil', '2026-11-30') WHERE id = ?").bind(id).run();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...body, bestMonths: [] }) }, env);
    expect(response.status).toBe(200);
    const trend = JSON.parse(String((await publicSpot(env, id)).seasonal_trend));
    expect(trend).toMatchObject({ status: 'ACTIVE', startMonth: 1, endMonth: 12, conceptTags: ['SUNSET'] });
    expect(trend).not.toHaveProperty('statusValidUntil');
  });

  it('keeps the saved status when older clients omit seasonal status fields', async () => {
    const { env, headers, body, id } = await fixture();
    await env.DB.prepare("UPDATE spots SET seasonal_trend = json_set(seasonal_trend, '$.status', 'PEAK', '$.statusValidUntil', '2026-11-30') WHERE id = ?").bind(id).run();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...body, spotStatus: undefined }) }, env);
    expect(response.status).toBe(200);
    expect(JSON.parse(String((await publicSpot(env, id)).seasonal_trend))).toMatchObject({ status: 'PEAK', statusValidUntil: '2026-11-30' });
  });

  it('updates the public seasonal label and month filter while preserving unrelated trend metadata', async () => {
    const { env, headers, body, id } = await fixture();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...body, name: 'Updated spot', lat: 22, lng: 106, bestMonths: [10, 11], spotStatus: 'PEAK', statusValidUntil: '2026-11-30', goldenHour: 'New light' }),
    }, env);
    expect(response.status).toBe(200);
    const row = await publicSpot(env, id);
    expect(row).toMatchObject({ name: 'Updated spot', lat: 22, lng: 106, best_months: '[10,11]' });
    expect(JSON.parse(String(row.seasonal_trend))).toMatchObject({ status: 'PEAK', statusValidUntil: '2026-11-30', startMonth: 10, endMonth: 11, bestMonths: [10, 11], trendTitle: 'Updated spot', conceptTags: ['SUNSET'], trendScore: 88 });
    expect(row.golden_hour).toBe('New light');
    expect(row.best_time_description).toBe('New light');
  });

  it('keeps the admin entry fee in sync with public ticket price fields on edit', async () => {
    const { env, headers, body, id } = await fixture();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...body, entryFee: '100.000đ' }),
    }, env);

    expect(response.status).toBe(200);
    expect(await publicSpot(env, id)).toMatchObject({ cost_type: 'TICKET', ticket_price_range: '100.000đ', entry_fee: '100.000đ' });
  });

  it('saves flower status and photography guide fields to the public spot record', async () => {
    const { env, headers, body, id } = await fixture();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({
        ...body,
        description: 'Mùa hoa bắt đầu nở, dự kiến kéo dài đến cuối tháng.',
        bestTimeDescription: 'Chiều muộn; kiểm tra giờ mở cửa trước khi tới.',
        recommendedLenses: ['35mm f/1.8', '85mm f/1.8'],
        conceptTags: ['HOA_CO', 'NANG_THO'],
        bloomPercentage: 73,
      }),
    }, env);
    expect(response.status).toBe(200);
    const row = await publicSpot(env, id);
    expect(row).toMatchObject({
      description: 'Mùa hoa bắt đầu nở, dự kiến kéo dài đến cuối tháng.',
      best_time_description: 'Chiều muộn; kiểm tra giờ mở cửa trước khi tới.',
      recommended_lenses: '["35mm f/1.8","85mm f/1.8"]',
    });
    expect(JSON.parse(String(row.seasonal_trend))).toMatchObject({
      conceptTags: ['HOA_CO', 'NANG_THO'], bloomPercentage: 73, trendScore: 88,
    });
  });

  it('persists venue categories separately from concept tags and preserves them for older clients', async () => {
    const { env, headers, body, id } = await fixture();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...body, placeCategories: ['CAFE', 'RED_RIVER'] }),
    }, env);
    expect(response.status).toBe(200);
    const beforeLegacyEdit = await publicSpot(env, id);
    expect(JSON.parse(String(beforeLegacyEdit.seasonal_trend))).toMatchObject({ placeCategories: ['CAFE', 'RED_RIVER'] });

    const legacyResponse = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify(body),
    }, env);
    expect(legacyResponse.status).toBe(200);
    expect(JSON.parse(String((await publicSpot(env, id)).seasonal_trend))).toMatchObject({ placeCategories: ['CAFE', 'RED_RIVER'] });
  });

  it.each([
    { bloomPercentage: 101 },
    { conceptTags: ['NOT_A_CONCEPT'] },
    { placeCategories: ['NOT_A_CATEGORY'] },
  ])('rejects invalid detail metadata without modifying the public record: %j', async (invalid) => {
    const { env, headers, body, id } = await fixture();
    const before = await publicSpot(env, id);
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...body, ...invalid }),
    }, env);
    expect(response.status).toBe(400);
    expect(await publicSpot(env, id)).toEqual(before);
  });

  it('keeps the place name as the card title and leaves unsent cost and bloom fields alone', async () => {
    const { env, headers, id } = await fixture();
    await env.DB.prepare(`UPDATE spots SET cost_type = 'COMMERCIAL_FEE', ticket_price_range = 'Phí thương mại', golden_hour = 'Miami - Tống Duy Tân',
      seasonal_trend = json_set(seasonal_trend, '$.trendTitle', 'Miami - Tống Duy Tân', '$.bloomPercentage', 40) WHERE id = ?`).bind(id).run();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ name: 'Miami - Tống Duy Tân', slug: 'miami', address: 'Tống Duy Tân', lat: 21.03, lng: 105.85, bloomPercentage: '', costType: null }),
    }, env);
    expect(response.status).toBe(200);
    const row = await publicSpot(env, id);
    expect(row).toMatchObject({ name: 'Miami - Tống Duy Tân', cost_type: 'COMMERCIAL_FEE', ticket_price_range: 'Phí thương mại', golden_hour: 'Miami - Tống Duy Tân' });
    expect(JSON.parse(String(row.seasonal_trend))).toMatchObject({ trendTitle: 'Miami - Tống Duy Tân', bloomPercentage: 40, conceptTags: ['SUNSET'], trendScore: 88 });
  });

  it('hides and restores a spot with isActive and leaves the rest of the row alone', async () => {
    const { env, headers, id } = await fixture();
    const before = await publicSpot(env, id);
    const hidden = await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ isActive: false }) }, env);
    expect(hidden.status).toBe(200);
    expect(await publicSpot(env, id)).toBeUndefined();
    const stored = await env.DB.prepare('SELECT name, golden_hour, is_active, seasonal_trend FROM spots WHERE id = ?').bind(id).first<Record<string, unknown>>();
    expect(stored).toMatchObject({ name: before.name, golden_hour: before.golden_hour, is_active: 0 });
    const shown = await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ name: 'Old spot', isActive: true }) }, env);
    expect(shown.status).toBe(200);
    expect(await publicSpot(env, id)).toMatchObject({ id, name: 'Old spot', is_active: 1 });
    const invalid = await worker.request(`/api/admin/cms/spots/${id}`, { method: 'PUT', headers, body: JSON.stringify({ isActive: 'no' }) }, env);
    expect(invalid.status).toBe(400);
    expect((await env.DB.prepare('SELECT is_active FROM spots WHERE id = ?').bind(id).first<Record<string, unknown>>())?.is_active).toBe(1);
  });

  it('stores an explicit commercial fee instead of turning it into a ticket', async () => {
    const { env, headers, body, id } = await fixture();
    const response = await worker.request(`/api/admin/cms/spots/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...body, entryFee: '200.000đ', costType: 'COMMERCIAL_FEE' }),
    }, env);
    expect(response.status).toBe(200);
    expect(await publicSpot(env, id)).toMatchObject({ cost_type: 'COMMERCIAL_FEE', entry_fee: '200.000đ', ticket_price_range: '200.000đ' });
  });
});
