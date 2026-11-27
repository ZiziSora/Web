"""Build the offline deck and speaker script from the same curated content.

Only reads presentation-owned files. Never imports the application, reads .env,
connects to a service, or regenerates the browser/fixture screenshots.
"""
from html import escape
from pathlib import Path

P = Path(__file__).resolve().parent
SOURCE = 'https://pub.nndkhoa9.win/web/week9/block10-photo-gallery-deck.html'


def h(value):
    return escape(str(value), quote=True)


def table(headers, rows, css=''):
    return (f'<table class="{css}"><thead><tr>'
            + ''.join(f'<th scope="col">{h(v)}</th>' for v in headers)
            + '</tr></thead><tbody>'
            + ''.join('<tr><th scope="row">' + row[0] + '</th>' + ''.join(f'<td>{v}</td>' for v in row[1:]) + '</tr>' for row in rows)
            + '</tbody></table>')


def code(text):
    return f'<pre><code>{h(text.strip())}</code></pre>'


def demo(where, text):
    return f'<div class="demo-cue"><span>CHUYỂN SANG {h(where)}</span><p>{text}</p></div>'


def fig(name, caption, css=''):
    return f'<figure class="{css}"><img src="assets/{name}" alt="{h(caption)}"><figcaption>{caption}</figcaption></figure>'


def svg_lane(y, label, items):
    out = f'<text x="14" y="{y+23}" class="label">{h(label)}</text>'
    for i, (title, detail) in enumerate(items):
        x = 14 + i * 292
        out += (f'<rect x="{x}" y="{y+42}" width="258" height="91" rx="7"/>'
                f'<text x="{x+16}" y="{y+73}" class="title">{h(title)}</text>'
                f'<text x="{x+16}" y="{y+104}">{h(detail)}</text>')
        if i < 3:
            out += f'<path d="M{x+261} {y+87}h23" marker-end="url(#arrow)"/>'
    return out


def diagram(name, label, lanes, caption):
    content = ''.join(svg_lane(i * 156, title, items) for i, (title, items) in enumerate(lanes))
    height = len(lanes) * 156 + 40
    out = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1160 {height}" role="img" aria-labelledby="title desc">'
           f'<title id="title">{h(label)}</title><desc id="desc">{h(caption)}</desc>'
           '<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#0874bb"/></marker></defs>'
           '<style>text{font:18px "Segoe UI",Arial,sans-serif;fill:#637386}.title{font-weight:700;font-size:23px;fill:#083b79}.label{font-size:17px;letter-spacing:1px;fill:#df1740;font-weight:700}rect{fill:#f3f6f9;stroke:#dbe2e9}path:not(defs path){stroke:#0874bb;stroke-width:2;fill:none}</style>'
           + content + f'<text x="14" y="{height-10}">{h(caption)}</text></svg>')
    (P / 'assets' / name).write_text(out, encoding='utf-8')


CONSOLE_UPLOAD = r'''// Dán vào Console của APP đã đăng nhập, không phải tab slide.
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
demoGallery.pick();'''

CONSOLE_CASES = r'''// Sau khi chọn valid.jpg + over-10mib.jpg + over-40mp.jpg:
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
], 'request-too-large.jpg', {type: 'image/jpeg'})]);'''

DOM_INSPECT = r'''// Dán trong tab app; chọn đúng ảnh cần kiểm chứng trong Elements.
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
});'''

CACHE_INSPECT = r'''// Thay bằng URL media của chính ảnh đang theo dấu; giữ URL sau khi xóa.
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
// }).then(r => console.log(r.status)); // 404, không phải 304'''

SQL_INSPECT = '''-- Chạy trong Supabase SQL Editor. Thay cùng một photoId ở ba truy vấn.
SELECT id, title, alt, width, height, status, "createdAt"
FROM block11."Photo"
WHERE id = 'REPLACE_WITH_PHOTO_ID';

SELECT "photoId", key, format, width, height, bytes, etag
FROM block11."PhotoVariant"
WHERE "photoId" = 'REPLACE_WITH_PHOTO_ID'
ORDER BY width;

SELECT kind, "photoId", keys, attempts, "leaseUntil"
FROM block11."StorageOperation"
WHERE "photoId" = 'REPLACE_WITH_PHOTO_ID';'''

S3_INSPECT = r'''# Terminal tại block11; chỉ LIST object theo prefix, không PUT/DELETE.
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
NODE'''

METADATA_INSPECT = r'''# Terminal tại block11. Chọn URL media của orientation-gps.jpg vừa upload.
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
NODE'''

RESTART = '''# Nếu dùng npm: Ctrl+C terminal npm run dev, sau đó chạy lại trong block11.
npm run dev
# Giữ nguyên .env, DB và SeaweedFS. Mở lại cùng gallery và URL media.

# Nếu đang dùng profile Docker app: thay bước npm bằng:
docker compose --profile app restart api web

# Tùy chọn riêng: kiểm tra restart storage, không phải restart web server.
docker compose restart seaweedfs'''

INTEGRATION = '''# Chủ động chạy trước buổi demo, trong block11, khi không có upload khác.
# Dùng DB đã cấu hình nhưng tạo/xóa schema test riêng và object của test.
npm run test:integration -- --configured-db
# Tùy chọn này còn restart SeaweedFS thật, có gián đoạn tạm thời:
npm run test:integration -- --configured-db --restart-storage

# Báo cáo sau khi chạy: artifacts/integration-report.json.
# Test dọn schema/object khi kết thúc; không dùng photoId test để truy vấn DB sau đó.
# npm run cleanup chỉ dọn operation đến hạn, không bỏ qua lease đang hoạt động.'''

slides = []


