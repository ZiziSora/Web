import sharp from 'sharp';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const folder=fileURLToPath(new URL('../.runtime/fixtures/',import.meta.url));
await mkdir(folder,{recursive:true});
const image=sharp({create:{width:1200,height:800,channels:4,background:{r:47,g:114,b:87,alpha:0.5}}});
const png=await image.clone().png().toBuffer(),jpeg=await image.clone().jpeg().toBuffer();
const files:Record<string,Buffer>={
  'valid-transparent.png':png,'valid.jpg':jpeg,
  'orientation-gps.jpg':await image.clone().withMetadata({orientation:6}).withExifMerge({IFD0:{Artist:'Test photographer'},IFD3:{GPSLatitudeRef:'N',GPSLatitude:'10/1 0/1 0/1',GPSLongitudeRef:'E',GPSLongitude:'106/1 0/1 0/1'}}).jpeg().toBuffer(),
  'fake.jpg':Buffer.from('This is text, not a photo.'),
  'truncated.jpg':jpeg.subarray(0,-12),'truncated.png':png.subarray(0,-12),
  'over-10mib.jpg':Buffer.alloc(10*1024**2+1),
  'over-40mp.jpg':await sharp({create:{width:6000,height:7000,channels:3,background:'#658a71'}}).jpeg({quality:40}).toBuffer()
};
for(const [name,data]of Object.entries(files))await writeFile(new URL(name,`file://${folder}`),data);
await writeFile(new URL('README.txt',`file://${folder}`),'JPEG/PNG hợp lệ: lưu thành công. Orientation/GPS: đúng hướng, đầu ra không EXIF. Fake/truncated/pixel limit: lỗi riêng từng file. Over-10mib: từ chối cả request. GPS chỉ là tọa độ giả lập.\n');
console.info('Đã tạo dữ liệu kiểm thử tại .runtime/fixtures (gitignored).');
