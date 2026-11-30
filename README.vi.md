# MDHub

[English](README.md) · [Tiếng Việt](README.vi.md)

**MDHub** là nền tảng quản lý và đọc tài liệu Markdown theo dự án, được thiết kế dành cho cá nhân và đội nhóm kỹ thuật thường xuyên làm việc với bộ tài liệu/specs do AI sinh ra.

## Nỗi đau cần giải quyết

Khi dùng AI để tạo product specs, ADR, API contract hay implementation plan, kết quả thu được thường là hàng chục tệp `.md` đan xen nhau. Việc đọc và tra cứu trực tiếp trong trình soạn thảo code hoặc Git repo gặp nhiều bất tiện:

- Khó theo dõi cấu trúc thư mục và bấm nhảy qua lại giữa các liên kết nội bộ.
- Khó tra cứu nhanh một đề mục hoặc tìm kiếm toàn văn trên toàn bộ bộ specs.
- Khó xem các biểu đồ Mermaid, ảnh đính kèm và YAML frontmatter một cách gọn gàng.
- Khó chia sẻ riêng tài liệu của một dự án cho thành viên hoặc đối tác ngoài mà không phải cấp quyền truy cập mã nguồn.

**MDHub** biến mọi thư mục Markdown thành một trình đọc tài liệu trực quan, gọn nhẹ và dễ tra cứu.

## Tính năng hiện có

- **Quản lý Organization & Phân quyền chia sẻ**
  - Đăng ký/đăng nhập bằng Email & Mật khẩu, quản lý phiên và đổi mật khẩu bảo mật.
  - Tạo Organization với các vai trò `owner`, `admin`, `member`.
  - Chia sẻ riêng từng Project cho người ngoài (`viewer`) với cơ chế cô lập truy cập chặt chẽ (`404`).
- **Upload thư mục & Bản chụp nguyên tử (Atomic Snapshot)**
  - Kéo-thả hoặc chọn cả thư mục chứa `.md`, `.markdown` và ảnh `.png`/`.jpg`/`.gif`/`.webp` (tối đa 500 tệp / 50 MiB).
  - Thay thế bản chụp nguyên tử để người đọc không bao giờ thấy dữ liệu dở dang khi đang upload.
  - Tùy chỉnh tệp mở đầu mặc định cho từng Project.
- **Trình đọc Markdown tối ưu cho tra cứu**
  - **Bố cục 3 cột kéo giãn được**: cây thư mục bên trái (lọc nhanh, tooltip đầy đủ đường dẫn), nội dung bài viết ở giữa và Mục lục (`h2`–`h4`) bên phải.
  - **Hỗ trợ Mobile**: ngăn kéo trượt (drawer) cho cây tệp và mục lục trên màn hình nhỏ.
  - **GFM, Frontmatter & Wiki-link**: hiển thị Markdown chuẩn GFM đã khử độc XSS, thẻ Properties gọn gàng cho YAML frontmatter, và hỗ trợ Wiki-link kiểu Obsidian (`[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `[[#heading]]`, `![[image|width]]`).
  - **Biểu đồ Mermaid**: tự động vẽ SVG kèm cuộn chuột phóng to/thu nhỏ tại điểm trỏ, giữ chuột trái kéo di chuyển, kéo chỉnh chiều cao khung, xem toàn màn hình, xem mã nguồn và cô lập lỗi cú pháp từng khối.
  - **Xem ảnh phóng to (Lightbox)**: nhấp vào ảnh để mở modal phóng to/thu nhỏ và kéo xem chi tiết.
  - **Tìm kiếm toàn văn & Nút Back thông minh**: tìm nhanh `Cmd+K` / `Ctrl+K` trên bản chụp hiện hành, kết hợp lịch sử đọc giúp nút Back khôi phục chính xác vị trí cuộn cũ sau khi biểu đồ vẽ xong.
  - **Tùy biến trải nghiệm**: chuyển đổi **Dark / Light theme**, giao diện song ngữ **Tiếng Việt / English**, và tăng giảm cỡ chữ **A- / A+**.

## Chạy ở môi trường Local

### Yêu cầu

- Node.js 22+
- PostgreSQL 16+

### Các bước cài đặt

1. Cài đặt dependencies:

   ```bash
   npm install
   ```

2. Tạo tệp `.env` từ `.env.example` và cấu hình kết nối PostgreSQL:

   ```bash
   cp .env.example .env
   ```

3. Chạy migration cơ sở dữ liệu:

   ```bash
   npm run db:migrate
   ```

4. Khởi chạy server backend và frontend (trên 2 terminal):

   ```bash
   npm run dev:server
   ```

   ```bash
   npm run dev:web
   ```

   Truy cập `http://localhost:5173` (Vite tự động proxy `/api` sang `http://localhost:3000`).

## Triển khai bằng Docker Compose

Hệ thống Docker tách riêng 3 container độc lập:

- `app` (`Dockerfile.web` + `nginx.conf`): Nginx phục vụ giao diện SPA trên cổng `3000:80` và proxy `/api/*` qua mạng nội bộ.
- `server` (`Dockerfile.server`): Node.js API server chạy migration và lắng nghe nội bộ trong mạng `mdhub_internal` (không mở cổng ra mạng ngoài).
- `postgres`: PostgreSQL 16 chỉ nằm trong mạng `mdhub_internal`.

Khởi chạy toàn bộ hệ thống:

```bash
docker compose up -d --build
```

Sau đó mở trình duyệt tại `http://localhost:3000`.

## Giấy phép

Dự án được phát hành theo giấy phép [MIT License](LICENSE).
