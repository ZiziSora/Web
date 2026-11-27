# Luma — Photo Gallery (block11)

Ứng dụng viết mới: React/Vite + Express/TypeScript + Prisma/PostgreSQL + Multer + Sharp + SeaweedFS S3. Gallery công khai; đăng nhập để upload và quản lý ảnh của mình. Giao diện sáng lấy cảm hứng Instagram, feed dọc, lưới ảnh cá nhân và điều hướng mobile.

## Slide và kịch bản demo

Mở [presentation/index.html](presentation/index.html) trực tiếp bằng Chrome/Edge: **10 slide chính + 4 phụ lục**, khoảng **12–15 phút**, dùng thiết kế Block 10. Có ghi chú bằng phím **N**, điều hướng bàn phím và In/PDF. [SCRIPT.md](presentation/SCRIPT.md) chứa lời trình bày, SQL, đoạn Console và lệnh kiểm chứng; [hướng dẫn presentation](presentation/README.md) liệt kê cách chuẩn bị và các bằng chứng cần thu cùng một lần demo. Deck chạy offline và không tự gửi request hay kết nối DB/S3.

[Bộ bằng chứng chạy thật](presentation/evidence.html) có ảnh Chrome DevTools, đối chiếu PostgreSQL/S3 và report/HAR đã loại dữ liệu xác thực. Để chủ động thu lại trên schema test riêng: `npm run evidence:capture -- --configured-db`; sau đó dựng lại slide. Lệnh có upload/xóa dữ liệu test và restart API test, tự dọn schema/object của nó khi xong.

## Chạy local

Cần Node **22.12+**, Docker Compose và PostgreSQL (Supabase). Các lệnh dưới chạy trong `block11`.

```sh
npm ci
npm run setup:local
docker compose up -d --wait seaweedfs
npm run db:deploy
npm run storage:init
npm run dev
```

Web: **http://localhost:5181**. API: http://localhost:3011. Mở web bằng đúng hostname cấu hình `APP_ORIGIN`; không đổi giữa `localhost` và `127.0.0.1` khi đăng nhập/upload. Vite proxy `/api` và `/media`, frontend không chứa database/S3 credentials.

Nếu trước đó đã chạy profile Docker `app`, chuyển về dev bằng các lệnh sau để giải phóng cổng 5181. Chỉ dừng web/API; SeaweedFS và volume dữ liệu vẫn được giữ:

```sh
docker compose --profile app stop web api
npm run dev
```

Không chạy web Docker và Vite dev cùng lúc trên cổng 5181. Khi chuyển ngược sang Docker, nhấn `Ctrl+C` tại terminal chạy dev rồi chạy `docker compose --profile app up -d`.

`setup:local` tạo `.env` riêng nếu chưa tồn tại: chỉ lấy **DATABASE_URL** từ cấu hình block10 (hoặc biến môi trường), đổi sang schema **block11**, sinh secret mới. Không sao chép code, tài khoản, session hay dữ liệu. Nếu không dùng cấu hình cũ, tạo `.env` từ `.env.example`, điền kết nối DB và các secret rồi chạy `setup:local` để tạo `.runtime/s3.json`. Script không in secret và không ghi đè `.env` đã tồn tại.

Với Supabase, dùng kết nối trực tiếp hoặc **session pooler cổng 5432**, bật xác thực TLS theo cấu hình dự án. `DIRECT_URL` tùy chọn cho migrations; runtime dùng `DATABASE_URL`. CLI/runtime chỉ chấp nhận schema `block11` hoặc `block11_test_<hex>`; không sửa schema các bài trước. Các bảng ứng dụng không cần expose qua Supabase Data API.

Đăng ký tài khoản qua web để bắt đầu; không có tài khoản/mật khẩu hardcode và không tự seed dữ liệu. Gallery trống có hướng dẫn upload.

## Chạy bản build và Docker

```sh
npm run build
docker compose --profile app up -d --build
```

Trước đó cần chạy migration và khởi tạo bucket như phần local. Dừng các dev server để giải phóng cổng 5181. Compose mặc định chỉ chạy SeaweedFS; profile `app` thêm API và Nginx phục vụ frontend, vẫn dùng PostgreSQL trên Supabase. Cấu hình demo local dùng `NODE_ENV=development` từ `.env` để cookie hoạt động qua HTTP. Khi triển khai HTTPS, đặt `NODE_ENV=production`, `APP_ORIGIN=https://...`, cấu hình số proxy tin cậy đúng thực tế.

SeaweedFS image được khóa digest. Volume `seaweed-data` giữ **cả dữ liệu volume, master và filer metadata**. S3 yêu cầu credentials, chỉ mở gateway trên loopback; master/filer không publish port. Bucket không public; Express kiểm tra trạng thái ảnh trước khi stream. `docker compose restart seaweedfs` không mất ảnh. `docker compose down` giữ volume; **không dùng `down -v` nếu muốn giữ dữ liệu**. Giữ ổn định `.env` và `.runtime/s3.json` qua restart.

## Quy tắc upload

