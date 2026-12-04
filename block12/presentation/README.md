# Block12 – Chat nhiều phòng

Mở [index.html](index.html) trong Chrome hoặc Edge để trình chiếu 11 slide. Deck dùng mẫu 16:9 của Block11 và chạy từ file local. [SCRIPT.md](SCRIPT.md) có ghi chú, nguồn đối chiếu và ví dụ giao tiếp.

- Dùng phím mũi tên, PageUp/PageDown, Space, Home/End hoặc danh sách slide để di chuyển.
- Nhấn **N** để mở ghi chú, **Esc** để đóng. Có nút trình chiếu toàn màn hình và **In / PDF**.
- Khi in PDF, tắt tiêu đề và chân trang của trình duyệt. CSS đặt khổ 16:9. Có thể cuộn và in cả deck khi JavaScript tắt.

Viết nội dung và ghi chú trong `build.py`. Dựng lại và kiểm tra từ thư mục gốc repo.

```powershell
python block12/presentation/build.py
node block12/presentation/check.mjs
```

Công cụ kiểm tra dùng Playwright đã cài trong Block12, tìm Chrome/Edge trên Windows hoặc dùng `CHROME_PATH` nếu được đặt. Ảnh QA và PDF được ghi vào `.cache/block12-presentation/`. Kiểm tra deck chạy riêng với ứng dụng và dịch vụ lưu trữ. Bảng nghiệm thu trong slide mô tả kết quả kỳ vọng cho ứng dụng.
