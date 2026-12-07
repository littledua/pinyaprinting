// Edge Function "carrier-track": nút "Cập nhật từ kho" ở trang Đơn in của admin.
// Đăng nhập trang kho ordertrungviettuanvinh.com (kho Tuấn Việt) bằng tài khoản của shop, tra từng mã vận đơn
// và trả về: kho ghi trạng thái gì, đã tới kho TQ / kho VN chưa (ngày nào), cân nặng kiện.
// Hàm CHỈ tra rồi trả kết quả; trang admin tự ghi vào đơn in như mọi thao tác khác.
// Phần đăng nhập và đọc trang lấy từ hàm cùng tên của web Dứa (cùng chủ shop, cùng kho, cùng tài khoản).
//
// Secrets (Supabase → Edge Functions → Secrets): TUANVINH_PHONE, TUANVINH_PASSWORD.
// Chỉ admin gọi được (kiểm tra bằng hàm is_admin).
//
// POST { codes: string[] } → { results: [{ code, found, status, weight_kg, level, cn_date, vn_date, unknown, error }] }
//   level: 0 chưa tới kho TQ · 1 đã tới kho TQ / đang về · 2 đã tới kho VN. Ngày dạng YYYY-MM-DD.
import { createClient } from 'npm:@supabase/supabase-js@2';

const SITE = 'https://ordertrungviettuanvinh.com';
const LOGIN_URL = `${SITE}/thanh-vien/login`;
const DECLARES_URL = `${SITE}/thanh-vien/declares`;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const PAUSE_MS = 700;
const MAX_CODES = 80;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

class UserError extends Error {}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Carrier site session (Laravel: cookie + CSRF _token) ─────────────

class Session {
  private cookies = new Map<string, string>();

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    // Follow redirects by hand so every hop's Set-Cookie is kept.
    let target = url;
    let opts = init;
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(target, {
        ...opts,
        redirect: 'manual',
        headers: {
          'User-Agent': UA,
          'Accept-Language': 'vi-VN,vi;q=0.9',
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          ...(opts.headers ?? {}),
        },
        signal: AbortSignal.timeout(20000),
      });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel();
        target = new URL(loc, target).href;
        opts = { method: 'GET' };
        continue;
      }
      return Object.defineProperty(res, 'finalUrl', { value: target }) as Response;
    }
    throw new Error('Trang kho chuyển hướng quá nhiều lần');
  }

  get xsrf() {
    const v = this.cookies.get('XSRF-TOKEN');
    return v ? decodeURIComponent(v) : '';
  }
}

const finalUrl = (res: Response) => (res as Response & { finalUrl: string }).finalUrl;

const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined) ?? null;

const csrfOf = (html: string) =>
  html.match(/name="_token"\s+value="([^"]+)"/)?.[1] ?? html.match(/name="csrf-token"\s+content="([^"]+)"/)?.[1] ?? '';

async function login(s: Session) {
  const phone = Deno.env.get('TUANVINH_PHONE') ?? '';
  const password = Deno.env.get('TUANVINH_PASSWORD') ?? '';
  if (!phone || !password) {
    throw new UserError('Chưa cài tài khoản kho: thêm secret TUANVINH_PHONE và TUANVINH_PASSWORD trong Supabase → Edge Functions → Secrets.');
  }
  const page = await (await s.fetch(LOGIN_URL)).text();
  const res = await s.fetch(LOGIN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: LOGIN_URL, Origin: SITE },
    body: new URLSearchParams({ _token: csrfOf(page), phone, password, remember: 'on' }),
  });
  const html = await res.text();
  if (/\/login\b/.test(finalUrl(res)) || /name="password"/.test(html)) {
    throw new UserError('Đăng nhập trang kho không được — kiểm tra lại TUANVINH_PHONE / TUANVINH_PASSWORD.');
  }
}

