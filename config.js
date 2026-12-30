/**
 * Cấu hình cho trang Upload Google Drive.
 * Chỉ cần dán URL Web App từ Google Apps Script (kết thúc bằng /exec) vào GAS_URL.
 */
window.UPLOADER_CONFIG = {
  // BẮT BUỘC: Dán link Web App Google Apps Script của bạn vào đây:
  GAS_URL: 'https://script.google.com/macros/s/AKfycbzOrTmknNnjT0pmE5gk9_dj3iH3ZTFDzljEWDtQop0haYuvd1MiRVZCOE71-JbPm5ymmg/exec',

  // Tiêu đề và dòng mô tả ngắn trên trang
  TITLE: 'Tải ảnh lên',
  SUBTITLE: 'Giữ nguyên chất lượng gốc • Không cần đăng nhập',

  // Hiển thị ô nhập tên người gửi (tự tạo thư mục con theo tên) & bắt buộc nhập trước khi chọn ảnh
  SHOW_NAME_INPUT: true,
  REQUIRE_NAME: true,
};
