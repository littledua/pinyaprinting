/* Pinya Printing · dữ liệu và nghiệp vụ dùng chung cho trang cửa hàng và trang quản trị.
 *
 * Bản này lưu mọi thứ trong localStorage của trình duyệt để chạy thử không cần máy chủ:
 * khách đặt hàng ở trang cửa hàng thì trang quản trị thấy ngay (trong cùng một trình duyệt,
 * kể cả khi mở 2 tab cạnh nhau).
 *
 * Khi đưa lên mạng thật: thay phần "LƯU TRỮ" bên dưới bằng API của backend
 * (Supabase, Firebase, máy chủ riêng). Các trang chỉ gọi Pinya.load(), Pinya.update(), Pinya.act.*
 */
(function () {
  'use strict';

  const BRAND = 'Pinya Printing';

  // Bảng màu cho danh mục (màu pastel, khai báo trong base.css)
  const INKS = { c: 'Xanh baby', m: 'Hồng phấn', y: 'Vàng bơ', k: 'Xám khói', g: 'Xanh bạc hà', l: 'Tím lavender', p: 'Cam đào' };

  // Luồng đơn: khách đặt hàng (kèm link file) → thanh toán → shop in → vận chuyển → giao
  // who: bên đang phải làm bước tiếp theo
  const STATUSES = {
    cho_coc:    { admin: 'Chờ thanh toán',  customer: 'Chờ bạn thanh toán', stage: 1, who: 'customer' },
    san_xuat:   { admin: 'Đang in',         customer: 'Đang in',            stage: 2, who: null },
    van_chuyen: { admin: 'Đã giao cho vận chuyển', customer: 'Đang vận chuyển',    stage: 3, who: null },
    da_giao:    { admin: 'Đã giao',         customer: 'Đã giao',            stage: 4, who: null, done: true },
    huy:        { admin: 'Đã hủy',          customer: 'Đã hủy',             stage: -1, who: null, off: true }
  };
  const STATUS_ORDER = ['cho_coc', 'san_xuat', 'van_chuyen', 'da_giao', 'huy'];
  const STAGES = ['Đặt hàng', 'Thanh toán', 'Đang in', 'Vận chuyển', 'Nhận hàng'];

  const SHIP_METHODS = {
    bo:    { name: 'Đường bộ',          days: 8 },
    bien:  { name: 'Đường biển',        days: 25 },
    nhanh: { name: 'Chuyển phát nhanh', days: 5 }
  };
  const SHIP_STAGES = ['Kho Trung Quốc', 'Cửa khẩu Lạng Sơn', 'Kho Việt Nam', 'Đang giao đến bạn'];
  const CITIES = { 'Quảng Châu': '广州', 'Thâm Quyến': '深圳', 'Đông Quản': '东莞', 'Nghĩa Ô': '义乌' };
  const DEST = ['Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng', 'Tỉnh, thành khác'];

  const H = 3600e3, D = 24 * H;

  // ==== Định dạng ====
  const nf = new Intl.NumberFormat('vi-VN');
  const pad = n => String(n).padStart(2, '0');
  const fmt = {
    vnd: n => nf.format(Math.round(n || 0)) + ' ₫',
    num: n => nf.format(n || 0),
    date: t => { const d = new Date(t); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); },
    time: t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); },
    dateTime: t => fmt.time(t) + ' · ' + fmt.date(t),
    ago: t => {
      const s = (Date.now() - t) / 1000;
      if (s < 60) return 'vừa xong';
      if (s < 3600) return Math.floor(s / 60) + ' phút trước';
      if (s < 86400) return Math.floor(s / 3600) + ' giờ trước';
      if (s < 86400 * 7) return Math.floor(s / 86400) + ' ngày trước';
      return fmt.date(t);
    },
    phone: p => {
      const d = String(p || '').replace(/\D/g, '');
      return d.length === 10 ? d.slice(0, 4) + ' ' + d.slice(4, 7) + ' ' + d.slice(7) : (p || '');
    },
    // 1000000 → "1 triệu", 1500000 → "1,5 triệu"
    short: n => n >= 1e6 ? nf.format(Math.round(n / 1e5) / 10) + ' triệu' : nf.format(n) + ' ₫'
  };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = p => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const isUrl = s => /^https?:\/\/\S+\.\S+/i.test(String(s || '').trim());

  function normPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('84') && d.length === 11) d = '0' + d.slice(2);
    return d;
  }
  // "9.800" → 9800, "12,5" → 12.5 (cách gõ số kiểu Việt Nam)
  function parseNum(v) {
    const s = String(v == null ? '' : v).replace(/[^\d,]/g, '').replace(',', '.');
    return s ? parseFloat(s) : NaN;
  }

  function makeId(t, n) {
    const d = new Date(t);
    return 'PP-' + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + '-' + String(n).padStart(4, '0');
  }

  // ==== Sản phẩm ====
  function priceRange(p) {
    const ps = (p.variants || []).map(v => +v.price || 0);
    return ps.length ? { min: Math.min.apply(null, ps), max: Math.max.apply(null, ps) } : { min: 0, max: 0 };
  }
  function soldCount(db, pid) {
    return db.orders.filter(o => o.status !== 'huy').reduce((a, o) => a + o.items.filter(i => i.productId === pid).reduce((b, i) => b + i.qty, 0), 0);
  }

  // ==== Thanh toán ====
  // Đơn dưới ngưỡng: trả 100% hoặc cọc depositLow%. Từ ngưỡng trở lên: trả 100% hoặc cọc depositHigh%.
  function depositRate(settings, total) {
    return total < settings.payThreshold ? settings.depositLow : settings.depositHigh;
  }
  function payOptions(settings, total) {
    const dep = depositRate(settings, total);
    return [
      { pct: 100, label: 'Thanh toán 100%', note: 'Trả hết một lần, shop báo xưởng in ngay', amount: total },
      { pct: dep, label: 'Đặt cọc ' + dep + '%', note: 'Phần còn lại ' + fmt.vnd(total - Math.round(total * dep / 100)) + ' trả khi nhận hàng', amount: Math.round(total * dep / 100) }
    ];
  }
  function payLabel(o) { return o.payPct >= 100 ? 'Thanh toán 100%' : o.payPct > 0 ? 'Đặt cọc ' + o.payPct + '%' : 'Thanh toán sau'; }

  // shipFee: phí ship khách chuyển khoản trước (đơn shop tự tạo), cộng thẳng vào lần chuyển đầu
  function money(o) {
    const sub = o.items.reduce((a, it) => a + (it.price || 0) * (it.qty || 0), 0);
    const ship = +o.shipFee || 0;
    const goods = sub + (+o.extraFee || 0);
    const total = goods + ship;
    const first = o.paid1 && o.paid1Amount != null ? o.paid1Amount : Math.round(goods * o.payPct / 100) + ship;
    const paid = (o.paid1 ? first : 0) + (o.balancePaid ? total - first : 0);
    return { sub, total, first, paid, remaining: total - paid };
  }

  // Link mạng xã hội rút gọn để hiện trong bảng: facebook.com/thuha → fb/thuha
  function shortSocial(u) {
    const s = String(u || '').trim();
    if (!s) return '';
    const m = s.replace(/^https?:\/\//i, '').replace(/^(www\.|m\.)/i, '').replace(/\/+$/, '');
    const parts = m.split(/[/?#]/);
    const host = parts[0].toLowerCase();
    const tail = parts.slice(1).filter(Boolean).pop() || '';
    const tag = /facebook|fb\.com/.test(host) ? 'fb' : /instagram/.test(host) ? 'ig' : /zalo/.test(host) ? 'zalo' : /tiktok/.test(host) ? 'tiktok' : host;
    const out = tail ? tag + '/' + tail : tag;
    return out.length > 26 ? out.slice(0, 25) + '…' : out;
  }

  // Khóa so khớp link mạng xã hội: "https://www.instagram.com/abc/" và "@abc" đều thành "abc"
  function socialKey(u) {
    let s = String(u || '').trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^https?:\/\//, '').replace(/^(www\.|m\.)/, '').split(/[?#]/)[0].replace(/\/+$/, '');
    const parts = s.split('/').filter(Boolean);
    const tail = parts.length > 1 ? parts[parts.length - 1] : parts[0] || '';
    return tail.replace(/^@/, '');
  }

  // ==== Đơn in: đơn shop đặt xưởng Trung Quốc ====
  // Một đơn in gom nhiều đơn khách. Mỗi dòng: { orderId, productName, variantName, qty, cny }
  // Quy đổi VNĐ = đơn giá tệ × tỷ giá; thành tiền = quy đổi × số lượng
  function lineCost(l, rate) {
    const unitVnd = Math.round((+l.cny || 0) * (+rate || 0));
    return { unitVnd, totalVnd: unitVnd * (+l.qty || 0), totalCny: Math.round((+l.cny || 0) * (+l.qty || 0) * 100) / 100 };
  }
  function jobCost(j) {
    const lines = (j.lines || []).map(l => lineCost(l, j.rate));
    return {
      lines,
      totalVnd: lines.reduce((a, x) => a + x.totalVnd, 0),
      totalCny: Math.round(lines.reduce((a, x) => a + x.totalCny, 0) * 100) / 100,
      qty: (j.lines || []).reduce((a, l) => a + (+l.qty || 0), 0)
    };
  }
  // Trạng thái đơn in tự suy ra: điền cân nặng = đã về kho; có mã vận đơn = đang về VN
  function jobStatus(j) {
    if (+j.kg > 0 || j.vnAt) return { key: 'da_ve', label: 'Đã về kho VN', cls: 'ok' };
    if (j.cnAt) return { key: 've_tq', label: 'Đã về kho TQ', cls: '' };
    if (String(j.mvd || '').trim()) return { key: 'dang_ve', label: 'Đang về kho TQ', cls: '' };
    return { key: 'dat_xuong', label: 'Đã đặt xưởng', cls: 'act' };
  }
  // Mã vận đơn của một đơn in: nhiều kiện thì ghi cách nhau bằng dấu phẩy
  const mvdCodes = mvd => [...new Set(String(mvd || '').split(/[,;\n]/).map(c => c.trim().toUpperCase()).filter(Boolean))];
  // Đơn đang in mà hàng đã về kho Việt Nam (đơn in "Đã về kho VN"): sẵn sàng gửi cho khách
  function readyToShip(db, o) {
    if (o.status !== 'san_xuat') return false;
    const j = jobForOrder(db, o.id);
    return !!j && jobStatus(j).key === 'da_ve';
  }
  // Các đơn cùng nhóm "gộp theo dõi" (đơn in hoặc đơn khách); chưa gộp thì chỉ có chính nó
  const groupOf = (list, x) => x && x.groupId ? (list || []).filter(y => y.groupId === x.groupId) : (x ? [x] : []);
  function jobForOrder(db, orderId) {
    return (db.printJobs || []).find(j => (j.lines || []).some(l => l.orderId === orderId)) || null;
  }
  // Đơn khách đã thanh toán, đang chờ in, mà chưa nằm trong đơn in nào
  function needsPrint(db, o) {
    return o.status === 'san_xuat' && !jobForOrder(db, o.id);
  }
  // Đơn khách có thể đưa vào đơn in: chưa hủy, chưa giao, chưa thuộc đơn in khác
  function printable(db, o, exceptJobId) {
    if (['huy', 'da_giao'].includes(o.status)) return false;
    const j = jobForOrder(db, o.id);
    return !j || j.id === exceptJobId;
  }

  // ==== Phụ phí đơn in: một khoản chi chung cho nhiều đơn in, chia theo tỷ lệ cân nặng ====
  // fee: { id, name, amount, jobIds[], note }. Ví dụ ship nội địa từ kho VN về nhà cho một lô 2-3 đơn in.
  // Mỗi đơn in chịu: amount × cân đơn đó / tổng cân các đơn trong lô. Làm tròn đồng, phần dư dồn cho đơn nặng nhất.
  function feeShares(fee, db) {
    // Chuyến CPN nối từ web Tiệm Dứa: số tiền từng đơn in đã chia sẵn bên Dứa theo cân cả chuyến
    if (Array.isArray(fee.parts) && fee.parts.length) {
      const has = new Set((db.printJobs || []).map(j => j.id));
      const ps = fee.parts.filter(p => has.has(p.jobId));
      const ownKg = ps.reduce((a, p) => a + (+p.kg || 0), 0);
      const lot = +fee.tripKg > ownKg ? +fee.tripKg : ownKg;
      const rows = ps.map(p => ({ jobId: p.jobId, kg: +p.kg || 0, pct: lot ? (+p.kg || 0) / lot * 100 : 0, amount: Math.round(+p.amount || 0) }));
      const mine = rows.reduce((a, r) => a + r.amount, 0);
      const total = Math.round(+fee.tripFee || mine);
      const other = lot > ownKg ? { kg: Math.round((lot - ownKg) * 1000) / 1000, pct: (lot - ownKg) / lot * 100, amount: total - mine } : null;
      return { ok: true, rows, totalKg: lot, amount: total, ownKg, other, mine };
    }
    const amount = Math.round(+fee.amount || 0);
    const jobs = (fee.jobIds || []).map(id => (db.printJobs || []).find(j => j.id === id)).filter(Boolean);
    const rows = jobs.map(j => ({ jobId: j.id, kg: +j.kg > 0 ? +j.kg : 0, pct: 0, amount: 0 }));
    const ownKg = rows.reduce((a, r) => a + r.kg, 0);
    // lotKg: tổng cân cả lô đi chung CPN (gồm hàng Tiệm Dứa). Phần còn lại là của Dứa, Pinya không chịu
    const lotKg = +fee.lotKg > ownKg ? +fee.lotKg : 0;
    const totalKg = lotKg || ownKg;
    if (!rows.length || ownKg <= 0) return { ok: false, rows, totalKg, amount, ownKg, other: null };
    rows.forEach(r => { r.pct = r.kg / totalKg * 100; r.amount = lotKg ? Math.round(amount * r.kg / totalKg) : Math.floor(amount * r.kg / totalKg); });
    const mine = rows.reduce((a, r) => a + r.amount, 0);
    const other = lotKg ? { kg: Math.round((lotKg - ownKg) * 1000) / 1000, pct: (lotKg - ownKg) / lotKg * 100, amount: amount - mine } : null;
    if (other) return { ok: true, rows, totalKg, amount, ownKg, other, mine };
    let rest = amount - mine;
    const order = rows.map((r, i) => i).filter(i => rows[i].kg > 0).sort((a, b) => rows[b].kg - rows[a].kg);
    for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length, rest--) rows[order[k]].amount++;
    return { ok: true, rows, totalKg, amount, ownKg, other: null, mine: amount };
  }
  // Các khoản phụ phí đơn in này đang chịu: [{ fee, amount, kg, pct }]
  function feesOfJob(db, jobId) {
    const out = [];
    (db.jobFees || []).forEach(f => {
      if (!(f.jobIds || []).includes(jobId)) return;
      const r = feeShares(f, db).rows.find(x => x.jobId === jobId);
      if (r) out.push({ fee: f, amount: r.amount, kg: r.kg, pct: r.pct });
    });
    return out;
  }
  const jobFeeTotal = (db, jobId) => feesOfJob(db, jobId).reduce((a, x) => a + x.amount, 0);
  const jobShip = (db, j) => shipQuote((db.logistics || []).find(w => w.id === j.whId), j.kg, j.lotKg);
  // Giá vốn một đơn in: tiền hàng + ship TQ–VN theo bảng giá cân + phụ phí được chia
  function jobFullCost(db, j) {
    const goods = jobCost(j).totalVnd;
    const sq = jobShip(db, j);
    const ship = sq && sq.ok ? sq.cost : 0;
    const fee = jobFeeTotal(db, j.id);
    return { goods, ship, fee, total: goods + ship + fee };
  }

  // ==== Phân loại theo nhóm và SKU ====
  // Thư viện (db.variantLib): các nhóm dùng chung như Số lượng, Kích thước, Màu. Mỗi sản phẩm chọn nhóm từ thư viện
  // hoặc tạo nhóm riêng gõ tay (chỉ nằm trong sản phẩm đó, không vào thư viện).
  // Sản phẩm có groups: [{ id, name, libId?, values[], options[]? }] (options: danh sách giá trị của nhóm riêng).
  // skus: mọi tổ hợp giá trị { id, key, opts[], on, price, minQty }.
  // variants (thứ khách đặt và máy chủ kiểm tra) = các SKU đang bán, mỗi cái có opts theo thứ tự nhóm.
  // Thư viện bắt đầu trống: shop tự tạo nhóm và lựa chọn ở mục Phân loại
  const baseVariantLib = () => [];
  const SKU_SEP = '\u001f';
  const skuKey = opts => opts.join(SKU_SEP);
  const libGroup = (db, id) => (db.variantLib || []).find(x => x.id === id) || null;
  // Tên nhóm hiện trong sản phẩm: theo thư viện nếu còn, không thì tên đã lưu
  const groupName = (db, g) => (g.libId && (libGroup(db, g.libId) || {}).name) || g.name;
  // Mọi giá trị chọn được của một nhóm: thư viện (còn tồn tại) hoặc danh sách riêng, cộng các giá trị sản phẩm đã chọn từ trước
  function groupOptions(db, g) {
    const lib = g.libId && libGroup(db, g.libId);
    const base = lib ? lib.values : (g.options || []);
    return base.concat((g.values || []).filter(v => !base.includes(v)));
  }
  // Tổ hợp mọi giá trị đã chọn: [['Da lì','Kem'], ...]. Nhóm nào chưa chọn giá trị thì chưa có tổ hợp nào.
  function combos(groups) {
    if (!groups.length) return [];
    return groups.reduce((out, g) => {
      const vs = g.values || [];
      return [].concat(...out.map(o => vs.map(v => o.concat(v))));
    }, [[]]);
  }
  // Dựng lại bảng SKU, giữ giá, mã, bật tắt của tổ hợp đã có (kể cả tổ hợp vừa bị bỏ, nằm trong stash)
  function rebuildSkus(groups, old, stash) {
    const have = new Map();
    (stash || []).concat(old || []).forEach(x => have.set(x.key, x));
    const olds = [...have.values()];
    return combos(groups).map(o => {
      const k = skuKey(o), x = have.get(k);
      if (x) return Object.assign({}, x, { opts: o });
      // Tổ hợp mới do thêm nhóm: thừa hưởng bật/tắt, giá, tối thiểu từ tổ hợp cũ nằm trọn trong nó (nhiều giá trị trùng nhất)
      const from = olds.filter(y => y.opts.length && y.opts.every(v => o.includes(v))).sort((u, v) => v.opts.length - u.opts.length)[0];
      return from ? { id: uid('v'), key: k, opts: o, on: from.on, price: from.price, minQty: from.minQty } : { id: uid('v'), key: k, opts: o, on: true, price: '', minQty: 1 };
    });
  }
  const variantsFromSkus = skus => skus.filter(x => x.on).map(x => ({
    id: x.id, name: x.opts.join(' / '), price: Math.round(+x.price || 0), minQty: Math.max(1, +x.minQty || 1), opts: x.opts.slice()
  }));
  // Khách chọn một giá trị ở nhóm gi: lấy SKU đang bán có giá trị đó và trùng nhiều nhất với các lựa chọn ở nhóm khác
  function pickVariant(variants, gi, value, cur) {
    let best = null, score = -1;
    variants.forEach(v => {
      if ((v.opts || [])[gi] !== value) return;
      const sc = (v.opts || []).reduce((a, o, i) => a + (i !== gi && cur && cur[i] === o ? 1 : 0), 0);
      if (sc > score) { best = v; score = sc; }
    });
    return best;
  }

  // ==== Logistics: kho trung chuyển TQ–VN và bảng giá cân ====
  // rates: [{ id, from, to, price }] — giá theo kg; "to" để trống nghĩa là "trở lên"
  // Dưới mức đầu (vd 0,67 kg khi bảng bắt đầu từ 1 kg) dùng mức đầu; số lẻ nằm giữa hai mức (5,5 kg) dùng mức dưới
  function findRate(w, kg) {
    const rows = (w.rates || []).filter(r => +r.price > 0).sort((a, b) => (+a.from || 0) - (+b.from || 0));
    if (!rows.length) return null;
    return rows.filter(r => kg >= (+r.from || 0)).pop() || rows[0];
  }
  // lotKg: tổng cân cả lô về chung (gồm hàng Tiệm Dứa) để chọn mức giá; tiền = cân của mình × giá mức đó
  function shipQuote(w, kg, lotKg) {
    kg = +kg || 0;
    if (!w || kg <= 0) return null;
    const r = findRate(w, Math.max(kg, +lotKg || 0));
    if (!r) return { ok: false };
    const raw = Math.round(kg * (+r.price || 0));
    const min = +w.minCharge || 0;
    return { ok: true, rate: +r.price, cost: Math.max(raw, min), usedMin: min > raw };
  }
  function rateLabel(r) {
    const f = fmt.num(+r.from || 0);
    return (r.to === '' || r.to == null) ? 'Từ ' + f + ' kg' : f + '–' + fmt.num(+r.to) + ' kg';
  }

  function expectedDone(o) {
    return o.produceStart ? o.produceStart + (+o.leadDays || 7) * D : null;
  }
  function expectedArrival(o) {
    if (!o.shipping || !o.shipping.startedAt) return null;
    return o.shipping.startedAt + (SHIP_METHODS[o.shipping.method] || SHIP_METHODS.bo).days * D;
  }

  function orderTitle(o) {
    const first = o.items[0];
    if (!first) return 'Đơn trống';
    return first.productName + (o.items.length > 1 ? ' + ' + (o.items.length - 1) + ' sản phẩm khác' : '');
  }
  function orderQty(o) { return o.items.reduce((a, i) => a + i.qty, 0); }

  // ==== Việc cần làm ====
  function adminNeeds(o, db) {
    const out = [];
    if (db && needsPrint(db, o)) out.push('Chưa đặt in');
    if (o.status === 'cho_coc') {
      if (o.paidNotice) out.push('Khách báo đã chuyển khoản');
      else if (Date.now() - o.createdAt > 2 * D) out.push('Nhắc khách thanh toán');
    }
    if (db && readyToShip(db, o)) out.push('Sẵn sàng giao');
    else if (o.status === 'san_xuat' && expectedDone(o) && Date.now() > expectedDone(o)) out.push('Quá ngày dự kiến xong');
    if (o.status === 'da_giao' && !o.balancePaid) out.push('Thu phần còn lại');
    if (o.unreadAdmin) out.push(o.unreadAdmin + ' tin nhắn mới');
    return out;
  }
  function customerNeeds(o) {
    const out = [];
    if (o.status === 'cho_coc' && !o.paidNotice) out.push('Chuyển khoản thanh toán');
    if (o.status === 'da_giao' && !o.balancePaid) out.push('Thanh toán phần còn lại');
    if (o.unreadCustomer) out.push(o.unreadCustomer + ' tin nhắn mới');
    return out;
  }

  function pillClass(o, view) {
    const s = STATUSES[o.status];
    if (s.off) return 'off';
    if (s.done) return o.balancePaid ? 'ok' : 'act';
    const paidWait = o.status === 'cho_coc' && o.paidNotice;
    if (view === 'customer') return s.who === 'customer' && !paidWait ? 'act' : '';
    return paidWait ? 'act' : '';
  }
  function pill(o, view) {
    let label = STATUSES[o.status][view];
    if (o.status === 'cho_coc' && o.paidNotice) label = view === 'customer' ? 'Chờ shop xác nhận' : 'Khách báo đã chuyển';
    if (view === 'admin' && memory && readyToShip(memory, o)) return '<span class="pill ok">Sẵn sàng giao</span>';
    return '<span class="pill ' + pillClass(o, view) + '">' + esc(label) + '</span>';
  }
  function catTag(db, catId) {
    const c = db.categories.find(x => x.id === catId);
    return c ? '<span class="cat-tag" data-ink="' + esc(c.ink) + '"><i></i>' + esc(c.name) + '</span>' : '';
  }
  // Ảnh đại diện sản phẩm; chưa có ảnh thì hiện ô màu pastel theo danh mục
  function thumb(db, p, cls) {
    const c = db.categories.find(x => x.id === p.catId) || { ink: 'c' };
    if (p.images && p.images[0]) return '<img class="' + (cls || '') + '" src="' + esc(p.images[0]) + '" alt="' + esc(p.name) + '" loading="lazy">';
    return '<span class="ph ' + (cls || '') + '" data-ink="' + esc(c.ink) + '" aria-hidden="true"><span>' + esc((p.name || '?').trim().charAt(0).toUpperCase()) + '</span></span>';
  }

  // ==== Chế độ catalogue và trang xưởng doll ====
  // Catalogue: khách chỉ xem giá, mẫu; muốn đặt thì nhắn shop. Thiếu cài đặt thì coi như đang bật.
  const isCatalog = db => db.settings.catalog !== false;
  const cnyRate = db => +db.settings.cnyRate > 0 ? +db.settings.cnyRate : 4000;
  // Giá xưởng (¥) ra giá khách thấy (₫): nhân tỉ giá, làm tròn lên nghìn, cộng tiền công (chỉ cộng vào giá chính, không cộng phụ phí)
  function dollVnd(db, cny, withFee) {
    const v = Math.ceil((+cny || 0) * cnyRate(db) / 1000) * 1000;
    return v + (withFee ? Math.max(0, +db.settings.dollFee || 0) : 0);
  }
  function normDoll(d) {
    d = d && typeof d === 'object' ? d : {};
    const rows = a => (Array.isArray(a) ? a : []).filter(x => x && String(x.name || '').trim()).map(x => ({ id: x.id || uid('dr'), name: String(x.name).trim(), cny: Math.max(0, +x.cny || 0) }));
    return {
      cn: String(d.cn || ''), tuSinh: d.tuSinh === true ? true : d.tuSinh === false ? false : null,
      groupMin: Math.max(0, parseInt(d.groupMin, 10) || 0), refundAt: Math.max(0, parseInt(d.refundAt, 10) || 0),
      time: String(d.time || ''), bodies: String(d.bodies || ''), yes: String(d.yes || ''), no: String(d.no || ''), notes: String(d.notes || ''),
      prices: rows(d.prices), extras: rows(d.extras)
    };
  }
  // Phân loại (giá ₫) dựng từ bảng giá ¥, để thẻ sản phẩm, tìm kiếm, sắp xếp dùng chung như sản phẩm thường
  const dollVariants = (db, d) => normDoll(d).prices.map(x => ({ id: x.id, name: x.name, price: dollVnd(db, x.cny, true), minQty: 1 }));
  // Tỉ giá hoặc tiền công đổi: tính lại giá ₫ của mọi trang xưởng doll
  function resyncDolls(db) {
    db.products.forEach(p => { if (p.doll) p.variants = dollVariants(db, p.doll); });
  }
  const lines = s => String(s || '').split(/\n+/).map(x => x.replace(/^[\s\-•✓✕x×]+/, '').trim()).filter(Boolean);
  // Xưởng doll nhập sẵn để admin tự thêm một lần khi đăng nhập. Các xưởng cũ đã thêm xong (11/2026) nên đã xoá khỏi đây:
  // liên hệ và giá đoàn của xưởng chỉ nằm trong dữ liệu riêng của admin, không nằm trong code công khai.
  const DOLL_PRESETS = [];

  // ==== Dữ liệu mẫu ====
  function baseCategories() {
    return [
      { id: 'in-giay', name: 'In giấy',       ink: 'c', desc: 'Name card, hộp giấy, túi giấy, tem nhãn, catalogue' },
      { id: 'in-mica', name: 'In nhựa, mica', ink: 'm', desc: 'Móc khóa acrylic, standee, kệ mica, huy hiệu' },
      { id: 'in-3d',   name: 'In 3D',         ink: 'y', desc: 'Figure, mô hình, mẫu thử sản phẩm' },
      { id: 'in-vai',  name: 'In vải',        ink: 'k', desc: 'Áo thun, túi tote, cờ, băng rôn vải' }
    ];
  }
  function baseSettings() {
    return {
      shopName: BRAND,
      tagline: 'In ấn tại xưởng, giao tận tay',
      about: 'Pinya nhận in giấy, nhựa mica, in 3D và in vải tại xưởng với giá xưởng.\n' +
        'Chọn sản phẩm và phân loại, gửi link file thiết kế, thanh toán là xong. Hàng in xong giao tận tay toàn quốc.',
      zalo: '0900000000', email: 'hello@example.com', address: '', hours: '8:00 – 18:00, Thứ Hai đến Thứ Bảy',
      facebook: '', instagram: '',
      catalog: true, cnyRate: 4000, dollFee: 0,
      payThreshold: 1000000, depositLow: 50, depositHigh: 70, lastRate: 3650,
      bankName: 'Vietcombank', bankNumber: '0000 000 000', bankHolder: 'PINYA PRINTING',
      adminName: 'Pinya', adminEmail: 'admin@example.com',
      look: baseLook()
    };
  }

  // ==== Giao diện tùy chỉnh: avatar, màu, font, cỡ chữ, mục hiển thị ====
  // Mục "show": true là hiện. Khóa thiếu coi như hiện (để thêm mục mới sau này không làm mất trang).
  const SHOW_KEYS = [
    ['Đầu trang và menu', [['tagline', 'Khẩu hiệu nhỏ dưới tên shop'], ['navCats', 'Các danh mục trong menu'], ['navContact', 'Mục Liên hệ'], ['navTrack', 'Mục Theo dõi đơn']]],
    ['Trang chủ', [['catGrid', 'Bong bóng danh mục'], ['featured', 'Dải Nổi bật tuần này'], ['allGrid', 'Tất cả sản phẩm']]],
    ['Danh mục và sản phẩm', [['sort', 'Ô sắp xếp sản phẩm'], ['pnotes', 'Ghi chú dưới sản phẩm (thời gian in, thanh toán)']]],
    ['Chân trang', [['footer', 'Hiện chân trang'], ['footContact', 'Cột Liên hệ'], ['footCats', 'Cột Danh mục']]]
  ];
  function baseLook() {
    return { avatar: '', theme: 'sky', accent: 'pink', mode: 'auto', font: 'default', size: 'md', show: {}, hiddenCats: [] };
  }
  function normLook(l) {
    const b = baseLook();
    l = l && typeof l === 'object' ? l : {};
    return {
      avatar: typeof l.avatar === 'string' ? l.avatar : '',
      theme: THEMES[l.theme] ? l.theme : b.theme,
      accent: ACCENTS[l.accent] ? l.accent : b.accent,
      mode: ['auto', 'light', 'dark'].includes(l.mode) ? l.mode : b.mode,
      font: FONTS[l.font] ? l.font : b.font,
      size: SIZES[l.size] != null ? l.size : b.size,
      show: Object.assign({}, l.show),
      hiddenCats: Array.isArray(l.hiddenCats) ? l.hiddenCats.slice() : []
    };
  }
  // Màu nhấn của web. "sky" là bộ mặc định trong base.css nên không ghi đè gì.
  // dark: giá trị riêng khi ở chế độ tối.
  const THEMES = {
    sky: { name: 'Xanh baby', dot: '#7BB8E8' },
    pink: { name: 'Hồng phấn', dot: '#F5A3C7', sky: '#F5A3C7', deep: '#D6578F', soft: '#FDE3EE', wash: '#FEEFF5', text: '#B73C78', hover: '#F18DB8', onCta: '#4A1530', paper: '#FFF8FB', rule: '#F3DCE6',
      dark: { deep: '#F08BB8', soft: '#3A1F2D', wash: '#2A1722', text: '#F6AFCF' } },
    mint: { name: 'Bạc hà', dot: '#9ED9C3', sky: '#9ED9C3', deep: '#2F9C78', soft: '#DDF4EA', wash: '#EAF8F2', text: '#1F7A5B', hover: '#86CDB3', onCta: '#0E3326', paper: '#F6FCF9', rule: '#D8EBE3',
      dark: { deep: '#7ACDAE', soft: '#17352B', wash: '#112820', text: '#8FDDBF' } },
    lavender: { name: 'Tím lavender', dot: '#C7B9F2', sky: '#C7B9F2', deep: '#7A63CC', soft: '#EAE4FB', wash: '#F1EDFD', text: '#5F49B0', hover: '#B6A5EC', onCta: '#26194F', paper: '#FAF8FF', rule: '#E3DDF4',
      dark: { deep: '#B3A3EC', soft: '#2A2347', wash: '#1F1A38', text: '#C9BDF5' } },
    peach: { name: 'Cam đào', dot: '#F7C4A3', sky: '#F7C4A3', deep: '#D9772F', soft: '#FDE8D8', wash: '#FEF1E6', text: '#B35A16', hover: '#F2B085', onCta: '#4A2308', paper: '#FFFAF6', rule: '#F2E1D3',
      dark: { deep: '#EDA06B', soft: '#3B2616', wash: '#2B1C10', text: '#F5BE94' } }
  };
  // Màu nhấn thứ hai (kiểu Tiệm Dứa): số trên giỏ, nút "+", dải Nổi bật, nhãn số lượng tối thiểu.
  const ACCENTS = {
    pink: { name: 'Hồng san hô', dot: '#FF8E9E', pop: '#FF8E9E', deep: '#E86F82', soft: '#FFE8EC', on: '#3B0C16', dark: { pop: '#FFA4B0', deep: '#FF8E9E', soft: '#3A1F2A', on: '#2A0810' } },
    yellow: { name: 'Vàng', dot: '#F8E7A1', pop: '#F8E7A1', deep: '#F0D86A', soft: '#FCF4D4', on: '#3D3205', dark: { pop: '#F5DA7E', deep: '#F0CF5A', soft: '#3A3212', on: '#2A2204' } },
    sky: { name: 'Xanh', dot: '#A9D8F5', pop: '#A9D8F5', deep: '#7BBFEC', soft: '#E3F2FC', on: '#12324A', dark: { pop: '#8FCBF0', deep: '#7CC0EE', soft: '#1C3549', on: '#0F2233' } },
    mint: { name: 'Bạc hà', dot: '#BDE8D4', pop: '#BDE8D4', deep: '#86CDB3', soft: '#E6F7EF', on: '#0E3326', dark: { pop: '#93D3BB', deep: '#7ACDAE', soft: '#17352B', on: '#0B261C' } },
    lavender: { name: 'Tím', dot: '#D9CFF7', pop: '#D9CFF7', deep: '#B6A5EC', soft: '#F1EDFD', on: '#26194F', dark: { pop: '#BCAEEE', deep: '#B3A3EC', soft: '#2A2347', on: '#1B1338' } },
    peach: { name: 'Cam đào', dot: '#FAD3BA', pop: '#FAD3BA', deep: '#F2B085', soft: '#FEF1E6', on: '#4A2308', dark: { pop: '#F2BB98', deep: '#EDA06B', soft: '#3B2616', on: '#2B1608' } }
  };
  const THEME_VARS = ['--pop', '--pop-deep', '--pop-soft', '--on-pop', '--sky', '--sky-deep', '--sky-soft', '--sky-wash', '--accent-text', '--cta', '--cta-hover', '--on-cta', '--focus', '--paper', '--rule'];
  const MODES = { auto: 'Theo thiết bị', light: 'Sáng', dark: 'Tối' };
  // gf: tên họ font trên Google Fonts (đều có tiếng Việt). Bỏ trống nếu đã tải sẵn hoặc là font hệ thống.
  const FONTS = {
    default: { name: 'Mặc định (Quicksand + Nunito Sans)' },
    nunito: { name: 'Nunito, tròn và dễ đọc', display: '"Nunito"', body: '"Nunito"', gf: 'Nunito:wght@400;600;700;800' },
    vietnam: { name: 'Be Vietnam Pro, hiện đại', display: '"Be Vietnam Pro"', body: '"Be Vietnam Pro"', gf: 'Be+Vietnam+Pro:wght@400;500;600;700;800' },
    lexend: { name: 'Lexend, rộng và thoáng', display: '"Lexend"', body: '"Lexend"', gf: 'Lexend:wght@400;500;600;700' },
    montserrat: { name: 'Montserrat, gọn và mạnh', display: '"Montserrat"', body: '"Montserrat"', gf: 'Montserrat:wght@400;500;600;700;800' },
    lora: { name: 'Lora, tiêu đề có chân', display: '"Lora"', body: '"Nunito"', gf: 'Lora:wght@500;600;700' },
    system: { name: 'Font có sẵn trên máy', display: 'system-ui', body: 'system-ui' }
  };
  const SIZES = { sm: '92%', md: '', lg: '110%', xl: '125%' };
  const SIZE_NAMES = { sm: 'Nhỏ', md: 'Vừa', lg: 'Lớn', xl: 'Rất lớn' };
  let avatarSrc = '';
  let lastLook = null;

  function applyLook(look) {
    look = normLook(look);
    lastLook = look;
    avatarSrc = look.avatar;
    const root = document.documentElement;
    if (look.mode === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', look.mode);
    const dark = look.mode === 'dark' || (look.mode === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    THEME_VARS.forEach(v => root.style.removeProperty(v));
    const t = THEMES[look.theme];
    if (look.theme !== 'sky') {
      const set = (k, v) => root.style.setProperty(k, v);
      set('--sky', t.sky); set('--cta', t.sky); set('--on-cta', t.onCta);
      if (dark) {
        set('--sky-deep', t.dark.deep); set('--focus', t.dark.deep); set('--sky-soft', t.dark.soft);
        set('--sky-wash', t.dark.wash); set('--accent-text', t.dark.text);
        set('--cta-hover', 'color-mix(in srgb, ' + t.sky + ' 75%, #fff)');
      } else {
        set('--sky-deep', t.deep); set('--focus', t.deep); set('--sky-soft', t.soft); set('--sky-wash', t.wash);
        set('--accent-text', t.text); set('--cta-hover', t.hover); set('--paper', t.paper); set('--rule', t.rule);
      }
    }

    const a = ACCENTS[look.accent];
    if (look.accent !== 'pink' && a) {
      const ac = dark ? a.dark : a;
      root.style.setProperty('--pop', ac.pop); root.style.setProperty('--pop-deep', ac.deep);
      root.style.setProperty('--pop-soft', ac.soft); root.style.setProperty('--on-pop', ac.on);
    }

    const f = FONTS[look.font];
    if (f && f.display) {
      root.style.setProperty('--font-display', f.display + ',"Quicksand",system-ui,sans-serif');
      root.style.setProperty('--font-body', f.body + ',"Nunito","Segoe UI",system-ui,sans-serif');
      root.style.setProperty('--font-mono', f.body + ',"Nunito","Segoe UI",system-ui,sans-serif');
      if (f.gf && !document.getElementById('font-' + look.font)) {
        const l = document.createElement('link');
        l.id = 'font-' + look.font; l.rel = 'stylesheet';
        l.href = 'https://fonts.googleapis.com/css2?family=' + f.gf + '&display=swap';
        document.head.appendChild(l);
      }
    } else {
      ['--font-display', '--font-body', '--font-mono'].forEach(v => root.style.removeProperty(v));
    }
    root.style.fontSize = SIZES[look.size] || '';

    if (avatarSrc) {
      const icon = document.querySelector('link[rel="icon"]') || document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
      icon.href = avatarSrc;
    }
  }
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const again = () => { if (lastLook && lastLook.mode === 'auto') applyLook(lastLook); };
    if (mq.addEventListener) mq.addEventListener('change', again);
  } catch (e) {}

  // ==== Mã QR chuyển khoản VietQR (img.vietqr.io, miễn phí, không cần khóa) ====
  // Danh sách ngân hàng nhận chuyển khoản nhanh: [tên ngắn, mã BIN, mã ngân hàng] (nguồn: api.vietqr.io/v2/banks)
  const BANKS = [["VietinBank","970415","ICB"],["Vietcombank","970436","VCB"],["BIDV","970418","BIDV"],["Agribank","970405","VBA"],["OCB","970448","OCB"],["MBBank","970422","MB"],["Techcombank","970407","TCB"],["ACB","970416","ACB"],["VPBank","970432","VPB"],["TPBank","970423","TPB"],["Sacombank","970403","STB"],["HDBank","970437","HDB"],["VietCapitalBank","970454","VCCB"],["SCB","970429","SCB"],["VIB","970441","VIB"],["SHB","970443","SHB"],["Eximbank","970431","EIB"],["MSB","970426","MSB"],["CAKE","546034","CAKE"],["Ubank","546035","Ubank"],["Timo","963388","TIMO"],["SaigonBank","970400","SGICB"],["BacABank","970409","BAB"],["PVcomBank Pay","971133","PVDB"],["MoMo","971025","momo"],["PVcomBank","970412","PVCB"],["MBV","970414","MBV"],["NCB","970419","NCB"],["ShinhanBank","970424","SHBVN"],["ABBANK","970425","ABB"],["VietABank","970427","VAB"],["NamABank","970428","NAB"],["PGBank","970430","PGB"],["VietBank","970433","VIETBANK"],["BaoVietBank","970438","BVB"],["SeABank","970440","SEAB"],["COOPBANK","970446","COOPBANK"],["LPBank","970449","LPB"],["KienLongBank","970452","KLB"],["KBank","668888","KBank"],["ZaloPay","971101","ZALOPAY"],["MVAS","971032","MVAS"],["IndovinaBank","970434","IVB"],["CIMB","422589","CIMB"],["CBBank","970444","CBB"],["Woori","970457","WVN"],["KookminHN","970462","KBHN"],["KookminHCM","970463","KBHCM"]];
  const bankKey = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  function bankOf(name) {
    const k = bankKey(name);
    if (!k) return null;
    return BANKS.find(b => bankKey(b[0]) === k || bankKey(b[2]) === k || b[1] === k) || null;
  }
  // Trả về link ảnh QR có sẵn số tiền và nội dung; '' nếu thiếu ngân hàng hoặc số tài khoản
  function vietQr(s, amount, memo) {
    const b = bankOf(s && s.bankName);
    const acc = String((s && s.bankNumber) || '').replace(/\s/g, '');
    if (!b || !/^[A-Za-z0-9]{3,19}$/.test(acc)) return '';
    const q = [];
    if (amount > 0) q.push('amount=' + Math.round(amount));
    if (memo) q.push('addInfo=' + encodeURIComponent(String(memo).replace(/[^A-Za-z0-9 \-]/g, '').slice(0, 50)));
    if (s.bankHolder) q.push('accountName=' + encodeURIComponent(s.bankHolder));
    return 'https://img.vietqr.io/image/' + b[1] + '-' + acc + '-compact.png' + (q.length ? '?' + q.join('&') : '');
  }

  const lookOf = db => normLook(db && db.settings && db.settings.look);
  const showSection = (db, key) => lookOf(db).show[key] !== false;
  const catVisible = (db, id) => !lookOf(db).hiddenCats.includes(id);
  const visibleCategories = db => db.categories.filter(c => catVisible(db, c.id));

  function baseLogistics() {
    const r = (from, to, price) => ({ id: uid('r'), from, to, price });
    return [
      { id: 'lg1', name: 'Kho Bằng Tường (mẫu)', route: 'Quảng Châu → Hà Nội', method: 'bo', days: '4–6 ngày',
        cnAddress: '广西凭祥市 · địa chỉ mẫu, thay bằng địa chỉ kho thật', vnAddress: 'Kho Long Biên, Hà Nội',
        contact: 'Zalo: 0900 000 001', minCharge: 50000, note: 'Hàng cồng kềnh quy đổi: dài × rộng × cao (cm) / 6000.',
        rates: [r(0, 20, 32000), r(20, 100, 28000), r(100, '', 24000)], demo: true },
      { id: 'lg2', name: 'Kho Đông Hưng (mẫu)', route: 'Thâm Quyến → TP.HCM', method: 'bo', days: '7–10 ngày',
        cnAddress: '广西东兴市 · địa chỉ mẫu, thay bằng địa chỉ kho thật', vnAddress: 'Kho Tân Bình, TP.HCM',
        contact: 'Zalo: 0900 000 002', minCharge: 80000, note: 'Hàng dễ vỡ (mica, figure) đóng thùng gỗ, phụ phí 30.000 ₫/kiện.',
        rates: [r(0, 30, 38000), r(30, 150, 33000), r(150, '', 29000)], demo: true }
    ];
  }

  function seed() {
    const now = Date.now();
    const v = (name, price, minQty) => ({ id: uid('v'), name, price, minQty: minQty || 1 });
    const prod = (id, catId, name, desc, leadDays, variants, ago) => ({ id, catId, name, desc, leadDays, variants, images: [], active: true, demo: true, createdAt: now - ago * D });
    const products = [
      prod('sp-namecard', 'in-giay', 'Name card', 'Giấy couche 300gsm, in sắc nét, bo góc theo yêu cầu. Giá tính theo hộp 100 cái.', 5,
        [v('Hộp 100 cái · in 1 mặt', 90000), v('Hộp 100 cái · in 2 mặt', 120000), v('Hộp 100 cái · 2 mặt, cán mờ', 140000)], 40),
      prod('sp-hopgiay', 'in-giay', 'Hộp giấy cứng nắp rời', 'Giấy Ivory 350gsm bồi carton, in 4 màu, cán màng mờ. Phù hợp đựng bánh, quà tặng, mỹ phẩm.', 8,
        [v('15 × 15 × 5 cm', 18000, 200), v('20 × 15 × 6 cm', 22000, 200), v('25 × 20 × 8 cm', 28000, 200)], 30),
      prod('sp-mockhoa', 'in-mica', 'Móc khóa acrylic', 'Mica trong 3 mm, in UV sắc nét, cắt theo hình, kèm khoen bạc.', 7,
        [v('5 × 5 cm · in 1 mặt', 9000, 50), v('6 × 6 cm · in 2 mặt', 13000, 50), v('Shaker 7 cm', 25000, 30)], 25),
      prod('sp-standee', 'in-mica', 'Standee mica', 'Mica trong 3 mm, in UV, đế cài chắc chắn.', 7,
        [v('Cao 15 cm · đế 5 cm', 35000, 10), v('Cao 20 cm · đế 8 cm', 55000, 10)], 20),
      prod('sp-figure', 'in-3d', 'Figure resin', 'In resin độ phân giải cao, chà nhám kỹ. Gửi file STL hoặc ảnh mẫu.', 6,
        [v('Cao 8 cm · chưa sơn', 120000), v('Cao 12 cm · sơn màu', 380000)], 15),
      prod('sp-tote', 'in-vai', 'Túi tote canvas', 'Canvas 12oz màu kem, in lụa, quai dài đeo vai.', 10,
        [v('35 × 40 cm · in 1 mặt', 45000, 50), v('35 × 40 cm · in 2 mặt', 58000, 50)], 12),
      prod('sp-aothun', 'in-vai', 'Áo thun cotton in DTF', 'Cotton 100% 250gsm, đủ size S–XL, in DTF bền màu.', 9,
        [v('In mặt trước khổ A4', 115000, 20), v('In 2 mặt khổ A4', 145000, 20)], 8)
    ];
    const P = id => products.find(p => p.id === id);
    const item = (pid, vi, qty) => { const p = P(pid); const vv = p.variants[vi]; return { productId: p.id, productName: p.name, catId: p.catId, variantId: vv.id, variantName: vv.name, price: vv.price, qty }; };

    const customers = [
      { id: 'kh1', name: 'Nguyễn Thu Hà',  phone: '0912345678', email: 'thuha@example.com', company: 'Tiệm bánh Mây', address: '12 Phố Huế', city: 'Hà Nội', createdAt: now - 62 * D },
      { id: 'kh2', name: 'Trần Minh Khoa', phone: '0987654321', email: 'khoa@example.com',  company: 'Studio Lam',    address: '45 Lê Lợi', city: 'TP. Hồ Chí Minh', createdAt: now - 20 * D },
      { id: 'kh3', name: 'Lê Hoàng Yến',   phone: '0903222111', email: 'yen@example.com',   company: 'Yến Merch',     address: '8 Bạch Đằng', city: 'Đà Nẵng', createdAt: now - 15 * D }
    ];
    const factories = [
      { id: 'x1', name: 'Hưng Thịnh', cn: '兴盛包装',   city: 'Đông Quản',  cats: ['in-giay'],           contact: 'WeChat: wx_hungthinh_demo', rating: 4.8, note: 'Hộp cứng, ép kim đẹp.' },
      { id: 'x2', name: 'Kim Long',   cn: '金龙印刷',   city: 'Quảng Châu', cats: ['in-giay', 'in-vai'], contact: 'WeChat: wx_kimlong_demo',   rating: 4.5, note: 'Name card, tem nhãn, giá tốt.' },
      { id: 'x3', name: 'Á Đông',     cn: '亚东亚克力', city: 'Thâm Quyến', cats: ['in-mica'],           contact: 'WeChat: wx_yadong_demo',    rating: 4.7, note: 'In UV sắc nét, cắt laser chuẩn.' },
      { id: 'x4', name: 'Tân Tạo 3D', cn: '新造三维',   city: 'Thâm Quyến', cats: ['in-3d'],             contact: 'WeChat: wx_xinzao_demo',    rating: 4.6, note: 'Resin, SLS, hoàn thiện sơn tốt.' },
      { id: 'x5', name: 'Hoa Dương',  cn: '华阳服饰',   city: 'Quảng Châu', cats: ['in-vai'],            contact: 'WeChat: wx_huayang_demo',   rating: 4.4, note: 'Áo thun, tote, in DTF.' }
    ];

    const settings = baseSettings();
    let n = 0;
    const order = (o, plan) => {
      const x = Object.assign({
        id: makeId(o.createdAt, ++n), extraFee: 0, extraNote: '', paid1: false, paid1Amount: null,
        balancePaid: false, paidNotice: null, produceStart: null, shipping: null, deliveredAt: null,
        factoryId: null, cancelReason: '', note: '', messages: [], history: [], unreadAdmin: 0, unreadCustomer: 0, demo: true
      }, o);
      const sub = x.items.reduce((a, i) => a + i.price * i.qty, 0);
      x.payPct = plan === 'full' ? 100 : depositRate(settings, sub);
      x.leadDays = Math.max.apply(null, x.items.map(i => (P(i.productId) || {}).leadDays || 7));
      x.updatedAt = x.history.length ? x.history[x.history.length - 1].at : x.createdAt;
      if (x.paid1) {
        x.paid1Amount = Math.round(money(x).total * x.payPct / 100);
        if (x.payPct >= 100) x.balancePaid = true;
      }
      return x;
    };
    const ship = c => ({ name: c.name, phone: c.phone, social: 'https://facebook.com/' + c.id + '.demo', address: c.address, city: c.city });
    const drive = name => 'https://drive.google.com/drive/folders/mau-' + name;

    const orders = [
      order({ customerId: 'kh1', items: [item('sp-namecard', 2, 5)], ...ship(customers[0]), file: drive('namecard-may'),
        status: 'da_giao', createdAt: now - 40 * D, factoryId: 'x2', paid1: true, produceStart: now - 39 * D,
        shipping: { method: 'bo', tracking: 'VC-77105', stage: 3, startedAt: now - 33 * D }, deliveredAt: now - 25 * D,
        history: [
          { at: now - 40 * D, by: 'customer', text: 'Đặt hàng, chọn thanh toán 100%' },
          { at: now - 39 * D, by: 'admin', text: 'Xác nhận đã nhận tiền, bắt đầu in' },
          { at: now - 33 * D, by: 'admin', text: 'Hàng rời xưởng, vận chuyển đường bộ' },
          { at: now - 25 * D, by: 'admin', text: 'Đã giao hàng' }
        ] }, 'full'),
      order({ customerId: 'kh1', items: [item('sp-tote', 0, 200)], ...ship(customers[0]), file: drive('tote-may'),
        status: 'van_chuyen', createdAt: now - 21 * D, factoryId: 'x5', paid1: true, produceStart: now - 20 * D,
        shipping: { method: 'bo', tracking: 'VC-88213', stage: 1, startedAt: now - 3 * D },
        history: [
          { at: now - 21 * D, by: 'customer', text: 'Đặt hàng, chọn đặt cọc 70%' },
          { at: now - 20 * D, by: 'admin', text: 'Xác nhận đã nhận tiền, bắt đầu in' },
          { at: now - 3 * D, by: 'admin', text: 'Hàng rời xưởng, vận chuyển đường bộ' },
          { at: now - 1 * D, by: 'admin', text: 'Hàng tới Cửa khẩu Lạng Sơn' }
        ] }),
      order({ customerId: 'kh1', items: [item('sp-mockhoa', 1, 300)], ...ship(customers[0]), file: drive('mockhoa-may'),
        status: 'san_xuat', createdAt: now - 6 * D, factoryId: 'x3', paid1: true, produceStart: now - 5 * D, unreadCustomer: 1,
        messages: [{ at: now - 5 * H, from: 'admin', text: 'File của bạn ổn rồi, xưởng đang in nhé. Dự kiến xong trong tuần này.' }],
        history: [
          { at: now - 6 * D, by: 'customer', text: 'Đặt hàng, chọn đặt cọc 70%' },
          { at: now - 5 * D, by: 'admin', text: 'Xác nhận đã nhận tiền, bắt đầu in' }
        ] }),
      order({ customerId: 'kh1', items: [item('sp-hopgiay', 1, 500)], ...ship(customers[0]), file: drive('hopgiay-may'),
        note: 'Logo in ép kim vàng trên nắp.', status: 'cho_coc', createdAt: now - 3 * H,
        history: [{ at: now - 3 * H, by: 'customer', text: 'Đặt hàng, chọn đặt cọc 70%' }] }),
      order({ customerId: 'kh2', items: [item('sp-standee', 1, 40)], ...ship(customers[1]), file: drive('standee-lam'),
        status: 'cho_coc', createdAt: now - 26 * H, paidNotice: now - 2 * H, unreadAdmin: 1,
        messages: [{ at: now - 2 * H, from: 'customer', text: 'Mình đã chuyển khoản, nội dung ghi mã đơn.' }],
        history: [
          { at: now - 26 * H, by: 'customer', text: 'Đặt hàng, chọn thanh toán 100%' },
          { at: now - 2 * H, by: 'customer', text: 'Báo đã chuyển khoản' }
        ] }, 'full'),
      order({ customerId: 'kh3', items: [item('sp-aothun', 0, 50)], ...ship(customers[2]), file: drive('aothun-yen'),
        status: 'san_xuat', createdAt: now - 12 * D, factoryId: 'x5', paid1: true, produceStart: now - 11 * D,
        history: [
          { at: now - 12 * D, by: 'customer', text: 'Đặt hàng, chọn đặt cọc 70%' },
          { at: now - 11 * D, by: 'admin', text: 'Xác nhận đã nhận tiền, bắt đầu in' }
        ] }),
      order({ customerId: 'kh3', items: [item('sp-figure', 0, 3)], ...ship(customers[2]), file: drive('figure-yen'),
        status: 'san_xuat', createdAt: now - 3 * D, paid1: true, produceStart: now - 2 * D,
        history: [
          { at: now - 3 * D, by: 'customer', text: 'Đặt hàng, chọn đặt cọc 50%' },
          { at: now - 2 * D, by: 'admin', text: 'Xác nhận đã nhận tiền, bắt đầu in' }
        ] }),
      order({ customerId: 'kh2', items: [item('sp-figure', 0, 2), item('sp-mockhoa', 0, 100)], ...ship(customers[1]), file: drive('figure-lam'),
        note: 'Figure theo file STL, móc khóa in logo studio.', status: 'cho_coc', createdAt: now - 40 * 60e3, unreadAdmin: 1,
        messages: [{ at: now - 30 * 60e3, from: 'customer', text: 'Shop ơi figure có in được màu trong suốt không?' }],
        history: [{ at: now - 40 * 60e3, by: 'customer', text: 'Đặt hàng, chọn đặt cọc 70%' }] })
    ];

    // Đơn in mẫu: gom từ các đơn khách đã thanh toán (đơn figure của Lê Hoàng Yến cố ý để "chưa đặt in")
    const lineFrom = (o, cny) => o.items.map((it, i) => ({ id: uid('dl'), orderId: o.id, itemIndex: i, productName: it.productName, variantName: it.variantName, qty: it.qty, cny: cny[i] }));
    const byItem = pid => orders.find(o => o.items[0].productId === pid && o.status !== 'cho_coc');
    const printJobs = [
      { id: 'dj1', code: 'DI-0001', mvd: 'SF1234567890', rate: 3650, kg: 28, whId: 'lg1', note: '', createdAt: now - 20 * D, demo: true,
        lines: lineFrom(byItem('sp-tote'), [6.5]) },
      { id: 'dj2', code: 'DI-0002', mvd: '', rate: 3650, kg: '', whId: 'lg2', note: 'Gửi chung một lô', createdAt: now - 5 * D, demo: true,
        lines: lineFrom(byItem('sp-aothun'), [19]).concat(lineFrom(byItem('sp-mockhoa'), [1.8])) }
    ];

    return { version: VERSION, seq: n, jobSeq: 2, settings, categories: baseCategories(), products, customers, factories, logistics: baseLogistics(), printJobs, jobFees: [], variantLib: baseVariantLib(), orders };
  }

  // ==== LƯU TRỮ (thay phần này khi có backend) ====
  const VERSION = 4;
  const DB_KEY = 'pinya-db-v4';
  const SESSION_KEY = 'pinya-session-';
  const CART_KEY = 'pinya-cart';
  let memory = null;
  const memSession = {};
  let memCart = [];

  function load() {
    if (CLOUD) { if (!memory) memory = emptyDb(); return memory; }
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.version === VERSION) {
          d.settings = Object.assign(baseSettings(), d.settings); // thêm trường cài đặt mới nếu có
          d.settings.look = normLook(d.settings.look);
          if (!Array.isArray(d.logistics)) d.logistics = baseLogistics();
          if (!Array.isArray(d.printJobs)) d.printJobs = [];
          if (!Array.isArray(d.jobFees)) d.jobFees = [];
          if (!Array.isArray(d.variantLib)) d.variantLib = baseVariantLib();
          memory = d;
          return d;
        }
      }
    } catch (e) {}
    if (memory) return memory;
    memory = seed();
    persist(memory);
    return memory;
  }

  function persist(d) {
    memory = d;
    if (CLOUD) { if (pageRole === 'admin' && adminOk) scheduleFlush(); return true; }
    try { localStorage.setItem(DB_KEY, JSON.stringify(d)); return true; }
    catch (e) {
      window.dispatchEvent(new CustomEvent('pinya:save-error'));
      return false;
    }
  }

  // Đọc, sửa, lưu trong một lần. fn nhận db và trả về giá trị bất kỳ.
  function update(fn) {
    const d = load();
    const r = fn(d);
    persist(d);
    return r;
  }

  function reset() { if (CLOUD) return memory; memory = seed(); persist(memory); return memory; }

  // Bỏ đơn in đã xóa khỏi các khoản phụ phí; khoản nào hết đơn in thì xóa luôn
  function pruneJobFees(d) {
    const ids = new Set((d.printJobs || []).map(j => j.id));
    d.jobFees = (d.jobFees || []).map(f => Object.assign({}, f, { jobIds: (f.jobIds || []).filter(id => ids.has(id)) },
      Array.isArray(f.parts) ? { parts: f.parts.filter(p => ids.has(p.jobId)) } : {})).filter(f => f.jobIds.length);
  }

  // Bắt đầu trống: giữ danh mục và cài đặt; xóa sản phẩm, đơn, khách, xưởng mẫu
  function clearDemo() {
    if (CLOUD) return;
    return update(d => {
      d.products = d.products.filter(p => !p.demo);
      d.orders = d.orders.filter(o => !o.demo);
      const used = new Set(d.orders.map(o => o.customerId));
      d.customers = d.customers.filter(c => used.has(c.id) || !/^kh\d$/.test(c.id));
      d.factories = d.factories.filter(f => !/_demo$/.test(f.contact || ''));
      d.logistics = (d.logistics || []).filter(w => !w.demo);
      d.printJobs = (d.printJobs || []).filter(j => !j.demo);
      pruneJobFees(d);
    });
  }

  function onChange(cb) {
    changeCbs.push(cb);
    window.addEventListener('storage', e => {
      if (e.key === DB_KEY) { memory = null; cb('db'); }
      if (e.key === CART_KEY) cb('cart');
    });
  }

  function getSession(role) {
    if (CLOUD && role === 'admin') return adminOk ? { email: adminEmail } : null;
    try { return JSON.parse(localStorage.getItem(SESSION_KEY + role) || 'null'); }
    catch (e) { return memSession[role] || null; }
  }
  function setSession(role, val) {
    if (CLOUD) return; // bản có máy chủ: phiên đăng nhập do máy chủ giữ
    memSession[role] = val;
    try {
      if (val) localStorage.setItem(SESSION_KEY + role, JSON.stringify(val));
      else localStorage.removeItem(SESSION_KEY + role);
    } catch (e) {}
  }

  // Số điện thoại khách vừa tra cứu ở mục "Theo dõi tiến độ in" (chỉ lưu trên máy khách)
  const TRACK_KEY = 'pinya-track';
  let memTrack = '';
  function getTrack() {
    try { return localStorage.getItem(TRACK_KEY) || ''; } catch (e) { return memTrack; }
  }
  function setTrack(p) {
    memTrack = p || '';
    try { if (p) localStorage.setItem(TRACK_KEY, p); else localStorage.removeItem(TRACK_KEY); } catch (e) {}
  }
  function ordersByPhone(db, phone) {
    const p = normPhone(phone);
    if (p.length < 9) return [];
    return db.orders.filter(o => normPhone(o.phone) === p || normPhone((findCustomer(db, o.customerId) || {}).phone) === p)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  // Giỏ hàng của người đang xem: [{ pid, vid, qty }]
  function getCart() {
    try { const c = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); return Array.isArray(c) ? c : []; }
    catch (e) { return memCart; }
  }
  function setCart(c) {
    memCart = c;
    try { localStorage.setItem(CART_KEY, JSON.stringify(c)); } catch (e) {}
  }
  function addToCart(pid, vid, qty) {
    const c = getCart();
    const hit = c.find(x => x.pid === pid && x.vid === vid);
    if (hit) hit.qty += qty; else c.push({ pid, vid, qty });
    setCart(c);
    return c;
  }
  // Ghép giỏ với dữ liệu sản phẩm hiện tại; bỏ dòng có sản phẩm đã xóa hoặc ẩn
  function cartLines(db) {
    return getCart().map(x => {
      const p = db.products.find(pp => pp.id === x.pid && pp.active);
      const v = p && p.variants.find(vv => vv.id === x.vid);
      return p && v ? { pid: p.id, vid: v.id, qty: x.qty, product: p, variant: v, line: v.price * x.qty } : null;
    }).filter(Boolean);
  }

  // ==== Tra cứu ====
  const findOrder = (db, id) => db.orders.find(o => o.id === id) || null;
  const findCustomer = (db, id) => db.customers.find(c => c.id === id) || null;
  const findFactory = (db, id) => db.factories.find(f => f.id === id) || null;
  const findProduct = (db, id) => db.products.find(p => p.id === id) || null;
  const findCategory = (db, id) => db.categories.find(c => c.id === id) || null;
  const findCustomerByPhone = (db, phone) => {
    const p = normPhone(phone);
    return p ? db.customers.find(c => normPhone(c.phone) === p) || null : null;
  };

  // ==== Nghiệp vụ ====
  function log(o, text, by) {
    const at = Date.now();
    o.history.push({ at, by, text });
    o.updatedAt = at;
  }

  // Hãng ship trong nước. link: trang tra cứu của hãng (chỉ ghi khi chắc đúng địa chỉ)
  const CARRIERS = [
    { id: 'ghn', name: 'GHN', link: c => 'https://donhang.ghn.vn/?order_code=' + encodeURIComponent(c) },
    { id: 'ghtk', name: 'GHTK', link: c => 'https://i.ghtk.vn/' + encodeURIComponent(c) },
    { id: 'jt', name: 'J&T Express', link: c => 'https://jtexpress.vn/vi/tracking?type=track&billcode=' + encodeURIComponent(c) },
    { id: 'spx', name: 'SPX Express', link: c => 'https://spx.vn/track?' + encodeURIComponent(c) },
    { id: 'vtp', name: 'Viettel Post' },
    { id: 'vnpost', name: 'VNPost' },
    { id: 'best', name: 'BEST Express' },
    { id: 'ahamove', name: 'Ahamove' },
    { id: 'grab', name: 'Grab / Be (ship nhanh)' },
    { id: 'khac', name: 'Hãng khác' }
  ];
  const carrierName = id => { const c = CARRIERS.find(x => x.id === id); return c && c.id !== 'khac' ? c.name : ''; };
  const carrierLink = d => { const c = d && CARRIERS.find(x => x.id === d.carrier); return c && c.link && d.code ? c.link(d.code) : ''; };

  const act = {
    upsertCustomer(db, data) {
      let c = findCustomerByPhone(db, data.phone);
      if (c) {
        ['name', 'email', 'company', 'address', 'city'].forEach(k => { if (data[k] && !c[k]) c[k] = data[k]; });
        return c;
      }
      c = { id: uid('kh'), name: (data.name || '').trim(), phone: normPhone(data.phone),
        email: data.email || '', company: data.company || '', address: data.address || '', city: data.city || '', createdAt: Date.now() };
      db.customers.push(c);
      return c;
    },
    // lines: [{ product, variant, qty }] từ cartLines(); info.payPct: 100 hoặc tỷ lệ cọc
    placeOrder(db, lines, info, customerId) {
      const now = Date.now();
      const reserved = info.code && !db.orders.some(x => x.id === info.code) ? info.code : '';
      if (!reserved) db.seq = (db.seq || 0) + 1;
      const o = {
        id: reserved || makeId(now, db.seq), customerId, status: 'cho_coc', createdAt: now, updatedAt: now,
        items: lines.map(l => ({ productId: l.product.id, productName: l.product.name, catId: l.product.catId,
          variantId: l.variant.id, variantName: l.variant.name, price: l.variant.price, qty: l.qty })),
        name: info.name, phone: normPhone(info.phone), social: info.social || '', address: info.address || '', city: info.city || DEST[0],
        file: info.file || '', note: info.note || '', payPct: info.payPct,
        leadDays: Math.max.apply(null, lines.map(l => +l.product.leadDays || 7)),
        extraFee: 0, extraNote: '', paid1: false, paid1Amount: null, balancePaid: false,
        paidNotice: null, produceStart: null, shipping: null, deliveredAt: null, factoryId: null, cancelReason: '',
        messages: [], history: [], unreadAdmin: 0, unreadCustomer: 0
      };
      log(o, 'Đặt hàng, chọn ' + payLabel(o).toLowerCase(), 'customer');
      if (info.proof) {
        // Khách đã chuyển khoản và gửi ảnh trước khi đặt
        o.proof = info.proof; o.payRef = info.code || null; o.paidNotice = now;
        log(o, 'Gửi ảnh chụp chuyển khoản', 'customer');
        act.sendMessage(db, o, 'customer', 'Mình đã chuyển khoản ' + fmt.vnd(money(o).first) + ', nội dung ghi ' + (info.code || o.id) + '. Ảnh chụp chuyển khoản gửi kèm đơn.');
      }
      db.orders.push(o);
      return o;
    },
    // Shop tự tạo đơn cho khách nhắn qua mạng xã hội. info: { code, name, phone, social, source, address, note,
    //   items: [{ productId, productName, catId, variantId, variantName, price, qty }], payPct, shipFee, proof }
    createOrder(db, info) {
      const now = Date.now();
      const phone = normPhone(info.phone);
      const key = socialKey(info.social);
      let c = (phone && findCustomerByPhone(db, phone)) || (key && db.customers.find(x => socialKey(x.social) === key)) || null;
      if (!c && key) { const old = db.orders.find(x => x.customerId && socialKey(x.social) === key); if (old) c = findCustomer(db, old.customerId); }
      if (!c) {
        c = { id: uid('kh'), name: info.name, phone, social: info.social, email: '', company: '', address: info.address, city: '', createdAt: now };
        db.customers.push(c);
      } else {
        if (!c.phone && phone) c.phone = phone;
        if (!c.social && info.social) c.social = info.social;
        if (!c.address && info.address) c.address = info.address;
      }
      let id = info.code && !db.orders.some(x => x.id === info.code) ? info.code : '';
      if (!id) { db.seq = (db.seq || 0) + 1; id = makeId(now, db.seq); }
      const prods = info.items.map(it => findProduct(db, it.productId)).filter(Boolean);
      const o = {
        id, customerId: c.id, status: 'cho_coc', createdAt: now, updatedAt: now, byShop: true,
        items: info.items.map(it => ({ productId: it.productId || null, productName: it.productName, catId: it.catId || null,
          variantId: it.variantId || null, variantName: it.variantName || '', price: Math.round(+it.price || 0), qty: Math.round(+it.qty || 1) })),
        name: info.name, phone, social: info.social || '', source: info.source || '', address: info.address || '', city: '',
        file: info.file || '', note: info.note || '', payPct: info.payPct,
        leadDays: prods.length ? Math.max.apply(null, prods.map(p => +p.leadDays || 7)) : 7,
        extraFee: 0, extraNote: '', shipFee: Math.round(+info.shipFee || 0), paid1: false, paid1Amount: null, balancePaid: false,
        paidNotice: null, produceStart: null, shipping: null, deliveredAt: null, factoryId: null, cancelReason: '',
        messages: [], history: [], unreadAdmin: 0, unreadCustomer: 0
      };
      log(o, 'Shop tạo đơn' + (o.source ? ' (khách nhắn qua ' + o.source + ')' : '') + ', ' + payLabel(o).toLowerCase(), 'admin');
      if (!money(o).first) {
        // Thanh toán sau, không có phí ship trả trước: vào làm luôn
        o.status = 'san_xuat'; o.produceStart = now;
      } else if (info.proof) {
        o.proof = info.proof; o.paidNotice = now;
        log(o, 'Shop lưu ảnh chụp chuyển khoản của khách', 'admin');
      }
      db.orders.push(o);
      return o;
    },
    sendMessage(db, o, from, text) {
      o.messages.push({ at: Date.now(), from, text });
      if (from === 'customer') o.unreadAdmin = (o.unreadAdmin || 0) + 1;
      else o.unreadCustomer = (o.unreadCustomer || 0) + 1;
      o.updatedAt = Date.now();
    },
    markRead(db, o, who) {
      if (who === 'admin') o.unreadAdmin = 0; else o.unreadCustomer = 0;
    },
    // Khách
    notifyPaid(db, o) {
      o.paidNotice = Date.now();
      log(o, 'Báo đã chuyển khoản', 'customer');
      act.sendMessage(db, o, 'customer', 'Mình đã chuyển khoản ' + fmt.vnd(money(o).first) + ', nội dung ghi ' + o.id + '.');
    },
    // Giao cho vận chuyển: ghi hãng + mã vận đơn gửi khách, đơn chuyển sang "Đã giao cho vận chuyển"
    shipToCustomer(db, o, carrier, code) {
      code = String(code || '').trim();
      const now = Date.now();
      o.delivery = { carrier: carrier || '', code, at: now };
      o.shipping = Object.assign({ method: 'bo', tracking: '' }, o.shipping || {}, { stage: 3, startedAt: (o.shipping && o.shipping.startedAt) || now });
      o.status = 'van_chuyen';
      log(o, 'Giao cho vận chuyển: ' + (carrierName(carrier) ? carrierName(carrier) + ' ' : '') + code, 'admin');
      o.unreadCustomer = (o.unreadCustomer || 0) + 1;
    },
    // Mã vận đơn gửi hàng cho khách (chặng trong nước, khác mã của đơn in). Khách thấy mã này khi tra đơn.
    setDelivery(db, o, carrier, code) {
      code = String(code || '').trim();
      const before = o.delivery || {};
      if (!code) { if (before.code) { o.delivery = null; log(o, 'Xóa mã vận đơn gửi khách', 'admin'); } return; }
      if (before.code === code && before.carrier === carrier) return;
      o.delivery = { carrier: carrier || '', code, at: Date.now() };
      log(o, 'Sửa mã vận đơn gửi khách: ' + (carrierName(carrier) ? carrierName(carrier) + ' ' : '') + code, 'admin');
      o.unreadCustomer = (o.unreadCustomer || 0) + 1;
      o.updatedAt = Date.now();
    },
    setFile(db, o, file) {
      o.file = file;
      log(o, 'Cập nhật link file thiết kế', 'customer');
      o.unreadAdmin = (o.unreadAdmin || 0) + 1;
    },
    // Quản trị
    confirmPayment(db, o) {
      const m = money(o);
      o.paid1 = true;
      o.paid1Amount = m.first;
      if (o.payPct >= 100 || m.first >= m.total) o.balancePaid = true;
      o.paidNotice = null;
      o.status = 'san_xuat';
      o.produceStart = Date.now();
      log(o, 'Xác nhận đã nhận tiền, bắt đầu in', 'admin');
    },
    // whId, kg: kho trung chuyển và cân nặng (không bắt buộc); phí ship là chi phí nội bộ, khách không thấy
    startShipping(db, o, method, tracking, whId, kg) {
      const w = (db.logistics || []).find(x => x.id === whId);
      const q = w ? shipQuote(w, kg) : null;
      o.shipping = { method, tracking, stage: 0, startedAt: Date.now(), warehouseId: w ? w.id : null, warehouseName: w ? w.name : '', kg: +kg || 0, cost: q && q.ok ? q.cost : null };
      o.status = 'van_chuyen';
      log(o, 'Hàng rời xưởng, vận chuyển ' + SHIP_METHODS[method].name.toLowerCase() + (w ? ' qua ' + w.name : ''), 'admin');
    },
    savePrintJob(db, j) {
      db.printJobs = db.printJobs || [];
      const i = db.printJobs.findIndex(x => x.id === j.id);
      if (i >= 0) db.printJobs[i] = Object.assign({}, db.printJobs[i], j);
      else {
        db.jobSeq = (db.jobSeq || db.printJobs.length) + 1;
        db.printJobs.unshift(Object.assign({ createdAt: Date.now(), code: 'DI-' + String(db.jobSeq).padStart(4, '0') }, j));
      }
      // Ghi vào lịch sử các đơn khách vừa được đưa vào đơn in
      const saved = db.printJobs.find(x => x.id === j.id);
      new Set((j.lines || []).map(l => l.orderId)).forEach(oid => {
        const o = findOrder(db, oid);
        if (o && !o.history.some(h => h.jobId === j.id)) {
          o.history.push({ at: Date.now(), by: 'admin', text: 'Đã đặt in trong đơn ' + saved.code, jobId: j.id });
          o.updatedAt = Date.now();
        }
      });
      if (+j.rate > 0) db.settings.lastRate = +j.rate; // nhớ tỷ giá lần gần nhất để điền sẵn
      // Đơn in đã gộp theo dõi: mã vận đơn dùng chung cho cả nhóm
      if (saved.groupId) groupOf(db.printJobs, saved).forEach(x => { x.mvd = saved.mvd; });
    },
    // Gộp theo dõi: các đơn in giữ tỷ giá, sản phẩm, cân nặng riêng; dùng chung mã vận đơn và trạng thái kho
    groupJobs(db, ids, mvd) {
      const js = (db.printJobs || []).filter(j => ids.includes(j.id));
      if (js.length < 2) return 0;
      const gid = (js.find(j => j.groupId) || {}).groupId || uid('kg');
      const all = new Set(js.map(j => j.groupId).filter(Boolean));
      const members = (db.printJobs || []).filter(j => ids.includes(j.id) || all.has(j.groupId));
      const pickMax = k => members.map(j => j[k]).filter(Boolean).sort().pop() || null;
      const cnAt = pickMax('cnAt'), vnAt = pickMax('vnAt');
      members.forEach(j => {
        j.groupId = gid;
        if (mvd != null) j.mvd = mvd;
        if (cnAt) j.cnAt = cnAt;
        if (vnAt) j.vnAt = vnAt;
      });
      return members.length;
    },
    // Bấm "Đã nhập kho": đơn in (và cả kiện gộp) về kho VN hôm nay → các đơn khách của nó thành "Sẵn sàng giao"
    jobArrived(db, id) {
      const j = (db.printJobs || []).find(x => x.id === id);
      if (!j) return 0;
      const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
      const mates = groupOf(db.printJobs, j);
      mates.forEach(x => { if (!x.vnAt) x.vnAt = today; if (!x.cnAt) x.cnAt = x.vnAt; });
      return mates.length;
    },
    ungroupJobs(db, gid) {
      (db.printJobs || []).forEach(j => { if (j.groupId === gid) delete j.groupId; });
    },
    // Kết quả tra kho → đơn in. Trạng thái chỉ đi tới. Kiện dùng chung cho nhiều đơn in thì chỉ ghi cân cả kiện
    // (trackKg) để shop tự chia; kiện riêng thì điền luôn cân nặng nếu đơn chưa có.
    applyTrack(db, results) {
      const by = new Map(results.map(r => [String(r.code).toUpperCase(), r]));
      const jobs = (db.printJobs || []).filter(j => mvdCodes(j.mvd).length);
      const uses = new Map();
      jobs.forEach(j => mvdCodes(j.mvd).forEach(c => uses.set(c, (uses.get(c) || 0) + 1)));
      const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
      const out = [];
      jobs.forEach(j => {
        const cs = mvdCodes(j.mvd);
        const rs = cs.map(c => by.get(c));
        if (rs.some(r => !r)) return;
        const before = jobStatus(j).label;
        const notes = [];
        rs.forEach(r => {
          const who = cs.length > 1 ? 'Kiện ' + r.code + ': ' : '';
          if (r.error) notes.push(who + 'lỗi khi tra (' + r.error + ')');
          else if (!r.found) notes.push(who + 'kho chưa có mã này (chưa khai báo hoặc hàng chưa nhập kho TQ)');
          else if (r.unknown) notes.push(who + 'chưa hiểu trạng thái “' + r.status + '”, giữ nguyên');
        });
        const reached = Math.min.apply(null, rs.map(r => +r.level || 0));
        const lastDate = k => { const ds = rs.map(r => r[k]); return ds.every(Boolean) ? ds.sort().pop() : null; };
        if (reached >= 1) j.cnAt = lastDate('cn_date') || j.cnAt || today;
        if (reached >= 2) j.vnAt = lastDate('vn_date') || j.vnAt || today;
        j.trackStatus = rs.map(r => (cs.length > 1 ? r.code + ': ' : '') + (r.status || 'chưa có')).join(' · ');
        j.trackAt = Date.now();
        const weighed = rs.filter(r => r.weight_kg != null && +r.weight_kg > 0);
        if (weighed.length) {
          const kg = Math.round(weighed.reduce((a, r) => a + +r.weight_kg, 0) * 1000) / 1000;
          if (cs.some(c => uses.get(c) > 1)) { j.trackKg = kg; notes.push('Kho cân cả kiện ' + fmt.num(kg) + ' kg: chia cho từng đơn rồi nhập cân'); }
          else if (!(+j.kg > 0)) j.kg = kg;
        }
        const after = jobStatus(j).label;
        out.push({ id: j.id, code: j.code, mvd: j.mvd, before, after, carrier: j.trackStatus, note: notes.join('. ') });
      });
      return out;
    },
    // Gộp theo dõi đơn khách: tiền vẫn tính riêng, các bước gửi hàng làm một lần cho cả nhóm
    groupOrders(db, ids) {
      const os = db.orders.filter(o => ids.includes(o.id));
      if (os.length < 2) return 0;
      const gid = (os.find(o => o.groupId) || {}).groupId || uid('gd');
      const all = new Set(os.map(o => o.groupId).filter(Boolean));
      const members = db.orders.filter(o => ids.includes(o.id) || all.has(o.groupId));
      members.forEach(o => {
        if (o.groupId !== gid) { o.groupId = gid; log(o, 'Gộp theo dõi với ' + members.filter(x => x !== o).map(x => x.id).join(', '), 'admin'); }
      });
      return members.length;
    },
    ungroupOrder(db, o) {
      const gid = o.groupId;
      if (!gid) return;
      delete o.groupId;
      log(o, 'Tách khỏi nhóm gộp theo dõi', 'admin');
      const rest = db.orders.filter(x => x.groupId === gid);
      if (rest.length === 1) delete rest[0].groupId;
    },
    deletePrintJob(db, id) {
      db.printJobs = (db.printJobs || []).filter(j => j.id !== id);
      pruneJobFees(db);
    },
    saveJobFee(db, f) {
      db.jobFees = db.jobFees || [];
      const i = db.jobFees.findIndex(x => x.id === f.id);
      if (i >= 0) db.jobFees[i] = Object.assign({}, db.jobFees[i], f);
      else db.jobFees.unshift(Object.assign({ createdAt: Date.now() }, f));
    },
    deleteJobFee(db, id) {
      db.jobFees = (db.jobFees || []).filter(f => f.id !== id);
    },
    saveVarGroup(db, g) {
      db.variantLib = db.variantLib || [];
      const i = db.variantLib.findIndex(x => x.id === g.id);
      if (i >= 0) db.variantLib[i] = g; else db.variantLib.push(g);
    },
    deleteVarGroup(db, id) {
      db.variantLib = (db.variantLib || []).filter(x => x.id !== id);
    },
    // Shop sửa đơn: khách, nguồn đơn, sản phẩm (thêm, bớt, xóa, sửa giá), cách thanh toán, phí ship,
    // và tổng số tiền khách đã chuyển (info.paid). Nhận đủ tiền lần đầu khi đơn đang chờ thanh toán thì chuyển sang làm.
    updateOrder(db, o, info) {
      const now = Date.now();
      ['name', 'social', 'source', 'address', 'file', 'note'].forEach(k => { if (info[k] != null) o[k] = info[k]; });
      if (info.phone != null) o.phone = normPhone(info.phone);
      const c = findCustomer(db, o.customerId);
      if (c) { if (!c.phone && o.phone) c.phone = o.phone; if (!c.social && o.social) c.social = o.social; if (!c.address && o.address) c.address = o.address; }
      o.items = info.items.map(it => ({ productId: it.productId || null, productName: it.productName, catId: it.catId || null,
        variantId: it.variantId || null, variantName: it.variantName || '', price: Math.round(+it.price || 0), qty: Math.round(+it.qty || 1) }));
      const prods = o.items.map(it => findProduct(db, it.productId)).filter(Boolean);
      if (prods.length) o.leadDays = Math.max.apply(null, prods.map(p => +p.leadDays || 7));
      const paidBefore = money(o).paid;
      o.payPct = info.payPct;
      o.shipFee = Math.round(+info.shipFee || 0);
      log(o, 'Shop sửa đơn', 'admin');
      act.setPaid(db, o, info.paid, paidBefore);
    },
    // Tổng số tiền khách đã chuyển. Đơn đang chờ thanh toán mà nhận đủ lần đầu thì chuyển sang làm.
    setPaid(db, o, amount, before) {
      const now = Date.now();
      if (before == null) before = money(o).paid;
      const paid = Math.max(0, Math.round(+amount || 0));
      o.paid1 = false; o.paid1Amount = null; o.balancePaid = false;
      const m = money(o); // m.first: số tiền lần đầu theo cách thanh toán hiện tại
      if (paid > 0) { o.paid1 = true; o.paid1Amount = paid; o.balancePaid = paid >= m.total; }
      if (paid !== before) log(o, 'Cập nhật số tiền khách đã chuyển: ' + fmt.vnd(paid), 'admin');
      if (o.status === 'cho_coc' && (paid > 0 ? paid >= m.first : !m.first)) {
        o.status = 'san_xuat'; o.produceStart = o.produceStart || now; o.paidNotice = null;
        log(o, 'Chuyển sang “' + STATUSES.san_xuat.admin + '”', 'admin');
      }
    },
    saveLogistic(db, w) {
      db.logistics = db.logistics || [];
      const i = db.logistics.findIndex(x => x.id === w.id);
      if (i >= 0) db.logistics[i] = Object.assign({}, db.logistics[i], w);
      else db.logistics.push(w);
    },
    deleteLogistic(db, id) {
      db.logistics = (db.logistics || []).filter(w => w.id !== id);
    },
    setShipStage(db, o, i) {
      o.shipping.stage = i;
      log(o, i === 3 ? 'Đang giao đến khách' : 'Hàng tới ' + SHIP_STAGES[i], 'admin');
    },
    markDelivered(db, o) {
      o.deliveredAt = Date.now();
      if (o.shipping) o.shipping.stage = 3;
      o.status = 'da_giao';
      log(o, 'Đã giao hàng', 'admin');
    },
    confirmBalance(db, o) {
      o.balancePaid = true;
      log(o, 'Xác nhận đã thanh toán đủ', 'admin');
    },
    setExtraFee(db, o, fee, note) {
      o.extraFee = fee;
      o.extraNote = note;
      log(o, fee ? 'Cập nhật phụ phí ' + fmt.vnd(fee) + (note ? ': ' + note : '') : 'Bỏ phụ phí', 'admin');
    },
    cancel(db, o, reason, by) {
      o.status = 'huy';
      o.cancelReason = reason || '';
      log(o, 'Hủy đơn' + (reason ? ': ' + reason : ''), by);
    },
    reopen(db, o) {
      o.status = o.paid1 ? 'san_xuat' : 'cho_coc';
      o.cancelReason = '';
      log(o, 'Mở lại đơn', 'admin');
    },
    setStatus(db, o, s) {
      o.status = s;
      if (s === 'san_xuat' && !o.produceStart) o.produceStart = Date.now();
      log(o, 'Đổi trạng thái sang “' + STATUSES[s].admin + '”', 'admin');
    },
    setFactory(db, o, id) {
      o.factoryId = id || null;
      const f = findFactory(db, id);
      log(o, f ? 'Giao cho xưởng ' + f.name : 'Bỏ chọn xưởng', 'admin');
    },
    saveProduct(db, p) {
      const i = db.products.findIndex(x => x.id === p.id);
      if (i >= 0) db.products[i] = Object.assign({}, db.products[i], p);
      else db.products.unshift(Object.assign({ createdAt: Date.now() }, p));
    },
    deleteProduct(db, id) {
      db.products = db.products.filter(p => p.id !== id);
    },
    saveCategory(db, c) {
      const i = db.categories.findIndex(x => x.id === c.id);
      if (i >= 0) Object.assign(db.categories[i], c);
      else db.categories.push(c);
    },
    deleteCategory(db, id) {
      db.categories = db.categories.filter(c => c.id !== id);
    }
  };

  // ==== MÁY CHỦ (Cloudflare: /api, dữ liệu D1, ảnh R2) ====
  // Bật khi assets/config.js có PINYA_CONFIG.api. Không có thì web chạy chế độ thử, lưu trong trình duyệt.
  // Ý tưởng: bộ nhớ trong trang (memory) vẫn là nguồn đọc đồng bộ như cũ; mọi thay đổi của quản trị được so với
  // bản đã đồng bộ rồi ghi lên bảng "records". Khách không ghi trực tiếp, chỉ gọi 3 hàm đặt hàng/xem đơn/thao tác đơn.
  const CFG = window.PINYA_CONFIG || {};
  const API = String(CFG.api || '').replace(/\/$/, '');
  const CLOUD = !!API;
  const TOKEN_KEY = 'pinya-token';
  let token = ''; try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (e) {}
  const setToken = t => { token = t || ''; try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} };
  // Gọi máy chủ. body là đối tượng (gửi JSON) hoặc Blob (gửi ảnh). Lỗi: Error có .status
  async function api(path, opt) {
    opt = opt || {};
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    let body = opt.body;
    if (body !== undefined && !(body instanceof Blob)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    else if (body instanceof Blob) headers['Content-Type'] = body.type || 'application/octet-stream';
    const r = await fetch(API + '/' + path, { method: opt.method || (body === undefined ? 'GET' : 'POST'), headers, body, cache: 'no-store' });
    if (opt.raw && r.ok) return r;
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok) {
      const e = new Error((j && j.error) || ('Máy chủ trả lỗi ' + r.status));
      e.status = r.status;
      throw e;
    }
    return j;
  }
  const SEP = '\u0001';
  const PUBLIC_KINDS = ['settings', 'category', 'product'];
  const COLLECTIONS = [['category', 'categories'], ['product', 'products'], ['customer', 'customers'], ['factory', 'factories'],
    ['logistic', 'logistics'], ['printjob', 'printJobs'], ['jobfee', 'jobFees'], ['varlib', 'variantLib'], ['order', 'orders']];
  let started = false, pageRole = 'shop', adminOk = false, adminEmail = '', loadError = null;
  const synced = new Map(); // khóa → { json, ts }: trạng thái đã có trên máy chủ
  const changeCbs = [];
  let serverHasSettings = false;
  let lastPull = '', flushing = false, again = false, retryT = null, pollT = null, syncState = 'ok', pollBound = false;

  const emitChange = () => changeCbs.forEach(cb => { try { cb('db'); } catch (e) {} });
  const setSync = st => { syncState = st; window.dispatchEvent(new CustomEvent('pinya:sync', { detail: st })); };
  const errText = e => {
    const m = String((e && e.message) || e || '');
    if (/fetch|network|load failed|timeout/i.test(m)) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
    return m || 'Có lỗi xảy ra, thử lại sau.';
  };

  function emptyDb() {
    return { version: VERSION, seq: 0, jobSeq: 0, settings: baseSettings(), categories: [], products: [], customers: [], factories: [],
      logistics: [], printJobs: [], jobFees: [], variantLib: [], orders: [] };
  }

  // Mọi thứ trong db thành các dòng (kind, id, data). adminEmail không đưa lên máy chủ (đăng nhập do máy chủ quản).
  function flatten(d) {
    const m = new Map();
    const add = (kind, id, data, extra) => m.set(kind + SEP + id, Object.assign({ kind, id, data, pos: 0, phone: null }, extra));
    const st = Object.assign({}, d.settings); delete st.adminEmail;
    add('settings', 'main', st);
    COLLECTIONS.forEach(([kind, key]) => (d[key] || []).forEach((x, i) => add(kind, x.id, x, {
      pos: kind === 'category' ? i : 0,
      phone: kind === 'order' || kind === 'customer' ? normPhone(x.phone) : null
    })));
    add('meta', 'counters', { jobSeq: d.jobSeq || 0 });
    return m;
  }
  const sig = v => JSON.stringify([v.data, v.pos]);

  const byCreatedDesc = (a, b) => (b.data.createdAt || 0) - (a.data.createdAt || 0);
  const byCreatedAsc = (a, b) => (a.data.createdAt || 0) - (b.data.createdAt || 0);
  const byRowCreated = (a, b) => String(a.created_at).localeCompare(String(b.created_at));
  const sorter = kind => kind === 'category' ? ((a, b) => a.pos - b.pos)
    : ['product', 'printjob', 'jobfee'].includes(kind) ? byCreatedDesc
    : ['order', 'customer'].includes(kind) ? byCreatedAsc : byRowCreated;

  function applySettings(d, data) {
    d.settings = Object.assign(baseSettings(), data || {});
    d.settings.look = normLook(d.settings.look);
  }

  function buildFromRows(rows) {
    const d = emptyDb();
    const by = {};
    rows.forEach(r => { (by[r.kind] = by[r.kind] || []).push(r); });
    applySettings(d, (by.settings || [])[0] && by.settings[0].data);
    COLLECTIONS.forEach(([kind, key]) => { d[key] = (by[kind] || []).sort(sorter(kind)).map(r => r.data); });
    const meta = (by.meta || []).find(r => r.id === 'counters');
    d.jobSeq = meta ? +meta.data.jobSeq || 0 : 0;
    memory = d;
    // Gốc so sánh lấy từ chính bộ nhớ vừa dựng, để giá trị mặc định thêm vào không bị coi là thay đổi chưa lưu
    const flat = flatten(d);
    synced.clear();
    const ts = {}; rows.forEach(r => { ts[r.kind + SEP + r.id] = r.updated_at; });
    serverHasSettings = !!(by.settings && by.settings.length);
    // Mọi thứ hiện có coi là đã đồng bộ. Riêng cài đặt khi máy chủ còn trống: để chưa đồng bộ, lần đăng nhập đầu sẽ ghi lên.
    flat.forEach((v, k) => { if (serverHasSettings || k !== 'settings' + SEP + 'main') synced.set(k, { json: sig(v), ts: ts[k] || '' }); });
    lastPull = rows.reduce((a, r) => (r.updated_at > a ? r.updated_at : a), '');
  }

  async function fetchRows(onlyPublic, since) {
    const q = 'since=' + (parseInt(since, 10) || 0) + (onlyPublic ? '&public=1' : '');
    return (await api('records?' + q)).rows || [];
  }
  async function fetchAll() {
    buildFromRows(await fetchRows(!(pageRole === 'admin' && adminOk)));
  }

  function diff() {
    const cur = flatten(memory);
    const ups = [], dels = [];
    cur.forEach((v, k) => { const j = sig(v); const s = synced.get(k); if (!s || s.json !== j) ups.push({ k, v, j, s }); });
    synced.forEach((s, k) => { if (!cur.has(k)) dels.push({ k, s }); });
    return { ups, dels };
  }
  const pendingCount = () => { if (!CLOUD || !memory || !adminOk) return 0; const d = diff(); return d.ups.length + d.dels.length; };

  function scheduleFlush() { setSync('saving'); clearTimeout(retryT); setTimeout(flush, 0); }

  async function flush() {
    if (flushing) { again = true; return; }
    flushing = true;
    try {
      do {
        again = false;
        const { ups, dels } = diff();
        const gone = {};
        dels.forEach(x => { const [kind, id] = x.k.split(SEP); (gone[kind] = gone[kind] || []).push(id); });
        // Đơn đã có: chỉ ghi nếu chưa ai (khách) sửa từ lúc tải; nếu khách vừa cập nhật đơn thì báo xung đột
        const guarded = ups.filter(x => x.v.kind === 'order' && x.s && x.s.ts);
        const rest = ups.filter(x => !guarded.includes(x));
        const row = x => ({ kind: x.v.kind, id: x.v.id, data: x.v.data, phone: x.v.phone, pos: x.v.pos });
        let first = true;
        for (let i = 0; first || i < rest.length; i += 100) {
          const chunk = rest.slice(i, i + 100);
          const req = { ups: chunk.map(row) };
          if (first) {
            req.dels = Object.keys(gone).map(kind => ({ kind, ids: gone[kind] }));
            req.guarded = guarded.map(x => Object.assign(row(x), { ts: x.s.ts }));
          }
          const r = await api('records', { body: req });
          const bad = new Set((r.conflicts || []).map(c => c.kind + SEP + c.id));
          if (first) {
            Object.keys(gone).forEach(kind => gone[kind].forEach(id => synced.delete(kind + SEP + id)));
            guarded.forEach(x => { if (!bad.has(x.k)) synced.set(x.k, { json: x.j, ts: r.updated_at }); });
          }
          chunk.forEach(x => synced.set(x.k, { json: x.j, ts: r.updated_at || (x.s && x.s.ts) || '' }));
          if (bad.size) {
            await fetchAll();
            setSync('ok');
            window.dispatchEvent(new CustomEvent('pinya:conflict'));
            emitChange();
            return;
          }
          first = false;
        }
        if (!again && pendingCount()) again = true;
      } while (again);
      setSync('ok');
    } catch (e) {
      const authLost = e && (e.status === 401 || e.status === 403);
      if (authLost) {
        adminOk = false;
        setSync('error');
        window.dispatchEvent(new CustomEvent('pinya:auth-lost'));
      } else {
        setSync('error');
        window.dispatchEvent(new CustomEvent('pinya:save-error', { detail: errText(e) }));
        if (!e || e.status !== 410) retryT = setTimeout(flush, 8000); // 410: web đã khóa, thử lại cũng vô ích
      }
    } finally { flushing = false; }
  }

  // Ghép các dòng mới từ máy chủ vào bộ nhớ (quản trị mở nhiều thiết bị, hoặc khách vừa nhắn tin)
  function mergeRows(rows) {
    rows.forEach(r => {
      if (r.kind === 'settings') applySettings(memory, r.data);
      else if (r.kind === 'meta') { if (r.id === 'counters') { memory.jobSeq = +r.data.jobSeq || 0; } }
      else {
        const col = COLLECTIONS.find(c => c[0] === r.kind);
        if (!col) return;
        const arr = memory[col[1]];
        const i = arr.findIndex(x => x.id === r.id);
        if (i >= 0) arr[i] = r.data; else arr.push(r.data);
        if (r.kind === 'category') {
          const pos = {}; rows.filter(x => x.kind === 'category').forEach(x => { pos[x.id] = x.pos; });
          arr.sort((a, b) => (pos[a.id] != null ? pos[a.id] : 1e9) - (pos[b.id] != null ? pos[b.id] : 1e9));
        } else if (['product', 'printjob', 'jobfee'].includes(r.kind)) arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        else if (['order', 'customer'].includes(r.kind)) arr.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      }
    });
    const flat = flatten(memory);
    rows.forEach(r => { const k = r.kind + SEP + r.id; if (flat.has(k)) synced.set(k, { json: sig(flat.get(k)), ts: r.updated_at }); });
  }

  async function pullChanges() {
    if (!started || pageRole !== 'admin' || !adminOk || flushing || document.hidden || pendingCount()) return;
    const rows = await fetchRows(false, lastPull);
    if (!rows.length) return;
    rows.forEach(r => { if (r.updated_at > lastPull) lastPull = r.updated_at; });
    const fresh = rows.filter(r => { const s = synced.get(r.kind + SEP + r.id); return !s || s.ts !== r.updated_at; });
    if (!fresh.length) return;
    mergeRows(fresh);
    emitChange();
  }

  async function checkAdmin() {
    if (!token) { adminOk = false; adminEmail = ''; return false; }
    let me = null;
    try { me = await api('me'); } catch (e) { if (e.status !== 401) throw e; }
    adminOk = !!(me && me.admin);
    adminEmail = adminOk ? me.email : '';
    if (!me || !me.email) setToken('');
    return adminOk;
  }

  // Lần đầu quản trị đăng nhập vào máy chủ còn trống: tạo cài đặt và 4 danh mục mặc định
  function ensureSeed() {
    if (!serverHasSettings) { memory.categories = baseCategories(); scheduleFlush(); }
  }

  function startPolling() {
    clearInterval(pollT);
    const tick = () => {
      if (document.hidden) return;
      if (pageRole === 'admin') pullChanges().catch(() => {});
      else if (getTrack()) cust.refresh().catch(() => {});
    };
    pollT = setInterval(tick, 20000);
    if (!pollBound) { pollBound = true; document.addEventListener('visibilitychange', tick); }
  }

  async function init(r) {
    pageRole = r === 'admin' ? 'admin' : 'shop';
    if (!CLOUD) { load(); return; }
    try {
      started = true;
      if (pageRole === 'admin') await checkAdmin();
      await fetchAll();
      if (pageRole === 'admin' && adminOk) ensureSeed();
      if (pageRole === 'shop' && getTrack()) { try { await cust.track(getTrack()); } catch (e) {} }
      startPolling();
    } catch (e) { loadError = e; }
    if (pageRole === 'admin') window.addEventListener('beforeunload', e => { if (flushing || pendingCount()) { e.preventDefault(); e.returnValue = ''; } });
  }

  const auth = {
    async signIn(email, pass) {
      if (!CLOUD) return { ok: false, error: 'Chưa cấu hình.' };
      try {
        let r;
        try { r = await api('login', { body: { email, password: pass } }); }
        catch (e) { return { ok: false, error: e.status ? e.message : errText(e) }; }
        setToken(r.token);
        if (!(await checkAdmin())) { await auth.signOut(); return { ok: false, error: 'Tài khoản này chưa được cấp quyền quản trị.' }; }
        await fetchAll();
        ensureSeed();
        startPolling();
        return { ok: true };
      } catch (e) { return { ok: false, error: errText(e) }; }
    },
    async signOut() {
      try { if (token) await api('logout', { body: {} }); } catch (e) {}
      setToken('');
      adminOk = false; adminEmail = '';
      try { await fetchAll(); } catch (e) {}
    }
  };

  // ==== Khách: đặt hàng và theo dõi đơn (qua máy chủ, hoặc ghi thẳng bộ nhớ ở chế độ thử) ====
  const cust = {
    async track(phone) {
      phone = normPhone(phone);
      if (!CLOUD) return ordersByPhone(load(), phone);
      const data = await api('track', { body: { phone } });
      load().orders = data || [];
      return load().orders;
    },
    async refresh() {
      const phone = getTrack();
      if (!CLOUD || !phone) return;
      const before = JSON.stringify(load().orders);
      await cust.track(phone);
      if (JSON.stringify(load().orders) !== before) emitChange();
    },
    async submitOrder(lines, info) {
      if (!CLOUD) return update(d => { const c = act.upsertCustomer(d, info); return act.placeOrder(d, lines, info, c.id); });
      const data = await api('order', { body: { order: {
        name: info.name, phone: normPhone(info.phone), social: info.social || '', address: info.address || '', city: info.city || '',
        file: info.file || '', note: info.note || '', payPct: info.payPct, code: info.code || '', proof: info.proof || '',
        items: lines.map(l => ({ productId: l.pid, variantId: l.vid, qty: l.qty }))
      } } });
      const db = load();
      db.orders = (db.orders || []).filter(o => o.id !== data.id).concat(data);
      return data;
    },
    // Giữ trước mã đơn để khách ghi vào nội dung chuyển khoản (đơn đặt sau khi đã chuyển)
    async reserveCode() {
      if (!CLOUD) {
        let code = '';
        update(d => { d.seq = (d.seq || 0) + 1; code = makeId(Date.now(), d.seq); });
        return code;
      }
      return api('reserve', { body: {} });
    },
    // Ảnh chụp chuyển khoản: nén lại rồi tải lên kho riêng (chỉ admin xem). Chế độ thử: giữ ảnh trong bộ nhớ.
    async uploadProof(file) {
      const dataUrl = await fileToDataUrl(file, CLOUD ? 1600 : 900, 0.82);
      if (!CLOUD) return dataUrl;
      const blob = await (await fetch(dataUrl)).blob();
      return api('proof', { body: blob });
    },
    // action: message | notify_paid | set_file | cancel | mark_read
    async action(id, action, payload) {
      payload = payload || {};
      if (!CLOUD) {
        update(d => {
          const o = findOrder(d, id);
          if (!o || normPhone(o.phone) !== normPhone(getTrack())) return;
          if (action === 'message') act.sendMessage(d, o, 'customer', payload.text);
          else if (action === 'notify_paid') act.notifyPaid(d, o);
          else if (action === 'set_file') act.setFile(d, o, payload.file);
          else if (action === 'cancel') act.cancel(d, o, 'Khách hủy đơn', 'customer');
          else if (action === 'mark_read') act.markRead(d, o, 'customer');
        });
        return findOrder(load(), id);
      }
      const data = await api('action', { body: { id, phone: getTrack(), action, payload } });
      const db = load();
      const i = db.orders.findIndex(o => o.id === id);
      if (i >= 0) db.orders[i] = data; else db.orders.push(data);
      return data;
    }
  };

  // Lấy ảnh từ link bài đăng: máy chủ (Edge Function import-images) tìm ảnh trong trang, rồi tải ảnh đã chọn về kho ảnh.
  // Link nguồn chỉ dùng lúc lấy, không được lưu vào sản phẩm.
  // Nút "Cập nhật từ kho": máy chủ tra mã vận đơn trên trang kho Tuấn Việt (Edge Function carrier-track)
  // Máy chủ tra tối đa 15 mã mỗi lượt: chia nhỏ rồi gộp kết quả
  async function carrierTrack(codes) {
    if (!CLOUD || !adminOk) throw new Error('Cần đăng nhập quản trị và nối máy chủ mới tra kho được (chế độ chạy thử không tra được).');
    const out = [];
    for (let i = 0; i < codes.length; i += 15) {
      const data = await api('carrier-track', { body: { codes: codes.slice(i, i + 15) } });
      if (data && data.error) throw new Error(data.error);
      out.push(...((data && data.results) || []));
    }
    return out;
  }
  async function callImageFn(body) {
    if (!CLOUD || !adminOk) throw new Error('Cần đăng nhập quản trị và nối máy chủ để lấy ảnh từ link.');
    const data = await api('import-images', { body });
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  // Dán nguyên đoạn chia sẻ (chữ, biểu tượng, link) cũng được: lấy ra các link trong đó
  const urlsInText = t => [...new Set((String(t || '').match(/https?:\/\/[^\s<>"'“”‘’，。、）)]+/gi) || []).map(u => u.replace(/[.,;:!?]+$/, '')))];
  // Gợi ý khi không lấy được ảnh, theo trang nguồn
  function importHint(urls) {
    const hosts = urls.map(u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }).join(' ');
    if (/xhslink|xiaohongshu/.test(hosts)) return 'Xiaohongshu chỉ hiện ảnh sau khi app chạy JavaScript, web không đọc được. Cách nhanh: mở bài trong app, lưu ảnh về điện thoại, rồi dùng nút Thêm ảnh (chọn nhiều ảnh một lúc).';
    if (/facebook|fb\.com|fb\.watch|instagram|shopee|lazada|tiktokv?\./.test(hosts)) return 'Trang này thường chặn hoặc chỉ hiện ảnh sau khi đăng nhập. Hãy lưu ảnh về máy rồi dùng nút Thêm ảnh, hoặc dán link ảnh trực tiếp.';
    return 'Trang này không để lộ ảnh cho máy chủ đọc. Hãy lưu ảnh về máy rồi dùng nút Thêm ảnh, hoặc dán link ảnh trực tiếp.';
  }
  const imageImport = {
    available: () => CLOUD && adminOk,
    urlsIn: urlsInText,
    hint: importHint,
    // Nhiều link thì quét từng link rồi gộp kết quả
    scan: async text => {
      const urls = urlsInText(text).slice(0, 6);
      if (!urls.length) throw new Error('Không thấy link nào trong nội dung vừa dán. Link phải bắt đầu bằng https://');
      const out = [];
      let firstErr = null;
      for (const url of urls) {
        try { out.push(...((await callImageFn({ action: 'scan', url })).images || [])); } catch (e) { firstErr = firstErr || e; }
      }
      const uniq = [...new Set(out)];
      if (!uniq.length && firstErr) throw firstErr;
      return uniq;
    },
    // Gửi mỗi lượt 6 ảnh: chia nhỏ, báo tiến độ qua onProgress(đã xong, tổng)
    save: async (urls, referer, onProgress) => {
      const out = { saved: [], failed: 0, lastError: '' };
      for (let i = 0; i < urls.length; i += 6) {
        const part = urls.slice(i, i + 6);
        try {
          const r = await callImageFn({ action: 'import', urls: part, referer });
          out.saved.push(...(r.saved || [])); out.failed += r.failed || 0; if (r.lastError) out.lastError = r.lastError;
        } catch (e) { out.failed += part.length; out.lastError = errText(e); }
        if (onProgress) onProgress(Math.min(urls.length, i + 6), urls.length);
      }
      return out;
    }
  };

  // Admin xem ảnh chuyển khoản: tải kèm mã đăng nhập rồi hiện từ bộ nhớ trình duyệt
  const proofCache = new Map();
  async function proofSrc(path) {
    if (!path) return '';
    if (/^data:/.test(path)) return path;
    if (!CLOUD || !started) return '';
    if (!proofCache.has(path)) {
      const r = await api('proof?path=' + encodeURIComponent(path), { raw: true });
      proofCache.set(path, URL.createObjectURL(await r.blob()));
    }
    return proofCache.get(path);
  }

  // Ảnh sản phẩm: lên kho ảnh (R2), trong sản phẩm chỉ lưu địa chỉ ảnh (/img/p/...)
  async function uploadImage(dataUrl) {
    if (!CLOUD || !adminOk) return dataUrl;
    const blob = await (await fetch(dataUrl)).blob();
    return (await api('image', { body: blob })).url;
  }

  // Mã danh mục dạng chữ không dấu, dùng làm neo liên kết (#dm-in-giay)
  function slugify(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'muc';
  }

  // ==== Giao diện dùng chung ====
  function selectText(el) {
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
  }

  // Gọi trong lúc xử lý click; nếu trình duyệt chặn thì bôi đen sẵn nội dung
  function copyText(text, fallbackEl) {
    let p;
    try { p = navigator.clipboard.writeText(text); } catch (e) { p = Promise.reject(e); }
    return Promise.resolve(p).then(() => true, () => { if (fallbackEl) selectText(fallbackEl); return false; });
  }

  let toastTimer;
  function toast(msg) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function lightbox(src, alt) {
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', alt || 'Ảnh');
    box.innerHTML = '<img alt=""><button class="btn btn-quiet btn-sm" type="button">Đóng</button>';
    box.querySelector('img').src = src;
    box.querySelector('img').alt = alt || '';
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    box.addEventListener('click', e => { if (e.target === box || e.target.tagName === 'BUTTON') close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(box);
    box.querySelector('button').focus();
  }

  // Thu nhỏ ảnh trước khi lưu để không đầy bộ nhớ trình duyệt
  function fileToDataUrl(file, max, quality) {
    max = max || 900; quality = quality || 0.8;
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) { reject(new Error('not-image')); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s);
        c.height = Math.round(img.naturalHeight * s);
        const g = c.getContext('2d');
        g.fillStyle = '#FFFFFF';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('load')); };
      img.src = url;
    });
  }

  // Logo shop: đặt file ảnh ở assets/logo.png. Chưa có file thì web dùng biểu tượng mặc định.
  const LOGO = 'assets/logo.png';
  let logoOk = false;
  function loadLogo(cb) {
    const img = new Image();
    img.onload = () => {
      logoOk = true;
      const icon = document.querySelector('link[rel="icon"]') || document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
      icon.href = avatarSrc || LOGO;
      cb();
    };
    img.src = LOGO;
  }
  const logoSrc = () => avatarSrc || (logoOk ? LOGO : '');
  function brandMark() {
    return logoSrc()
      ? '<img class="brand-logo" src="' + esc(logoSrc()) + '" alt="">'
      : '<svg class="reg" viewBox="0 0 32 32" aria-hidden="true"><circle class="ln" cx="16" cy="16" r="10"/><circle class="dot" cx="16" cy="16" r="4.5"/><path class="ln" d="M16 1v30M1 16h30"/></svg>';
  }

  try { applyLook(load().settings.look); } catch (e) {}
  window.addEventListener('pinya:save-error', e => toast(CLOUD
    ? 'Chưa lưu được lên máy chủ. ' + ((e.detail || '') + ' Web sẽ tự thử lại.').trim()
    : 'Không lưu được: bộ nhớ trình duyệt đã đầy hoặc bị chặn. Thử bớt ảnh sản phẩm.'));

  window.Pinya = {
    BRAND, INKS, STATUSES, STATUS_ORDER, STAGES, SHIP_METHODS, SHIP_STAGES, CITIES, DEST, DAY: D,
    fmt, esc, uid, isUrl, normPhone, parseNum, slugify, priceRange, soldCount,
    depositRate, payOptions, payLabel, money, shipQuote, jobShip, rateLabel, shortSocial, socialKey,
    lineCost, jobCost, jobStatus, readyToShip, mvdCodes, groupOf, carrierTrack, CARRIERS, carrierName, carrierLink, jobForOrder, needsPrint, printable, expectedDone, expectedArrival, orderTitle, orderQty,
    adminNeeds, customerNeeds, pill, pillClass, catTag, thumb,
    load, update, reset, clearDemo, onChange, getSession, setSession,
    getCart, setCart, addToCart, cartLines, getTrack, setTrack, ordersByPhone,
    findOrder, findCustomer, findFactory, findProduct, findCategory, findCustomerByPhone,
    LOGO, loadLogo, brandMark, hasLogo: () => !!logoSrc(), logoSrc,
    BANKS, bankOf, vietQr,
    SHOW_KEYS, THEMES, ACCENTS, MODES, FONTS, SIZE_NAMES, baseLook, normLook, applyLook, lookOf, showSection, catVisible, visibleCategories,
    feeShares, feesOfJob, jobFeeTotal, jobFullCost,
    libGroup, groupName, groupOptions, combos, skuKey, rebuildSkus, variantsFromSkus, pickVariant,
    isCloud: CLOUD, init, auth, cust, uploadImage, proofSrc, imageImport, errText, pendingCount,
    syncState: () => syncState, loadError: () => loadError,
    isCatalog, cnyRate, dollVnd, normDoll, dollVariants, resyncDolls, lines, DOLL_PRESETS,
    act, ui: { toast, copyText, selectText, lightbox, fileToDataUrl }
  };
})();
