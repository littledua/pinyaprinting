// Máy chủ của Pinya trên Cloudflare Pages Functions (thay cho Supabase).
// Dữ liệu: D1 (env.DB), ảnh: R2 (env.FILES). Trang web gọi /api/...; ảnh sản phẩm phục vụ ở /img/...
//
// Đăng nhập: email + mật khẩu (băm PBKDF2), trả về mã phiên; trang gửi lại bằng "Authorization: Bearer <mã>".
// Lần đầu một tài khoản đăng nhập (chưa có mật khẩu bên này): kiểm tra mật khẩu cũ bên Supabase rồi lưu lại.
import { track as carrierTrack, UserError } from './carrier.ts';
import { blockedReason, sniffImage } from './extract.ts';
import { UA, safeFetch, readBody, scanImages } from './core.ts';

const OLD_AUTH = 'https://sdplwfpmbavcfjfxfecf.supabase.co/auth/v1/token?grant_type=password';
const OLD_KEY = 'sb_publishable_SUCM5H8OFZYV2nFKc-w9SA_SH8YAVaF';
const ORIGINS = ['https://littledua.github.io', 'https://tiemdua.netlify.app']; // Pearly đọc tiền; web Tiệm Dứa nối chuyến CPN
// Web Tiệm Dứa (Supabase): xác minh admin Dứa bằng phiên đăng nhập của chính họ, đọc chuyến CPN có hàng Pinya đi chung
const DUA_URL = 'https://aornraushxlloskdcqne.supabase.co';
const DUA_KEY = 'sb_publishable_jYjOaekJKJkFb_mRBD7pWQ__kAzGMJ0';
const PUBLIC_KINDS = ['settings', 'category', 'product'];
const SESSION_DAYS = 60;
const MAX_IMG = 5 * 1024 * 1024;

class ApiError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

// ---------- tiện ích ----------
const now = () => Date.now();
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const pad = n => String(n).padStart(12, '0');
export const normPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('84') && d.length === 11 ? '0' + d.slice(2) : d; };
const vnd = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const isUrl = s => /^https?:\/\/\S+\.\S+/i.test(s);

async function pbkdf2(pass, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: iter }, key, 256));
}
async function hashPass(pass) { const salt = randHex(16), it = 100000; return `pbkdf2$${it}$${salt}$${await pbkdf2(pass, salt, it)}`; }
async function checkPass(pass, stored) {
  const [k, it, salt, h] = String(stored || '').split('$');
  if (k !== 'pbkdf2') return false;
  const got = await pbkdf2(pass, salt, +it);
  let diff = got.length ^ h.length;
  for (let i = 0; i < got.length && i < h.length; i++) diff |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return diff === 0;
}

// Mã đơn: PP-YYMM-0001 (tháng theo giờ Việt Nam)
function yymm() {
  const d = new Date(now() + 7 * 3600e3);
  return String(d.getUTCFullYear()).slice(2) + String(d.getUTCMonth() + 1).padStart(2, '0');
}
async function nextOrderId(db) {
  const r = await db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'order_seq' RETURNING value").first();
  return 'PP-' + yymm() + '-' + String(r.value).padStart(4, '0');
}

// Bỏ thông tin nội bộ (xưởng, kho, cân nặng, phí ship) trước khi trả đơn cho khách
export function publicOrder(o) {
  const x = Object.assign({}, o);
  ['factoryId', 'customerId', 'demo', 'unreadAdmin'].forEach(k => delete x[k]);
  if (x.shipping && typeof x.shipping === 'object' && !Array.isArray(x.shipping)) {
    const s = Object.assign({}, x.shipping);
    ['cost', 'warehouseId', 'warehouseName', 'kg'].forEach(k => delete s[k]);
    x.shipping = s;
  }
  x.history = (Array.isArray(o.history) ? o.history : [])
    .filter(h => h && h.jobId == null && !/^(Giao cho xưởng|Bỏ chọn xưởng)/.test(String(h.text || '')))
    .map(h => String(h.text || '').startsWith('Hàng rời xưởng') ? Object.assign({}, h, { text: String(h.text).replace(/ qua .*$/, '') }) : h);
  return x;
}

