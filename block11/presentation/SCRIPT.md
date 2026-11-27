# Block 11 — LUMA / Photo Gallery

10 slide chính + 4 phụ lục · 12–15 phút.

Ghi chú và lệnh sinh cùng nguồn với index.html. Các lệnh dưới đây là hướng dẫn chạy chủ động; mở deck không gửi request hoặc kết nối DB/S3. Các ảnh UI là minh họa từ browser test; các bảng kết quả là kỳ vọng, không phải log nghiệm thu.


## 1. LUMA / Photo Gallery

BLOCK 11 · Upload, xử lý và phân phối ảnh end-to-end

**Thời lượng:** 0:35

### Lời trình bày

Em trình bày đường đi của một ảnh: nhận request, kiểm tra và chuẩn hóa, lưu file và metadata, sau đó browser chọn bản phù hợp. Mỗi nhóm sẽ có bằng chứng ở Network, DB hoặc storage. Ảnh giao diện trong slide được chụp từ browser test dùng dữ liệu giả lập.

### Thao tác demo

1. Chuẩn bị tab app trên đúng APP_ORIGIN, tab slide, DevTools, Supabase SQL Editor và terminal.
2. Giới thiệu khách xem công khai, thành viên upload; chỉ chủ ảnh được sửa/xóa.

### Bằng chứng cần lưu

Phạm vi sử dụng và điểm vào của demo; ảnh UI là minh họa, chưa phải bằng chứng DB/S3 thật.

### Lưu ý

Không có album, like/comment hoặc bonus chỉnh sửa nội dung ảnh. API/schema độc lập với block10.

Nguồn: [../README.md](../README.md) · [../web/src/App.tsx](../web/src/App.tsx) · [evidence.html](evidence.html)

## 2. File ảnh và metadata nằm ở đâu?

Hai nơi lưu trữ, một API điều phối việc công bố ảnh

**Thời lượng:** 0:55

### Lời trình bày

Supabase chỉ cung cấp PostgreSQL cho ứng dụng. SeaweedFS giữ bytes WebP và chạy trên Docker volume bền vững. Browser gọi /api và /media cùng origin; Express dùng credentials ở server để đọc bucket private. Hai hàng trong hình là thứ tự nghiệp vụ do API thực hiện.

### Thao tác demo

1. Chỉ vào hai luồng ghi và đọc.
2. Nhấn mạnh ảnh chỉ xuất hiện sau khi ghi đủ object và commit DB thành công.

### Bằng chứng cần lưu

Sơ đồ được dựng theo code; khi demo sẽ xác nhận bằng cùng photoId ở slide 6.

### Lưu ý

SeaweedFS trên máy A không tự chia sẻ object với SeaweedFS máy B dù hai app dùng chung Supabase.

Nguồn: [../api/src/lifecycle.ts](../api/src/lifecycle.ts) · [../api/src/repository.ts](../api/src/repository.ts) · [../api/src/storage.ts](../api/src/storage.ts) · [../compose.yaml](../compose.yaml) · [evidence.html](evidence.html)

## 3. Một request, nhiều kết quả

File lỗi được tách riêng; lỗi cấu trúc hoặc tổng request hủy toàn batch

**Thời lượng:** 0:55

### Lời trình bày

Ngưỡng là tối đa, nên file đúng 10 MiB vẫn được nhận nếu nội dung hợp lệ. Custom storage giữ tối đa ngưỡng byte cho mỗi file. Khi vượt, engine giải phóng buffer và tiêu thụ phần còn lại để parser đọc tiếp. Meter độc lập giới hạn tổng bytes thực, kể cả chunked. Chỉ bắt đầu xử lý và lưu ảnh sau khi nhận xong request hợp lệ về cấu trúc.

### Thao tác demo

1. Phân biệt lỗi từng file với lỗi toàn request.
2. Nếu hỏi sâu về Multer, mở upload-storage.ts hoặc phụ lục A2.

### Bằng chứng cần lưu

Response có index và tên file; không dựa vào tên để ghép kết quả vì tên có thể trùng.

### Lưu ý

UI lọc file quá dung lượng trước khi gửi. Muốn chứng minh FILE_TOO_LARGE tại server phải dùng request trực tiếp trong A2. Giới hạn là mặc định, cần đối chiếu cấu hình demo.