def add(title, lead, body, timing, speech, actions, evidence, caution, sources, commands=(), appendix=False):
    slides.append(dict(title=title, lead=lead, body=body, timing=timing, speech=speech,
                       actions=actions, evidence=evidence, caution=caution,
                       sources=sources, commands=commands, appendix=appendix))


add('LUMA / Photo Gallery', 'BLOCK 11 · Upload, xử lý và phân phối ảnh end-to-end',
    '<div class="cover-layout"><div><p class="hero">Một ảnh.<br>Nhiều kích thước.<br>Đủ bằng chứng.</p>'
    '<p class="scope">Khách xem gallery · Thành viên upload<br>Chủ ảnh sửa mô tả và xóa ảnh của mình</p>'
    '<div class="cover-topics"><span>10 slide chính + 4 phụ lục</span><span>12–15 phút</span></div></div>'
    '<div class="cover-shots">' + fig('desktop-feed.png', 'Desktop · Minh họa từ browser test', 'desktop-shot')
    + fig('mobile-feed.png', 'Mobile · Minh họa từ browser test', 'mobile-shot') + '</div></div>',
    '0:35',
    'Em trình bày đường đi của một ảnh: nhận request, kiểm tra và chuẩn hóa, lưu file và metadata, sau đó browser chọn bản phù hợp. Mỗi nhóm sẽ có bằng chứng ở Network, DB hoặc storage. Ảnh giao diện trong slide được chụp từ browser test dùng dữ liệu giả lập.',
    ['Chuẩn bị tab app trên đúng APP_ORIGIN, tab slide, DevTools, Supabase SQL Editor và terminal.', 'Giới thiệu khách xem công khai, thành viên upload; chỉ chủ ảnh được sửa/xóa.'],
    'Phạm vi sử dụng và điểm vào của demo; ảnh UI là minh họa, chưa phải bằng chứng DB/S3 thật.',
    'Không có album, like/comment hoặc bonus chỉnh sửa nội dung ảnh. API/schema độc lập với block10.',
    ['../README.md', '../web/src/App.tsx'])

diagram('architecture.svg', 'Luồng ghi và đọc do Express điều phối', [
    ('GHI · CÁC BƯỚC DO API ĐIỀU PHỐI', [('Browser', 'POST multipart + mô tả'), ('Multer → Sharp', 'Nhận, kiểm tra, sinh WebP'), ('SeaweedFS', 'API ghi đủ object S3'), ('PostgreSQL', 'API commit metadata')]),
    ('ĐỌC · URL MEDIA CÙNG ORIGIN', [('Browser', 'GET gallery → URL media'), ('Express + DB', 'Kiểm ảnh published'), ('SeaweedFS', 'API đọc object theo key'), ('Browser', 'Nhận stream image/webp')])
], 'Bucket private · Browser không có S3 credentials · Mũi tên mô tả thứ tự nghiệp vụ, không phải S3 ghi DB.')
add('File ảnh và metadata nằm ở đâu?', 'Hai nơi lưu trữ, một API điều phối việc công bố ảnh',
    fig('architecture.svg', 'File WebP ở SeaweedFS; Photo/PhotoVariant ở PostgreSQL trên Supabase.', 'diagram')
    + '<div class="callout">DB giữ <strong>storage key</strong>. Express tạo URL <code>/media/:id/:width.webp</code> và stream ảnh.</div>',
    '0:55',
    'Supabase chỉ cung cấp PostgreSQL cho ứng dụng. SeaweedFS giữ bytes WebP và chạy trên Docker volume bền vững. Browser gọi /api và /media cùng origin; Express dùng credentials ở server để đọc bucket private. Hai hàng trong hình là thứ tự nghiệp vụ do API thực hiện.',
    ['Chỉ vào hai luồng ghi và đọc.', 'Nhấn mạnh ảnh chỉ xuất hiện sau khi ghi đủ object và commit DB thành công.'],
    'Sơ đồ được dựng theo code; khi demo sẽ xác nhận bằng cùng photoId ở slide 6.',
    'SeaweedFS trên máy A không tự chia sẻ object với SeaweedFS máy B dù hai app dùng chung Supabase.',
    ['../api/src/lifecycle.ts', '../api/src/repository.ts', '../api/src/storage.ts', '../compose.yaml'])

add('Một request, nhiều kết quả', 'File lỗi được tách riêng; lỗi cấu trúc hoặc tổng request hủy toàn batch',
    '<div class="fact-row"><div><strong>1–5</strong><span>file / request</span></div><div><strong>10 MiB</strong><span>tối đa / file</span></div><div><strong>55 MiB</strong><span>tổng request</span></div><div><strong>40 MP</strong><span>tối đa / ảnh</span></div></div>'
    + table(['Phạm vi', 'Ví dụ', 'Kết quả'], [
        ['File', 'Quá byte, giả, hỏng, quá pixel', 'HTTP 200 + <code>results[index].error</code>'],
        ['Request', '0/6 file, sai multipart / metadata', 'HTTP 400 · Không công bố ảnh nào'],
        ['Request', 'Tổng bytes vượt giới hạn', 'HTTP 413 · Không công bố ảnh nào']
    ])
    + '<div class="callout"><strong>Custom storage Multer:</strong> quá 10 MiB → bỏ buffer, đọc bỏ phần còn lại, tiếp tục file kế tiếp.</div>',
    '0:55',
    'Ngưỡng là tối đa, nên file đúng 10 MiB vẫn được nhận nếu nội dung hợp lệ. Custom storage giữ tối đa ngưỡng byte cho mỗi file. Khi vượt, engine giải phóng buffer và tiêu thụ phần còn lại để parser đọc tiếp. Meter độc lập giới hạn tổng bytes thực, kể cả chunked. Chỉ bắt đầu xử lý và lưu ảnh sau khi nhận xong request hợp lệ về cấu trúc.',
    ['Phân biệt lỗi từng file với lỗi toàn request.', 'Nếu hỏi sâu về Multer, mở upload-storage.ts hoặc phụ lục A2.'],
    'Response có index và tên file; không dựa vào tên để ghép kết quả vì tên có thể trùng.',
    'UI lọc file quá dung lượng trước khi gửi. Muốn chứng minh FILE_TOO_LARGE tại server phải dùng request trực tiếp trong A2. Giới hạn là mặc định, cần đối chiếu cấu hình demo.',
    ['../api/src/upload-storage.ts', '../api/src/multipart.ts', '../api/src/config.ts', '../api/src/app.ts'])

