import sharp from 'sharp';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {ImageProcessor} from '../api/src/images.js';

const folder=fileURLToPath(new URL('../.runtime/fixtures/',import.meta.url));
await mkdir(join(folder,'previews'),{recursive:true});

function pattern(title:string,subtitle:string) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#dae3ed" stroke-width="1"/></pattern></defs>
    <rect width="1200" height="800" fill="#eef3f8"/><rect width="1200" height="800" fill="url(#grid)"/>
    <rect x="24" y="24" width="180" height="110" rx="20" fill="#e75255"/>
    <rect x="996" y="24" width="180" height="110" rx="20" fill="#2384cd"/>
    <rect x="24" y="666" width="180" height="110" rx="20" fill="#d78713"/>
    <rect x="996" y="666" width="180" height="110" rx="20" fill="#8256bf"/>
    <g font-family="sans-serif" text-anchor="middle" fill="white" font-size="42" font-weight="bold">
      <text x="114" y="86">A</text><text x="1086" y="86">B</text><text x="114" y="728">C</text><text x="1086" y="728">D</text>
    </g>
    <g font-family="sans-serif" text-anchor="middle" fill="white" font-size="16">
      <text x="114" y="114">TOP LEFT</text><text x="1086" y="114">TOP RIGHT</text><text x="114" y="756">BOTTOM LEFT</text><text x="1086" y="756">BOTTOM RIGHT</text>
    </g>
    <rect x="180" y="175" width="840" height="450" rx="32" fill="white" stroke="#cbd7e4" stroke-width="2"/>
    <circle cx="600" cy="260" r="63" fill="#fff0ba"/>
    <path d="M600 211L569 246H587V295H613V246H631Z" fill="#203649"/>
    <g font-family="sans-serif" text-anchor="middle" fill="#203649">
      <text x="600" y="99" font-size="32" font-weight="bold">TOP / UP</text>
      <text x="600" y="355" font-size="16" letter-spacing="5" fill="#788a9c">LUMA / UPLOAD TEST</text>
      <text x="600" y="421" font-size="40" font-weight="bold">${title}</text>
      <text x="600" y="468" font-size="24" fill="#64778b">${subtitle}</text>
      <text x="600" y="571" font-size="19" fill="#788a9c">A + B at the top. C + D at the bottom.</text>
      <text x="600" y="731" font-size="22" letter-spacing="3">BOTTOM</text>
    </g>
    <g><rect x="457" y="498" width="52" height="12" rx="6" fill="#e75255"/><rect x="535" y="498" width="52" height="12" rx="6" fill="#2384cd"/><rect x="613" y="498" width="52" height="12" rx="6" fill="#d78713"/><rect x="691" y="498" width="52" height="12" rx="6" fill="#8256bf"/></g>
  </svg>`);
}

const jpeg=await sharp(pattern('JPEG / BASELINE','1200 x 800 pixels')).jpeg({quality:90}).toBuffer();
const png=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">
  <g font-family="sans-serif" text-anchor="middle" fill="#203649"><text x="600" y="145" font-size="42" font-weight="bold">PNG / TRANSPARENCY</text><text x="600" y="195" font-size="23">1200 x 800 pixels</text></g>
  <circle cx="420" cy="410" r="160" fill="#ed515f" fill-opacity="0.75"/>
  <circle cx="600" cy="410" r="160" fill="#2384cd" fill-opacity="0.75"/>
  <circle cx="780" cy="410" r="160" fill="#dca51d" fill-opacity="0.75"/>
  <g font-family="sans-serif" text-anchor="middle" fill="#203649"><text x="600" y="660" font-size="26">Transparent outside the colored shapes</text><text x="600" y="709" font-size="20">No solid background is stored in this PNG.</text></g>
</svg>`)).png().toBuffer();

// EXIF 6 asks viewers to rotate pixels 90 degrees clockwise. Store the chart
// 90 degrees counterclockwise first, so respecting EXIF makes the text upright.
const oriented=await sharp(pattern('EXIF ORIENTATION 6','Arrow and text must point UP'))
  .rotate(270).withMetadata({orientation:6})
  .withExifMerge({IFD0:{Artist:'Test photographer'},IFD3:{GPSLatitudeRef:'N',GPSLatitude:'10/1 0/1 0/1',GPSLongitudeRef:'E',GPSLongitude:'106/1 0/1 0/1'}})
  .jpeg({quality:90}).toBuffer();

