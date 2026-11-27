import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { AppError } from './domain.js';
sharp.cache(false);
sharp.concurrency(1);

// The queue rejects excess work rather than accumulating decoded images indefinitely.
export class ImageProcessor {
  private tail: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  constructor(private maxPixels: number, private widths: number[]) {}
  async process(buffer: Buffer) {
    if (this.waiting >= 10) throw new AppError(503, 'IMAGE_BUSY', 'Máy chủ đang xử lý nhiều ảnh. Vui lòng thử lại.');
    this.waiting++;
    const previous = this.tail;
    let done!: () => void;
    this.tail = new Promise<void>(resolve => { done = resolve; });
    await previous;
    try { return await this.convert(buffer); }
    finally { this.waiting--; done(); }
  }
  private async convert(buffer: Buffer) {
    const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const png = buffer.length >= 8 && buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    if (!jpeg && !png) throw new AppError(422, 'INVALID_TYPE', 'Chỉ nhận ảnh JPEG hoặc PNG thật.');
    if (png) {
      for (let offset = 8; offset + 12 <= buffer.length;) {
        const size = buffer.readUInt32BE(offset);
        if (buffer.toString('ascii', offset + 4, offset + 8) === 'acTL') throw new AppError(422, 'ANIMATED_IMAGE', 'Chỉ nhận ảnh tĩnh.');
        offset += 12 + size;
      }
    }
    try {
      const meta = await sharp(buffer, {limitInputPixels: this.maxPixels, failOn: 'warning'}).metadata();
      if (!meta.width || !meta.height || meta.width * meta.height > this.maxPixels)
        throw new AppError(422, 'PIXEL_LIMIT', 'Ảnh vượt giới hạn số pixel.');
      if ((meta.pages ?? 1) > 1) throw new AppError(422, 'ANIMATED_IMAGE', 'Chỉ nhận ảnh tĩnh.');
      // A strict terminal marker also rejects otherwise decodable files missing trailing bytes.
      if (jpeg && !buffer.subarray(-2).equals(Buffer.from([0xff,0xd9]))) throw new AppError(422, 'CORRUPT_IMAGE', 'Ảnh JPEG bị thiếu dữ liệu.');
      if (png && !buffer.subarray(-12).equals(Buffer.from([0,0,0,0,73,69,78,68,174,66,96,130]))) throw new AppError(422, 'CORRUPT_IMAGE', 'Ảnh PNG bị thiếu dữ liệu.');
      const swap = [5,6,7,8].includes(meta.orientation ?? 1);
      const width = swap ? meta.height : meta.width;
      const height = swap ? meta.width : meta.height;
      const targets = [...new Set(this.widths.map(w => Math.min(w, width)))].sort((a,b) => a-b);
      const variants = [];
      for (const w of targets) {
        // No withMetadata()/keepMetadata(): EXIF, including GPS, is stripped.
        const {data, info} = await sharp(buffer, {limitInputPixels: this.maxPixels, failOn: 'warning'})
          .autoOrient().resize({width: w, withoutEnlargement: true}).webp({quality: 82, effort: 4}).toBuffer({resolveWithObject: true});
        variants.push({width: info.width, height: info.height, data, etag: `"${createHash('sha256').update(data).digest('hex')}"`});
      }
      return {width, height, variants};
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (/pixel limit/i.test((error as Error).message)) throw new AppError(422, 'PIXEL_LIMIT', 'Ảnh vượt giới hạn số pixel.');
      throw new AppError(422, 'CORRUPT_IMAGE', 'Không thể giải mã ảnh. File có thể đã hỏng.');
    }
  }
}
