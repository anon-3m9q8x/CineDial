import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBooking } from './booking.js';
import { createDemoTheaters } from './demoOfficial.js';
import { renderOfficial } from './officialPages.js';
import { createOfficialFeeds } from './officialFeeds.js';
import { hmac, safeEqual } from './util.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

export function createApp({ now, config = {}, demoOptions = {}, reconcileIntervalMs = 2000, feedFetch, demo = process.env.DEMO_THEATERS === '1' } = {}) {
  const feeds = createOfficialFeeds(feedFetch ? { fetchImpl: feedFetch } : {});
  // デモ劇場（架空の作品・上映回）は DEMO_THEATERS=1 のときだけ有効
  const officials = demo ? createDemoTheaters({ ...(now ? { now } : {}), ...demoOptions }) : {};
  const booking = createBooking({ officials, demo, ...(now ? { now } : {}), config });
  const webhookSecret = process.env.THEATER_WEBHOOK_SECRET || 'demo-webhook-secret';
  const adminToken = process.env.ADMIN_TOKEN || '';

  // 映画館からの通知（模擬システムは同一プロセスで配信。外部連携時は下の HTTP エンドポイントを使用）
  for (const [id, off] of Object.entries(officials)) off.onEvent((evt) => booking.handleTheaterEvent(id, evt));

  const timer = reconcileIntervalMs ? setInterval(() => booking.reconcile().catch(() => {}), reconcileIntervalMs) : null;
  timer?.unref();

  const server = http.createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (e) {
      console.error(e);
      send(res, 500, { error: 'internal_error' });
    }
  });

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  async function readBody(req) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 1e6) throw new Error('too large'); chunks.push(c); }
    return Buffer.concat(chunks).toString('utf8');
  }
  async function json(req) { const raw = await readBody(req); try { return raw ? JSON.parse(raw) : {}; } catch { return {}; } }
  function formData(raw) {
    const out = {};
    for (const [k, v] of new URLSearchParams(raw)) {
      if (k in out) out[k] = [].concat(out[k], v); else out[k] = v;
    }
    return out;
  }
  function cookies(req) {
    return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
  }
  const memberOf = (req) => { const id = cookies(req).koma_member; return id && booking.members.has(id) ? id : null; };
  const isAdmin = (req) => !adminToken || req.headers['x-admin-token'] === adminToken || cookies(req).koma_admin === adminToken;

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const M = req.method;
    let m;

    // ---------- 模擬公式サイト ----------
    if ((m = /^\/official\/(demo-[a-z]+)(\/.*)?$/.exec(p))) {
      const off = officials[m[1]];
      if (!off) return send(res, 404, { error: 'not_found' });
      const form = M === 'POST' ? formData(await readBody(req)) : null;
      const r = renderOfficial({ off, films: booking.films, path: m[2] || '/', query: url.searchParams, method: M, form });
      if (r.location) { res.writeHead(r.status, { location: r.location }); return res.end(); }
      res.writeHead(r.status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(r.html);
    }

    if (p.startsWith('/api/')) {
      if (M === 'GET' && p === '/api/schedule') {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : null;
        if (!date) return send(res, 400, { error: 'date_required' });
        return send(res, 200, await booking.schedule(date));
      }
      if (M === 'GET' && p === '/api/films') return send(res, 200, { films: booking.films });
      if (M === 'GET' && p === '/api/config') return send(res, 200, { demo });
      if (M === 'GET' && p === '/api/now-showing') return send(res, 200, await feeds.nowShowing());
      if (M === 'GET' && (m = /^\/api\/showings\/([\w-]+)\/availability$/.exec(p))) {
        const r = await booking.availability(m[1]);
        return send(res, r.status, r.body || { error: 'not_found' });
      }
      if (M === 'POST' && p === '/api/handoff') {
        const b = await json(req);
        const seats = Array.isArray(b.seats) ? b.seats.map(String).slice(0, 10) : [];
        const tickets = typeof b.tickets === 'object' && b.tickets ? Object.fromEntries(Object.entries(b.tickets).map(([k, v]) => [k, Math.max(0, Math.min(10, Number(v) || 0))])) : {};
        const r = await booking.handoff({ showingId: String(b.showingId || ''), tickets, seats, memberId: memberOf(req) });
        return send(res, r.status, r.body);
      }
      if (M === 'GET' && (m = /^\/api\/checkout\/([\w-]+)$/.exec(p))) return send(res, 200, await booking.checkout(m[1]));
      if (M === 'POST' && (m = /^\/api\/checkout\/([\w-]+)\/pay$/.exec(p))) {
        const b = await json(req);
        const r = await booking.pay(m[1], { ...b, idempotencyKey: req.headers['idempotency-key'] || b.idempotencyKey, memberId: memberOf(req) });
        return send(res, r.status, r.body);
      }
      if (M === 'GET' && (m = /^\/api\/reservations\/([\w-]+)$/.exec(p))) {
        const r = booking.reservationByToken(m[1]);
        return r ? send(res, 200, r) : send(res, 404, { error: 'not_found' });
      }
      if (M === 'POST' && (m = /^\/api\/theater-events\/([\w-]+)$/.exec(p))) {
        const raw = await readBody(req);
        if (!safeEqual(req.headers['x-signature'] || '', hmac(webhookSecret, raw))) return send(res, 401, { error: 'bad_signature' });
        let evt; try { evt = JSON.parse(raw); } catch { return send(res, 400, { error: 'bad_json' }); }
        return send(res, 200, await booking.handleTheaterEvent(m[1], evt));
      }
      // 会員（デモ: パスワードなしのデモ会員ログイン）
      if (M === 'GET' && p === '/api/me') { const id = memberOf(req); return send(res, 200, { member: id ? booking.memberView(id) : null }); }
      if (M === 'POST' && p === '/api/login') return send(res, 200, { member: booking.memberView('m_demo') }, { 'set-cookie': 'koma_member=m_demo; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' });
      if (M === 'POST' && p === '/api/logout') return send(res, 200, { ok: true }, { 'set-cookie': 'koma_member=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
      if (M === 'POST' && (m = /^\/api\/me\/(favorites|notify)$/.exec(p))) {
        const id = memberOf(req);
        if (!id) return send(res, 401, { error: 'login_required' });
        const b = await json(req);
        const r = booking.toggleMemberSet(id, m[1], String(b.filmId), !!b.on);
        return r ? send(res, 200, { member: r }) : send(res, 400, { error: 'bad_request' });
      }
      // 運営
      if (p.startsWith('/api/admin')) {
        if (!isAdmin(req)) return send(res, 401, { error: 'admin_only' });
        if (M === 'GET' && p === '/api/admin') return send(res, 200, booking.adminView());
        const b = await json(req);
        const off = officials[b.theaterId];
        if (M === 'POST' && p === '/api/admin/flags' && off) {
          if ('feedFail' in b) off.flags.feedFail = !!b.feedFail;
          if (['ok', 'reject', 'delay'].includes(b.confirmMode)) off.flags.confirmMode = b.confirmMode;
          return send(res, 200, { flags: off.flags });
        }
        if (M === 'POST' && p === '/api/admin/seat' && off) {
          off.setSeatStatus(String(b.showingId), String(b.seatId).toUpperCase(), b.status || null);
          return send(res, 200, { ok: true });
        }
        if (M === 'POST' && p === '/api/admin/resend-event' && off) return send(res, 200, { event: off.resendLastEvent() });
        if (M === 'POST' && p === '/api/admin/reconcile') { await booking.reconcile(); return send(res, 200, { ok: true }); }
        return send(res, 404, { error: 'not_found' });
      }
      return send(res, 404, { error: 'not_found' });
    }

    // ---------- 静的ファイル ----------
    if (M !== 'GET' && M !== 'HEAD') return send(res, 405, { error: 'method_not_allowed' });
    const rel = p === '/' ? '/index.html' : p;
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
    try {
      const data = await fs.readFile(file);
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(M === 'HEAD' ? undefined : data);
    } catch {
      send(res, 404, { error: 'not_found' });
    }
  }

  return { server, booking, officials, close: () => { if (timer) clearInterval(timer); server.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createApp();
  server.listen(port, () => console.log(`Cinedial 映画予約サイト: http://localhost:${port}`));
}
