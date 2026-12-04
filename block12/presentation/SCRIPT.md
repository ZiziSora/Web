# Block12 – Ghi chú thuyết trình

Thời lượng 11:00. Payload là ví dụ đặc tả. Bảng nghiệm thu mô tả kết quả cần xác minh.

## 01. Chat nhiều phòng · 0:35

Người dùng nhập tên hiển thị, vào phòng và trao đổi giữa nhiều tab. Mỗi phòng giữ lịch sử riêng. Slide mô tả thiết kế đối chiếu với mã hiện có. Các kịch bản chạy toàn hệ thống là tiêu chí nghiệm thu.

## 02. Kiến trúc hệ thống · 1:00

Theo luồng từ tab đến API, rồi tách hai nơi lưu. PostgreSQL là nguồn lịch sử và thứ tự tin. SeaweedFS giữ file ảnh qua giao thức S3 giống Block11. Tệp Compose dành cho SeaweedFS. Supabase cung cấp PostgreSQL, còn cookie phiên do Express cấp.

- [Vite proxy](../vite.config.ts)
- [API và Prisma](../api/server.ts)
- [Compose SeaweedFS](../compose.yaml)
- [S3 tại Block11](../../block11/api/src/storage.ts)

## 03. Mô hình dữ liệu · 0:55

Room có nhiều Message, mỗi Message có thể gắn một Upload. Cập nhật lastSeq, tạo tin và gắn ảnh cùng transaction. Nếu transaction rollback thì số thứ tự cũng rollback. API trả HTML đã lọc và chỉ trả id, chiều rộng, chiều cao cho ảnh.

- [Prisma schema](../prisma/schema.prisma)
- [Lưu và xuất tin nhắn](../api/messages.ts)

## 04. Đặc tả HTTP · 1:05

Ba endpoint dưới cùng yêu cầu cookie và X-Join-Id đúng phòng, gắn với socket đang mở. Riêng request ghi và nâng cấp WebSocket phải có đúng Origin. Lịch sử trả tối đa 50 tin, giới hạn đến watermark của lượt tham gia. Dùng after để bù tin mới, before để xem tin cũ. Ví dụ giả sử watermark là 43. Mã lượt tham gia sai hoặc đã hết hiệu lực trả 403.

Ví dụ đặc tả

```text
GET /api/rooms/chung/history?after=42
X-Join-Id: <mã lượt tham gia>

{"messages":[{"roomId":"chung","seq":43,
  "clientMessageId":"abb1a960-66dd-4a59-be33-6537b53c9656",
  "displayName":"An","html":"<p>Chào cả phòng!</p>",
  "createdAt":"2026-12-04T03:00:00.000Z","image":null}],
 "nextAfter":null,"nextBefore":null}
```

- [HTTP handlers và kiểm tra lượt tham gia](../api/chat.ts)
- [History và Message](../shared/protocol.ts)

## 05. Đặc tả WebSocket · 1:05

room.join dùng requestId để client nhận diện đúng phản hồi khi đổi phòng nhanh. message.send mang joinId nhưng không cần gửi roomId. ACK trả bản ghi chuẩn về tab gửi. Tab gửi có thể thấy cả ACK lẫn sự kiện phát và sẽ gộp chúng theo số thứ tự.

Ví dụ đặc tả

```text
{"type":"message.send",
 "joinId":"8c065f2e-f921-4b39-93d3-b3771d88fd04",
 "clientMessageId":"abb1a960-66dd-4a59-be33-6537b53c9656",
 "html":"<p>Chào cả phòng!</p>"}
```

- [Định nghĩa sự kiện JSON](../shared/protocol.ts)
- [WebSocket handlers](../api/chat.ts)

## 06. Lưu tin trước khi phát · 1:10

Lấy ví dụ tin số 43. Nếu tab gửi rớt mạng sau commit, tin 43 đã nằm trong DB. Khi gửi lại, server so khớp phòng, tên hiển thị, HTML đầu vào và uploadId qua requestHash. Bản ghi cũ được trả lại. Transaction dùng khóa duy nhất để xử lý cả gửi lặp đồng thời.

- [Transaction và chống gửi lặp](../api/messages.ts)
- [ACK và bộ phát](../api/chat.ts)

## 07. Đồng bộ khi kết nối lại · 1:05

Lần đầu mở một phòng, tab lấy 50 tin mới nhất đến watermark. Khi có mốc cũ của phòng, tab đọc các trang sau cursor đến watermark mới. Sự kiện trực tiếp có thể tới trước HTTP, nên giữ riêng đến khi tải bù xong. Kết thúc ví dụ với dãy 43 đến 47 xuất hiện theo thứ tự, mỗi tin một lần.

- [Watermark và truy vấn theo cursor](../api/chat.ts)
- [Tải bù, bộ đệm và retry](../web/chat-client.ts)

## 08. Tiptap và bước sanitize · 1:15

Tiptap khớp bộ định dạng cần có và trả HTML trực tiếp qua getHTML. Quill hoặc Lexical cũng có thể đáp ứng. HTML từ trình duyệt luôn đi qua bộ lọc ở Express. Ví dụ thuộc tính class bị bỏ trong khi strong còn giữ. Chính sách cũng bỏ thuộc tính sự kiện và nội dung nhúng. Mã phiên bản 3.35.1 lấy từ package.json của Block12.

- [Phiên bản hiện có](../package.json)
- [Allowlist sanitize](../shared/content.ts)
- [Tiptap StarterKit](https://tiptap.dev/docs/editor/extensions/functionality/starterkit)
- [Giấy phép MIT](https://github.com/ueberdosis/tiptap/blob/main/LICENSE.md)
- [Quill API](https://quilljs.com/docs/api)
- [Lexical với React](https://lexical.dev/docs/getting-started/react)

## 09. Vòng đời ảnh đính kèm · 1:05

Mỗi tin có tối đa một upload. Backend ghi hàng WRITING trước khi PUT để còn dấu vết dọn nếu thao tác bị ngắt. Worker chạy khi API khởi động và mỗi năm phút. Khi xóa object lỗi, worker thử lại ở lần quét sau. Giữ draft là tiêu chí nghiệm thu của giao diện.

- [Kiểm tra tệp và chuyển WebP](../api/images.ts)
- [Trạng thái và dọn ảnh](../api/uploads.ts)
- [S3 adapter](../api/storage.ts)

## 10. Kịch bản nghiệm thu · 1:05

Đối chiếu cùng clientMessageId và seq giữa Network, giao diện và cơ sở dữ liệu. Sau đó dùng objectKey trong Upload để kiểm tra file trong SeaweedFS. Chạy thêm ca ảnh quá hạn để xác nhận ảnh chưa gắn được dọn còn ảnh đã gắn vẫn có thể xem. Các hàng trên mô tả kết quả mong đợi.

- [Kiểm thử nội dung đã có trong mã](../tests/content.test.ts)

## 11. Giới hạn còn lại · 0:40

Giải thích phạm vi demo một API instance. Trạng thái lượt tham gia có thể mất khi restart, còn history thuộc PostgreSQL và ảnh thuộc volume SeaweedFS. Chỉ công bố ca đã đạt sau khi có đối chiếu HTTP, WebSocket, DB và object trên môi trường chạy thật.

- [Trạng thái lượt tham gia nằm trong tiến trình](../api/chat.ts)
- [Volume SeaweedFS](../compose.yaml)
