import { expect, it, vi } from 'vitest';
import { clampImageWidth, isBlockedImageHost, resizedImageResponse } from './imageDelivery';

it('accepts a display width and refuses private image hosts', () => {
  expect(clampImageWidth('720')).toBe(720);
  expect(clampImageWidth('12')).toBeNull();
  expect(clampImageWidth('nope')).toBeNull();
  expect(isBlockedImageHost('127.0.0.1')).toBe(true);
  expect(isBlockedImageHost('10.0.0.8')).toBe(true);
  expect(isBlockedImageHost('hoangthanhthanglong.com')).toBe(false);
});

it('returns the resized body only when Cloudflare reports a successful transform', async () => {
  const original = new Response('original', { headers: { 'Content-Type': 'image/jpeg' } });
  const fetchImage = vi.fn(async () => new Response('small', { headers: { 'Content-Type': 'image/webp', 'cf-resized': 'internal=ok' } }));
  const resized = await resizedImageResponse('https://chupgibaygio.com/api/spot-images/a/b.jpg?w=720', 720, original, fetchImage);
  expect(await resized.text()).toBe('small');
  expect(resized.headers.get('content-type')).toBe('image/webp');

  const failed = vi.fn(async () => new Response('nope', { headers: { 'Content-Type': 'image/jpeg', 'cf-resized': 'err=9402' } }));
  const fallback = await resizedImageResponse('https://chupgibaygio.com/api/spot-images/a/b.jpg?w=720', 720, new Response('original', { headers: { 'Content-Type': 'image/jpeg' } }), failed);
  expect(await fallback.text()).toBe('original');
});
