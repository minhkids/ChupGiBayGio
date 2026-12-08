import { Hono } from 'hono';

const routes = new Hono<{ Bindings: { DB: D1Database; CACHE: KVNamespace } }>();
const MAX_REPORTS_PER_24H = 8;

function allowedOrigin(origin: string | undefined, pageUrl: string): boolean {
  if (!origin) return true;
  if (origin === new URL(pageUrl).origin) return true;
  const named = ['https://chupgibaygio.com', 'https://www.chupgibaygio.com', 'https://chupgibaygio.pages.dev', ...[5173, 5174, 5175].flatMap(port => [`http://localhost:${port}`, `http://127.0.0.1:${port}`])];
  if (named.includes(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    return host.endsWith('.workers.dev') && host.includes('chupgibaygio');
  } catch {
    return false;
  }
}

routes.post('/api/community/reports', async (c) => {
  if (!allowedOrigin(c.req.header('Origin'), c.req.url)) return c.json({ error: 'Nguồn gửi không hợp lệ.' }, 403);
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const fields = new Set(['spotId', 'reason', 'note']);
  if (!body || Array.isArray(body) || Object.keys(body).some(key => !fields.has(key))) return c.json({ error: 'Báo cáo không hợp lệ.' }, 400);
  if (typeof body.spotId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.spotId)) return c.json({ error: 'Địa điểm không hợp lệ.' }, 400);
  if (body.reason !== 'wrong_info' && body.reason !== 'out_of_season') return c.json({ error: 'Lý do không hợp lệ.' }, 400);
  if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 800)) return c.json({ error: 'Ghi chú quá dài.' }, 400);
  const spot = await c.env.DB.prepare('SELECT id FROM spots WHERE id = ? AND is_active = 1').bind(body.spotId).first();
  if (!spot) return c.json({ error: 'Không tìm thấy địa điểm.' }, 404);
  const ip = c.req.header('CF-Connecting-IP') || 'local';
  const quotaKey = `community:report:${ip}`;
  const stored = Number(await c.env.CACHE.get(quotaKey) || 0);
  if (!Number.isSafeInteger(stored) || stored < 0 || stored >= MAX_REPORTS_PER_24H) {
    return c.json({ error: 'Bạn đã gửi khá nhiều báo cáo hôm nay. Thử lại sau nhé.' }, 429);
  }
  const id = crypto.randomUUID();
  const note = typeof body.note === 'string' ? body.note.trim().replace(/[<>]/g, '').slice(0, 800) : '';
  const payload = JSON.stringify({ reason: body.reason, note });
  await c.env.DB.prepare(`INSERT INTO community_reports (id, spot_id, author_name, reported_at, notes)
    VALUES (?, ?, ?, ?, ?)`).bind(id, body.spotId, 'Ẩn danh', new Date().toISOString(), payload).run();
  await c.env.CACHE.put(quotaKey, String(stored + 1), { expirationTtl: 86400 });
  return c.json({ id, status: 'received' }, 201);
});

export default routes;
