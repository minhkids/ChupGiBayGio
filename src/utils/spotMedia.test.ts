import { expect, it } from 'vitest';
import { spotImageSrc } from './spotMedia';

it('asks our image routes and hotlinked covers for a smaller size', () => {
  expect(spotImageSrc('https://chupgibaygio.com/api/spot-images/spot-1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg', 720))
    .toBe('/api/spot-images/spot-1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg?w=720');
  expect(spotImageSrc('https://hoangthanhthanglong.com/store/uploads/ho-guom.jpg', 480))
    .toBe('/api/media?src=https%3A%2F%2Fhoangthanhthanglong.com%2Fstore%2Fuploads%2Fho-guom.jpg&w=480');
  expect(spotImageSrc('/spot-image-pending.svg', 720)).toBe('/spot-image-pending.svg');
  expect(spotImageSrc('/facebook_media/post_0_0.jpg', 720)).toBe('/facebook_media/post_0_0.jpg');
});