add('Demo upload: 5 file trong 1 request', 'Ba ảnh hợp lệ được lưu; hai file lỗi có kết quả riêng',
    '<div class="cols upload-layout"><div>' + table(['index', 'File', 'Mong đợi'], [
        ['0', '<code>valid.jpg</code>', '<span class="result ok">Thành công</span>'],
        ['1', '<code>valid-transparent.png</code>', '<span class="result ok">Thành công</span>'],
        ['2', '<code>orientation-gps.jpg</code>', '<span class="result ok">Thành công</span>'],
        ['3', '<code>fake.jpg</code>', '<code>INVALID_TYPE</code>'],
        ['4', '<code>truncated.jpg</code>', '<code>CORRUPT_IMAGE</code>']
    ], 'compact') + '</div>' + fig('desktop-upload.png', 'Minh họa form từ browser test; bảng bên trái là kịch bản demo.', 'upload-shot') + '</div>'
    + demo('APP → NETWORK', 'Nhập alt cho từng ảnh → gửi → mở <code>POST /api/photos</code>: Payload và Response.'),
    '2:30',
    'Em chọn năm file và gửi trong một request. Kết quả mong đợi là ba Photo mới, hai file bị từ chối. Mở Payload để thấy năm part photos cùng metadata; mở Response để chỉ ra index, ok, photoId hoặc mã lỗi. HTTP 200 ở đây là request được xử lý; không có nghĩa mọi file đều thành công.',
    ['Từ block11 chạy npm run fixtures trước buổi demo; chuẩn bị sẵn thư mục .runtime/fixtures.', 'Trong app đã đăng nhập, chọn năm file trong bảng; xác nhận thứ tự thực trên form, nhập alt rồi gửi.', 'Network: lọc /api/photos, chọn POST, mở Payload và Response; lưu kết quả cùng thứ tự thực tế.', 'Chọn một photoId thành công để theo dấu; giữ thêm photoId của orientation và PNG để kiểm metadata/alpha.'],
    'Ảnh Network multipart và response từng file; ghi lại photoId cùng metadata, không chụp cookie/CSRF.',
    'Thứ tự file picker có thể khác bảng. Giải thích theo index thực trong form/response. Ảnh chụp form trong slide chỉ là minh họa, không phải kết quả của batch này.',
    ['../web/src/App.tsx', '../api/src/app.ts', '../scripts/make-fixtures.ts', '../api/test/gallery.test.ts'])

add('Chuẩn hóa trước khi công bố', 'Xoay pixel trước khi bỏ EXIF; sinh WebP giữ đúng tỷ lệ',
    '<div class="normalization">' + fig('orientation-raw-pixels.jpg', 'Pixel gốc · 800 × 1200<br>Preview đã bỏ EXIF để thấy chiều pixel thực')
    + '<div class="normalize-arrow">→<span>Sharp<br>autoOrient()<br>bỏ EXIF</span></div>'
    + fig('orientation-normalized.webp', 'Đầu ra processor · 1200 × 800<br>Preview minh họa, chưa phải media từ DB/S3') + '</div>'
    + '<div class="variant-strip"><span>320w</span><span>960w</span><span>min(1600, chiều rộng nguồn)</span><p>Không phóng lớn · Không trùng chiều rộng · Giữ alpha PNG</p></div>'
    + demo('TERMINAL / MEDIA', 'Đọc metadata của fixture và WebP vừa upload; <code>exif</code> đầu ra phải không còn.'),
    '1:20',
    'File orientation-gps.jpg chứa pixel xoay ngang, Orientation=6 và GPS giả lập. Viewer thường tự đọc EXIF nên ảnh gốc nhìn vẫn đứng; điều này không chứng minh server đã xoay. Preview bên trái đã bỏ tag mà không xoay pixel. Preview bên phải được tạo bằng processor thật. Khi nghiệm thu, đọc metadata của media vừa lưu, không chỉ nhìn hai preview.',
    ['So sánh mũi tên và góc A/B/C/D trong hai ảnh.', 'Dùng lệnh metadata ở A3 với photoId orientation từ batch vừa gửi.', 'Với PNG, đọc hasAlpha và xem nền trong suốt ở trang chi tiết.'],
    'Output orientation lớn nhất là 1200×800, không EXIF/Orientation; toàn bộ EXIF bị bỏ nên GPS trong EXIF cũng không còn.',
    'Fixture 1200 px sinh 320/960/1200, không có 1600. Nguồn ≤320 px chỉ có một variant. Chuẩn hóa EXIF khác bonus crop/xoay/lật/khôi phục mà ứng dụng chưa có.',
    ['../api/src/images.ts', '../scripts/make-fixtures.ts'], commands=[('Đọc metadata của media thật', 'bash', METADATA_INSPECT)])

