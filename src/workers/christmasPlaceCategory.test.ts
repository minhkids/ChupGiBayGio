import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const schema = readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8');
const addChristmasMigration = readFileSync(new URL('../../migrations/0021_christmas_place_category.sql', import.meta.url), 'utf8');
const removeChristmasMigration = readFileSync(new URL('../../migrations/0023_remove_christmas_spots_and_labels.sql', import.meta.url), 'utf8');

describe('remove Giáng Sinh spots and labels migration', () => {
  it('deletes the CHRISTMAS place category, soft-hides Christmas spots, strips CHRISTMAS tags, and avoids pending-queue re-entry', () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(schema);
      const insert = db.prepare(`INSERT INTO spots (id, region_id, name, slug, address, lat, lng, best_time_of_day, best_time_description, cost_type, cover_image_url, description, seasonal_trend)
        VALUES (?, 'hanoi', ?, ?, 'Hà Nội', 21, 105, 'evening', '', 'FREE', '/pending.svg', '', ?)`);
      insert.run('cafe-xmas', 'Si Mê Cafe & Tea', 'si-me', JSON.stringify({ conceptTags: ['CHRISTMAS', 'VINTAGE'], placeCategories: ['CAFE'], trendTitle: 'Noel' }));
      insert.run('tag-only', 'Mood kafe', 'mood', JSON.stringify({ conceptTags: ['CHRISTMAS'], status: 'PEAK' }));
      insert.run('cat-only', 'Là Sol', 'la-sol', JSON.stringify({ conceptTags: [], placeCategories: ['CAFE', 'CHRISTMAS'] }));
      insert.run('community-xmas', 'Miami - Tống Duy Tân', 'community-4ef94bf1-d79e-4542-9554-c878351db33e', JSON.stringify({ conceptTags: ['CHRISTMAS'], placeCategories: ['CAFE'], status: 'ACTIVE' }));
      insert.run('vintage', 'Phố cổ', 'pho-co', JSON.stringify({ conceptTags: ['VINTAGE'], placeCategories: ['VINTAGE'] }));
      insert.run('invalid', 'Bad', 'bad', 'not-json');

      db.exec(addChristmasMigration);
      expect(db.prepare('SELECT id FROM place_categories WHERE id = ?').get('CHRISTMAS')).toEqual({ id: 'CHRISTMAS' });

      db.exec(removeChristmasMigration);
      db.exec(removeChristmasMigration);

      expect(db.prepare('SELECT id FROM place_categories WHERE id = ?').get('CHRISTMAS')).toBeUndefined();

      const row = (id: string) => db.prepare('SELECT id, slug, is_active, seasonal_trend FROM spots WHERE id = ?').get(id) as {
        id: string; slug: string; is_active: number; seasonal_trend: string;
      };

      expect(row('cafe-xmas').is_active).toBe(0);
      expect(JSON.parse(row('cafe-xmas').seasonal_trend)).toMatchObject({ conceptTags: ['VINTAGE'], placeCategories: ['CAFE'], trendTitle: 'Noel' });

      expect(row('tag-only').is_active).toBe(0);
      expect(JSON.parse(row('tag-only').seasonal_trend)).toMatchObject({ conceptTags: [], placeCategories: [], status: 'PEAK' });

      expect(row('cat-only').is_active).toBe(0);
      expect(JSON.parse(row('cat-only').seasonal_trend)).toMatchObject({ conceptTags: [], placeCategories: ['CAFE'] });

      expect(row('community-xmas').is_active).toBe(0);
      expect(row('community-xmas').slug).toBe('archived-4ef94bf1-d79e-4542-9554-c878351db33e');
      expect(row('community-xmas').slug.startsWith('community-')).toBe(false);
      expect(JSON.parse(row('community-xmas').seasonal_trend)).toMatchObject({ conceptTags: [], placeCategories: ['CAFE'], status: 'ACTIVE' });

      expect(row('vintage').is_active).toBe(1);
      expect(JSON.parse(row('vintage').seasonal_trend)).toMatchObject({ conceptTags: ['VINTAGE'], placeCategories: ['VINTAGE'] });

      expect(row('invalid').is_active).toBe(1);
      expect(row('invalid').seasonal_trend).toBe('not-json');

      // Re-enabling a previously hidden spot in admin stays active on subsequent deploys.
      db.prepare('UPDATE spots SET is_active = 1 WHERE id = ?').run('cafe-xmas');
      db.exec(removeChristmasMigration);
      expect(row('cafe-xmas').is_active).toBe(1);
    } finally {
      db.close();
    }
  });
});