// Ghi nhiều câu lệnh trong một lượt; câu đầu tăng số thứ tự lần ghi (rev). Trả về rev mới và kết quả từng câu.
const REV = "(SELECT value FROM counters WHERE name = 'rev')";
async function writeBatch(db, stmts) {
  const res = await db.batch([db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'rev' RETURNING value"), ...stmts]);
  return { rev: res[0].results[0].value, res: res.slice(1) };
}
const upsertStmt = (db, r, t) => db.prepare(
  `INSERT INTO records (kind, id, data, phone, pos, created_at, updated_at, rev) VALUES (?, ?, ?, ?, ?, ?, ?, ${REV})
   ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data, phone = excluded.phone, pos = excluded.pos,
   updated_at = excluded.updated_at, rev = excluded.rev`
).bind(r.kind, String(r.id), JSON.stringify(r.data), r.phone || null, +r.pos || 0, t, t);

// ---------- đăng nhập ----------
async function currentUser(req, env) {
  const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.get('Authorization') || '');
  if (!m) return null;
  const th = await sha256(m[1]);
  const u = await env.DB.prepare('SELECT u.email, u.admin, u.pearly, s.expires_at FROM sessions s JOIN users u ON u.email = s.email WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(th, now()).first();
  if (!u) return null;
  // Gia hạn phiên khi còn dưới nửa thời hạn
  if (u.expires_at - now() < SESSION_DAYS * 864e5 / 2) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now() + SESSION_DAYS * 864e5, th).run();
  }
  return u;
}
async function needAdmin(req, env) {
  const u = await currentUser(req, env);
  if (!u || !u.admin) throw new ApiError('Cần đăng nhập quản trị.', 401);
  return u;
}

async function login(req, env) {
  const b = await body(req);
  const email = String(b.email || '').trim().toLowerCase(), pass = String(b.password || '');
  if (!email || !pass) throw new ApiError('Nhập email và mật khẩu.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  const bad = new ApiError('Email hoặc mật khẩu chưa đúng.', 401);
  if (!u) { await pbkdf2(pass, 'x', 100000); throw bad; }
  if (u.locked_until > now()) throw new ApiError('Nhập sai nhiều lần, chờ 15 phút rồi thử lại.', 429);
  let ok = false;
  if (u.pass_hash) ok = await checkPass(pass, u.pass_hash);
  else {
    // Chuyển từ Supabase: hỏi máy chủ cũ xem mật khẩu đúng không, đúng thì lưu mật khẩu (đã băm) bên này
    const r = await fetch(OLD_AUTH, { method: 'POST', headers: { apikey: OLD_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pass }) });
    ok = r.ok;
    if (ok) await env.DB.prepare('UPDATE users SET pass_hash = ? WHERE email = ?').bind(await hashPass(pass), email).run();
  }
  if (!ok) {
    const fails = u.fails + 1;
    await env.DB.prepare('UPDATE users SET fails = ?, locked_until = ? WHERE email = ?')
      .bind(fails >= 8 ? 0 : fails, fails >= 8 ? now() + 15 * 60e3 : 0, email).run();
    throw bad;
  }
  const token = randHex(32);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET fails = 0, locked_until = 0 WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), email, now() + SESSION_DAYS * 864e5)
  ]);
  return { token, email, admin: !!u.admin, pearly: !!u.pearly };
}
async function logout(req, env) {
  const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.get('Authorization') || '');
  if (m) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(m[1])).run();
  return { ok: true };
}
async function me(req, env) {
  const u = await currentUser(req, env);
  return u ? { email: u.email, admin: !!u.admin, pearly: !!u.pearly } : { email: '', admin: false, pearly: false };
}
async function changePassword(req, env) {
  const u = await currentUser(req, env);
  if (!u) throw new ApiError('Cần đăng nhập.', 401);
  const b = await body(req);
  const row = await env.DB.prepare('SELECT pass_hash FROM users WHERE email = ?').bind(u.email).first();
  if (!row.pass_hash || !(await checkPass(String(b.old || ''), row.pass_hash))) throw new ApiError('Mật khẩu cũ chưa đúng.');
  if (String(b.password || '').length < 8) throw new ApiError('Mật khẩu mới cần ít nhất 8 ký tự.');
  await env.DB.prepare('UPDATE users SET pass_hash = ? WHERE email = ?').bind(await hashPass(String(b.password)), u.email).run();
  return { ok: true };
}

