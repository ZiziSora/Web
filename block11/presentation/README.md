# Block 11 — LUMA / Photo Gallery

Mở **[index.html](index.html)** bằng Chrome/Edge. Deck chạy từ file local, không cần ứng dụng, server, CDN hoặc Internet. Có **10 slide chính + 4 phụ lục**, dành cho **12–15 phút** gồm thuyết trình và demo. Khung 1280 × 720 và bảng màu kế thừa `block10/presentation`; code và assets được lưu độc lập.

## Điều khiển và dựng lại

- ←/→, ↑/↓, PageUp/PageDown, Space: chuyển slide; Home/End: đầu/cuối.
- Dropdown chọn nhanh; URL `index.html#slide-7` mở trực tiếp slide 7.
- **N** mở ghi chú; **Esc** đóng. Ghi chú chứa lời nói, thao tác, bằng chứng và đoạn mã chạy chủ động. Tab/Shift+Tab giữ focus trong drawer.
- **Phụ lục / Đầu** chuyển đến slide 11 hoặc trở về đầu; fullscreen hoặc F11 khi cần.
- **In / PDF**: chọn lưu PDF, bật background graphics, tắt headers/footers. CSS đặt khổ 16:9; toàn bộ 14 slide được in. Khi tắt JavaScript, vẫn cuộn xem/in toàn bộ slide.

Từ thư mục gốc repository:

```sh
python3 block11/presentation/build.py
node block11/presentation/check.mjs
```

`build.py` là nguồn nội dung duy nhất cho `index.html`, **[SCRIPT.md](SCRIPT.md)** và hai SVG. Nó chỉ đọc assets thuộc presentation, không đọc `.env`, không lấy ảnh từ artifacts, không khởi động app hoặc gọi DB/S3. Sửa nội dung/ghi chú trong builder rồi dựng lại; sửa CSS/JS trực tiếp để đổi giao diện/runtime. Cần Python 3 và Node 22+ với dependencies `block11` đã cài; browser check cần Chrome/Chromium (`CHROME_PATH` nếu cần).

Browser check chỉ mở deck local, kiểm 14 slide ở 1366×768 và 1920×1080, điều hướng, ghi chú, fullscreen, print và no-JS. Nó ghi screenshot, PDF và báo cáo vào `block11/artifacts/presentation/` (gitignore). Không gọi API, không đăng nhập và không sửa DB/S3.

## Chuẩn bị trước buổi demo

1. Chạy app và SeaweedFS theo README Block 11, đăng nhập tài khoản dành cho demo. Dùng đúng `APP_ORIGIN`. Mặc định tập demo trên `http://localhost:5181`; nếu truy cập qua IP LAN bằng HTTP, cần kiểm tra riêng khả năng upload vì UI đang dùng `crypto.randomUUID()` yêu cầu secure context.
2. Trong `block11`, chạy `npm run fixtures`. Chuẩn bị `valid.jpg`, `valid-transparent.png`, `orientation-gps.jpg`, `fake.jpg`, `truncated.jpg`; thêm `over-10mib.jpg`, `over-40mp.jpg` cho phụ lục.
3. Chuẩn bị tab slide, tab app + Network/Elements/Console, Supabase SQL Editor và terminal trong `block11`. Không chiếu `.env`, cookie, CSRF token hoặc credentials.
4. Trong Network bật **Preserve log** để giữ thao tác khi chuyển trang. Chỉ bật **Disable cache** khi đo variant; bài kiểm ETag dùng conditional request riêng trong SCRIPT.
5. Kiểm trước object còn tồn tại trong kho S3 của máy demo, tránh nhầm DB dùng chung với kho ảnh ở máy khác. Giữ một ảnh chưa xóa để chứng minh restart.
6. Nếu cần report mới, chủ động chạy integration trước buổi demo bằng lệnh ở phụ lục A4. Lệnh tạo/xóa schema và object test riêng; `--restart-storage` còn restart SeaweedFS thật. Deck không tự chạy các lệnh này.

## Nhịp trình bày

| Slide | Nội dung | Thời gian gồm giải thích và thao tác |
|---|---|---|
| 1–3 | Giới thiệu, kiến trúc và contract upload | 2:25 |
| 4–6 | Multipart, xử lý ảnh, nối photoId với DB/storage | 5:30 |
| 7–9 | Responsive image, cache, xóa | 4:35 |
| 10 | Restart, cleanup và checklist | 1:30 |
| 11–14 | Phụ lục theo câu hỏi | Ngoài 14 phút chính |

Mỗi nhóm nói ngắn key point rồi chuyển sang công cụ được ghi ở chân nội dung. SCRIPT có đầy đủ thao tác và mã để copy; không cần đọc đoạn mã dài trên máy chiếu. Helper Console có thể upload ảnh thật khi được gọi: dùng tài khoản demo và dọn qua UI sau buổi trình diễn.