Nguồn: [../api/src/upload-storage.ts](../api/src/upload-storage.ts) · [../api/src/multipart.ts](../api/src/multipart.ts) · [../api/src/config.ts](../api/src/config.ts) · [../api/src/app.ts](../api/src/app.ts) · [evidence.html](evidence.html)

## 4. Demo upload: 5 file trong 1 request

Ba ảnh hợp lệ được lưu; hai file lỗi có kết quả riêng

**Thời lượng:** 2:30

### Lời trình bày

Em chọn năm file và gửi trong một request. Kết quả mong đợi là ba Photo mới, hai file bị từ chối. Mở Payload để thấy năm part photos cùng metadata; mở Response để chỉ ra index, ok, photoId hoặc mã lỗi. HTTP 200 ở đây là request được xử lý; không có nghĩa mọi file đều thành công.

### Thao tác demo

1. Từ block11 chạy npm run fixtures trước buổi demo; chuẩn bị sẵn thư mục .runtime/fixtures.
2. Trong app đã đăng nhập, chọn năm file trong bảng; xác nhận thứ tự thực trên form, nhập alt rồi gửi.
3. Network: lọc /api/photos, chọn POST, mở Payload và Response; lưu kết quả cùng thứ tự thực tế.
4. Chọn một photoId thành công để theo dấu; giữ thêm photoId của orientation và PNG để kiểm metadata/alpha.

### Bằng chứng cần lưu

Ảnh Network multipart và response từng file; ghi lại photoId cùng metadata, không chụp cookie/CSRF.

### Lưu ý

Thứ tự file picker có thể khác bảng. Giải thích theo index thực trong form/response. Ảnh chụp form trong slide chỉ là minh họa, không phải kết quả của batch này.

Nguồn: [../web/src/App.tsx](../web/src/App.tsx) · [../api/src/app.ts](../api/src/app.ts) · [../scripts/make-fixtures.ts](../scripts/make-fixtures.ts) · [../api/test/gallery.test.ts](../api/test/gallery.test.ts) · [evidence.html](evidence.html)

## 5. Chuẩn hóa trước khi công bố

Xoay pixel trước khi bỏ EXIF; sinh WebP giữ đúng tỷ lệ

**Thời lượng:** 1:20

### Lời trình bày

File orientation-gps.jpg chứa pixel xoay ngang, Orientation=6 và GPS giả lập. Viewer thường tự đọc EXIF nên ảnh gốc nhìn vẫn đứng; điều này không chứng minh server đã xoay. Preview bên trái đã bỏ tag mà không xoay pixel. Preview bên phải được tạo bằng processor thật. Khi nghiệm thu, đọc metadata của media vừa lưu, không chỉ nhìn hai preview.

### Thao tác demo

1. So sánh mũi tên và góc A/B/C/D trong hai ảnh.
2. Dùng lệnh metadata ở A3 với photoId orientation từ batch vừa gửi.
3. Với PNG, đọc hasAlpha và xem nền trong suốt ở trang chi tiết.

### Bằng chứng cần lưu

Output orientation lớn nhất là 1200×800, không EXIF/Orientation; toàn bộ EXIF bị bỏ nên GPS trong EXIF cũng không còn.

### Lưu ý

Fixture 1200 px sinh 320/960/1200, không có 1600. Nguồn ≤320 px chỉ có một variant. Chuẩn hóa EXIF khác bonus crop/xoay/lật/khôi phục mà ứng dụng chưa có.

### Đọc metadata của media thật

```bash
# Terminal tại block11. Chọn URL media của orientation-gps.jpg vừa upload.
DEMO_MEDIA_URL='http://localhost:5181/media/REPLACE_WITH_PHOTO_ID/1200.webp' node --input-type=module <<'NODE'
import sharp from 'sharp';
const original = await sharp('.runtime/fixtures/orientation-gps.jpg').metadata();
const url = new URL(process.env.DEMO_MEDIA_URL);
const response = await fetch(url);
if (!response.ok) throw new Error(`Media HTTP ${response.status}`);
const output = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
const fields = m => ({width: m.width, height: m.height,
  orientation: m.orientation ?? '(không còn)',
  hasEXIF: !!m.exif, hasAlpha: !!m.hasAlpha, format: m.format});
console.table({fixture: fields(original), media: fields(output)});
// Fixture: 800x1200, orientation=6; media lớn nhất: 1200x800, không EXIF.
// GPS trong EXIF cũng bị loại khi toàn bộ EXIF không còn.
NODE
```