add('Theo dấu cùng một photoId', 'Nối bằng chứng từ response tới DB và object trong bucket',
    '<div class="flow"><div class="node">Response<small><code>results[i].photoId</code></small></div><span class="connector">→</span><div class="node">Photo<small>title · alt · status · kích thước</small></div><span class="connector">→</span><div class="node">PhotoVariant<small>key · width · height · bytes</small></div><span class="connector">→</span><div class="node">SeaweedFS<small>Object key và bytes khớp DB</small></div></div>'
    + table(['Nơi xem', 'Điểm cần đối chiếu'], [
        ['Network', 'Chọn <code>photoId</code> thành công từ chính batch vừa upload'],
        ['PostgreSQL', '<code>Photo.id = PhotoVariant.photoId</code>; key không là đường dẫn tuyệt đối'],
        ['Bucket S3', '<code>photos/&lt;photoId&gt;/&lt;width&gt;.webp</code>; số object khớp số variant']
    ]) + demo('SQL EDITOR + TERMINAL', 'Lấy câu SQL và đoạn LIST object trong phụ lục A3; dùng cùng một ID ở mọi nơi.'),
    '1:40',
    'DB có bản ghi chưa đủ để chứng minh ảnh xem được. Cần object có key tương ứng trong đúng bucket và GET media trả được bytes. Em lấy một photoId từ response vừa upload, truy vấn Photo và các variant, sau đó list đúng prefix trong SeaweedFS. Số variant phụ thuộc chiều rộng nguồn.',
    ['Thay photoId vào ba truy vấn ở A3; chạy SELECT trong Supabase SQL Editor.', 'Chạy LIST object theo prefix trong terminal máy đang chạy API; đối chiếu từng key và số byte.', 'Mở một GET media từ chính photoId này; không dùng ID từ browser test/integration đã dọn.'],
    'Ảnh/log DB và danh sách object có cùng photoId, key, width/height và bytes; không chứa secrets.',
    'DB dùng schema block11. Integration dùng schema test riêng và dọn sau khi xong; photoId test không còn để truy vấn. Nếu có DB row nhưng thiếu object, cần khôi phục/reupload trước demo.',
    ['../api/prisma/schema.prisma', '../api/src/repository.ts', '../api/src/storage.ts'], commands=[('SQL chỉ đọc', 'sql', SQL_INSPECT), ('LIST object chỉ đọc', 'bash', S3_INSPECT)])

add('Browser thực sự tải variant nào?', 'Xem currentSrc và Network, kết hợp chiều rộng ô ảnh với DPR',
    '<div class="cols"><div><h3>Ứng dụng cung cấp lựa chọn</h3>'
    + code('srcset="…/320.webp 320w,\n        …/960.webp 960w,\n        …/1200.webp 1200w"\nsizes="(max-width: 767px)\n       calc(100vw - 32px), 640px"')
    + '<p class="small muted">Ví dụ nguồn 1200 px; descriptor là chiều rộng thật của từng file.</p></div><div><h3>Browser quyết định file tải</h3><ul class="clean-list"><li>Ghi <strong>viewport, slot CSS và DPR</strong>.</li><li>Đọc <code>img.currentSrc</code>, không chỉ <code>src</code>.</li><li>Ảnh đầu eager / high; phía dưới lazy.</li><li><code>width</code>, <code>height</code>, <code>alt</code>, <code>decoding="async"</code>.</li></ul></div></div>'
    + demo('DEVTOOLS · NETWORK + ELEMENTS', 'Thử desktop 1440 px và mobile 390 px, DPR=1; reload riêng mỗi lần để quan sát lựa chọn.'),
    '2:00',
    'Srcset liệt kê file có thật, sizes mô tả chiều rộng ô theo CSS. Browser kết hợp với DPR để chọn file. Cùng một viewport nhưng DPR khác có thể chọn bản khác. Gallery đầu feed rộng tối đa 640 px; lưới ảnh cá nhân có ô nhỏ hơn. Em xem currentSrc và request thật, sau đó chỉ ra loading và không gian đã giữ bằng kích thước/tỷ lệ.',
    ['Network bật Disable cache khi đo lựa chọn variant. Dùng viewport desktop 1440 px, DPR=1; reload, chọn img đầu feed.', 'Chạy đoạn inspect DOM; lưu currentSrc, viewport, DPR và request media.', 'Đổi mobile 390 px, DPR=1; reload hoặc tab mới và lặp lại; có thể mở Ảnh của tôi để thấy ô thumbnail nhỏ hơn.', 'Cuộn để quan sát ảnh dưới dùng lazy; không cam kết file nào tuyệt đối vì browser có thể tái dùng bản lớn đã tải.'],
    'Hai ảnh Network/DOM có viewport và DPR; URL tải thực ứng với một width descriptor tồn tại.',
    'Browser có thể chọn cùng variant ở hai viewport. Không kết luận sai chỉ vì chưa thấy URL đổi. Ảnh phóng to chủ động tải variant lớn nhất; đây khác tải mặc định của feed.',
    ['../web/src/App.tsx', '../web/src/PhotoViewer.tsx'], commands=[('Inspect ảnh đang chọn', 'javascript', DOM_INSPECT)])