// ---------- dữ liệu ----------
const rowOut = r => ({ kind: r.kind, id: r.id, data: JSON.parse(r.data), phone: r.phone, pos: r.pos,
  created_at: new Date(r.created_at).toISOString(), updated_at: pad(r.rev) });

async function getRecords(req, env, url) {
  const u = await currentUser(req, env);
  const admin = !!(u && u.admin) && url.searchParams.get('public') !== '1';
  const since = parseInt(url.searchParams.get('since') || '0', 10) || 0;
  let sql = 'SELECT kind, id, data, phone, pos, created_at, rev FROM records WHERE rev > ?';
  if (!admin) sql += ` AND kind IN (${PUBLIC_KINDS.map(k => `'${k}'`).join(',')})`;
  const { results } = await env.DB.prepare(sql + ' ORDER BY rev, kind, id').bind(since).all();
  return { rows: results.map(rowOut) };
}

// Trang admin gửi thay đổi: xóa, ghi mới/sửa, và đơn hàng có điều kiện (chỉ ghi nếu chưa ai sửa từ lúc tải)
async function saveRecords(req, env) {
  await needAdmin(req, env);
  const b = await body(req);
  const db = env.DB, t = now(), stmts = [], guardIdx = [];
  for (const d of b.dels || []) {
    if (!d.ids || !d.ids.length) continue;
    stmts.push(db.prepare('DELETE FROM records WHERE kind = ? AND id IN (SELECT value FROM json_each(?))').bind(d.kind, JSON.stringify(d.ids.map(String))));
  }
  for (const r of b.guarded || []) {
    guardIdx.push({ i: stmts.length, kind: r.kind, id: r.id });
    stmts.push(db.prepare(`UPDATE records SET data = ?, phone = ?, pos = ?, updated_at = ?, rev = ${REV} WHERE kind = ? AND id = ? AND rev = ?`)
      .bind(JSON.stringify(r.data), r.phone || null, +r.pos || 0, t, r.kind, String(r.id), parseInt(r.ts, 10) || 0));
  }
  for (const r of b.ups || []) stmts.push(upsertStmt(db, r, t));
  if (!stmts.length) return { rev: null, conflicts: [] };
  const { rev, res } = await writeBatch(db, stmts);
  const conflicts = guardIdx.filter(g => !res[g.i].meta.changes).map(g => ({ kind: g.kind, id: g.id }));
  return { updated_at: pad(rev), conflicts };
}

// ---------- khách ----------
async function trackOrders(req, env) {
  const phone = normPhone((await body(req)).phone);
  if (phone.length < 9) return [];
  const { results } = await env.DB.prepare("SELECT data FROM records WHERE kind = 'order' AND phone = ?").bind(phone).all();
  return results.map(r => JSON.parse(r.data)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map(publicOrder);
}

async function reserveCode(req, env) {
  const code = await nextOrderId(env.DB);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM order_codes WHERE used_at IS NULL AND created_at < ?').bind(now() - 7 * 864e5),
    env.DB.prepare('INSERT INTO order_codes (code, created_at) VALUES (?, ?)').bind(code, now())
  ]);
  return code;
}

async function readImage(req) {
  const type = (req.headers.get('Content-Type') || '').split(';')[0].trim();
  const len = +req.headers.get('Content-Length') || 0;
  if (len > MAX_IMG) throw new ApiError('Ảnh quá lớn (trên 5MB).');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_IMG) throw new ApiError('Ảnh trống hoặc quá lớn (trên 5MB).');
  const kind = sniffImage(bytes);
  if (!kind && !/^image\/(heic|heif)$/.test(type)) throw new ApiError('Chỉ nhận ảnh JPG, PNG, WEBP.');
  return { bytes, kind: kind || { ext: 'heic', type } };
}

