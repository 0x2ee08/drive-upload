# Drive Direct Uploader

Web app siêu tối giản để mọi người tải ảnh, video hoặc tệp bất kỳ thẳng vào **Google Drive của bạn**:

- **Tốn 100% dung lượng Drive của bạn**, tốn **0 MB** của người tải lên.
- **Người tải lên không cần đăng nhập Google.**
- **Tốc độ tối đa & không giới hạn dung lượng tệp** (ảnh gốc, HEIC, RAW, video 4K nhiều GB): Google Apps Script chỉ tạo phiên **Resumable Upload** (tuyệt đối không lộ OAuth token), còn dữ liệu tệp được đẩy **thẳng từ trình duyệt lên máy chủ Google Drive** song song nhiều luồng (kèm cơ chế tự động dự phòng nếu mạng chặn CORS).
- **Tối ưu cả điện thoại & máy tính**: mở thẳng thư viện ảnh trên iOS/Android, kéo thả cả thư mục hoặc dán `Ctrl+V` trên máy tính, giữ sáng màn hình khi đang tải (Wake Lock), tự động tải tiếp khi rớt mạng giữa chừng.

---

## Cấu trúc thư mục

```text
├── gas/
│   ├── Code.gs            # Code dán vào Google Apps Script
│   └── appsscript.json    # Manifest (tuỳ chọn, chỉ cần nếu dùng clasp)
├── public/
│   ├── index.html         # Giao diện web tối giản (không phụ thuộc thư viện ngoài)
│   └── config.js          # Điền link Apps Script Web App tại đây
└── README.md
```

---

## Bước 1: Tạo Google Apps Script (khoảng 2 phút)

1. Mở Google Drive của bạn, tạo một thư mục nhận ảnh rồi mở thư mục đó lên.
   Nhìn thanh địa chỉ trình duyệt:
   ```text
   https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz
   ```
   Phần sau `/folders/` chính là **`FOLDER_ID`** của bạn.

2. Truy cập [script.google.com](https://script.google.com) → bấm **Dự án mới (New project)**.

3. Xoá toàn bộ code mặc định trong file `Code.gs`, dán toàn bộ nội dung file `gas/Code.gs` vào.

4. Thay `FOLDER_ID` ở đầu file `Code.gs` bằng ID thư mục Drive của bạn:
   ```javascript
   FOLDER_ID: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
   ```
   *(Tuỳ chọn: bạn có thể đặt `UPLOAD_PIN: '1234'` nếu chỉ muốn người có mã mới up được, hoặc để trống `''` để ai có link cũng up được ngay.)*

5. Bấm **Lưu (Ctrl+S / Cmd+S)** → ở thanh công cụ phía trên, chọn hàm **`testSetup`** rồi bấm **Chạy (Run)** để cấp quyền truy cập Google Drive:
   - Chọn **Xem lại quyền (Review permissions)** → chọn tài khoản Google của bạn.
   - Nếu hiện cảnh báo *"Google chưa xác minh ứng dụng này"*, bấm **Nâng cao (Advanced)** → **Đi tới ... (không an toàn)** → **Cho phép (Allow)**.
   - Kiểm tra log bên dưới hiện `OK! Đã kết nối thư mục: ...` là xong.

6. Bấm nút **Triển khai (Deploy)** ở góc phải trên → **Tùy chọn triển khai mới (New deployment)**:
   - Loại: bấm biểu tượng bánh răng chọn **Ứng dụng web (Web app)**.
   - Thực thi với tư cách (**Execute as**): **Tôi (Me)**.
   - Ai có quyền truy cập (**Who has access**): **Bất kỳ ai (Anyone)**.
   - Bấm **Triển khai (Deploy)** → sao chép **URL ứng dụng web** (có dạng `https://script.google.com/macros/s/.../exec`).

> **Mẹo kiểm tra nhanh:** Dán thẳng link `/exec` vừa copy vào trình duyệt. Nếu thấy hiện `{"ok":true,"service":"drive-direct-uploader","folderName":"..."}` là backend đã chạy chuẩn 100%!

*(Lưu ý: Sau này nếu bạn sửa `Code.gs`, hãy vào **Triển khai → Quản lý các bản triển khai → biểu tượng bút chì → Phiên bản mới → Triển khai** để cập nhật bản chạy thật.)*

---

## Bước 2: Gắn link Apps Script vào web

Mở file `public/config.js` và dán link `/exec` vừa lấy được:

```javascript
window.UPLOADER_CONFIG = {
  GAS_URL: 'https://script.google.com/macros/s/XXXXXXXXXXXX/exec',
  TITLE: 'Tải ảnh lên',
  SUBTITLE: 'Giữ nguyên chất lượng gốc • Không cần đăng nhập',
  SHOW_NAME_INPUT: true,
};
```

---

## Bước 3: Host miễn phí tốc độ cao (ai cũng vào được)

File web nằm hoàn toàn trong thư mục `public/` (chỉ vài chục KB, không thư viện ngoài, tải tức thì). Vì tệp người dùng được đẩy **thẳng lên máy chủ Google Drive** chứ không đi qua host web, nên bạn **không bao giờ lo hết băng thông host** — dùng miễn phí vĩnh viễn!

Chọn **1 trong 3 cách** dưới đây (khuyên dùng **Cloudflare Pages** hoặc **GitHub Pages**):

### Cách A: Cloudflare Pages (Nhanh nhất — 30 giây, không cần Git)
1. Đăng nhập miễn phí tại [dash.cloudflare.com](https://dash.cloudflare.com).
2. Vào **Workers & Pages** → **Create** → tab **Pages** → **Direct Upload (Upload assets)**.
3. Đặt tên dự án (ví dụ `up-anh`) → kéo thả thư mục **`public/`** vào → bấm **Deploy site**.
4. Nhận ngay link công khai siêu gọn dạng `https://up-anh.pages.dev` (miễn phí vĩnh viễn, CDN toàn cầu, không giới hạn băng thông, không có thanh cảnh báo Google Apps Script).

### Cách B: GitHub Pages (Miễn phí vĩnh viễn, quản lý bằng Git)
1. Tạo 1 repository công khai trên GitHub và đẩy 2 file trong thư mục `public/` (`index.html`, `config.js`) lên nhánh `main` (hoặc đẩy cả repo và chọn thư mục nguồn).
2. Vào **Settings → Pages** → chọn **Deploy from a branch** → nhánh `main` → bấm **Save**.
3. Sau ~1 phút sẽ có link `https://<ten-github>.github.io/<ten-repo>/`.

### Cách C: Không cần host ngoài (Dùng trực tiếp link Google Apps Script)
Nếu bạn không muốn đăng ký thêm dịch vụ nào:
1. Trong trình soạn thảo Apps Script, bấm dấu **`+` → HTML**, đặt tên đúng là **`index`** (tạo thành `index.html`).
2. Dán toàn bộ nội dung file `public/index.html` vào đó, lưu lại và tạo phiên bản Deploy mới.
3. Gửi thẳng link `/exec` của Apps Script cho mọi người (nhược điểm duy nhất là Google sẽ hiển thị thanh cảnh báo nhỏ ở đầu trang).

---

## Kiểm thử nhanh trên máy trước khi deploy

Bạn có thể chạy server cục bộ ngay trong thư mục dự án:

```bash
python3 -m http.server 8080 --directory public
```

Sau đó mở `http://localhost:8080` trên trình duyệt để thử upload ảnh thật vào Google Drive của bạn trước khi đưa lên Cloudflare Pages / GitHub Pages.
