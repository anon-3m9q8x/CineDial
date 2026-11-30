// 映画館側の「公式予約システム」を模擬するモジュール（接続テスト用）。
// 本サイトとは別システムという前提で、上映回・料金・座席在庫・仮押さえ・予約番号を管理する。
import { addDays, hash01, jstDateStr, jstMs, newId } from './util.js';

const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const COLS = 14;
const AISLES = [3, 11]; // この番号の席の右に通路

export function createDemoOfficial({ theaterId, name, mode, schedule, priceTable, now = () => Date.now(), holdTtlMs = 10 * 60e3, salesCloseMin = 20 }) {
  const flags = {
    feedFail: false,          // 上映回・空席の取得に失敗する
    confirmMode: 'ok',        // ok | reject | delay
    confirmDelayMs: 6000,
  };
  const overrides = new Map();   // showingId -> Map(seatId -> status)
  const holds = new Map();       // holdId -> hold
  const sessions = new Map();    // sessionToken -> session
  const reservations = new Map(); // reservationNo -> reservation
  const listeners = new Set();
  let eventSeq = 0;

  function emit(type, payload) {
    const evt = { id: `${theaterId}-evt-${++eventSeq}-${newId(4)}`, type, at: now(), ...payload };
    for (const fn of listeners) setTimeout(() => fn(evt), 0);
    return evt;
  }

  function showingsForDate(date) {
    const list = [];
    for (const s of schedule) {
      if (s.from && date < s.from) continue;
      for (const time of s.times) {
        const id = `${theaterId}_${date.replaceAll('-', '')}_${time.replace(':', '')}_${s.screenNo}`;
        list.push({ id, theaterId, filmId: s.film, date, time, startAt: jstMs(date, time), screen: `スクリーン${s.screenNo}`, format: s.format, lang: s.lang });
      }
    }
    return list.sort((a, b) => a.startAt - b.startAt);
  }

  function getShowing(id) {
    const m = /^(.+)_(\d{8})_(\d{4})_(\d+)$/.exec(id || '');
    if (!m || m[1] !== theaterId) return null;
    const date = `${m[2].slice(0, 4)}-${m[2].slice(4, 6)}-${m[2].slice(6)}`;
    return showingsForDate(date).find((s) => s.id === id) || null;
  }

  function salesOpen(sh) { return sh.startAt - now() > salesCloseMin * 60e3; }

  function expireHolds() {
    for (const h of holds.values()) {
      if (h.status === 'held' && h.expiresAt <= now()) h.status = 'expired';
    }
  }

  function seatStatus(showingId, seatId) {
    const o = overrides.get(showingId)?.get(seatId);
    if (o) return o;
    for (const h of holds.values()) {
      if (h.showingId === showingId && h.seats.includes(seatId)) {
        if (h.status === 'held') return 'held';
        if (h.status === 'confirmed') return 'sold';
      }
    }
    const row = seatId[0]; const col = Number(seatId.slice(1));
    if (row === 'A' && col <= 2) return 'blocked';
    const r = hash01(`${showingId}:${seatId}`);
    if (r < 0.26) return 'sold';
    if (r < 0.29) return 'held';
    if (r < 0.31) return 'unknown';
    return 'available';
  }

  function seatMap(showingId) {
    expireHolds();
    const seats = [];
    for (const row of ROWS) {
      for (let c = 1; c <= COLS; c++) {
        const id = `${row}${c}`;
        seats.push({ id, row, col: c, premium: row === 'H', aisleAfter: AISLES.includes(c), status: seatStatus(showingId, id) });
      }
    }
    return seats;
  }

  function congestion(showingId) {
    const r = hash01(`cong:${showingId}`);
    if (r < 0.15) return { level: 'full', label: '満席', remaining: 0 };
    if (r < 0.4) return { level: 'few', label: '残りわずか', remaining: r < 0.3 ? Math.floor(r * 30) + 1 : null };
    return { level: 'available', label: '空席あり', remaining: null };
  }

  function summary(sh) {
    if (mode === 'seats') {
      const seats = seatMap(sh.id).filter((s) => s.status !== 'blocked');
      const free = seats.filter((s) => s.status === 'available').length;
      const level = free === 0 ? 'full' : free <= 12 ? 'few' : 'available';
      return { level, label: { full: '満席', few: '残りわずか', available: '空席あり' }[level], remaining: free };
    }
    return congestion(sh.id);
  }

  function quote(sh, tickets, seats) {
    const items = [];
    let count = 0;
    for (const t of priceTable.tickets) {
      const qty = Number(tickets?.[t.code] || 0);
      if (qty > 0) { items.push({ code: t.code, label: t.label, unitPrice: t.price, qty, subtotal: t.price * qty }); count += qty; }
    }
    const surcharges = [];
    const fmt = priceTable.formatSurcharge[sh.format];
    if (fmt && count) surcharges.push({ label: `${sh.format}料金`, unitPrice: fmt, qty: count, subtotal: fmt * count });
    const premiumCount = (seats || []).filter((id) => id.startsWith('H')).length;
    if (premiumCount) surcharges.push({ label: priceTable.premiumSeat.label, unitPrice: priceTable.premiumSeat.price, qty: premiumCount, subtotal: priceTable.premiumSeat.price * premiumCount });
    const total = [...items, ...surcharges].reduce((a, b) => a + b.subtotal, 0);
    return { items, surcharges, total, currency: 'JPY', count };
  }

  // ---- 公式が提供する「API」 ----
  const api = {
    theaterId, name, mode, flags, priceTable, holdTtlMs,

    async listShowings(date) {
      if (flags.feedFail) throw new Error('feed unavailable');
      return showingsForDate(date).map((sh) => ({ ...sh, salesOpen: salesOpen(sh), availability: summary(sh) }));
    },

    getShowing,
    __sync(date) { return showingsForDate(date).map((sh) => ({ ...sh, salesOpen: salesOpen(sh), availability: summary(sh) })); },

    async getAvailability(showingId) {
      if (flags.feedFail) throw new Error('feed unavailable');
      const sh = getShowing(showingId);
      if (!sh) return null;
      const base = { showing: sh, salesOpen: salesOpen(sh), prices: priceTable, fetchedAt: now(), source: `${name} 公式予約システム` };
      if (mode === 'seats') return { ...base, type: 'seats', seats: seatMap(showingId), summary: summary(sh) };
      return { ...base, type: 'congestion', summary: summary(sh) };
    },

    /** 上映回を直接開くための予約セッションを発行（本サイトの連携IDと希望を受け取る） */
    async createSession({ showingId, tickets, seats, linkId, returnUrl }) {
      const sh = getShowing(showingId);
      if (!sh || !salesOpen(sh)) throw Object.assign(new Error('not on sale'), { code: 'NOT_ON_SALE' });
      const token = newId(18);
      sessions.set(token, { token, showingId, tickets: tickets || {}, seats: seats || [], linkId, returnUrl, createdAt: now(), holdId: null });
      return { session: token, url: `/official/${theaterId}/booking?session=${encodeURIComponent(token)}` };
    },

    getSession(token) { return sessions.get(token) || null; },

    /** 公式画面で席・券種を確定して仮押さえする */
    hold(sessionToken, { tickets, seats }) {
      expireHolds();
      const ses = sessions.get(sessionToken);
      if (!ses) return { ok: false, error: 'セッションが見つかりません' };
      const sh = getShowing(ses.showingId);
      if (!salesOpen(sh)) return { ok: false, error: 'この上映回の販売は終了しました' };
      const q = quote(sh, tickets, seats);
      if (q.count === 0) return { ok: false, error: '券種と枚数を選んでください' };
      if (q.count !== seats.length) return { ok: false, error: `座席を${q.count}席選んでください` };
      // 以前の仮押さえは解放
      if (ses.holdId) { const old = holds.get(ses.holdId); if (old?.status === 'held') old.status = 'released'; }
      const taken = seats.filter((id) => seatStatus(sh.id, id) !== 'available');
      if (taken.length) return { ok: false, error: `選択した席（${taken.join('・')}）は確保できませんでした。別の席を選んでください。`, taken };
      const holdId = `H${newId(9)}`;
      const hold = { holdId, showingId: sh.id, seats: [...seats].sort(), tickets, ...q, status: 'held', createdAt: now(), expiresAt: now() + holdTtlMs, session: sessionToken, confirmCalls: 0 };
      holds.set(holdId, hold);
      ses.holdId = holdId;
      return { ok: true, hold };
    },

    async getHoldBySession(token) {
      expireHolds();
      const ses = sessions.get(token);
      if (!ses?.holdId) return null;
      return structuredClone(holds.get(ses.holdId));
    },

    async getHold(holdId) { expireHolds(); const h = holds.get(holdId); return h ? structuredClone(h) : null; },

    /** 本サイトからの決済結果通知 → 予約確定（同じ仮押さえに対しては冪等） */
    async confirm(holdId, { paymentId, amount }) {
      expireHolds();
      const h = holds.get(holdId);
      if (!h) return { status: 'rejected', reason: '仮押さえが見つかりません' };
      h.confirmCalls++;
      if (h.status === 'confirmed') return { status: 'confirmed', reservationNo: h.reservationNo, ticketUrl: h.ticketUrl };
      if (h.status === 'rejected') return { status: 'rejected', reason: h.reason };
      if (h.pending) return h.pending; // 処理中の確定要求に相乗り
      const finish = () => {
        expireHolds();
        if (h.status === 'confirmed') return { status: 'confirmed', reservationNo: h.reservationNo, ticketUrl: h.ticketUrl };
        let reason = null;
        if (h.status !== 'held') reason = '仮押さえの期限が切れています';
        else if (amount !== h.total) reason = '金額が一致しません';
        else if (flags.confirmMode === 'reject') reason = '映画館側で予約が成立しませんでした（デモ: 予約不成立モード）';
        if (reason) {
          h.status = 'rejected'; h.reason = reason;
          emit('reservation.rejected', { holdId, reason });
          return { status: 'rejected', reason };
        }
        const no = `DC${String(Math.floor(hash01(holdId) * 1e8)).padStart(8, '0')}`;
        h.status = 'confirmed'; h.reservationNo = no; h.paymentId = paymentId;
        h.ticketUrl = `/official/${theaterId}/ticket/${no}`;
        reservations.set(no, h);
        emit('reservation.confirmed', { holdId, reservationNo: no, ticketUrl: h.ticketUrl });
        return { status: 'confirmed', reservationNo: no, ticketUrl: h.ticketUrl };
      };
      if (flags.confirmMode === 'delay') {
        h.pending = new Promise((res) => setTimeout(() => { delete h.pending; res(finish()); }, flags.confirmDelayMs));
        return h.pending;
      }
      return finish();
    },

    /** 予約結果照会 */
    async getResult(holdId) {
      expireHolds();
      const h = holds.get(holdId);
      if (!h) return { status: 'unknown' };
      if (h.status === 'confirmed') return { status: 'confirmed', reservationNo: h.reservationNo, ticketUrl: h.ticketUrl, seats: h.seats, total: h.total };
      if (h.status === 'rejected' || h.status === 'expired' || h.status === 'released') return { status: 'rejected', reason: h.reason || '仮押さえの期限が切れています' };
      return { status: h.pending ? 'processing' : 'held' };
    },

    getReservation(no) { return reservations.get(no) || null; },

    /** 公式予約詳細でのキャンセル */
    cancel(no) {
      const h = reservations.get(no);
      if (!h || h.status !== 'confirmed') return { ok: false, error: 'キャンセルできる予約がありません' };
      const sh = getShowing(h.showingId);
      if (sh.startAt - now() < 30 * 60e3) return { ok: false, error: '受付期限（上映開始30分前）を過ぎています' };
      h.status = 'cancelled';
      const evt = emit('reservation.cancelled', { holdId: h.holdId, reservationNo: no, refundAmount: h.total, fee: 0 });
      return { ok: true, evt };
    },

    /** 公式予約詳細での座席変更（同一価格帯のみ） */
    changeSeats(no, newSeats) {
      const h = reservations.get(no);
      if (!h || h.status !== 'confirmed') return { ok: false, error: '変更できる予約がありません' };
      const sh = getShowing(h.showingId);
      if (sh.startAt - now() < 30 * 60e3) return { ok: false, error: '受付期限（上映開始30分前）を過ぎています' };
      if (newSeats.length !== h.seats.length) return { ok: false, error: `${h.seats.length}席を選んでください` };
      const taken = newSeats.filter((id) => !h.seats.includes(id) && seatStatus(sh.id, id) !== 'available');
      if (taken.length) return { ok: false, error: `${taken.join('・')} は選択できません` };
      const q = quote(sh, h.tickets, newSeats);
      if (q.total > h.total) return { ok: false, error: '差額が発生する変更は窓口で承ります（デモ）' };
      const prevTotal = h.total;
      Object.assign(h, { seats: [...newSeats].sort(), items: q.items, surcharges: q.surcharges, total: q.total });
      const evt = emit('reservation.changed', { holdId: h.holdId, reservationNo: no, seats: h.seats, total: q.total, refundAmount: prevTotal - q.total });
      return { ok: true, evt };
    },

    seatMap, quote, salesOpen,

    // ---- 運営テスト用 ----
    setSeatStatus(showingId, seatId, status) {
      if (!overrides.has(showingId)) overrides.set(showingId, new Map());
      if (status) overrides.get(showingId).set(seatId, status); else overrides.get(showingId).delete(seatId);
    },
    /** 直近のイベントを再送する（通知の重複処理テスト） */
    resendLastEvent() { return lastEvt ? (listeners.forEach((fn) => fn(lastEvt)), lastEvt) : null; },
    onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    expireHold(holdId) { const h = holds.get(holdId); if (h) h.expiresAt = now() - 1; expireHolds(); },
    holds,
  };
  let lastEvt = null;
  api.onEvent((e) => { lastEvt = e; });
  return api;
}