Nguồn: [../api/src/images.ts](../api/src/images.ts) · [../scripts/make-fixtures.ts](../scripts/make-fixtures.ts) · [evidence.html](evidence.html)

## 6. Theo dấu cùng một photoId

Nối bằng chứng từ response tới DB và object trong bucket

**Thời lượng:** 1:40

### Lời trình bày

DB có bản ghi chưa đủ để chứng minh ảnh xem được. Cần object có key tương ứng trong đúng bucket và GET media trả được bytes. Em lấy một photoId từ response vừa upload, truy vấn Photo và các variant, sau đó list đúng prefix trong SeaweedFS. Số variant phụ thuộc chiều rộng nguồn.

### Thao tác demo

1. Thay photoId vào ba truy vấn ở A3; chạy SELECT trong Supabase SQL Editor.
2. Chạy LIST object theo prefix trong terminal máy đang chạy API; đối chiếu từng key và số byte.
3. Mở một GET media từ chính photoId này; không dùng ID từ browser test/integration đã dọn.

### Bằng chứng cần lưu

Ảnh/log DB và danh sách object có cùng photoId, key, width/height và bytes; không chứa secrets.

### Lưu ý

DB dùng schema block11. Integration dùng schema test riêng và dọn sau khi xong; photoId test không còn để truy vấn. Nếu có DB row nhưng thiếu object, cần khôi phục/reupload trước demo.

### SQL chỉ đọc

```sql
-- Chạy trong Supabase SQL Editor. Thay cùng một photoId ở ba truy vấn.
SELECT id, title, alt, width, height, status, "createdAt"
FROM block11."Photo"
WHERE id = 'REPLACE_WITH_PHOTO_ID';

SELECT "photoId", key, format, width, height, bytes, etag
FROM block11."PhotoVariant"
WHERE "photoId" = 'REPLACE_WITH_PHOTO_ID'
ORDER BY width;

SELECT kind, "photoId", keys, attempts, "leaseUntil"
FROM block11."StorageOperation"
WHERE "photoId" = 'REPLACE_WITH_PHOTO_ID';
```

### LIST object chỉ đọc

```bash
# Terminal tại block11; chỉ LIST object theo prefix, không PUT/DELETE.
# Đọc credentials từ .env trong terminal; không in các biến này.
DEMO_PHOTO_ID='REPLACE_WITH_PHOTO_ID' node --input-type=module <<'NODE'
import dotenv from 'dotenv';
import {S3Client, ListObjectsV2Command} from '@aws-sdk/client-s3';
dotenv.config({path: '.env', quiet: true});
const id = process.env.DEMO_PHOTO_ID;
if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id ?? '')) {
  throw new Error('Cần photoId UUID hợp lệ.');
}
const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY
  }
});
try {
  let token;
  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: process.env.S3_BUCKET, Prefix: `photos/${id}/`,
      ContinuationToken: token
    }));
    console.table((page.Contents ?? []).map(o => ({key: o.Key, bytes: o.Size})));
    token = page.NextContinuationToken;
  } while (token);
} finally {client.destroy();}
NODE
```

Nguồn: [../api/prisma/schema.prisma](../api/prisma/schema.prisma) · [../api/src/repository.ts](../api/src/repository.ts) · [../api/src/storage.ts](../api/src/storage.ts) · [evidence.html](evidence.html)

## 7. Browser thực sự tải variant nào?

Xem currentSrc và Network, kết hợp chiều rộng ô ảnh với DPR

**Thời lượng:** 2:00

### Lời trình bày

Srcset liệt kê file có thật, sizes mô tả chiều rộng ô theo CSS. Browser kết hợp với DPR để chọn file. Cùng một viewport nhưng DPR khác có thể chọn bản khác. Gallery đầu feed rộng tối đa 640 px; lưới ảnh cá nhân có ô nhỏ hơn. Em xem currentSrc và request thật, sau đó chỉ ra loading và không gian đã giữ bằng kích thước/tỷ lệ.

### Thao tác demo

1. Network bật Disable cache khi đo lựa chọn variant. Dùng viewport desktop 1440 px, DPR=1; reload, chọn img đầu feed.
2. Chạy đoạn inspect DOM; lưu currentSrc, viewport, DPR và request media.
3. Đổi mobile 390 px, DPR=1; reload hoặc tab mới và lặp lại; có thể mở Ảnh của tôi để thấy ô thumbnail nhỏ hơn.
4. Cuộn để quan sát ảnh dưới dùng lazy; không cam kết file nào tuyệt đối vì browser có thể tái dùng bản lớn đã tải.

