import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import cmsAdminRoutes from './cmsAdminRoutes';
import partnerRoutes from './partnerRoutes';
import communitySpots from './communitySpots';
import communityReports from './communityReports';
import { clampImageWidth, isBlockedImageHost, resizedImageResponse } from './imageDelivery';
import spotLocationSearch from './spotLocationSearch';
import cyclingRoute from './cyclingRoute';
import postcardRoutes from './postcardRoute';
import { getD1 } from './d1Client';

type Bindings = {
  DB: D1Database;
  R2_BUCKET: R2Bucket;
  CACHE: KVNamespace;
  ADMIN_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
  OPENAI_API_KEY?: string;
  // AI: Ai;
};

type Variables = {
  userId: string;
};

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.protocol === 'http:' && ['chupgibaygio.com', 'www.chupgibaygio.com'].includes(url.hostname.toLowerCase())) {
    url.protocol = 'https:';
    return c.redirect(url.toString(), 308);
  }
  await next();
});

type ServiceCategory = 'rental' | 'outfit' | 'photographer' | 'filmLab' | 'filmColor';
const SERVICE_CATEGORIES = new Set<ServiceCategory>(['rental', 'outfit', 'photographer', 'filmLab', 'filmColor']);
const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function fromBase64Url(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function signAdminToken(secret: string, expiresAt: number) {
  const payload = base64Url(encoder.encode(JSON.stringify({ exp: expiresAt })));
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return `${payload}.${base64Url(new Uint8Array(signature))}`;
}

async function isValidAdminToken(token: string, secret: string) {
  try {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return false;
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as { exp?: number };
    if (!claims.exp || claims.exp <= Math.floor(Date.now() / 1000)) return false;
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('HMAC', key, fromBase64Url(signature), encoder.encode(payload));
  } catch {
    return false;
  }
}

function normalizeService(body: Record<string, unknown>) {
  if (typeof body.category !== 'string' || !SERVICE_CATEGORIES.has(body.category as ServiceCategory)) return null;
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 160) return null;
  const { id: _id, ...data } = body;
  return { category: body.category, name: body.name.trim(), data };
}

function mapServiceRow(row: Record<string, unknown>) {
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(String(row.data || '{}')) as Record<string, unknown>; } catch { /* Ignore malformed legacy payload */ }
  return { ...data, id: row.id, category: row.category, name: row.name };
}

function parseJsonField<T>(value: string, fallback: T): T {
  try { return JSON.parse(value) as T; }
  catch { return fallback; }
}

// Global middleware
app.use('*', logger());
app.use('*', secureHeaders());
app.use('/api/*', cors({
  origin: ['https://chupgibaygio.com', 'https://www.chupgibaygio.com', 'https://chupgibaygio.pages.dev', 'https://*.chupgibaygio.pages.dev', 'http://localhost:5173', 'http://localhost:5174', 'http://localhost:5175', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174', 'http://127.0.0.1:5175'],
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  maxAge: 86400,
}));

// Health check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

// API Routes
app.route('/', spotLocationSearch);
app.route('/', cyclingRoute);
app.get('/api/place-categories', async (c) => {
  const { results } = await getD1(c.env).prepare('SELECT id, label, sort_order FROM place_categories ORDER BY sort_order ASC, label COLLATE NOCASE ASC').all();
  return c.json((results || []).map((value) => {
    const row = value as Record<string, unknown>;
    return { id: String(row.id), label: String(row.label), sortOrder: Number(row.sort_order) };
  }));
});

app.get('/api/spots', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM spots WHERE is_active = 1 ORDER BY created_at DESC'
  ).all();
  return c.json(results);
});

app.get('/api/spots/:id', async (c) => {
  const id = c.req.param('id');
  const spot = await c.env.DB.prepare('SELECT * FROM spots WHERE id = ? AND is_active = 1').bind(id).first();
  if (!spot) return c.json({ error: 'Not found' }, 404);
  return c.json(spot);
});

