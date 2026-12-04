import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBooking } from './booking.js';
import { createDemoTheaters } from './demoOfficial.js';
import { renderOfficial } from './officialPages.js';
import { createOfficialFeeds } from './officialFeeds.js';
import { hmac, safeEqual, jstDateStr } from './util.js';
import { createCatalog, REGIONS } from './optima/catalog.js';
import { createReviewStore, validateReview } from './optima/reviews.js';
import { createCustomTheaterStore } from './optima/customTheaters.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

export function createApp({ now, config = {}, demoOptions = {}, reconcileIntervalMs = 2000, feedFetch, demo = process.env.DEMO_THEATERS === '1', catalogOptions = {}, reviewOptions = {}, customTheaterOptions = {} } = {}) {
  const feeds = createOfficialFeeds(feedFetch ? { fetchImpl: feedFetch } : {});
  // 運営が手動で登録する劇場（初期化は非同期なので、catalog には遅延読み込みの窓口を渡す）
  const customReady = createCustomTheaterStore(customTheaterOptions);
  let customStore = null;
  customReady.then((x) => { customStore = x; }, (e) => console.error('劇場の登録先の初期化に失敗しました', e));
  const customProxy = { get version() { return customStore?.version ?? 0; }, all: async () => { try { return await (await customReady).all(); } catch { return []; } } };
  const catalog = createCatalog({ customStore: customProxy, ...catalogOptions });
  const reviewsReady = createReviewStore(reviewOptions);
  reviewsReady.catch((e) => console.error('レビュー保存先の初期化に失敗しました', e));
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
  // 本番（Render）で ADMIN_TOKEN が未設定なら運営画面は誰にも開かない。ローカルの開発・テストでは未設定なら開ける。
  const adminOpen = !adminToken && !process.env.RENDER && process.env.NODE_ENV !== 'production';
  const tokenOk = (t) => !!adminToken && typeof t === 'string' && safeEqual(t, adminToken);
  const isAdmin = (req) => adminOpen || tokenOk(req.headers['x-admin-token']) || tokenOk(cookies(req).koma_admin);
  const loginTries = new Map(); // ip -> { n, reset }


  // ---------- 鑑賞環境：作品 × 全国スクリーン ----------
  const mcodeOf = (f) => {
    const t = f.theaters?.find((x) => x.theaterId === 'toho');
    return (t && /sakuhin_cd=(\d+)/.exec(t.url || '')?.[1]) || (/^toho-(\d+)$/.exec(f.id)?.[1]) || null;
  };
  const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  const sameOrigin = (req) => {
    const origin = req.headers.origin;
    if (!origin) return false;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  };
  const filterParams = (url) => {
    const pref = url.searchParams.get('pref') || '';
    const region = url.searchParams.get('region') || '';
    return {
      pref: REGIONS.some(([, ps]) => ps.includes(pref)) ? pref : undefined,
      region: REGIONS.some(([r]) => r === region) ? region : undefined,
    };
  };
  const brief = (x) => x && ({
    screenId: x.screen.id, screenLabel: x.screen.label, theaterId: x.theater.id, theaterName: x.theater.name, prefecture: x.theater.prefecture,
    edition: x.result.edition, provisional: x.result.provisional, lowerBound: x.result.lowerBound, upperBound: x.result.upperBound, coverage: x.result.coverage, status: x.result.status,
  });

  async function findFilm(id) {
    const ns = await feeds.nowShowing();
    const film = ns.films.find((f) => f.id === id) || ns.upcoming.find((f) => f.id === id);
    return film ? { film, upcoming: !ns.films.includes(film), ns } : null;
  }

  async function optimaRoute(req, res, url, p, M) {
    let m;
    const reviews = await reviewsReady;
    if (M === 'GET' && p === '/api/optima/meta') return send(res, 200, { ...(await catalog.meta()), regions: REGIONS, reviewStore: reviews.kind });
    if (M === 'GET' && p === '/api/optima/films') {
      const ns = await feeds.nowShowing();
      const stats = await reviews.stats();
      const allReviews = await reviews.list({ limit: 10000 });
      const films = [];
      for (const f of ns.films) {
        const mcode = mcodeOf(f);
        const rec = await catalog.recommend({ mcode }, { limit: 1, reviewStats: stats });
        films.push({ ...f, mcode, formats: rec.filmFormats, best: brief(rec.screens[0]), reviewCount: allReviews.filter((r) => r.filmId === f.id).length });
      }
      return send(res, 200, { today: ns.today, films, sources: ns.sources.map(({ films: _f, upcoming: _u, ended: _e, ...s }) => s), meta: await catalog.meta() });
    }
    if (M === 'GET' && (m = /^\/api\/optima\/films\/([\w-]+)$/.exec(p))) {
      const found = await findFilm(m[1]);
      if (!found) return send(res, 404, { error: 'not_found' });
      const { film, upcoming } = found;
      const mcode = mcodeOf(film);
      const stats = await reviews.stats({ filmId: film.id });
      const sort = url.searchParams.get('sort') === 'reviews' ? 'reviews' : 'score';
      const rec = await catalog.recommend({ mcode }, { ...filterParams(url), limit: 60, reviewStats: stats, sort });
      return send(res, 200, {
        film: { ...film, mcode, upcoming }, formats: rec.filmFormats, total: rec.total,
        screens: rec.screens, theaters: rec.theaters.slice(0, 20), meta: rec.meta,
        reviews: await reviews.list({ filmId: film.id, limit: 30 }),
      });
    }
    if (M === 'GET' && p === '/api/optima/theaters') {
      const list = await catalog.theatersList({ ...filterParams(url), q: (url.searchParams.get('q') || '').slice(0, 40), chain: (url.searchParams.get('chain') || '').slice(0, 30) || undefined });
      const stats = await reviews.stats();
      return send(res, 200, {
        theaters: list.map((t) => ({
          id: t.id, name: t.name, chain: t.chain, chainKey: t.chainKey, source: t.source, screenTypes: t.screenTypes || [],
          prefecture: t.prefecture, region: t.region, address: t.address, url: t.url, screenCount: t.screens.length,
          maxSize: (() => { const b = t.screens.filter((s) => s.widthM && s.heightM).sort((x, y) => y.widthM * y.heightM - x.widthM * x.heightM)[0]; return b ? { widthM: b.widthM, heightM: b.heightM } : null; })(),
          seats: t.screens.reduce((n, s) => n + (s.seats || 0), 0),
          maxArea: Math.max(0, ...t.screens.map((s) => (s.widthM && s.heightM ? s.widthM * s.heightM : 0))),
          formats: [...new Set(t.screens.flatMap((s) => s.formats))],
          reviewCount: t.screens.reduce((n, s) => n + (stats.get(s.id)?.count || 0), 0),
        })),
        regions: REGIONS, chains: await catalog.chains(), formatLabels: catalog.formatLabel, meta: await catalog.meta(),
      });
    }
    if (M === 'GET' && (m = /^\/api\/optima\/theaters\/([\w-]+)$/.exec(p))) {
      const t = await catalog.theater(m[1]);
      if (!t) return send(res, 404, { error: 'not_found' });
      const stats = await reviews.stats();
      return send(res, 200, { theater: { ...t, screens: t.screens.map((s) => ({ ...s, reviews: stats.get(s.id) || null })) }, reviews: await reviews.list({ theaterId: t.id, limit: 30 }), meta: await catalog.meta() });
    }
    if (M === 'GET' && (m = /^\/api\/optima\/screens\/([\w-]+)$/.exec(p))) {
      const hit = await catalog.screen(m[1]);
      if (!hit) return send(res, 404, { error: 'not_found' });
      const filmId = url.searchParams.get('film');
      let evaluation = null; let film = null;
      if (filmId) {
        const found = await findFilm(filmId);
        if (found) {
          film = { id: found.film.id, title: found.film.title, mcode: mcodeOf(found.film) };
          const { evaluateScreen } = await import('./optima/scoring.js');
          evaluation = evaluateScreen({ formats: film.mcode ? await catalog.formatsOf(film.mcode) : null }, hit.screen);
        }
      }
      const stats = await reviews.stats();
      return send(res, 200, {
        screen: hit.screen, theater: { id: hit.theater.id, name: hit.theater.name, chain: hit.theater.chain, chainKey: hit.theater.chainKey, source: hit.theater.source, sourceUrl: hit.theater.sourceUrl, prefecture: hit.theater.prefecture, url: hit.theater.url, address: hit.theater.address },
        film, evaluation, reviewStats: stats.get(hit.screen.id) || null, reviews: await reviews.list({ screenId: hit.screen.id, limit: 50 }), meta: await catalog.meta(),
      });
    }
    if (M === 'GET' && p === '/api/reviews') {
      const q = Object.fromEntries(['filmId', 'screenId', 'theaterId'].map((k) => [k, url.searchParams.get(k) || undefined]));
      return send(res, 200, { reviews: await reviews.list({ ...q, limit: Math.min(100, Number(url.searchParams.get('limit')) || 30) }) });
    }
    if (M === 'POST' && p === '/api/reviews') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'bad_origin' });
      const b = await json(req);
      if (b.website) return send(res, 400, { error: 'rejected' }); // 自動投稿よけ（人には見えない欄）
      const { errors, review } = validateReview(b, { today: jstDateStr(now ? now() : Date.now()) });
      const hit = review.screenId ? await catalog.screen(review.screenId) : null;
      if (!hit) errors.screenId = 'スクリーンが見つかりません';
      const found = review.filmId ? await findFilm(review.filmId) : null;
      if (!found) errors.filmId = '上映中・公開予定の作品から選んでください';
      if (Object.keys(errors).length) return send(res, 400, { error: 'validation', errors });
      const r = await reviews.add(review, { ip: clientIp(req), extra: { filmTitle: found.film.title, theaterId: hit.theater.id, theaterName: hit.theater.name, screenLabel: hit.screen.label } });
      if (r.error === 'rate_limited') return send(res, 429, { error: 'rate_limited', message: '短時間に多くの投稿がありました。しばらくしてからお試しください。' });
      if (r.error === 'duplicate') return send(res, 409, { error: 'duplicate', message: '同じ作品・スクリーンのレビューは24時間に1件までです。' });
      return send(res, 201, r);
    }
    return false; // 該当なし
  }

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
      // ---------- 鑑賞環境（Cinema Optima 統合） ----------
      if (p.startsWith('/api/optima/') || p === '/api/reviews' || p.startsWith('/api/reviews/')) {
        if (await optimaRoute(req, res, url, p, M) !== false) return;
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
      if (M === 'POST' && p === '/api/admin/login') {
        const ip = clientIp(req); const t = Date.now(); const st = loginTries.get(ip) || { n: 0, reset: t + 15 * 60e3 };
        if (t > st.reset) { st.n = 0; st.reset = t + 15 * 60e3; }
        if (st.n >= 10) return send(res, 429, { error: 'rate_limited' });
        st.n++; loginTries.set(ip, st);
        if (!sameOrigin(req)) return send(res, 403, { error: 'bad_origin' });
        const b = await json(req);
        if (!tokenOk(String(b.token || ''))) return send(res, 401, { error: 'bad_token' });
        const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
        return send(res, 200, { ok: true }, { 'set-cookie': `koma_admin=${encodeURIComponent(adminToken)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200${secure}` });
      }
      if (M === 'POST' && p === '/api/admin/logout') return send(res, 200, { ok: true }, { 'set-cookie': 'koma_admin=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
      if (p.startsWith('/api/admin')) {
        if (!isAdmin(req)) return send(res, 401, { error: 'admin_only' });
        if (M === 'GET' && p === '/api/admin') return send(res, 200, booking.adminView());
        if (M === 'GET' && p === '/api/admin/reviews') return send(res, 200, { reviews: await (await reviewsReady).list({ includeHidden: true, limit: 200 }) });
        if (M === 'POST' && (m = /^\/api\/admin\/reviews\/([\w-]+)$/.exec(p))) {
          const b = await json(req);
          const r = await (await reviewsReady).setHidden(m[1], !!b.hidden);
          return r ? send(res, 200, { review: r }) : send(res, 404, { error: 'not_found' });
        }
        if (M === 'GET' && p === '/api/admin/theaters') return send(res, 200, { theaters: await (await customReady).all() });
        if ((M === 'POST' || M === 'DELETE') && p.startsWith('/api/admin/theaters') && !sameOrigin(req)) return send(res, 403, { error: 'bad_origin' });
        if (M === 'POST' && p === '/api/admin/theaters') {
          const r = await (await customReady).add(await json(req));
          return r.error ? send(res, 400, { error: 'invalid', message: r.error }) : send(res, 200, { theater: r.theater });
        }
        if (M === 'DELETE' && (m = /^\/api\/admin\/theaters\/(custom-[\w]+)$/.exec(p))) {
          return (await (await customReady).remove(m[1])) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'not_found' });
        }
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

  return { server, booking, officials, catalog, reviewsReady, close: () => { if (timer) clearInterval(timer); server.close(); reviewsReady.then((r) => r.close?.()).catch(() => {}); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createApp();
  server.listen(port, () => console.log(`Cinedial 映画予約サイト: http://localhost:${port}`));
}