- Một request `multipart/form-data`: **1–5** file cùng field `photos`; field `metadata` là mảng JSON `{title, alt}` có cùng thứ tự/số lượng. Tiêu đề tùy chọn (160 ký tự), alt bắt buộc (500 ký tự).
- Multer dùng custom storage engine trong RAM: mặc định tối đa **10 MiB/file**, **55 MiB/request** gồm multipart overhead. Khi một file vượt ngưỡng riêng, engine giải phóng buffer của file đó rồi đọc bỏ phần còn lại để tiếp tục nhận các file sau; không ghi file tạm hay gửi ảnh bị từ chối lên S3. Giới hạn tổng đếm byte thực, kể cả transfer chunked. Tối đa hai request upload hoạt động đồng thời; Sharp xử lý tuần tự trong mỗi tiến trình.
- Vượt tổng bytes/count hoặc sai multipart: từ chối **toàn request**, không ghi ảnh. Chỉ xử lý/công bố sau khi nhận đủ và kiểm tra cấu trúc request. Client giữ lựa chọn để sửa/gửi lại.
- Request hợp lệ trả HTTP 200 với kết quả riêng theo index: file quá dung lượng trả `FILE_TOO_LARGE`; các file còn lại được kiểm tra chữ ký JPEG/PNG, tối đa **40 megapixel**, ảnh tĩnh và giải mã nghiêm ngặt. File giả/hỏng/quá pixel cũng trả lỗi riêng; file hợp lệ khác vẫn được lưu. Ngưỡng byte là inclusive: đúng 10 MiB được nhận. Nếu mọi file đều lỗi, `results` vẫn có đủ các mục và không có ảnh nào được lưu.
- Chuẩn hóa EXIF orientation, bỏ metadata (gồm GPS), giữ alpha; tạo WebP rộng 320/960/1600 px, không phóng lớn và không tạo kích thước trùng. Không giữ file gốc. PNG/JPEG thiếu marker kết thúc bị từ chối.
- `MAX_FILE_BYTES`, `MAX_REQUEST_BYTES`, `MAX_PIXELS`, `VARIANT_WIDTHS`, `MAX_ACTIVE_UPLOADS`, `CLEANUP_INTERVAL_MS`, `OPERATION_LEASE_MS` cấu hình tại `.env`. Nginx cho tối đa 260 MiB, API áp dụng giới hạn đã cấu hình nhỏ hơn.

Frontend kiểm tra sớm: khi chọn lẫn ảnh quá dung lượng, bỏ các ảnh quá lớn và báo số lượng, vẫn giữ các ảnh hợp lệ để nhập mô tả và gửi. Preview bằng object URL và giải phóng URL khi bỏ ảnh/đóng form. XHR hiển thị tiến độ **cả request**; sau khi gửi xong hiển thị đang xử lý, rồi kết quả từng file. Chỉ retry các file chưa thành công. Nếu mất kết nối/lỗi chưa xác nhận commit, kiểm tra **Ảnh của tôi** trước khi gửi lại để tránh trùng ảnh; v1 không có cơ chế chống trùng theo idempotency key.

## API và quyền

Response: `{ok:true,data}` hoặc `{ok:false,error:{code,message}}`. Request ghi phải có `Origin` đúng `APP_ORIGIN`, cookie session và `X-CSRF-Token` lấy từ bootstrap. Cookie HttpOnly, SameSite=Lax, Secure trên production; session sống tối đa 7 ngày, ID/CSRF đổi khi đăng nhập. Mật khẩu Argon2id (10–128 ký tự). Auth có rate limit theo IP; bản local dùng bộ đếm trong tiến trình.

| Endpoint | Hành vi |
|---|---|
| `GET /api/auth/session` | Bootstrap cookie/CSRF, trả user hiện tại hoặc null |
| `POST /api/auth/register` | `{displayName,email,password}`, tạo tài khoản và đăng nhập |
| `POST /api/auth/login` | `{email,password}`, tạo session mới |
| `POST /api/auth/logout` | Hủy session và cookie |
| `GET /api/config` | Các giới hạn upload công khai |
| `GET /api/photos?page=1` | 24 ảnh/trang, mới nhất trước, không lộ email |
| `GET /api/me/photos?page=1` | Ảnh của người đăng nhập |
| `GET /api/photos/:id` | Chi tiết ảnh đã công bố |
| `POST /api/photos` | Batch upload, HTTP 200 với `results[]` theo thứ tự file; mỗi mục có `index,name,ok,photoId?` hoặc `error` |
| `PATCH /api/photos/:id` | Chủ ảnh sửa `{title,alt}` |
| `DELETE /api/photos/:id` | Chủ ảnh xóa, HTTP 202 sau khi ẩn bền vững |
| `GET /media/:id/:width.webp` | Stream variant đã công bố, hỗ trợ ETag/304 |

401: chưa đăng nhập; 403: CSRF/quyền sở hữu; 400: multipart/count/metadata không hợp lệ; 413: quá tổng bytes request; 429: giới hạn tần suất/đồng thời. Các lỗi nội dung ảnh nằm trong kết quả từng file. Request auth/metadata không nhận role hay ownerId do client gửi.

