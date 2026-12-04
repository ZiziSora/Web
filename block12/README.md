# Block12 · Chat nhiều phòng theo thời gian thực

**Phòng chung** và **Góc học tập** có lịch sử riêng. Nhập tên hiển thị trong từng tab, chọn phòng, rồi gửi văn bản định dạng hoặc một ảnh. Demo dùng một tiến trình API trên máy local. Hai bài Block11 và Block12 có thể chạy song song.

## Chạy trên máy local

Cần Node.js từ 22.12, npm, dự án Supabase có kết nối PostgreSQL và Docker Compose v2 để chạy SeaweedFS theo cấu hình của repo.

```sh
cd block12
npm ci
npm run setup
```

Sửa `.env` vừa được tạo. Đặt `DATABASE_URL` theo chuỗi kết nối Supabase, dùng `schema=block12` và SSL. Dùng **Session pooler** cổng 5432 nếu máy chỉ có IPv4. Với Transaction pooler ở `DATABASE_URL`, đặt thêm kết nối trực tiếp hoặc Session pooler trong `DIRECT_URL` cho migration. URL chứa mật khẩu phải mã hóa ký tự đặc biệt. Giữ `SESSION_SECRET` giữa các lần khởi động để các phiên hiện có tiếp tục dùng được cookie.

