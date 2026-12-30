/**
 * Google Drive Direct Resumable Upload Broker (Google Apps Script)
 *
 * Cơ chế hoạt động:
 * 1. Trình duyệt gửi metadata (tên file, dung lượng, MIME) lên Script này.
 * 2. Script chạy với tư cách CHỦ SỞ HỮU (Execute as: Me), tạo phiên Resumable Upload
 *    trực tiếp vào thư mục Google Drive của chủ sở hữu và trả về DUY NHẤT URL phiên upload
 *    (KHÔNG BAO GIỜ lộ OAuth access token ra trình duyệt).
 * 3. Trình duyệt đẩy file thẳng lên máy chủ Google Drive với tốc độ tối đa, không giới hạn
 *    dung lượng, tốn 100% dung lượng Drive của chủ sở hữu và 0 MB của người tải lên.
 * 4. Tự động hỗ trợ proxyChunk dự phòng nếu mạng/trình duyệt chặn CORS PUT trực tiếp.
 */

const CONFIG = {
  // BẮT BUỘC: Dán ID thư mục Google Drive của bạn vào đây.
  // Ví dụ link thư mục: https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz
  // Thì FOLDER_ID là: '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  FOLDER_ID: 'PASTE_YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE',

  // TUỲ CHỌN: Đặt mã PIN nếu chỉ muốn người có mã mới upload được.
  // Để trống '' để ai có link cũng upload được ngay.
  UPLOAD_PIN: '',

  // TUỲ CHỌN: Nếu người gửi nhập tên, tự động tạo thư mục con theo tên đó trong thư mục chính.
  ALLOW_SUBFOLDER_BY_NAME: true,

  // TUỲ CHỌN: Bắt buộc người gửi phải nhập tên trước khi upload.
  REQUIRE_UPLOADER_NAME: true,

  // TUỲ CHỌN: Giới hạn các domain web được phép gọi API này.
  // Để mảng rỗng [] để cho phép mọi domain (Cloudflare Pages, GitHub Pages, Vercel, localhost...).
  // Ví dụ: ['https://up-anh.pages.dev', 'https://tenban.github.io']
  ALLOWED_ORIGINS: [],

  // Số file tối đa khởi tạo trong 1 lần gọi batch (giữ phản hồi nhanh < 1 giây).
  MAX_BATCH_SIZE: 20,
};

const DRIVE_RESUMABLE_ENDPOINT =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true';
const ALLOWED_UPLOAD_URL_PREFIX =
  'https://www.googleapis.com/upload/drive/v3/files?';

/**
 * Chạy hàm này 1 lần trong Apps Script Editor (nút Run / Chạy)
 * để cấp quyền Google Drive và kiểm tra FOLDER_ID trước khi Deploy.
 */
function testSetup() {
  if (!CONFIG.FOLDER_ID || CONFIG.FOLDER_ID === 'PASTE_YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
    throw new Error('Bạn chưa điền FOLDER_ID trong biến CONFIG ở đầu file Code.gs!');
  }

  const folder = DriveApp.getFolderById(CONFIG.FOLDER_ID);
  const token = ScriptApp.getOAuthToken();

  Logger.log('OK! Đã kết nối thư mục: ' + folder.getName());
  Logger.log('URL thư mục: ' + folder.getUrl());
  Logger.log('OAuth token hợp lệ: ' + (token ? 'Có' : 'Không'));
}

/**
 * GET handler:
 * - Nếu truy cập với ?ping=1: trả về JSON kiểm tra trạng thái.
 * - Nếu có dán kèm file index.html trong Apps Script: hiển thị giao diện trực tiếp.
 * - Nếu chỉ dùng làm API cho frontend host ngoài (Cloudflare Pages / GitHub Pages): trả về JSON trạng thái.
 */
function doGet(e) {
  const params = (e && e.parameter) || {};

  if (params.ping !== '1') {
    try {
      return HtmlService.createHtmlOutputFromFile('index')
        .setTitle('Tải ảnh lên Google Drive')
        .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    } catch (_) {
      // Không có file index.html trong Apps Script -> trả về JSON health check bên dưới.
    }
  }

  try {
    const folder = getRootFolder_();
    return jsonResponse_({
      ok: true,
      service: 'drive-direct-uploader',
      folderName: folder.getName(),
      pinRequired: Boolean(CONFIG.UPLOAD_PIN),
      allowSubfolder: Boolean(CONFIG.ALLOW_SUBFOLDER_BY_NAME),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err.message || String(err),
    });
  }
}