// Real, fully decodable JPEG under the pixel limit but above the byte limit.
// Seeded noise stays large after JPEG encoding; a flat-color image would not.
const noise=Buffer.alloc(3000*2200*3);
let seed=0x12345678;
for(let i=0;i<noise.length;i++) {seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;noise[i]=seed&255;}
const oversized=await sharp(noise,{raw:{width:3000,height:2200,channels:3}})
  .jpeg({quality:100,chromaSubsampling:'4:4:4'}).toBuffer();
if(oversized.length<=10*1024**2)throw new Error('Byte-limit fixture must exceed 10 MiB.');

const files:Record<string,Buffer>={
  'valid-transparent.png':png,'valid.jpg':jpeg,
  'orientation-gps.jpg':oriented,
  'fake.jpg':Buffer.from('This is text, not a photo.'),
  'truncated.jpg':jpeg.subarray(0,-12),'truncated.png':png.subarray(0,-12),
  'over-10mib.jpg':oversized,
  'over-40mp.jpg':await sharp(pattern('PIXEL LIMIT / 42 MP','6000 x 7000 pixels: the server must reject this image'))
    .resize(6000,7000,{fit:'contain',background:'#eef3f8'}).jpeg({quality:85}).toBuffer()
};
for(const [name,data]of Object.entries(files))await writeFile(join(folder,name),data);

// These previews use the real application processor; no upload or DB writes.
const processed=await new ImageProcessor(40_000_000,[320,960,1600]).process(oriented);
const normalized=processed.variants.at(-1)!;
await writeFile(join(folder,'previews/orientation-raw-pixels.jpg'),await sharp(oriented).jpeg().toBuffer());
await writeFile(join(folder,'previews/orientation-normalized.webp'),normalized.data);
await writeFile(join(folder,'README.txt'),`BỘ FILE DEMO UPLOAD

valid.jpg: bảng màu JPEG, chữ TOP/UP và mũi tên hướng lên; A/B ở trên, C/D ở dưới.
valid-transparent.png: ba hình tròn màu chồng nhau, vùng ngoài trong suốt.
orientation-gps.jpg: pixel gốc 800 x 1200, EXIF Orientation=6 và GPS GIẢ LẬP.
  Sau chuẩn hóa: 1200 x 800, chữ/mũi tên thẳng đứng, không còn EXIF/GPS.
  Trình duyệt thường tự đọc EXIF nên file gốc cũng có thể đã hiển thị đúng hướng.
  previews/orientation-raw-pixels.jpg: pixel gốc bỏ EXIF, nhìn thấy bảng bị xoay ngang.
  previews/orientation-normalized.webp: đầu ra của ImageProcessor thật, đúng hướng.
  Hai file trong previews chỉ để so sánh, không dùng thay orientation-gps.jpg khi upload.
fake.jpg: text đổi đuôi, lỗi INVALID_TYPE.
truncated.jpg / truncated.png: thiếu 12 bytes cuối, lỗi CORRUPT_IMAGE.
over-10mib.jpg: JPEG thật có nhiễu màu, 3000 x 2200 (6.6 MP), ${(oversized.length/1024**2).toFixed(1)} MiB.
  Thử riêng giới hạn byte: ảnh dưới 40 MP nhưng vượt 10 MiB; trả FILE_TOO_LARGE cho file này.
  Các file hợp lệ khác trong cùng request vẫn được lưu nếu cấu trúc và tổng bytes hợp lệ.
  UI lọc ảnh quá lớn trước khi gửi; dùng request trực tiếp để chứng minh server.
over-40mp.jpg: JPEG thật 6000 x 7000 = 42 MP, dưới 10 MiB; lỗi PIXEL_LIMIT.

Script chỉ ghi lại các fixture có tên ở trên, không thay ảnh khác bạn tự thêm.
Ảnh xanh đã upload trước đó vẫn giữ nguyên trong gallery. Hãy upload lại các fixture mới.
`);
console.info('Đã tạo bộ fixture có chữ/mũi tên/bảng màu và preview hướng ảnh tại .runtime/fixtures.');
console.info(`JPEG thử byte limit: ${(oversized.length/1024**2).toFixed(1)} MiB, 6.6 MP. Không ghi dữ liệu lên DB/S3.`);
