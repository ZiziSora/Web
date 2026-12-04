import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { cleanHtml, hasText, isHttpUrl } from '../shared/content.js';
import { convertImage, MAX_IMAGE_BYTES } from '../api/images.js';

test('sanitizes HTML and keeps only absolute HTTP(S) links', () => {
  const dirty = '<p style="color:red" onclick="bad()">Hi <strong>World</strong><script>bad()</script><a href="//host">x</a><a href="https://example.com" target="_blank">ok</a><a href="javascript:bad()">y</a><a href="https:relative">z</a></p><img src=x>';
  assert.equal(cleanHtml(dirty), '<p>Hi <strong>World</strong><a>x</a><a href="https://example.com">ok</a><a>y</a><a>z</a></p>');
  assert.equal(isHttpUrl('https:///example.com'), false);
  assert.equal(hasText(cleanHtml('<p>&nbsp;<br>​</p>')), false);
  assert.equal(hasText(cleanHtml('<p>&amp;</p>')), true);
});

test('converts PNG and JPEG to bounded WebP with metadata stripped', async () => {
  const source = sharp({ create: { width: 1800, height: 900, channels: 3, background: '#eda528' } });
  for (const format of ['png', 'jpeg'] as const) {
    const original = await source.clone().toFormat(format).withMetadata().toBuffer();
    const converted = await convertImage(original);
    const info = await sharp(converted.data).metadata();
    assert.deepEqual([info.format, info.width, info.height, info.exif], ['webp', 1600, 800, undefined]);
  }
});

test('rejects fake, truncated, animated, oversize and over-dimension images', async () => {
  const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toBuffer();
  const animation = Buffer.concat([png.subarray(0, 33), Buffer.from('000000086163544c0000000200000000f38d9370', 'hex'), png.subarray(33)]);
  const huge = await sharp({ create: { width: 8000, height: 5001, channels: 3, background: '#000' } }).png().toBuffer();
  for (const value of [Buffer.from('not an image'), png.subarray(0, 50), animation, Buffer.alloc(MAX_IMAGE_BYTES + 1), huge]) {
    await assert.rejects(convertImage(value));
  }
});
