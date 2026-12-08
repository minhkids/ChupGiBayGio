export function formatSunsetLabel(value: string | null | undefined): string {
  if (!value) return '';
  const match = value.match(/T(\d{2}:\d{2})/) || value.match(/\b(\d{1,2}:\d{2})\b/);
  if (!match) return '';
  const [hour, minute] = match[1].split(':');
  return `${hour.padStart(2, '0')}:${minute}`;
}

/**
 * A short field note for cold Hanoi days. Stays quiet once the air is mild.
 * 20°C is the cutoff: December mornings in the city usually sit under that.
 */
export function coldShootTip(temperature: number, sunset?: string | null): string | null {
  if (!Number.isFinite(temperature) || temperature > 20) return null;
  const clock = formatSunsetLabel(sunset);
  const place = temperature <= 15
    ? 'Trời lạnh, ra ngoài chụp một lúc rồi vào quán ngồi cũng được.'
    : 'Ngoài trời vẫn ổn, khoác thêm một lớp cho đỡ lạnh.';
  const lights = clock
    ? `Đèn phố thường bật khoảng 15 phút sau hoàng hôn, tầm ${clock}.`
    : 'Đèn phố thường bật khoảng 15 phút sau hoàng hôn.';
  return `${place} ${lights}`;
}