### Bằng chứng cần lưu

Hai ảnh Network/DOM có viewport và DPR; URL tải thực ứng với một width descriptor tồn tại.

### Lưu ý

Browser có thể chọn cùng variant ở hai viewport. Không kết luận sai chỉ vì chưa thấy URL đổi. Ảnh phóng to chủ động tải variant lớn nhất; đây khác tải mặc định của feed.

### Inspect ảnh đang chọn

```javascript
// Dán trong tab app; chọn đúng ảnh cần kiểm chứng trong Elements.
// Có thể dùng $0 nếu $0 là phần tử <img> đã chọn.
var img = ($0 instanceof HTMLImageElement ? $0 : null)
  ?? document.querySelector('.photo-card img, .detail-page img');
if (!img) throw new Error('Hãy mở feed hoặc chi tiết có ảnh.');
console.table({
  viewport: window.innerWidth, DPR: window.devicePixelRatio,
  slotCSS: img.getBoundingClientRect().width,
  currentSrc: img.currentSrc,
  srcset: img.getAttribute('srcset'), sizes: img.getAttribute('sizes'),
  width: img.getAttribute('width'), height: img.getAttribute('height'),
  loading: img.loading, fetchPriority: img.fetchPriority,
  decoding: img.decoding, alt: img.alt
});
```

Nguồn: [../web/src/App.tsx](../web/src/App.tsx) · [../web/src/PhotoViewer.tsx](../web/src/PhotoViewer.tsx) · [evidence.html](evidence.html)

## 8. Media và HTTP cache

Mỗi lần dùng lại cần revalidate; trạng thái ảnh được kiểm tra trước 304

**Thời lượng:** 1:10

### Lời trình bày

Ứng dụng cho phép cache bytes của ảnh công khai nhưng yêu cầu revalidation. ETag là hash của variant. Route media đọc trạng thái DB trước khi so ETag, nên ảnh bị ẩn không nhận 304. Browser có thể hiển thị 200 hoặc cache khi reload theo chế độ của nó; để xác nhận nhánh 304, em gửi conditional GET với ETag đã đọc.

### Thao tác demo

1. Mở GET media và chỉ ra Content-Type, ETag, Cache-Control.
2. Trong Console app dùng đoạn conditional GET; Network phải cho thấy request có If-None-Match và response 304.
3. Giữ demoMediaUrl và demoEtag để kiểm lại sau khi xóa ở slide 9.

### Bằng chứng cần lưu

Ảnh request/response headers của 200 và 304, cùng một URL/ETag.

### Lưu ý

Đoạn fetch dùng cache:no-store để kiểm nhánh server có điều kiện rõ ràng, không phải minh họa browser cache tự nhiên. Xóa tại origin không thể thu hồi bytes người xem đã tải.

### Kiểm tra ETag và sau khi xóa

```javascript
// Thay bằng URL media của chính ảnh đang theo dấu; giữ URL sau khi xóa.
window.demoMediaUrl = '/media/REPLACE_WITH_PHOTO_ID/320.webp';
var first = await fetch(demoMediaUrl, {cache: 'no-store'});
window.demoEtag = first.headers.get('etag');
console.log(first.status, first.headers.get('content-type'),
  first.headers.get('cache-control'), demoEtag);
if (first.status !== 200 || !demoEtag) throw new Error('Chọn media còn tồn tại.');
var conditional = await fetch(demoMediaUrl, {
  cache: 'no-store', headers: {'If-None-Match': demoEtag}
});
console.log('Conditional GET:', conditional.status); // 304

// Sau khi chủ ảnh xóa trên UI, dùng lại URL và ETag cũ:
// await fetch(demoMediaUrl, {
//   cache: 'no-store', headers: {'If-None-Match': demoEtag}
// }).then(r => console.log(r.status)); // 404, không phải 304
```

Nguồn: [../api/src/app.ts](../api/src/app.ts) · [../api/src/images.ts](../api/src/images.ts) · [evidence.html](evidence.html)

## 9. Xóa ảnh: ẩn trước, dọn sau

Giữ danh sách key cho đến khi cleanup hoàn tất

**Thời lượng:** 1:25