Nếu Node báo `self-signed certificate in certificate chain`, tải CA từ **Database Settings → SSL Configuration** của Supabase. Đặt biến môi trường `NODE_EXTRA_CA_CERTS` bằng đường dẫn tuyệt đối tới CA trước khi khởi động Node. Ví dụ trong PowerShell dùng `$env:NODE_EXTRA_CA_CERTS = (Resolve-Path .runtime/prod-ca-2021.crt).Path` sau khi đặt tệp ở đường dẫn đó. [Hướng dẫn SSL của Supabase](https://supabase.com/docs/guides/platform/ssl-enforcement)

```sh
docker compose up -d --wait seaweedfs
npm run db:deploy
npm run storage:init
npm run dev
```

| Thành phần | Địa chỉ hoặc tên mặc định |
| --- | --- |
| Web | `http://127.0.0.1:5182` |
| API/WS | `http://127.0.0.1:3012` |
| SeaweedFS S3 | `http://127.0.0.1:8334` |
| Bucket riêng tư | `block12-chat` |
| Docker volume | `block12_chat-data` |
| PostgreSQL schema | `block12` |

Mở web bằng đúng hostname `127.0.0.1` để khớp `WEB_ORIGIN`. Vite chuyển tiếp HTTP và WebSocket cùng origin với giao diện. `npm run build` tạo đầu ra trong `dist/api` và `dist/web`. Dùng `npm start` để chạy API đã biên dịch. Để xem bản web đã build cùng API đã biên dịch, dùng `npx vite preview --host 127.0.0.1 --port 5182 --strictPort`.

`npm run setup` giữ các giá trị đã điền và tạo thông tin S3 trong `.runtime/s3.json` từ các khóa trong `.env`. Docker mount tệp đó ở chế độ chỉ đọc. Nếu đổi khóa hoặc tên bucket, chạy lại setup và khởi động lại SeaweedFS, rồi chạy `npm run storage:init`.

## HTTP

Mọi yêu cầu dùng cookie `block12_session` sau khi khởi tạo phiên. Các yêu cầu POST cần header `Origin` khớp `WEB_ORIGIN`. Các đường dẫn có `:roomId` cần `X-Join-Id` từ `room.joined`, đúng phòng và cookie của socket đang tham gia. Mã đó hết hiệu lực khi socket rời phòng, đóng kết nối hoặc phiên hết hạn. Tất cả phản hồi API dùng `Cache-Control: no-store`.

| Phương thức và đường dẫn | Dữ liệu |
| --- | --- |
| `POST /api/session` | `204`. Cấp cookie đã ký, HttpOnly, SameSite=Strict, hạn 30 ngày. Cookie có thuộc tính Secure khi cấu hình origin HTTPS. |
| `GET /api/rooms` | `200` với mảng `{ id, name }`. ID là `chung` hoặc `hoc-tap`. |
| `GET /api/rooms/:roomId/history` | `200` với `{ messages, nextAfter, nextBefore }`. Mỗi trang tối đa 50 bản ghi, tăng dần theo `seq`. Mặc định trả trang gần nhất tới `watermark`. Dùng `?after=N` để đọc tiếp từ sau `N` tới `watermark`, hoặc `?before=N` để xem tin trước `N`. Cursor tiếp theo là `null` khi hết trang. |
| `POST /api/rooms/:roomId/uploads` | Multipart, một trường `image` chứa JPEG hoặc PNG tĩnh. `201` với `{ id, expiresAt }`. |
| `GET /api/rooms/:roomId/images/:id` | `200 image/webp` nếu ảnh đã được gắn vào tin trong phòng. |
| Lỗi | JSON `{ code, detail }`. Ví dụ `403 INVALID_JOIN`, `413 FILE_TOO_LARGE`, `415 INVALID_IMAGE`, `503 TEMPORARY_FAILURE`. |

## WebSocket

Kết nối `/ws` sau khi có cookie, từ cùng origin với web. Mỗi khung là một JSON object.

| Hướng | Sự kiện | Trường |
| --- | --- | --- |
| Client → API | `room.join` | `requestId` UUID, `roomId`, `displayName` dài 1–48 ký tự sau khi cắt khoảng trắng. |
| API → Client | `room.joined` | `requestId`, `roomId`, `joinId`, `watermark` là `lastSeq` phía server tại thời điểm đọc phòng. |
| Client → API | `message.send` | `joinId`, `clientMessageId` UUID, `html` tối đa 16 KiB, tùy chọn `uploadId`. Phòng và tên người gửi lấy từ lượt tham gia của socket. |
| API → Client | `message.ack` | `joinId`, `message`. Gửi sau commit, kể cả khi nhận lại UUID với cùng dữ liệu. |
| API → Client | `message.created` | `joinId`, `message`. Gửi cho socket đã vào đúng phòng, gồm socket gửi. |
| API → Client | `error` | `code`, `detail`, cùng `requestId` hoặc `joinId` và `clientMessageId` khi có. |

Một `message` gồm `roomId`, `seq`, `clientMessageId`, `displayName`, `html`, `createdAt` ISO 8601 và `image` (`null` hoặc `{ id, width, height }`). HTML đã lọc là nội dung chuẩn. Tên hiển thị xuất dưới dạng văn bản.

PostgreSQL bảo đảm duy nhất theo `(sessionId, clientMessageId)` và `(roomId, seq)`. Một transaction cấp số phòng, lưu tin và chuyển upload hợp lệ sang `ATTACHED`. Khi gửi lặp, hash dữ liệu gốc dùng để phát hiện thay đổi về phòng, HTML hoặc mã ảnh. `ID_CONFLICT` báo UUID đã được dùng với dữ liệu khác. Xác nhận gửi lặp giữ tên hiển thị ở lần lưu đầu tiên.

Sau commit, API đọc các bản ghi đã lưu để phát và quét lại mỗi giây. Client lấy 50 tin gần nhất lần đầu vào từng phòng trong tab, giữ số thứ tự đã nhận liên tục trong bộ nhớ, rồi đọc bù theo cursor khi đổi phòng hoặc kết nối lại. Sự kiện trực tiếp được đệm cho tới khi liền thứ tự, gộp theo phòng và số thứ tự, và kiểm tra mã tham gia trước khi áp dụng. Tải lại trang lấy lại trang tin gần nhất, nút **Tải tin cũ** đọc các trang trước. Lượt gửi chưa có xác nhận giữ UUID trong `sessionStorage` của tab để dùng nút **Thử lại**.

Ảnh hợp lệ được chuyển thành WebP tối đa 1600 × 1600, bỏ metadata. Upload bắt đầu với bản ghi `WRITING`, trở thành `READY` sau khi object ghi xong. Ảnh chưa gắn hết hạn sau đúng 24 giờ. Worker quét lúc khởi động và mỗi 5 phút, nhận quyền dọn bằng cập nhật có điều kiện sang `DELETING`. Worker thử lại nếu xóa object lỗi. Ảnh gắn tin được phục vụ qua API sau khi kiểm tra lượt vào phòng. Nếu upload lỗi, hộp soạn giữ cả chữ lẫn file để thử lại hoặc bỏ ảnh.

## Lý do chọn thư viện

- **React, Vite và TypeScript** cho giao diện phản hồi nhanh, dev server có proxy HTTP/WS và kiểu dùng chung giữa trình duyệt với API.
- **Express, ws và Prisma** cho luồng HTTP gọn, khung WebSocket JSON trực tiếp, transaction PostgreSQL và migration có thể lặp lại. Bộ đếm nằm trong PostgreSQL giữ thứ tự cả khi API khởi động lại.
- **Tiptap 3 MIT**, tất cả package `@tiptap/*` ở đúng **3.35.1** trong lockfile, bao gồm `@tiptap/core`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit` và các extension phụ thuộc. StarterKit cung cấp đoạn văn, đậm, nghiêng, danh sách và liên kết. [StarterKit](https://tiptap.dev/docs/editor/extensions/functionality/starterkit) · [Giấy phép MIT](https://github.com/ueberdosis/tiptap/blob/main/LICENSE.md)
- **sanitize-html** lọc tại API trước mọi thao tác lưu hoặc phát. Allowlist gồm `p`, `br`, `strong`, `em`, `ul`, `ol`, `li` và `a`. Thuộc tính duy nhất được phép là `href` có URL tuyệt đối HTTP(S). Tin rỗng sau lọc cần ảnh. [Tài liệu sanitize-html](https://github.com/apostrophecms/sanitize-html)
- **Sharp và AWS SDK S3** kiểm tra/giải mã ảnh, chuẩn hóa thành WebP và truy cập bucket SeaweedFS riêng tư qua giao thức đã dùng ở Block11. API kiểm tra chữ ký và PNG động, giới hạn 10 MiB và 40 megapixel. [Sharp input](https://sharp.pixelplumbing.com/api-input/)

## Kịch bản demo

1. Mở ba tab tại `http://127.0.0.1:5182`. Dùng hai tên trong **Phòng chung** và một tên trong **Góc học tập**.
2. Gửi tin đậm và một ảnh từ tab thứ nhất. Quan sát tab thứ hai nhận cả hai. Gửi trả lời từ tab thứ hai.
3. Đổi tab thứ ba sang **Phòng chung** trong lúc hai tab kia gửi thêm tin. Tải lại trang và thử **Tải tin cũ** khi phòng đã có trên 50 tin.
4. Dùng DevTools đưa một tab offline, gửi thêm tin từ tab còn kết nối, rồi đưa tab trở lại online. Xem tin bù theo thứ tự và trạng thái gửi.
5. Chọn file ảnh hỏng để thấy lỗi và bản nháp được giữ. Thử lại với ảnh thật hoặc chọn **Bỏ ảnh**.

## Kiểm thử

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Chạy E2E khi migration và bucket đã sẵn sàng, cổng API và web đang trống. Dùng cơ sở dữ liệu/bucket demo riêng vì bộ kiểm thử ghi tin gắn nhãn, tạo object và cài trigger gây lỗi tạm thời. Biến `BLOCK12_CHROMIUM` có thể trỏ đến Chrome/Chromium có sẵn trên máy. Playwright tự chạy Vite và khởi động API trong tiến trình con. Lỗi được chủ động tạo tại điểm ghi PostgreSQL, lúc commit xong nhưng chưa xác nhận WebSocket, và tại lớp lưu object. Các truy vấn đối chiếu đọc trực tiếp PostgreSQL và lấy bytes từ bucket S3.

### Kết quả ngày 04/12/2026

| Kiểm tra | Kết quả thực tế |
| --- | --- |
| `npm run build` | Thành công với kiểm tra kiểu, build web và biên dịch API. |
| `npm test` | **3/3**. Lọc HTML, chuyển JPEG/PNG sang WebP, loại ảnh giả, hỏng, động và vượt giới hạn. |
| Migration Supabase | Migration đã áp dụng thành công vào schema `block12` qua Session pooler. |
| API đã biên dịch | Smoke test xác nhận cấp cookie, hai phòng, tham gia WebSocket và truy vấn lịch sử PostgreSQL. |
| Playwright với Chrome, Supabase và SeaweedFS 4.55 | **6/6** trong khoảng 2 phút. Chạy SeaweedFS bản Windows qua S3 trên cổng 8334. [Bản SeaweedFS dùng khi kiểm thử](https://github.com/seaweedfs/seaweedfs/releases/tag/4.55) |
| Docker Compose | Chờ xác minh trên máy có lệnh `docker`. |

Playwright đối chiếu nội dung, phòng và số thứ tự trên giao diện với bản ghi PostgreSQL. Kịch bản ảnh kiểm tra bytes WebP trong S3 và yêu cầu ẩn danh bị từ chối. Các kịch bản khác xác nhận rollback giữ nguyên số thứ tự, thử lại sau khi mất ACK dùng UUID cũ, gửi đồng thời chỉ tạo một bản ghi, lượt quét phát được tin đã commit, đọc bù 54 tin theo cursor, và đổi PID khi khởi động lại API. Kịch bản upload xác nhận bản nháp và file còn nguyên sau lỗi, worker thử xóa lại khi S3 lỗi và ảnh đã gắn vẫn đọc được cả khi thời điểm hết hạn cũ đã qua.
