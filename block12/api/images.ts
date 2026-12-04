import sharp from 'sharp';
import { AppError } from './errors.js';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

function staticPng(data: Buffer) {
  for (let offset = PNG.length; offset + 12 <= data.length;) {
    const next = offset + 12 + data.readUInt32BE(offset);
    if (next > data.length) return false;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return false;
    if (type === 'IEND') return true;
    offset = next;
  }
  return false;
}

export async function convertImage(input: Buffer) {
  if (input.length > MAX_IMAGE_BYTES) throw new AppError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 10 MiB.');
  const png = input.subarray(0, PNG.length).equals(PNG);
  const jpeg = input.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  try {
    if ((!png && !jpeg) || (png && !staticPng(input))) throw new Error('Invalid image');
    const image = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'warning' });
    const info = await image.metadata();
    if (info.format !== (png ? 'png' : 'jpeg') || (info.pages ?? 1) !== 1 ||
        !info.width || !info.height || info.width * info.height > MAX_PIXELS) {
      throw new Error('Invalid image');
    }
    const result = await image.rotate().resize({
      width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true,
    }).webp().toBuffer({ resolveWithObject: true });
    return { data: result.data, width: result.info.width, height: result.info.height };
  } catch {
    throw new AppError(415, 'INVALID_IMAGE', 'Chọn ảnh JPEG hoặc PNG tĩnh, còn nguyên vẹn và tối đa 40 megapixel.');
  }
}
