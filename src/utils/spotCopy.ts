/** The place name is the card title. An older trend label is only a fallback when the name is blank. */
export function spotDisplayTitle(spot: { name?: string | null; seasonalTrend?: { trendTitle?: string | null } | null }): string {
  const name = spot.name?.trim();
  if (name) return name;
  return spot.seasonalTrend?.trendTitle?.trim() || '';
}

export function spotKeyFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/spot\/([^/]+)\/?$/);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); }
  catch { return match[1]; }
}

export function spotPublicPath(spot: { id: string; slug?: string | null }): string {
  const key = spot.slug?.trim() || spot.id;
  return `/spot/${encodeURIComponent(key)}`;
}

export function hasDetailText(value: string | null | undefined): boolean {
  return Boolean(value && value.trim());
}

/** Unverified shoot-time placeholders should not read like a confirmed golden hour. */
export function shootTimeDisplay(value: string | null | undefined): { tone: 'known' | 'unknown'; text: string } {
  const text = (value || '').trim();
  if (!text || /chưa xác minh|chưa xác nhận|chưa kiểm/i.test(text)) {
    return { tone: 'unknown', text: 'Khung giờ chụp chưa được kiểm lại. Hỏi địa điểm trước khi sắp lịch.' };
  }
  return { tone: 'known', text };
}

export function spotMetaDescription(spot: { name: string; address?: string | null }): string {
  const address = spot.address?.trim();
  return address
    ? `${spot.name} — ${address}. Điểm chụp trên bản đồ Chụp Gì Bây Giờ.`
    : `${spot.name}. Điểm chụp trên bản đồ Chụp Gì Bây Giờ.`;
}

/** Share name, address, and the spot link. The long description can contain research notes. */
export function spotSharePayload(spot: { id: string; slug?: string | null; name: string; address?: string | null }, origin: string) {
  const url = `${origin.replace(/\/$/, '')}${spotPublicPath(spot)}`;
  const text = [spot.name, spot.address?.trim()].filter(Boolean).join('\n');
  return { title: `${spot.name} — Chụp Gì Bây Giờ`, text, url };
}