/**
 * POST handler cho frontend host ngoài (Cloudflare Pages / GitHub Pages / Vercel).
 * Frontend gửi Content-Type: text/plain;charset=utf-8 để tránh CORS preflight.
 */
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    return jsonResponse_(processRequest_(body));
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Cho phép gọi qua google.script.run nếu chạy index.html trực tiếp trong Apps Script.
 */
function handleClientRequest(payloadJson) {
  try {
    const body = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson || {};
    return JSON.stringify(processRequest_(body));
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Xử lý trung tâm cho mọi request từ client.
 */
function processRequest_(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  const origin = sanitizeOrigin_(body.origin);
  if (
    Array.isArray(CONFIG.ALLOWED_ORIGINS) &&
    CONFIG.ALLOWED_ORIGINS.length > 0 &&
    CONFIG.ALLOWED_ORIGINS.indexOf(origin) === -1
  ) {
    return { ok: false, error: 'ORIGIN_NOT_ALLOWED' };
  }

  const action = body.action || 'initBatch';

  if (action === 'ping') {
    const folder = getRootFolder_();
    return {
      ok: true,
      folderName: folder.getName(),
      pinRequired: Boolean(CONFIG.UPLOAD_PIN),
      allowSubfolder: Boolean(CONFIG.ALLOW_SUBFOLDER_BY_NAME),
    };
  }

  if (CONFIG.UPLOAD_PIN && String(body.pin || '') !== String(CONFIG.UPLOAD_PIN)) {
    return { ok: false, error: 'PIN_REQUIRED' };
  }

  if (action === 'initBatch') {
    return handleInitBatch_(body, origin);
  }

  if (action === 'proxyChunk') {
    return handleProxyChunk_(body);
  }

  return { ok: false, error: 'UNKNOWN_ACTION' };
}

/**
 * Tạo hàng loạt phiên Google Drive Resumable Upload song song bằng UrlFetchApp.fetchAll.
 * Chỉ trả về URL phiên upload cho từng file, tuyệt đối không trả OAuth token.
 */
function handleInitBatch_(body, origin) {
  const files = Array.isArray(body.files) ? body.files : [];
  if (files.length === 0) {
    return { ok: false, error: 'NO_FILES' };
  }
  if (files.length > CONFIG.MAX_BATCH_SIZE) {
    return { ok: false, error: 'BATCH_TOO_LARGE' };
  }

  if (CONFIG.REQUIRE_UPLOADER_NAME && !sanitizeName_(body.uploader, '')) {
    return { ok: false, error: 'NAME_REQUIRED' };
  }

  const targetFolderId = resolveTargetFolderId_(body.uploader);
  const token = ScriptApp.getOAuthToken();

  const requests = files.map(function (file) {
    const safeName = sanitizeName_(file && file.name, 'file');
    const mimeType = sanitizeMimeType_(file && file.mimeType);
    const size = Math.max(0, Math.floor(Number(file && file.size) || 0));

    const headers = {
      Authorization: 'Bearer ' + token,
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(size),
    };
    if (origin) {
      headers.Origin = origin;
    }

    return {
      url: DRIVE_RESUMABLE_ENDPOINT,
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: headers,
      payload: JSON.stringify({
        name: safeName,
        parents: [targetFolderId],
      }),
      muteHttpExceptions: true,
    };
  });

  const responses = UrlFetchApp.fetchAll(requests);
  const sessions = responses.map(function (res) {
    const code = res.getResponseCode();
    const headers = res.getAllHeaders();
    const location = getHeaderCI_(headers, 'location');
    const acao = getHeaderCI_(headers, 'access-control-allow-origin');

    if ((code === 200 || code === 201) && location) {
      const directCors = Boolean(
        origin && acao && (acao === '*' || acao.toLowerCase() === origin.toLowerCase())
      );
      return {
        ok: true,
        uploadUrl: location,
        directCors: directCors,
      };
    }

    return {
      ok: false,
      status: code,
      error: extractDriveError_(res.getContentText(), code),
    };
  });

  return {
    ok: true,
    sessions: sessions,
  };
}

/**
 * Fallback tự động: chuyển tiếp chunk qua Apps Script nếu trình duyệt/mạng chặn CORS PUT trực tiếp.
 * Chỉ chấp nhận URL thuộc endpoint upload Google Drive v3 (chống SSRF).
 */
function handleProxyChunk_(body) {
  const uploadUrl = String(body.uploadUrl || '');
  if (
    uploadUrl.indexOf(ALLOWED_UPLOAD_URL_PREFIX) !== 0 ||
    uploadUrl.indexOf('uploadType=resumable') === -1 ||
    uploadUrl.indexOf('upload_id=') === -1
  ) {
    return { ok: false, error: 'INVALID_UPLOAD_URL' };
  }

  const mimeType = sanitizeMimeType_(body.mimeType);
  const total = Math.max(0, Math.floor(Number(body.total) || 0));
  const start = Math.max(0, Math.floor(Number(body.start) || 0));
  const end = Math.max(0, Math.floor(Number(body.end) || 0));
  const bytes = body.chunkBase64 ? Utilities.base64Decode(String(body.chunkBase64)) : [];

  const headers = {};
  if (total > 0) {
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + total;
  }

  const res = UrlFetchApp.fetch(uploadUrl, {
    method: 'put',
    contentType: mimeType,
    headers: headers,
    payload: bytes,
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  const resHeaders = res.getAllHeaders();
  const range = getHeaderCI_(resHeaders, 'range');

  if (code === 200 || code === 201) {
    let fileId = '';
    try {
      fileId = JSON.parse(res.getContentText()).id || '';
    } catch (_) {}
    return { ok: true, done: true, status: code, fileId: fileId };
  }

  if (code === 308) {
    return { ok: true, done: false, status: 308, range: range || '' };
  }

  return {
    ok: false,
    done: false,
    status: code,
    error: extractDriveError_(res.getContentText(), code),
  };
}

/**
 * Trả về thư mục gốc và đảm bảo quyền DriveApp được kích hoạt.
 */
function getRootFolder_() {
  if (!CONFIG.FOLDER_ID || CONFIG.FOLDER_ID === 'PASTE_YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
    throw new Error('Chưa cấu hình FOLDER_ID trong Code.gs');
  }
  return DriveApp.getFolderById(CONFIG.FOLDER_ID);
}

/**
 * Tìm hoặc tạo thư mục con theo tên người gửi (dùng LockService tránh tạo trùng khi upload song song).
 */
function resolveTargetFolderId_(uploaderName) {
  const root = getRootFolder_();
  if (!CONFIG.ALLOW_SUBFOLDER_BY_NAME) {
    return root.getId();
  }

  const cleanFolderName = sanitizeName_(uploaderName, '');
  if (!cleanFolderName) {
    return root.getId();
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const existing = root.getFoldersByName(cleanFolderName);
    if (existing.hasNext()) {
      return existing.next().getId();
    }
    return root.createFolder(cleanFolderName).getId();
  } finally {
    lock.releaseLock();
  }
}

function sanitizeName_(raw, fallback) {
  const str = String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  if (!str || str === '.' || str === '..') {
    return fallback;
  }
  return str;
}

function sanitizeMimeType_(raw) {
  const str = String(raw || '').trim().toLowerCase();
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(str)) {
    return str;
  }
  return 'application/octet-stream';
}

function sanitizeOrigin_(raw) {
  const str = String(raw || '').trim();
  if (/^https?:\/\/[a-zA-Z0-9._-]+(:\d+)?$/.test(str)) {
    return str;
  }
  return '';
}

function getHeaderCI_(headers, targetName) {
  if (!headers || typeof headers !== 'object') return '';
  const target = targetName.toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      const val = headers[keys[i]];
      return Array.isArray(val) ? String(val[0] || '') : String(val || '');
    }
  }
  return '';
}

function extractDriveError_(text, code) {
  try {
    const parsed = JSON.parse(text);
    if (parsed && parsed.error && parsed.error.message) {
      return parsed.error.message;
    }
  } catch (_) {}
  return 'HTTP ' + code;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