/** The declares page's lookup form: where it sends, how, and the field that takes the code. */
interface LookupForm {
  action: string;
  method: 'GET' | 'POST';
  field: string;
  hidden: Record<string, string>;
}

function findLookupForm(html: string, pageUrl: string): LookupForm | null {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const [, formAttrs, inner] = m;
    const action = attr(`<form ${formAttrs}>`, 'action') || pageUrl;
    // Skip the header's logout and product search (tim-kiem-san-pham) forms.
    if (/logout|dang-xuat|tim-kiem/i.test(action)) continue;
    const inputs = [...inner.matchAll(/<input\b[^>]*>/gi)].map((x) => x[0]);
    const text = inputs.find((t) => {
      const type = (attr(t, 'type') ?? 'text').toLowerCase();
      return (type === 'text' || type === 'search') && attr(t, 'name');
    });
    if (!text) continue;
    const hidden: Record<string, string> = {};
    for (const t of inputs) {
      if ((attr(t, 'type') ?? '').toLowerCase() === 'hidden' && attr(t, 'name')) hidden[attr(t, 'name')!] = attr(t, 'value') ?? '';
    }
    return {
      action: new URL(action.replace(/&amp;/g, '&'), pageUrl).href,
      method: (attr(`<form ${formAttrs}>`, 'method') ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET',
      field: attr(text, 'name')!,
      hidden,
    };
  }
  return null;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** Page → one line per block / cell, so "label\nvalue" pairs can be read in order. */
function htmlToLines(html: string): string[] {
  const text = html
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(div|p|li|ul|ol|tr|td|th|table|tbody|thead|h\d|span|section|article|label|button|a|strong|b)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(text)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

interface Lookup {
  found: boolean;
  status: string | null;
  weight_kg: number | null;
  history: { at: string; text: string }[];
}

function parseLookup(html: string, code: string): Lookup {
  const all = htmlToLines(html);
  // Start at the result block ("Mã vận đơn: <code>"), so a declares list elsewhere on the page doesn't count.
  const up = code.toUpperCase();
  let start = all.findIndex((l, i) => /^Mã vận đơn/i.test(l) && (l.toUpperCase().includes(up) || all[i + 1]?.toUpperCase() === up));
  if (start < 0) start = all.findIndex((l) => l.toUpperCase().includes(up));
  if (start < 0) return { found: false, status: null, weight_kg: null, history: [] };
  const lines = all.slice(start, start + 200);

  const valueAfter = (label: RegExp) => {
    const i = lines.findIndex((l) => label.test(l));
    if (i < 0) return null;
    const inline = lines[i].replace(label, '').replace(/^\s*:\s*/, '').trim();
    return inline || lines[i + 1] || null;
  };

  const weightText = valueAfter(/^Cân nặng\s*:?/i);
  const w = weightText?.match(/([\d]+(?:[.,]\d+)?)/)?.[1];
  const weight = w ? Number(w.replace(',', '.')) : null;

  const history: Lookup['history'] = [];
  const histStart = lines.findIndex((l) => /^Lịch sử/i.test(l));
  if (histStart >= 0) {
    for (let i = histStart + 1; i < lines.length; i++) {
      const m = lines[i].match(/^(\d{4}-\d{2}-\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2})?)?\s*(.*)$/);
      if (!m) continue;
      const text = m[2] || lines[i + 1] || '';
      if (text) history.push({ at: m[1], text });
    }
  }

  const status = valueAfter(/^Trạng thái\s*:?/i);
  return {
    found: Boolean(status || weight !== null || history.length),
    status,
    weight_kg: weight !== null && Number.isFinite(weight) ? weight : null,
    history,
  };
}