async function uploadProof(req, env) {
  const { bytes, kind } = await readImage(req);
  const path = 'proofs/' + now().toString(36) + '-' + randHex(6) + '.' + kind.ext;
  await env.FILES.put(path, bytes, { httpMetadata: { contentType: kind.type } });
  await env.DB.prepare('INSERT INTO proofs (path, created_at) VALUES (?, ?)').bind(path, now()).run();
  return path;
}
async function getProof(req, env, url) {
  await needAdmin(req, env);
  const path = url.searchParams.get('path') || '';
  if (!/^proofs\/[A-Za-z0-9._-]{8,80}$/.test(path)) throw new ApiError('Không thấy ảnh.', 404);
  const obj = await env.FILES.get(path);
  if (!obj) throw new ApiError('Không thấy ảnh.', 404);
  return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
}

async function uploadImage(req, env) {
  await needAdmin(req, env);
  const { bytes, kind } = await readImage(req);
  return { url: await putProductImage(env, bytes, kind) };
}
async function putProductImage(env, bytes, kind) {
  const key = 'img/p/' + randHex(7) + '.' + kind.ext;
  await env.FILES.put(key, bytes, { httpMetadata: { contentType: kind.type, cacheControl: 'public, max-age=31536000, immutable' } });
  return '/' + key;
}

// Giá, tên sản phẩm, thời gian in đều lấy từ dữ liệu sản phẩm, không tin dữ liệu khách gửi lên.
async function submitOrder(req, env) {
  const p = (await body(req)).order || {};
  const db = env.DB, t = now();
  const s = k => String(p[k] == null ? '' : p[k]).trim();
  const phone = normPhone(p.phone), name = s('name'), addr = s('address'), social = s('social'), file = s('file'),
    note = s('note'), city = s('city'), code = s('code'), proof = s('proof');
  if (!name || name.length > 200) throw new ApiError('Nhập họ tên người nhận.');
  if (phone.length < 9 || phone.length > 15) throw new ApiError('Số điện thoại chưa đúng.');
  if (!addr || addr.length > 500) throw new ApiError('Nhập địa chỉ nhận hàng.');
  if (!isUrl(file) || file.length > 1000) throw new ApiError('Link file thiết kế chưa đúng.');
  if (social.length > 500 || note.length > 2000 || city.length > 100) throw new ApiError('Nội dung nhập quá dài.');
  if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 30) throw new ApiError('Giỏ hàng trống.');
  if (!/^proofs\/[A-Za-z0-9._-]{8,80}$/.test(proof) || !(await db.prepare('SELECT 1 FROM proofs WHERE path = ?').bind(proof).first()))
    throw new ApiError('Tải lên ảnh chụp chuyển khoản trước khi đặt hàng.');
  if (await db.prepare("SELECT 1 FROM records WHERE kind = 'order' AND json_extract(data, '$.proof') = ?").bind(proof).first())
    throw new ApiError('Ảnh chuyển khoản này đã dùng cho đơn khác.');
  const setRow = await db.prepare("SELECT data FROM records WHERE kind = 'settings' AND id = 'main'").first();
  if (!setRow) throw new ApiError('Shop chưa mở bán.');
  const set = JSON.parse(setRow.data);
  const ids = [...new Set(p.items.map(i => String(i.productId)))];
  const { results } = await db.prepare("SELECT id, data FROM records WHERE kind = 'product' AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  const prods = Object.fromEntries(results.map(r => [r.id, JSON.parse(r.data)]));
  let sub = 0, lead = 0;
  const items = p.items.map(it => {
    const pr = prods[String(it.productId)];
    if (!pr || pr.active !== true) throw new ApiError('Có sản phẩm không còn bán.');
    const v = (pr.variants || []).find(x => x.id === it.variantId);
    if (!v) throw new ApiError('Có phân loại không còn bán.');
    const min = Math.max(1, parseInt(v.minQty, 10) || 1);
    const qty = Math.max(min, parseInt(it.qty, 10) || 0);
    if (qty > 1000000) throw new ApiError('Số lượng quá lớn.');
    const price = Math.round(+v.price || 0);
    sub += price * qty;
    lead = Math.max(lead, parseInt(pr.leadDays, 10) || 7);
    return { productId: String(it.productId), productName: pr.name, catId: pr.catId, variantId: it.variantId, variantName: v.name, price, qty };
  });
  const thr = +set.payThreshold || 1000000;
  const dep = sub < thr ? (parseInt(set.depositLow, 10) || 50) : (parseInt(set.depositHigh, 10) || 70);
  let pay = parseInt(p.payPct, 10) || 100;
  if (pay !== 100 && pay !== dep) pay = 100;
  let id = null;
  if (code) {
    const r = await db.prepare('UPDATE order_codes SET used_at = ? WHERE code = ? AND used_at IS NULL RETURNING code').bind(t, code).first();
    id = r && r.code;
  }
  if (!id) id = await nextOrderId(db);
  const first = Math.round(sub * pay / 100);
  const stmts = [];
  let cust = await db.prepare("SELECT id FROM records WHERE kind = 'customer' AND phone = ? LIMIT 1").bind(phone).first();
  let cid = cust && cust.id;
  if (!cid) {
    cid = 'kh' + randHex(4);
    stmts.push(upsertStmt(db, { kind: 'customer', id: cid, phone, data: { id: cid, name, phone, email: '', company: '', address: addr, city, createdAt: t } }, t));
  }
  const order = {
    id, customerId: cid, status: 'cho_coc', createdAt: t, updatedAt: t, items, name, phone, social, address: addr,
    city: city || 'Hà Nội', file, note, payPct: pay, leadDays: lead, extraFee: 0, extraNote: '', paid1: false, paid1Amount: null,
    balancePaid: false, paidNotice: t, proof, payRef: code || null, produceStart: null, shipping: null, deliveredAt: null, factoryId: null,
    cancelReason: '',
    messages: [{ at: t, from: 'customer', text: `Mình đã chuyển khoản ${vnd(first)} ₫, nội dung ghi ${code || id}. Ảnh chụp chuyển khoản gửi kèm đơn.` }],
    history: [{ at: t, by: 'customer', text: 'Đặt hàng, chọn ' + (pay >= 100 ? 'thanh toán 100%' : 'đặt cọc ' + pay + '%') },
      { at: t, by: 'customer', text: 'Gửi ảnh chụp chuyển khoản' }],
    unreadAdmin: 1, unreadCustomer: 0
  };
  stmts.push(db.prepare(`INSERT INTO records (kind, id, data, phone, pos, created_at, updated_at, rev) VALUES ('order', ?, ?, ?, 0, ?, ?, ${REV})`)
    .bind(id, JSON.stringify(order), phone, t, t));
  await writeBatch(db, stmts);
  return publicOrder(order);
}

