import { expect, it } from 'vitest';
import { hasDetailText, shootTimeDisplay, spotDisplayTitle, spotKeyFromPath, spotMetaDescription, spotPublicPath, spotSharePayload } from './spotCopy';

it('shares a clean summary and a per-spot link, without the research description', () => {
  const payload = spotSharePayload({
    id: 'spot-1', slug: 'ho-hoan-kiem-ha-noi', name: 'Hồ Hoàn Kiếm', address: 'Hoàn Kiếm, Hà Nội',
  }, 'https://chupgibaygio.com');
  expect(payload.url).toBe('https://chupgibaygio.com/spot/ho-hoan-kiem-ha-noi');
  expect(payload.text).toBe('Hồ Hoàn Kiếm\nHoàn Kiếm, Hà Nội');
  expect(payload.text).not.toContain('ghi chú nội bộ');
  expect(spotMetaDescription({ name: 'Hồ Hoàn Kiếm', address: 'Hoàn Kiếm, Hà Nội' })).not.toContain('nguồn crawl');
});

it('reads a spot path and softens an unverified shoot time', () => {
  expect(spotKeyFromPath('/spot/ho-hoan-kiem-ha-noi')).toBe('ho-hoan-kiem-ha-noi');
  expect(spotKeyFromPath('/admin')).toBeNull();
  expect(spotPublicPath({ id: 'abc', slug: '' })).toBe('/spot/abc');
  expect(shootTimeDisplay('Chưa xác minh khung giờ chụp').tone).toBe('unknown');
  expect(shootTimeDisplay('Giờ chụp và mở cửa chưa xác nhận — liên hệ địa điểm').tone).toBe('unknown');
  expect(shootTimeDisplay('Sáng sớm hoặc chiều muộn')).toEqual({ tone: 'known', text: 'Sáng sớm hoặc chiều muộn' });
  expect(spotDisplayTitle({ name: 'Miami - Tống Duy Tân', seasonalTrend: { trendTitle: '17:00–18:30' } })).toBe('Miami - Tống Duy Tân');
  expect(spotDisplayTitle({ name: '  ', seasonalTrend: { trendTitle: 'DieuHouse' } })).toBe('DieuHouse');
  expect(hasDetailText('  ')).toBe(false);
  expect(hasDetailText('Mặt trời phía tây')).toBe(true);
});