async function lookup(s: Session, form: LookupForm, code: string): Promise<Lookup> {
  const params = new URLSearchParams({ ...form.hidden, [form.field]: code });
  if (form.method === 'POST' && !params.get('_token')) params.set('_token', s.xsrf);
  const res =
    form.method === 'GET'
      ? await s.fetch(`${form.action}${form.action.includes('?') ? '&' : '?'}${params}`, { headers: { Referer: DECLARES_URL } })
      : await s.fetch(form.action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: DECLARES_URL, Origin: SITE },
          body: params,
        });
  if (/\/login\b/.test(finalUrl(res))) throw new UserError('Phiên đăng nhập trang kho bị thoát giữa chừng, thử lại sau.');
  if (!res.ok) throw new Error(`Trang kho trả lỗi ${res.status}`);
  const html = await res.text();
  return parseLookup(html, code);
}

// ── Carrier wording → our status ─────────────────────────────────────

type Level = 0 | 1 | 2; // chưa tới kho TQ | đã tới kho TQ | đã tới kho VN

const fold = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** null = wording we don't recognise (left as is and reported). */
function levelOf(text: string): Level | null {
  const t = fold(text);
  if (/\b(cho|chua|huy)\b/.test(t)) return 0; // "Chờ nhập kho…", "Chưa về", "Hủy"
  if (/viet nam|\bvn\b|ha noi|da giao|giao hang|da nhan|thanh cong/.test(t)) return 2;
  if (/trung quoc|\btq\b|van chuyen|dong bao|xuat kho|bien gioi/.test(t)) return 1;
  if (/khai bao|da dat|shop/.test(t)) return 0;
  return null;
}

// ── Tra danh sách mã ─────────────────────────────────────────────────

function summarize(code: string, info: Lookup) {
  const levels = [info.status, ...info.history.map((h) => h.text)].map((t) => (t ? levelOf(t) : null));
  const reached = Math.max(0, ...levels.filter((l): l is Level => l !== null)) as Level;
  // Ngày đầu tiên tới mức đó ("Nhập kho Trung Quốc" cho mức 1); không có thì lấy ngày của mức sau.
  const earliest = (match: (l: Level | null) => boolean) =>
    info.history.filter((h) => match(levelOf(h.text))).map((h) => h.at).sort()[0] ?? null;
  const dateOf = (lv: Level) => (reached < lv ? null : earliest((l) => l === lv) ?? earliest((l) => l !== null && l >= lv));
  return {
    code,
    found: info.found,
    status: info.status,
    weight_kg: info.weight_kg,
    level: reached,
    cn_date: dateOf(1),
    vn_date: dateOf(2),
    unknown: Boolean(info.status && levelOf(info.status) === null),
    error: null as string | null,
  };
}

async function track(codes: string[]) {
  const s = new Session();
  await login(s);
  const declares = await s.fetch(DECLARES_URL);
  const form = findLookupForm(await declares.text(), finalUrl(declares));
  if (!form) throw new UserError('Không tìm thấy ô tra mã vận đơn trên trang Khai báo của kho (có thể web kho đã đổi giao diện).');
  const results = [];
  for (let i = 0; i < codes.length; i++) {
    if (i) await sleep(PAUSE_MS);
    try {
      results.push(summarize(codes[i], await lookup(s, form, codes[i])));
    } catch (e) {
      if (e instanceof UserError) throw e;
      results.push({ code: codes[i], found: false, status: null, weight_kg: null, level: 0, cn_date: null, vn_date: null, unknown: false,
        error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { results };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: isAdmin, error: authErr } = await user.rpc('is_admin');
    if (authErr || isAdmin !== true) return json({ error: 'Chỉ tài khoản quản trị dùng được tính năng này.' }, 403);
    const body = await req.json().catch(() => ({}));
    const list = Array.isArray(body.codes) ? body.codes : [];
    const codes = [...new Set(list.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean))].slice(0, MAX_CODES) as string[];
    if (!codes.length) return json({ results: [] });
    return json(await track(codes));
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message });
    console.error(e);
    return json({ error: `Lỗi khi tra kho: ${e instanceof Error ? e.message : e}` });
  }
});