add('Media và HTTP cache', 'Mỗi lần dùng lại cần revalidate; trạng thái ảnh được kiểm tra trước 304',
    '<div class="cols"><div><h3>Response media</h3>'
    + code('Content-Type: image/webp\nETag: "<sha256>"\nCache-Control: public,\n  max-age=0, must-revalidate')
    + '</div><div><h3>Conditional GET</h3><ol class="steps"><li>Ảnh còn published + ETag khớp → <strong>304</strong>.</li><li>Không có ETag khớp → stream <strong>200</strong>.</li><li>Ảnh đã ẩn / xóa → <strong>404</strong>, kể cả dùng ETag cũ.</li></ol></div></div>'
    + '<div class="callout">Chính sách hiện tại ưu tiên kiểm lại trạng thái. Không dùng cache <code>immutable</code> dài hạn.</div>'
    + demo('NETWORK · HEADERS', 'Tách bài đo variant khỏi bài kiểm 304; dùng If-None-Match rõ ràng trong ghi chú.'),
    '1:10',
    'Ứng dụng cho phép cache bytes của ảnh công khai nhưng yêu cầu revalidation. ETag là hash của variant. Route media đọc trạng thái DB trước khi so ETag, nên ảnh bị ẩn không nhận 304. Browser có thể hiển thị 200 hoặc cache khi reload theo chế độ của nó; để xác nhận nhánh 304, em gửi conditional GET với ETag đã đọc.',
    ['Mở GET media và chỉ ra Content-Type, ETag, Cache-Control.', 'Trong Console app dùng đoạn conditional GET; Network phải cho thấy request có If-None-Match và response 304.', 'Giữ demoMediaUrl và demoEtag để kiểm lại sau khi xóa ở slide 9.'],
    'Ảnh request/response headers của 200 và 304, cùng một URL/ETag.',
    'Đoạn fetch dùng cache:no-store để kiểm nhánh server có điều kiện rõ ràng, không phải minh họa browser cache tự nhiên. Xóa tại origin không thể thu hồi bytes người xem đã tải.',
    ['../api/src/app.ts', '../api/src/images.ts'], commands=[('Kiểm tra ETag và sau khi xóa', 'javascript', CACHE_INSPECT)])

add('Xóa ảnh: ẩn trước, dọn sau', 'Giữ danh sách key cho đến khi cleanup hoàn tất',
    '<div class="timeline"><div><span class="number">01</span><h3>Ẩn ảnh</h3><p>Kiểm quyền chủ ảnh.<br>Ghi trạng thái deleting và operation trong DB.</p></div><div><span class="number">02</span><h3>Dọn object</h3><p>Xóa từng key của variant.<br>S3 lỗi → lưu trạng thái để thử lại.</p></div><div><span class="number">03</span><h3>Hoàn tất</h3><p>Xóa Photo/PhotoVariant<br>và operation sau khi dọn xong.</p></div></div>'
    + '<div class="callout">API trả <strong>202</strong> sau khi ẩn bền vững; cleanup có thể hoàn tất ngay hoặc chờ thử lại.</div>'
    + demo('APP → NETWORK → DB / S3', 'Xóa chính ảnh đã theo dấu; GET mới phải 404, sau cleanup không còn row và object.'),
    '1:25',
    'Nếu xóa metadata trước rồi S3 lỗi, ứng dụng có thể mất danh sách key cần dọn. Ở đây thao tác ẩn và tạo StorageOperation là một transaction. Gallery và media ngừng công bố trước, sau đó worker dọn object. API 202 nghĩa là đã nhận và ẩn ảnh, không phải lời hứa mọi object đã biến mất ngay lập tức.',
    ['Trước khi xóa, giữ photoId, media URL, ETag và ảnh chụp DB/S3.', 'Trong app vào chi tiết ảnh của mình, xóa và xác nhận; xem DELETE 202 rồi gallery mất ảnh.', 'Gửi GET mới tới URL media cũ kể cả If-None-Match: cần 404.', 'Chạy lại SELECT và LIST theo cùng ID. Nếu cleanup đang chờ, chỉ ra StorageOperation; khi dọn xong không còn metadata/object.'],
    'Trước/sau cùng một photoId: DELETE 202, media 404, DB và object không còn sau cleanup.',
    'Ảnh đã render trong tab khác có thể còn trên màn hình. Cần GET mới, không lấy hình đã cache làm kết luận. Lệnh cleanup chỉ xử lý operation đến hạn; lease mặc định 5 phút.',
    ['../api/src/lifecycle.ts', '../api/src/repository.ts', '../api/src/server.ts'])

diagram('cleanup.svg', 'Bù trừ khi DB lỗi sau khi đã ghi S3', [
    ('KHI GHI ẢNH · KEY ĐƯỢC LƯU TRƯỚC KHI PUT', [('StorageOperation', 'Lưu key dự kiến + lease'), ('S3 PUT', 'Ghi các WebP đã sinh'), ('DB publish lỗi', 'Không công bố Photo'), ('Cleanup', 'Xóa key; lỗi thì retry')]),
    ('KHI TIẾN TRÌNH DỪNG GIỮA CHỪNG', [('Khởi động lại', 'Giữ DB và volume S3'), ('Worker', 'Claim operation đến hạn'), ('Dọn object', 'Theo key đã ghi trong DB'), ('Hoàn tất', 'Xóa operation đã dọn')])
], 'DB transaction không hoàn tác S3 · Không dọn operation đang có lease hợp lệ · Không xóa ảnh đã publish khi mất ACK.')
add('Restart và lỗi lưu: giữ đủ trạng thái', 'Chứng minh bằng request mới và trạng thái DB/storage sau thao tác',
    fig('cleanup.svg', 'Operation tồn tại bền vững để worker tiếp tục sau lỗi hoặc restart.', 'diagram compact-diagram')
    + '<div class="checklist"><span>□ Multipart + results</span><span>□ DB + object keys</span><span>□ Media + currentSrc</span><span>□ EXIF / GPS</span><span>□ Xóa + cleanup</span><span>□ Restart + lỗi lưu</span></div>'
    + '<div class="callout">Kết thúc: đối chiếu bằng chứng <strong>cùng lần chạy</strong>. Báo cáo test hỗ trợ giải thích, không thay thế Network / DB / S3 của demo.</div>',
    '1:30',
    'Để kiểm restart web server, em giữ một ảnh chưa xóa, dừng và chạy lại web/API rồi mở lại gallery và URL media bằng request mới. Đây khác restart riêng SeaweedFS. Với lỗi DB sau S3 PUT, integration script tiêm lỗi ở bước publish, kiểm key đã ghi được dọn. Report đã lưu là một lần kiểm thử riêng; chỉ khẳng định kết quả đúng phạm vi report và phiên bản đã chạy.',
    ['Chuẩn bị trước một ảnh còn tồn tại; lưu URL/ID. Thực sự dừng/chạy lại npm dev hoặc restart api/web Docker.', 'Reload gallery và GET media mới; phiên PostgreSQL và ảnh phải còn.', 'Mở report integration đã chạy trước buổi demo để giải thích fault injection và cleanup; nếu cần chạy lại, dùng A4 sau khi thông báo có thể gián đoạn storage.', 'Dùng checklist để nhắc các bằng chứng cần lưu; chuyển sang phụ lục khi giảng viên hỏi ca sâu.'],
    'Trước/sau restart: cùng ảnh, URL, DB và storage. Lỗi lưu: kiểm key thực trước/sau trong lần kiểm chứng riêng.',
    'Không down -v hoặc đổi kho S3 khi restart. Integration dọn schema test và object, report không phải ảnh chụp DB demo. Không tự gây lỗi trên gallery chính. Bonus chỉnh sửa nội dung ảnh chưa triển khai.',
    ['../scripts/integration-check.ts', '../api/src/lifecycle.ts', '../api/src/server.ts', '../README.md'], commands=[('Restart theo chế độ đang dùng', 'bash', RESTART), ('Kiểm chứng lỗi trên schema test', 'bash', INTEGRATION)])

