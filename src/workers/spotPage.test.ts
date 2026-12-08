import { expect, it } from 'vitest';
import { buildSitemap, injectSpotMeta } from './spotPage';

const shell = `<!doctype html><html><head><title>Trang chủ</title>
<meta name="description" content="Mô tả cũ" />
<meta property="og:title" content="Cũ" />
<meta property="og:description" content="Ghi chú nghiên cứu không được lộ" />
<meta property="og:url" content="https://chupgibaygio.com/" />
<meta property="og:image" content="https://chupgibaygio.com/og-image.jpg?v=2" />
<meta name="twitter:title" content="Cũ" />
<meta name="twitter:description" content="Cũ" />
<meta name="twitter:url" content="https://chupgibaygio.com/" />
<meta name="twitter:image" content="https://chupgibaygio.com/og-image.jpg?v=2" />
<link rel="canonical" href="https://chupgibaygio.com/" />
</head><body></body></html>`;

it('builds a sitemap entry per spot and rewrites spot meta without the research description', () => {
  const spot = { id: '1', slug: 'ho-hoan-kiem', name: 'Hồ Hoàn Kiếm', address: 'Hoàn Kiếm, Hà Nội', cover_image_url: 'https://example.com/ho.jpg', description: 'NOTE nội bộ: nguồn nhóm kín' };
  const xml = buildSitemap([spot, { id: '2', slug: 'tran-quoc', name: 'Chùa Trấn Quốc' }]);
  expect(xml).toContain('https://chupgibaygio.com/spot/ho-hoan-kiem');
  expect(xml).toContain('https://chupgibaygio.com/spot/tran-quoc');
  expect(xml).toContain('https://chupgibaygio.com/chup-gi/');
  const html = injectSpotMeta(shell, spot);
  expect(html).toContain('<title>Hồ Hoàn Kiếm — Chụp Gì Bây Giờ</title>');
  expect(html).toContain('property="og:url" content="https://chupgibaygio.com/spot/ho-hoan-kiem"');
  expect(html).toContain('Hoàn Kiếm, Hà Nội');
  expect(html).not.toContain('NOTE nội bộ');
  expect(html).toContain('https://example.com/ho.jpg');
});
