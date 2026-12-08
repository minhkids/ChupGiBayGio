import { expect, it } from 'vitest';
import { coldShootTip, formatSunsetLabel } from './coldWeatherTip';

it('formats sunset and only speaks up when the air is cold', () => {
  expect(formatSunsetLabel('2026-12-08T17:21')).toBe('17:21');
  expect(coldShootTip(14, '2026-12-08T17:21')).toContain('vào quán');
  expect(coldShootTip(14, '2026-12-08T17:21')).toContain('17:21');
  expect(coldShootTip(18, '2026-12-08T17:21')).toContain('khoác thêm');
  expect(coldShootTip(24, '2026-12-08T17:21')).toBeNull();
});