app.get('/api/spots/:id/posts', async (c) => {
  const id = c.req.param('id');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM inspiration_posts WHERE spot_id = ? ORDER BY created_at DESC'
  ).bind(id).all();
  return c.json(results);
});

app.get('/api/trend-articles', async (c) => {
  const { results } = await getD1(c.env).prepare('SELECT * FROM trend_articles WHERE is_published = 1 ORDER BY created_at DESC LIMIT 100').all();
  return c.json((results || []).map((value) => {
    const row = value as Record<string, unknown>;
    return {
      id: String(row.id), section: String(row.section), title: String(row.title || ''), content: String(row.content || ''),
      imageUrl: String(row.image_url || ''), location: String(row.location || ''), regionId: String(row.region_id || 'all'),
      sourceUrl: String(row.source_url || ''), isPublished: Number(row.is_published) === 1,
      createdAt: String(row.created_at || ''),
    };
  }));
});

// Image upload to R2
app.post('/api/upload', async (c) => {
  const formData = await c.req.formData();
  const candidate = formData.get('file');
  const spotId = String(formData.get('spotId') || 'community');
  if (!candidate || typeof candidate === 'string' || !('size' in candidate) || !('type' in candidate) || !('arrayBuffer' in candidate)) {
    return c.json({ error: 'Vui lòng chọn tệp ảnh.' }, 400);
  }
  const file = candidate as File;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(spotId)) return c.json({ error: 'Mã địa điểm không hợp lệ.' }, 400);
  if (file.size < 1 || file.size > 8 * 1024 * 1024) return c.json({ error: 'Ảnh phải nhỏ hơn hoặc bằng 8 MB.' }, 413);

  const extensions = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]);
  const extension = extensions.get(file.type);
  if (!extension) return c.json({ error: 'Chỉ hỗ trợ JPG, PNG hoặc WebP.' }, 415);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  if (!(extension === 'jpg' && jpeg || extension === 'png' && png || extension === 'webp' && webp)) {
    return c.json({ error: 'Nội dung tệp không khớp định dạng ảnh.' }, 415);
  }

  const key = `spots/${spotId}/${crypto.randomUUID()}.${extension}`;
  await c.env.R2_BUCKET.put(key, bytes, {
    httpMetadata: { contentType: file.type },
    customMetadata: { spotId, originalName: file.name.slice(0, 160) },
  });

  const imageName = key.split('/').at(-1)!;
  const publicUrl = new URL(`/api/spot-images/${spotId}/${imageName}`, c.req.url).toString();
  return c.json({ url: publicUrl, key });
});

app.get('/api/spot-images/:spotId/:imageName', async (c) => {
  const spotId = c.req.param('spotId');
  const imageName = c.req.param('imageName');
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(spotId) || !/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(imageName)) {
    return c.json({ error: 'Đường dẫn ảnh không hợp lệ.' }, 400);
  }

  const object = await c.env.R2_BUCKET.get(`spots/${spotId}/${imageName}`);
  if (!object) return c.json({ error: 'Không tìm thấy ảnh.' }, 404);
  return serveStoredImage(c.req.url, c.req.query('w'), object);
});

app.get('/api/admin-images/:entity/:imageName', async (c) => {
  const entity = c.req.param('entity');
  const imageName = c.req.param('imageName');
  if (!['spots', 'outfits', 'photographers', 'films', 'trendArticles'].includes(entity)
    || !/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(imageName)) return c.json({ error: 'Đường dẫn ảnh không hợp lệ.' }, 400);
  const object = await c.env.R2_BUCKET.get(`admin/${entity}/${imageName}`);
  if (!object) return c.json({ error: 'Không tìm thấy ảnh.' }, 404);
  return serveStoredImage(c.req.url, c.req.query('w'), object);
});