// action: message | notify_paid | set_file | cancel | mark_read
async function customerAction(req, env) {
  const b = await body(req);
  const phone = normPhone(b.phone), payload = b.payload || {};
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = phone.length >= 9 && await env.DB.prepare("SELECT data, rev FROM records WHERE kind = 'order' AND id = ? AND phone = ?").bind(String(b.id || ''), phone).first();
    if (!row) throw new ApiError('Không tìm thấy đơn này.');
    const o = JSON.parse(row.data), t = now();
    const push = (k, v) => { o[k] = (Array.isArray(o[k]) ? o[k] : []).concat(v); };
    if (b.action === 'mark_read') {
      if (!(+o.unreadCustomer)) return publicOrder(o);
      o.unreadCustomer = 0;
    } else if (b.action === 'message') {
      const txt = String(payload.text || '').trim();
      if (!txt || txt.length > 2000) throw new ApiError('Tin nhắn trống hoặc quá dài.');
      push('messages', { at: t, from: 'customer', text: txt });
      o.unreadAdmin = (+o.unreadAdmin || 0) + 1; o.updatedAt = t;
    } else if (b.action === 'notify_paid') {
      if (o.status !== 'cho_coc') throw new ApiError('Đơn này không còn chờ thanh toán.');
      const total = (o.items || []).reduce((a, i) => a + (+i.price || 0) * (+i.qty || 0), 0) + (+o.extraFee || 0);
      const first = Math.round(total * (o.payPct == null ? 100 : +o.payPct) / 100);
      o.paidNotice = t;
      push('history', { at: t, by: 'customer', text: 'Báo đã chuyển khoản' });
      push('messages', { at: t, from: 'customer', text: `Mình đã chuyển khoản ${vnd(first)} ₫, nội dung ghi ${o.id}.` });
      o.unreadAdmin = (+o.unreadAdmin || 0) + 1; o.updatedAt = t;
    } else if (b.action === 'set_file') {
      const f = String(payload.file || '').trim();
      if (!isUrl(f) || f.length > 1000) throw new ApiError('Link file chưa đúng.');
      if (['da_giao', 'huy'].includes(o.status)) throw new ApiError('Đơn này không đổi file được nữa.');
      o.file = f;
      push('history', { at: t, by: 'customer', text: 'Cập nhật link file thiết kế' });
      o.unreadAdmin = (+o.unreadAdmin || 0) + 1; o.updatedAt = t;
    } else if (b.action === 'cancel') {
      if (o.status !== 'cho_coc') throw new ApiError('Đơn đã thanh toán, nhắn shop để hủy.');
      if (o.paidNotice) throw new ApiError('Bạn đã báo chuyển khoản, nhắn shop để hủy.');
      o.status = 'huy'; o.cancelReason = 'Khách hủy đơn';
      push('history', { at: t, by: 'customer', text: 'Hủy đơn: Khách hủy đơn' });
      o.updatedAt = t;
    } else throw new ApiError('Thao tác không hợp lệ.');
    const { res } = await writeBatch(env.DB, [env.DB.prepare(`UPDATE records SET data = ?, updated_at = ?, rev = ${REV} WHERE kind = 'order' AND id = ? AND rev = ?`)
      .bind(JSON.stringify(o), t, o.id, row.rev)]);
    if (res[0].meta.changes) return publicOrder(o);
  }
  throw new ApiError('Đơn vừa được cập nhật, thử lại.');
}