### Lời trình bày

Nếu xóa metadata trước rồi S3 lỗi, ứng dụng có thể mất danh sách key cần dọn. Ở đây thao tác ẩn và tạo StorageOperation là một transaction. Gallery và media ngừng công bố trước, sau đó worker dọn object. API 202 nghĩa là đã nhận và ẩn ảnh, không phải lời hứa mọi object đã biến mất ngay lập tức.

### Thao tác demo

1. Trước khi xóa, giữ photoId, media URL, ETag và ảnh chụp DB/S3.
2. Trong app vào chi tiết ảnh của mình, xóa và xác nhận; xem DELETE 202 rồi gallery mất ảnh.
3. Gửi GET mới tới URL media cũ kể cả If-None-Match: cần 404.
4. Chạy lại SELECT và LIST theo cùng ID. Nếu cleanup đang chờ, chỉ ra StorageOperation; khi dọn xong không còn metadata/object.

### Bằng chứng cần lưu

Trước/sau cùng một photoId: DELETE 202, media 404, DB và object không còn sau cleanup.

### Lưu ý

Ảnh đã render trong tab khác có thể còn trên màn hình. Cần GET mới, không lấy hình đã cache làm kết luận. Lệnh cleanup chỉ xử lý operation đến hạn; lease mặc định 5 phút.

Nguồn: [../api/src/lifecycle.ts](../api/src/lifecycle.ts) · [../api/src/repository.ts](../api/src/repository.ts) · [../api/src/server.ts](../api/src/server.ts) · [evidence.html](evidence.html)

## 10. Restart và lỗi lưu: giữ đủ trạng thái

Chứng minh bằng request mới và trạng thái DB/storage sau thao tác

**Thời lượng:** 1:30

### Lời trình bày

Để kiểm restart web server, em giữ một ảnh chưa xóa, dừng và chạy lại web/API rồi mở lại gallery và URL media bằng request mới. Đây khác restart riêng SeaweedFS. Với lỗi DB sau S3 PUT, integration script tiêm lỗi ở bước publish, kiểm key đã ghi được dọn. Report đã lưu là một lần kiểm thử riêng; chỉ khẳng định kết quả đúng phạm vi report và phiên bản đã chạy.

### Thao tác demo

1. Chuẩn bị trước một ảnh còn tồn tại; lưu URL/ID. Thực sự dừng/chạy lại npm dev hoặc restart api/web Docker.
2. Reload gallery và GET media mới; phiên PostgreSQL và ảnh phải còn.
3. Mở report integration đã chạy trước buổi demo để giải thích fault injection và cleanup; nếu cần chạy lại, dùng A4 sau khi thông báo có thể gián đoạn storage.
4. Dùng checklist để nhắc các bằng chứng cần lưu; chuyển sang phụ lục khi giảng viên hỏi ca sâu.

### Bằng chứng cần lưu

Trước/sau restart: cùng ảnh, URL, DB và storage. Lỗi lưu: kiểm key thực trước/sau trong lần kiểm chứng riêng.

### Lưu ý

Không down -v hoặc đổi kho S3 khi restart. Integration dọn schema test và object, report không phải ảnh chụp DB demo. Không tự gây lỗi trên gallery chính. Bonus chỉnh sửa nội dung ảnh chưa triển khai.

### Restart theo chế độ đang dùng

```bash
# Nếu dùng npm: Ctrl+C terminal npm run dev, sau đó chạy lại trong block11.
npm run dev
# Giữ nguyên .env, DB và SeaweedFS. Mở lại cùng gallery và URL media.

# Nếu đang dùng profile Docker app: thay bước npm bằng:
docker compose --profile app restart api web

# Tùy chọn riêng: kiểm tra restart storage, không phải restart web server.
docker compose restart seaweedfs
```

### Kiểm chứng lỗi trên schema test

```bash
# Chủ động chạy trước buổi demo, trong block11, khi không có upload khác.
# Dùng DB đã cấu hình nhưng tạo/xóa schema test riêng và object của test.
npm run test:integration -- --configured-db
# Tùy chọn này còn restart SeaweedFS thật, có gián đoạn tạm thời:
npm run test:integration -- --configured-db --restart-storage

# Báo cáo sau khi chạy: artifacts/integration-report.json.
# Test dọn schema/object khi kết thúc; không dùng photoId test để truy vấn DB sau đó.
# npm run cleanup chỉ dọn operation đến hạn, không bỏ qua lease đang hoạt động.
```