add('A1 · Ma trận ca kiểm thử', 'Kết quả mong đợi theo contract hiện tại; kiểm thực tế trước khi đánh dấu đạt',
    table(['Ca', 'Kỳ vọng ở API', 'Trạng thái lưu'], [
        ['1 / 5 file hợp lệ', 'HTTP 200; 1 / 5 kết quả thành công', 'Photo + số variant thực tế'],
        ['0 / 6 file; sai multipart', 'HTTP 400', 'Không công bố ảnh nào'],
        ['File giả / thiếu bytes', 'INVALID_TYPE / CORRUPT_IMAGE theo index', 'Chỉ lưu file hợp lệ'],
        ['File >10 MiB / >40 MP', 'FILE_TOO_LARGE / PIXEL_LIMIT theo index', 'Không lưu file bị từ chối'],
        ['Tổng >55 MiB', 'HTTP 413 REQUEST_TOO_LARGE', 'Không công bố ảnh nào'],
        ['EXIF / GPS / alpha', 'Xoay đúng; bỏ EXIF; giữ alpha', 'WebP đúng kích thước'],
        ['Nguồn nhỏ ≤320 px', 'Không upscale; không trùng width', 'Chỉ một PhotoVariant'],
        ['DB/S3 lỗi; restart', 'Dọn hoặc giữ operation để retry', 'Không bỏ quên key cần dọn']
    ], 'matrix') + '<p class="footnote">Ngưỡng cấu hình được. 40 MP = 40.000.000 pixel; lỗi file nằm trong response HTTP 200 của batch hợp lệ.</p>',
    'Phụ lục · khi được hỏi',
    'Bảng là tiêu chí kỳ vọng, không tự chứng nhận mọi ca đã chạy. Unit/API test dùng repository/storage RAM; browser test kiểm UI; integration dùng PostgreSQL và SeaweedFS thật. Cần ghi rõ nguồn bằng chứng và lần chạy.',
    ['Chọn ca giảng viên hỏi và mở đúng test, fixture hoặc request thật.', 'Với ảnh nhỏ, dùng một nguồn nhỏ đã chuẩn bị hoặc ca test pixel limit/no-upscale; không suy ra mọi ảnh đều có ba bản.'],
    'Response và đối chiếu DB/storage cho ca đang thử.',
    'Giới hạn 55 MiB tính cả multipart overhead. File lỗi riêng chỉ giữ được các file khác nếu toàn request vẫn hợp lệ.',
    ['../api/test/gallery.test.ts', '../scripts/make-fixtures.ts', '../api/src/config.ts'], appendix=True)

add('A2 · Gửi request trực tiếp', 'Bỏ qua kiểm tra sớm của UI để quan sát bảo vệ tại server',
    '<div class="cols"><div><h3>Trong Console của app</h3><ol class="steps"><li>Đăng nhập; cài helper trong ghi chú.</li><li><code>demoGallery.pick()</code> chọn file thật.</li><li><code>await demoGallery.send()</code>.</li><li>Mở POST trong Network, đối chiếu index.</li></ol></div><div><h3>Chọn batch kiểm giới hạn</h3>'
    + code('valid.jpg\nover-10mib.jpg\nover-40mp.jpg')
    + '<p class="small">Mong đợi: HTTP 200 với 1 thành công,<br><code>FILE_TOO_LARGE</code> và <code>PIXEL_LIMIT</code>.</p></div></div>'
    + '<div class="callout">Helper lấy CSRF từ bootstrap và dùng cookie hiện tại; để browser tự đặt multipart boundary.</div>'
    + '<p class="footnote">Các đoạn mã ở Ghi chú (N) và SCRIPT.md chỉ chạy khi bạn chủ động dán và gọi. Có thể tạo dữ liệu thật trong gallery demo.</p>',
    'Phụ lục · 2–3 phút nếu chạy',
    'UI chủ động bỏ file quá dung lượng trước khi gửi, nên không thể dùng lựa chọn đó để kết luận server có xử lý đúng. Helper dùng native file picker và gửi trực tiếp. Header Content-Type không được tự đặt khi dùng FormData. Không log bootstrap hoặc token ra màn hình.',
    ['Đăng nhập ở tab app, mở Console, dán helper rồi chọn ba fixture.', 'Gọi send; mở Network để chụp Payload và Response thay vì chỉ chụp console.table.', 'Nếu thử 0/6 file hoặc quá tổng, dùng từng lệnh riêng trong phần ca kiểm bên dưới.'],
    'Một POST multipart thật; file quá byte bị từ chối riêng trong khi valid.jpg vẫn được lưu.',
    'Console phải thuộc đúng app origin. Mọi request upload thành công có thể tạo ảnh; ghi ID và dọn qua UI sau buổi demo. Không dán đoạn mã vào tab slide.',
    ['../api/src/multipart.ts', '../api/src/upload-storage.ts', '../api/src/app.ts'], commands=[('Cài helper bằng native File picker', 'javascript', CONSOLE_UPLOAD), ('Các ca gọi chủ động', 'javascript', CONSOLE_CASES)], appendix=True)