app.get('/api/media', async (c) => {
  const src = c.req.query('src') || '';
  const width = clampImageWidth(c.req.query('w'));
  let target: URL;
  try { target = new URL(src); }
  catch { return c.json({ error: 'Ảnh không hợp lệ.' }, 400); }
  if (target.protocol !== 'https:' || target.username || target.password || isBlockedImageHost(target.hostname)) {
    return c.json({ error: 'Ảnh không hợp lệ.' }, 400);
  }
  const known = await c.env.DB.prepare('SELECT id FROM spots WHERE cover_image_url = ? OR instr(gallery_urls, ?) > 0 LIMIT 1')
    .bind(target.toString(), target.toString()).first();
  if (!known) return c.json({ error: 'Không tìm thấy ảnh.' }, 404);
  try {
    const upstream = await fetch(target.toString(), width
      ? { cf: { image: { width, quality: 70, fit: 'scale-down', format: 'auto' } } } as RequestInit
      : undefined);
    const type = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !type.startsWith('image/')) return c.redirect(target.toString(), 302);
    const headers = new Headers();
    headers.set('Content-Type', type.split(';')[0]);
    headers.set('Cache-Control', 'public, max-age=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return c.redirect(target.toString(), 302);
  }
});

async function serveStoredImage(requestUrl: string, widthValue: string | undefined, object: R2ObjectBody): Promise<Response> {
  const original = new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  return resizedImageResponse(requestUrl, clampImageWidth(widthValue), original);
}

// Search spots
app.get('/api/search', async (c) => {
  const q = c.req.query('q') || '';
  const region = c.req.query('region');
  const month = c.req.query('month');

  let sql = 'SELECT * FROM spots WHERE is_active = 1';
  const params: (string | number)[] = [];

  if (q) {
    sql += ' AND (name LIKE ? OR address LIKE ? OR description LIKE ?)';
    const term = `%${q}%`;
    params.push(term, term, term);
  }
  if (region) {
    sql += ' AND region_id = ?';
    params.push(region);
  }
  if (month) {
    sql += ' AND start_month <= ? AND end_month >= ?';
    params.push(month, month);
  }

  sql += ' ORDER BY trend_score DESC LIMIT 20';
  const { results } = await c.env.DB.prepare(sql).bind(...params).all();
  return c.json(results);
});

// ============================================================================
// VISUAL OUTFIT TAP-TO-SHOP API ENDPOINTS
// ============================================================================

// 1. Get outfit hotspots and shopping links for a specific post
app.get('/api/posts/:id/outfit', async (c) => {
  const postId = c.req.param('id');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM post_outfits WHERE post_id = ? ORDER BY created_at ASC'
  ).bind(postId).all();

  // Parse JSON fields
  const formatted = (results || []).map((row: any) => ({
    id: row.id,
    postId: row.post_id,
    spotId: row.spot_id,
    imageUrl: row.image_url,
    itemName: row.item_name,
    category: row.category,
    color: row.color,
    style: row.style,
    xPercent: row.x_percent,
    yPercent: row.y_percent,
    searchQuery: row.search_query,
    priceEstimate: row.price_estimate,
    shopeeUrl: row.shopee_url,
    tiktokUrl: row.tiktok_url,
    similarItems: row.similar_items ? JSON.parse(row.similar_items) : [],
    aiNotes: row.ai_notes,
    createdAt: row.created_at,
  }));

  return c.json({
    postId,
    count: formatted.length,
    outfits: formatted,
  });
});

