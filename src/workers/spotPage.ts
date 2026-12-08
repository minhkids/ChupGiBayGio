export type PublicSpotRow = {
  id?: string;
  slug?: string;
  name?: string;
  address?: string;
  cover_image_url?: string;
};

const SITE = 'https://chupgibaygio.com';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}

export function findPublicSpot(spots: PublicSpotRow[], key: string): PublicSpotRow | null {
  return spots.find(spot => spot.slug === key || spot.id === key) ?? null;
}

export function spotMetaDescription(spot: PublicSpotRow): string {
  const name = String(spot.name || 'Điểm chụp').trim();
  const address = String(spot.address || '').trim();
  return address
    ? `${name} — ${address}. Điểm chụp trên bản đồ Chụp Gì Bây Giờ.`
    : `${name}. Điểm chụp trên bản đồ Chụp Gì Bây Giờ.`;
}

export function spotPageUrl(spot: PublicSpotRow): string {
  return `${SITE}/spot/${encodeURIComponent(String(spot.slug || spot.id || '').trim())}`;
}

export function buildSitemap(spots: PublicSpotRow[]): string {
  const urls = [SITE + '/', SITE + '/chup-gi/', ...spots.map(spotPageUrl)];
  const unique = [...new Set(urls.filter(url => !url.endsWith('/spot/')))];
  const body = unique.map(url => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function replaceMeta(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const pattern = new RegExp(`(<meta\\s+${attr}=["']${key}["']\\s+content=["'])[^"']*(["'])`, 'i');
  if (pattern.test(html)) return html.replace(pattern, `$1${content}$2`);
  return html.replace('</head>', `<meta ${attr}="${key}" content="${content}" />\n</head>`);
}

export function injectSpotMeta(html: string, spot: PublicSpotRow): string {
  const title = escapeHtml(`${spot.name || 'Điểm chụp'} — Chụp Gì Bây Giờ`);
  const description = escapeHtml(spotMetaDescription(spot));
  const url = escapeHtml(spotPageUrl(spot));
  const image = /^https:\/\//.test(String(spot.cover_image_url || ''))
    ? escapeHtml(String(spot.cover_image_url))
    : 'https://chupgibaygio.com/og-image.jpg?v=2';
  let next = html.replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`);
  next = replaceMeta(next, 'name', 'description', description);
  next = replaceMeta(next, 'property', 'og:title', title);
  next = replaceMeta(next, 'property', 'og:description', description);
  next = replaceMeta(next, 'property', 'og:url', url);
  next = replaceMeta(next, 'property', 'og:image', image);
  next = replaceMeta(next, 'name', 'twitter:title', title);
  next = replaceMeta(next, 'name', 'twitter:description', description);
  next = replaceMeta(next, 'name', 'twitter:url', url);
  next = replaceMeta(next, 'name', 'twitter:image', image);
  next = next.replace(/(<link\s+rel=["']canonical["']\s+href=["'])[^"']*(["'])/i, `$1${url}$2`);
  return next;
}

/** Active spots only. Read from D1 so the frontend worker does not fetch its own zone. */
export const PUBLIC_SPOTS_SQL = 'SELECT id, slug, name, address, cover_image_url FROM spots WHERE is_active = 1';

export async function loadPublicSpots(db: D1Database): Promise<PublicSpotRow[]> {
  const { results } = await db.prepare(PUBLIC_SPOTS_SQL).all<PublicSpotRow>();
  return (results || []).filter(row => String(row?.slug || row?.id || '').trim());
}

/**
 * Branch preview aliases are served on workers.dev and do not receive the D1
 * binding. Fetching another workers.dev host from there is a same-zone
 * subrequest and fails. The public API is on a different zone, so this URL
 * works from the alias. Production passes DB and never calls this.
 */
export const PREVIEW_SPOTS_URL = 'https://chupgibaygio.com/api/spots';

export async function loadPublicSpotsFromPreviewHost(fetchImpl: typeof fetch = fetch): Promise<PublicSpotRow[]> {
  const response = await fetchImpl(PREVIEW_SPOTS_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) return [];
  const data: unknown = await response.json();
  return Array.isArray(data) ? data.filter(row => row && typeof row === 'object' && String((row as PublicSpotRow).slug || (row as PublicSpotRow).id || '').trim()) as PublicSpotRow[] : [];
}