add('A3 · DB, object và metadata', 'Ba kiểm tra chỉ đọc; thay photoId/URL bằng dữ liệu của cùng lần demo',
    '<div class="model-grid"><div class="model"><h3>PostgreSQL</h3><p>Photo<br>PhotoVariant<br>StorageOperation</p><small>SQL Editor · schema block11</small></div><div class="model"><h3>SeaweedFS</h3><p>LIST prefix<br>photos/&lt;photoId&gt;/</p><small>Terminal · key và bytes khớp DB</small></div><div class="model"><h3>Sharp metadata</h3><p>width / height<br>orientation / exif<br>hasAlpha</p><small>Fixture nguồn + media vừa lưu</small></div></div>'
    + '<div class="callout">Lấy lệnh đầy đủ ở <strong>Ghi chú (N)</strong> hoặc <strong>SCRIPT.md</strong>. Không cần đưa credentials vào browser.</div>'
    + '<p class="small muted">Ảnh orientation nguồn 1200 px có bản lớn nhất 1200.webp. Chọn URL thực từ response/Network nếu cấu hình hoặc nguồn khác.</p>',
    'Phụ lục · khi được hỏi',
    'Ba nhóm lệnh dưới đây chỉ đọc trạng thái. SQL dùng schema block11 và chỉ các cột ảnh cần thiết. S3 LIST giới hạn prefix theo UUID được chọn. Metadata được đọc từ bytes media thật; không nhìn EXIF của preview đã bỏ sẵn rồi gọi đó là bằng chứng xử lý.',
    ['Chạy lệnh từ terminal block11 trên máy chứa cấu hình S3 của API.', 'Điền cùng UUID vào SQL và S3; điền URL của ảnh orientation vừa upload vào lệnh metadata.', 'Muốn kiểm alpha, dùng URL WebP của PNG đã upload và đọc hasAlpha; có thể dùng cùng đoạn Sharp để đọc riêng file đó.'],
    'Key và bytes khớp; orientation output không còn, kích thước đã đổi hướng và không có EXIF.',
    'Không chiếu .env, Set-Cookie hoặc request headers có token. Lệnh in key/bytes và metadata, không in config. Nếu demo trên origin khác, thay URL media phù hợp.',
    ['../api/prisma/schema.prisma', '../api/src/storage.ts', '../api/src/images.ts'], commands=[('SQL chỉ đọc', 'sql', SQL_INSPECT), ('LIST object theo photoId', 'bash', S3_INSPECT), ('Metadata nguồn và đầu ra', 'bash', METADATA_INSPECT)], appendix=True)

add('A4 · Lỗi lưu, restart và nguồn', 'Tách kết quả kiểm thử khỏi bằng chứng đang trình diễn',
    table(['Nguồn / thao tác', 'Chứng minh gì', 'Giới hạn'], [
        ['API / unit test', 'Giới hạn, mixed batch, quyền, bù trừ', 'DB và object storage trong RAM'],
        ['Browser test', 'Desktop/mobile, upload, responsive images', 'Ảnh UI là dữ liệu giả lập'],
        ['Integration', 'PostgreSQL + SeaweedFS, lỗi publish, retry', 'Schema/object test được dọn sau chạy'],
        ['Restart web/API thật', 'Gallery và URL media còn hoạt động', 'Giữ nguyên DB, .env và volume'],
        ['Restart SeaweedFS', 'Object còn trên volume', 'Có gián đoạn storage tạm thời']
    ], 'compact')
    + '<div class="callout">Tài liệu gốc: bài tập Photo Gallery · Implementation: README, API, Prisma, frontend và các script test Block 11.</div>',
    'Phụ lục · khi được hỏi',
    'Integration script tiêm lỗi DB ở bước publish sau S3 PUT, kiểm dọn key bằng GET object thật; còn có thử ẩn ảnh khi delete storage lỗi rồi chạy lại cleanup. Tạo lại Express/Prisma trong test không thay thế thao tác dừng và chạy tiến trình web/API thật. Report hỗ trợ giải thích, cần ghi thời điểm và commit khi tự chạy lại.',
    ['Mở scripts/integration-check.ts nếu cần chỉ bước FailPublish và assertions object không còn.', 'Chuẩn bị report trước buổi demo. Không tự tiêm lỗi hay đổi DB URL của gallery chính để trình diễn.', 'Nếu chạy integration có --restart-storage, báo trước và đợi không có upload khác.'],
    'Report hiện có ghi checks và storageRestart; chứng cứ Network/DB/S3 của demo chính phải thu riêng cùng lần chạy.',
    'Report cũ không tự xác nhận code mới. Không nêu ngày/commit không có trong report. CDN không bắt buộc; SeaweedFS là lựa chọn thay local storage được slide cho phép.',
    [SOURCE, '../README.md', '../api/test/gallery.test.ts', '../scripts/browser-check.ts', '../scripts/integration-check.ts'], commands=[('Integration chủ động trước demo', 'bash', INTEGRATION), ('Restart theo môi trường', 'bash', RESTART)], appendix=True)