// 2. Get all outfits associated with a photo spot
app.get('/api/spots/:id/outfits', async (c) => {
  const spotId = c.req.param('id');
  const [legacyRows, adminRows] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM post_outfits WHERE spot_id = ? ORDER BY created_at DESC LIMIT 30').bind(spotId).all(),
    getD1(c.env).prepare('SELECT * FROM outfits WHERE spot_id = ? ORDER BY created_at DESC LIMIT 30').bind(spotId).all()
  ]);

  const formatted = (legacyRows.results || []).map((row: any) => ({
    id: row.id,
    postId: row.post_id,
    spotId: row.spot_id,
    imageUrl: row.image_url,
    itemName: row.item_name,
    category: row.category,
    color: row.color,
    style: row.style,
    xPercent: row.x_percent,
    yPercent: row.y_percent,
    searchQuery: row.search_query,
    priceEstimate: row.price_estimate,
    shopeeUrl: row.shopee_url,
    tiktokUrl: row.tiktok_url,
    similarItems: row.similar_items ? JSON.parse(row.similar_items) : [],
    aiNotes: row.ai_notes,
  }));

  const adminFormatted = (adminRows.results || []).flatMap((value) => {
    const row = value as Record<string, unknown>;
    const hotspots = parseJsonField<unknown[]>(String(row.hotspots || '[]'), []);
    const pins = hotspots.length ? hotspots as Record<string, unknown>[] : [{}];
    return pins.map((pin, index) => ({
      id: `${String(row.id)}-${index}`, postId: '', spotId: String(row.spot_id), imageUrl: String(row.image_url || ''), itemName: String(row.name || ''),
      category: 'SET', color: '', style: String(row.material || ''), xPercent: Number(pin.xPercent ?? pin.x) || 50, yPercent: Number(pin.yPercent ?? pin.y) || 50,
      searchQuery: String(row.name || ''), priceEstimate: String(row.estimated_price || ''), shopeeUrl: String(row.shopee_url || ''),
      tiktokUrl: String(row.tiktok_url || ''), similarItems: [], aiNotes: String(row.description || '')
    }));
  });

  return c.json({ spotId, count: formatted.length + adminFormatted.length, outfits: [...formatted, ...adminFormatted] });
});

