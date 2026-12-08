export function clampImageWidth(value: string | undefined): number | null {
  if (!value) return null;
  const width = Number(value);
  if (!Number.isInteger(width) || width < 64 || width > 2000) return null;
  return width;
}

export function isBlockedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if ([a, b, Number(match[3]), Number(match[4])].some(part => part > 255)) return true;
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

type ImageFetch = (input: string, init?: RequestInit & { cf?: { image?: Record<string, unknown> } }) => Promise<Response>;

/** Ask Cloudflare to resize, and keep the original bytes when resizing is off. */
export async function resizedImageResponse(requestUrl: string, width: number | null, original: Response, fetchImage: ImageFetch = fetch): Promise<Response> {
  const url = new URL(requestUrl);
  if (!width || url.searchParams.get('raw') === '1') return original;
  url.searchParams.set('raw', '1');
  try {
    const resized = await fetchImage(url.toString(), {
      cf: { image: { width, quality: 70, fit: 'scale-down', format: 'auto' } },
    });
    const flag = resized.headers.get('cf-resized') || '';
    const type = resized.headers.get('content-type') || '';
    if (resized.ok && type.startsWith('image/') && /ok/i.test(flag) && !/err/i.test(flag)) {
      const headers = new Headers();
      headers.set('Content-Type', type);
      headers.set('Cache-Control', 'public, max-age=86400');
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(resized.body, { status: 200, headers });
    }
  } catch { /* The zone is serving the stored file directly. */ }
  return original;
}
