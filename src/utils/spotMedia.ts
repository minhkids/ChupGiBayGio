export const SPOT_IMAGE_WIDTH = { thumb: 160, card: 720, popup: 480, detail: 1600 } as const;
export const SPOT_IMAGE_PLACEHOLDER = '/spot-image-pending.svg';

function isVectorOrPlaceholder(url: string): boolean {
  return url.startsWith('data:') || url.startsWith(SPOT_IMAGE_PLACEHOLDER) || /\.svg($|\?)/i.test(url);
}

/** Card/marker URLs ask the API for a smaller image. Detail views use a wider size. */
export function spotImageSrc(url: string | null | undefined, width: number): string {
  if (!url) return SPOT_IMAGE_PLACEHOLDER;
  if (isVectorOrPlaceholder(url)) return url;
  const absolute = url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/api/');
  if (!absolute) return url;
  let parsed: URL;
  try { parsed = new URL(url, 'https://chupgibaygio.com'); }
  catch { return url; }
  const safeWidth = Math.min(2000, Math.max(64, Math.round(width)));
  if (parsed.pathname.startsWith('/api/spot-images/') || parsed.pathname.startsWith('/api/admin-images/')) {
    parsed.searchParams.set('w', String(safeWidth));
    parsed.searchParams.delete('raw');
    return `${parsed.pathname}?${parsed.searchParams.toString()}`;
  }
  if (parsed.protocol === 'https:') {
    return `/api/media?src=${encodeURIComponent(parsed.toString())}&w=${safeWidth}`;
  }
  return url;
}

export function escapeAttribute(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}