// 3. Save extracted outfit hotspots (called by OpenRouter Crawler Worker)
app.post('/api/posts/:id/outfit', async (c) => {
  const postId = c.req.param('id');
  const body = await c.req.json();
  const id = body.id || `outfit-${crypto.randomUUID()}`;

  await c.env.DB.prepare(`
    INSERT INTO post_outfits (
      id, post_id, spot_id, image_url, item_name, category, color, style,
      x_percent, y_percent, search_query, price_estimate, shopee_url,
      tiktok_url, similar_items, ai_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    postId,
    body.spotId || null,
    body.imageUrl,
    body.itemName,
    body.category,
    body.color || null,
    body.style || null,
    body.xPercent,
    body.yPercent,
    body.searchQuery,
    body.priceEstimate || null,
    body.shopeeUrl,
    body.tiktokUrl,
    body.similarItems ? JSON.stringify(body.similarItems) : '[]',
    body.aiNotes || null
  ).run();

  return c.json({ success: true, id }, 201);
});

// Public directory data for the Services Hub
app.get('/api/services', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, category, name, data FROM service_listings WHERE is_active = 1 ORDER BY created_at DESC'
  ).all();
  const legacy = (results || []).map((row) => mapServiceRow(row as Record<string, unknown>));
  const db = getD1(c.env);
  const [rentalRows, outfitRows, photographerRows, packageRows, filmRows, labRows, shopRows] = await Promise.all([
    db.prepare('SELECT * FROM rental_shops ORDER BY created_at DESC').all(),
    db.prepare('SELECT * FROM outfits ORDER BY created_at DESC').all(),
    db.prepare("SELECT * FROM photographers WHERE status = 'published' ORDER BY created_at DESC").all(),
    db.prepare('SELECT * FROM photographer_packages ORDER BY rowid').all(),
    db.prepare('SELECT * FROM film_rolls ORDER BY created_at DESC').all(),
    db.prepare("SELECT * FROM film_labs WHERE status = 'published' ORDER BY created_at DESC").all(),
    db.prepare("SELECT * FROM film_shops WHERE status = 'published' ORDER BY created_at DESC").all()
  ]);
  const rows = (value: unknown) => Array.isArray(value) ? value as Record<string, unknown>[] : [];
  const packages = rows(packageRows.results);
  const mapFields = (row: Record<string, unknown>, keys: Record<string, string>) => Object.fromEntries(Object.entries(keys).map(([key, column]) => [key, row[column]]));
  const catalogs = [
    ...rows(rentalRows.results).filter((row) => !row.status || row.status === 'published').map((row) => {
      const photos = parseJsonField(String(row.sample_photos || '[]'), []) as string[];
      const styles = parseJsonField(String(row.styles || '[]'), []) as string[];
      const priceMin = Number(row.price_min) || 0;
      const priceMax = Number(row.price_max) || 0;
      const ward = String(row.ward || '');
      const district = String(row.district || '');
      const area = [ward, district, ward || district ? 'Hà Nội' : ''].filter(Boolean).join(', ');
      const storedPrice = String(row.daily_price || '');
      const price = storedPrice || (priceMin > 0 && priceMax > 0 ? `${priceMin.toLocaleString('vi-VN')}đ – ${priceMax.toLocaleString('vi-VN')}đ` : priceMin > 0 ? `Từ ${priceMin.toLocaleString('vi-VN')}đ` : '');
      return {
        ...mapFields(row, { phone: 'hotline', description: 'description' }),
        id: row.id, name: row.name, category: 'rental',
        address: String(row.address || '') || area, ward, district, price,
        link: String(row.fanpage_url || row.facebook_url || ''),
        secondaryLink: String(row.instagram_url || ''),
        threadsUrl: String(row.threads_url || ''),
        facebookUrl: String(row.facebook_url || ''),
        instagramUrl: String(row.instagram_url || ''),
        contactName: String(row.contact_name || ''),
        tags: styles,
        imageUrl: String(row.image_url || photos[0] || ''),
        portfolioPhotos: photos,
      };
    }),
    ...rows(outfitRows.results).map((row) => ({ ...mapFields(row, { description: 'description', price: 'estimated_price', imageUrl: 'image_url', link: 'shopee_url', secondaryLink: 'tiktok_url', material: 'material' }), id: row.id, name: row.name, category: 'outfit', hotspots: parseJsonField(String(row.hotspots || '[]'), []) })),
    ...rows(photographerRows.results).map((row) => {
      const photographerPackages = packages.filter((pkg) => pkg.photographer_id === row.id);
      const startingPackage = photographerPackages.reduce<Record<string, unknown> | undefined>((lowest, pkg) => !lowest || Number(pkg.price) < Number(lowest.price) ? pkg : lowest, undefined);
      return { ...mapFields(row, { description: 'bio', imageUrl: 'avatar_url', phone: 'phone', link: 'instagram', gearBody: 'gear_body', gearLens: 'gear_lens' }), id: row.id, name: row.name, category: 'photographer', price: startingPackage?.price ? String(startingPackage.price) : '', tags: parseJsonField(String(row.styles || '[]'), []), shootSpots: parseJsonField(String(row.preferred_spots || '[]'), []), portfolioPhotos: parseJsonField(String(row.portfolio_photos || '[]'), []), packages: photographerPackages.map((pkg) => ({ id: pkg.id, name: pkg.name, price: pkg.price, duration: pkg.duration, deliveredPhotos: pkg.delivered_photos, deliveredPhotosText: pkg.delivered_photos_text })) };
    }),
    ...rows(filmRows.results).map((row) => ({ ...mapFields(row, { iso: 'iso', recommendedTime: 'tone', filmImageUrl: 'package_image_url', imageUrl: 'sample_image_url' }), id: row.id, name: row.name, category: 'filmColor', tags: parseJsonField(String(row.suitable_seasons || '[]'), []) })),
    ...[
      ...rows(labRows.results).map(row => ({ ...row, category: 'filmLab' })),
      ...rows(shopRows.results).map(row => ({ ...row, category: 'filmShop' })),
    ].map((row: Record<string, unknown>) => {
      const minRollPrice = Number(row.min_roll_price) || 0;
      const maxRollPrice = Number(row.max_roll_price) || 0;
      const price = minRollPrice > 0 && maxRollPrice > 0
        ? `${minRollPrice.toLocaleString('vi-VN')}đ – ${maxRollPrice.toLocaleString('vi-VN')}đ/cuộn`
        : minRollPrice > 0 ? `Từ ${minRollPrice.toLocaleString('vi-VN')}đ/cuộn` : '';
      const ward = String(row.ward || '');
      const district = String(row.district || '');
      const area = [ward, district, 'Hà Nội'].filter(Boolean).join(', ');
      const locations = parseJsonField(String(row.locations || '[]'), []);
      return {
        ...mapFields(row, { slogan: 'slogan', phone: 'hotline', openingHours: 'opening_hours', fastService: 'fast_2h', link: 'fanpage_url', imageUrl: 'image_url', productImageUrl: 'product_image_url', cheapestRollName: 'cheapest_roll_name', minRollPrice: 'min_roll_price', maxRollPrice: 'max_roll_price', lat: 'lat', lng: 'lng' }),
        expressDelivery2h: Boolean(row.express_delivery_2h),
        address: area, ward, district,
        locations: locations.length ? locations : [{ ward, district, openingHours: String(row.opening_hours || '') }],
        id: row.id, name: row.name, category: row.category, price, filmStocks: parseJsonField(String(row.in_stock_films || '[]'), []), services: parseJsonField(String(row.services || '[]'), [])
      };
    })
  ];
  return c.json([...catalogs, ...legacy]);
});

app.get('/api/films', async (c) => {
  const { results } = await getD1(c.env).prepare('SELECT * FROM film_rolls ORDER BY created_at DESC').all();
  return c.json(results || []);
});

for (const [path, table] of [['/api/labs', 'film_labs'], ['/api/film-shops', 'film_shops']] as const) {
  app.get(path, async (c) => {
    const { results } = await getD1(c.env).prepare(`SELECT * FROM ${table} WHERE status = 'published' ORDER BY created_at DESC`).all();
    return c.json((results || []).map((value) => {
      const row = value as Record<string, unknown>;
      const ward = String(row.ward || '');
      const district = String(row.district || '');
      const locations = parseJsonField(String(row.locations || '[]'), []);
      return { ...row, expressDelivery2h: Boolean(row.express_delivery_2h), ward, address: [ward, district, 'Hà Nội'].filter(Boolean).join(', '), locations: locations.length ? locations : [{ ward, district, openingHours: String(row.opening_hours || '') }] };
    }));
  });
}

app.get('/api/outfits', async (c) => {
  const { results } = await getD1(c.env).prepare('SELECT * FROM outfits ORDER BY created_at DESC').all();
  return c.json((results || []).map((row) => {
    const item = row as Record<string, unknown>;
    return { ...item, imageUrl: item.image_url, estimatedPrice: item.estimated_price, shopeeUrl: item.shopee_url, tiktokUrl: item.tiktok_url, hotspots: parseJsonField(String(item.hotspots || '[]'), []) };
  }));
});

app.get('/api/photographers', async (c) => {
  const [people, packageRows] = await Promise.all([
    getD1(c.env).prepare("SELECT * FROM photographers WHERE status = 'published' ORDER BY created_at DESC").all(),
    getD1(c.env).prepare('SELECT * FROM photographer_packages ORDER BY rowid').all()
  ]);
  const packages = (packageRows.results || []) as Record<string, unknown>[];
  return c.json((people.results || []).map((row) => {
    const person = row as Record<string, unknown>;
    const publicPerson = { ...person };
    delete publicPerson.address;
    delete publicPerson.district;
    return { ...publicPerson, avatarUrl: person.avatar_url, gearBody: person.gear_body, gearLens: person.gear_lens,
      styles: parseJsonField(String(person.styles || '[]'), []), portfolioPhotos: parseJsonField(String(person.portfolio_photos || '[]'), []),
      packages: packages.filter((item) => item.photographer_id === person.id) };
  }));
});

app.get('/api/rental-shops', async (c) => {
  const { results } = await getD1(c.env).prepare('SELECT * FROM rental_shops ORDER BY created_at DESC').all();
  return c.json((results || []).filter((row) => {
    const status = (row as Record<string, unknown>).status;
    return !status || status === 'published';
  }));
});

// Admin login. Secrets must be configured with `wrangler secret put`.
app.post('/api/admin/login', async (c) => {
  const { ADMIN_PASSWORD, ADMIN_SESSION_SECRET } = c.env;
  if (!ADMIN_PASSWORD || !ADMIN_SESSION_SECRET) return c.json({ error: 'Quản trị chưa được cấu hình trên máy chủ.' }, 503);
  const cache = c.env.CACHE;
  const ip = c.req.header('CF-Connecting-IP') || 'unknown';
  const ipDigest = await crypto.subtle.digest('SHA-256', encoder.encode(ip));
  const rateKey = `admin-login:${Array.from(new Uint8Array(ipDigest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
  const failedAttempts = cache ? Number(await cache.get(rateKey)) || 0 : 0;
  if (failedAttempts >= 5) return c.json({ error: 'Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau 15 phút.' }, 429, { 'Retry-After': '900' });
  const body = await c.req.json().catch(() => ({})) as { password?: unknown };
  if (typeof body.password !== 'string' || body.password.length > 256) return c.json({ error: 'Mật khẩu không hợp lệ.' }, 400);
  const providedHash = await crypto.subtle.digest('SHA-256', encoder.encode(body.password));
  const expectedHash = await crypto.subtle.digest('SHA-256', encoder.encode(ADMIN_PASSWORD));
  const provided = new Uint8Array(providedHash);
  const expected = new Uint8Array(expectedHash);
  let mismatch = 0;
  for (let i = 0; i < provided.length; i++) mismatch |= provided[i] ^ expected[i];
  if (mismatch !== 0) {
    if (cache) await cache.put(rateKey, String(failedAttempts + 1), { expirationTtl: 15 * 60 });
    return c.json({ error: 'Mật khẩu không đúng.' }, 401);
  }
  if (cache && failedAttempts) await cache.delete(rateKey);
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 8;
  return c.json({ token: await signAdminToken(ADMIN_SESSION_SECRET, expiresAt), expiresAt });
});

async function requireAdmin(c: Context<{ Bindings: Bindings; Variables: Variables }>) {
  const secret = c.env.ADMIN_SESSION_SECRET;
  const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');
  return Boolean(secret && token && await isValidAdminToken(token, secret));
}

app.use('/api/admin/services', async (c, next) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Cần đăng nhập quản trị.' }, 401);
  await next();
});
app.use('/api/admin/services/*', async (c, next) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Cần đăng nhập quản trị.' }, 401);
  await next();
});

app.get('/api/admin/services', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, category, name, data FROM service_listings ORDER BY category, created_at DESC'
  ).all();
  return c.json((results || []).map((row) => mapServiceRow(row as Record<string, unknown>)));
});