Nguồn: [../scripts/integration-check.ts](../scripts/integration-check.ts) · [../api/src/lifecycle.ts](../api/src/lifecycle.ts) · [../api/src/server.ts](../api/src/server.ts) · [../README.md](../README.md) · [evidence.html](evidence.html)

## 11. A1 · Ma trận ca kiểm thử

Kết quả mong đợi theo contract hiện tại; kiểm thực tế trước khi đánh dấu đạt

**Thời lượng:** Phụ lục · khi được hỏi

### Lời trình bày

Bảng là tiêu chí kỳ vọng, không tự chứng nhận mọi ca đã chạy. Unit/API test dùng repository/storage RAM; browser test kiểm UI; integration dùng PostgreSQL và SeaweedFS thật. Cần ghi rõ nguồn bằng chứng và lần chạy.

### Thao tác demo

1. Chọn ca giảng viên hỏi và mở đúng test, fixture hoặc request thật.
2. Với ảnh nhỏ, dùng một nguồn nhỏ đã chuẩn bị hoặc ca test pixel limit/no-upscale; không suy ra mọi ảnh đều có ba bản.

### Bằng chứng cần lưu

Response và đối chiếu DB/storage cho ca đang thử.

### Lưu ý

Giới hạn 55 MiB tính cả multipart overhead. File lỗi riêng chỉ giữ được các file khác nếu toàn request vẫn hợp lệ.

Nguồn: [../api/test/gallery.test.ts](../api/test/gallery.test.ts) · [../scripts/make-fixtures.ts](../scripts/make-fixtures.ts) · [../api/src/config.ts](../api/src/config.ts) · [evidence.html](evidence.html)

## 12. A2 · Gửi request trực tiếp

Bỏ qua kiểm tra sớm của UI để quan sát bảo vệ tại server

**Thời lượng:** Phụ lục · 2–3 phút nếu chạy

### Lời trình bày

UI chủ động bỏ file quá dung lượng trước khi gửi, nên không thể dùng lựa chọn đó để kết luận server có xử lý đúng. Helper dùng native file picker và gửi trực tiếp. Header Content-Type không được tự đặt khi dùng FormData. Không log bootstrap hoặc token ra màn hình.

### Thao tác demo

1. Đăng nhập ở tab app, mở Console, dán helper rồi chọn ba fixture.
2. Gọi send; mở Network để chụp Payload và Response thay vì chỉ chụp console.table.
3. Nếu thử 0/6 file hoặc quá tổng, dùng từng lệnh riêng trong phần ca kiểm bên dưới.

### Bằng chứng cần lưu

Một POST multipart thật; file quá byte bị từ chối riêng trong khi valid.jpg vẫn được lưu.

### Lưu ý

Console phải thuộc đúng app origin. Mọi request upload thành công có thể tạo ảnh; ghi ID và dọn qua UI sau buổi demo. Không dán đoạn mã vào tab slide.

### Cài helper bằng native File picker

```javascript
// Dán vào Console của APP đã đăng nhập, không phải tab slide.
// Chỉ gửi dữ liệu khi bạn chủ động gọi demoGallery.send(...).
window.demoGallery = {files: [], results: []};
window.demoGallery.pick = () => {
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true;
  input.onchange = () => {
    demoGallery.files = [...input.files];
    console.table(demoGallery.files.map((f, index) => ({
      index, name: f.name, bytes: f.size
    })));
  };
  input.click();
};
window.demoGallery.send = async (files = demoGallery.files) => {
  const bootstrap = await fetch('/api/auth/session', {
    credentials: 'same-origin', cache: 'no-store'
  }).then(r => r.json());
  if (!bootstrap.data?.user) throw new Error('Cần đăng nhập trong tab app.');
  const form = new FormData();
  form.append('metadata', JSON.stringify(files.map(() => ({
    title: 'Kiểm thử upload',
    alt: 'Ảnh kiểm thử với bảng màu, hình khối hoặc nhiễu màu giả lập'
  }))));
  files.forEach(file => form.append('photos', file));
  const response = await fetch('/api/photos', {
    method: 'POST', credentials: 'same-origin',
    headers: {'X-CSRF-Token': bootstrap.data.csrfToken}, body: form
  });
  const body = await response.json();
  demoGallery.results = body.data?.results ?? [];
  console.log('HTTP', response.status);
  if (body.data?.results) console.table(body.data.results);
  else console.log(body.error);
  return body;
};
demoGallery.pick();
```

