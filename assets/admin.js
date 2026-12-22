/* Pinya Printing · trang quản trị */
(() => {
  'use strict';
  const P = window.Pinya;
  const { fmt, esc, INKS, STATUSES, STATUS_ORDER, STAGES, SHIP_METHODS, SHIP_STAGES, CITIES, DAY } = P;
  const app = document.getElementById('app');
  const ROLE = 'admin';
  // Mật khẩu chỉ dùng cho bản chạy thử. Bản thật phải kiểm tra đăng nhập ở máy chủ.
  const DEMO_PASS = 'demo';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let booted = false;
  const SYNC_TEXT = { ok: 'Đã lưu lên máy chủ', saving: 'Đang lưu…', error: 'Chưa lưu được, đang thử lại' };

  const ui = {
    q: '', status: 'all', cat: 'all', customer: null,
    picked: new Set(), bulkTo: 'san_xuat', bulkAsk: false,
    lEdit: null, lDraft: null, lDel: null, lKg: '',
    jEdit: null, jDel: null, jq: '', jDraft: null, jPre: null, jOpen: null, npPicked: new Set(),
    pq: '', pcat: 'all', pstate: 'all',
    confirm: null, draft: { id: null, images: [] },
    prod: null, prodDel: false,
    cEdit: null, cDel: null, fEdit: null, dataAsk: null,
    look: null, drawer: false, navOpen: new Set(),
    feEdit: null, feDraft: null, feDel: null,
    gCustom: null, libDel: null, libEdit: null, joq: '', npq: '',
    imp: { open: false, url: '', busy: false, err: '', msg: '', found: [], picked: new Set() },
    no: null,
    jPicked: new Set(), track: { busy: false, res: null, err: '' }
  };
  try { JSON.parse(localStorage.getItem('pinya-nav') || '[]').forEach(k => ui.navOpen.add(k)); } catch (e) {}
  let lastRoute = '';

  const REG = '<svg class="reg" viewBox="0 0 32 32" aria-hidden="true"><circle class="ln" cx="16" cy="16" r="10"/><circle class="dot" cx="16" cy="16" r="4.5"/><path class="ln" d="M16 1v30M1 16h30"/></svg>';
  const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
  const custName = (db, id) => { const c = P.findCustomer(db, id); return c ? c.name : ''; };
  const catName = (db, id) => (P.findCategory(db, id) || {}).name || 'Chưa phân loại';

  // ==== Điều hướng ====
  function route() {
    const h = location.hash.replace(/^#/, '');
    if (h === 'don-hang') return { view: 'orders' };
    if (h === 'don-in') return { view: 'jobs' };
    if (h === 'don-moi') return { view: 'newOrder' };
    if (h.indexOf('sua-don-') === 0) return { view: 'editOrder', id: h.slice(8) };
    if (h.indexOf('don-') === 0) return { view: 'order', id: h.slice(4) };
    if (h === 'san-pham') return { view: 'products' };
    if (h === 'sp-moi') return { view: 'product', id: '' };
    if (h.indexOf('sp-') === 0) return { view: 'product', id: h.slice(3) };
    if (h === 'danh-muc') return { view: 'categories' };
    if (h === 'xuong') return { view: 'factories' };
    if (h === 'logistics') return { view: 'logistics' };
    if (h === 'cai-dat') return { view: 'settings' };
    if (h === 'giao-dien') return { view: 'look' };
    if (h === 'thu-vien') return { view: 'library' };
    return { view: 'overview' };
  }
  function go(hash) {
    if (location.hash === '#' + hash) render(); else location.hash = hash;
  }

  function snapshot() {
    const snap = {};
    app.querySelectorAll('input[id],textarea[id],select[id]').forEach(el => {
      if (el.type === 'file' || el.dataset.bind || el.dataset.nokeep) return;
      snap[el.id] = (el.type === 'radio' || el.type === 'checkbox') ? el.checked : el.value;
    });
    const a = document.activeElement;
    return { snap, focus: a && app.contains(a) && a.id ? a.id : null };
  }
  function restore(s) {
    Object.keys(s.snap).forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'radio' || el.type === 'checkbox') el.checked = s.snap[id];
      else if (el.tagName !== 'SELECT' || Array.from(el.options).some(o => o.value === s.snap[id])) el.value = s.snap[id];
    });
    if (s.focus) {
      const el = document.getElementById(s.focus);
      if (el) {
        el.focus({ preventScroll: true });
        if (el.setSelectionRange && /^(text|search|tel|url|email)$/.test(el.type)) {
          const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) {}
        }
      }
    }
  }

  // ==== Vẽ trang ====
  // 22/12/2026: đơn, sản phẩm, xưởng đã chuyển sang web Tiệm Dứa. Trang này chỉ còn để xem lại.
  const MOVED = `<p role="status" style="margin:0 0 16px;padding:12px 16px;border-radius:12px;background:#FFF3C9;color:#4A3500;font-weight:700;line-height:1.5">Đã chuyển sang web Tiệm Dứa. Đơn mới nhập bên đó, trang này chỉ để xem lại. <a href="https://tiemdua.netlify.app/admin" style="color:#1E3A52;text-decoration:underline">Mở admin Tiệm Dứa</a></p>`;
  function render() {
    if (!booted) return;
    if (P.loadError()) {
      app.innerHTML = `<div class="wrap page"><div class="panel empty"><h3>Chưa kết nối được máy chủ</h3><p>${esc(P.errText(P.loadError()))}</p>
        <button class="btn btn-cta btn-sm" type="button" onclick="location.reload()">Tải lại trang</button></div></div>`;
      return;
    }
    let db = P.load();
    const sess = P.getSession(ROLE);
    const r = route();
    const key = sess ? r.view + ':' + (r.id || '') : 'login';
    const keep = key === lastRoute ? snapshot() : null;
    lastRoute = key;

    if (!sess) {
      app.innerHTML = viewLogin(db);
      if (keep) restore(keep);
      return;
    }

    if (r.view === 'order') {
      const o = P.findOrder(db, r.id);
      if (o && o.unreadAdmin) {
        P.update(d => { const x = P.findOrder(d, r.id); if (x) P.act.markRead(d, x, 'admin'); });
        db = P.load();
      }
    }
    if (r.view === 'product') prepareDraft(db, r.id);
    if (r.view !== 'editOrder' && ui.no && ui.no.editId) ui.no = null; // bỏ bản sửa dở khi rời trang sửa đơn
    if (r.view === 'look') prepareLook(db);
    if (r.view === 'jobs') prepareFee(db);
    // Trang Giao diện xem thử ngay bản nháp; các trang khác dùng bản đã lưu
    P.applyLook(r.view === 'look' && ui.look ? ui.look : db.settings.look);

    let body;
    switch (r.view) {
      case 'order': body = viewOrder(db, r.id); break;
      case 'orders': body = viewOrders(db); break;
      case 'newOrder': if (!ui.no || ui.no.editId) ui.no = newDraft(); body = viewNewOrder(db); break;
      case 'editOrder':
        if (!ui.no || ui.no.editId !== r.id) { const o = P.findOrder(db, r.id); ui.no = o ? draftFromOrder(db, o) : Object.assign(newDraft(), { editId: r.id }); }
        body = viewNewOrder(db); break;
      case 'products': body = viewProducts(db); break;
      case 'product': body = viewProduct(db); break;
      case 'categories': body = viewCategories(db); break;
      case 'factories': body = viewFactories(db); break;
      case 'logistics': prepareLogistic(db); body = viewLogistics(db); break;
      case 'jobs': body = viewJobs(db); break;
      case 'settings': body = viewSettings(db); break;
      case 'look': body = viewLook(db); break;
      case 'library': body = viewLibrary(db); break;
      default: body = viewOverview(db);
    }
    app.innerHTML = `<div class="adm${ui.drawer ? ' drawer-on' : ''}">${side(db, r.view)}<main class="adm-main" id="main">${MOVED}${body}</main></div>`;
    document.documentElement.classList.toggle('lock', !!ui.drawer);
    document.title = 'Quản trị · ' + db.settings.shopName;
    if (keep) restore(keep);
    const thread = document.getElementById('thread');
    if (thread) thread.scrollTop = thread.scrollHeight;
    loadProofs();
  }

  // Ảnh chuyển khoản nằm trong kho riêng: lấy link tạm rồi mới hiện (nhớ link 50 phút)
  const proofUrls = new Map();
  function loadProofs() {
    app.querySelectorAll('[data-proof]').forEach(b => {
      const path = b.dataset.proof;
      const show = url => { b.innerHTML = `<img src="${esc(url)}" alt="Ảnh chụp chuyển khoản">`; b.dataset.src = url; };
      const hit = proofUrls.get(path);
      if (hit && hit.until > Date.now()) { show(hit.url); return; }
      P.proofSrc(path).then(url => {
        if (!url) { b.innerHTML = '<span class="muted">Không mở được ảnh.</span>'; return; }
        proofUrls.set(path, { url, until: Date.now() + 50 * 60000 });
        if (b.isConnected) show(url);
      }, e => { b.innerHTML = `<span class="err">${esc(P.errText(e))}</span>`; });
    });
  }

  // Menu kiểu Tiệm Dứa: máy tính là thanh bên cố định, điện thoại là ngăn kéo trượt từ trái (nút ☰ ở thanh trên).
  const NI = d => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const NAV_ICON = {
    overview: NI('<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>'),
    orders: NI('<path d="M6 3h12l2 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7z"/><path d="M4 7h16M9 11h6"/>'),
    jobs: NI('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'),
    products: NI('<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>'),
    factories: NI('<path d="M3 21V10l6 4V10l6 4V6l6 4v11z"/><path d="M3 21h18"/>'),
    logistics: NI('<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'),
    settings: NI('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    menu: NI('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    close: NI('<path d="M6 6l12 12M18 6L6 18"/>'),
    store: NI('<path d="M4 10v10h16V10"/><path d="M3 4h18l-1.5 6h-15z"/><path d="M10 20v-5h4v5"/>'),
    chev: NI('<path d="M6 9l6 6 6-6"/>')
  };
  const NAV = [
    ['overview', '#tong-quan', 'Tổng quan', ['overview']],
    ['orders', '#don-hang', 'Đơn hàng', ['orders', 'order', 'newOrder', 'editOrder']],
    ['jobs', '#don-in', 'Đơn in', ['jobs']],
    ['products', '#san-pham', 'Sản phẩm', ['products', 'product', 'library', 'categories'], [['#san-pham', 'Danh sách sản phẩm', ['products', 'product']], ['#thu-vien', 'Phân loại', ['library']], ['#danh-muc', 'Danh mục', ['categories']]]],
    ['factories', '#xuong', 'Xưởng', ['factories']],
    ['logistics', '#logistics', 'Logistics', ['logistics']],
    ['settings', '#cai-dat', 'Cài đặt', ['settings', 'look'], [['#cai-dat', 'Cửa hàng', ['settings']], ['#giao-dien', 'Giao diện', ['look']]]]
  ];
  const navTitle = view => {
    for (const n of NAV) {
      if (n[4]) { const c = n[4].find(x => x[2].includes(view)); if (c) return c[1] === 'Danh sách sản phẩm' ? 'Sản phẩm' : c[1]; }
      if (n[3].includes(view)) return n[2];
    }
    return 'Quản trị';
  };
  function side(db, view) {
    const todo = db.orders.filter(o => P.adminNeeds(o, db).length).length;
    const s = db.settings;
    const items = NAV.map(([k, href, label, views, kids]) => {
      const on = views.includes(view);
      const open = kids && (on || ui.navOpen.has(k));
      const badge = k === 'orders' && todo ? `<span class="nav-badge" aria-label="${todo} đơn cần xử lý">${todo} mới</span>` : '';
      const row = `<a class="nav-it${on ? ' on' : ''}" href="${href}"${on && !kids ? ' aria-current="page"' : ''}>${NAV_ICON[k]}<span>${label}</span>${badge}</a>`;
      if (!kids) return `<li>${row}</li>`;
      return `<li class="nav-grp"><div class="nav-row">${row}<button class="nav-chev" type="button" data-act="nav-toggle" data-k="${k}" aria-expanded="${!!open}" aria-label="${open ? 'Thu gọn' : 'Mở'} ${label}">${NAV_ICON.chev}</button></div>
        ${open ? `<ul class="nav-kids">${kids.map(([h, l, vs]) => `<li><a href="${h}"${vs.includes(view) ? ' aria-current="page"' : ''}>${l}</a></li>`).join('')}</ul>` : ''}</li>`;
    }).join('');
    const avatar = P.logoSrc() ? `<img src="${esc(P.logoSrc())}" alt="">` : esc((s.adminName || 'A').trim().split(/\s+/).pop().charAt(0).toUpperCase());
    return `<header class="adm-top">
        <button class="adm-burger" type="button" data-act="drawer" aria-expanded="${!!ui.drawer}" aria-controls="side" aria-label="Mở menu">${NAV_ICON.menu}</button>
        <b class="adm-title">${esc(navTitle(view))}</b>
        <a class="pill-link" href="index.html">${NAV_ICON.store}<span>Cửa hàng</span></a>
      </header>
      <div class="scrim" data-act="drawer-close"${ui.drawer ? '' : ' hidden'}></div>
      <aside class="side${ui.drawer ? ' open' : ''}" id="side" aria-label="Menu quản trị">
        <div class="side-brand"><a class="brand" href="#tong-quan" aria-label="${esc(s.shopName)}, tổng quan">${P.brandMark()}<span class="brand-word"><b>${esc(s.shopName)}</b><small>Quản trị</small></span></a>
          <button class="side-x" type="button" data-act="drawer-close" aria-label="Đóng menu">${NAV_ICON.close}</button></div>
        <nav class="side-nav" aria-label="Quản trị"><ul>${items}</ul></nav>
        <div class="side-foot">
          <div class="side-user"><span class="avatar" aria-hidden="true">${avatar}</span><div><b>${esc(s.adminName)}</b><small>${esc(s.adminEmail)}</small></div></div>
          ${P.isCloud ? `<p class="sync" id="sync-state" data-s="${P.syncState()}" aria-live="polite">${SYNC_TEXT[P.syncState()] || ''}</p>` : ''}
          <div class="side-acts"><a class="pill-link" href="index.html">${NAV_ICON.store}<span>Xem cửa hàng</span></a><button class="pill-link out" type="button" data-act="logout">Đăng xuất</button></div>
        </div>
      </aside>`;
  }

  // ==== Đăng nhập ====
  function viewLogin(db) {
    const s = db.settings;
    const logo = P.logoSrc() ? `<img class="login-logo" src="${esc(P.logoSrc())}" alt="">` : `<span class="login-logo ph">${P.brandMark()}</span>`;
    return `<div class="login"><div class="login-wrap"><a class="login-back" href="index.html">← Về cửa hàng</a>
      <div class="login-card">
        <div class="login-head">${logo}<h1>Đăng nhập quản trị</h1><p>${esc(s.shopName)} · trang quản lý</p></div>
        <form id="login-form" novalidate>
          <div class="field"><label for="al-email">Email</label>
            <div class="in-ic">${NI('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7l8 6 8-6"/>')}<input id="al-email" type="email" autocomplete="username" placeholder="email@vidu.com" aria-describedby="err-al-email"></div><p class="err" id="err-al-email"></p></div>
          <div class="field"><label for="al-pass">Mật khẩu</label>
            <div class="in-ic">${NI('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')}<input id="al-pass" type="password" autocomplete="current-password" placeholder="••••••••" aria-describedby="err-al-pass">
              <button class="eye" type="button" data-act="pass-eye" aria-label="Hiện mật khẩu" aria-pressed="false">${NI('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</button></div><p class="err" id="err-al-pass"></p></div>
          <button class="btn btn-cta" type="submit">Đăng nhập</button>
        </form>
        ${P.isCloud ? '' : `<div class="login-alt"><span>Bản chạy thử: email <b>${esc(s.adminEmail)}</b>, mật khẩu <b>demo</b>. Chưa nối máy chủ nên đăng nhập chỉ là giả lập.</span>
          <button class="btn btn-quiet btn-sm" type="button" data-act="fill-demo">Điền tài khoản mẫu</button></div>`}
      </div></div></div>`;
  }

  // ==== Tổng quan ====
  function viewOverview(db) {
    const os = db.orders;
    const now = Date.now();
    const by = s => os.filter(o => o.status === s);
    const deposit = by('cho_coc');
    const notified = deposit.filter(o => o.paidNotice);
    const running = os.filter(o => ['san_xuat', 'van_chuyen'].includes(o.status));
    const recent = os.filter(o => o.paid1 && o.status !== 'huy' && now - o.createdAt < 30 * DAY);
    const sales = sum(recent, o => P.money(o).total);
    const deps = sum(recent, o => P.money(o).paid);
    const debt = sum(os.filter(o => o.paid1 && o.status !== 'huy'), o => P.money(o).remaining);

    const tasks = os.map(o => ({ o, needs: P.adminNeeds(o, db) })).filter(x => x.needs.length)
      .sort((a, b) => (b.o.status === 'cho_coc' && b.o.paidNotice ? 1 : 0) - (a.o.status === 'cho_coc' && a.o.paidNotice ? 1 : 0) || a.o.updatedAt - b.o.updatedAt);

    const best = db.products.map(p => ({ p, n: P.soldCount(db, p.id) })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 5);
    const today = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
    const pipe = STATUS_ORDER.filter(s => s !== 'huy').map(s =>
      `<a href="#don-hang" data-filter="${s}" class="${s === 'cho_coc' && notified.length ? 'act' : ''}"><b>${by(s).length}</b><span>${STATUSES[s].admin}</span></a>`).join('');

    const TI = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const cards = [
      ['paidnote', 'Khách báo đã chuyển', 'Kiểm tra tiền rồi xác nhận', 'red', TI('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>')],
      ['noprint', 'Chưa đặt in', 'Đã nhận tiền, chưa gửi xưởng', 'orange', TI('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>')],
      ['unread', 'Tin nhắn mới', 'Khách đang chờ trả lời', 'blue', TI('<path d="M4 5h16v11H9l-5 4z"/>')],
      ['late', 'Quá ngày dự kiến', 'Đang in, đã trễ hẹn', 'purple', TI('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')],
      ['collect', 'Thu phần còn lại', 'Đã giao, chưa thu đủ', 'green', TI('<path d="M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6"/>')],
      ['remind', 'Nhắc thanh toán', 'Đặt hơn 2 ngày chưa chuyển', 'yellow', TI('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>')]
    ].map(([k, label, sub, tone, icon]) => {
      const n = os.filter(o => FILTERS[k].test(o, db)).length;
      return `<a class="tcard${n ? '' : ' zero'}" data-tone="${tone}" href="#don-hang" data-filter="${k}"><span class="tc-ic">${icon}</span><b>${n}</b><span class="tc-l">${label}</span><span class="tc-s">${sub}</span></a>`;
    }).join('');

    return `<div class="page-head"><div><h1>Tổng quan</h1><p>${esc(db.settings.shopName)} · ${esc(today.charAt(0).toUpperCase() + today.slice(1))}</p></div>
        <a class="btn btn-cta btn-sm" href="#don-hang" data-filter="todo">Xem ${tasks.length} việc cần làm</a></div>
      <h2 class="sec-title">Việc cần làm</h2>
      <div class="tcards">${cards}</div>
      <h2 class="sec-title" style="margin-top:26px">Tiền · 30 ngày</h2>
      <div class="money-row">
        <div class="mcell"><span>Doanh số đã chốt</span><b>${fmt.vnd(sales)}</b><small>${recent.length} đơn đã thanh toán</small></div>
        <div class="mcell"><span>Tiền đã nhận</span><b>${fmt.vnd(deps)}</b></div>
        <div class="mcell"><span>Còn phải thu</span><b>${fmt.vnd(debt)}</b><small>Phần còn lại của các đơn đã chạy</small></div>
      </div>
      <h2 class="sec-title" style="margin-top:28px">Đơn theo trạng thái</h2>
      <div class="pipe">${pipe}</div>
      ${quickApprove(db)}
      <div class="two" style="margin-top:24px">
        <section class="panel"><div class="panel-h"><h2>Việc cần làm</h2><span class="muted">${tasks.length} việc</span></div>
          ${tasks.length ? `<ul class="tasks">${tasks.map(({ o, needs }) => `<li><a href="#don-${esc(o.id)}">
              <span class="t-title">${esc(P.orderTitle(o))}</span>
              <span class="t-why">${P.pill(o, 'admin')}<span class="hint">${esc(needs.join(' · '))}</span></span>
              <span class="t-meta"><span>${esc(o.id)}</span><span>${esc(o.name)}</span><span>${fmt.ago(o.updatedAt)}</span></span>
            </a></li>`).join('')}</ul>` : '<div class="empty"><h3>Không còn việc tồn</h3><p>Mọi đơn đang chờ khách hoặc đang chạy.</p></div>'}
        </section>
        <section class="panel"><div class="panel-h"><h2>Bán chạy</h2><a class="link-btn" href="#san-pham">Tất cả sản phẩm</a></div>
          ${best.length ? `<ul class="tasks">${best.map(({ p, n }) => `<li><a href="#sp-${esc(p.id)}"><span class="t-title">${esc(p.name)}</span>
              <span class="t-why"><b class="num">${fmt.num(n)}</b><span class="hint">đã đặt</span></span><span class="t-meta">${P.catTag(db, p.catId)}</span></a></li>`).join('')}</ul>`
            : '<p class="muted">Chưa có đơn nào.</p>'}
        </section>
      </div>`;
  }

  // Duyệt nhanh: đơn khách đã gửi ảnh chuyển khoản, xem ảnh rồi bấm Duyệt là đơn chuyển sang đang in
  function quickApprove(db) {
    const list = db.orders.filter(o => o.status === 'cho_coc' && o.paidNotice).sort((a, b) => a.paidNotice - b.paidNotice);
    if (!list.length) return '';
    return `<section class="panel quick" style="margin-top:24px"><div class="panel-h"><h2>Duyệt nhanh tiền chuyển khoản</h2><span class="muted">${list.length} đơn</span></div>
      <div class="tbl-wrap tbl-scroll"><table class="tbl quick-tbl"><thead><tr><th>Đơn &amp; khách</th><th>Sản phẩm</th><th class="r">Cần nhận</th><th>Ảnh CK</th><th></th></tr></thead><tbody>
      ${list.map(o => {
        const m = P.money(o);
        return `<tr><td class="id"><a href="#don-${esc(o.id)}">${esc(o.id)}</a><span class="sub">${esc(o.name)} · ${esc(fmt.phone(o.phone))}</span></td>
          <td>${o.items.map(it => `<span class="it-line">${esc(it.productName)} <b>× ${fmt.num(it.qty)}</b></span>`).join('')}</td>
          <td class="r"><b>${fmt.vnd(m.first)}</b><span class="sub">${esc(P.payLabel(o))} · ND ${esc(o.payRef || o.id)}</span></td>
          <td>${o.proof ? `<button type="button" class="proof-thumb sm" data-proof="${esc(o.proof)}" aria-label="Xem ảnh chuyển khoản đơn ${esc(o.id)}"><span class="muted">…</span></button>` : '<span class="muted">Chưa có</span>'}</td>
          <td class="r"><button class="btn btn-cta btn-sm" type="button" data-act="quick-ok" data-id="${esc(o.id)}">✓ Duyệt</button></td></tr>`;
      }).join('')}</tbody></table></div></section>`;
  }

  // ==== Đơn hàng ====
  const FILTERS = {
    all: { label: 'Tất cả', test: () => true },
    todo: { label: 'Cần xử lý', test: (o, db) => P.adminNeeds(o, db).length > 0 },
    noprint: { label: 'Chưa đặt in', test: (o, db) => P.needsPrint(db, o) },
    running: { label: 'Đang in, vận chuyển', test: o => ['san_xuat', 'van_chuyen'].includes(o.status) },
    ready: { label: 'Sẵn sàng giao', test: (o, db) => P.readyToShip(db, o) }
  };
  STATUS_ORDER.forEach(s => { FILTERS[s] = { label: STATUSES[s].admin, test: o => o.status === s }; });
  // Các ô "Việc cần làm" ở Tổng quan mở đúng danh sách này
  Object.assign(FILTERS, {
    paidnote: { label: 'Khách báo đã chuyển', test: o => o.status === 'cho_coc' && !!o.paidNotice },
    remind: { label: 'Nhắc thanh toán', test: o => o.status === 'cho_coc' && !o.paidNotice && Date.now() - o.createdAt > 2 * DAY },
    late: { label: 'Quá ngày dự kiến', test: o => o.status === 'san_xuat' && P.expectedDone(o) && Date.now() > P.expectedDone(o) },
    collect: { label: 'Thu phần còn lại', test: o => o.status === 'da_giao' && !o.balancePaid },
    unread: { label: 'Tin nhắn mới', test: o => !!o.unreadAdmin }
  });

  function viewOrders(db) {
    let list = db.orders.slice().sort((a, b) => b.updatedAt - a.updatedAt);
    if (ui.customer) list = list.filter(o => o.customerId === ui.customer);
    if (ui.cat !== 'all') list = list.filter(o => o.items.some(i => i.catId === ui.cat));
    const q = ui.q.trim().toLowerCase();
    if (q) list = list.filter(o => [o.id, o.name, o.phone, o.social, o.address, o.delivery && o.delivery.code, o.items.map(i => i.productName).join(' ')].join(' ').toLowerCase().includes(q));
    const counts = {};
    Object.keys(FILTERS).forEach(k => { counts[k] = list.filter(o => FILTERS[k].test(o, db)).length; });
    if (!FILTERS[ui.status]) ui.status = 'all';
    const shown = list.filter(o => FILTERS[ui.status].test(o, db));
    const chipKeys = ['all', 'todo'].concat(counts.noprint || ui.status === 'noprint' ? ['noprint'] : [], counts.ready || ui.status === 'ready' ? ['ready'] : [], STATUS_ORDER.filter(s => counts[s] || ui.status === s));
    if (ui.status === 'running') chipKeys.splice(2, 0, 'running');
    if (['paidnote', 'remind', 'late', 'collect', 'unread'].includes(ui.status)) chipKeys.splice(2, 0, ui.status);
    const cust = ui.customer ? P.findCustomer(db, ui.customer) : null;

    // Chỉ giữ các đơn đang chọn mà vẫn còn hiện trong danh sách
    const shownIds = new Set(shown.map(o => o.id));
    ui.picked = new Set([...ui.picked].filter(id => shownIds.has(id)));
    const nPick = ui.picked.size;
    const allPicked = shown.length > 0 && nPick === shown.length;

    const rows = shown.map(o => {
      const needs = P.adminNeeds(o, db);
      const on = ui.picked.has(o.id);
      const job = P.jobForOrder(db, o.id);
      const m = P.money(o);
      const soc = P.shortSocial(o.social);
      const payTag = o.payPct >= 100 ? '<span class="tag-pay ckf">CKF</span>' : o.payPct > 0 ? `<span class="tag-pay">Cọc ${o.payPct}%</span>` : '<span class="tag-pay">TT sau</span>';
      const payNote = m.remaining <= 0 ? 'Đã nhận đủ'
        : o.paid1 ? 'Đã nhận ' + fmt.vnd(m.paid)
        : !m.first ? 'Thu khi giao hàng'
        : o.payPct >= 100 ? 'Chưa chuyển khoản'
        : o.payPct > 0 ? 'Chưa cọc · cần ' + fmt.vnd(m.first) : 'Chờ CK phí ship ' + fmt.vnd(m.first);
      const items = o.items.map(it => `<span class="it-line">${esc(it.productName)} <b>× ${fmt.num(it.qty)}</b></span>`).join('');
      return `<tr data-href="#don-${esc(o.id)}"${on ? ' class="picked"' : ''}>
        <td class="pick"><input type="checkbox" class="o-pick" data-nokeep="1" data-id="${esc(o.id)}"${on ? ' checked' : ''} aria-label="Chọn đơn ${esc(o.id)}"></td>
        <td class="id"><a href="#don-${esc(o.id)}">${esc(o.id)}</a>${o.unreadAdmin ? '<span class="dot-new" title="Tin nhắn mới"></span>' : ''}<span class="sub">${fmt.date(o.createdAt)}</span>${o.groupId ? `<span class="sub grp-t">Gộp · ${P.groupOf(db.orders, o).length} đơn</span>` : ''}</td>
        <td class="cust"><b>${esc(o.name)}</b><span class="sub">${esc(fmt.phone(o.phone))}${soc ? ' · ' + (P.isUrl(o.social) ? `<a class="soc" href="${esc(o.social)}" target="_blank" rel="noopener" title="${esc(o.social)}">${esc(soc)}</a>` : `<span class="soc">${esc(soc)}</span>`) : ''}</span></td>
        <td>${P.pill(o, 'admin')}${needs.length ? `<span class="sub${needs[0] === 'Chưa đặt in' ? ' warn-t' : ''}">${esc(needs[0])}</span>` : ''}${job ? `<span class="sub">In: ${esc(job.code)} · ${esc(P.jobStatus(job).label)}</span>` : ''}</td>
        <td class="items-cell">${items}</td>
        <td class="r"><b>${fmt.vnd(m.total)}</b> ${payTag}<span class="sub">${esc(payNote)}</span></td>
        <td class="mvd">${o.delivery && o.delivery.code ? `<b>${esc(o.delivery.code)}</b><span class="sub">${esc(P.carrierName(o.delivery.carrier))}</span>` : '<span class="muted">—</span>'}</td>
      </tr>`;
    }).join('');

    return `<div class="page-head"><div><h1>Đơn hàng</h1><p>${db.orders.length} đơn · ${counts.todo} đơn cần bạn xử lý</p></div>
        <a class="btn btn-cta btn-sm" href="#don-moi">+ Tạo đơn</a></div>
      <div class="toolbar">
        <label class="sr-only" for="o-search">Tìm đơn</label>
        <input class="search" id="o-search" type="search" placeholder="Tìm mã đơn, tên khách, số điện thoại, sản phẩm, MVĐ…" value="${esc(ui.q)}" autocomplete="off">
        <label class="sr-only" for="o-cat">Danh mục</label>
        <select id="o-cat"><option value="all">Mọi danh mục</option>${db.categories.map(c => `<option value="${esc(c.id)}"${ui.cat === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        ${cust ? `<button class="chip-btn" type="button" data-act="clear-customer" aria-pressed="true">Khách: ${esc(cust.name)} ✕</button>` : ''}
      </div>
      <div class="filters" role="group" aria-label="Lọc theo trạng thái">${chipKeys.map(k =>
        `<button class="chip-btn" type="button" data-act="status" data-v="${k}" aria-pressed="${ui.status === k}">${FILTERS[k].label} <span class="n">${counts[k]}</span></button>`).join('')}</div>
      ${shown.length ? `<div class="tbl-wrap tbl-scroll"><table class="tbl orders">
        <thead><tr><th class="pick"><input type="checkbox" id="o-all" data-nokeep="1"${allPicked ? ' checked' : ''} aria-label="Chọn tất cả ${shown.length} đơn đang hiện"></th><th>Mã đơn</th><th>Khách hàng</th><th>Trạng thái</th><th>Sản phẩm</th><th class="r">Tổng đơn</th><th>MVĐ</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        ${nPick ? `<div class="bulk" role="region" aria-label="Thao tác hàng loạt">
          <b>Đã chọn ${nPick} đơn</b>
          <label class="sr-only" for="bulk-status">Chuyển sang trạng thái</label>
          <select id="bulk-status" data-nokeep="1">${STATUS_ORDER.map(s => `<option value="${s}"${s === ui.bulkTo ? ' selected' : ''}>Chuyển sang: ${STATUSES[s].admin}</option>`).join('')}</select>
          ${ui.bulkAsk ? `<span class="bulk-ask">Đổi ${nPick} đơn sang “${esc(STATUSES[ui.bulkTo].admin)}”?</span>
            <button class="btn btn-cta btn-sm" type="button" data-act="bulk-yes">Đồng ý</button><button class="btn btn-quiet btn-sm" type="button" data-act="bulk-no">Thôi</button>`
            : `<button class="btn btn-cta btn-sm" type="button" data-act="bulk-ask">Áp dụng</button>${nPick >= 2 ? '<button class="btn btn-ghost btn-sm" type="button" data-act="o-merge">Gộp theo dõi</button>' : ''}<button class="link-btn" type="button" data-act="bulk-clear">Bỏ chọn</button>`}
        </div>` : ''}`
      : '<div class="panel empty"><h3>Không có đơn phù hợp</h3><p>Thử bỏ bớt bộ lọc hoặc từ khóa tìm kiếm.</p></div>'}`;
  }

  // Đổi trạng thái hàng loạt: đi đúng nghiệp vụ của từng bước, không chỉ đổi nhãn
  function bulkApply(d, o, to) {
    if (o.status === to) return false;
    if (to === 'san_xuat' && o.status === 'cho_coc') P.act.confirmPayment(d, o);
    else if (to === 'van_chuyen' && o.status === 'san_xuat') P.act.startShipping(d, o, 'bo', '', null, 0);
    else if (to === 'da_giao' && o.status === 'van_chuyen') P.act.markDelivered(d, o);
    else if (to === 'huy') P.act.cancel(d, o, '', 'admin');
    else P.act.setStatus(d, o, to);
    return true;
  }

  // ==== Tạo / sửa đơn: shop tự nhập đơn cho khách nhắn qua mạng xã hội ====
  // Bản nháp ui.no giữ mọi ô nhập, nên vẽ lại trang không mất chữ. editId có giá trị là đang sửa đơn đó.
  const SOURCES = ['Zalo', 'Messenger', 'Instagram', 'Threads', 'TikTok', 'Gặp trực tiếp', 'Khác'];
  const noRow = custom => ({ id: P.uid('nr'), custom: !!custom, pid: '', vid: '', variantName: '', name: '', qty: '1', price: '' });
  const newDraft = () => ({ editId: null, social: '', name: '', phone: '', source: '', address: '', file: '', note: '', items: [noRow()],
    pay: 'full', depPct: null, preShip: false, shipFee: '', paidAmt: '', proof: '', proofPrev: '', uploading: false, busy: false, hit: '' });
  const NO_HINT = 'Dán link hoặc tên tài khoản: khách cũ sẽ tự điền tên, SĐT, địa chỉ';

  function draftFromOrder(db, o) {
    const d = newDraft();
    Object.assign(d, {
      editId: o.id, social: o.social || '', name: o.name || '', phone: o.phone ? fmt.phone(o.phone) : '', source: o.source || '',
      address: o.address || '', file: o.file || '', note: o.note || '',
      pay: o.payPct >= 100 ? 'full' : o.payPct > 0 ? 'dep' : 'later', depPct: o.payPct > 0 && o.payPct < 100 ? o.payPct : null,
      preShip: !!o.shipFee, shipFee: o.shipFee ? fmt.num(o.shipFee) : '',
      paidAmt: o.paid1 || o.balancePaid ? fmt.num(P.money(o).paid) : ''
    });
    d.items = o.items.map(it => {
      const p = it.productId ? P.findProduct(db, it.productId) : null;
      return { id: P.uid('nr'), custom: !p, pid: p ? p.id : '', vid: it.variantId || '', variantName: it.variantName || '',
        name: it.productName, qty: String(it.qty), price: fmt.num(it.price) };
    });
    if (!d.items.length) d.items = [noRow()];
    return d;
  }

  function noTotals(db) {
    const d = ui.no;
    const sub = sum(d.items, r => (P.parseNum(r.price) || 0) * (parseInt(String(r.qty).replace(/\D/g, ''), 10) || 0));
    const dep = d.depPct || P.depositRate(db.settings, sub);
    const pct = d.pay === 'full' ? 100 : d.pay === 'dep' ? dep : 0;
    const ship = d.preShip ? (P.parseNum(d.shipFee) || 0) : 0;
    const o = d.editId ? P.findOrder(db, d.editId) : null;
    const extra = o ? (+o.extraFee || 0) : 0;
    return { sub, extra, dep, pct, ship, total: sub + extra + ship, need: Math.round((sub + extra) * pct / 100) + ship };
  }

  // Khách cũ: tìm theo link mạng xã hội hoặc số điện thoại
  function noLookup(db, field, val) {
    const key = field === 'social' ? P.socialKey(val) : P.normPhone(val);
    if (!key || (field === 'phone' && key.length < 9)) return null;
    const match = x => (field === 'social' ? P.socialKey(x.social) : P.normPhone(x.phone)) === key;
    const o = db.orders.slice().sort((a, b) => b.createdAt - a.createdAt).find(match);
    const c = (o && P.findCustomer(db, o.customerId)) || db.customers.find(match);
    if (!o && !c) return null;
    const pick = k => (o && o[k]) || (c && c[k]) || '';
    return { name: pick('name'), phone: pick('phone'), social: pick('social'), address: pick('address'), n: c ? db.orders.filter(x => x.customerId === c.id).length : 1 };
  }

  function prodOptions(db, sel) {
    const groups = db.categories.map(c => [c.name, db.products.filter(p => p.catId === c.id)])
      .concat([['Khác', db.products.filter(p => !P.findCategory(db, p.catId))]]).filter(g => g[1].length);
    return groups.map(([n, ps]) => `<optgroup label="${esc(n)}">${ps.map(p =>
      `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}${p.active ? '' : ' (đang ẩn)'}</option>`).join('')}</optgroup>`).join('');
  }

  function noRowHtml(db, r, many) {
    const k = r.id;
    const p = r.custom ? null : P.findProduct(db, r.pid);
    const vs = p ? p.variants : [];
    const oldV = r.vid && !vs.some(v => v.id === r.vid) && r.variantName;
    const vOpts = vs.map(v => `<option value="${esc(v.id)}"${v.id === r.vid ? ' selected' : ''}>${esc(v.name)} · ${fmt.vnd(v.price)}</option>`).join('')
      + (oldV ? `<option value="${esc(r.vid)}" selected>${esc(r.variantName)} (cũ)</option>` : '');
    const pick = r.custom
      ? `<div class="field wide"><label for="nr-name-${k}">Tên món</label><input id="nr-name-${k}" data-nr="${k}" data-k="name" data-nokeep="1" value="${esc(r.name)}" autocomplete="off" placeholder="VD: Móc khóa mica in 2 mặt"></div>`
      : `<div class="field wide"><label for="nr-p-${k}">Sản phẩm</label><select id="nr-p-${k}" data-nr="${k}" data-k="pid" data-nokeep="1"><option value="">Chọn sản phẩm</option>${prodOptions(db, r.pid)}</select></div>
        ${vs.length > 1 || oldV ? `<div class="field wide"><label for="nr-v-${k}">Loại</label><select id="nr-v-${k}" data-nr="${k}" data-k="vid" data-nokeep="1">${vOpts}</select></div>` : ''}`;
    return `<div class="no-row">${pick}
      <div class="field"><label for="nr-q-${k}">Số lượng</label><input id="nr-q-${k}" data-nr="${k}" data-k="qty" data-nokeep="1" value="${esc(r.qty)}" inputmode="numeric" autocomplete="off"></div>
      <div class="field"><label for="nr-pr-${k}">Đơn giá</label><div class="unit"><input id="nr-pr-${k}" data-nr="${k}" data-k="price" data-nokeep="1" value="${esc(r.price)}" inputmode="numeric" autocomplete="off" placeholder="0"><span>₫</span></div></div>
      <button class="icon-btn danger no-rm" type="button" data-act="no-rm" data-id="${k}" aria-label="Xóa món này khỏi đơn"${many ? '' : ' disabled'}>✕</button>
    </div>`;
  }

  function noSumHtml(db) {
    const d = ui.no;
    const t = noTotals(db);
    const paid = P.parseNum(d.paidAmt) || 0;
    const rows = `<tr><td>Tiền hàng</td><td>${fmt.vnd(t.sub)}</td></tr>
      ${t.extra ? `<tr><td>Phụ phí</td><td>${fmt.vnd(t.extra)}</td></tr>` : ''}
      ${t.ship ? `<tr><td>Phí ship trả trước</td><td>${fmt.vnd(t.ship)}</td></tr>` : ''}`;
    if (d.editId) {
      return `<table class="money"><tbody>${rows}<tr><td>Tổng đơn</td><td>${fmt.vnd(t.total)}</td></tr>
        ${paid ? `<tr><td>Khách đã chuyển</td><td>${fmt.vnd(paid)}</td></tr>` : ''}
        <tr class="total"><td>Còn phải thu</td><td>${fmt.vnd(Math.max(0, t.total - paid))}</td></tr></tbody></table>
        <p class="hint">${paid > t.total ? 'Khách đã chuyển dư ' + fmt.vnd(paid - t.total) + ' so với tổng đơn.' : 'Lần chuyển đầu theo cách thanh toán đã chọn: ' + fmt.vnd(t.need) + '.'}</p>`;
    }
    return `<table class="money"><tbody>${rows}<tr class="total"><td>Khách cần CK</td><td>${fmt.vnd(t.need)}</td></tr></tbody></table>
      <p class="hint">${t.need ? 'Đơn tạo xong ở trạng thái <b>Chờ thanh toán</b>. Duyệt tiền trong trang chi tiết đơn như bình thường.'
        : 'Thanh toán sau: đơn tạo xong chuyển thẳng sang <b>' + esc(STATUSES.san_xuat.admin) + '</b>, thu tiền khi giao.'}</p>`;
  }

  function viewNewOrder(db) {
    const d = ui.no;
    const edit = d.editId ? P.findOrder(db, d.editId) : null;
    if (d.editId && !edit) return `<a class="back" href="#don-hang">← Đơn hàng</a><div class="panel empty"><h3>Không tìm thấy đơn ${esc(d.editId)}</h3></div>`;
    const t = noTotals(db);
    const fld = (k, label, attrs, hint, full) => `<div class="field${full ? ' full' : ''}"><label for="no-${k}">${label}</label>
      <input id="no-${k}" data-no="${k}" data-nokeep="1" value="${esc(d[k])}" autocomplete="off"${attrs || ''}>${hint ? `<p class="hint">${hint}</p>` : ''}<p class="err" id="err-no-${k}"></p></div>`;
    const money = (k, label, hint) => `<div class="field"><label for="no-${k}">${label}</label><div class="unit"><input id="no-${k}" data-no="${k}" data-nokeep="1" value="${esc(d[k])}" inputmode="numeric" autocomplete="off" placeholder="0"><span>₫</span></div>${hint ? `<p class="hint">${hint}</p>` : ''}<p class="err" id="err-no-${k}"></p></div>`;
    const seg = [['full', 'CK 100%'], ['dep', 'Cọc ' + t.dep + '%'], ['later', 'TT sau']]
      .map(([v, l]) => `<button type="button" data-act="no-pay" data-v="${v}" aria-pressed="${d.pay === v}">${l}</button>`).join('');
    const proof = d.proof
      ? `<div class="no-proof"><img src="${esc(d.proofPrev || d.proof)}" alt="Ảnh chụp chuyển khoản"><button class="link-btn" type="button" data-act="no-proof-rm">Bỏ ảnh</button></div>`
      : `<input id="no-proof-file" type="file" accept="image/*" class="sr-only file-in" data-nokeep="1">
        <label class="no-drop" for="no-proof-file">${d.uploading ? 'Đang tải ảnh…' : NI('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>') + ' <b>Chọn ảnh</b> <span>· kéo thả / Ctrl+V</span>'}</label>`;
    const sources = SOURCES.concat(d.source && !SOURCES.includes(d.source) ? [d.source] : []);
    return `<a class="back" href="${edit ? '#don-' + esc(edit.id) : '#don-hang'}">← ${edit ? 'Đơn ' + esc(edit.id) : 'Đơn hàng'}</a>
      <div class="page-head"><div><h1>${edit ? 'Sửa đơn ' + esc(edit.id) : 'Tạo đơn'}</h1>
        <p>${edit ? 'Mọi thay đổi được ghi vào lịch sử đơn.' : 'Nhập đơn cho khách nhắn qua Zalo, Messenger, Instagram…'}</p></div></div>
      <form id="no-form" class="detail" novalidate>
        <div class="stack">
          <section class="panel"><div class="panel-h"><h2>Khách hàng</h2></div>
            <div class="form-grid">
              <div class="field"><label for="no-social">Link MXH của khách</label>
                <input id="no-social" data-no="social" data-nokeep="1" value="${esc(d.social)}" autocomplete="off" placeholder="https://instagram.com/… hoặc @tentaikhoan">
                <p class="hint" id="no-hit">${esc(d.hit || (edit ? '' : NO_HINT))}</p><p class="err" id="err-no-social"></p></div>
              ${fld('name', 'Họ tên', '', '', false)}
              ${fld('phone', 'Số điện thoại', ' type="tel" inputmode="tel"', 'Có thể bổ sung sau, cần có trước khi giao', false)}
              <div class="field"><label for="no-source">Nguồn đơn${edit ? '' : ' <span class="req">*</span>'}</label>
                <select id="no-source" data-no="source" data-nokeep="1"><option value="">Chọn nguồn</option>${sources.map(x => `<option${x === d.source ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
                <p class="hint">Khách nhắn qua kênh nào của shop, để trả lời đúng tài khoản</p><p class="err" id="err-no-source"></p></div>
              <div class="field full"><label for="no-address">Địa chỉ nhận hàng</label><textarea id="no-address" data-no="address" data-nokeep="1" rows="2">${esc(d.address)}</textarea>
                <p class="hint">Có thể bổ sung sau, cần có trước khi giao</p></div>
              ${fld('note', 'Ghi chú của khách', '', '', true)}
              ${fld('file', 'Link file thiết kế', ' type="url" placeholder="Nếu có"', '', true)}
            </div>
          </section>
          <section class="panel"><div class="panel-h"><h2>Sản phẩm</h2></div>
            <div class="no-rows">${d.items.map(r => noRowHtml(db, r, d.items.length > 1)).join('')}</div>
            <p class="err" id="err-no-items"></p>
            <div class="actions"><button class="btn btn-quiet btn-sm" type="button" data-act="no-add">+ Thêm sản phẩm</button>
              <button class="btn btn-quiet btn-sm" type="button" data-act="no-add-custom">+ Món ngoài danh sách</button></div>
          </section>
        </div>
        <div class="stack">
          <section class="panel no-pay"><div class="panel-h"><h2>Thanh toán</h2></div>
            <div class="seg no-seg" role="group" aria-label="Cách thanh toán">${seg}</div>
            <label class="check no-chk"><input type="checkbox" id="no-preship" data-nokeep="1"${d.preShip ? ' checked' : ''}>Khách chuyển khoản trước phí ship</label>
            ${d.preShip ? money('shipFee', 'Phí ship', '') : ''}
            ${edit ? money('paidAmt', 'Khách đã chuyển khoản', 'Tổng số tiền đã nhận của khách. Để trống nếu chưa nhận.')
              : `<div class="field"><span class="lbl">Ảnh chuyển khoản (nếu khách đã gửi)</span>${proof}</div>`}
            <div id="no-sum">${noSumHtml(db)}</div>
            <div class="actions"><button class="btn btn-cta" type="submit"${d.busy ? ' disabled' : ''}>${d.busy ? 'Đang lưu…' : edit ? 'Lưu thay đổi' : 'Tạo đơn'}</button>
              <button class="link-btn" type="button" data-act="no-cancel">Thôi</button></div>
          </section>
        </div>
      </form>`;
  }

  function noRefresh() {
    const db = P.load();
    const box = document.getElementById('no-sum');
    if (box) box.innerHTML = noSumHtml(db);
    const b = app.querySelector('[data-act="no-pay"][data-v="dep"]');
    if (b) b.textContent = 'Cọc ' + noTotals(db).dep + '%';
  }

  function noInput(el) {
    const d = ui.no;
    const k = el.dataset.no;
    d[k] = el.value;
    setErr('no-' + k, '');
    if (k === 'name') setErr('no-social', '');
    if (k === 'shipFee' || k === 'paidAmt') noRefresh();
    if ((k === 'social' || k === 'phone') && !d.editId) {
      const hit = noLookup(P.load(), k, el.value);
      if (hit) {
        ['name', 'phone', 'social', 'address'].forEach(f => {
          if (f === k || String(d[f]).trim() || !hit[f]) return;
          d[f] = f === 'phone' ? fmt.phone(hit[f]) : hit[f];
          const x = document.getElementById('no-' + f);
          if (x) x.value = d[f];
        });
        d.hit = 'Khách cũ: ' + (hit.name || 'chưa có tên') + ' · ' + hit.n + ' đơn trước. Đã điền sẵn các ô còn trống.';
      } else if (k === 'social') d.hit = '';
      const box = document.getElementById('no-hit');
      if (box) box.textContent = d.hit || NO_HINT;
    }
  }

  // Chọn sản phẩm hoặc loại: điền sẵn giá theo bảng giá hiện tại (vẫn sửa được)
  function noPick(el) {
    const r = ui.no.items.find(x => x.id === el.dataset.nr);
    if (!r) return;
    const db = P.load();
    if (el.dataset.k === 'pid') {
      r.pid = el.value;
      const p = P.findProduct(db, r.pid);
      const v = p && p.variants[0];
      r.vid = v ? v.id : ''; r.variantName = v ? v.name : ''; r.price = v ? fmt.num(v.price) : '';
    } else {
      const p = P.findProduct(db, r.pid);
      const v = p && p.variants.find(x => x.id === el.value);
      r.vid = el.value;
      if (v) { r.variantName = v.name; r.price = fmt.num(v.price); }
    }
    setErr('no-items', '');
    render();
  }

  function noProof(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { P.ui.toast('Chỉ nhận file ảnh.'); return; }
    const d = ui.no;
    d.uploading = true; render();
    P.cust.uploadProof(file).then(path => {
      d.proof = path;
      d.proofPrev = URL.createObjectURL(file);
    }, e => P.ui.toast(P.errText(e))).then(() => { d.uploading = false; if (ui.no === d) render(); });
  }

  async function saveNoForm() {
    const d = ui.no;
    if (!d || d.busy) return;
    if (d.uploading) { P.ui.toast('Đợi ảnh chuyển khoản tải xong đã.'); return; }
    const db = P.load();
    ['no-social', 'no-source', 'no-phone', 'no-file', 'no-items', 'no-shipFee'].forEach(x => setErr(x, ''));
    let first = null;
    const bad = (id, msg) => { setErr(id, msg); if (!first) first = id; };
    if (!d.social.trim() && !d.name.trim()) bad('no-social', 'Nhập link MXH hoặc họ tên để biết đơn của ai.');
    if (!d.editId && !d.source) bad('no-source', 'Chọn khách nhắn qua kênh nào.');
    if (d.phone.trim() && P.normPhone(d.phone).length < 9) bad('no-phone', 'Số điện thoại cần ít nhất 9 chữ số.');
    if (d.file.trim() && !P.isUrl(d.file.trim())) bad('no-file', 'Link chưa đúng, cần bắt đầu bằng http.');
    const rows = d.items.filter(r => (r.custom ? r.name.trim() : r.pid) || String(r.price).trim());
    let rowErr = rows.length ? '' : 'Thêm ít nhất một sản phẩm.';
    const items = rows.map(r => {
      const p = r.custom ? null : P.findProduct(db, r.pid);
      const qty = parseInt(String(r.qty).replace(/\D/g, ''), 10);
      const price = P.parseNum(r.price);
      if (!p && !(r.custom && r.name.trim())) rowErr = rowErr || 'Chọn sản phẩm hoặc nhập tên món cho từng dòng.';
      else if (!(qty > 0)) rowErr = rowErr || 'Số lượng phải lớn hơn 0.';
      else if (!(price >= 0)) rowErr = rowErr || 'Nhập đơn giá cho từng món.';
      const v = p && p.variants.find(x => x.id === r.vid);
      return { productId: p ? p.id : null, productName: p ? p.name : r.name.trim(), catId: p ? p.catId : null,
        variantId: r.vid || null, variantName: v ? v.name : (p ? r.variantName : ''), price: Math.round(price || 0), qty: qty || 1 };
    });
    if (rowErr) bad('no-items', rowErr);
    const t = noTotals(db);
    if (d.preShip && !(t.ship > 0)) bad('no-shipFee', 'Nhập phí ship khách chuyển trước.');
    if (first) {
      const el = first === 'no-items' ? app.querySelector('.no-row select, .no-row input') : document.getElementById(first);
      if (el) el.focus();
      return;
    }
    const key = P.socialKey(d.social);
    const info = {
      name: d.name.trim() || (key ? '@' + key : 'Khách'), phone: d.phone, social: d.social.trim(), source: d.source,
      address: d.address.trim(), note: d.note.trim(), file: d.file.trim(), items, payPct: t.pct, shipFee: t.ship
    };
    d.busy = true; render();
    try {
      if (d.editId) {
        info.paid = P.parseNum(d.paidAmt) || 0;
        const ok = P.update(x => { const o = P.findOrder(x, d.editId); if (o) P.act.updateOrder(x, o, info); return !!o; });
        ui.no = null;
        P.ui.toast(ok ? 'Đã lưu thay đổi của đơn.' : 'Không tìm thấy đơn này nữa.');
        go('don-' + d.editId);
      } else {
        info.code = await P.cust.reserveCode();
        info.proof = d.proof;
        const o = P.update(x => P.act.createOrder(x, info));
        ui.no = null;
        P.ui.toast('Đã tạo đơn ' + o.id + '.');
        go('don-' + o.id);
      }
    } catch (e) {
      d.busy = false;
      P.ui.toast(P.errText(e));
      render();
    }
  }

  // ==== Chi tiết đơn ====
  function stepper(o) {
    const s = STATUSES[o.status];
    if (s.off) return '';
    return `<ol class="stepper" aria-label="Tiến độ đơn hàng">${STAGES.map((label, i) => {
      const cls = (s.done || i < s.stage) ? 'done' : i === s.stage ? 'now' : '';
      return `<li class="${cls}"${cls === 'now' ? ' aria-current="step"' : ''}><span>${label}</span></li>`;
    }).join('')}</ol><p class="stepper-cap">Bước ${s.stage + 1}/${STAGES.length}: <b>${STAGES[s.stage]}</b></p>`;
  }

  function gallery(images, removable, act) {
    return `<div class="gallery">${images.map((src, i) =>
      `<button type="button" data-act="${removable ? act : 'img'}" data-i="${i}" aria-label="${removable ? 'Bỏ ảnh ' + (i + 1) : 'Phóng to ảnh ' + (i + 1)}"${removable ? ` title="Bấm để bỏ ảnh này" class="rm${i === 0 && act === 'pimg-rm' ? ' cover' : ''}"` : ''}><img src="${esc(src)}" alt="Ảnh ${i + 1}"></button>`
    ).join('')}</div>`;
  }

  // Sắp xếp ảnh sản phẩm: ảnh đầu tiên là ảnh bìa
  function imgSorter(images) {
    const n = images.length;
    return `<ol class="imgsort">${images.map((src, i) => `<li${i === 0 ? ' class="cover"' : ''}>
      <img src="${esc(src)}" alt="Ảnh ${i + 1}">${i === 0 ? '<span class="cover-tag">Ảnh bìa</span>' : ''}
      <div class="imgsort-bar">
        <button type="button" class="icon-btn" data-act="pimg-move" data-i="${i}" data-d="-1" aria-label="Đưa ảnh ${i + 1} lên trước"${i === 0 ? ' disabled' : ''}>◀</button>
        <span>${i + 1}/${n}</span>
        <button type="button" class="icon-btn" data-act="pimg-move" data-i="${i}" data-d="1" aria-label="Đưa ảnh ${i + 1} ra sau"${i === n - 1 ? ' disabled' : ''}>▶</button>
        <button type="button" class="icon-btn danger" data-act="pimg-rm" data-i="${i}" aria-label="Bỏ ảnh ${i + 1}">✕</button>
      </div>
      ${i > 0 ? `<button type="button" class="link-btn imgsort-cover" data-act="pimg-cover" data-i="${i}">Làm ảnh bìa</button>` : ''}
    </li>`).join('')}</ol>`;
  }

  function factoryOptions(db, o, selected) {
    const cats = new Set(o.items.map(i => i.catId));
    const fit = db.factories.filter(f => f.cats.some(c => cats.has(c)));
    const other = db.factories.filter(f => !fit.includes(f));
    const opt = f => `<option value="${esc(f.id)}"${f.id === selected ? ' selected' : ''}>${esc(f.name)} · ${esc(f.city)}</option>`;
    return `<option value="">Chưa chọn xưởng</option>
      ${fit.length ? `<optgroup label="Phù hợp với đơn này">${fit.map(opt).join('')}</optgroup>` : ''}
      ${other.length ? `<optgroup label="Xưởng khác">${other.map(opt).join('')}</optgroup>` : ''}`;
  }

  function nextPanel(db, o) {
    const m = P.money(o);
    const fac = P.findFactory(db, o.factoryId);
    switch (o.status) {
      case 'cho_coc': {
        const old = !o.paidNotice && Date.now() - o.createdAt > 2 * DAY;
        return `<section class="panel lead"><div class="panel-h"><h2>Chờ khách thanh toán ${fmt.vnd(m.first)}</h2><span class="muted">${esc(P.payLabel(o))} · đặt ${fmt.ago(o.createdAt)}</span></div>
          ${o.paidNotice ? `<p class="note-box warn">Khách báo đã chuyển khoản lúc ${fmt.dateTime(o.paidNotice)}. Kiểm tra tài khoản trước khi xác nhận.</p>`
            : old ? '<p class="note-box warn">Đơn đặt hơn 2 ngày chưa thanh toán. Nhắn khách nhắc chuyển khoản.</p>'
            : '<p class="muted">Khách vừa đặt hàng, đang chờ chuyển khoản.</p>'}
          <dl class="kv" style="margin-top:12px"><dt>Số tiền</dt><dd class="num">${fmt.vnd(m.first)}</dd><dt>Nội dung</dt><dd>${esc(o.payRef || o.id)}</dd>
            <dt>Tài khoản</dt><dd>${esc(db.settings.bankName)} · ${esc(db.settings.bankNumber)}</dd></dl>
          ${o.proof ? `<div class="proof-view"><p class="lbl">Ảnh chụp chuyển khoản của khách</p><button type="button" class="proof-thumb" data-proof="${esc(o.proof)}" aria-label="Phóng to ảnh chuyển khoản"><span class="muted">Đang tải ảnh…</span></button></div>` : ''}
          <p class="hint" style="margin-top:10px">Trước khi xác nhận, mở link file của khách để chắc file in được.</p>
          <div class="actions"><button class="btn btn-cta btn-sm" type="button" data-act="pay-ok">Đã nhận tiền, bắt đầu in</button>
            ${P.isUrl(o.file) ? `<a class="btn btn-ghost btn-sm" href="${esc(o.file)}" target="_blank" rel="noopener">Mở file của khách</a>` : ''}</div></section>`;
      }
      case 'san_xuat': {
        const done = P.expectedDone(o);
        const late = done && Date.now() > done;
        return `<section class="panel lead"><div class="panel-h"><h2>Đang in hàng</h2>${late ? '<span class="pill off">Quá ngày dự kiến</span>' : ''}</div>
          <p>${fac ? 'Xưởng ' + esc(fac.name) + ' · ' : ''}bắt đầu ${fmt.date(o.produceStart)}${done ? ', dự kiến xong ' + fmt.date(done) : ''}.</p>
          ${(() => { const j = P.jobForOrder(db, o.id); return j ? `<p class="muted">Đơn in ${esc(j.code)}: <b>${esc(P.jobStatus(j).label)}</b>.</p>` : ''; })()}
</section>`;
      }
      case 'van_chuyen': {
        const d = o.delivery || {};
        return `<section class="panel lead"><div class="panel-h"><h2>Đã giao cho vận chuyển</h2>${d.at ? `<span class="muted">${fmt.dateTime(d.at)}</span>` : ''}</div>
          <p>${d.code ? `${esc(P.carrierName(d.carrier) || 'Mã vận đơn')} · <b>${esc(d.code)}</b>` : '<span class="warn-t">Chưa có mã vận đơn gửi khách.</span> Nhập ở khung Xử lý đơn.'}</p>
          <p class="hint" style="margin-top:6px">Khách nhận được hàng thì bấm <b>Khách đã nhận hàng</b> ở khung Xử lý đơn.</p></section>`;
      }
      case 'da_giao':
        return o.balancePaid
          ? `<section class="panel lead"><div class="panel-h"><h2>Đơn hoàn tất</h2><span class="pill ok">Đã thu đủ</span></div><p>Giao ngày ${o.deliveredAt ? fmt.date(o.deliveredAt) : ''}, khách đã thanh toán đủ ${fmt.vnd(m.total)}.</p></section>`
          : `<section class="panel lead"><div class="panel-h"><h2>Thu phần còn lại</h2></div><p>Đã giao ngày ${o.deliveredAt ? fmt.date(o.deliveredAt) : ''}. Còn phải thu <b>${fmt.vnd(m.remaining)}</b>.</p>
            <div class="actions"><button class="btn btn-cta btn-sm" type="button" data-act="balance-ok">Xác nhận đã thanh toán đủ</button></div></section>`;
      case 'huy':
        return `<section class="panel lead"><div class="panel-h"><h2>Đơn đã hủy</h2></div>${o.cancelReason ? `<p class="muted">Lý do: ${esc(o.cancelReason)}</p>` : ''}
          <div class="actions"><button class="btn btn-ghost btn-sm" type="button" data-act="reopen">Mở lại đơn</button></div></section>`;
    }
    return '';
  }

  function itemsPanel(o) {
    const m = P.money(o);
    const editable = !['da_giao', 'huy'].includes(o.status) && !o.balancePaid;
    return `<section class="panel"><div class="panel-h"><h2>Sản phẩm</h2></div><table class="items"><tbody>
      ${o.items.map(it => `<tr><td><span class="it-name">${esc(it.productName)}</span><small>${esc(it.variantName)}</small></td>
        <td class="r">${fmt.num(it.qty)} × ${fmt.vnd(it.price)}</td><td class="r"><b>${fmt.vnd(it.qty * it.price)}</b></td></tr>`).join('')}
      ${o.extraFee ? `<tr><td colspan="2">Phụ phí${o.extraNote ? `<small>${esc(o.extraNote)}</small>` : ''}</td><td class="r"><b>${fmt.vnd(o.extraFee)}</b></td></tr>` : ''}
      ${o.shipFee ? `<tr><td colspan="2">Phí ship<small>Khách chuyển khoản trước</small></td><td class="r"><b>${fmt.vnd(o.shipFee)}</b></td></tr>` : ''}
    </tbody></table>
    <table class="money"><tbody><tr class="total"><td>Tổng</td><td>${fmt.vnd(m.total)}</td></tr></tbody></table>
    ${editable ? `<form id="fee-form" class="form-grid" style="margin-top:14px" novalidate>
      <div class="field"><label for="fee-amt">Phụ phí</label><div class="unit"><input id="fee-amt" inputmode="numeric" autocomplete="off" value="${o.extraFee ? esc(fmt.num(o.extraFee)) : ''}" placeholder="0"><span>₫</span></div></div>
      <div class="field"><label for="fee-note">Lý do</label><input id="fee-note" autocomplete="off" value="${esc(o.extraNote || '')}" placeholder="VD: Chỉnh file, ship hỏa tốc"></div>
      <div class="full"><button class="btn btn-quiet btn-sm" type="submit">Lưu phụ phí</button>${o.paid1 ? ' <span class="hint">Số tiền khách đã trả giữ nguyên, phụ phí cộng vào phần còn phải thu.</span>' : ''}</div>
    </form>` : ''}</section>`;
  }

  function infoPanel(o) {
    const rows = [
      ['Người nhận', o.phone ? `${esc(o.name)} · <span class="copy-line" style="display:inline-flex"><b id="cp-phone">${esc(fmt.phone(o.phone))}</b><button class="copy-mini" type="button" data-copy-value="${esc(o.phone)}" data-copy-target="cp-phone">Sao chép</button></span>`
        : `${esc(o.name)} · <span class="warn-t">chưa có số điện thoại</span>`],
      ['Nguồn đơn', esc(o.source || '')],
      ['Mạng xã hội', P.isUrl(o.social) ? `<a href="${esc(o.social)}" target="_blank" rel="noopener">${esc(o.social)}</a>` : esc(o.social)],
      ['Địa chỉ', esc([o.address, o.city].filter(Boolean).join(', '))],
      ['Ghi chú', esc(o.note)]
    ].filter(r => r[1]);
    return `${o.byShop && !o.file ? '' : `<section class="panel"><div class="panel-h"><h2>File thiết kế</h2></div>
        ${P.isUrl(o.file) ? `<p class="copy-line" style="overflow-wrap:anywhere"><a href="${esc(o.file)}" target="_blank" rel="noopener">${esc(o.file)}</a></p>
          <div class="actions" style="margin-top:10px"><a class="btn btn-ghost btn-sm" href="${esc(o.file)}" target="_blank" rel="noopener">Mở file</a>
          <button class="copy-mini" type="button" data-copy-value="${esc(o.file)}">Sao chép link</button></div>` : '<p class="note-box warn">Khách chưa gửi link file. Nhắn khách gửi qua khung tin nhắn.</p>'}
      </section>`}
      <section class="panel"><div class="panel-h"><h2>Giao hàng</h2><button class="link-btn" type="button" data-act="customer-orders" data-id="${esc(o.customerId)}">Các đơn của khách này</button></div>
      <dl class="kv">${rows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl></section>`;
  }

  // Khung "Xử lý đơn" (cột phải): giao cho vận chuyển bằng hãng + mã vận đơn gửi khách, sửa mã, khách đã nhận
  const lastCarrier = () => { try { return localStorage.getItem('pinya-last-carrier') || 'ghn'; } catch (e) { return 'ghn'; } };
  function carrierFields(d) {
    const cur = d.carrier || lastCarrier();
    return `<div class="dlv-row field">
        <label class="sr-only" for="dlv-carrier">Hãng ship</label><select id="dlv-carrier">${P.CARRIERS.map(c => `<option value="${c.id}"${cur === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <label class="sr-only" for="dlv-code">Mã vận đơn</label><input id="dlv-code" autocomplete="off" value="${esc(d.code || '')}" placeholder="Mã vận đơn">
      </div><p class="err" id="err-dlv-code" role="alert"></p>`;
  }
  function actionPanel(db, o) {
    const d = o.delivery || {};
    const link = P.carrierLink(d);
    const info = d.code ? `<p class="copy-line dlv-info"><span>${esc(P.carrierName(d.carrier) || 'Mã')}</span> <b id="cp-dlv">${esc(d.code)}</b>
        <button class="copy-mini" type="button" data-copy-value="${esc(d.code)}" data-copy-target="cp-dlv">Chép</button>
        ${link ? `<a class="copy-mini" href="${esc(link)}" target="_blank" rel="noopener">Tra hành trình</a>` : ''}</p>` : '';
    let body = '';
    if (o.status === 'cho_coc') body = '<p class="muted">Xác nhận đã nhận tiền ở khung bên trái để bắt đầu xử lý đơn.</p>';
    else if (o.status === 'huy') return '';
    else if (o.status === 'san_xuat') {
      const missing = [!o.phone && 'số điện thoại', !String(o.address || '').trim() && 'địa chỉ'].filter(Boolean).join(' và ');
      const j = P.jobForOrder(db, o.id);
      body = `${P.readyToShip(db, o) ? '<p class="note-box ok">Hàng đã về kho VN, sẵn sàng giao.</p>'
          : j ? `<p class="muted">Đơn in ${esc(j.code)}: ${esc(P.jobStatus(j).label)}. Hàng về thì giao cho khách ở đây.</p>` : ''}
        ${missing ? `<p class="note-box warn">Đơn chưa có <b>${missing}</b>. Bấm Sửa đơn để bổ sung trước khi giao.</p>` : ''}
        <form id="ship-form" novalidate>${carrierFields({})}
          <button class="btn btn-cta btn-block" type="submit">Giao cho vận chuyển</button></form>`;
    } else {
      body = `${info}
        <form id="dlv-form" novalidate>${carrierFields(d)}
          <button class="btn btn-ghost btn-sm" type="submit">${d.code ? 'Sửa mã vận đơn' : 'Lưu mã vận đơn'}</button></form>
        ${o.status === 'van_chuyen' ? '<button class="btn btn-cta btn-block" type="button" data-act="delivered" style="margin-top:12px">Khách đã nhận hàng</button>' : ''}
        ${o.status === 'da_giao' && o.deliveredAt ? `<p class="muted" style="margin-top:8px">Khách nhận hàng ngày ${fmt.date(o.deliveredAt)}.</p>` : ''}`;
    }
    return `<section class="panel act-panel"><div class="panel-h"><h2>Xử lý đơn</h2></div>${body}</section>`;
  }

  function paymentPanel(o) {
    const m = P.money(o);
    const ok = '<span class="pill ok">Đã nhận</span>';
    const firstLbl = o.paid1 ? 'Khách đã chuyển' : (o.payPct >= 100 ? 'Thanh toán 100%' : o.payPct > 0 ? 'Đặt cọc ' + o.payPct + '%' : 'Phí ship trả trước') + (o.shipFee && o.payPct > 0 ? ' + phí ship' : '');
    const rows = (m.first || o.payPct > 0 ? `<tr><td>${firstLbl} ${o.paid1 ? ok : ''}</td><td>${fmt.vnd(m.first)}</td></tr>` : '')
      + (m.total > m.first ? `<tr><td>${o.payPct >= 100 && !o.byShop ? 'Phụ phí phát sinh' : 'Thu khi giao hàng'} ${o.balancePaid ? ok : ''}</td><td>${fmt.vnd(m.total - m.first)}</td></tr>` : '');
    return `<section class="panel"><div class="panel-h"><h2>Thanh toán</h2><span class="muted">${o.byShop ? esc(P.payLabel(o)) : 'Khách chọn ' + esc(P.payLabel(o).toLowerCase())}</span></div><table class="money"><tbody>
      <tr><td>Tổng đơn</td><td>${fmt.vnd(m.total)}</td></tr>${rows}
      <tr class="total"><td>Còn phải thu</td><td>${fmt.vnd(m.remaining)}</td></tr>
    </tbody></table>
    ${o.status === 'huy' ? '' : `<form id="paid-form" class="paid-form" novalidate>
      <div class="field"><label for="paid-amt">Khách đã chuyển khoản (tổng)</label>
        <div class="composer" style="margin-top:0"><div class="unit" style="flex:1"><input id="paid-amt" inputmode="numeric" autocomplete="off" value="${m.paid ? esc(fmt.num(m.paid)) : ''}" placeholder="0"><span>₫</span></div>
        <button class="btn btn-quiet btn-sm" type="submit">Lưu</button></div>
        <p class="hint">Sửa khi nhận thêm tiền hoặc nhập nhầm. Để trống nếu chưa nhận.</p></div>
    </form>`}</section>`;
  }

  function factoryPanel(db, o) {
    const f = P.findFactory(db, o.factoryId);
    return `<section class="panel"><div class="panel-h"><h2>Xưởng phụ trách</h2></div>
      <div class="field"><label class="sr-only" for="fac-select">Xưởng</label><select id="fac-select">${factoryOptions(db, o, o.factoryId)}</select></div>
      ${f ? `<dl class="kv" style="margin-top:12px"><dt>Tên</dt><dd>${esc(f.name)} <span style="font-family:var(--font-cjk)">${esc(f.cn)}</span></dd>
        <dt>Khu vực</dt><dd>${esc(f.city)} <span style="font-family:var(--font-cjk)">${esc(CITIES[f.city] || '')}</span></dd><dt>Liên hệ</dt><dd>${esc(f.contact)}</dd></dl>` : ''}
    </section>`;
  }

  function messagesPanel(db, o) {
    const msgs = o.messages.length
      ? o.messages.map(m => `<div class="msg ${m.from === 'admin' ? 'me' : ''}">${esc(m.text)}<small>${m.from === 'admin' ? esc(db.settings.adminName) : esc(o.name)} · ${fmt.dateTime(m.at)}</small></div>`).join('')
      : '<p class="muted">Chưa có tin nhắn với khách về đơn này.</p>';
    return `<section class="panel"><div class="panel-h"><h2>Nhắn khách</h2></div>
      <div class="thread" id="thread" aria-live="polite">${msgs}</div>
      <form class="composer" id="chat-form"><label class="sr-only" for="chat-input">Tin nhắn cho khách</label>
        <textarea id="chat-input" rows="1" placeholder="Nhắn cho ${esc(o.name)}…"></textarea>
        <button class="btn btn-cta btn-sm" type="submit">Gửi</button></form></section>`;
  }

  function historyPanel(o) {
    return `<section class="panel"><div class="panel-h"><h2>Lịch sử</h2></div><ol class="hist">${o.history.slice().reverse().map(h =>
      `<li class="by-${h.by}"><div>${esc(h.text)}<time>${h.by === 'admin' ? 'Shop' : 'Khách'} · ${fmt.dateTime(h.at)}</time></div></li>`).join('')}</ol></section>`;
  }

  function morePanel(o) {
    const cancel = o.status === 'huy' ? '' : (ui.confirm === o.id
      ? `<div class="confirm"><p>Hủy đơn ${esc(o.id)}?</p>
          <div class="field"><label for="cx-reason">Lý do (khách sẽ thấy)</label><input id="cx-reason" autocomplete="off" placeholder="VD: Khách đổi ý, hết hàng"></div>
          <div class="actions" style="margin-top:0"><button class="btn btn-danger btn-sm" type="button" data-act="cancel-yes">Hủy đơn</button>
          <button class="btn btn-quiet btn-sm" type="button" data-act="cancel-no">Không</button></div></div>`
      : '<button class="btn btn-danger btn-sm" type="button" data-act="cancel-ask">Hủy đơn</button>');
    return `<section class="panel"><div class="panel-h"><h2>Thao tác khác</h2></div>
      <div class="field"><label for="ms-status">Đổi trạng thái thủ công</label>
        <div class="composer" style="margin-top:0"><select id="ms-status" style="flex:1">${STATUS_ORDER.map(s => `<option value="${s}"${s === o.status ? ' selected' : ''}>${STATUSES[s].admin}</option>`).join('')}</select>
        <button class="btn btn-quiet btn-sm" type="button" data-act="set-status">Đổi</button></div>
        <p class="hint">Chỉ dùng khi cần sửa sai. Bình thường hãy dùng nút ở bước hiện tại.</p></div>
      <div style="margin-top:14px">${cancel}</div></section>`;
  }

  function groupPanel(db, o) {
    const mates = P.groupOf(db.orders, o).filter(x => x !== o);
    if (!o.groupId || !mates.length) return '';
    return `<section class="panel"><div class="panel-h"><h2>Gộp theo dõi</h2><span class="muted">${mates.length + 1} đơn</span></div>
      <ul class="grp-list">${mates.map(x => `<li><a href="#don-${esc(x.id)}">${esc(x.id)}</a> <span class="muted">${esc(P.orderTitle(x))}</span> ${P.pill(x, 'admin')}</li>`).join('')}</ul>
      <p class="hint">Gửi hàng, cập nhật chặng và "Đã giao" làm ở đơn này sẽ áp dụng luôn cho các đơn cùng trạng thái trong nhóm. Tiền mỗi đơn vẫn tính riêng.</p>
      <div class="actions"><button class="btn btn-quiet btn-sm" type="button" data-act="o-ungroup">Tách đơn này khỏi nhóm</button></div></section>`;
  }

  // Thao tác gửi hàng: áp dụng cho cả nhóm gộp (các đơn cùng trạng thái với đơn đang xem)
  function withGroup(fn) {
    return withOrder((d, o) => {
      const mates = P.groupOf(d.orders, o).filter(x => x.status === o.status);
      mates.forEach(x => fn(d, x));
      return mates.length;
    }) || 0;
  }
  const grpMsg = (msg, n) => msg + (n > 1 ? ' (' + n + ' đơn trong nhóm)' : '');

  function viewOrder(db, id) {
    const o = P.findOrder(db, id);
    if (!o) return `<a class="back" href="#don-hang">← Đơn hàng</a><div class="panel empty"><h3>Không tìm thấy đơn ${esc(id)}</h3></div>`;
    return `<a class="back" href="#don-hang">← Đơn hàng</a>
      <div class="page-head"><div><p class="eyebrow">${esc(o.id)}</p><h1>${esc(P.orderTitle(o))}</h1>
        <p>${esc(o.name)} · Đặt ${fmt.dateTime(o.createdAt)}</p></div>
        <div class="actions" style="margin-top:0">${P.pill(o, 'admin')}<a class="btn btn-ghost btn-sm" href="#sua-don-${esc(o.id)}">Sửa đơn</a></div></div>
      ${stepper(o)}
      <div class="detail">
        <div class="stack">${nextPanel(db, o)}${itemsPanel(o)}${infoPanel(o)}</div>
        <div class="stack">${actionPanel(db, o)}${groupPanel(db, o)}${jobPanel(db, o)}${messagesPanel(db, o)}${paymentPanel(o)}${factoryPanel(db, o)}${historyPanel(o)}${morePanel(o)}</div>
      </div>`;
  }

  // ==== Quản lý sản phẩm: Sản phẩm · Phân loại · Danh mục ====
  function manageTabs() { return ''; }
  function manageTabsOld(view) {
    const tabs = [['products', '#san-pham', 'Sản phẩm'], ['library', '#thu-vien', 'Phân loại'], ['categories', '#danh-muc', 'Danh mục']];
    return `<nav class="subtabs" aria-label="Quản lý sản phẩm">${tabs.map(([v, href, label]) => `<a href="${href}"${v === view ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
  }

  // ==== Sản phẩm ====
  // Thêm một xưởng doll nhập sẵn: trang xưởng cho khách (danh mục Doll bông) và thẻ xưởng riêng có liên hệ. Trả về mã trang xưởng.
  function addDollPreset(d, pre) {
    let c = d.categories.find(x => /doll/i.test(x.name));
    if (!c) { c = { id: 'doll-bong', name: 'Doll bông', ink: 'l', desc: 'Doll bông theo yêu cầu, làm tại xưởng Trung' }; P.act.saveCategory(d, c); }
    let p = d.products.find(x => x.doll && x.doll.cn === pre.doll.cn);
    if (!p) {
      const doll = P.normDoll(pre.doll);
      p = { id: P.uid('sp'), catId: c.id, name: pre.name, desc: pre.desc, leadDays: 0, images: [], active: true, groups: [], skus: [], doll, variants: P.dollVariants(d, doll) };
      P.act.saveProduct(d, p);
    }
    if (!d.factories.some(f => f.cn === pre.doll.cn)) d.factories.push({ id: P.uid('x'), name: pre.name, cn: pre.doll.cn, city: 'Khác', cats: [c.id], contact: pre.contact || '', rating: 4, note: pre.fnote || '' });
    return p.id;
  }
  // Lần đầu mở admin sau khi có xưởng nhập sẵn mới: tự thêm, mỗi xưởng một lần (xoá đi rồi thì không tự thêm lại)
  let dollAuto = false;
  function autoDollPresets() {
    if (dollAuto) return;
    dollAuto = true;
    const done = (P.load().settings.dollPresetsDone || []).slice();
    const todo = P.DOLL_PRESETS.filter(x => !done.includes(x.key));
    if (!todo.length) return;
    P.update(d => { todo.forEach(pre => addDollPreset(d, pre)); d.settings.dollPresetsDone = done.concat(todo.map(x => x.key)); });
    setTimeout(() => P.ui.toast('Đã thêm ' + todo.length + ' xưởng doll: ' + todo.map(x => x.name).join(', ') + '. Vào Sản phẩm để thêm ảnh sample.'), 300);
  }
  const hasDollPage = (db, x) => db.products.some(p => p.doll && p.doll.cn === x.doll.cn);
  const hasFactory = (db, x) => db.factories.some(f => f.cn === x.doll.cn);
  function viewProducts(db) {
    let list = db.products.slice();
    if (ui.pcat !== 'all') list = list.filter(p => p.catId === ui.pcat);
    if (ui.pstate !== 'all') list = list.filter(p => (ui.pstate === 'on') === !!p.active);
    const q = ui.pq.trim().toLowerCase();
    if (q) list = list.filter(p => (p.name + ' ' + p.variants.map(v => v.name).join(' ')).toLowerCase().includes(q));
    const demo = db.products.filter(p => p.demo).length;
    const countIn = id => db.products.filter(p => p.catId === id).length;

    const rows = list.map(p => {
      const pr = P.priceRange(p);
      return `<tr data-href="#sp-${esc(p.id)}">
        <td>${P.thumb(db, p, 'pimg')}</td>
        <td><b>${esc(p.name)}</b>${p.demo ? '<span class="tag-demo">Mẫu</span>' : ''}<span class="sub">${esc(catName(db, p.catId))}</span></td>
        <td class="r">${p.variants.length ? (pr.min === pr.max ? fmt.vnd(pr.min) : fmt.vnd(pr.min) + ' – ' + fmt.vnd(pr.max)) : '<span class="muted">Chưa có giá</span>'}</td>
        <td>${p.active ? '<span class="pill ok">Đang bán</span>' : '<span class="pill">Đang ẩn</span>'}</td>
        <td class="r">${p.variants.length}</td>
        <td class="r">${fmt.num(P.soldCount(db, p.id))}</td>
      </tr>`;
    }).join('');

    return `${manageTabs('products')}<div class="page-head"><div><h1>Sản phẩm</h1><p>${db.products.length} sản phẩm · ${db.products.filter(p => p.active).length} đang bán</p></div>
        <a class="btn btn-cta btn-sm" href="#sp-moi">Thêm sản phẩm</a></div>
      ${P.DOLL_PRESETS.filter(x => !hasDollPage(db, x) || !hasFactory(db, x)).map(x => `<div class="note-box" style="margin-bottom:16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between"><span>Xưởng doll <b>${esc(x.doll.cn)} (${esc(x.name)})</b> đã nhập sẵn. ${hasDollPage(db, x) ? 'Thêm thẻ xưởng (liên hệ, ghi chú riêng) vào trang Xưởng?' : 'Thêm vào cửa hàng và trang Xưởng?'}</span><button class="btn btn-cta btn-sm" type="button" data-act="doll-preset" data-k="${esc(x.key)}">Thêm xưởng ${esc(x.name)}</button></div>`).join('')}
      ${demo ? `<p class="note-box" style="margin-bottom:16px">Đang có ${demo} sản phẩm mẫu để xem thử, giá chỉ là ví dụ. Sửa thành sản phẩm thật, hoặc xóa hết ở <a href="#cai-dat">Cài đặt</a>.</p>` : ''}
      <div class="toolbar">
        <label class="sr-only" for="p-search">Tìm sản phẩm</label>
        <input class="search" id="p-search" type="search" placeholder="Tìm tên sản phẩm, phân loại…" value="${esc(ui.pq)}" autocomplete="off">
        <label class="sr-only" for="p-state">Trạng thái</label>
        <select id="p-state"><option value="all">Mọi trạng thái</option><option value="on"${ui.pstate === 'on' ? ' selected' : ''}>Đang bán</option><option value="off"${ui.pstate === 'off' ? ' selected' : ''}>Đang ẩn</option></select>
      </div>
      <div class="filters" role="group" aria-label="Lọc theo danh mục">
        <button class="chip-btn" type="button" data-act="pcat" data-v="all" aria-pressed="${ui.pcat === 'all'}">Tất cả <span class="n">${db.products.length}</span></button>
        ${db.categories.map(c => `<button class="chip-btn" type="button" data-act="pcat" data-v="${esc(c.id)}" data-ink="${esc(c.ink)}" aria-pressed="${ui.pcat === c.id}"><i></i>${esc(c.name)} <span class="n">${countIn(c.id)}</span></button>`).join('')}
      </div>
      ${list.length ? `<div class="tbl-wrap"><table class="tbl prods">
        <thead><tr><th class="th-img"><span class="sr-only">Ảnh</span></th><th>Sản phẩm</th><th class="r">Giá</th><th>Trạng thái</th><th class="r">Phân loại</th><th class="r">Đã đặt</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : `<div class="panel empty"><h3>${db.products.length ? 'Không có sản phẩm phù hợp' : 'Chưa có sản phẩm nào'}</h3><p>${db.products.length ? 'Thử bỏ bớt bộ lọc.' : 'Thêm sản phẩm đầu tiên, rồi thêm các phân loại và giá.'}</p><a class="btn btn-cta btn-sm" href="#sp-moi">Thêm sản phẩm</a></div>`}`;
  }

  // ==== Phân loại theo nhóm và bảng SKU ====
  // Nhóm lấy từ thư viện (dùng chung) hoặc tạo riêng gõ tay (chỉ nằm trong sản phẩm này). Mỗi tổ hợp giá trị là một SKU có giá riêng.
  const restCombos = p => (p.groups.length > 2 ? P.combos(p.groups.slice(2)) : [[]]);
  const skuByOpts = p => { const m = new Map(); p.skus.forEach(x => m.set(P.skuKey(x.opts), x)); return m; };

  // Dựng lại bảng SKU sau khi đổi nhóm hoặc giá trị. SKU vừa biến mất được cất trong _stash để khôi phục nếu chọn lại.
  function syncSkus() {
    const p = ui.prod;
    const old = p.skus || [];
    p.skus = P.rebuildSkus(p.groups, old, p._stash || []);
    p._stash = (p._stash || []).concat(old);
  }

  function groupBox(db, p, g, gi) {
    const opts = P.groupOptions(db, g);
    const custom = !(g.libId && P.libGroup(db, g.libId));
    const chips = opts.map((o, oi) => `<span class="gchip"><button class="vchip-s" type="button" data-act="g-toggle" data-g="${gi}" data-i="${oi}" aria-pressed="${g.values.includes(o)}">${esc(o)}</button>${custom ? `<button class="gchip-x" type="button" data-act="g-opt-rm" data-g="${gi}" data-i="${oi}" aria-label="Xóa giá trị ${esc(o)}">×</button>` : ''}</span>`).join('');
    return `<div class="gbox">
      <div class="gbox-h"><b>${esc(P.groupName(db, g))}</b> <span class="muted">(${g.values.length}/${opts.length})</span>${custom ? '<span class="pill">Riêng</span>' : ''}
        <span class="gbox-act"><button class="link-btn" type="button" data-act="g-all" data-g="${gi}">Chọn tất cả</button><button class="link-btn" type="button" data-act="g-none" data-g="${gi}">Bỏ hết</button>
          <button class="icon-btn" type="button" data-act="g-del" data-g="${gi}" aria-label="Xóa nhóm ${esc(P.groupName(db, g))}">×</button></span></div>
      <div class="gchips">${chips || '<span class="muted">Chưa có giá trị nào.</span>'}</div>
      ${custom ? `<div class="g-addval"><input data-nokeep="1" data-gopt="${gi}" id="gopt-${gi}" placeholder="Gõ giá trị rồi Enter, ví dụ: Khắc tên" autocomplete="off" aria-label="Thêm giá trị cho nhóm ${esc(g.name)}"><button class="btn btn-quiet btn-xs" type="button" data-act="g-opt-add" data-g="${gi}">Thêm</button></div>` : ''}
    </div>`;
  }

  function groupControls(db, p) {
    const libs = (db.variantLib || []).filter(l => !p.groups.some(g => g.libId === l.id));
    return `<div class="g-add"><select id="g-add-lib" data-nokeep="1" aria-label="Thêm nhóm phân loại từ thư viện"><option value="">+ Thêm nhóm phân loại…</option>${libs.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select>
        <button class="btn btn-quiet btn-sm" type="button" data-act="g-custom">Nhóm phân loại riêng (gõ tay)</button>
        <a class="g-lib" href="#thu-vien">Quản lý thư viện phân loại</a></div>
      ${ui.gCustom != null ? `<div class="g-custom"><input id="g-custom-name" data-nokeep="1" data-gcustom="1" value="${esc(ui.gCustom)}" placeholder="Tên nhóm riêng, ví dụ: Kiểu khắc" autocomplete="off" aria-label="Tên nhóm riêng">
        <button class="btn btn-cta btn-xs" type="button" data-act="g-custom-ok">Tạo nhóm</button><button class="link-btn" type="button" data-act="g-custom-no">Thôi</button></div>` : ''}`;
  }

  // Lưới tích nhanh: hàng = nhóm 1, cột = nhóm 2; từ nhóm 3 trở đi mỗi tổ hợp một lưới
  function skuMatrix(db, p) {
    const by = skuByOpts(p);
    const G = p.groups;
    const rest = restCombos(p);
    const cell = x => `<input type="checkbox" class="sku-cell" data-nokeep="1" data-id="${esc(x.id)}"${x.on ? ' checked' : ''} aria-label="Đang bán ${esc(x.opts.join(' / '))}">`;
    return rest.map((rc, ri) => {
      const title = rc.length ? `<p class="mx-title">${rc.map(esc).join(' · ')}</p>` : '';
      if (G.length === 1) {
        return `<table class="mx">${G[0].values.map(v => { const x = by.get(P.skuKey([v])); return x ? `<tr><th scope="row"><button class="mx-h" type="button" data-act="sku-row" data-v="${esc(v)}" data-r="0">${esc(v)}</button></th><td>${cell(x)}</td></tr>` : ''; }).join('')}</table>`;
      }
      const head = G[1].values.map(c => `<th scope="col"><button class="mx-h" type="button" data-act="sku-col" data-v="${esc(c)}" data-r="${ri}">${esc(c)}</button></th>`).join('');
      const rows = G[0].values.map(r => `<tr><th scope="row"><button class="mx-h" type="button" data-act="sku-row" data-v="${esc(r)}" data-r="${ri}">${esc(r)}</button></th>${G[1].values.map(c => { const x = by.get(P.skuKey([r, c].concat(rc))); return `<td>${x ? cell(x) : ''}</td>`; }).join('')}</tr>`).join('');
      return `${title}<div class="tbl-wrap tbl-scroll"><table class="mx"><thead><tr><th><span class="mx-corner">${esc(P.groupName(db, G[0]))} \\ ${esc(P.groupName(db, G[1]))}</span></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }).join('');
  }

  function skuPanel(db, p) {
    const total = p.skus.length, on = p.skus.filter(x => x.on).length;
    const missing = p.groups.filter(g => !g.values.length);
    const head = `<div class="panel-h"><h2>Giá theo tổ hợp <span class="muted">(${on} đang bán / ${total})</span></h2></div>`;
    if (missing.length || !total) {
      return `<section class="panel">${head}<p class="muted">Chọn ít nhất một giá trị ở ${missing.length ? 'nhóm ' + missing.map(g => '“' + esc(P.groupName(db, g)) + '”').join(', ') : 'mỗi nhóm'} để tạo bảng giá.</p><p class="err" id="err-pf-variants"></p></section>`;
    }
    const rows = p.skus.filter(x => x.on).map(x => `<tr>
        <td data-label="Tổ hợp"><b>${esc(x.opts.join(' / '))}</b></td>
        <td data-label="Giá" class="r"><div class="unit cell-unit"><input class="cell-in" id="sku-price-${esc(x.id)}" data-nokeep="1" data-sku="${esc(x.id)}" data-k="price" value="${x.price === '' ? '' : esc(fmt.num(x.price))}" inputmode="numeric" placeholder="0" autocomplete="off" aria-label="Giá ${esc(x.opts.join(' / '))}"><span>₫</span></div></td>
        <td data-label="Tối thiểu" class="r"><input class="cell-in" data-nokeep="1" data-sku="${esc(x.id)}" data-k="minQty" value="${esc(x.minQty)}" inputmode="numeric" autocomplete="off" aria-label="Số lượng tối thiểu ${esc(x.opts.join(' / '))}"></td>
      </tr>`).join('');
    return `<section class="panel">${head}
      <div class="mx-box"><div class="mx-h-row"><b>Tích nhanh phân loại đang bán</b><span class="muted">${on}/${total} đang bán · bấm tên hàng hoặc cột để bật tắt cả hàng hoặc cột</span></div>${skuMatrix(db, p)}</div>
      ${on ? `<div class="bulk-fill"><input id="sku-bulk" data-nokeep="1" inputmode="numeric" placeholder="Giá chung" autocomplete="off" aria-label="Giá chung"><span class="muted">₫</span>
        <button class="btn btn-quiet btn-xs" type="button" data-act="sku-fill-empty">Điền cho tổ hợp chưa có giá</button><button class="btn btn-quiet btn-xs" type="button" data-act="sku-fill-all">Điền cho tất cả đang bán</button></div>
        <div class="tbl-wrap tbl-scroll"><table class="tbl skus"><thead><tr><th>Tổ hợp</th><th class="r">Giá</th><th class="r">Tối thiểu</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<p class="muted">Chưa có tổ hợp nào đang bán. Tích ít nhất một ô ở trên.</p>'}
      <p class="err" id="err-pf-variants" style="margin-top:8px"></p></section>`;
  }

  // Lấy ảnh từ link một bài đăng bất kỳ: máy chủ tìm ảnh, bạn tích chọn, ảnh được tải về kho của shop.
  const IMP_MAX = 40;
  function importBox() {
    const m = ui.imp;
    if (!P.imageImport.available()) {
      return '<div class="imp"><p class="muted">Tính năng này cần nối máy chủ và đăng nhập quản trị.</p></div>';
    }
    const grid = m.found.length ? `<div class="imp-grid" role="group" aria-label="Ảnh tìm thấy">${m.found.map((u, i) => `<label class="imp-item${m.picked.has(i) ? ' on' : ''}">
        <img src="${esc(u)}" alt="Ảnh ${i + 1}" loading="lazy" referrerpolicy="no-referrer"><input type="checkbox" class="imp-pick" data-nokeep="1" data-i="${i}"${m.picked.has(i) ? ' checked' : ''} aria-label="Chọn ảnh ${i + 1}"></label>`).join('')}</div>
      <div class="actions" style="margin-top:10px"><button class="btn btn-cta btn-sm" type="button" data-act="imp-save"${m.busy || !m.picked.size ? ' disabled' : ''}>${m.busy ? 'Đang lấy ảnh…' : 'Lấy ' + m.picked.size + ' ảnh đã chọn'}</button>
        <button class="link-btn" type="button" data-act="imp-all">Chọn tất cả</button><button class="link-btn" type="button" data-act="imp-none">Bỏ chọn</button></div>` : '';
    return `<div class="imp">
      <div class="g-addval"><label class="sr-only" for="imp-url">Link bài đăng</label>
        <input id="imp-url" data-nokeep="1" data-imp="url" value="${esc(m.url)}" placeholder="Dán link (hoặc cả đoạn chia sẻ) của bài đăng hoặc trang có ảnh" autocomplete="off" inputmode="url">
        <button class="btn btn-quiet btn-sm" type="button" data-act="imp-scan"${m.busy ? ' disabled' : ''}>${m.busy && !m.found.length ? 'Đang tìm…' : 'Tìm ảnh'}</button></div>
      ${m.err ? `<p class="err" style="display:block">${esc(m.err)}</p>` : ''}${m.msg ? `<p class="hint">${esc(m.msg)}</p>` : ''}
      ${grid}
      <p class="hint" style="margin-top:8px">Ảnh được tải về kho của shop, link không được lưu và khách không nhìn thấy. Chỉ lấy ảnh bạn có quyền dùng. Facebook, Instagram, Shopee thường chặn hoặc chỉ cho xem sau khi đăng nhập, nếu không ra ảnh thì dán link ảnh trực tiếp hoặc dùng nút Thêm ảnh.</p></div>`;
  }

  // Giữ thứ tự giá trị theo danh sách gốc (thư viện hoặc nhóm riêng)
  function sortValues(db, g) {
    const opts = P.groupOptions(db, g);
    g.values.sort((a, b) => opts.indexOf(a) - opts.indexOf(b));
  }
  function addCustomGroup() {
    const name = String(ui.gCustom || '').trim();
    if (!name) { P.ui.toast('Nhập tên nhóm.'); const n = document.getElementById('g-custom-name'); if (n) n.focus(); return; }
    const p = ui.prod;
    if (!p.groups.length) p._flat = p.variants;
    p.groups.push({ id: P.uid('g'), name, libId: '', values: [], options: [] });
    ui.gCustom = null;
    syncSkus(); render();
    const n = document.getElementById('gopt-' + (p.groups.length - 1)); if (n) n.focus();
  }
  function addCustomValue(gi) {
    const g = ui.prod.groups[gi]; const el = document.getElementById('gopt-' + gi);
    if (!g || !el) return;
    const v = el.value.trim();
    if (!v) return;
    if ((g.options || []).includes(v)) { P.ui.toast('Giá trị này đã có.'); return; }
    g.options = (g.options || []).concat(v); g.values = g.values.concat(v);
    syncSkus(); render();
    const n = document.getElementById('gopt-' + gi); if (n) n.focus();
  }

  function newVariant() { return { id: P.uid('v'), name: '', price: '', minQty: 1 }; }

  function prepareDraft(db, id) {
    const key = id || 'new';
    if (ui.prod && ui.prod._key === key) return;
    ui.prodDel = false;
    if (id) {
      const p = P.findProduct(db, id);
      ui.prod = p ? JSON.parse(JSON.stringify(p)) : null;
      if (ui.prod) { ui.prod._key = key; ui.prod.groups = ui.prod.groups || []; ui.prod.skus = ui.prod.skus || []; }
    } else {
      ui.prod = { _key: key, _new: true, id: P.uid('sp'), catId: ui.pcat !== 'all' ? ui.pcat : ((db.categories[0] || {}).id || ''), name: '', desc: '', leadDays: 7, variants: [newVariant()], groups: [], skus: [], images: [], active: true };
    }
  }

  // ==== Trang xưởng doll: giá nhập bằng ¥, web tự đổi ra ₫ theo tỉ giá ở Cài đặt ====
  function dollRows(db, p, list, label, withFee) {
    const b = 'data-bind="1"';
    return p.doll[list].map((x, i) => `<div class="vrow drow">
        <div class="field"><label for="dl-${list}-n-${x.id}">${label}</label><input id="dl-${list}-n-${x.id}" ${b} data-dl="${list}" data-di="${x.id}" data-k="name" value="${esc(x.name)}" autocomplete="off" placeholder="${list === 'prices' ? 'VD: 20cm thân thường' : 'VD: Tóc xù'}"></div>
        <div class="field"><label for="dl-${list}-c-${x.id}">Giá xưởng</label><div class="unit"><input id="dl-${list}-c-${x.id}" ${b} data-dl="${list}" data-di="${x.id}" data-k="cny" value="${x.cny === '' ? '' : esc(x.cny)}" inputmode="decimal" autocomplete="off" placeholder="0"><span>¥</span></div></div>
        <div class="field"><span class="lbl-s">Khách thấy</span><b class="d-out" id="dl-${list}-o-${x.id}">${x.cny === '' ? '–' : (withFee ? '' : '+') + fmt.vnd(P.dollVnd(db, x.cny, withFee))}</b></div>
        <button class="icon-btn" type="button" data-act="dl-rm" data-dl="${list}" data-id="${x.id}" aria-label="Xóa dòng ${i + 1}">×</button>
      </div>`).join('');
  }
  function dollPanels(db, p) {
    const d = p.doll, b = 'data-bind="1"', s = db.settings;
    return `<section class="panel"><div class="panel-h"><h2>Xưởng doll</h2></div>
        <div class="form-grid">
          <div class="field"><label for="dd-cn">Tên tiếng Trung (khách thấy)</label><input id="dd-cn" lang="zh-Hans" ${b} data-k="d:cn" value="${esc(d.cn)}" autocomplete="off" placeholder="VD: 绵绻玩偶工厂"></div>
          <div class="field"><label for="dd-time">Thời gian dự kiến</label><input id="dd-time" ${b} data-k="d:time" value="${esc(d.time)}" autocomplete="off" placeholder="VD: khoảng 1,5–2 tháng"></div>
          <div class="field"><label for="dd-group">Nhận đoàn từ</label><div class="unit"><input id="dd-group" ${b} data-k="d:groupMin" value="${esc(d.groupMin || '')}" inputmode="numeric" autocomplete="off" placeholder="0"><span>con</span></div><p class="hint">Bỏ trống nếu không nhận đoàn.</p></div>
          <div class="field"><label for="dd-refund">Hoàn phí mẫu khi đủ</label><div class="unit"><input id="dd-refund" ${b} data-k="d:refundAt" value="${esc(d.refundAt || '')}" inputmode="numeric" autocomplete="off" placeholder="0"><span>con</span></div></div>
          <div class="field"><label for="dd-ts">Tư sinh (làm 1 con lẻ)</label><select id="dd-ts" ${b} data-k="d:tuSinh">${[['', 'Chưa rõ, không ghi'], ['1', 'Có nhận'], ['0', 'Không nhận']].map(([v, l]) => `<option value="${v}"${(d.tuSinh === true ? '1' : d.tuSinh === false ? '0' : '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
        </div>
      </section>
      <section class="panel"><div class="panel-h"><h2>${d.tuSinh === true ? 'Giá tư sinh' : d.tuSinh === false ? 'Phí làm mẫu' : 'Bảng giá'}</h2><span class="muted">Tỉ giá ${fmt.num(P.cnyRate(db))}₫/¥${+s.dollFee ? ' · tiền công +' + fmt.vnd(s.dollFee) : ''}</span></div>
        <p class="hint" style="margin-bottom:12px">Nhập giá xưởng bằng tệ. Web đổi ra tiền Việt (làm tròn lên nghìn) và cộng tiền công. Sửa tỉ giá, tiền công ở <a href="#cai-dat">Cài đặt</a>. Giá đoàn không hiện, khách nhắn shop để hỏi.</p>
        <div class="vrows">${dollRows(db, p, 'prices', 'Size · kiểu thân', true)}</div>
        <p class="err" id="err-pf-variants" style="margin-top:8px"></p>
        <div class="actions" style="margin-top:12px"><button class="btn btn-quiet btn-sm" type="button" data-act="dl-add" data-dl="prices">+ Thêm dòng giá</button></div>
        <h3 class="sec-title">Phụ phí</h3>
        <div class="vrows">${dollRows(db, p, 'extras', 'Phụ phí', false)}</div>
        <div class="actions" style="margin-top:12px"><button class="btn btn-quiet btn-sm" type="button" data-act="dl-add" data-dl="extras">+ Thêm phụ phí</button></div>
      </section>
      <section class="panel"><div class="panel-h"><h2>Kiểu thân, nhận/không nhận, lưu ý</h2></div>
        <div class="form-grid">
          <div class="field full"><label for="dd-bodies">Kiểu thân xưởng làm</label><textarea id="dd-bodies" ${b} data-k="d:bodies" rows="5" placeholder="Mỗi dòng một size. VD:
10cm: thân thường, thân cún
20cm: thân thường, mũm mĩm">${esc(d.bodies)}</textarea></div>
          <div class="field"><label for="dd-yes">Nhận / có</label><textarea id="dd-yes" ${b} data-k="d:yes" rows="4" placeholder="Mỗi dòng một ý">${esc(d.yes)}</textarea></div>
          <div class="field"><label for="dd-no">Không nhận</label><textarea id="dd-no" ${b} data-k="d:no" rows="4" placeholder="Mỗi dòng một ý">${esc(d.no)}</textarea></div>
          <div class="field full"><label for="dd-notes">Lưu ý của xưởng</label><textarea id="dd-notes" ${b} data-k="d:notes" rows="5" placeholder="Mỗi dòng một ý. VD: Màu vải có thể lệch nhẹ so với ảnh">${esc(d.notes)}</textarea><p class="hint">Lệch màu, phí sửa, hoàn tiền theo giai đoạn, rủi ro vận chuyển… Khách đọc trước khi nhắn.</p></div>
        </div>
        <p class="hint">Liên hệ WeChat và ghi chú riêng của xưởng để ở trang <a href="#xuong">Xưởng</a>, khách không thấy.</p>
      </section>`;
  }
  const dollDraft = d => { const n = P.normDoll(d); ['prices', 'extras'].forEach(k => { if (!n[k].length && k === 'prices') n[k] = [{ id: P.uid('dr'), name: '', cny: '' }]; }); return n; };

  function viewProduct(db) {
    const p = ui.prod;
    if (!p) return `<a class="back" href="#san-pham">← Sản phẩm</a><div class="panel empty"><h3>Không tìm thấy sản phẩm</h3><p>Sản phẩm có thể đã bị xóa.</p></div>`;
    if (!db.categories.length) {
      return `<a class="back" href="#san-pham">← Sản phẩm</a><div class="panel empty"><h3>Cần có danh mục trước</h3><p>Tạo ít nhất một danh mục để xếp sản phẩm vào.</p><a class="btn btn-cta btn-sm" href="#danh-muc">Tạo danh mục</a></div>`;
    }
    const b = 'data-bind="1"';
    const vrows = p.variants.map((v, i) => `<div class="vrow">
        <div class="field"><label for="pv-name-${v.id}">Tên phân loại</label><input id="pv-name-${v.id}" ${b} data-v="${v.id}" data-k="name" value="${esc(v.name)}" autocomplete="off" placeholder="VD: 6 × 6 cm · in 2 mặt"></div>
        <div class="field"><label for="pv-price-${v.id}">Giá</label><div class="unit"><input id="pv-price-${v.id}" ${b} data-v="${v.id}" data-k="price" value="${v.price === '' ? '' : esc(fmt.num(v.price))}" inputmode="numeric" autocomplete="off" placeholder="0"><span>₫</span></div></div>
        <div class="field"><label for="pv-min-${v.id}">SL tối thiểu</label><input id="pv-min-${v.id}" ${b} data-v="${v.id}" data-k="minQty" value="${esc(v.minQty)}" inputmode="numeric" autocomplete="off"></div>
        <button class="icon-btn" type="button" data-act="v-rm" data-id="${v.id}" aria-label="Xóa phân loại ${i + 1}"${p.variants.length < 2 ? ' disabled' : ''}>×</button>
      </div>`).join('');
    const live = !p._new && p.active;
    const doll = !!p.doll;
    const kindBox = `<section class="panel"><div class="panel-h"><h2>Loại trang</h2></div>
      <div class="checks">
        <label class="check"><input type="radio" name="pf-kind" value="item" data-act-radio="kind"${doll ? '' : ' checked'}>Sản phẩm in (giá theo phân loại)</label>
        <label class="check"><input type="radio" name="pf-kind" value="doll" data-act-radio="kind"${doll ? ' checked' : ''}>Xưởng doll (giá nhập bằng ¥)</label>
      </div></section>`;
    return `<a class="back" href="#san-pham">← Sản phẩm</a>
      <div class="page-head"><div><h1>${p._new ? 'Thêm sản phẩm' : esc(p.name || 'Sửa sản phẩm')}</h1>${p.demo ? '<p>Sản phẩm mẫu, giá chỉ là ví dụ.</p>' : ''}</div>
        ${live ? `<a class="btn btn-ghost btn-sm" href="index.html#sp-${esc(p.id)}">Xem trên cửa hàng</a>` : ''}</div>
      <form id="prod-form" class="detail" novalidate>
        <div class="stack">
          ${kindBox}
          <section class="panel"><div class="panel-h"><h2>Thông tin</h2></div>
            <div class="form-grid">
              <div class="field full"><label for="pf-name">${doll ? 'Tên xưởng (khách thấy)' : 'Tên sản phẩm'} <span class="req" aria-hidden="true">*</span></label>
                <input id="pf-name" ${b} data-k="name" value="${esc(p.name)}" autocomplete="off" placeholder="VD: Móc khóa acrylic" aria-describedby="err-pf-name"><p class="err" id="err-pf-name"></p></div>
              <div class="field"><label for="pf-cat">Danh mục <span class="req" aria-hidden="true">*</span></label>
                <select id="pf-cat" ${b} data-k="catId">${db.categories.map(c => `<option value="${esc(c.id)}"${c.id === p.catId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
              ${doll ? '' : `<div class="field"><label for="pf-lead">Thời gian sản xuất</label><div class="unit"><input id="pf-lead" ${b} data-k="leadDays" value="${esc(p.leadDays || '')}" inputmode="numeric" autocomplete="off"><span>ngày</span></div></div>`}
              <div class="field full"><label for="pf-desc">${doll ? 'Ghi chú cho khách' : 'Mô tả'}</label>
                <textarea id="pf-desc" ${b} data-k="desc" rows="4" placeholder="Chất liệu, kỹ thuật in, lưu ý khi gửi file…">${esc(p.desc)}</textarea></div>
            </div>
          </section>
          ${doll ? dollPanels(db, p) : p.groups.length ? `<section class="panel"><div class="panel-h"><h2>Phân loại</h2><span class="muted">${p.groups.length} nhóm</span></div>
              <p class="hint" style="margin-bottom:12px">Chọn các giá trị bán ở từng nhóm, web tự ghép thành các tổ hợp để bạn đặt giá. Nhóm riêng gõ tay chỉ nằm trong sản phẩm này, không lưu vào thư viện.</p>
              ${p.groups.map((g, gi) => groupBox(db, p, g, gi)).join('')}
              ${groupControls(db, p)}
            </section>${skuPanel(db, p)}`
          : `<section class="panel"><div class="panel-h"><h2>Phân loại và giá</h2><span class="muted">${p.variants.length} phân loại</span></div>
            <p class="hint" style="margin-bottom:12px">Phân loại đơn giản: mỗi dòng một phân loại với giá riêng. Cần nhiều lựa chọn (chất liệu × màu, số lượng…)? Thêm nhóm phân loại ở dưới, web sẽ tự ghép bảng giá theo tổ hợp.</p>
            <div class="vrows">${vrows}</div>
            <p class="err" id="err-pf-variants" style="margin-top:8px"></p>
            <div class="actions" style="margin-top:12px"><button class="btn btn-quiet btn-sm" type="button" data-act="v-add">+ Thêm phân loại</button></div>
            <h3 class="sec-title">Hoặc dùng nhóm phân loại</h3>
            ${groupControls(db, p)}
          </section>`}
        </div>
        <div class="stack">
          <section class="panel"><div class="panel-h"><h2>${doll ? 'Ảnh sample' : 'Ảnh sản phẩm'}</h2></div>
            ${p.images.length ? imgSorter(p.images) + '<p class="hint">Ảnh đầu tiên là ảnh bìa: hiện trên thẻ sản phẩm và bong bóng danh mục. Dùng ◀ ▶ để đổi thứ tự, hoặc bấm "Làm ảnh bìa".</p>' : '<p class="muted">Chưa có ảnh. Cửa hàng sẽ hiện ô màu theo danh mục.</p>'}
            <div class="actions" style="margin-top:10px">
              <input id="pimg-files" type="file" accept="image/*" multiple class="sr-only file-in">
              <label class="btn btn-quiet btn-sm" for="pimg-files">Thêm ảnh</label>
              <button class="btn btn-quiet btn-sm" type="button" data-act="imp-toggle" aria-expanded="${ui.imp.open}">Lấy ảnh từ link</button>
            </div>
            ${ui.imp.open ? importBox() : ''}
          </section>
          <section class="panel"><div class="panel-h"><h2>Trạng thái</h2></div>
            <div class="checks">
              <label class="check"><input type="radio" name="pf-active" value="1" data-act-radio="active"${p.active ? ' checked' : ''}>Đang bán</label>
              <label class="check"><input type="radio" name="pf-active" value="0" data-act-radio="active"${p.active ? '' : ' checked'}>Ẩn khỏi cửa hàng</label>
            </div>
          </section>
          <section class="panel">
            <div class="actions" style="margin-top:0"><button class="btn btn-cta" type="submit">${p._new ? 'Thêm sản phẩm' : 'Lưu thay đổi'}</button><a class="link-btn" href="#san-pham">Thôi</a></div>
            ${p._new ? '' : (ui.prodDel
              ? `<div class="confirm"><p>Xóa sản phẩm “${esc(p.name)}”? Đơn đã đặt vẫn giữ thông tin sản phẩm.</p><div class="actions" style="margin-top:0">
                  <button class="btn btn-danger btn-sm" type="button" data-act="p-del-yes">Xóa sản phẩm</button><button class="btn btn-quiet btn-sm" type="button" data-act="p-del-no">Không</button></div></div>`
              : '<div class="actions"><button class="btn btn-danger btn-sm" type="button" data-act="p-del-ask">Xóa sản phẩm</button></div>')}
          </section>
        </div>
      </form>`;
  }

  // ==== Danh mục ====
  function categoryForm(db) {
    const c = ui.cEdit === 'new' ? { name: '', desc: '', ink: 'c' } : (P.findCategory(db, ui.cEdit) || { name: '', desc: '', ink: 'c' });
    return `<form id="c-form" class="panel" novalidate style="margin-bottom:20px">
      <div class="panel-h"><h2>${ui.cEdit === 'new' ? 'Thêm danh mục' : 'Sửa danh mục ' + esc(c.name)}</h2></div>
      <div class="form-grid">
        <div class="field"><label for="cf-name">Tên danh mục <span class="req" aria-hidden="true">*</span></label><input id="cf-name" value="${esc(c.name)}" autocomplete="off" placeholder="VD: In decal" aria-describedby="err-cf-name"><p class="err" id="err-cf-name"></p></div>
        <div class="field"><label for="cf-desc">Mô tả ngắn</label><input id="cf-desc" value="${esc(c.desc)}" autocomplete="off" placeholder="VD: Tem nhãn, sticker, decal dán"></div>
        <fieldset class="field full cat-pick"><legend>Màu</legend><div class="swatches">${Object.keys(INKS).map(k =>
          `<label class="swatch" data-ink="${k}"><input type="radio" name="cf-ink" id="cf-ink-${k}" value="${k}"${c.ink === k ? ' checked' : ''}><i></i>${INKS[k]}</label>`).join('')}</div></fieldset>
      </div>
      <div class="actions"><button class="btn btn-cta btn-sm" type="submit">${ui.cEdit === 'new' ? 'Thêm danh mục' : 'Lưu danh mục'}</button><button class="link-btn" type="button" data-act="c-cancel">Thôi</button></div>
    </form>`;
  }

  function viewCategories(db) {
    const n = id => db.products.filter(p => p.catId === id).length;
    const last = db.categories.length - 1;
    const rows = db.categories.map((c, i) => {
      const count = n(c.id);
      const del = ui.cDel === c.id
        ? `<div class="confirm" style="grid-column:1/-1;margin-top:0"><p>Xóa danh mục “${esc(c.name)}”?</p><div class="actions" style="margin-top:0">
            <button class="btn btn-danger btn-sm" type="button" data-act="c-del-yes" data-id="${esc(c.id)}">Xóa danh mục</button><button class="btn btn-quiet btn-sm" type="button" data-act="c-del-no">Không</button></div></div>`
        : '';
      return `<div class="crow" data-ink="${esc(c.ink)}">
        <span class="blob" aria-hidden="true"></span>
        <div><b>${esc(c.name)}</b><small>${c.desc ? esc(c.desc) + ' · ' : ''}${count} sản phẩm</small></div>
        <div class="ord">
          <button class="icon-btn up" type="button" data-act="c-up" data-id="${esc(c.id)}" aria-label="Đưa ${esc(c.name)} lên"${i === 0 ? ' disabled' : ''}>↑</button>
          <button class="icon-btn down" type="button" data-act="c-down" data-id="${esc(c.id)}" aria-label="Đưa ${esc(c.name)} xuống"${i === last ? ' disabled' : ''}>↓</button>
        </div>
        <div class="ord">
          <button class="btn btn-quiet btn-xs" type="button" data-act="c-edit" data-id="${esc(c.id)}">Sửa</button>
          <button class="btn btn-danger btn-xs" type="button" data-act="c-del-ask" data-id="${esc(c.id)}"${count ? ` disabled title="Chuyển hoặc xóa ${count} sản phẩm trong danh mục trước"` : ''}>Xóa</button>
        </div>
        ${del}
      </div>`;
    }).join('');
    return `${manageTabs('categories')}<div class="page-head"><div><h1>Danh mục</h1><p>Hiện trên thanh ngang của cửa hàng, cạnh Giới thiệu và Liên hệ, theo thứ tự dưới đây.</p></div>
        ${ui.cEdit ? '' : '<button class="btn btn-cta btn-sm" type="button" data-act="c-new">Thêm danh mục</button>'}</div>
      ${ui.cEdit ? categoryForm(db) : ''}
      ${db.categories.length ? `<div class="clist">${rows}</div>` : '<div class="panel empty"><h3>Chưa có danh mục</h3><p>Thêm danh mục để bắt đầu xếp sản phẩm.</p></div>'}
      <p class="hint" style="margin-top:12px">Danh mục còn sản phẩm thì không xóa được. Chuyển sản phẩm sang danh mục khác hoặc xóa sản phẩm trước.</p>`;
  }

  // ==== Xưởng ====
  function factoryForm(db) {
    const f = ui.fEdit === 'new' ? { cats: [], rating: 4.5, city: 'Quảng Châu' } : (P.findFactory(db, ui.fEdit) || { cats: [] });
    const cityOpts = Object.keys(CITIES).concat(['Khác']);
    return `<form id="f-form" class="panel" novalidate style="margin-bottom:20px">
      <div class="panel-h"><h2>${ui.fEdit === 'new' ? 'Thêm xưởng' : 'Sửa xưởng ' + esc(f.name)}</h2></div>
      <div class="form-grid three">
        <div class="field"><label for="ff-name">Tên gọi <span class="req" aria-hidden="true">*</span></label><input id="ff-name" value="${esc(f.name || '')}" autocomplete="off" aria-describedby="err-ff-name"><p class="err" id="err-ff-name"></p></div>
        <div class="field"><label for="ff-cn">Tên tiếng Trung</label><input id="ff-cn" lang="zh-Hans" value="${esc(f.cn || '')}" autocomplete="off" placeholder="VD: 兴盛包装"></div>
        <div class="field"><label for="ff-city">Khu vực</label><select id="ff-city">${cityOpts.map(c => `<option${c === f.city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <fieldset class="field full cat-pick" id="ff-cats" aria-describedby="err-ff-cats"><legend>Danh mục làm được <span class="req" aria-hidden="true">*</span></legend>
          <div class="checks">${db.categories.map(c => `<label class="check"><input type="checkbox" id="ff-cat-${esc(c.id)}" value="${esc(c.id)}"${f.cats.includes(c.id) ? ' checked' : ''}>${esc(c.name)}</label>`).join('')}</div>
          <p class="err" id="err-ff-cats"></p></fieldset>
        <div class="field"><label for="ff-contact">Liên hệ</label><input id="ff-contact" value="${esc(f.contact || '')}" autocomplete="off" placeholder="WeChat, số điện thoại"></div>
        <div class="field"><label for="ff-rating">Đánh giá (1–5)</label><input id="ff-rating" inputmode="decimal" value="${esc(f.rating || '')}" autocomplete="off"></div>
        <div class="field"><label for="ff-note">Ghi chú</label><input id="ff-note" value="${esc(f.note || '')}" autocomplete="off" placeholder="Điểm mạnh, số lượng tối thiểu…"></div>
      </div>
      <div class="actions"><button class="btn btn-cta btn-sm" type="submit">Lưu xưởng</button><button class="link-btn" type="button" data-act="f-cancel">Thôi</button></div>
    </form>`;
  }

  function viewFactories(db) {
    const cards = db.factories.map(f => {
      const os = db.orders.filter(o => o.factoryId === f.id);
      const run = os.filter(o => !STATUSES[o.status].done && !STATUSES[o.status].off).length;
      return `<article class="panel fcard">
        <div class="fcard-top"><div><div class="cjk" lang="zh-Hans">${esc(f.cn || '')}</div><h3>${esc(f.name)}</h3></div><span class="rating" aria-label="Đánh giá ${esc(f.rating)} trên 5">★ ${esc(f.rating)}</span></div>
        <div class="tags">${f.cats.map(k => P.catTag(db, k)).join('')}</div>
        <dl><dt>Khu vực</dt><dd>${esc(f.city)} <span style="font-family:var(--font-cjk)">${esc(CITIES[f.city] || '')}</span></dd>
          <dt>Liên hệ</dt><dd>${esc(f.contact || '—')}</dd>
          <dt>Đơn</dt><dd>${run} đang làm · ${os.length} tổng</dd></dl>
        ${f.note ? `<p class="muted" style="font-size:.92rem">${esc(f.note)}</p>` : ''}
        <div><button class="btn btn-quiet btn-xs" type="button" data-act="f-edit" data-id="${esc(f.id)}">Sửa</button></div>
      </article>`;
    }).join('');
    return `<div class="page-head"><div><h1>Xưởng</h1><p>${db.factories.length} xưởng đối tác · chỉ shop thấy, khách không thấy</p></div>
        ${ui.fEdit ? '' : '<button class="btn btn-cta btn-sm" type="button" data-act="f-new">Thêm xưởng</button>'}</div>
      ${ui.fEdit ? factoryForm(db) : ''}
      ${db.factories.length ? `<div class="fgrid">${cards}</div>` : '<div class="panel empty"><p>Chưa có xưởng nào.</p></div>'}`;
  }

  // ==== Đơn in: đơn shop đặt xưởng Trung Quốc, gom từ các đơn khách ====
  // Tìm đơn khách theo mã, tên, số điện thoại, tên sản phẩm. Gõ không dấu cũng ra.
  const fold = t => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const orderText = o => fold([o.id, o.name, o.phone, o.social, (o.items || []).map(i => i.productName + ' ' + (i.variantName || '')).join(' ')].join(' '));
  const orderMatches = (o, q) => { const k = fold(q).trim(); return !k || k.split(/\s+/).every(w => orderText(o).includes(w)); };
  function linesFromOrder(o, keep) {
    return o.items.map((it, i) => {
      const old = (keep || []).find(l => l.orderId === o.id && l.itemIndex === i);
      return old || { id: P.uid('dl'), orderId: o.id, itemIndex: i, productName: it.productName, variantName: it.variantName, qty: it.qty, cny: '' };
    });
  }

  function prepareJob(db) {
    if (!ui.jEdit) { ui.jDraft = null; return; }
    if (ui.jDraft && ui.jDraft._key === ui.jEdit) return;
    if (ui.jEdit === 'new') {
      const pre = (ui.jPre || []).map(id => P.findOrder(db, id)).filter(o => o && P.printable(db, o));
      ui.jDraft = { id: P.uid('dj'), mvd: '', rate: db.settings.lastRate || '', kg: '', whId: '', note: '', lines: [].concat(...pre.map(o => linesFromOrder(o))) };
    } else {
      const j = (db.printJobs || []).find(x => x.id === ui.jEdit);
      ui.jDraft = j ? JSON.parse(JSON.stringify(j)) : null;
    }
    if (ui.jDraft) ui.jDraft._key = ui.jEdit;
    ui.jPre = null;
  }

  function jobTotalText(j) {
    const c = P.jobCost(j);
    return `Tổng <b>¥${fmt.num(c.totalCny)}</b> · quy đổi <b>${fmt.vnd(c.totalVnd)}</b> · ${fmt.num(c.qty)} sp`;
  }

  function jobForm(db) {
    const j = ui.jDraft;
    if (!j) return '';
    const b = 'data-nokeep="1"';
    const picked = new Set(j.lines.map(l => l.orderId));
    const cands = db.orders.filter(o => P.printable(db, o, ui.jEdit === 'new' ? null : j.id))
      .sort((a, b2) => (picked.has(b2.id) - picked.has(a.id)) || (P.needsPrint(db, b2) - P.needsPrint(db, a)) || b2.createdAt - a.createdAt);
    const shown = cands.filter(o => picked.has(o.id) || orderMatches(o, ui.joq));
    const orderRows = shown.map(o => `<label class="jo${picked.has(o.id) ? ' on' : ''}">
        <input type="checkbox" class="jo-pick" ${b} value="${esc(o.id)}"${picked.has(o.id) ? ' checked' : ''}>
        <span class="jo-main"><b>${esc(o.id)}</b> · ${esc(o.name)}<small>${o.items.map(it => esc(it.productName) + ' × ' + fmt.num(it.qty)).join(' · ')}</small></span>
        <span class="jo-tags">${P.needsPrint(db, o) ? '<span class="pill act">Chưa đặt in</span>' : P.pill(o, 'admin')}</span>
      </label>`).join('');
    const lineRows = j.lines.map(l => {
      const c = P.lineCost(l, j.rate);
      return `<tr>
        <td><a href="#don-${esc(l.orderId)}">${esc(l.orderId)}</a></td>
        <td><span class="it-name">${esc(l.productName)}</span><small>${esc(l.variantName || '')}</small></td>
        <td class="r"><input class="cell-in" ${b} data-jl="${esc(l.id)}" data-k="qty" value="${esc(fmt.num(l.qty))}" inputmode="numeric" autocomplete="off" aria-label="Số lượng in ${esc(l.productName)}"></td>
        <td class="r"><div class="unit cell-unit"><input class="cell-in" ${b} data-jl="${esc(l.id)}" data-k="cny" value="${l.cny === '' ? '' : esc(fmt.num(l.cny))}" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="Đơn giá tệ ${esc(l.productName)}"><span>¥</span></div></td>
        <td class="r" id="jl-out-${esc(l.id)}">${c.unitVnd ? `${fmt.vnd(c.unitVnd)}<small>${fmt.vnd(c.totalVnd)}</small>` : '<span class="muted">—</span>'}</td>
      </tr>`;
    }).join('');
    const fld = (id, k, label, value, suffix, extra) => suffix
      ? `<div class="field"><label for="${id}">${label}</label><div class="unit"><input id="${id}" ${b} data-jf="${k}" value="${esc(value)}" inputmode="decimal" autocomplete="off"${extra || ''}><span>${suffix}</span></div></div>`
      : `<div class="field"><label for="${id}">${label}</label><input id="${id}" ${b} data-jf="${k}" value="${esc(value)}" autocomplete="off"${extra || ''}></div>`;
    return `<form id="j-form" class="panel lead" novalidate style="margin-bottom:20px">
      <div class="panel-h"><h2>${ui.jEdit === 'new' ? 'Tạo đơn in' : 'Sửa đơn in ' + esc(j.code || '')}</h2></div>
      <h3 class="sec-title">1. Chọn đơn khách</h3>
      ${cands.length ? `<label class="sr-only" for="jo-search">Tìm đơn khách</label><input class="search" id="jo-search" type="search" placeholder="Gõ tên khách hoặc tên sản phẩm để tìm đơn…" value="${esc(ui.joq)}" autocomplete="off" style="width:100%;margin-bottom:10px">
        ${shown.length ? `<div class="jo-list">${orderRows}</div>` : `<p class="muted">Không có đơn nào khớp “${esc(ui.joq)}”.</p>`}` : '<p class="muted">Không còn đơn khách nào chờ đặt in.</p>'}
      <h3 class="sec-title">2. Sản phẩm đặt in</h3>
      ${j.lines.length ? `<div class="tbl-wrap tbl-scroll"><table class="tbl jlines"><thead><tr><th>Đơn khách</th><th>Sản phẩm</th><th class="r">SL in</th><th class="r">Đơn giá tệ</th><th class="r">Quy đổi VNĐ</th></tr></thead><tbody>${lineRows}</tbody></table></div>
        <p class="jtotal" id="j-total" aria-live="polite">${jobTotalText(j)}</p>`
        : '<p class="muted">Chọn đơn khách ở trên, sản phẩm của đơn sẽ tự vào đây.</p>'}
      <p class="err" id="err-j-lines"></p>
      <h3 class="sec-title">3. Thông tin đơn in</h3>
      <div class="form-grid three">
        ${fld('jf-mvd', 'mvd', 'Mã vận đơn (không bắt buộc)', j.mvd, '', ' placeholder="Điền khi xưởng gửi mã"')}
        ${fld('jf-rate', 'rate', 'Tỷ giá', j.rate === '' ? '' : fmt.num(j.rate), '₫/¥', ' aria-describedby="err-jf-rate"')}
        ${fld('jf-kg', 'kg', 'Cân nặng', j.kg === '' ? '' : fmt.num(j.kg), 'kg', ' placeholder="Điền khi hàng về"')}
        ${fld('jf-lotkg', 'lotKg', 'Tổng cân cả lô (gồm hàng Dứa)', j.lotKg == null || j.lotKg === '' ? '' : fmt.num(j.lotKg), 'kg', ' placeholder="Để trống nếu về riêng"')}
        <div class="field"><label for="jf-wh">Kho trung chuyển</label><select id="jf-wh" ${b} data-jf="whId"><option value="">Chưa chọn kho</option>${(db.logistics || []).map(w => `<option value="${esc(w.id)}"${w.id === j.whId ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></div>
        <div class="field" style="grid-column:span 2"><label for="jf-note">Ghi chú</label><input id="jf-note" ${b} data-jf="note" value="${esc(j.note)}" autocomplete="off"></div>
      </div>
      <p class="err" id="err-jf-rate"></p>
      <div class="actions"><button class="btn btn-cta btn-sm" type="submit">${ui.jEdit === 'new' ? 'Tạo đơn in' : 'Lưu'}</button><button class="link-btn" type="button" data-act="j-cancel">Thôi</button></div>
    </form>`;
  }

  // Cập nhật số tiền trong form mà không vẽ lại trang
  function updateJobOut() {
    const j = ui.jDraft;
    if (!j) return;
    j.lines.forEach(l => {
      const el = document.getElementById('jl-out-' + l.id);
      if (!el) return;
      const c = P.lineCost(l, j.rate);
      el.innerHTML = c.unitVnd ? `${fmt.vnd(c.unitVnd)}<small>${fmt.vnd(c.totalVnd)}</small>` : '<span class="muted">—</span>';
    });
    const t = document.getElementById('j-total');
    if (t) t.innerHTML = jobTotalText(j);
  }

  function bindJob(el) {
    const j = ui.jDraft;
    if (!j) return;
    const num = v => v.trim() === '' ? '' : (P.parseNum(v) >= 0 ? P.parseNum(v) : '');
    if (el.dataset.jl) {
      const l = j.lines.find(x => x.id === el.dataset.jl);
      if (l) l[el.dataset.k] = num(el.value);
    } else if (el.dataset.jf) {
      const k = el.dataset.jf;
      j[k] = (k === 'rate' || k === 'kg' || k === 'lotKg') ? num(el.value) : el.value;
    }
  }

  function viewJobs(db) {
    if (ui.jPre) { ui.jEdit = 'new'; ui.jDraft = null; }
    if (ui.jOpen) { ui.jEdit = ui.jOpen; ui.jDraft = null; ui.jOpen = null; }
    prepareJob(db);
    const jobs = (db.printJobs || []).slice().sort((a, b) => b.createdAt - a.createdAt);
    const q = ui.jq.trim().toLowerCase();
    const list = q ? jobs.filter(j => [j.code, j.mvd, j.note, (j.lines || []).map(l => l.orderId + ' ' + l.productName).join(' ')].join(' ').toLowerCase().includes(q)) : jobs;
    const whOf = id => (db.logistics || []).find(w => w.id === id);
    const totVnd = sum(jobs, j => P.jobCost(j).totalVnd);
    const totCny = sum(jobs, j => P.jobCost(j).totalCny);
    const waitKg = jobs.filter(j => !(+j.kg > 0)).length;
    const shipSum = sum(jobs, j => { const s = P.jobShip(db, j); return s && s.ok ? s.cost : 0; });
    const noPrint = db.orders.filter(o => P.needsPrint(db, o)).sort((a, b) => a.createdAt - b.createdAt);
    ui.npPicked = new Set([...ui.npPicked].filter(id => noPrint.some(o => o.id === id)));
    const npShown = noPrint.filter(o => ui.npPicked.has(o.id) || orderMatches(o, ui.npq));

    // Đơn in gộp theo dõi đứng cạnh nhau, có dòng tiêu đề nhóm
    ui.jPicked = new Set([...ui.jPicked].filter(id => list.some(j => j.id === id)));
    const fmtD = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
    const done = new Set();
    const ordered = [];
    list.forEach(j => {
      if (done.has(j.id)) return;
      const mates = j.groupId ? list.filter(x => x.groupId === j.groupId) : [j];
      if (mates.length > 1) ordered.push({ head: j.groupId, mates });
      mates.forEach(x => { done.add(x.id); ordered.push({ j: x, grp: mates.length > 1 }); });
    });
    const rows = ordered.map(({ j, head, mates, grp }) => {
      if (head) {
        const tk = mates.map(x => +x.trackKg || 0).find(Boolean);
        const split = sum(mates, x => +x.kg || 0);
        return `<tr class="jgrp"><td colspan="10"><span class="jgrp-in"><b>Kiện gộp · ${mates.length} đơn in</b>${mates[0].mvd ? ' · ' + esc(mates[0].mvd) : ''}
          ${tk ? `<span class="muted">· Kho cân cả kiện <b>${fmt.num(tk)} kg</b>${split ? ', đã chia ' + fmt.num(Math.round(split * 1000) / 1000) + ' kg' : ', nhập cân từng đơn bên dưới'}</span>` : ''}
          <button class="link-btn" type="button" data-act="j-ungroup" data-g="${esc(head)}">Tách nhóm</button></span></td></tr>`;
      }
      const c = P.jobCost(j);
      const w = whOf(j.whId);
      const sq = P.jobShip(db, j);
      const st = P.jobStatus(j);
      const orderIds = [...new Set((j.lines || []).map(l => l.orderId))];
      const on = ui.jPicked.has(j.id);
      return `<tr class="${grp ? 'in-grp' : ''}${on ? ' picked' : ''}">
        <td class="pick"><input type="checkbox" class="j-pick" data-nokeep="1" data-id="${esc(j.id)}"${on ? ' checked' : ''} aria-label="Chọn đơn in ${esc(j.code || '')}"></td>
        <td data-label="Đơn in"><b>${esc(j.code || '')}</b>${j.demo ? '<span class="tag-demo">Mẫu</span>' : ''}
          ${j.mvd ? `<span class="sub"><span id="mvd-${esc(j.id)}">${esc(j.mvd)}</span> <button class="copy-mini" type="button" data-copy-value="${esc(j.mvd)}" data-copy-target="mvd-${esc(j.id)}">Chép</button></span>` : '<span class="sub">Chưa có mã vận đơn</span>'}</td>
        <td data-label="Đơn khách">${orderIds.map(id => `<a class="jlink" href="#don-${esc(id)}">${esc(id)}</a>`).join('')}</td>
        <td data-label="Sản phẩm">${(j.lines || []).map(l => `<span class="it-line">${esc(l.productName)} <b>× ${fmt.num(l.qty)}</b> <span class="muted">¥${fmt.num(l.cny)}</span></span>`).join('')}</td>
        <td data-label="Tỷ giá" class="r">${fmt.num(j.rate)}</td>
        <td data-label="Quy đổi VNĐ" class="r"><b>${fmt.vnd(c.totalVnd)}</b><span class="sub">¥${fmt.num(c.totalCny)}</span></td>
        <td data-label="Cân nặng" class="r"><div class="unit kg-cell"><input class="jkg" data-id="${esc(j.id)}" data-nokeep="1" inputmode="decimal" autocomplete="off" value="${+j.kg > 0 ? esc(fmt.num(j.kg)) : ''}" placeholder="Chưa về" aria-label="Cân nặng ${esc(j.code || '')}"><span>kg</span></div></td>
        <td data-label="Kho trung chuyển">${w ? esc(w.name) : '<span class="muted">Chưa chọn</span>'}${sq && sq.ok ? `<span class="sub">Ship ${fmt.vnd(sq.cost)} <span class="muted">(${fmt.num(j.kg)} kg × ${fmt.vnd(sq.rate)}${+j.lotKg > +j.kg ? ', giá theo lô ' + fmt.num(j.lotKg) + ' kg' : ''}${sq.usedMin ? ', áp phí tối thiểu' : ''})</span></span>` : (st.key === 'da_ve' ? `<span class="sub warn-t">${w ? 'Chưa tính ship: nhập cân' : 'Chưa tính ship: chọn kho'}</span>` : '')}${P.jobFeeTotal(db, j.id) ? `<span class="sub">Phụ phí chia ${fmt.vnd(P.jobFeeTotal(db, j.id))}</span>` : ''}</td>
        <td data-label="Trạng thái"><span class="pill ${st.cls}">${esc(st.label)}</span>
          ${st.key !== 'da_ve' ? `<button class="btn btn-ghost btn-xs j-in" type="button" data-act="j-in" data-id="${esc(j.id)}">Đã nhập kho</button>` : ''}
          ${j.cnAt || j.vnAt ? `<span class="sub">${j.cnAt ? 'Kho TQ ' + fmtD(j.cnAt) : ''}${j.cnAt && j.vnAt ? ' · ' : ''}${j.vnAt ? 'Kho VN ' + fmtD(j.vnAt) : ''}</span>` : ''}
          ${j.trackStatus ? `<span class="sub" title="Tra lúc ${esc(fmt.dateTime(j.trackAt))}">Kho ghi: ${esc(j.trackStatus)}</span>` : ''}</td>
        <td class="r">${ui.jDel === j.id
          ? `<button class="btn btn-danger btn-xs" type="button" data-act="j-del-yes" data-id="${esc(j.id)}">Xóa</button> <button class="link-btn" type="button" data-act="j-del-no">Thôi</button>`
          : `<button class="btn btn-quiet btn-xs" type="button" data-act="j-edit" data-id="${esc(j.id)}">Sửa</button> <button class="link-btn" type="button" data-act="j-del-ask" data-id="${esc(j.id)}">Xóa</button>`}</td>
      </tr>`;
    }).join('');

    const noPrintBox = ui.jEdit ? '' : `<section class="panel${noPrint.length ? ' lead' : ''}" style="margin-bottom:18px">
      <div class="panel-h"><h2>Đơn khách chưa đặt in</h2><span class="muted">Đã thanh toán, đang chờ shop đặt xưởng</span></div>
      ${noPrint.length ? `<label class="sr-only" for="np-search">Tìm đơn chưa đặt in</label><input class="search" id="np-search" type="search" placeholder="Gõ tên khách hoặc tên sản phẩm để tìm đơn…" value="${esc(ui.npq)}" autocomplete="off" style="width:100%;margin-bottom:10px">
        ${npShown.length ? '' : `<p class="muted">Không có đơn nào khớp “${esc(ui.npq)}”.</p>`}<div class="jo-list">${npShown.map(o => `<label class="jo${ui.npPicked.has(o.id) ? ' on' : ''}">
          <input type="checkbox" class="np-pick" data-nokeep="1" value="${esc(o.id)}"${ui.npPicked.has(o.id) ? ' checked' : ''}>
          <span class="jo-main"><b>${esc(o.id)}</b> · ${esc(o.name)}<small>${o.items.map(it => esc(it.productName) + ' × ' + fmt.num(it.qty)).join(' · ')}</small></span>
          <span class="jo-tags muted">${fmt.ago(o.produceStart || o.updatedAt)}</span></label>`).join('')}</div>
        <div class="actions"><button class="btn btn-cta btn-sm" type="button" data-act="j-from-np"${ui.npPicked.size ? '' : ' disabled'}>Tạo đơn in cho ${ui.npPicked.size || ''} đơn đã chọn</button>
          <button class="link-btn" type="button" data-act="np-all">Chọn tất cả</button></div>`
        : '<p class="muted">Tất cả đơn khách đã thanh toán đều đã được đặt in.</p>'}
    </section>`;

    return `<div class="page-head"><div><h1>Đơn in</h1><p>Đơn shop đặt xưởng Trung Quốc · ${jobs.length} đơn in</p></div>
        ${ui.jEdit ? '' : '<button class="btn btn-cta btn-sm" type="button" data-act="j-new">Tạo đơn in</button>'}</div>
      ${ui.jEdit ? jobForm(db) : ''}
      <div class="tiles" style="margin-bottom:18px">
        <a class="tile${noPrint.length ? ' hot' : ''}" href="#don-hang" data-filter="noprint"><span class="lbl">Đơn khách chưa đặt in</span><b>${noPrint.length}</b><span class="sub">Đã thanh toán, chờ đặt xưởng</span></a>
        <div class="tile"><span class="lbl">Tổng tiền hàng</span><b>${fmt.vnd(totVnd)}</b><span class="sub">¥${fmt.num(totCny)}</span></div>
        <div class="tile"><span class="lbl">Chưa có cân nặng</span><b>${waitKg}</b><span class="sub">Điền cân khi hàng về kho</span></div>
        <div class="tile"><span class="lbl">Phí ship ước tính</span><b>${fmt.vnd(shipSum)}</b><span class="sub">Theo bảng giá cân ở Logistics</span></div>
      </div>
      ${noPrintBox}
      <div class="toolbar"><label class="sr-only" for="j-search">Tìm đơn in</label>
        <input class="search" id="j-search" type="search" placeholder="Tìm mã đơn in, mã vận đơn, mã đơn khách, sản phẩm…" value="${esc(ui.jq)}" autocomplete="off">
        <button class="btn btn-ghost btn-sm" type="button" data-act="j-track"${ui.track.busy ? ' disabled' : ''}>${ui.track.busy ? 'Đang tra kho…' : 'Cập nhật từ kho'}</button></div>
      ${trackPanel()}
      ${list.length ? `<div class="tbl-wrap tbl-scroll"><table class="tbl jobs">
        <thead><tr><th class="pick"><span class="sr-only">Chọn</span></th><th>Đơn in</th><th>Đơn khách</th><th>Sản phẩm</th><th class="r">Tỷ giá</th><th class="r">Quy đổi VNĐ</th><th class="r">Cân nặng</th><th>Kho trung chuyển</th><th>Trạng thái</th><th><span class="sr-only">Thao tác</span></th></tr></thead>
        <tbody>${rows}</tbody></table></div>${jobBulk(db)}`
      : `<div class="panel empty"><h3>${jobs.length ? 'Không có đơn in phù hợp' : 'Chưa có đơn in nào'}</h3><p>${jobs.length ? 'Thử từ khóa khác.' : 'Chọn các đơn khách đã thanh toán ở trên để tạo đơn in.'}</p></div>`}
      ${feePanel(db)}`;
  }

  function trackPanel() {
    const t = ui.track;
    if (!t.res && !t.err) return '';
    const changed = t.res ? t.res.filter(r => r.before !== r.after).length : 0;
    return `<section class="panel lead track-res" style="margin-bottom:14px"><div class="panel-h"><h2>Kết quả tra kho</h2><button class="link-btn" type="button" data-act="j-track-close">Đóng</button></div>
      ${t.err ? `<p class="note-box warn">${esc(t.err)}</p>` : `<p class="muted">Đã tra ${t.res.length} đơn in · ${changed} đơn đổi trạng thái.</p>
      <ul class="tr-list">${t.res.map(r => `<li><b>${esc(r.code || '')}</b> <span class="muted">${esc(r.mvd)}</span>
        <span>${r.before === r.after ? esc(r.after) : esc(r.before) + ' → <b>' + esc(r.after) + '</b>'}</span>
        ${r.carrier ? `<small>Kho ghi: ${esc(r.carrier)}</small>` : ''}${r.note ? `<small class="warn-t">${esc(r.note)}</small>` : ''}</li>`).join('')}</ul>`}
    </section>`;
  }

  function jobBulk(db) {
    const n = ui.jPicked.size;
    if (!n) return '';
    const js = (db.printJobs || []).filter(j => ui.jPicked.has(j.id));
    const mvds = [...new Set(js.map(j => String(j.mvd || '').trim()).filter(Boolean))];
    return `<div class="bulk" role="region" aria-label="Gộp đơn in"><b>Đã chọn ${n} đơn in</b>
      ${n >= 2 && mvds.length > 1 ? `<label class="sr-only" for="j-merge-mvd">Mã vận đơn chung</label><select id="j-merge-mvd" data-nokeep="1">${mvds.map(m => `<option>${esc(m)}</option>`).join('')}</select>` : ''}
      ${n >= 2 ? '<button class="btn btn-cta btn-sm" type="button" data-act="j-merge">Gộp theo dõi</button>' : '<span class="muted">Chọn thêm đơn để gộp</span>'}
      <button class="link-btn" type="button" data-act="j-pick-clear">Bỏ chọn</button></div>`;
  }

  async function runTrack() {
    const db = P.load();
    const need = (db.printJobs || []).filter(j => P.mvdCodes(j.mvd).length && !(+j.kg > 0 || (j.vnAt && j.trackKg)));
    const codes = [...new Set([].concat(...need.map(j => P.mvdCodes(j.mvd))))];
    if (!codes.length) { P.ui.toast('Không có đơn in nào đang chờ về (cần có mã vận đơn, chưa nhập cân).'); return; }
    ui.track = { busy: true, res: null, err: '' }; render();
    try {
      const results = await P.carrierTrack(codes);
      ui.track.res = P.update(d => P.act.applyTrack(d, results));
    } catch (e) { ui.track.err = P.errText(e); }
    ui.track.busy = false;
    render();
  }

  // ==== Phụ phí đơn in: chia một khoản chi chung theo cân nặng từng đơn in ====
  function prepareFee(db) {
    if (!ui.feEdit) { ui.feDraft = null; return; }
    if (ui.feDraft && ui.feDraft._key === ui.feEdit) return;
    if (ui.feEdit === 'new') ui.feDraft = { id: P.uid('jf'), name: '', amount: '', lotKg: '', jobIds: [], note: '' };
    else {
      const f = (db.jobFees || []).find(x => x.id === ui.feEdit);
      ui.feDraft = f ? JSON.parse(JSON.stringify(f)) : null;
    }
    if (ui.feDraft) ui.feDraft._key = ui.feEdit;
  }

  function shareRows(db, f, withTotal) {
    const sh = P.feeShares(f, db);
    const rows = sh.rows.map(r => {
      const j = (db.printJobs || []).find(x => x.id === r.jobId) || {};
      return `<tr><td><b>${esc(j.code || '')}</b></td><td class="r">${r.kg ? fmt.num(r.kg) + ' kg' : '<span class="muted">Chưa có cân</span>'}</td><td class="r">${sh.ok ? fmt.num(Math.round(r.pct * 10) / 10) + '%' : '—'}</td><td class="r"><b>${sh.ok ? fmt.vnd(r.amount) : '—'}</b></td></tr>`;
    }).join('');
    const oth = sh.other ? `<tr><td><b>Hàng Tiệm Dứa</b></td><td class="r">${fmt.num(sh.other.kg)} kg</td><td class="r">${fmt.num(Math.round(sh.other.pct * 10) / 10)}%</td><td class="r"><span class="muted">${fmt.vnd(sh.other.amount)}</span></td></tr>` : '';
    const mine = sh.other && withTotal ? `<tr class="tot"><td>Pinya chịu</td><td class="r">${fmt.num(Math.round(sh.ownKg * 1000) / 1000)} kg</td><td class="r"></td><td class="r"><b>${fmt.vnd(sh.mine)}</b></td></tr>` : '';
    const foot = withTotal ? `<tr class="tot"><td>${sh.other ? 'Cả lô' : 'Tổng'}</td><td class="r">${fmt.num(Math.round(sh.totalKg * 100) / 100)} kg</td><td class="r">${sh.ok ? '100%' : ''}</td><td class="r"><b>${fmt.vnd(sh.amount)}</b></td></tr>` : '';
    return `<table class="tbl feeshare"><thead><tr><th>Đơn in</th><th class="r">Cân nặng</th><th class="r">Tỷ lệ</th><th class="r">Phụ phí chịu</th></tr></thead><tbody>${rows}${oth}${mine}${foot}</tbody></table>`;
  }

  function feeForm(db) {
    const f = ui.feDraft;
    if (!f) return '';
    const b = 'data-nokeep="1"';
    const picked = new Set(f.jobIds);
    const jobs = (db.printJobs || []).slice().sort((a, c) => (picked.has(c.id) - picked.has(a.id)) || c.createdAt - a.createdAt);
    const jobRows = jobs.map(j => {
      const kg = +j.kg > 0;
      const dis = !kg && !picked.has(j.id);
      return `<label class="jo${picked.has(j.id) ? ' on' : ''}${dis ? ' off' : ''}">
        <input type="checkbox" class="fe-pick" ${b} value="${esc(j.id)}"${picked.has(j.id) ? ' checked' : ''}${dis ? ' disabled' : ''}>
        <span class="jo-main"><b>${esc(j.code || '')}</b>${j.mvd ? ' · ' + esc(j.mvd) : ''}<small>${(j.lines || []).map(l => esc(l.productName) + ' × ' + fmt.num(l.qty)).join(' · ')}</small></span>
        <span class="jo-tags">${kg ? '<b>' + fmt.num(j.kg) + ' kg</b>' : '<span class="muted">Chưa có cân nặng</span>'}</span></label>`;
    }).join('');
    return `<form id="fe-form" class="panel lead" novalidate style="margin-bottom:16px">
      <div class="panel-h"><h2>${ui.feEdit === 'new' ? 'Thêm phụ phí' : 'Sửa phụ phí'}</h2></div>
      <div class="form-grid">
        <div class="field"><label for="fe-name">Tên khoản phí <span class="req" aria-hidden="true">*</span></label><input id="fe-name" ${b} data-fe="name" value="${esc(f.name)}" autocomplete="off" placeholder="VD: CPN kho Từ Sơn → nhà" aria-describedby="err-fe-name"><p class="err" id="err-fe-name"></p></div>
        <div class="field"><label for="fe-amount">Tổng tiền cả lô <span class="req" aria-hidden="true">*</span></label><div class="unit"><input id="fe-amount" ${b} data-fe="amount" value="${f.amount === '' ? '' : esc(fmt.num(f.amount))}" inputmode="numeric" autocomplete="off" placeholder="0" aria-describedby="err-fe-amount"><span>₫</span></div><p class="err" id="err-fe-amount"></p></div>
        <div class="field"><label for="fe-lotkg">Tổng cân cả lô (gồm hàng Dứa)</label><div class="unit"><input id="fe-lotkg" ${b} data-fe="lotKg" value="${f.lotKg === '' || f.lotKg == null ? '' : esc(fmt.num(f.lotKg))}" inputmode="decimal" autocomplete="off" placeholder="Để trống nếu chỉ có hàng Pinya"><span>kg</span></div></div>
        <div class="field full"><label for="fe-note">Ghi chú</label><input id="fe-note" ${b} data-fe="note" value="${esc(f.note || '')}" autocomplete="off" placeholder="VD: Gửi chung 1 xe, đơn vị vận chuyển ABC"></div>
      </div>
      <h3 class="sec-title">Các đơn in đi chung lô này</h3>
      ${jobs.length ? `<div class="jo-list">${jobRows}</div><p class="hint" style="margin-top:6px">Đơn in chưa có cân nặng thì chưa chọn được. Điền cân ở bảng Đơn in khi hàng về kho.</p>` : '<p class="muted">Chưa có đơn in nào.</p>'}
      <p class="err" id="err-fe-jobs"></p>
      <h3 class="sec-title">Chia theo cân nặng</h3>
      <div id="fe-out">${feeOut(db, f)}</div>
      <div class="actions"><button class="btn btn-cta btn-sm" type="submit">${ui.feEdit === 'new' ? 'Lưu phụ phí' : 'Lưu'}</button><button class="link-btn" type="button" data-act="fe-cancel">Thôi</button></div>
    </form>`;
  }
  function feeOut(db, f) {
    return f.jobIds.length ? shareRows(db, f, true) + (+f.amount > 0 ? '' : '<p class="hint" style="margin-top:6px">Nhập tổng tiền để thấy số chia.</p>') : '<p class="muted">Chọn các đơn in ở trên để xem số tiền mỗi đơn chịu.</p>';
  }
  function updateFeeOut() {
    const out = document.getElementById('fe-out');
    if (out && ui.feDraft) out.innerHTML = feeOut(P.load(), ui.feDraft);
  }

  function feePanel(db) {
    const fees = db.jobFees || [];
    const total = sum(fees, f => +f.amount);
    const cards = fees.map(f => `<div class="feecard">
        <div class="feecard-h"><div><b>${esc(f.name)}</b><span class="sub">${fmt.date(f.createdAt || Date.now())}${f.note ? ' · ' + esc(f.note) : ''}</span></div>
          <div class="r"><b>${fmt.vnd(f.amount)}</b>
            <div>${ui.feDel === f.id
              ? `<button class="btn btn-danger btn-xs" type="button" data-act="fe-del-yes" data-id="${esc(f.id)}">Xóa</button> <button class="link-btn" type="button" data-act="fe-del-no">Thôi</button>`
              : f.linked === 'dua' ? '<span class="sub">Tự cập nhật từ chuyến CPN bên Tiệm Dứa. Sửa, xóa ở web Dứa.</span>'
              : `<button class="btn btn-quiet btn-xs" type="button" data-act="fe-edit" data-id="${esc(f.id)}">Sửa</button> <button class="link-btn" type="button" data-act="fe-del-ask" data-id="${esc(f.id)}">Xóa</button>`}</div></div></div>
        <div class="tbl-wrap tbl-scroll">${shareRows(db, f, true)}</div></div>`).join('');
    return `<section class="panel" style="margin-top:20px"><div class="panel-h"><h2>Phụ phí chia theo cân nặng</h2><span class="muted">${fees.length ? fees.length + ' khoản · ' + fmt.vnd(total) : 'Ship nội địa, phí chung của cả lô'}</span></div>
      <p class="muted" style="margin-bottom:12px">Tiền CPN từ kho VN về nhà: nhập tổng tiền, chọn các đơn in đi chung. Nếu chạy gộp với hàng Tiệm Dứa thì điền tổng cân cả lô, web chỉ tính phần Pinya theo % cân.</p>
      ${ui.feEdit ? feeForm(db) : '<div class="actions" style="margin-top:0;margin-bottom:12px"><button class="btn btn-cta btn-sm" type="button" data-act="fe-new">Thêm phụ phí</button></div>'}
      ${cards || (ui.feEdit ? '' : '<p class="muted">Chưa có khoản phụ phí nào.</p>')}
    </section>`;
  }

  // Khung "Đơn in" trong trang chi tiết đơn khách
  function jobPanel(db, o) {
    const j = P.jobForOrder(db, o.id);
    if (j) {
      const st = P.jobStatus(j);
      const mine = (j.lines || []).filter(l => l.orderId === o.id);
      return `<section class="panel"><div class="panel-h"><h2>Đơn in ${esc(j.code || '')}</h2><span class="pill ${st.cls}">${esc(st.label)}</span></div>
        <table class="items"><tbody>${mine.map(l => { const c = P.lineCost(l, j.rate); return `<tr><td><span class="it-name">${esc(l.productName)}</span><small>${fmt.num(l.qty)} sp × ¥${fmt.num(l.cny)}</small></td><td class="r"><b>${fmt.vnd(c.totalVnd)}</b></td></tr>`; }).join('')}</tbody></table>
        <dl class="kv" style="margin-top:10px"><dt>Mã vận đơn</dt><dd>${j.mvd ? esc(j.mvd) : '<span class="muted">Chưa có</span>'}</dd>${+j.kg > 0 ? `<dt>Cân nặng</dt><dd>${fmt.num(j.kg)} kg</dd>` : ''}${(sq => sq && sq.ok ? `<dt>Ship TQ–VN</dt><dd>${fmt.vnd(sq.cost)} <span class="muted">(${fmt.num(j.kg)} kg × ${fmt.vnd(sq.rate)}${+j.lotKg > +j.kg ? ', giá theo lô ' + fmt.num(j.lotKg) + ' kg' : ''}${sq.usedMin ? ', áp phí tối thiểu' : ''})</span></dd>` : (st.key === 'da_ve' ? '<dt>Ship TQ–VN</dt><dd class="warn-t">Chưa tính: nhập cân và chọn kho trong đơn in</dd>' : ''))(P.jobShip(db, j))}${P.feesOfJob(db, j.id).map(x => `<dt>${esc(x.fee.name)}</dt><dd>${fmt.vnd(x.amount)} <span class="muted">(${fmt.num(Math.round(x.pct * 10) / 10)}% cân)</span></dd>`).join('')}</dl>
        <div class="actions">${st.key !== 'da_ve' ? `<button class="btn btn-ghost btn-sm" type="button" data-act="j-in" data-id="${esc(j.id)}">Đã nhập kho</button>` : ''}<button class="btn btn-quiet btn-sm" type="button" data-act="j-edit-go" data-id="${esc(j.id)}">Mở đơn in</button></div></section>`;
    }
    if (!P.printable(db, o)) return '';
    return `<section class="panel${P.needsPrint(db, o) ? ' lead' : ''}"><div class="panel-h"><h2>Đơn in</h2><span class="pill ${P.needsPrint(db, o) ? 'act' : ''}">Chưa đặt in</span></div>
      <p class="muted">${o.status === 'cho_coc' ? 'Khách chưa thanh toán. Vẫn có thể đặt in trước nếu cần.' : 'Đơn đã thanh toán, đặt xưởng in để bắt đầu sản xuất.'}</p>
      <div class="actions"><button class="btn btn-cta btn-sm" type="button" data-act="j-from-order">Tạo đơn in cho đơn này</button></div></section>`;
  }

  // ==== Logistics: kho trung chuyển TQ–VN ====
  function newRate(from) { return { id: P.uid('r'), from: from == null ? '' : from, to: '', price: '' }; }

  function prepareLogistic(db) {
    if (!ui.lEdit) { ui.lDraft = null; return; }
    if (ui.lDraft && ui.lDraft._key === ui.lEdit) return;
    const w = ui.lEdit === 'new' ? null : (db.logistics || []).find(x => x.id === ui.lEdit);
    ui.lDraft = w ? JSON.parse(JSON.stringify(w)) : { id: P.uid('lg'), name: '', route: '', method: 'bo', days: '', cnAddress: '', vnAddress: '', contact: '', minCharge: '', note: '', rates: [newRate(0)] };
    ui.lDraft._key = ui.lEdit;
  }

  function logisticForm() {
    const w = ui.lDraft;
    const b = 'data-lbind="1" data-nokeep="1"';
    const fld = (id, label, k, ph, full) =>
      `<div class="field${full ? ' full' : ''}"><label for="${id}">${label}</label><input id="${id}" ${b} data-k="${k}" value="${esc(w[k])}" autocomplete="off" placeholder="${esc(ph || '')}"></div>`;
    const rows = w.rates.map((r, i) => `<div class="vrow lrow">
        <div class="field"><label for="lr-from-${r.id}">Từ</label><div class="unit"><input id="lr-from-${r.id}" ${b} data-r="${r.id}" data-k="from" value="${esc(r.from === '' ? '' : fmt.num(r.from))}" inputmode="decimal" autocomplete="off" placeholder="0"><span>kg</span></div></div>
        <div class="field"><label for="lr-to-${r.id}">Đến</label><div class="unit"><input id="lr-to-${r.id}" ${b} data-r="${r.id}" data-k="to" value="${esc(r.to === '' ? '' : fmt.num(r.to))}" inputmode="decimal" autocomplete="off" placeholder="trở lên"><span>kg</span></div></div>
        <div class="field"><label for="lr-price-${r.id}">Giá</label><div class="unit"><input id="lr-price-${r.id}" ${b} data-r="${r.id}" data-k="price" value="${esc(r.price === '' ? '' : fmt.num(r.price))}" inputmode="numeric" autocomplete="off" placeholder="0"><span>₫/kg</span></div></div>
        <button class="icon-btn" type="button" data-act="lr-rm" data-id="${r.id}" aria-label="Xóa mức giá ${i + 1}"${w.rates.length < 2 ? ' disabled' : ''}>×</button>
      </div>`).join('');
    return `<form id="l-form" class="panel" novalidate style="margin-bottom:20px">
      <div class="panel-h"><h2>${ui.lEdit === 'new' ? 'Thêm kho trung chuyển' : 'Sửa ' + esc(w.name)}</h2></div>
      <div class="form-grid three">
        <div class="field"><label for="lf-name">Tên kho <span class="req" aria-hidden="true">*</span></label><input id="lf-name" ${b} data-k="name" value="${esc(w.name)}" autocomplete="off" placeholder="VD: Kho Bằng Tường" aria-describedby="err-lf-name"><p class="err" id="err-lf-name"></p></div>
        ${fld('lf-route', 'Tuyến', 'route', 'VD: Quảng Châu → Hà Nội')}
        <div class="field"><label for="lf-method">Hình thức</label><select id="lf-method" ${b} data-k="method">${Object.keys(SHIP_METHODS).map(k => `<option value="${k}"${w.method === k ? ' selected' : ''}>${SHIP_METHODS[k].name}</option>`).join('')}</select></div>
        ${fld('lf-days', 'Thời gian', 'days', 'VD: 4–6 ngày')}
        ${fld('lf-contact', 'Liên hệ kho', 'contact', 'Zalo, WeChat, số điện thoại')}
        <div class="field"><label for="lf-min">Phí tối thiểu mỗi lô</label><div class="unit"><input id="lf-min" ${b} data-k="minCharge" value="${esc(w.minCharge === '' ? '' : fmt.num(w.minCharge))}" inputmode="numeric" autocomplete="off" placeholder="0"><span>₫</span></div></div>
        ${fld('lf-cn', 'Địa chỉ kho bên Trung Quốc', 'cnAddress', 'Địa chỉ để xưởng gửi hàng tới', true)}
        ${fld('lf-vn', 'Kho bên Việt Nam', 'vnAddress', 'VD: Kho Long Biên, Hà Nội', true)}
        <div class="field full"><label for="lf-note">Ghi chú</label><textarea id="lf-note" ${b} data-k="note" rows="2" placeholder="Cách quy đổi hàng cồng kềnh, phụ phí đóng gỗ…">${esc(w.note)}</textarea></div>
      </div>
      <h3 class="sec-title">Bảng giá cân</h3>
      <p class="hint" style="margin-bottom:10px">Mỗi dòng là một mức cân. Ô “Đến” để trống nghĩa là từ mức đó trở lên.</p>
      <div class="vrows">${rows}</div>
      <p class="err" id="err-lf-rates" style="margin-top:8px"></p>
      <div class="actions" style="margin-top:10px"><button class="btn btn-quiet btn-sm" type="button" data-act="lr-add">+ Thêm mức cân</button></div>
      <div class="actions"><button class="btn btn-cta btn-sm" type="submit">${ui.lEdit === 'new' ? 'Thêm kho' : 'Lưu kho'}</button><button class="link-btn" type="button" data-act="l-cancel">Thôi</button></div>
    </form>`;
  }

  function quoteRows(db) {
    const kg = P.parseNum(ui.lKg);
    if (!(kg > 0)) return '<p class="muted">Nhập số kg để so giá giữa các kho.</p>';
    const list = (db.logistics || []).map(w => ({ w, q: P.shipQuote(w, kg) }));
    const ok = list.filter(x => x.q && x.q.ok).sort((a, b) => a.q.cost - b.q.cost);
    const bad = list.filter(x => !x.q || !x.q.ok);
    if (!list.length) return '<p class="muted">Chưa có kho nào.</p>';
    return `<table class="items"><tbody>${ok.map((x, i) => `<tr><td><span class="it-name">${esc(x.w.name)}</span>${i === 0 && ok.length > 1 ? ' <span class="pill ok">Rẻ nhất</span>' : ''}<small>${esc(x.w.route || '')}${x.w.days ? ' · ' + esc(x.w.days) : ''}</small></td>
        <td class="r">${fmt.num(kg)} kg × ${fmt.vnd(x.q.rate)}${x.q.usedMin ? '<small>áp phí tối thiểu</small>' : ''}</td><td class="r"><b>${fmt.vnd(x.q.cost)}</b></td></tr>`).join('')}
      ${bad.map(x => `<tr><td><span class="it-name">${esc(x.w.name)}</span></td><td colspan="2" class="r muted">Bảng giá chưa có mức cho ${fmt.num(kg)} kg</td></tr>`).join('')}</tbody></table>`;
  }

  function viewLogistics(db) {
    const ws = db.logistics || [];
    const cards = ws.map(w => `<article class="panel fcard">
        <div class="fcard-top"><div><h3>${esc(w.name)}</h3><p class="muted" style="font-size:.9rem">${esc(w.route || '')}${w.route ? ' · ' : ''}${esc((SHIP_METHODS[w.method] || SHIP_METHODS.bo).name)}${w.days ? ' · ' + esc(w.days) : ''}</p></div>
          ${w.demo ? '<span class="tag-demo">Mẫu</span>' : ''}</div>
        <table class="items"><tbody>${(w.rates || []).slice().sort((a, b) => (+a.from || 0) - (+b.from || 0)).map(r =>
          `<tr><td>${esc(P.rateLabel(r))}</td><td class="r"><b>${fmt.vnd(r.price)}</b>/kg</td></tr>`).join('')}
          ${+w.minCharge ? `<tr><td class="muted">Phí tối thiểu</td><td class="r">${fmt.vnd(w.minCharge)}</td></tr>` : ''}</tbody></table>
        <dl>
          ${w.cnAddress ? `<dt>Kho TQ</dt><dd><span id="cn-${esc(w.id)}">${esc(w.cnAddress)}</span> <button class="copy-mini" type="button" data-copy-value="${esc(w.cnAddress)}" data-copy-target="cn-${esc(w.id)}">Sao chép</button></dd>` : ''}
          ${w.vnAddress ? `<dt>Kho VN</dt><dd>${esc(w.vnAddress)}</dd>` : ''}
          ${w.contact ? `<dt>Liên hệ</dt><dd>${esc(w.contact)}</dd>` : ''}
        </dl>
        ${w.note ? `<p class="muted" style="font-size:.9rem">${esc(w.note)}</p>` : ''}
        ${ui.lDel === w.id
          ? `<div class="confirm" style="margin-top:0"><p>Xóa kho ${esc(w.name)}?</p><div class="actions" style="margin-top:0">
              <button class="btn btn-danger btn-sm" type="button" data-act="l-del-yes" data-id="${esc(w.id)}">Xóa kho</button><button class="btn btn-quiet btn-sm" type="button" data-act="l-del-no">Không</button></div></div>`
          : `<div class="actions" style="margin-top:0"><button class="btn btn-quiet btn-xs" type="button" data-act="l-edit" data-id="${esc(w.id)}">Sửa</button>
              <button class="btn btn-danger btn-xs" type="button" data-act="l-del-ask" data-id="${esc(w.id)}">Xóa</button></div>`}
      </article>`).join('');
    return `<div class="page-head"><div><h1>Logistics</h1><p>${ws.length} kho trung chuyển Trung Quốc – Việt Nam · chỉ shop thấy</p></div>
        ${ui.lEdit ? '' : '<button class="btn btn-cta btn-sm" type="button" data-act="l-new">Thêm kho</button>'}</div>
      ${ui.lEdit ? logisticForm() : ''}
      <section class="panel" style="margin-bottom:20px"><div class="panel-h"><h2>Tính thử phí cân</h2></div>
        <div class="field" style="max-width:260px"><label for="lg-kg">Cân nặng lô hàng</label><div class="unit"><input id="lg-kg" data-nokeep="1" inputmode="decimal" autocomplete="off" value="${esc(ui.lKg)}" placeholder="VD: 25"><span>kg</span></div></div>
        <div id="lg-out" style="margin-top:12px" aria-live="polite">${quoteRows(db)}</div>
      </section>
      ${ws.length ? `<div class="fgrid">${cards}</div>` : '<div class="panel empty"><h3>Chưa có kho nào</h3><p>Thêm kho trung chuyển và bảng giá cân để tính phí ship cho từng đơn.</p></div>'}`;
  }

  // ==== Giao diện: avatar, màu, font, cỡ chữ, mục hiển thị trên web ====
  function prepareLook(db) {
    if (!ui.look) ui.look = P.normLook(db.settings.look);
  }

  function viewLook(db) {
    const l = ui.look;
    const initial = esc((db.settings.adminName || 'P').trim().charAt(0).toUpperCase());
    const avatar = l.avatar ? `<img src="${esc(l.avatar)}" alt="">` : initial;
    const swatches = Object.keys(P.THEMES).map(k => `<button class="swatch" type="button" data-act="lk-theme" data-v="${k}" aria-pressed="${l.theme === k}" style="--dot:${P.THEMES[k].dot}"><i></i>${esc(P.THEMES[k].name)}</button>`).join('');
    const accents = Object.keys(P.ACCENTS).map(k => `<button class="swatch" type="button" data-act="lk-accent" data-v="${k}" aria-pressed="${l.accent === k}" style="--dot:${P.ACCENTS[k].dot}"><i></i>${esc(P.ACCENTS[k].name)}</button>`).join('');
    const seg = (act, items, cur) => `<div class="seg" role="group">${Object.keys(items).map(k => `<button type="button" data-act="${act}" data-v="${k}" aria-pressed="${cur === k}">${esc(items[k])}</button>`).join('')}</div>`;
    const showBox = (k, label) => `<label class="check"><input type="checkbox" data-nokeep="1" data-lshow="${k}"${l.show[k] !== false ? ' checked' : ''}>${esc(label)}</label>`;
    const catBox = c => `<label class="check"><input type="checkbox" data-nokeep="1" data-lcat="${esc(c.id)}"${l.hiddenCats.includes(c.id) ? '' : ' checked'}>${esc(c.name)}</label>`;
    const fonts = Object.keys(P.FONTS).map(k => `<option value="${k}"${l.font === k ? ' selected' : ''}>${esc(P.FONTS[k].name)}</option>`).join('');
    return `${settingsTabs('look')}<div class="page-head"><div><h1>Giao diện</h1><p>Chỉnh màu, font, cỡ chữ và các mục hiện trên web. Trang này xem thử ngay, bấm Lưu mới áp dụng cho khách.</p></div>
        <a class="btn btn-ghost btn-sm" href="index.html" target="_blank" rel="noopener">Xem cửa hàng</a></div>
      <form id="look-form" class="panel" novalidate>
        <h2 class="sec-title">Ảnh đại diện</h2>
        <div class="look-avatar"><span class="avatar big" aria-hidden="true">${avatar}</span>
          <div><p class="hint" style="margin-bottom:8px">Hiện làm logo ở thanh ngang, chân trang, trang chủ, biểu tượng thẻ trình duyệt và góc trang quản trị. Nên dùng ảnh vuông.</p>
            <div class="actions" style="margin-top:0">
              <input id="look-avatar" type="file" accept="image/*" class="sr-only file-in" data-nokeep="1">
              <label class="btn btn-quiet btn-sm" for="look-avatar">${l.avatar ? 'Đổi ảnh' : 'Chọn ảnh'}</label>
              ${l.avatar ? '<button class="link-btn" type="button" data-act="lk-avatar-rm">Bỏ ảnh</button>' : ''}</div></div></div>
        <h2 class="sec-title">Màu chủ đạo</h2>
        <div class="swatches" role="group" aria-label="Màu chủ đạo">${swatches}</div>
        <h2 class="sec-title">Màu nhấn</h2>
        <p class="hint" style="margin-bottom:8px">Màu thứ hai: số trên giỏ hàng, nút "+" trên thẻ sản phẩm, dải Nổi bật tuần này, nhãn số lượng tối thiểu.</p>
        <div class="swatches" role="group" aria-label="Màu nhấn">${accents}</div>
        <h2 class="sec-title">Sáng hay tối</h2>
        ${seg('lk-mode', P.MODES, l.mode)}
        <h2 class="sec-title">Font chữ</h2>
        <div class="field" style="max-width:420px"><label class="sr-only" for="look-font">Font chữ</label><select id="look-font" data-nokeep="1">${fonts}</select></div>
        <p class="look-sample">Pinya Printing · In ấn tại xưởng, giao tận tay. Bảng chữ: ÀÁẠẢÃ Ơ Ư Đ 0123456789</p>
        <h2 class="sec-title">Cỡ chữ</h2>
        ${seg('lk-size', P.SIZE_NAMES, l.size)}
        <h2 class="sec-title">Mục hiển thị trên web</h2>
        ${P.SHOW_KEYS.map(([group, items]) => `<fieldset class="look-group"><legend>${esc(group)}</legend><div class="checks">${items.map(([k, label]) => showBox(k, label)).join('')}</div></fieldset>`).join('')}
        <fieldset class="look-group"><legend>Danh mục hiện trên web</legend>
          ${db.categories.length ? `<div class="checks">${db.categories.map(catBox).join('')}</div><p class="hint" style="margin-top:6px">Bỏ tích thì danh mục ẩn khỏi thanh ngang, trang chủ, chân trang và khách không mở được trang danh mục đó.</p>` : '<p class="muted">Chưa có danh mục.</p>'}</fieldset>
        <div class="actions"><button class="btn btn-cta" type="submit">Lưu giao diện</button>
          <button class="link-btn" type="button" data-act="lk-reset">Về mặc định</button>
          <button class="link-btn" type="button" data-act="lk-undo">Hoàn tác thay đổi</button></div>
      </form>`;
  }

  // ==== Phân loại: thư viện các nhóm dùng chung cho mọi sản phẩm ====
  const ICON_EDIT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';

  function viewLibrary(db) {
    const libs = db.variantLib || [];
    const usedBy = id => db.products.filter(p => (p.groups || []).some(g => g.libId === id)).length;
    const boxes = libs.map(g => {
      const head = ui.libEdit === g.id
        ? `<form class="lib-rename" data-librename="${esc(g.id)}" novalidate><label class="sr-only" for="lib-name-${esc(g.id)}">Tên nhóm</label><input id="lib-name-${esc(g.id)}" data-nokeep="1" value="${esc(g.name)}" autocomplete="off"><button class="btn btn-cta btn-xs" type="submit">Lưu</button><button class="link-btn" type="button" data-act="lib-edit-no">Thôi</button></form>`
        : `<h2>${esc(g.name)}</h2><span class="lib-tools"><button class="icon-btn" type="button" data-act="lib-edit" data-id="${esc(g.id)}" aria-label="Đổi tên nhóm ${esc(g.name)}">${ICON_EDIT}</button><button class="icon-btn" type="button" data-act="lib-del-ask" data-id="${esc(g.id)}" aria-label="Xóa nhóm ${esc(g.name)}">${ICON_TRASH}</button></span>`;
      const confirm = ui.libDel === g.id
        ? `<div class="confirm"><p>Xóa nhóm “${esc(g.name)}”? ${usedBy(g.id) ? usedBy(g.id) + ' sản phẩm đang dùng vẫn giữ các giá trị đã chọn.' : ''}</p><div class="actions" style="margin-top:0"><button class="btn btn-danger btn-sm" type="button" data-act="lib-del-yes" data-id="${esc(g.id)}">Xóa nhóm</button><button class="btn btn-quiet btn-sm" type="button" data-act="lib-del-no">Không</button></div></div>` : '';
      return `<section class="panel libbox">
        <div class="lib-h">${head}</div>${confirm}
        <div class="gchips">${g.values.map((v, i) => `<span class="gchip tag"><span class="vchip-s">${esc(v)}</span><button class="gchip-x" type="button" data-act="lib-val-rm" data-id="${esc(g.id)}" data-i="${i}" aria-label="Xóa giá trị ${esc(v)}">×</button></span>`).join('') || '<span class="muted">Chưa có giá trị nào.</span>'}</div>
        <form class="g-addval" data-libform="${esc(g.id)}" novalidate><input data-nokeep="1" id="lib-val-${esc(g.id)}" placeholder="Thêm lựa chọn cho ${esc(g.name)}…" autocomplete="off" aria-label="Thêm lựa chọn cho ${esc(g.name)}"><button class="btn btn-quiet btn-sm" type="submit">Thêm</button></form>
      </section>`;
    }).join('');
    return `${manageTabs('library')}<div class="page-head"><div><h1>Phân loại</h1><p>Nhóm dùng chung như Chất liệu, Màu, Số lượng. Khi tạo sản phẩm bạn chọn nhóm từ đây. Gõ nhiều lựa chọn cách nhau bằng dấu phẩy để thêm một lần.</p></div></div>
      <form id="lib-new-form" class="lib-new" novalidate><label class="sr-only" for="lib-new-name">Tên nhóm phân loại mới</label>
        <input id="lib-new-name" data-nokeep="1" placeholder="Tên nhóm phân loại mới, VD: Màu, Size, Chất liệu…" autocomplete="off"><button class="btn btn-cta btn-sm" type="submit">+ Thêm nhóm</button></form>
      <p class="err" id="err-lib-new-name"></p>
      ${boxes ? `<div class="lib-grid">${boxes}</div>` : '<div class="panel empty"><h3>Chưa có nhóm nào</h3><p>Thêm nhóm đầu tiên ở trên.</p></div>'}
      <p class="hint" style="margin-top:14px">Nhóm gõ tay ngay trong từng sản phẩm thì không vào đây. Xóa một lựa chọn hoặc cả nhóm ở đây không làm mất lựa chọn sản phẩm đã chọn.</p>`;
  }

  // ==== Cài đặt: Cửa hàng · Giao diện ====
  function settingsTabs() { return ''; }
  function settingsTabsOld(view) {
    const tabs = [['settings', '#cai-dat', 'Cửa hàng'], ['look', '#giao-dien', 'Giao diện']];
    return `<nav class="subtabs" aria-label="Cài đặt">${tabs.map(([v, href, label]) => `<a href="${href}"${v === view ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
  }

  // ==== Cài đặt ====
  function viewSettings(db) {
    const s = db.settings;
    const f = (id, label, value, extra, full) =>
      `<div class="field${full ? ' full' : ''}"><label for="${id}">${label}</label><input id="${id}" value="${esc(value)}" autocomplete="off"${extra || ''} aria-describedby="err-${id}"><p class="err" id="err-${id}"></p></div>`;
    const demoCount = db.products.filter(p => p.demo).length + db.orders.filter(o => o.demo).length;
    const ask = ui.dataAsk;
    return `${settingsTabs('settings')}<div class="page-head"><div><h1>Cài đặt</h1><p>Thông tin cửa hàng hiện ở trang Giới thiệu, Liên hệ và chân trang.</p></div>
        <a class="btn btn-ghost btn-sm" href="index.html">Xem cửa hàng</a></div>
      <form id="s-form" class="panel" novalidate>
        <h2 class="sec-title">Cửa hàng</h2>
        <div class="form-grid">
          ${f('s-name', 'Tên shop', s.shopName)}
          ${f('s-tagline', 'Khẩu hiệu dưới tên shop', s.tagline, ' placeholder="VD: In ấn tại xưởng, giao tận tay"')}
          <div class="field full"><label for="s-about">Mô tả shop</label><textarea id="s-about" rows="5">${esc(s.about)}</textarea><p class="hint">Hiện ở trang Giới thiệu. Xuống dòng để tách đoạn.</p></div>
        </div>
        <h2 class="sec-title">Liên hệ</h2>
        <div class="form-grid">
          ${f('s-zalo', 'Zalo, điện thoại', fmt.phone(s.zalo), ' type="tel" inputmode="tel"')}
          ${f('s-shopmail', 'Email', s.email, ' type="email"')}
          ${f('s-hours', 'Giờ làm việc', s.hours)}
          ${f('s-address', 'Địa chỉ', s.address, ' placeholder="Bỏ trống nếu không muốn hiện"')}
          ${f('s-fb', 'Facebook', s.facebook, ' type="url" placeholder="facebook.com/tenshop"')}
          ${f('s-ig', 'Instagram', s.instagram, ' type="url" placeholder="instagram.com/tenshop"')}
        </div>
        <h2 class="sec-title">Cách bán</h2>
        <label class="check" style="margin-bottom:12px"><input type="checkbox" id="s-catalog"${P.isCatalog(db) ? ' checked' : ''}>Chế độ catalogue: khách chỉ xem giá, mẫu và nhắn shop để đặt (ẩn giỏ hàng, thanh toán)</label>
        <div class="form-grid">
          <div class="field"><label for="s-rate">Tỉ giá cho xưởng doll</label><div class="unit"><input id="s-rate" inputmode="numeric" value="${esc(fmt.num(P.cnyRate(db)))}" autocomplete="off" aria-describedby="err-s-rate"><span>₫/¥</span></div><p class="err" id="err-s-rate"></p></div>
          <div class="field"><label for="s-dfee">Tiền công cộng vào giá doll</label><div class="unit"><input id="s-dfee" inputmode="numeric" value="${esc(fmt.num(+s.dollFee || 0))}" autocomplete="off"><span>₫</span></div><p class="hint">Cộng vào mỗi dòng giá tư sinh / phí mẫu, không cộng vào phụ phí.</p></div>
        </div>
        <h2 class="sec-title">Thanh toán · khách chọn trả 100% hoặc đặt cọc</h2>
        <div class="form-grid three">
          <div class="field"><label for="s-th">Mốc giá trị đơn</label><div class="unit"><input id="s-th" inputmode="numeric" value="${esc(fmt.num(s.payThreshold))}" autocomplete="off" aria-describedby="err-s-th"><span>₫</span></div><p class="err" id="err-s-th"></p></div>
          <div class="field"><label for="s-dlow">Cọc đơn dưới mốc</label><div class="unit"><input id="s-dlow" inputmode="numeric" value="${esc(s.depositLow)}" autocomplete="off" aria-describedby="err-s-dlow"><span>%</span></div><p class="err" id="err-s-dlow"></p></div>
          <div class="field"><label for="s-dhigh">Cọc đơn từ mốc trở lên</label><div class="unit"><input id="s-dhigh" inputmode="numeric" value="${esc(s.depositHigh)}" autocomplete="off" aria-describedby="err-s-dhigh"><span>%</span></div><p class="err" id="err-s-dhigh"></p></div>
        </div>
        <p class="hint" style="margin-top:8px">Hiện tại: đơn dưới ${esc(fmt.short(s.payThreshold))} trả 100% hoặc cọc ${s.depositLow}%; đơn từ ${esc(fmt.short(s.payThreshold))} trả 100% hoặc cọc ${s.depositHigh}%.</p>
        <h2 class="sec-title">Tài khoản nhận tiền</h2>
        <div class="form-grid three">
          ${f('s-bank', 'Ngân hàng', s.bankName, ' list="bank-list" autocomplete="off" placeholder="Gõ để chọn, VD: Vietcombank"')}
          <datalist id="bank-list">${P.BANKS.map(b => `<option value="${esc(b[0])}">${esc(b[2])}</option>`).join('')}</datalist>
          ${f('s-acc', 'Số tài khoản', s.bankNumber, ' inputmode="numeric"')}
          ${f('s-holder', 'Chủ tài khoản', s.bankHolder)}
        </div>
        ${(() => {
          const qr = P.vietQr(s, 0, 'PP-THU');
          return qr ? `<div class="qr-prev"><img src="${esc(qr)}" alt="Mã QR thử của tài khoản đang lưu" width="120" height="120" onerror="this.parentNode.innerHTML='<p class=hint>Chưa tải được mã QR thử. Kiểm tra lại ngân hàng và số tài khoản.</p>'"><p class="hint">Mã QR chuyển khoản (VietQR) hiện cho khách ở trang đặt xong và trang đơn, có sẵn số tiền và nội dung là mã đơn. Đây là mã thử theo thông tin đang lưu: quét bằng app ngân hàng để kiểm tra đúng tên tài khoản.</p></div>`
            : `<p class="hint" style="margin-top:10px">Chọn ngân hàng trong danh sách gợi ý và nhập số tài khoản để khách có mã QR chuyển khoản.</p>`;
        })()}
        <h2 class="sec-title">Quản trị</h2>
        <div class="form-grid">${f('s-admin', 'Tên hiển thị khi nhắn khách', s.adminName)}${P.isCloud ? '' : f('s-email', 'Email đăng nhập', s.adminEmail, ' type="email"')}</div>
        <div class="actions"><button class="btn btn-cta" type="submit">Lưu cài đặt</button></div>
      </form>
      ${P.isCloud ? `<section class="panel" style="margin-top:20px"><div class="panel-h"><h2>Dữ liệu</h2></div>
        <p class="muted">Dữ liệu đang lưu trên máy chủ Cloudflare, mở ở thiết bị nào cũng thấy như nhau.</p></section>` : `<section class="panel" style="margin-top:20px"><div class="panel-h"><h2>Dữ liệu chạy thử</h2></div>
        <p class="muted">${demoCount ? `Đang có ${demoCount} sản phẩm và đơn mẫu để xem thử.` : 'Không còn dữ liệu mẫu.'} Dữ liệu đang lưu trong trình duyệt này.</p>
        ${ask === 'clear' ? `<div class="confirm"><p>Xóa toàn bộ sản phẩm, đơn, khách và xưởng mẫu? Danh mục và cài đặt giữ nguyên.</p><div class="actions" style="margin-top:0">
              <button class="btn btn-danger btn-sm" type="button" data-act="clear-yes">Xóa dữ liệu mẫu</button><button class="btn btn-quiet btn-sm" type="button" data-act="data-no">Không</button></div></div>`
          : ask === 'reset' ? `<div class="confirm"><p>Xóa mọi thay đổi và khôi phục dữ liệu mẫu ban đầu?</p><div class="actions" style="margin-top:0">
              <button class="btn btn-danger btn-sm" type="button" data-act="reset-yes">Khôi phục dữ liệu mẫu</button><button class="btn btn-quiet btn-sm" type="button" data-act="data-no">Không</button></div></div>`
          : `<div class="actions">${demoCount ? '<button class="btn btn-quiet btn-sm" type="button" data-act="clear-ask">Xóa dữ liệu mẫu, bắt đầu bán thật</button>' : ''}
              <button class="link-btn" type="button" data-act="reset-ask">Khôi phục dữ liệu mẫu</button></div>`}
      </section>`}
      <section class="panel" style="margin-top:20px"><div class="panel-h"><h2>Phiên đăng nhập</h2></div>
        <p class="muted">Đang đăng nhập bằng ${esc(P.isCloud ? (P.getSession(ROLE) || {}).email : s.adminEmail)}.</p>
        <div class="actions"><button class="btn btn-quiet btn-sm" type="button" data-act="logout">Đăng xuất</button></div>
      </section>`;
  }

  // ==== Xử lý thao tác ====
  function setErr(id, msg) {
    const box = document.getElementById('err-' + id);
    if (box) box.textContent = msg || '';
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'FIELDSET') el.classList.toggle('invalid', !!msg);
    else el.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function withOrder(fn) {
    const r = route();
    if (r.view !== 'order') return null;
    return P.update(d => { const o = P.findOrder(d, r.id); return o ? fn(d, o) : null; });
  }
  function done(msg) { P.ui.toast(msg); render(); }
  function toTop() { window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); }
  function addImages(files, onDone) {
    if (P.isCloud) P.ui.toast('Đang tải ảnh lên…');
    Promise.all(files.map(f => P.ui.fileToDataUrl(f).then(u => P.uploadImage(u)).catch(e => (e && e.message === 'not-image' ? null : (P.ui.toast(P.errText(e)), null))))).then(list => {
      const ok = list.filter(Boolean);
      if (ok.length < files.length) P.ui.toast('Có file không tải lên được, đã bỏ qua.');
      onDone(ok);
      render();
    });
  }

  app.addEventListener('click', e => {
    const pv = e.target.closest('[data-proof]');
    if (pv && pv.dataset.src) { P.ui.lightbox(pv.dataset.src, 'Ảnh chụp chuyển khoản'); return; }
    const fl = e.target.closest('[data-filter]');
    if (fl) { ui.status = fl.dataset.filter; ui.customer = null; ui.cat = 'all'; ui.q = ''; if (location.hash === '#don-hang') { e.preventDefault(); render(); } return; }

    const row = e.target.closest('tr[data-href]');
    if (row && !e.target.closest('a,button,input,label,td.pick')) { location.hash = row.dataset.href; return; }

    const t = e.target.closest('[data-act],[data-copy-value]');
    if (!t) return;

    if (t.dataset.copyValue != null) {
      const label = t.textContent;
      P.ui.copyText(t.dataset.copyValue, document.getElementById(t.dataset.copyTarget)).then(ok => {
        t.textContent = ok ? 'Đã chép' : 'Nhấn Ctrl + C';
        setTimeout(() => { t.textContent = label; }, 1800);
      });
      return;
    }

    const a = t.dataset.act;
    const db = P.load();
    const i = +t.dataset.i;
    switch (a) {
      case 'drawer': ui.drawer = true; render(); { const x = app.querySelector('.side-x'); if (x) x.focus(); } return;
      case 'drawer-close': ui.drawer = false; render(); { const bg = app.querySelector('.adm-burger'); if (bg) bg.focus(); } return;
      case 'nav-toggle': { const k = t.dataset.k; if (ui.navOpen.has(k)) ui.navOpen.delete(k); else ui.navOpen.add(k); try { localStorage.setItem('pinya-nav', JSON.stringify([...ui.navOpen])); } catch (e) {} render(); return; }
      case 'pass-eye': { const inp = document.getElementById('al-pass'); const on = inp.type === 'password'; inp.type = on ? 'text' : 'password'; t.setAttribute('aria-pressed', String(on)); t.setAttribute('aria-label', on ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'); return; }
      case 'logout':
        if (P.isCloud) { P.auth.signOut().then(() => { lastRoute = ''; history.replaceState(null, '', location.pathname); render(); }); return; }
        P.setSession(ROLE, null); history.replaceState(null, '', location.pathname); render(); return;
      case 'fill-demo':
        document.getElementById('al-email').value = db.settings.adminEmail;
        document.getElementById('al-pass').value = DEMO_PASS;
        return;
      case 'status': ui.status = t.dataset.v; render(); return;
      case 'clear-customer': ui.customer = null; render(); return;
      case 'customer-orders': ui.customer = t.dataset.id; ui.status = 'all'; ui.cat = 'all'; ui.q = ''; go('don-hang'); return;
      // Tạo / sửa đơn
      case 'no-pay': if (ui.no) { ui.no.pay = t.dataset.v; render(); } return;
      case 'no-add': case 'no-add-custom':
        if (!ui.no) return;
        ui.no.items.push(noRow(a === 'no-add-custom')); setErr('no-items', ''); render();
        { const rs = app.querySelectorAll('.no-row'); const f = rs.length && rs[rs.length - 1].querySelector('select,input'); if (f) f.focus(); }
        return;
      case 'no-rm': if (ui.no && ui.no.items.length > 1) { ui.no.items = ui.no.items.filter(r => r.id !== t.dataset.id); render(); } return;
      case 'no-proof-rm': if (ui.no) { ui.no.proof = ''; ui.no.proofPrev = ''; render(); } return;
      case 'no-cancel': { const back = ui.no && ui.no.editId ? 'don-' + ui.no.editId : 'don-hang'; ui.no = null; go(back); return; }
      // Đơn in
      case 'j-new': ui.joq = ''; ui.jEdit = 'new'; ui.jDraft = null; ui.jPre = null; ui.jDel = null; render(); toTop(); return;
      case 'j-edit': ui.jEdit = t.dataset.id; ui.jDraft = null; ui.jDel = null; render(); toTop(); return;
      case 'j-cancel': ui.jEdit = null; ui.jDraft = null; render(); return;
      case 'j-from-np': ui.jPre = [...ui.npPicked]; ui.npPicked = new Set(); render(); toTop(); return;
      case 'np-all': ui.npPicked = new Set(db.orders.filter(o => P.needsPrint(db, o) && orderMatches(o, ui.npq)).map(o => o.id)); render(); return;
      case 'j-from-order': ui.jPre = [route().id]; go('don-in'); return;
      case 'j-edit-go': ui.jOpen = t.dataset.id; go('don-in'); return;
      case 'j-del-ask': ui.jDel = t.dataset.id; render(); return;
      case 'j-del-no': ui.jDel = null; render(); return;
      case 'j-del-yes': P.update(d => P.act.deletePrintJob(d, t.dataset.id)); ui.jDel = null; done('Đã xóa đơn in.'); return;
      // Phụ phí đơn in
      case 'fe-new': ui.feEdit = 'new'; ui.feDraft = null; ui.feDel = null; render(); { const n = document.getElementById('fe-name'); if (n) n.focus(); } return;
      case 'fe-edit': ui.feEdit = t.dataset.id; ui.feDraft = null; ui.feDel = null; render(); { const n = document.getElementById('fe-form'); if (n) n.scrollIntoView({ block: 'center' }); } return;
      case 'fe-cancel': ui.feEdit = null; ui.feDraft = null; render(); return;
      case 'fe-del-ask': ui.feDel = t.dataset.id; render(); return;
      case 'fe-del-no': ui.feDel = null; render(); return;
      case 'fe-del-yes': P.update(d => P.act.deleteJobFee(d, t.dataset.id)); ui.feDel = null; done('Đã xóa khoản phụ phí.'); return;
      // Giao diện
      case 'lk-theme': ui.look.theme = t.dataset.v; render(); return;
      case 'lk-accent': ui.look.accent = t.dataset.v; render(); return;
      case 'lk-mode': ui.look.mode = t.dataset.v; render(); return;
      case 'lk-size': ui.look.size = t.dataset.v; render(); return;
      case 'lk-avatar-rm': ui.look.avatar = ''; render(); return;
      case 'lk-reset': { const keepAvatar = ui.look.avatar; ui.look = Object.assign(P.baseLook(), { avatar: keepAvatar }); render(); return; }
      case 'lk-undo': ui.look = null; render(); P.ui.toast('Đã trả về bản đang lưu.'); return;
      // Lấy ảnh từ link
      case 'imp-toggle': ui.imp.open = !ui.imp.open; render(); { const n = document.getElementById('imp-url'); if (n) n.focus(); } return;
      case 'imp-scan': {
        const m = ui.imp, url = m.url.trim();
        if (!url) { m.err = 'Dán link bài đăng trước.'; m.msg = ''; render(); return; }
        const links = P.imageImport.urlsIn(url);
        if (m.busy) return;
        m.busy = true; m.err = ''; m.msg = ''; m.found = []; m.picked = new Set(); render();
        P.imageImport.scan(url).then(list => {
          m.found = list;
          m.picked = new Set(list.slice(0, IMP_MAX).map((_, i) => i));
          m.msg = list.length ? 'Tìm thấy ' + list.length + ' ảnh. Bỏ tích ảnh không cần rồi bấm lấy (tối đa ' + IMP_MAX + ' ảnh mỗi lần).' : '';
          if (!list.length) m.err = 'Không tìm thấy ảnh nào trong link này. ' + P.imageImport.hint(links);
        }, e => { m.err = P.errText(e) + (/trang|ảnh|link/i.test(P.errText(e)) ? '' : ''); if (links.length) m.msg = P.imageImport.hint(links); }).then(() => { m.busy = false; render(); });
        return;
      }
      case 'imp-all': ui.imp.picked = new Set(ui.imp.found.slice(0, IMP_MAX).map((_, i) => i)); render(); return;
      case 'imp-none': ui.imp.picked = new Set(); render(); return;
      case 'imp-save': {
        const m = ui.imp;
        const urls = m.found.filter((_, i) => m.picked.has(i));
        if (!urls.length || m.busy) return;
        m.busy = true; m.err = ''; render();
        m.msg = 'Đang lấy 0/' + urls.length + ' ảnh…';
        P.imageImport.save(urls, P.imageImport.urlsIn(m.url)[0] || '', (n, total) => { m.msg = 'Đang lấy ' + n + '/' + total + ' ảnh…'; const h = document.querySelector('.imp .hint'); if (h) h.textContent = m.msg; }).then(r => {
          if (r.saved.length) {
            ui.prod.images = ui.prod.images.concat(r.saved);
            m.found = []; m.picked = new Set(); m.url = '';
            m.msg = 'Đã thêm ' + r.saved.length + ' ảnh vào sản phẩm.' + (r.failed ? ' ' + r.failed + ' ảnh không lấy được' + (r.lastError ? ' (' + r.lastError + ')' : '') + '.' : '') + ' Nhớ bấm Lưu thay đổi.';
          } else m.err = 'Không lấy được ảnh nào' + (r.lastError ? ': ' + r.lastError : '.');
        }, e => { m.err = P.errText(e); }).then(() => { m.busy = false; render(); });
        return;
      }
      // Nhóm phân loại và SKU
      case 'g-custom': ui.gCustom = ''; render(); { const n = document.getElementById('g-custom-name'); if (n) n.focus(); } return;
      case 'g-custom-no': ui.gCustom = null; render(); return;
      case 'g-custom-ok': addCustomGroup(); return;
      case 'g-toggle': {
        const g = ui.prod.groups[+t.dataset.g]; if (!g) return;
        const o = P.groupOptions(db, g)[i]; if (o == null) return;
        g.values = g.values.includes(o) ? g.values.filter(v => v !== o) : g.values.concat(o);
        sortValues(db, g); syncSkus(); render(); return;
      }
      case 'g-all': { const g = ui.prod.groups[+t.dataset.g]; if (g) { g.values = P.groupOptions(db, g).slice(); syncSkus(); render(); } return; }
      case 'g-none': { const g = ui.prod.groups[+t.dataset.g]; if (g) { g.values = []; syncSkus(); render(); } return; }
      case 'g-del': {
        ui.prod.groups.splice(+t.dataset.g, 1);
        if (!ui.prod.groups.length) { ui.prod.skus = []; ui.prod.variants = ui.prod._flat && ui.prod._flat.length ? ui.prod._flat : [newVariant()]; } else syncSkus();
        render(); return;
      }
      case 'g-opt-add': addCustomValue(+t.dataset.g); return;
      case 'g-opt-rm': {
        const g = ui.prod.groups[+t.dataset.g]; if (!g) return;
        const o = P.groupOptions(db, g)[i];
        g.options = (g.options || []).filter(v => v !== o); g.values = g.values.filter(v => v !== o);
        syncSkus(); render(); return;
      }
      case 'sku-row': case 'sku-col': {
        const p = ui.prod, ri = +t.dataset.r, v = t.dataset.v, pos = a === 'sku-row' ? 0 : 1;
        const rc = restCombos(p)[ri] || [];
        const rk = P.skuKey(rc);
        const hit = p.skus.filter(x => x.opts[pos] === v && P.skuKey(x.opts.slice(2)) === rk);
        const allOn = hit.length && hit.every(x => x.on);
        hit.forEach(x => { x.on = !allOn; });
        render(); return;
      }
      case 'sku-fill-empty': case 'sku-fill-all': {
        const price = P.parseNum((document.getElementById('sku-bulk') || {}).value);
        if (!(price >= 0)) { P.ui.toast('Nhập giá chung trước, ví dụ 90.000.'); return; }
        ui.prod.skus.forEach(x => { if (x.on && (a === 'sku-fill-all' || x.price === '')) x.price = Math.round(price); });
        render(); return;
      }
      // Thư viện phân loại
      case 'lib-edit': ui.libEdit = t.dataset.id; ui.libDel = null; render(); { const n = document.getElementById('lib-name-' + t.dataset.id); if (n) { n.focus(); n.select(); } } return;
      case 'lib-edit-no': ui.libEdit = null; render(); return;
      case 'lib-del-ask': ui.libDel = t.dataset.id; ui.libEdit = null; render(); return;
      case 'lib-del-no': ui.libDel = null; render(); return;
      case 'lib-del-yes': P.update(d => P.act.deleteVarGroup(d, t.dataset.id)); ui.libDel = null; done('Đã xóa nhóm khỏi thư viện. Sản phẩm đang dùng vẫn giữ nguyên các giá trị đã chọn.'); return;
      case 'lib-val-rm': {
        P.update(d => { const g = P.libGroup(d, t.dataset.id); if (g) g.values.splice(i, 1); });
        render(); return;
      }
      // Thao tác hàng loạt
      case 'bulk-ask': ui.bulkTo = document.getElementById('bulk-status').value; ui.bulkAsk = true; render(); return;
      case 'bulk-no': ui.bulkAsk = false; render(); return;
      case 'bulk-clear': ui.picked = new Set(); ui.bulkAsk = false; render(); return;
      case 'bulk-yes': {
        const ids = [...ui.picked];
        const to = ui.bulkTo;
        const n = P.update(d => ids.reduce((k, id) => { const o = P.findOrder(d, id); return o && bulkApply(d, o, to) ? k + 1 : k; }, 0));
        ui.picked = new Set(); ui.bulkAsk = false;
        done(n ? 'Đã chuyển ' + n + ' đơn sang “' + STATUSES[to].admin + '”.' : 'Các đơn đã ở trạng thái này rồi.');
        return;
      }
      // Logistics
      case 'l-new': ui.lEdit = 'new'; ui.lDraft = null; ui.lDel = null; render(); { const n = document.getElementById('lf-name'); if (n) n.focus(); } return;
      case 'l-edit': ui.lEdit = t.dataset.id; ui.lDraft = null; ui.lDel = null; render(); toTop(); { const n = document.getElementById('lf-name'); if (n) n.focus({ preventScroll: true }); } return;
      case 'l-cancel': ui.lEdit = null; ui.lDraft = null; render(); return;
      case 'lr-add': {
        const last = ui.lDraft.rates[ui.lDraft.rates.length - 1];
        ui.lDraft.rates.push(newRate(last && last.to !== '' ? last.to : ''));
        render(); return;
      }
      case 'lr-rm': if (ui.lDraft.rates.length > 1) { ui.lDraft.rates = ui.lDraft.rates.filter(r => r.id !== t.dataset.id); render(); } return;
      case 'l-del-ask': ui.lDel = t.dataset.id; render(); return;
      case 'l-del-no': ui.lDel = null; render(); return;
      case 'l-del-yes': {
        const w = (db.logistics || []).find(x => x.id === t.dataset.id);
        P.update(d => P.act.deleteLogistic(d, t.dataset.id));
        ui.lDel = null;
        done('Đã xóa ' + (w ? w.name : 'kho') + '.'); return;
      }
      // Đơn hàng
      case 'quick-ok': {
        const id = t.dataset.id;
        P.update(d => { const o = P.findOrder(d, id); if (o && o.status === 'cho_coc') P.act.confirmPayment(d, o); });
        done('Đã xác nhận tiền đơn ' + id + '. Đơn chuyển sang đang in.'); return;
      }
      case 'pay-ok': withOrder((d, o) => P.act.confirmPayment(d, o)); done('Đã xác nhận tiền. Đơn chuyển sang đang in.'); toTop(); return;
      case 'ship-start': {
        const method = document.getElementById('sh-method').value;
        const tracking = document.getElementById('sh-track').value.trim();
        const wh = document.getElementById('sh-wh').value;
        const kg = P.parseNum(document.getElementById('sh-kg').value) || 0;
        const n = withGroup((d, o) => P.act.startShipping(d, o, method, tracking, wh, kg));
        done(grpMsg('Đã chuyển sang vận chuyển.', n)); toTop(); return;
      }
      case 'ship-next': { const n = withGroup((d, o) => P.act.setShipStage(d, o, Math.min(3, (o.shipping ? o.shipping.stage : 0) + 1))); done(grpMsg('Đã cập nhật vị trí hàng.', n)); return; }
      case 'delivered': { const n = withGroup((d, o) => P.act.markDelivered(d, o)); done(grpMsg('Đã đánh dấu giao hàng.', n)); toTop(); return; }
      case 'o-ungroup': withOrder((d, o) => P.act.ungroupOrder(d, o)); done('Đã tách đơn khỏi nhóm.'); return;
      case 'o-merge': {
        const n = P.update(d => P.act.groupOrders(d, [...ui.picked]));
        ui.picked = new Set(); ui.bulkAsk = false;
        done(n ? 'Đã gộp theo dõi ' + n + ' đơn.' : 'Chọn ít nhất 2 đơn để gộp.'); return;
      }
      case 'j-track': runTrack(); return;
      case 'j-track-close': ui.track = { busy: false, res: null, err: '' }; render(); return;
      case 'j-pick-clear': ui.jPicked = new Set(); render(); return;
      case 'j-merge': {
        const sel = document.getElementById('j-merge-mvd');
        const js = (db.printJobs || []).filter(j => ui.jPicked.has(j.id));
        const mvds = [...new Set(js.map(j => String(j.mvd || '').trim()).filter(Boolean))];
        const mvd = sel ? sel.value : mvds.length === 1 ? mvds[0] : null;
        const n = P.update(d => P.act.groupJobs(d, [...ui.jPicked], mvd));
        ui.jPicked = new Set();
        done('Đã gộp theo dõi ' + n + ' đơn in.'); return;
      }
      case 'j-in': {
        const n = P.update(d => P.act.jobArrived(d, t.dataset.id));
        done(n > 1 ? `Đã nhập kho ${n} đơn in trong kiện gộp. Đơn khách chuyển sang Sẵn sàng giao.` : 'Đã nhập kho. Đơn khách chuyển sang Sẵn sàng giao.');
        return;
      }
      case 'j-ungroup': P.update(d => P.act.ungroupJobs(d, t.dataset.g)); done('Đã tách nhóm.'); return;
      case 'balance-ok': withOrder((d, o) => P.act.confirmBalance(d, o)); done('Đơn đã thu đủ.'); return;
      case 'reopen': withOrder((d, o) => P.act.reopen(d, o)); done('Đã mở lại đơn.'); return;
      case 'set-status': {
        const s = document.getElementById('ms-status').value;
        withOrder((d, o) => { if (o.status !== s) P.act.setStatus(d, o, s); });
        done('Đã đổi trạng thái.'); return;
      }
      case 'cancel-ask': ui.confirm = route().id; render(); return;
      case 'cancel-no': ui.confirm = null; render(); return;
      case 'cancel-yes': {
        const reason = (document.getElementById('cx-reason') || {}).value || '';
        withOrder((d, o) => P.act.cancel(d, o, reason.trim(), 'admin'));
        ui.confirm = null; done('Đã hủy đơn.'); return;
      }
      // Sản phẩm
      case 'pcat': ui.pcat = t.dataset.v; render(); return;
      case 'dl-add': { document.querySelectorAll('#prod-form [data-bind]').forEach(bindDraft); const r = { id: P.uid('dr'), name: '', cny: '' }; ui.prod.doll[t.dataset.dl].push(r); render(); const el = document.getElementById('dl-' + t.dataset.dl + '-n-' + r.id); if (el) el.focus(); return; }
      case 'dl-rm': { document.querySelectorAll('#prod-form [data-bind]').forEach(bindDraft); ui.prod.doll[t.dataset.dl] = ui.prod.doll[t.dataset.dl].filter(x => x.id !== t.dataset.id); render(); return; }
      case 'doll-preset': {
        const pre = P.DOLL_PRESETS.find(x => x.key === t.dataset.k);
        if (!pre) return;
        const had = hasDollPage(P.load(), pre);
        let id = '';
        P.update(d => { id = addDollPreset(d, pre); });
        P.ui.toast(had ? 'Đã thêm thẻ xưởng ' + pre.name + ' vào trang Xưởng.' : 'Đã thêm xưởng ' + pre.name + '. Thêm ảnh sample là xong.');
        ui.prod = null; if (had) render(); else go('sp-' + id); return;
      }
      case 'v-add': ui.prod.variants.push(newVariant()); render(); { const v = ui.prod.variants[ui.prod.variants.length - 1]; const el = document.getElementById('pv-name-' + v.id); if (el) el.focus(); } return;
      case 'v-rm': if (ui.prod.variants.length > 1) { ui.prod.variants = ui.prod.variants.filter(v => v.id !== t.dataset.id); render(); } return;
      case 'pimg-rm': ui.prod.images.splice(i, 1); render(); return;
      case 'pimg-move': {
        const j = i + (+t.dataset.d);
        const im = ui.prod.images;
        if (j < 0 || j >= im.length) return;
        [im[i], im[j]] = [im[j], im[i]];
        render();
        const b = app.querySelector(`[data-act="pimg-move"][data-i="${j}"][data-d="${t.dataset.d}"]`) || app.querySelector(`[data-act="pimg-move"][data-i="${j}"]:not([disabled])`);
        if (b) b.focus({ preventScroll: true });
        return;
      }
      case 'pimg-cover': { const im = ui.prod.images; im.unshift(im.splice(i, 1)[0]); render(); P.ui.toast('Đã đặt làm ảnh bìa.'); return; }
      case 'p-del-ask': ui.prodDel = true; render(); return;
      case 'p-del-no': ui.prodDel = false; render(); return;
      case 'p-del-yes': {
        const name = ui.prod.name;
        P.update(d => P.act.deleteProduct(d, ui.prod.id));
        ui.prod = null; ui.prodDel = false;
        P.ui.toast('Đã xóa sản phẩm ' + name + '.');
        go('san-pham'); return;
      }
      // Danh mục
      case 'c-new': ui.cEdit = 'new'; ui.cDel = null; lastRoute = ''; render(); { const n = document.getElementById('cf-name'); if (n) n.focus(); } return;
      case 'c-edit': ui.cEdit = t.dataset.id; ui.cDel = null; lastRoute = ''; render(); toTop(); { const n = document.getElementById('cf-name'); if (n) n.focus({ preventScroll: true }); } return;
      case 'c-cancel': ui.cEdit = null; render(); return;
      case 'c-up': case 'c-down': {
        P.update(d => {
          const k = d.categories.findIndex(c => c.id === t.dataset.id);
          const j = a === 'c-up' ? k - 1 : k + 1;
          if (k < 0 || j < 0 || j >= d.categories.length) return;
          const tmp = d.categories[k]; d.categories[k] = d.categories[j]; d.categories[j] = tmp;
        });
        render(); return;
      }
      case 'c-del-ask': ui.cDel = t.dataset.id; render(); return;
      case 'c-del-no': ui.cDel = null; render(); return;
      case 'c-del-yes': {
        const id = t.dataset.id;
        const c = P.findCategory(db, id);
        if (db.products.some(p => p.catId === id)) { P.ui.toast('Danh mục còn sản phẩm nên chưa xóa được.'); return; }
        P.update(d => P.act.deleteCategory(d, id));
        ui.cDel = null;
        done('Đã xóa danh mục ' + (c ? c.name : '') + '.'); return;
      }
      // Xưởng
      case 'f-new': ui.fEdit = 'new'; lastRoute = ''; render(); { const n = document.getElementById('ff-name'); if (n) n.focus(); } return;
      case 'f-edit': ui.fEdit = t.dataset.id; lastRoute = ''; render(); toTop(); { const n = document.getElementById('ff-name'); if (n) n.focus({ preventScroll: true }); } return;
      case 'f-cancel': ui.fEdit = null; render(); return;
      // Dữ liệu
      case 'clear-ask': ui.dataAsk = 'clear'; render(); return;
      case 'reset-ask': ui.dataAsk = 'reset'; render(); return;
      case 'data-no': ui.dataAsk = null; render(); return;
      case 'clear-yes': P.clearDemo(); ui.dataAsk = null; ui.prod = null; lastRoute = ''; done('Đã xóa dữ liệu mẫu. Bắt đầu thêm sản phẩm thật nhé.'); return;
      case 'reset-yes': P.reset(); ui.dataAsk = null; ui.prod = null; lastRoute = ''; done('Đã khôi phục dữ liệu mẫu.'); return;
    }
  });

  app.addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.drawer) { ui.drawer = false; render(); const bg = app.querySelector('.adm-burger'); if (bg) bg.focus(); return; }
    if (e.key === 'Enter' && !e.isComposing) {
      const el = e.target;
      if (el.dataset && el.dataset.gopt != null) { e.preventDefault(); addCustomValue(+el.dataset.gopt); return; }
      if (el.dataset && el.dataset.gcustom) { e.preventDefault(); addCustomGroup(); return; }
      if (el.dataset && el.dataset.imp === 'url') { e.preventDefault(); const b = document.querySelector('[data-act=imp-scan]'); if (b) b.click(); return; }
    }
    if (e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      document.getElementById('chat-form').requestSubmit();
    }
  });

  // Tìm kiếm: không vẽ lại khi bộ gõ tiếng Việt đang ghép dấu
  function onSearch(el) {
    if (el.id === 'o-search') { ui.q = el.value; render(); return true; }
    if (el.id === 'p-search') { ui.pq = el.value; render(); return true; }
    if (el.id === 'j-search') { ui.jq = el.value; render(); return true; }
    if (el.id === 'jo-search') { ui.joq = el.value; render(); return true; }
    if (el.id === 'np-search') { ui.npq = el.value; render(); return true; }
    return false;
  }
  app.addEventListener('compositionend', e => { onSearch(e.target); });

  // Trình sửa sản phẩm: ghi thẳng vào bản nháp để vẽ lại không mất chữ
  function bindDraft(el) {
    if (!ui.prod || !el.dataset.bind) return;
    const k = el.dataset.k;
    const val = el.value;
    if (ui.prod.doll && el.dataset.dl) {
      const row = ui.prod.doll[el.dataset.dl].find(x => x.id === el.dataset.di);
      if (!row) return;
      if (k === 'cny') {
        row.cny = val.trim() === '' ? '' : Math.max(0, +val.replace(',', '.').replace(/[^\d.]/g, '') || 0);
        const out = document.getElementById('dl-' + el.dataset.dl + '-o-' + row.id);
        if (out) out.textContent = row.cny === '' ? '–' : (el.dataset.dl === 'extras' ? '+' : '') + fmt.vnd(P.dollVnd(P.load(), row.cny, el.dataset.dl === 'prices'));
      } else row.name = val;
      return;
    }
    if (ui.prod.doll && k && k.indexOf('d:') === 0) {
      const f = k.slice(2);
      if (f === 'tuSinh') ui.prod.doll.tuSinh = val === '1' ? true : val === '0' ? false : null;
      else if (f === 'groupMin' || f === 'refundAt') ui.prod.doll[f] = parseInt(val.replace(/\D/g, ''), 10) || '';
      else ui.prod.doll[f] = val;
      return;
    }
    if (el.dataset.v) {
      const v = ui.prod.variants.find(x => x.id === el.dataset.v);
      if (!v) return;
      if (k === 'price') v.price = val.trim() === '' ? '' : (P.parseNum(val) || 0);
      else if (k === 'minQty') v.minQty = parseInt(val.replace(/\D/g, ''), 10) || '';
      else v[k] = val;
    } else if (k === 'leadDays') ui.prod.leadDays = parseInt(val.replace(/\D/g, ''), 10) || '';
    else ui.prod[k] = val;
  }

  // Kho trung chuyển: ghi vào bản nháp
  function bindLogistic(el) {
    const w = ui.lDraft;
    if (!w || !el.dataset.lbind) return;
    const k = el.dataset.k;
    const num = v => v.trim() === '' ? '' : (P.parseNum(v) >= 0 ? P.parseNum(v) : '');
    if (el.dataset.r) {
      const r = w.rates.find(x => x.id === el.dataset.r);
      if (r) r[k] = num(el.value);
    } else if (k === 'minCharge') w.minCharge = num(el.value);
    else w[k] = el.value;
  }

  // Phí ship ước tính khi chọn kho và cân nặng ở bước gửi hàng
  function updateShipQuote() {
    const out = document.getElementById('sh-quote');
    if (!out) return;
    const w = (P.load().logistics || []).find(x => x.id === document.getElementById('sh-wh').value);
    const kg = P.parseNum(document.getElementById('sh-kg').value);
    if (!w || !(kg > 0)) { out.textContent = 'Chọn kho và nhập cân nặng để xem phí ship theo bảng giá.'; return; }
    const q = P.shipQuote(w, kg);
    out.textContent = q && q.ok
      ? 'Phí ship ước tính: ' + fmt.vnd(q.cost) + ' (' + fmt.num(kg) + ' kg × ' + fmt.vnd(q.rate) + (q.usedMin ? ', áp phí tối thiểu' : '') + ')'
      : 'Bảng giá của ' + w.name + ' chưa có mức cho ' + fmt.num(kg) + ' kg.';
  }

  app.addEventListener('input', e => {
    const el = e.target;
    const id = el.id;
    if (id === 'o-search' || id === 'p-search' || id === 'j-search' || id === 'jo-search' || id === 'np-search') { if (!e.isComposing) onSearch(el); return; }
    if (el.dataset.no && ui.no) { noInput(el); return; }
    if (el.dataset.nr && ui.no) {
      const r = ui.no.items.find(x => x.id === el.dataset.nr);
      if (r && el.tagName !== 'SELECT') { r[el.dataset.k] = el.value; noRefresh(); setErr('no-items', ''); }
      return;
    }
    if (el.dataset.jl || el.dataset.jf) { bindJob(el); updateJobOut(); setErr('j-lines', ''); return; }
    if (el.dataset.fe && ui.feDraft) {
      const k = el.dataset.fe;
      ui.feDraft[k] = (k === 'amount' || k === 'lotKg') ? (el.value.trim() === '' ? '' : (P.parseNum(el.value) >= 0 ? P.parseNum(el.value) : '')) : el.value;
      if (k === 'amount' || k === 'lotKg') updateFeeOut();
      setErr('fe-' + k, ''); return;
    }
    if (el.dataset.sku && ui.prod) {
      const x = ui.prod.skus.find(y => y.id === el.dataset.sku);
      if (x) {
        const k = el.dataset.k;
        if (k === 'price') x.price = el.value.trim() === '' ? '' : (P.parseNum(el.value) >= 0 ? P.parseNum(el.value) : '');
        else if (k === 'minQty') x.minQty = parseInt(el.value.replace(/\D/g, ''), 10) || '';
      }
      setErr('pf-variants', ''); return;
    }
    if (el.dataset.gcustom) { ui.gCustom = el.value; return; }
    if (el.dataset.imp === 'url') { ui.imp.url = el.value; if (ui.imp.err) { ui.imp.err = ''; } return; }
    if (id === 'lg-kg') { ui.lKg = el.value; const out = document.getElementById('lg-out'); if (out) out.innerHTML = quoteRows(P.load()); return; }
    if (id === 'sh-kg') { updateShipQuote(); return; }
    if (el.dataset.lbind) { bindLogistic(el); if (id === 'lf-name') setErr('lf-name', ''); if (el.dataset.r) setErr('lf-rates', ''); return; }
    if (el.dataset.bind) bindDraft(el);
    if (id && document.getElementById('err-' + id) && document.getElementById('err-' + id).textContent) setErr(id, '');
    if (el.dataset.v) setErr('pf-variants', '');
  });

  app.addEventListener('change', e => {
    const el = e.target;
    const id = el.id;
    if (id === 'o-cat') { ui.cat = el.value; render(); return; }
    if (el.dataset.nr && ui.no && el.tagName === 'SELECT') { noPick(el); return; }
    if (id === 'no-preship' && ui.no) { ui.no.preShip = el.checked; render(); return; }
    if (id === 'no-proof-file' && ui.no) { noProof(el.files && el.files[0]); el.value = ''; return; }
    if (id === 'p-state') { ui.pstate = el.value; render(); return; }
    // Chọn đơn để đổi trạng thái hàng loạt
    if (el.classList.contains('j-pick')) {
      if (el.checked) ui.jPicked.add(el.dataset.id); else ui.jPicked.delete(el.dataset.id);
      render(); return;
    }
    if (el.classList.contains('o-pick')) {
      if (el.checked) ui.picked.add(el.dataset.id); else ui.picked.delete(el.dataset.id);
      ui.bulkAsk = false; render(); return;
    }
    if (id === 'o-all') {
      const ids = Array.from(app.querySelectorAll('.o-pick')).map(x => x.dataset.id);
      ui.picked = el.checked ? new Set(ids) : new Set();
      ui.bulkAsk = false; render(); return;
    }
    if (id === 'bulk-status') { ui.bulkTo = el.value; ui.bulkAsk = false; return; }
    // Đơn in: tích chọn đơn khách thì thêm hoặc bỏ các sản phẩm của đơn đó
    if (el.classList.contains('jo-pick') && ui.jDraft) {
      const o = P.findOrder(P.load(), el.value);
      if (!o) return;
      if (el.checked) ui.jDraft.lines = ui.jDraft.lines.concat(linesFromOrder(o));
      else ui.jDraft.lines = ui.jDraft.lines.filter(l => l.orderId !== o.id);
      setErr('j-lines', '');
      render(); return;
    }
    if (el.classList.contains('fe-pick') && ui.feDraft) {
      const set = new Set(ui.feDraft.jobIds);
      if (el.checked) set.add(el.value); else set.delete(el.value);
      ui.feDraft.jobIds = [...set];
      setErr('fe-jobs', '');
      render(); return;
    }
    if (el.dataset.fe && ui.feDraft) {
      if (el.dataset.fe === 'amount' && el.value.trim() !== '') { const n = P.parseNum(el.value); if (n >= 0) el.value = fmt.num(n); }
      return;
    }
    if (el.dataset.sku) {
      if (el.dataset.k === 'price' && el.value.trim() !== '') { const n = P.parseNum(el.value); if (n >= 0) el.value = fmt.num(n); }
      return;
    }
    if (el.classList.contains('imp-pick')) {
      const i = +el.dataset.i;
      if (el.checked && ui.imp.picked.size >= IMP_MAX) { el.checked = false; P.ui.toast('Mỗi lần lấy tối đa ' + IMP_MAX + ' ảnh.'); return; }
      if (el.checked) ui.imp.picked.add(i); else ui.imp.picked.delete(i);
      render(); return;
    }
    if (el.classList.contains('sku-cell') && ui.prod) {
      const x = ui.prod.skus.find(y => y.id === el.dataset.id);
      if (x) { x.on = el.checked; render(); }
      return;
    }
    if (id === 'g-add-lib' && ui.prod) {
      const lib = P.libGroup(P.load(), el.value);
      if (lib) {
        if (!ui.prod.groups.length) ui.prod._flat = ui.prod.variants;
        ui.prod.groups.push({ id: P.uid('g'), name: lib.name, libId: lib.id, values: [] });
        syncSkus();
      }
      render(); return;
    }
    // Giao diện
    if (ui.look && el.dataset.lshow) { ui.look.show[el.dataset.lshow] = el.checked; P.applyLook(ui.look); return; }
    if (ui.look && el.dataset.lcat) {
      const set = new Set(ui.look.hiddenCats);
      if (el.checked) set.delete(el.dataset.lcat); else set.add(el.dataset.lcat);
      ui.look.hiddenCats = [...set]; return;
    }
    if (id === 'look-font' && ui.look) { ui.look.font = el.value; render(); return; }
    if (id === 'look-avatar' && ui.look) {
      const file = (el.files || [])[0]; el.value = '';
      if (!file) return;
      P.ui.fileToDataUrl(file, 256, 0.85).then(url => { ui.look.avatar = url; render(); }, () => P.ui.toast('File này không phải ảnh.'));
      return;
    }
    if (el.classList.contains('np-pick')) {
      if (el.checked) ui.npPicked.add(el.value); else ui.npPicked.delete(el.value);
      render(); return;
    }
    if (el.dataset.jl || el.dataset.jf) {
      bindJob(el);
      if (el.inputMode && el.value.trim() !== '') { const n = P.parseNum(el.value); if (n >= 0) el.value = fmt.num(n); }
      updateJobOut();
      return;
    }
    // Điền cân nặng ngay trên bảng Đơn in khi hàng về
    if (el.classList.contains('jkg')) {
      const kg = el.value.trim() === '' ? '' : P.parseNum(el.value);
      if (kg !== '' && !(kg >= 0)) { P.ui.toast('Cân nặng phải là số, ví dụ 12,5.'); return; }
      P.update(d => { const j = (d.printJobs || []).find(x => x.id === el.dataset.id); if (j) j.kg = kg; });
      done(kg ? 'Đã lưu cân nặng ' + fmt.num(kg) + ' kg.' : 'Đã xóa cân nặng.');
      return;
    }
    if (id === 'sh-wh') { updateShipQuote(); return; }
    if (el.dataset.lbind) {
      bindLogistic(el);
      // Định dạng lại số ngay trong ô, không vẽ lại cả trang
      if (el.inputMode && el.value.trim() !== '') { const n = P.parseNum(el.value); if (n >= 0) el.value = fmt.num(n); }
      return;
    }
    if (el.dataset.bind) {
      bindDraft(el);
      if (el.dataset.k === 'd:tuSinh') { render(); return; }
      // Định dạng lại số ngay trong ô, không vẽ lại cả trang (để cú bấm "Lưu" kế tiếp không bị mất)
      if (el.dataset.k === 'price' && el.value.trim() !== '') { const n = P.parseNum(el.value); if (n >= 0) el.value = fmt.num(n); }
      return;
    }
    if (el.dataset.actRadio === 'active' && ui.prod) { ui.prod.active = el.value === '1'; return; }
    if (el.dataset.actRadio === 'kind' && ui.prod) {
      document.querySelectorAll('#prod-form [data-bind]').forEach(bindDraft);
      if (el.value === 'doll') { ui.prod._doll = ui.prod._doll || ui.prod.doll; ui.prod.doll = dollDraft(ui.prod._doll); }
      else { ui.prod._doll = ui.prod.doll; ui.prod.doll = null; }
      render(); return;
    }
    if (id === 'fac-select') {
      const v = el.value;
      withOrder((d, o) => P.act.setFactory(d, o, v));
      done('Đã đổi xưởng phụ trách.');
      return;
    }
    if (id === 'pimg-files') {
      const files = Array.from(el.files || []); el.value = '';
      addImages(files, ok => { if (ui.prod) ui.prod.images = ui.prod.images.concat(ok); });
      return;
    }
    if (id && id.indexOf('ff-cat-') === 0) setErr('ff-cats', '');
  });

  app.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const val = id => (document.getElementById(id) || {}).value || '';

    if (f.id === 'no-form') { saveNoForm(); return; }
    if (f.id === 'dlv-form' || f.id === 'ship-form') {
      const code = val('dlv-code').trim(), carrier = val('dlv-carrier');
      try { localStorage.setItem('pinya-last-carrier', carrier); } catch (e) {}
      if (f.id === 'ship-form') {
        if (!code) { setErr('dlv-code', 'Nhập mã vận đơn trước khi giao.'); document.getElementById('dlv-code').focus(); return; }
        withOrder((d, x) => P.act.shipToCustomer(d, x, carrier, code));
        done('Đã giao cho vận chuyển. Khách thấy mã vận đơn khi tra đơn.');
        toTop();
        return;
      }
      withOrder((d, x) => P.act.setDelivery(d, x, carrier, code));
      done(code ? 'Đã lưu mã vận đơn.' : 'Đã bỏ mã vận đơn.');
      return;
    }
    if (f.id === 'paid-form') {
      const v = P.parseNum(val('paid-amt')) || 0;
      withOrder((d, x) => P.act.setPaid(d, x, v));
      done('Đã lưu số tiền khách đã chuyển.');
      return;
    }

    if (f.id === 'j-form') {
      const j = ui.jDraft;
      if (!j) return;
      f.querySelectorAll('[data-jl],[data-jf]').forEach(bindJob);
      setErr('j-lines', ''); setErr('jf-rate', '');
      if (!j.lines.length) { setErr('j-lines', 'Chọn ít nhất một đơn khách để đặt in.'); return; }
      const badLine = j.lines.find(l => !(+l.qty > 0) || !(+l.cny > 0));
      if (badLine) {
        setErr('j-lines', 'Mỗi sản phẩm cần có số lượng in và đơn giá tệ.');
        const el = document.querySelector(`[data-jl="${badLine.id}"][data-k="${+badLine.qty > 0 ? 'cny' : 'qty'}"]`);
        if (el) el.focus();
        return;
      }
      if (!(+j.rate > 0)) { setErr('jf-rate', 'Nhập tỷ giá.'); document.getElementById('jf-rate').focus(); return; }
      const isNew = ui.jEdit === 'new';
      const clean = {
        id: j.id, mvd: String(j.mvd || '').trim(), rate: +j.rate, kg: j.kg === '' ? '' : +j.kg, lotKg: j.lotKg === '' || j.lotKg == null ? '' : +j.lotKg, whId: j.whId || '', note: String(j.note || '').trim(),
        lines: j.lines.map(l => ({ id: l.id, orderId: l.orderId, itemIndex: l.itemIndex, productName: l.productName, variantName: l.variantName, qty: Math.round(+l.qty), cny: +l.cny }))
      };
      let code = j.code;
      P.update(d => {
        if (!isNew) { const old = (d.printJobs || []).find(x => x.id === clean.id); if (old) delete old.demo; }
        P.act.savePrintJob(d, clean);
        code = (d.printJobs.find(x => x.id === clean.id) || {}).code;
      });
      ui.jEdit = null; ui.jDraft = null;
      const n = new Set(clean.lines.map(l => l.orderId)).size;
      done((isNew ? 'Đã tạo đơn in ' : 'Đã lưu đơn in ') + (code || '') + ' cho ' + n + ' đơn khách.');
      return;
    }

    if (f.id === 'lib-new-form') {
      const name = val('lib-new-name').trim();
      setErr('lib-new-name', '');
      if (!name) { setErr('lib-new-name', 'Nhập tên nhóm.'); document.getElementById('lib-new-name').focus(); return; }
      if ((P.load().variantLib || []).some(g => g.name.toLowerCase() === name.toLowerCase())) { setErr('lib-new-name', 'Đã có nhóm tên này.'); return; }
      P.update(d => P.act.saveVarGroup(d, { id: P.uid('lib'), name, values: [] }));
      render();
      const n = document.querySelector('.libbox input[data-libname]'); 
      const last = [...document.querySelectorAll('.g-addval input[id^="lib-val-"]')].pop(); if (last) last.focus();
      return;
    }
    if (f.dataset.librename) {
      const id = f.dataset.librename;
      const name = val('lib-name-' + id).trim();
      if (!name) { P.ui.toast('Tên nhóm không được để trống.'); return; }
      if ((P.load().variantLib || []).some(g => g.id !== id && g.name.toLowerCase() === name.toLowerCase())) { P.ui.toast('Đã có nhóm tên này.'); return; }
      P.update(d => { const g = P.libGroup(d, id); if (g) g.name = name; });
      ui.libEdit = null; done('Đã đổi tên nhóm.'); return;
    }
    if (f.dataset.libform) {
      const id = f.dataset.libform;
      const el = document.getElementById('lib-val-' + id);
      const vals = el.value.split(',').map(x => x.trim()).filter(Boolean);
      if (!vals.length) return;
      P.update(d => { const g = P.libGroup(d, id); if (g) vals.forEach(v => { if (!g.values.includes(v)) g.values.push(v); }); });
      render();
      const again = document.getElementById('lib-val-' + id); if (again) again.focus();
      return;
    }

    if (f.id === 'look-form') {
      P.update(d => { d.settings.look = P.normLook(ui.look); });
      ui.look = null;
      done('Đã lưu giao diện. Cửa hàng đã cập nhật.');
      return;
    }

    if (f.id === 'fe-form') {
      const x = ui.feDraft;
      if (!x) return;
      setErr('fe-name', ''); setErr('fe-amount', ''); setErr('fe-jobs', '');
      if (!String(x.name).trim()) { setErr('fe-name', 'Nhập tên khoản phí.'); document.getElementById('fe-name').focus(); return; }
      if (!(+x.amount > 0)) { setErr('fe-amount', 'Nhập tổng tiền lớn hơn 0.'); document.getElementById('fe-amount').focus(); return; }
      if (!x.jobIds.length) { setErr('fe-jobs', 'Chọn ít nhất một đơn in.'); return; }
      const db = P.load();
      const noKg = x.jobIds.map(id => (db.printJobs || []).find(j => j.id === id)).filter(j => j && !(+j.kg > 0));
      if (noKg.length) { setErr('fe-jobs', noKg.map(j => j.code).join(', ') + ' chưa có cân nặng nên chưa chia được.'); return; }
      const clean = { id: x.id, name: String(x.name).trim(), amount: Math.round(+x.amount), lotKg: +x.lotKg > 0 ? +x.lotKg : '', jobIds: x.jobIds.slice(), note: String(x.note || '').trim() };
      const isNew = ui.feEdit === 'new';
      P.update(d => P.act.saveJobFee(d, clean));
      ui.feEdit = null; ui.feDraft = null;
      done((isNew ? 'Đã thêm phụ phí ' : 'Đã lưu phụ phí ') + clean.name + '.');
      return;
    }

    if (f.id === 'l-form') {
      const w = ui.lDraft;
      if (!w) return;
      f.querySelectorAll('[data-lbind]').forEach(bindLogistic);
      setErr('lf-name', ''); setErr('lf-rates', '');
      let ok = true;
      if (!String(w.name).trim()) { setErr('lf-name', 'Nhập tên kho.'); ok = false; }
      const rates = w.rates.filter(r => r.price !== '' || r.from !== '' || r.to !== '');
      const badRate = !rates.length || rates.some(r => !(+r.price > 0) || (r.to !== '' && +r.to <= (+r.from || 0)));
      if (badRate) { setErr('lf-rates', 'Mỗi mức cân cần có giá, và số kg “Đến” phải lớn hơn “Từ”.'); ok = false; }
      if (!ok) { const first = document.getElementById(String(w.name).trim() ? 'lr-price-' + w.rates[0].id : 'lf-name'); if (first) first.focus(); return; }
      const clean = Object.assign({}, w, {
        name: w.name.trim(), minCharge: +w.minCharge || 0,
        rates: rates.map(r => ({ id: r.id, from: +r.from || 0, to: r.to === '' ? '' : +r.to, price: Math.round(+r.price) }))
      });
      delete clean._key;
      const isNew = ui.lEdit === 'new';
      if (!isNew) delete clean.demo;
      P.update(d => P.act.saveLogistic(d, clean));
      ui.lEdit = null; ui.lDraft = null;
      done(isNew ? 'Đã thêm ' + clean.name + '.' : 'Đã lưu ' + clean.name + '.');
      return;
    }

    if (f.id === 'login-form') {
      const email = val('al-email').trim().toLowerCase();
      const s = P.load().settings;
      setErr('al-email', ''); setErr('al-pass', '');
      if (!email) { setErr('al-email', 'Nhập email đăng nhập.'); return; }
      if (P.isCloud) {
        if (!val('al-pass')) { setErr('al-pass', 'Nhập mật khẩu.'); return; }
        const btn = f.querySelector('button[type="submit"]');
        if (btn) { btn.disabled = true; btn.textContent = 'Đang đăng nhập…'; }
        P.auth.signIn(email, val('al-pass')).then(r => {
          if (!r.ok) { render(); setErr('al-pass', r.error); const el = document.getElementById('al-email'); if (el) el.value = email; return; }
          lastRoute = '';
          autoDollPresets();
          render();
        });
        return;
      }
      if (email !== String(s.adminEmail).toLowerCase() || val('al-pass') !== DEMO_PASS) { setErr('al-pass', 'Email hoặc mật khẩu chưa đúng.'); return; }
      P.setSession(ROLE, { email });
      autoDollPresets();
      lastRoute = '';
      render();
      return;
    }

    if (f.id === 'chat-form') {
      const inp = document.getElementById('chat-input');
      const text = inp.value.trim();
      if (!text) return;
      withOrder((d, o) => P.act.sendMessage(d, o, 'admin', text));
      inp.value = '';
      render();
      const again = document.getElementById('chat-input'); if (again) again.focus();
      return;
    }

    if (f.id === 'fee-form') {
      const fee = P.parseNum(val('fee-amt')) || 0;
      const note = val('fee-note').trim();
      withOrder((d, o) => P.act.setExtraFee(d, o, fee, note));
      lastRoute = '';
      done(fee ? 'Đã lưu phụ phí ' + fmt.vnd(fee) + '.' : 'Đã bỏ phụ phí.');
      return;
    }

    if (f.id === 'prod-form') {
      const p = ui.prod;
      if (!p) return;
      f.querySelectorAll('[data-bind]').forEach(bindDraft);
      let ok = true;
      setErr('pf-name', ''); setErr('pf-variants', '');
      if (!p.name.trim()) { setErr('pf-name', p.doll ? 'Nhập tên xưởng.' : 'Nhập tên sản phẩm.'); ok = false; }
      if (p.doll) {
        const bad = p.doll.prices.filter(x => String(x.name).trim() && (x.cny === '' || !(+x.cny > 0)));
        if (bad.length) { setErr('pf-variants', 'Mỗi dòng giá cần có giá ¥.'); bad.forEach(x => { const el = document.getElementById('dl-prices-c-' + x.id); if (el) el.setAttribute('aria-invalid', 'true'); }); ok = false; }
        if (!ok) { const first = f.querySelector('[aria-invalid="true"]') || document.getElementById('pf-name'); if (first) first.focus(); return; }
        const dbNow = P.load();
        const doll = P.normDoll(p.doll);
        const clean = { id: p.id, catId: p.catId, name: p.name.trim(), desc: String(p.desc || '').trim(), leadDays: 0, images: p.images, active: !!p.active, groups: [], skus: [], doll, variants: P.dollVariants(dbNow, doll) };
        const isNew = p._new;
        P.update(d => P.act.saveProduct(d, clean));
        ui.prod = null;
        P.ui.toast(isNew ? 'Đã thêm xưởng ' + clean.name + '.' : 'Đã lưu ' + clean.name + '.');
        go('san-pham');
        return;
      }
      const grouped = p.groups.length > 0;
      if (grouped) {
        const empty = p.groups.filter(g => !g.values.length);
        const onSkus = p.skus.filter(x => x.on);
        const noPrice = onSkus.filter(x => x.price === '' || !(x.price >= 0));
        if (empty.length) { setErr('pf-variants', 'Mỗi nhóm cần chọn ít nhất một giá trị: ' + empty.map(g => P.groupName(P.load(), g)).join(', ') + '.'); ok = false; }
        else if (!onSkus.length) { setErr('pf-variants', 'Cần ít nhất một tổ hợp đang bán. Tích ô ở bảng trên.'); ok = false; }
        else if (noPrice.length) {
          setErr('pf-variants', 'Mỗi tổ hợp đang bán cần có giá. Còn ' + noPrice.length + ' tổ hợp chưa có giá.');
          noPrice.forEach(x => { const el = document.getElementById('sku-price-' + x.id); if (el) el.setAttribute('aria-invalid', 'true'); });
          ok = false;
        }
      } else {
        const badV = p.variants.filter(v => !String(v.name).trim() || v.price === '' || !(v.price >= 0));
        if (badV.length) {
          setErr('pf-variants', 'Mỗi phân loại cần có tên và giá.');
          badV.forEach(v => {
            if (!String(v.name).trim()) document.getElementById('pv-name-' + v.id).setAttribute('aria-invalid', 'true');
            if (v.price === '' || !(v.price >= 0)) document.getElementById('pv-price-' + v.id).setAttribute('aria-invalid', 'true');
          });
          ok = false;
        }
      }
      if (!ok) { const first = f.querySelector('[aria-invalid="true"]'); if (first) first.focus(); return; }
      const dbNow = P.load();
      const clean = {
        id: p.id, catId: p.catId, name: p.name.trim(), desc: String(p.desc || '').trim(), leadDays: +p.leadDays || 0,
        images: p.images, active: !!p.active,
        groups: grouped ? p.groups.map(g => { const o = { id: g.id, name: P.groupName(dbNow, g), libId: g.libId || '', values: g.values.slice() }; if (!g.libId) o.options = (g.options || []).slice(); return o; }) : [],
        skus: grouped ? p.skus.map(x => ({ id: x.id, key: x.key, opts: x.opts.slice(), on: !!x.on, price: x.price === '' ? '' : Math.round(+x.price), minQty: Math.max(1, +x.minQty || 1) })) : [],
        variants: grouped ? P.variantsFromSkus(p.skus) : p.variants.map(v => ({ id: v.id, name: String(v.name).trim(), price: Math.round(+v.price), minQty: Math.max(1, +v.minQty || 1) }))
      };
      clean.doll = null;
      const isNew = p._new;
      P.update(d => P.act.saveProduct(d, clean));
      ui.prod = null;
      P.ui.toast(isNew ? 'Đã thêm sản phẩm ' + clean.name + '.' : 'Đã lưu ' + clean.name + '.');
      go('san-pham');
      return;
    }

    if (f.id === 'c-form') {
      const name = val('cf-name').trim();
      if (!name) { setErr('cf-name', 'Nhập tên danh mục.'); document.getElementById('cf-name').focus(); return; }
      const ink = (f.querySelector('input[name="cf-ink"]:checked') || {}).value || 'c';
      const desc = val('cf-desc').trim();
      const isNew = ui.cEdit === 'new';
      P.update(d => {
        if (isNew) {
          let id = P.slugify(name), n = 2;
          while (d.categories.some(c => c.id === id)) id = P.slugify(name) + '-' + n++;
          P.act.saveCategory(d, { id, name, desc, ink });
        } else P.act.saveCategory(d, { id: ui.cEdit, name, desc, ink });
      });
      ui.cEdit = null;
      done(isNew ? 'Đã thêm danh mục ' + name + '. Danh mục đã hiện trên thanh ngang cửa hàng.' : 'Đã lưu danh mục ' + name + '.');
      return;
    }

    if (f.id === 'f-form') {
      const db = P.load();
      const name = val('ff-name').trim();
      const cats = db.categories.map(c => c.id).filter(k => { const el = document.getElementById('ff-cat-' + k); return el && el.checked; });
      setErr('ff-name', ''); setErr('ff-cats', '');
      if (!name) { setErr('ff-name', 'Nhập tên xưởng.'); document.getElementById('ff-name').focus(); return; }
      if (!cats.length) { setErr('ff-cats', 'Chọn ít nhất một danh mục.'); return; }
      const data = {
        name, cats, rating: Math.max(1, Math.min(5, P.parseNum(val('ff-rating')) || 4)),
        cn: val('ff-cn').trim(), city: val('ff-city'), contact: val('ff-contact').trim(), note: val('ff-note').trim()
      };
      const isNew = ui.fEdit === 'new';
      P.update(d => {
        if (isNew) d.factories.push(Object.assign({ id: P.uid('x') }, data));
        else { const x = P.findFactory(d, ui.fEdit); if (x) Object.assign(x, data); }
      });
      ui.fEdit = null;
      done(isNew ? 'Đã thêm xưởng ' + name + '.' : 'Đã lưu xưởng ' + name + '.');
      return;
    }

    if (f.id === 's-form') {
      const th = P.parseNum(val('s-th'));
      const dlow = P.parseNum(val('s-dlow'));
      const dhigh = P.parseNum(val('s-dhigh'));
      const email = val('s-email').trim();
      const name = val('s-name').trim();
      const bad = [];
      if (!name) bad.push(['s-name', 'Nhập tên shop.']);
      if (P.normPhone(val('s-zalo')).length < 9) bad.push(['s-zalo', 'Nhập số Zalo, ít nhất 9 chữ số.']);
      if (!(th > 0)) bad.push(['s-th', 'Nhập mốc giá trị đơn, ví dụ 1.000.000.']);
      if (!(dlow > 0 && dlow < 100)) bad.push(['s-dlow', 'Nhập tỷ lệ cọc từ 1 đến 99.']);
      if (!(dhigh > 0 && dhigh < 100)) bad.push(['s-dhigh', 'Nhập tỷ lệ cọc từ 1 đến 99.']);
      const rate = P.parseNum(val('s-rate'));
      if (!(rate > 0)) bad.push(['s-rate', 'Nhập tỉ giá, ví dụ 4.000.']);
      if (!P.isCloud && !/^\S+@\S+\.\S+$/.test(email)) bad.push(['s-email', 'Nhập email hợp lệ.']);
      ['s-name', 's-zalo', 's-th', 's-dlow', 's-dhigh', 's-email', 's-rate'].forEach(id => setErr(id, ''));
      bad.forEach(b => setErr(b[0], b[1]));
      if (bad.length) { document.getElementById(bad[0][0]).focus(); return; }
      P.update(d => Object.assign(d.settings, {
        shopName: name, tagline: val('s-tagline').trim(), about: val('s-about').trim(),
        zalo: P.normPhone(val('s-zalo')), email: val('s-shopmail').trim(), hours: val('s-hours').trim(), address: val('s-address').trim(),
        facebook: val('s-fb').trim(), instagram: val('s-ig').trim(),
        payThreshold: Math.round(th), depositLow: Math.round(dlow), depositHigh: Math.round(dhigh), bankName: val('s-bank').trim(), bankNumber: val('s-acc').trim(), bankHolder: val('s-holder').trim(),
        adminName: val('s-admin').trim() || name,
        catalog: !!(document.getElementById('s-catalog') || {}).checked, cnyRate: Math.round(rate), dollFee: Math.max(0, Math.round(P.parseNum(val('s-dfee')) || 0))
      }, P.isCloud ? {} : { adminEmail: email }));
      P.update(d => P.resyncDolls(d));
      lastRoute = '';
      done('Đã lưu cài đặt. Cửa hàng đã cập nhật.');
    }
  });

  // Ảnh chuyển khoản ở form tạo đơn: dán (Ctrl+V) hoặc kéo thả
  document.addEventListener('paste', e => {
    if (!ui.no || route().view !== 'newOrder') return;
    const f = Array.from((e.clipboardData && e.clipboardData.files) || []).find(x => /^image\//.test(x.type));
    if (f) { e.preventDefault(); noProof(f); }
  });
  app.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('.no-drop'); if (z) { e.preventDefault(); z.classList.add('over'); } });
  app.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('.no-drop'); if (z) z.classList.remove('over'); });
  app.addEventListener('drop', e => {
    const z = e.target.closest && e.target.closest('.no-drop');
    if (!z) return;
    e.preventDefault();
    noProof(e.dataTransfer && e.dataTransfer.files[0]);
  });

  window.addEventListener('hashchange', () => {
    ui.drawer = false;
    ui.confirm = null; ui.fEdit = null; ui.cEdit = null; ui.cDel = null; ui.dataAsk = null;
    ui.lEdit = null; ui.lDraft = null; ui.lDel = null; ui.bulkAsk = false;
    ui.jEdit = null; ui.jDraft = null; ui.jDel = null;
    ui.feEdit = null; ui.feDraft = null; ui.feDel = null; ui.look = null; ui.libDel = null; ui.libEdit = null; ui.gCustom = null;
    ui.imp = { open: false, url: '', busy: false, err: '', msg: '', found: [], picked: new Set() };
    if (route().view !== 'product') ui.prod = null;
    render();
    window.scrollTo(0, 0);
  });
  P.loadLogo(() => render());
  P.onChange(kind => { if (kind === 'db') render(); });
  window.addEventListener('pinya:conflict', () => { P.ui.toast('Khách vừa cập nhật đơn này nên mình đã tải lại dữ liệu mới nhất. Bạn làm lại thao tác nhé.'); render(); });
  window.addEventListener('pinya:auth-lost', () => { P.ui.toast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.'); lastRoute = ''; render(); });
  window.addEventListener('pinya:sync', e => {
    const el = document.getElementById('sync-state');
    if (el) { el.textContent = SYNC_TEXT[e.detail] || ''; el.dataset.s = e.detail; }
  });
  P.init('admin').then(() => { booted = true; if (P.getSession(ROLE)) autoDollPresets(); render(); });
})();