## Bộ bằng chứng cần tự thu trong một lần demo

Bộ đã tự động thu trên dịch vụ thật nằm ở **[evidence.html](evidence.html)**, cũng mở bằng nút **Bằng chứng thật ↗** trên deck. Có ảnh chụp panel Chrome DevTools thật (Payload, Response, Headers, Console), JSON đối chiếu và HAR đã lọc dữ liệu xác thực. Các bảng DB/S3 trong Console là kết quả truy vấn thật được in vào Console bởi script; không phải ảnh giao diện Supabase hay một Network UI mô phỏng.

Lần thu chạy app trên schema `block11_test_<hex>` riêng, dùng PostgreSQL và SeaweedFS đã cấu hình; restart một tiến trình API test thật. Chỉ lỗi DB publish/S3 delete được tiêm có kiểm soát qua IPC. Sau khi chụp, script dọn schema và object của chính lần chạy đó; không sửa gallery chính và không restart SeaweedFS. Report ghi thời điểm, commit nền và việc dọn dữ liệu. Vì dữ liệu test đã dọn, các URL trong ảnh không còn là link xem trực tiếp.

Ca retry đưa thời điểm thử lại về đến hạn trong schema test rồi gọi `PhotoService.cleanup` thật; không đo thời gian chờ timer/lease của production. Các panel request được mở rộng để không đưa token WebSocket tạm của Vite trong danh sách request phụ vào ảnh nộp.

Muốn thu lại, chủ động chạy trong `block11` khi SeaweedFS đã hoạt động:

```sh
npm run evidence:capture -- --configured-db
python3 presentation/build.py
```

Lệnh đầu tạo/xóa dữ liệu test trên DB/S3 thật, mở Chrome riêng và thay bộ bằng chứng trong presentation. Nó không đọc profile Chrome cá nhân. Không dùng để benchmark: HAR lược bỏ cookie/token, binary body, auth traffic và số đo timing. Ghi chú dưới đây vẫn là checklist để bạn tự thực hiện nếu giảng viên muốn xem live.

| Nhóm | Cần lưu |
|---|---|
| Upload | Network multipart và response từng index, gồm success và lỗi |
| Metadata/storage | SQL Photo/PhotoVariant và log LIST object cùng photoId/key/bytes |
| Hiển thị | currentSrc, viewport, DPR; srcset/sizes/width/height/loading/alt; headers media |
| EXIF/alpha | Metadata fixture nguồn và media WebP vừa upload; kiểm thêm PNG hasAlpha |
| Xóa | Trước/sau cùng photoId; DELETE 202, GET mới 404; DB và bucket sau cleanup |
| Restart/lỗi lưu | Gallery và URL còn sau dừng/chạy lại server; kiểm bù trừ object khi DB publish lỗi |

Giữ cùng `photoId` để nối Network → DB → storage. Batch picker có thể đổi thứ tự file; ghi index thực. Report integration là lần kiểm chứng riêng; test xóa schema và object khi kết thúc nên không truy vấn các ID trong report ở gallery chính.

## Nguồn và giới hạn bằng chứng

- Ba PNG giao diện trong `assets/` được sao chép từ `artifacts/browser/`: browser test dùng repository/storage RAM, nhân vật và ảnh giả lập. Nhãn **“Minh họa từ browser test”** được giữ trên slide. Đây không phải ảnh DB/S3 thật.
- Hai preview orientation được sao chép từ `.runtime/fixtures/previews/`: pixel gốc bỏ EXIF để nhìn thấy hướng thật và đầu ra của ImageProcessor. Không thay bằng chứng đọc media vừa upload.
- Hai SVG tự dựng theo luồng trong code. Không dùng ảnh/sơ đồ bên ngoài hoặc QR, token, tài khoản thật.
- Các bảng “mong đợi” là tiêu chí nghiệm thu, không tự đánh dấu đã đạt. Deck không nhập report hiện có hoặc tự tuyên bố ngày/commit chạy test.
- Nguồn đối chiếu nằm trong ghi chú từng slide: README Block 11, API, Prisma, frontend, fixture và các script kiểm thử. [Bài tập gốc](https://pub.nndkhoa9.win/web/week9/block10-photo-gallery-deck.html).
- SeaweedFS thay local filesystem theo lựa chọn S3 trong bài tập. CDN không bắt buộc; bonus chỉnh sửa crop/xoay/lật/khôi phục chưa triển khai. Chuẩn hóa EXIF không phải bonus.

Để phân phối slide, giữ toàn bộ thư mục presentation, gồm `assets/`. Các link nguồn mã và ứng dụng cần repository/app khi mở; riêng phần trình chiếu, ghi chú và In/PDF vẫn hoạt động độc lập.