// ---------- admin: lấy ảnh từ link, tra kho ----------
async function importImages(req, env) {
  await needAdmin(req, env);
  const b = await body(req);
  if (b.action === 'scan') return { images: await scanImages(String(b.url || '')) };
  if (b.action === 'import') {
    const urls = (Array.isArray(b.urls) ? b.urls : []).filter(u => typeof u === 'string').slice(0, 12);
    if (!urls.length) throw new ApiError('Chưa chọn ảnh nào.');
    const referer = typeof b.referer === 'string' ? b.referer : '';
    const saved = []; let failed = 0, lastError = '';
    for (let i = 0; i < urls.length; i += 3) {
      const part = await Promise.allSettled(urls.slice(i, i + 3).map(async u => {
        const headers = { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' };
        if (referer && !blockedReason(referer)) headers.Referer = referer;
        const { res } = await safeFetch(u, headers, 15000);
        if (!res.ok) throw new Error('Ảnh trả về lỗi ' + res.status);
        if (parseInt(res.headers.get('content-length') || '0', 10) > MAX_IMG) { await res.body?.cancel(); throw new Error('Ảnh quá lớn (trên 5MB).'); }
        const bytes = await readBody(res, MAX_IMG, false);
        const kind = sniffImage(bytes);
        if (!kind) throw new Error('Định dạng ảnh không hỗ trợ (chỉ JPG, PNG, WEBP).');
        return putProductImage(env, bytes, kind);
      }));
      part.forEach(r => { if (r.status === 'fulfilled') saved.push(r.value); else { failed++; lastError = String(r.reason?.message || r.reason); } });
    }
    return { saved, failed, lastError };
  }
  throw new ApiError('Thao tác không hợp lệ.');
}

async function trackCarrier(req, env) {
  await needAdmin(req, env);
  const b = await body(req);
  const codes = [...new Set((Array.isArray(b.codes) ? b.codes : []).map(c => String(c).trim().toUpperCase()).filter(Boolean))].slice(0, 20);
  if (!codes.length) return { results: [] };
  try { return await carrierTrack(codes, env); }
  catch (e) { return { error: e instanceof UserError ? e.message : 'Lỗi khi tra kho: ' + (e && e.message || e) }; }
}

// ---------- Pearly: đọc tiền đơn hàng, đơn in, phí, kho ----------
async function pearly(req, env) {
  const u = await currentUser(req, env);
  if (!u) throw new ApiError('Chưa đăng nhập', 401);
  if (!u.pearly) throw new ApiError('not allowed', 403);
  const { results } = await env.DB.prepare("SELECT kind, data, updated_at FROM records WHERE kind IN ('order', 'printjob', 'jobfee', 'logistic')").all();
  const of = k => results.filter(r => r.kind === k);
  const lastAt = (h, re) => { const l = (Array.isArray(h) ? h : []).filter(x => re.test(String(x.text || ''))).map(x => +x.at); return l.length ? Math.max(...l) : null; };
  return {
    orders: of('order').map(r => { const d = JSON.parse(r.data); return {
      id: d.id, name: d.name, status: d.status, items: d.items, extraFee: d.extraFee, payPct: d.payPct, paid1: d.paid1, paid1Amount: d.paid1Amount,
      balancePaid: d.balancePaid, paidNotice: d.paidNotice, createdAt: d.createdAt, updatedAt: d.updatedAt, shipping: d.shipping,
      paidAt: lastAt(d.history, /^Xác nhận đã nhận tiền/), balAt: lastAt(d.history, /^Xác nhận đã thanh toán đủ/) }; }),
    jobs: of('printjob').map(r => Object.assign(JSON.parse(r.data), { _upd: r.updated_at })),
    fees: of('jobfee').map(r => JSON.parse(r.data)),
    whs: of('logistic').map(r => JSON.parse(r.data))
  };
}


// ---------- Nối với web Tiệm Dứa: chuyến CPN chở chung hàng Pinya ----------
// Admin Dứa gửi kèm phiên Supabase của họ; Pinya hỏi lại Supabase Dứa xem đúng là admin không.
async function duaAdmin(req) {
  const m = /^Bearer\s+(\S{20,})$/i.exec(req.headers.get('Authorization') || '');
  if (!m) throw new ApiError('Cần đăng nhập web Tiệm Dứa.', 401);
  const h = { apikey: DUA_KEY, Authorization: 'Bearer ' + m[1], 'Content-Type': 'application/json' };
  const r = await fetch(DUA_URL + '/rest/v1/rpc/is_admin', { method: 'POST', headers: h, body: '{}' });
  if (!r.ok || (await r.json()) !== true) throw new ApiError('Tài khoản Tiệm Dứa này không có quyền.', 403);
  return h;
}
const recordsOf = async (env, kind) => (await env.DB.prepare('SELECT id, data FROM records WHERE kind = ?').bind(kind).all()).results
  .map(r => JSON.parse(r.data));

// Đơn in đã về kho VN (có ngày về hoặc cân nặng), để chọn đi chung chuyến CPN
async function linkJobs(req, env) {
  await duaAdmin(req);
  const [jobs, fees] = await Promise.all([recordsOf(env, 'printjob'), recordsOf(env, 'jobfee')]);
  const inTrip = new Map();
  fees.filter(f => f.linked === 'dua').forEach(f => (f.jobIds || []).forEach(id => inTrip.set(id, f.tripId)));
  const list = jobs.filter(j => j.vnAt || +j.kg > 0)
    .sort((a, b) => String(b.vnAt || '').localeCompare(String(a.vnAt || '')) || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 60)
    .map(j => ({ id: j.id, code: j.code || '', kg: +j.kg > 0 ? +j.kg : null, vn_at: j.vnAt || null, mvd: j.mvd || '',
      items: (j.lines || []).map(l => `${l.productName} × ${l.qty}`).join(' · '), trip_id: inTrip.get(j.id) || null }));
  return { jobs: list };
}

// Sau khi web Dứa lưu/xóa chuyến: Pinya tự đọc chuyến từ Supabase Dứa rồi ghi phần phí của Pinya thành phụ phí đơn in
async function linkCpn(req, env) {
  const h = await duaAdmin(req);
  const b = await body(req);
  const tripId = String(b.trip_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(tripId)) throw new ApiError('Thiếu mã chuyến.');
  const r = await fetch(DUA_URL + '/rest/v1/domestic_shipments?select=code,shipped_date,fee_vnd,carrier,tracking_number,pinya_parts,orders:inbound_orders(status,domestic_weight_kg)&id=eq.' + tripId, { headers: h });
  if (!r.ok) throw new ApiError('Không đọc được chuyến CPN bên Tiệm Dứa.', 502);
  const trip = (await r.json())[0];
  const id = 'cpn-' + tripId;
  const jobs = new Map((await recordsOf(env, 'printjob')).map(j => [j.id, j]));
  const parts = (trip && Array.isArray(trip.pinya_parts) ? trip.pinya_parts : [])
    .filter(p => jobs.has(p.job_id) && +p.kg > 0)
    .map(p => ({ jobId: p.job_id, kg: +p.kg, amount: Math.max(0, Math.round(+p.fee || 0)) }));
  const t = now();
  if (!parts.length) {
    await writeBatch(env.DB, [env.DB.prepare("DELETE FROM records WHERE kind = 'jobfee' AND id = ?").bind(id)]);
    return { ok: true, removed: true };
  }
  const old = await env.DB.prepare("SELECT data FROM records WHERE kind = 'jobfee' AND id = ?").bind(id).first();
  const fee = {
    id, linked: 'dua', tripId, tripCode: trip.code, tripFee: +trip.fee_vnd || 0, tripKg: Math.round(((trip.orders || []).filter(o => o.status !== 'cancelled').reduce((a, o) => a + (+o.domestic_weight_kg || 0), 0) + parts.reduce((a, p) => a + p.kg, 0)) * 1000) / 1000,
    name: 'Chuyến ' + trip.code + ' (chung Tiệm Dứa)', amount: parts.reduce((a, p) => a + p.amount, 0),
    jobIds: parts.map(p => p.jobId), parts,
    note: [trip.shipped_date ? 'Gửi ' + trip.shipped_date.split('-').reverse().join('/') : '', trip.tracking_number ? 'MVĐ ' + trip.tracking_number : ''].filter(Boolean).join(' · '),
    createdAt: old ? JSON.parse(old.data).createdAt || t : t
  };
  await writeBatch(env.DB, [upsertStmt(env.DB, { kind: 'jobfee', id, data: fee }, t)]);
  return { ok: true, amount: fee.amount };
}

// ---------- định tuyến ----------
async function body(req) { try { return await req.json(); } catch (e) { throw new ApiError('Dữ liệu gửi lên không đúng.'); } }

const ROUTES = {
  'POST login': login, 'POST logout': logout, 'GET me': me, 'POST password': changePassword,
  'GET records': getRecords, 'POST records': saveRecords,
  'POST track': trackOrders, 'POST order': submitOrder, 'POST reserve': reserveCode, 'POST action': customerAction,
  'POST proof': uploadProof, 'GET proof': getProof, 'POST image': uploadImage,
  'POST import-images': importImages, 'POST carrier-track': trackCarrier, 'GET pearly': pearly,
  'GET link/jobs': linkJobs, 'POST link/cpn': linkCpn
};

export async function handle(req, env) {
  const url = new URL(req.url);
  const origin = req.headers.get('Origin') || '';
  const cors = (ORIGINS.includes(origin) || /^https:\/\/[a-z0-9-]+--tiemdua\.netlify\.app$/.test(origin)) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : {};
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const name = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const fn = ROUTES[req.method + ' ' + name];
  const out = (data, status) => new Response(JSON.stringify(data), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors) });
  if (!fn) return out({ error: 'Không có chức năng này.' }, 404);
  try {
    const r = await fn(req, env, url);
    if (r instanceof Response) { Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v)); return r; }
    return out(r === undefined ? null : r, 200);
  } catch (e) {
    if (e instanceof ApiError) return out({ error: e.message }, e.status);
    console.error(e);
    return out({ error: 'Máy chủ gặp lỗi, thử lại sau.' }, 500);
  }
}

// Ảnh sản phẩm: /img/p/xxx.webp → R2 khóa img/p/xxx.webp
export async function serveImage(req, env) {
  const url = new URL(req.url);
  const key = url.pathname.slice(1);
  if (!/^img\/p\/[A-Za-z0-9._-]{4,80}$/.test(key)) return new Response('Not found', { status: 404 });
  const cache = caches.default;
  const hit = await cache.match(req);
  if (hit) return hit;
  const obj = await env.FILES.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  const res = new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
    'Cache-Control': 'public, max-age=31536000, immutable', ETag: obj.httpEtag } });
  await cache.put(req, res.clone());
  return res;
}