`Photo`/`PhotoVariant` lưu metadata và **storage key**, không lưu URL tuyệt đối. Mọi URL dựng tại response. DB ghi `StorageOperation` trước khi PUT, chỉ công bố ảnh sau khi đủ object và transaction DB commit; mất phản hồi commit không kích hoạt xóa trực tiếp. Dọn file phải claim operation còn tồn tại bằng lease, tránh xóa ảnh đã công bố. Xóa ảnh: đánh dấu `deleting` → xóa mọi variant → xóa metadata. S3 lỗi được retry với backoff; không xóa metadata trước khi dọn xong.

Worker chạy sau khởi động và định kỳ; operation của tiến trình chết được thu hồi sau khi lease hết hạn (mặc định 5 phút). Có thể chạy thủ công:

```sh
npm run cleanup
```

Lệnh này chỉ dọn các operation đến hạn, không quét/xóa object tùy ý trong bucket. Log chỉ gồm loại sự kiện/số lượng, không có secret hoặc dữ liệu ảnh.

## Tải ảnh phía client

`srcset`/`sizes` đúng bố cục và mật độ pixel; ảnh đầu feed/chi tiết eager và fetch priority cao, ảnh còn lại lazy; `decoding=async`, kích thước/tỷ lệ giữ sẵn, skeleton và nút thử lại. Profile dùng lưới ba cột crop vuông, feed/chi tiết giữ toàn ảnh. Phân trang 24 ảnh, không infinite scroll. Media trả `Content-Type: image/webp`, ETag và `Cache-Control: public, max-age=0, must-revalidate`; trạng thái công bố luôn được kiểm tra **trước** 304. Ảnh đã tải vào thiết bị người xem không thể bị thu hồi từ xa.

## Kiểm thử và bằng chứng

```sh
npm run typecheck
npm test
npm run build
npm run test:browser
npm run fixtures
npm run test:integration -- --configured-db
# Tùy chọn: kiểm tra dữ liệu còn sau khi restart SeaweedFS, chỉ chạy ở local:
npm run test:integration -- --configured-db --restart-storage
```

- API tests dùng repository/storage trong RAM qua dependency injection, kiểm tra mixed batch, giới hạn, signature/decode, EXIF/GPS/alpha, quyền, media/cache và lỗi DB/S3/commit acknowledgment. Không thay thế kiểm thử dịch vụ thật.
- Browser suite dùng Chrome headless (`CHROME_PATH` tùy chọn), HTTP server test, Vite, repository trong RAM và cảnh quan tự tạo; kiểm tra register/login, reload, upload nhiều ảnh, sửa/xóa, desktop 1440/mobile 390, lazy/srcset và focus modal. Screenshot và báo cáo ở `artifacts/browser/`.
- Integration suite dùng **PostgreSQL/Prisma và SeaweedFS thật**, schema ngẫu nhiên `block11_test_<hex>`, không chạm dữ liệu gallery chính. Cần truyền `GALLERY_TEST_DATABASE_URL` hoặc chủ động bật `--configured-db` để dùng server DB đã cấu hình. Suite tạo rồi xóa schema và các object của riêng nó; báo cáo ở `artifacts/integration-report.json`. `--restart-storage` khởi động lại container local, không chạy khi có người đang upload.
- `npm run fixtures` tạo JPEG/PNG, orientation/GPS giả lập, text đổi đuôi, ảnh thiếu bytes, quá 10 MiB và quá 40 MP ở `.runtime/fixtures/`. Kiểm thử quá byte/pixel có thể gửi qua API để vượt kiểm tra sớm trên UI.
- Fixture có chữ `TOP / UP`, mũi tên và bốn góc màu A/B/C/D để dễ kiểm tra hướng bằng mắt. `orientation-gps.jpg` lưu pixel xoay ngang với EXIF=6; sau chuẩn hóa ảnh phải có chữ đúng chiều, A/B ở trên và C/D ở dưới. So sánh hai file trong `.runtime/fixtures/previews/` để thấy pixel gốc và đầu ra đã chuẩn hóa; trình duyệt có thể tự xoay file gốc theo EXIF. `over-10mib.jpg` là JPEG nhiễu màu thật dưới 40 MP, chỉ vượt giới hạn byte. Chạy lại generator không thay các ảnh đã upload lên gallery; cần upload các file mới.
- Khi nghiệm thu, dùng DevTools Network lưu multipart/response từng file/GET media, kiểm tra `currentSrc` ở viewport/DPR tương ứng và truy vấn `Photo`, `PhotoVariant`, `StorageOperation`. Các báo cáo/screenshot và fixture local được gitignore.

Dependency ảnh dùng Sharp 0.35.5 trở lên. Root package override Effect 3.22.5 trong chuỗi Prisma để áp dụng bản vá mà không hạ major Prisma; lockfile khóa phiên bản cụ thể. Kiểm tra `npm audit --omit=dev` sau khi cập nhật dependency.

Phạm vi v1: local/demo, không có album, carousel, like/comment, admin, email verification hoặc reset password. SeaweedFS thay yêu cầu local filesystem trong slide theo lựa chọn thiết kế; cần đối chiếu tiêu chí chấm bài.
