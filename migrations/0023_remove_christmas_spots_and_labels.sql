-- Remove seasonal Christmas ("Giáng Sinh") place category and soft-hide Christmas-tagged spots.
-- Also strips CHRISTMAS from seasonal_trend JSON arrays so re-runs are idempotent and
-- re-enabled spots are not hidden again, and renames community-* slugs so archived spots
-- do not reappear in the admin pending-review queue.
DELETE FROM place_categories WHERE id = 'CHRISTMAS';

UPDATE spots
SET
  is_active = 0,
  slug = CASE
    WHEN slug LIKE 'community-%' THEN 'archived-' || substr(slug, 11)
    ELSE slug
  END,
  seasonal_trend = json_set(
    seasonal_trend,
    '$.conceptTags',
    CASE
      WHEN json_type(seasonal_trend, '$.conceptTags') = 'array'
      THEN json(COALESCE(
        (
          SELECT json_group_array(value)
          FROM json_each(json_extract(seasonal_trend, '$.conceptTags'))
          WHERE value != 'CHRISTMAS'
        ),
        '[]'
      ))
      ELSE json('[]')
    END,
    '$.placeCategories',
    CASE
      WHEN json_type(seasonal_trend, '$.placeCategories') = 'array'
      THEN json(COALESCE(
        (
          SELECT json_group_array(value)
          FROM json_each(json_extract(seasonal_trend, '$.placeCategories'))
          WHERE value != 'CHRISTMAS'
        ),
        '[]'
      ))
      ELSE json('[]')
    END
  )
WHERE json_valid(seasonal_trend)
  AND (
    (
      json_type(seasonal_trend, '$.conceptTags') = 'array'
      AND EXISTS (
        SELECT 1
        FROM json_each(json_extract(seasonal_trend, '$.conceptTags'))
        WHERE value = 'CHRISTMAS'
      )
    )
    OR (
      json_type(seasonal_trend, '$.placeCategories') = 'array'
      AND EXISTS (
        SELECT 1
        FROM json_each(json_extract(seasonal_trend, '$.placeCategories'))
        WHERE value = 'CHRISTMAS'
      )
    )
  );