app.post('/api/admin/services', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Dữ liệu không hợp lệ.' }, 400);
  const service = normalizeService(body);
  if (!service) return c.json({ error: 'Vui lòng chọn mục hợp lệ và nhập tên.' }, 400);
  const id = crypto.randomUUID();
  const { category, name, data } = service;
  await c.env.DB.prepare('INSERT INTO service_listings (id, category, name, data) VALUES (?, ?, ?, ?)')
    .bind(id, category, name, JSON.stringify(data)).run();
  return c.json({ ...data, id, category, name }, 201);
});

app.put('/api/admin/services/:id', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Dữ liệu không hợp lệ.' }, 400);
  const service = normalizeService(body);
  if (!service) return c.json({ error: 'Vui lòng chọn mục hợp lệ và nhập tên.' }, 400);
  const { category, name, data } = service;
  const result = await c.env.DB.prepare('UPDATE service_listings SET category = ?, name = ?, data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .bind(category, name, JSON.stringify(data), c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'Không tìm thấy mục dịch vụ.' }, 404);
  return c.json({ ...data, id: c.req.param('id'), category, name });
});

app.delete('/api/admin/services/:id', async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM service_listings WHERE id = ?').bind(c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'Không tìm thấy mục dịch vụ.' }, 404);
  return c.json({ success: true });
});

app.route('/', postcardRoutes);
app.route('/', communitySpots);
app.route('/', communityReports);
app.route('/', partnerRoutes);
app.route('/', cmsAdminRoutes);

app.notFound((c) => c.json({ error: 'Not Found' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Internal Server Error' }, 500);
});

export default app;