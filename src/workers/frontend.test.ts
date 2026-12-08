import { describe, expect, it, vi } from 'vitest';
import worker from './frontend';

const assetsResponse = () => new Response('app shell', { headers: { 'Content-Type': 'text/html', 'X-Asset': 'preserved' } });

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

  it('serves a spot sitemap and per-spot tags without the research description', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([
      { id: '1', slug: 'ho-guom', name: 'Hồ Gươm', address: 'Hoàn Kiếm', description: 'NOTE nội bộ' },
    ]));
    const assets = vi.fn(async () => new Response('<html><head><title>Home</title><meta property="og:description" content="old" /></head><body></body></html>', { headers: { 'Content-Type': 'text/html' } }));
    const sitemap = await worker.fetch(new Request('https://chupgibaygio.com/sitemap.xml'), { ASSETS: { fetch: assets } });
    expect(sitemap.headers.get('content-type')).toContain('xml');
    expect(await sitemap.text()).toContain('https://chupgibaygio.com/spot/ho-guom');
    const page = await worker.fetch(new Request('https://chupgibaygio.com/spot/ho-guom'), { ASSETS: { fetch: assets } });
    const html = await page.text();
    expect(html).toContain('Hồ Gươm — Chụp Gì Bây Giờ');
    expect(html).not.toContain('NOTE nội bộ');
    const assetCalls = assets.mock.calls.length;
    const preview = await worker.fetch(new Request('https://cursor-review-fixes-87d4-chupgibaygio.minhchinh54.workers.dev/api/spots'), { ASSETS: { fetch: assets } });
    expect(await preview.text()).toContain('Hồ Gươm');
    expect(assets.mock.calls.length).toBe(assetCalls);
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