### Các ca gọi chủ động

```javascript
// Sau khi chọn valid.jpg + over-10mib.jpg + over-40mp.jpg:
await demoGallery.send();
// Mong đợi: HTTP 200; success, FILE_TOO_LARGE, PIXEL_LIMIT theo index.

// Không file: HTTP 400 NO_FILES.
await demoGallery.send([]);

// Chọn một valid.jpg rồi lặp thành 6 file: HTTP 400, không lưu ảnh.
// Chỉ chạy khi demoGallery.files[0] là valid.jpg.
await demoGallery.send(Array(6).fill(demoGallery.files[0]));

// Tùy chọn, cấu hình tổng mặc định 55 MiB: HTTP 413 REQUEST_TOO_LARGE.
// Tạo khoảng 56 MiB trong RAM trình duyệt; không phải ảnh để lưu.
await demoGallery.send([new File([
  new Uint8Array(56 * 1024 ** 2)
], 'request-too-large.jpg', {type: 'image/jpeg'})]);
```

Nguồn: [../api/src/multipart.ts](../api/src/multipart.ts) · [../api/src/upload-storage.ts](../api/src/upload-storage.ts) · [../api/src/app.ts](../api/src/app.ts) · [evidence.html](evidence.html)

## 13. A3 · DB, object và metadata

Ba kiểm tra chỉ đọc; thay photoId/URL bằng dữ liệu của cùng lần demo

**Thời lượng:** Phụ lục · khi được hỏi

### Lời trình bày

Ba nhóm lệnh dưới đây chỉ đọc trạng thái. SQL dùng schema block11 và chỉ các cột ảnh cần thiết. S3 LIST giới hạn prefix theo UUID được chọn. Metadata được đọc từ bytes media thật; không nhìn EXIF của preview đã bỏ sẵn rồi gọi đó là bằng chứng xử lý.

### Thao tác demo

1. Chạy lệnh từ terminal block11 trên máy chứa cấu hình S3 của API.
2. Điền cùng UUID vào SQL và S3; điền URL của ảnh orientation vừa upload vào lệnh metadata.
3. Muốn kiểm alpha, dùng URL WebP của PNG đã upload và đọc hasAlpha; có thể dùng cùng đoạn Sharp để đọc riêng file đó.

### Bằng chứng cần lưu

Key và bytes khớp; orientation output không còn, kích thước đã đổi hướng và không có EXIF.

### Lưu ý

Không chiếu .env, Set-Cookie hoặc request headers có token. Lệnh in key/bytes và metadata, không in config. Nếu demo trên origin khác, thay URL media phù hợp.

### SQL chỉ đọc

```sql
-- Chạy trong Supabase SQL Editor. Thay cùng một photoId ở ba truy vấn.
SELECT id, title, alt, width, height, status, "createdAt"
FROM block11."Photo"
WHERE id = 'REPLACE_WITH_PHOTO_ID';

SELECT "photoId", key, format, width, height, bytes, etag
FROM block11."PhotoVariant"
WHERE "photoId" = 'REPLACE_WITH_PHOTO_ID'
ORDER BY width;

SELECT kind, "photoId", keys, attempts, "leaseUntil"
FROM block11."StorageOperation"
WHERE "photoId" = 'REPLACE_WITH_PHOTO_ID';
```

### LIST object theo photoId

```bash
# Terminal tại block11; chỉ LIST object theo prefix, không PUT/DELETE.
# Đọc credentials từ .env trong terminal; không in các biến này.
DEMO_PHOTO_ID='REPLACE_WITH_PHOTO_ID' node --input-type=module <<'NODE'
import dotenv from 'dotenv';
import {S3Client, ListObjectsV2Command} from '@aws-sdk/client-s3';
dotenv.config({path: '.env', quiet: true});
const id = process.env.DEMO_PHOTO_ID;
if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id ?? '')) {
  throw new Error('Cần photoId UUID hợp lệ.');
}
const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY
  }
});
try {
  let token;
  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: process.env.S3_BUCKET, Prefix: `photos/${id}/`,
      ContinuationToken: token
    }));
    console.table((page.Contents ?? []).map(o => ({key: o.Key, bytes: o.Size})));
    token = page.NextContinuationToken;
  } while (token);
} finally {client.destroy();}
NODE
```

