import { buildSitemap, findPublicSpot, injectSpotMeta, loadPublicSpots } from './spotPage';

type FrontendBindings = {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
};

const HTTPS_HOSTS = new Set(['chupgibaygio.com', 'www.chupgibaygio.com']);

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
      return new Response(buildSitemap(await loadPublicSpots()), {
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
      const spot = findPublicSpot(await loadPublicSpots(), key);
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