export function createDemoTheaters(opts = {}) {
  const chuo = createDemoOfficial({
    theaterId: 'demo-chuo', name: 'デモシネマ 中央', mode: 'seats', ...opts,
    schedule: [
      { screenNo: 1, format: 'IMAX', film: 'f1', lang: '字幕', times: ['10:00', '18:45'] },
      { screenNo: 1, format: 'IMAX', film: 'f1', lang: '吹替', times: ['14:30'] },
      { screenNo: 2, format: '2D', film: 'f2', lang: '字幕', times: ['11:20', '16:00', '20:10'] },
      { screenNo: 3, format: '2D', film: 'f3', lang: '日本語', times: ['09:40', '13:10', '17:30'] },
      { screenNo: 4, format: '2D', film: 'f4', lang: '日本語', times: ['12:00', '15:20'] },
      { screenNo: 4, format: '2D', film: 'f5', lang: '字幕', times: ['19:30'], from: addDays(jstDateStr((opts.now || Date.now)()), 3) },
    ],
    priceTable: {
      tickets: [
        { code: 'adult', label: '一般', price: 2000 },
        { code: 'student', label: '大学生等', price: 1500 },
        { code: 'youth', label: '中・高校生', price: 1000 },
        { code: 'child', label: '小学生・幼児', price: 1000 },
        { code: 'senior', label: 'シニア（60歳以上）', price: 1300 },
      ],
      formatSurcharge: { IMAX: 600 },
      premiumSeat: { label: 'プレミアシート（H列）', price: 1000 },
    },
  });
  const kita = createDemoOfficial({
    theaterId: 'demo-kita', name: 'デモシネマ 北口', mode: 'congestion', ...opts,
    schedule: [
      { screenNo: 1, format: '2D', film: 'f1', lang: '吹替', times: ['10:30', '15:00'] },
      { screenNo: 1, format: '2D', film: 'f1', lang: '字幕', times: ['19:40'] },
      { screenNo: 2, format: '2D', film: 'f2', lang: '字幕', times: ['14:30'] },
      { screenNo: 2, format: '2D', film: 'f3', lang: '日本語', times: ['11:50', '18:20'] },
      { screenNo: 3, format: '2D', film: 'f4', lang: '日本語', times: ['12:40', '16:10'] },
    ],
    priceTable: {
      tickets: [
        { code: 'adult', label: '一般', price: 1900 },
        { code: 'student', label: '大学生等', price: 1500 },
        { code: 'youth', label: '中・高校生', price: 1000 },
        { code: 'child', label: '小学生・幼児', price: 1000 },
        { code: 'senior', label: 'シニア（60歳以上）', price: 1200 },
      ],
      formatSurcharge: {},
      premiumSeat: { label: 'プレミアシート', price: 0 },
    },
  });
  // 公開予定作品（f5）は公開日から上映
  return { 'demo-chuo': chuo, 'demo-kita': kita };
}

export { addDays, jstDateStr };
