// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { featuredMapAccessorySet, MAP_ACCESSORY_SHOPEE_URLS } from './mapAccessoryProducts';

describe('mapAccessoryProducts', () => {
  it('lists the four Shopee accessory products with local images', () => {
    expect(featuredMapAccessorySet).toHaveLength(4);
    for (const item of featuredMapAccessorySet) {
      expect(item.productImageUrl).toMatch(/^\/accessories\/.+\.webp$/);
      expect(item.shopeeUrl).toMatch(/^https:\/\/shopee\.vn\/product\//);
      expect(item.linkUrl).toBeUndefined();
    }
    expect(MAP_ACCESSORY_SHOPEE_URLS.tuiDeoCheoGon).toContain('40531859824');
  });
});