def render_notes(s):
    sources = ' · '.join(f'<a href="{h(url)}" target="_blank" rel="noopener">{h(url)}</a>' for url in s['sources'])
    out = f'<h3>Thời lượng</h3><p>{h(s["timing"])}</p><h3>Lời trình bày</h3><p>{h(s["speech"])}</p>'
    out += '<h3>Thao tác demo</h3><ol>' + ''.join(f'<li>{h(a)}</li>' for a in s['actions']) + '</ol>'
    out += f'<h3>Bằng chứng cần lưu</h3><p>{h(s["evidence"])}</p><h3>Lưu ý</h3><p>{h(s["caution"])}</p>'
    for label, language, text in s['commands']:
        out += f'<h3>{h(label)}</h3><p class="command-label">{h(language)} · Chạy chủ động ở đúng cửa sổ</p>' + code(text)
    return out + f'<h3>Nguồn đối chiếu</h3><p>{sources}</p>'


def build():
    required = ['desktop-feed.png', 'mobile-feed.png', 'desktop-upload.png', 'orientation-raw-pixels.jpg', 'orientation-normalized.webp']
    for name in required:
        if not (P / 'assets' / name).is_file():
            raise FileNotFoundError(f'Thiếu asset cục bộ đã biên tập: {name}. Không tự lấy từ artifacts hay chạy dịch vụ.')
    assert len(slides) == 14 and sum(not s['appendix'] for s in slides) == 10
    out = ['<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Block 11 · LUMA / Photo Gallery</title><link rel="icon" href="data:,"><link rel="stylesheet" href="styles.css"><script src="slides.js" defer></script></head><body><div class="progress"><div id="progress"></div></div><main class="stage"><div class="deck">']
    script = ['# Block 11 — LUMA / Photo Gallery\n\n10 slide chính + 4 phụ lục · 12–15 phút.\n\nGhi chú và lệnh sinh cùng nguồn với index.html. Các lệnh dưới đây là hướng dẫn chạy chủ động; mở deck không gửi request hoặc kết nối DB/S3. Các ảnh UI là minh họa từ browser test; các bảng kết quả là kỳ vọng, không phải log nghiệm thu.\n']
    for i, s in enumerate(slides, 1):
        if (P / 'evidence.html').is_file():
            s = {**s, 'sources': [*s['sources'], 'evidence.html']}
        out.append(f'<section class="slide {"active" if i == 1 else ""}" id="slide-{i}" data-title="{h(s["title"])}" data-appendix="{str(s["appendix"]).lower()}"><div class="masthead"><span>BLOCK 11 / LUMA</span><span>UPLOAD · XỬ LÝ · LƯU TRỮ · PHÂN PHỐI</span></div><h2>{h(s["title"])}</h2><p class="lead">{h(s["lead"])}</p><div class="body">{s["body"]}</div><div class="footer"><span>{"PHỤ LỤC" if s["appendix"] else "DEMO"} · {h(s["timing"])} · React / Express / PostgreSQL / SeaweedFS</span><span>{i:02} / {len(slides)}</span></div><aside class="speaker-notes">{render_notes(s)}</aside></section>')
        script.append(f'## {i}. {s["title"]}\n\n{s["lead"]}\n\n**Thời lượng:** {s["timing"]}\n\n### Lời trình bày\n\n{s["speech"]}\n\n### Thao tác demo\n\n' + '\n'.join(f'{j}. {a}' for j, a in enumerate(s['actions'], 1)) + f'\n\n### Bằng chứng cần lưu\n\n{s["evidence"]}\n\n### Lưu ý\n\n{s["caution"]}')
        for label, language, text in s['commands']:
            script.append(f'### {label}\n\n```{language}\n{text.strip()}\n```')
        script.append('Nguồn: ' + ' · '.join(f'[{url}]({url})' for url in s['sources']))
    out.append('''</div></main><nav class="nav" aria-label="Điều khiển bài trình bày"><button id="previous" type="button" aria-label="Slide trước">Trước</button><span class="counter" id="counter">01 / 14</span><button id="next" type="button" aria-label="Slide tiếp theo">Sau</button><label for="slide-picker" class="live-announcement">Chọn slide</label><select id="slide-picker"></select><button id="notes-toggle" type="button" aria-controls="notes-drawer" aria-expanded="false">Ghi chú (N)</button><button id="appendix" type="button">Phụ lục / Đầu</button><button id="fullscreen" class="optional-control" type="button" aria-pressed="false">Toàn màn hình</button><button id="print" class="optional-control" type="button">In / PDF</button><span class="shortcut">← → chuyển slide</span></nav><aside id="notes-drawer" class="notes-drawer" aria-label="Ghi chú người trình bày" hidden><header><strong>Ghi chú thuyết trình</strong><button id="notes-close" type="button">Đóng (Esc)</button></header><div class="notes-content"></div></aside><div id="announcement" class="live-announcement" role="status" aria-live="polite"></div><noscript>JavaScript đang tắt: cuộn để xem hoặc in toàn bộ slide. Ghi chú ở SCRIPT.md.</noscript></body></html>''')
    if (P / 'evidence.html').is_file():
        out[-1] = out[-1].replace('<span class="shortcut">', '<a class="evidence-link optional-control" href="evidence.html" target="_blank" rel="noopener">Bằng chứng thật ↗</a><span class="shortcut">')
    (P / 'index.html').write_text('\n'.join(out) + '\n', encoding='utf-8')
    (P / 'SCRIPT.md').write_text('\n\n'.join(script) + '\n', encoding='utf-8')
    print('Built 10 main slides + 4 appendices, SCRIPT.md and 2 SVG diagrams; no services accessed.')


if __name__ == '__main__':
    build()