### Metadata nguồn và đầu ra

```bash
# Terminal tại block11. Chọn URL media của orientation-gps.jpg vừa upload.
DEMO_MEDIA_URL='http://localhost:5181/media/REPLACE_WITH_PHOTO_ID/1200.webp' node --input-type=module <<'NODE'
import sharp from 'sharp';
const original = await sharp('.runtime/fixtures/orientation-gps.jpg').metadata();
const url = new URL(process.env.DEMO_MEDIA_URL);
const response = await fetch(url);
if (!response.ok) throw new Error(`Media HTTP ${response.status}`);
const output = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
const fields = m => ({width: m.width, height: m.height,
  orientation: m.orientation ?? '(không còn)',
  hasEXIF: !!m.exif, hasAlpha: !!m.hasAlpha, format: m.format});
console.table({fixture: fields(original), media: fields(output)});
// Fixture: 800x1200, orientation=6; media lớn nhất: 1200x800, không EXIF.
// GPS trong EXIF cũng bị loại khi toàn bộ EXIF không còn.
NODE
```

Nguồn: [../api/prisma/schema.prisma](../api/prisma/schema.prisma) · [../api/src/storage.ts](../api/src/storage.ts) · [../api/src/images.ts](../api/src/images.ts) · [evidence.html](evidence.html)

## 14. A4 · Lỗi lưu, restart và nguồn

Tách kết quả kiểm thử khỏi bằng chứng đang trình diễn

**Thời lượng:** Phụ lục · khi được hỏi

### Lời trình bày

Integration script tiêm lỗi DB ở bước publish sau S3 PUT, kiểm dọn key bằng GET object thật; còn có thử ẩn ảnh khi delete storage lỗi rồi chạy lại cleanup. Tạo lại Express/Prisma trong test không thay thế thao tác dừng và chạy tiến trình web/API thật. Report hỗ trợ giải thích, cần ghi thời điểm và commit khi tự chạy lại.

### Thao tác demo

1. Mở scripts/integration-check.ts nếu cần chỉ bước FailPublish và assertions object không còn.
2. Chuẩn bị report trước buổi demo. Không tự tiêm lỗi hay đổi DB URL của gallery chính để trình diễn.
3. Nếu chạy integration có --restart-storage, báo trước và đợi không có upload khác.

### Bằng chứng cần lưu

Report hiện có ghi checks và storageRestart; chứng cứ Network/DB/S3 của demo chính phải thu riêng cùng lần chạy.

### Lưu ý

Report cũ không tự xác nhận code mới. Không nêu ngày/commit không có trong report. CDN không bắt buộc; SeaweedFS là lựa chọn thay local storage được slide cho phép.

### Integration chủ động trước demo

```bash
# Chủ động chạy trước buổi demo, trong block11, khi không có upload khác.
# Dùng DB đã cấu hình nhưng tạo/xóa schema test riêng và object của test.
npm run test:integration -- --configured-db
# Tùy chọn này còn restart SeaweedFS thật, có gián đoạn tạm thời:
npm run test:integration -- --configured-db --restart-storage

# Báo cáo sau khi chạy: artifacts/integration-report.json.
# Test dọn schema/object khi kết thúc; không dùng photoId test để truy vấn DB sau đó.
# npm run cleanup chỉ dọn operation đến hạn, không bỏ qua lease đang hoạt động.
```

### Restart theo môi trường

```bash
# Nếu dùng npm: Ctrl+C terminal npm run dev, sau đó chạy lại trong block11.
npm run dev
# Giữ nguyên .env, DB và SeaweedFS. Mở lại cùng gallery và URL media.

# Nếu đang dùng profile Docker app: thay bước npm bằng:
docker compose --profile app restart api web

# Tùy chọn riêng: kiểm tra restart storage, không phải restart web server.
docker compose restart seaweedfs
```

Nguồn: [https://pub.nndkhoa9.win/web/week9/block10-photo-gallery-deck.html](https://pub.nndkhoa9.win/web/week9/block10-photo-gallery-deck.html) · [../README.md](../README.md) · [../api/test/gallery.test.ts](../api/test/gallery.test.ts) · [../scripts/browser-check.ts](../scripts/browser-check.ts) · [../scripts/integration-check.ts](../scripts/integration-check.ts) · [evidence.html](evidence.html)
