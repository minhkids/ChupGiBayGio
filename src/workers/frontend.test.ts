import { describe, expect, it, vi } from 'vitest';
import worker from './frontend';
import { PUBLIC_SPOTS_SQL, type PublicSpotRow } from './spotPage';

const assetsResponse = () => new Response('app shell', { headers: { 'Content-Type': 'text/html', 'X-Asset': 'preserved' } });

function spotDatabase(rows: PublicSpotRow[]) {
  const statements: string[] = [];
  const db = {
    prepare(sql: string) {
      statements.push(sql);
      return {
        bind() { return this; },
        async all() { return { results: rows }; },
      };
    },
  };
  return { db: db as unknown as D1Database, statements };
}

describe('frontend HTTPS enforcement', () => {
  it('permanently redirects production HTTP requests to the same HTTPS URL before serving assets', async () => {
    const fetch = vi.fn(async () => assetsResponse());
    const response = await worker.fetch(
      new Request('http://chupgibaygio.com/story?mode=vertical'),
      { ASSETS: { fetch } },
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('Location')).toBe('https://chupgibaygio.com/story?mode=vertical');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('serves production HTTPS assets with HSTS while preserving asset headers and body', async () => {
    const fetch = vi.fn(async () => assetsResponse());
    const response = await worker.fetch(
      new Request('https://chupgibaygio.com/'),
      { ASSETS: { fetch } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
    expect(response.headers.get('X-Asset')).toBe('preserved');
    expect(await response.text()).toBe('app shell');
  });

  it('reads active spots from D1 for the sitemap and per-spot tags', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const { db, statements } = spotDatabase([
      { id: '1', slug: 'ho-guom', name: 'Hồ Gươm', address: 'Hoàn Kiếm', cover_image_url: 'https://example.com/ho.jpg' },
    ]);
    const assets = vi.fn(async () => new Response('<html><head><title>Home</title><meta name="description" content="old" /><meta property="og:title" content="old" /><meta property="og:description" content="old" /><meta property="og:url" content="https://chupgibaygio.com/" /><meta property="og:image" content="https://chupgibaygio.com/og-image.jpg" /><link rel="canonical" href="https://chupgibaygio.com/" /></head><body>NOTE nội bộ</body></html>', { headers: { 'Content-Type': 'text/html' } }));
    const sitemap = await worker.fetch(new Request('https://chupgibaygio.com/sitemap.xml'), { ASSETS: { fetch: assets }, DB: db });
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers.get('content-type')).toContain('xml');
    expect(await sitemap.text()).toContain('https://chupgibaygio.com/spot/ho-guom');
    expect(statements).toEqual([PUBLIC_SPOTS_SQL]);
    expect(fetchMock).not.toHaveBeenCalled();
    const page = await worker.fetch(new Request('https://chupgibaygio.com/spot/ho-guom'), { ASSETS: { fetch: assets }, DB: db });
    const html = await page.text();
    expect(html).toContain('<title>Hồ Gươm — Chụp Gì Bây Giờ</title>');
    expect(html).toContain('property="og:title" content="Hồ Gươm — Chụp Gì Bây Giờ"');
    expect(html).toContain('property="og:description" content="Hồ Gươm — Hoàn Kiếm. Điểm chụp trên bản đồ Chụp Gì Bây Giờ."');
    expect(html).toContain('property="og:url" content="https://chupgibaygio.com/spot/ho-guom"');
    expect(html).toContain('rel="canonical" href="https://chupgibaygio.com/spot/ho-guom"');
    fetchMock.mockRestore();
  });

  it('does not publish a two-url sitemap when neither D1 nor the preview spot list responds', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 502 }));
    const assets = vi.fn(async () => assetsResponse());
    const sitemap = await worker.fetch(new Request('https://chupgibaygio.com/sitemap.xml'), { ASSETS: { fetch: assets } });
    expect(sitemap.status).toBe(503);
    expect(assets).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith('https://chupgibaygio.minhchinh54.workers.dev/api/spots', expect.anything());
    fetchMock.mockRestore();
  });

  it('uses the workers.dev spot list when a preview alias has no D1 binding', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([
      { id: '9', slug: 'ho-dieu-hoa-me-tri-vinhomes-green-bay', name: 'Hồ điều hòa Mễ Trì (Vinhomes Green Bay)', address: 'Nam Từ Liêm' },
    ]));
    const assets = vi.fn(async () => new Response('<html><head><title>Home</title><meta property="og:title" content="old" /><meta property="og:description" content="old" /><meta property="og:url" content="https://chupgibaygio.com/" /><link rel="canonical" href="https://chupgibaygio.com/" /></head></html>', { headers: { 'Content-Type': 'text/html' } }));
    const sitemap = await worker.fetch(new Request('https://cursor-spot-meta-d1-87d4-chupgibaygio.minhchinh54.workers.dev/sitemap.xml'), { ASSETS: { fetch: assets } });
    expect(sitemap.status).toBe(200);
    expect(await sitemap.text()).toContain('https://chupgibaygio.com/spot/ho-dieu-hoa-me-tri-vinhomes-green-bay');
    const page = await worker.fetch(new Request('https://cursor-spot-meta-d1-87d4-chupgibaygio.minhchinh54.workers.dev/spot/ho-dieu-hoa-me-tri-vinhomes-green-bay'), { ASSETS: { fetch: assets } });
    expect(await page.text()).toContain('<title>Hồ điều hòa Mễ Trì (Vinhomes Green Bay) — Chụp Gì Bây Giờ</title>');
    fetchMock.mockRestore();
  });

  it('does not force HTTPS on loopback development hosts', async () => {
    const fetch = vi.fn(async () => assetsResponse());
    const response = await worker.fetch(
      new Request('http://127.0.0.1:5173/'),
      { ASSETS: { fetch } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Strict-Transport-Security')).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });
});
