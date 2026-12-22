# Pinya Printing — quy tắc làm việc cho Claude

Chủ shop nhắn bằng tiếng Việt. Trả lời bằng tiếng Việt, ngắn gọn, dễ hiểu, không thuật ngữ nếu không cần.

## Quy tắc bắt buộc (chủ shop dặn)

### 1. Tính năng lạ, chưa từng làm: KHÔNG làm từ số 0
Với chức năng chưa quen thuộc hoặc chưa làm bao giờ trong repo này:
1. Tìm mã nguồn mở trên GitHub (và tài liệu chính thức) để **so sánh ý tưởng** trước.
2. Lập **plan** nêu rõ: tham khảo dự án nào, lấy ý gì, khác gì, các bước, rủi ro.
3. **Gửi plan cho chủ shop duyệt TRƯỚC khi viết code.** Chưa duyệt thì chưa làm.
4. Chỗ nào không chắc, **hỏi chủ shop**, đừng tự đoán.
Chỉ đọc ý tưởng; không chép nguyên mã nếu giấy phép không cho, và ghi nguồn tham khảo trong plan.

### 2. Cải thiện giao diện (cửa hàng + admin): dùng bộ skill `impeccable`
Gửi plan trước khi thực hiện, chờ duyệt, rồi mới sửa.

### 3. Merge
Sau khi chỉnh xong và đã tự kiểm tra thì tự merge vào `main` (chủ shop đã đồng ý "chỉnh xong thì auto merge"). Riêng việc lớn đã nằm trong plan chờ duyệt thì chỉ làm sau khi được duyệt. Trước khi đẩy `main`, luôn `git fetch origin main`, gộp `main` vào nhánh nếu có thay đổi mới.

### 4. Không nhắc lại
- Không giảng về bản quyền ảnh khi nhập ảnh từ link (chủ shop tự lấy từ shop mình nhập hàng).
- Khách không bao giờ được thấy link nguồn ảnh; không lưu link nguồn vào dữ liệu sản phẩm.

## Về dự án
- **Đã gộp về web Tiệm Dứa (22/12/2026):** đơn, sản phẩm, xưởng nằm bên repo `little-store-dua-main` (sổ In ấn, mã PP/DI). `index.html` giờ chỉ chuyển hướng link cũ (`#sp-…`, `#dm-…`, `#don-…`) sang web Dứa. `/admin` chỉ để xem lại; máy chủ khóa mọi đường ghi (`FROZEN` trong `server/api.js`, trả 410), `GET /api/pearly` trả rỗng. Dữ liệu D1/R2 giữ nguyên làm dự phòng, chủ shop chưa bảo thì không xóa. Cửa hàng cũ xem lại trong git (trước 22/12/2026).
- Web tĩnh HTML/CSS/JS thuần, **không build**, chạy trên Cloudflare Pages (dự án `pinyaprinting`): https://pinyaprinting.pages.dev/ (admin: `/admin`). Mỗi lần đẩy `main`, Cloudflare tự build theo lệnh đặt trong cài đặt dự án Pages: `mkdir -p dist && cp -r index.html admin.html assets pearly dist/`, thư mục xuất `dist`. Thêm file/thư mục mới cho web thì chủ shop phải sửa lệnh build đó trong Cloudflare (Settings → Builds). Worker `pinya` cũ và link GitHub Pages cũ đã bỏ. Đường dẫn không có file thì Pages trả về trang chủ (file nội bộ như CLAUDE.md không bị lộ).
- Chế độ catalogue (bật mặc định): khách chỉ xem giá, mẫu, nhắn shop; giỏ hàng/thanh toán ẩn. Xưởng doll là sản phẩm có trường `doll` (giá ¥, tỉ giá `cnyRate` ở Cài đặt). Liên hệ và giá đoàn của xưởng chỉ để trong thẻ xưởng (dữ liệu riêng admin), không ghi vào code.
- Nhánh làm việc: `claude/pinya-printing-web-6xrt0s`. Đẩy lên nhánh rồi `git push origin HEAD:main`.
- `index.html` (cửa hàng), `admin.html`, `assets/` (`pinya.js` dữ liệu + logic + gọi máy chủ, `shop.js`, `admin.js`, `base.css`, `shop.css`, `app.css`, `config.js`), `pearly/` (chỉ còn trang chuyển hướng + `sw.js` tự gỡ; app Pearly ở repo `littledua/pearly`, link https://littledua.github.io/pearly/, đọc tiền Pinya qua `GET /api/pearly`), `HUONG-DAN.md`.
- Máy chủ: Cloudflare Pages Functions. `functions/api/[[path]].js` → `server/api.js` (đăng nhập email+mật khẩu PBKDF2, phiên Bearer; `records` đọc/ghi; khách: `order`, `track`, `action`, `reserve`, `proof`; admin: `image`, `import-images`, `carrier-track`), `functions/img/[[path]].js` phục vụ ảnh R2 `/img/p/...`. Dữ liệu D1 `pinya` (id 411a1a7a-d7d7-4121-a8b8-2def1178cb80, binding `DB`, cấu trúc `server/schema.sql`), kho R2 `pinya-files` (binding `FILES`; `img/p/...` ảnh sản phẩm, `proofs/...` ảnh chuyển khoản riêng tư). Bí mật `TUANVINH_PHONE`/`TUANVINH_PASSWORD` đặt trong Pages → Settings → Variables and Secrets. Không commit `wrangler.toml` (sẽ đè cài đặt binding trên dashboard). Bucket `tiemdua-images` là của Dứa, không đụng.
- Nối web Tiệm Dứa (repo `littledua/little-store-dua-main`, Supabase `aornraushxlloskdcqne`, https://tiemdua.netlify.app): Chuyến CPN bên Dứa có mục "Hàng Pinya đi chung" (`domestic_shipments.pinya_parts`). Dứa gọi `GET /api/link/jobs`, `POST /api/link/cpn` bằng phiên admin Dứa (Pinya kiểm `rpc/is_admin`); phần phí ghi thành phụ phí đơn in `cpn-<id chuyến>` (`linked: 'dua'`, `parts`), không sửa ở Pinya.
- Quản lý Cloudflare qua API api.cloudflare.com (token có quyền D1, R2, Pages; account 4afd85ca23a51e90a156c0ab05969bbf). Chạy thử máy chủ: `wrangler pages dev` trong một bản sao có `wrangler.toml` riêng ở scratchpad.
- `supabase/`: hệ cũ (Supabase dự án sdplwfpmbavcfjfxfecf), giữ làm dự phòng sau khi chuyển; lần đăng nhập đầu của tài khoản chưa có mật khẩu bên Cloudflare sẽ hỏi mật khẩu cũ bên Supabase.
- Không có `config.js` điền sẵn thì chạy chế độ thử bằng localStorage.

## Cách kiểm tra
- Chạy thử bằng `python3 -m http.server <cổng>` rồi Playwright (Chromium có sẵn, `/opt/node22/lib/node_modules/playwright`). Thử cỡ điện thoại 390px (và 320/360) trước, rồi máy tính.
- Tắt server thử khi xong.
- Điện thoại: không để trang tự zoom khi chạm ô nhập (ô nhập tối thiểu 16px).
