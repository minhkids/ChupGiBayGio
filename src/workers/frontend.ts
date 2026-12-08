import { buildSitemap, findPublicSpot, injectSpotMeta, loadPublicSpots, loadPublicSpotsFromPreviewHost, type PublicSpotRow } from './spotPage';

type FrontendBindings = {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  /** Read-only. Same D1 database as the API worker, used for sitemap and spot meta. */
  DB?: D1Database;
};

const HTTPS_HOSTS = new Set(['chupgibaygio.com', 'www.chupgibaygio.com']);

async function spotsForMeta(env: FrontendBindings): Promise<PublicSpotRow[]> {
  if (env.DB) return loadPublicSpots(env.DB);
  return loadPublicSpotsFromPreviewHost();
}

function withSecurity(response: Response, enforce: boolean): Response {
  if (!enforce) return response;
  const headers = new Headers(response.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: FrontendBindings): Promise<Response> {
    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();
    const enforceHttps = HTTPS_HOSTS.has(hostname);

    if (enforceHttps && url.protocol !== 'https:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 308);
    }

    if (url.pathname === '/sitemap.xml' && request.method === 'GET') {
      const spots = await spotsForMeta(env);
      if (!spots.length) return new Response('Spot list is unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      return new Response(buildSitemap(spots), {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        },
      });
    }

    const spotMatch = url.pathname.match(/^\/spot\/([^/]+)\/?$/);
    if (spotMatch && request.method === 'GET') {
      const indexUrl = new URL('/', request.url);
      const shell = await env.ASSETS.fetch(new Request(indexUrl, request));
      const type = shell.headers.get('content-type') || '';
      if (!type.includes('text/html')) return withSecurity(shell, enforceHttps);
      let key = spotMatch[1];
      try { key = decodeURIComponent(key); } catch { /* Keep the raw path segment. */ }
      const spot = findPublicSpot(await spotsForMeta(env), key);
      const html = spot ? injectSpotMeta(await shell.text(), spot) : await shell.text();
      const headers = new Headers(shell.headers);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.delete('content-length');
      return withSecurity(new Response(html, { status: shell.status, headers }), enforceHttps);
    }

    // Preview hosts have no API worker. Read-only calls use the public site.
    // Writes stay on this worker so a preview cannot update production data.
    if (!enforceHttps && url.pathname.startsWith('/api/') && (request.method === 'GET' || request.method === 'HEAD')) {
      return fetch(new URL(url.pathname + url.search, 'https://chupgibaygio.com'), {
        method: request.method,
        headers: { Accept: request.headers.get('Accept') || '*/*' },
      });
    }

    const response = await env.ASSETS.fetch(request);
    return withSecurity(response, enforceHttps && url.protocol === 'https:');
  },
};
