-- Pinya Printing · cơ sở dữ liệu D1 (Cloudflare). Chạy một lần.
-- records: mọi dữ liệu dạng JSON (kind = loại, id = mã), giống bảng records cũ bên Supabase.
--   rev: số thứ tự lần ghi, tăng dần, dùng để trang admin kéo thay đổi mới và phát hiện ghi đè.
CREATE TABLE IF NOT EXISTS records (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  phone TEXT,
  pos INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS records_rev ON records (rev);
CREATE INDEX IF NOT EXISTS records_phone ON records (kind, phone);

CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO counters VALUES ('rev', 0), ('order_seq', 0);

-- Tài khoản đăng nhập (admin, Pearly). pass_hash trống: lần đăng nhập đầu kiểm tra mật khẩu cũ bên Supabase rồi lưu lại.
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  pass_hash TEXT,
  admin INTEGER NOT NULL DEFAULT 0,
  pearly INTEGER NOT NULL DEFAULT 0,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS order_codes (
  code TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
-- Ảnh chuyển khoản khách đã tải lên (để kiểm tra khi đặt hàng)
CREATE TABLE IF NOT EXISTS proofs (path TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
