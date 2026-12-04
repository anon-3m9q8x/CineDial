// 本サイトの中核：連携ID・候補・決済・映画館との整合性・予約結果・会員・メール
import { theaters, theaterById, buildFilms } from './catalog.js';
import { jstDateStr, newId, withTimeout, yen } from './util.js';

export const TX_LABEL = {
  processing: '決済処理中',
  payment_failed: '決済失敗（再試行できます）',
  confirming: '予約確認中',
  confirmed: '予約完了',
  refunding: '返金処理中',
  refunded: '予約不成立・返金済み',
  cancelled: 'キャンセル済み・返金済み',
};

/** 決済代行の模擬。同じ冪等キーには同じ結果を返す。 */
export function createMockPsp() {
  const byKey = new Map();
  const payments = new Map();
  return {
    payments,
    async charge({ amount, currency, card, idempotencyKey }) {
      if (byKey.has(idempotencyKey)) return byKey.get(idempotencyKey);
      const digits = String(card || '').replace(/\D/g, '');
      let res;
      if (digits.length < 12) res = { ok: false, error: 'カード番号を確認してください' };
      else if (digits.endsWith('0002')) res = { ok: false, error: 'カードが承認されませんでした（デモ: 末尾0002は承認拒否）' };
      else {
        const p = { id: `pay_${newId(9)}`, amount, currency, status: 'captured', refunded: 0, last4: digits.slice(-4) };
        payments.set(p.id, p);
        res = { ok: true, payment: { ...p } };
      }
      byKey.set(idempotencyKey, res);
      return res;
    },
    async refund(paymentId, amount, idempotencyKey) {
      if (byKey.has(idempotencyKey)) return byKey.get(idempotencyKey);
      const p = payments.get(paymentId);
      const amt = Math.min(amount, p.amount - p.refunded);
      p.refunded += amt;
      if (p.refunded === p.amount) p.status = 'refunded';
      const res = { ok: true, refundId: `re_${newId(9)}`, amount: amt };
      byKey.set(idempotencyKey, res);
      return res;
    },
  };
}

export function createBooking({ officials, demo = true, psp = createMockPsp(), now = () => Date.now(), config = {} }) {
  const cfg = { linkTtlMs: 30 * 60e3, confirmTimeoutMs: 2500, staleMs: 60e3, ...config };
  const films = demo ? buildFilms(jstDateStr(now())) : [];
  const visibleTheaters = theaters.filter((th) => demo || th.kind !== 'demo');
  const filmById = (id) => films.find((f) => f.id === id);
  const links = new Map();
  const txs = new Map();
  const txByHold = new Map();
  const txByToken = new Map();
  const processedEvents = new Set();
  const locks = new Map();
  const outbox = [];
  const members = new Map([['m_demo', { id: 'm_demo', name: 'デモ会員', email: 'member@example.com', favorites: new Set(['f1']), notify: new Set(['f5']), notified: new Set() }]]);

  const official = (theaterId) => officials[theaterId] || null;

  function mail(to, subject, body, txId = null) {
    outbox.unshift({ id: newId(6), to, subject, body, at: now(), txId });
  }

  function log(tx, type, msg) {
    tx.events.push({ at: now(), type, msg });
    tx.updatedAt = now();
  }

  // ---------- 上映情報 ----------
  async function schedule(date) {
    const result = [];
    for (const th of visibleTheaters) {
      const entry = { theater: publicTheater(th), showings: [], error: null, fetchedAt: null };
      const off = official(th.id);
      if (th.capabilities.schedule && off) {
        try {
          entry.showings = (await off.listShowings(date)).map((s) => ({ ...s, availability: s.salesOpen ? s.availability : { level: 'closed', label: '販売終了' } }));
          entry.fetchedAt = now();
          entry.adultPrice = off.priceTable.tickets.find((t) => t.code === 'adult').price;
          entry.formatSurcharge = off.priceTable.formatSurcharge;
        } catch {
          entry.error = '上映情報を取得できませんでした。公式サイトでご確認ください。';
        }
      }
      result.push(entry);
    }
    return { date, films, theaters: result };
  }

  function publicTheater(th) {
    const { id, name, area, kind, entryUrl, entryLabel, entryGuide, capabilities, connection, changePolicy } = th;
    return { id, name, area, kind, entryUrl, entryLabel, entryGuide, capabilities, connection, changePolicy };
  }

  async function availability(showingId) {
    const thId = showingId.split('_')[0];
    const th = theaterById(thId); const off = official(thId);
    if (!th || !off) return { status: 404 };
    try {
      const a = await off.getAvailability(showingId);
      if (!a) return { status: 404 };
      return { status: 200, body: { ...a, theater: publicTheater(th), film: filmById(a.showing.filmId), staleMs: cfg.staleMs } };
    } catch {
      return { status: 502, body: { error: 'fetch_failed', message: '最新の空席は公式サイトで確認してください', theater: publicTheater(th) } };
    }
  }

  // ---------- 公式サイトへの引き継ぎ ----------
  async function handoff({ showingId, tickets = {}, seats = [], memberId = null, origin = '' }) {
    const thId = showingId.split('_')[0];
    const th = theaterById(thId); const off = official(thId);
    if (!th || !off) return { status: 404, body: { error: 'not_found' } };
    if (!th.capabilities.deepLink) {
      return { status: 200, body: { mode: 'schedule', url: th.entryUrl, message: '指定の上映回は開けません。公式の上映時刻表で上映回を選び直してください。' } };
    }
    // 移動直前に該当回の状況を再照会
    let a;
    try { a = await off.getAvailability(showingId); } catch {
      return { status: 502, body: { error: 'fetch_failed', message: '最新の空席を確認できませんでした。公式サイトで確認してください。' } };
    }
    if (!a.salesOpen) return { status: 409, body: { error: 'not_on_sale', message: 'この上映回の販売は終了しました。' } };
    const map = new Map((a.seats || []).map((s) => [s.id, s]));
    const unavailable = seats.filter((id) => map.get(id)?.status !== 'available');
    if (unavailable.length) {
      return { status: 409, body: { error: 'seat_taken', unavailable, message: `選択した席（${unavailable.join('・')}）は埋まりました。最新の空席から選び直してください。`, availability: a } };
    }
    const candidate = off.quote(a.showing, tickets, seats);
    const linkId = newId(24);
    const passSeats = th.capabilities.seatHandoff ? seats : [];
    const passTickets = th.capabilities.ticketHandoff ? tickets : {};
    const ses = await off.createSession({ showingId, tickets: passTickets, seats: passSeats, linkId, returnUrl: `${origin}/#/pay/${linkId}` });
    links.set(linkId, { id: linkId, theaterId: thId, showingId, candidate: { tickets, seats: [...seats].sort(), total: candidate.total, items: candidate.items, surcharges: candidate.surcharges }, session: ses.session, memberId, createdAt: now(), expiresAt: now() + cfg.linkTtlMs });
    return { status: 200, body: { mode: 'session', url: ses.url, linkId, expiresAt: now() + cfg.linkTtlMs } };
  }

  // ---------- 支払い ----------
  function diffOf(link, hold) {
    const c = link.candidate;
    const seatsChanged = c.seats.length > 0 && c.seats.join(',') !== hold.seats.join(',');
    const totalChanged = c.total !== hold.total;
    if (!seatsChanged && !totalChanged) return null;
    return { seatsChanged, totalChanged, before: { seats: c.seats, total: c.total }, after: { seats: hold.seats, total: hold.total } };
  }

  function showingInfo(theaterId, showingId) {
    const sh = official(theaterId)?.getShowing(showingId);
    return sh ? { ...sh, film: filmById(sh.filmId) } : null;
  }

  async function checkout(linkId) {
    const link = links.get(linkId);
    if (!link) return { state: 'invalid_link', message: '連携IDが無効です。上映回の選択からやり直してください。' };
    const th = theaterById(link.theaterId);
    const base = { theater: publicTheater(th), showing: showingInfo(link.theaterId, link.showingId), candidate: link.candidate };
    const existing = [...txs.values()].find((t) => t.linkId === linkId && t.status !== 'payment_failed');
    if (existing) return { ...base, state: 'transaction', tx: txView(existing) };
    if (link.expiresAt <= now()) return { ...base, state: 'link_expired', message: '連携IDの有効期限が切れました。上映回の選択からやり直してください。' };
    const off = official(link.theaterId);
    const hold = await off.getHoldBySession(link.session); // サーバー間照会
    if (!hold) return { ...base, state: 'no_hold', message: '映画館の公式サイトで仮押さえが完了していません。', officialUrl: `/official/${link.theaterId}/booking?session=${encodeURIComponent(link.session)}` };
    if (hold.status !== 'held') return { ...base, state: 'hold_expired', message: '仮押さえの期限が切れました。座席の選択からやり直してください。' };
    const failed = [...txs.values()].find((t) => t.linkId === linkId);
    return { ...base, state: 'ready', hold: holdView(hold), diff: diffOf(link, hold), lastError: failed?.lastError || null };
  }

  const holdView = (h) => ({ holdId: h.holdId, seats: h.seats, items: h.items, surcharges: h.surcharges, total: h.total, currency: h.currency, expiresAt: h.expiresAt });

  async function pay(linkId, { email, card, expectedTotal, acceptDiff, idempotencyKey, memberId }) {
    const link = links.get(linkId);
    if (!link) return { status: 404, body: { error: 'invalid_link' } };
    if (!idempotencyKey) return { status: 400, body: { error: 'idempotency_key_required' } };
    const th = theaterById(link.theaterId);
    if (!th.capabilities.onsitePayment) return { status: 409, body: { error: 'payment_not_supported', message: 'この映画館は本サイト決済の対象外です。' } };

    // 同じ連携IDの決済は直列化（連打・再読込対策）
    const lockKey = link.id;
    while (locks.has(lockKey)) await locks.get(lockKey);
    let release;
    locks.set(lockKey, new Promise((r) => { release = r; }));
    try {
      return await payLocked(link, th, { email, card, expectedTotal, acceptDiff, idempotencyKey, memberId });
    } finally {
      locks.delete(lockKey); release();
    }
  }

  async function payLocked(link, th, { email, card, expectedTotal, acceptDiff, idempotencyKey, memberId }) {
    const off = official(link.theaterId);
    const existing = [...txs.values()].find((t) => t.linkId === link.id && t.status !== 'payment_failed');
    if (existing) return { status: 200, body: { duplicate: true, tx: txView(existing) } };
    if (link.expiresAt <= now()) return { status: 410, body: { error: 'link_expired', message: '連携IDの有効期限が切れました。' } };

    // 決済開始時にサーバー間で仮予約ID・金額・通貨・有効期限を再確認
    const sesHold = await off.getHoldBySession(link.session);
    const hold = sesHold && await off.getHold(sesHold.holdId);
    if (!hold) return { status: 409, body: { error: 'no_hold', message: '座席が確保されていないため、支払いを開始できません。' } };
    if (hold.status !== 'held' || hold.expiresAt <= now()) return { status: 409, body: { error: 'hold_expired', message: '仮押さえの期限が切れました。座席の選択からやり直してください。' } };
    if (hold.currency !== 'JPY') return { status: 409, body: { error: 'currency_mismatch' } };
    if (Number(expectedTotal) !== hold.total) return { status: 409, body: { error: 'amount_changed', message: `支払金額が ${yen(hold.total)} に変わりました。内容を確認してください。`, hold: holdView(hold) } };
    if (diffOf(link, hold) && !acceptDiff) return { status: 409, body: { error: 'diff_unconfirmed', message: '候補表示時からの変更点を確認してください。' } };
    const member = memberId ? members.get(memberId) : null;
    const to = member?.email || String(email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { status: 400, body: { error: 'email_required', message: '確認メールの送信先を入力してください。' } };

    const holdKey = `${link.theaterId}:${hold.holdId}`;
    let tx = txByHold.get(holdKey) && txs.get(txByHold.get(holdKey));
    if (!tx) {
      tx = { id: `tx_${newId(9)}`, linkId: link.id, theaterId: link.theaterId, showingId: link.showingId, holdId: hold.holdId,
        memberId: member?.id || null, email: to, guestToken: newId(18), amount: hold.total, currency: hold.currency,
        seats: hold.seats, items: hold.items, surcharges: hold.surcharges, status: 'processing', payment: null, refunds: [],
        reservation: null, attempts: 0, events: [], createdAt: now(), updatedAt: now(), lastError: null };
      txs.set(tx.id, tx); txByHold.set(holdKey, tx.id); txByToken.set(tx.guestToken, tx.id);
    }
    tx.attempts++; tx.status = 'processing'; tx.email = to;
    log(tx, 'payment.started', `決済開始（${yen(hold.total)}）`);
    const charge = await psp.charge({ amount: hold.total, currency: hold.currency, card, idempotencyKey: `${holdKey}:${idempotencyKey}` });
    if (!charge.ok) {
      tx.status = 'payment_failed'; tx.lastError = charge.error;
      log(tx, 'payment.failed', charge.error);
      return { status: 402, body: { error: 'payment_failed', message: `${charge.error}。仮押さえ期限内であれば再試行できます。`, tx: txView(tx) } };
    }
    tx.payment = charge.payment; tx.lastError = null;
    tx.status = 'confirming';
    log(tx, 'payment.captured', `決済完了（${charge.payment.id}）→ 映画館へ決済結果を通知`);
    try {
      const r = await withTimeout(off.confirm(hold.holdId, { paymentId: charge.payment.id, amount: hold.total }), cfg.confirmTimeoutMs);
      await applyResult(tx, r, 'confirm');
    } catch {
      log(tx, 'theater.pending', '映画館の応答待ち。結果を照会します（再請求はしません）。');
      if (!tx.mailedPending) { tx.mailedPending = true; mail(tx.email, '【Cinedial】予約確認中のお知らせ', `お支払いを受け付けました。映画館での予約成立を確認しています。\n状況: ${txUrl(tx)}`, tx.id); }
    }
    return { status: 200, body: { tx: txView(tx) } };
  }

  const txUrl = (tx) => `/#/r/${tx.guestToken}`;

  async function applyResult(tx, r, via) {
    if (!r || r.status === 'processing' || r.status === 'held' || r.status === 'unknown') return false;
    if (tx.status !== 'confirming') return false; // 既に確定済み・返金済みは重ねて処理しない
    if (r.status === 'confirmed') {
      tx.status = 'confirmed';
      tx.reservation = { no: r.reservationNo, ticketUrl: r.ticketUrl };
      log(tx, 'reservation.confirmed', `予約成立（公式予約番号 ${r.reservationNo}・${via}）`);
      const sh = showingInfo(tx.theaterId, tx.showingId);
      mail(tx.email, `【Cinedial】ご予約完了 ${sh.film.title} ${sh.date} ${sh.time}`,
        `${theaterById(tx.theaterId).name} ${sh.screen}\n座席: ${tx.seats.join('・')}\nお支払い: ${yen(tx.amount)}\n公式予約番号: ${r.reservationNo}\nチケット: ${r.ticketUrl}\n予約詳細: ${txUrl(tx)}`, tx.id);
      return true;
    }
    if (r.status === 'rejected') {
      tx.status = 'refunding';
      log(tx, 'reservation.rejected', `予約不成立: ${r.reason}`);
      const rf = await psp.refund(tx.payment.id, tx.amount, `refund:${tx.id}:full`);
      tx.refunds.push({ id: rf.refundId, amount: rf.amount, reason: '予約不成立', at: now() });
      tx.status = 'refunded';
      log(tx, 'payment.refunded', `決済取消・返金 ${yen(rf.amount)}`);
      mail(tx.email, '【Cinedial】予約不成立と返金のお知らせ', `映画館で予約が成立しなかったため、${yen(rf.amount)} を返金しました。\n理由: ${r.reason}\n詳細: ${txUrl(tx)}`, tx.id);
      return true;
    }
    return false;
  }

  /** 映画館からの通知（同じイベントIDは一度だけ処理） */
  async function handleTheaterEvent(theaterId, evt) {
    if (!evt?.id) return { ok: false, error: 'invalid' };
    const key = `${theaterId}:${evt.id}`;
    if (processedEvents.has(key)) return { ok: true, duplicate: true };
    processedEvents.add(key);
    const txId = txByHold.get(`${theaterId}:${evt.holdId}`);
    const tx = txId && txs.get(txId);
    if (!tx) return { ok: true, ignored: true };
    switch (evt.type) {
      case 'reservation.confirmed':
        await applyResult(tx, { status: 'confirmed', reservationNo: evt.reservationNo, ticketUrl: evt.ticketUrl }, '映画館からの通知'); break;
      case 'reservation.rejected':
        await applyResult(tx, { status: 'rejected', reason: evt.reason }, '映画館からの通知'); break;
      case 'reservation.cancelled': {
        if (tx.status !== 'confirmed') break;
        const rf = await psp.refund(tx.payment.id, evt.refundAmount, `refund:${tx.id}:cancel:${evt.reservationNo}`);
        tx.refunds.push({ id: rf.refundId, amount: rf.amount, reason: 'キャンセル', at: now() });
        tx.status = 'cancelled';
        log(tx, 'reservation.cancelled', `公式予約詳細でキャンセル。返金 ${yen(rf.amount)}（手数料 ${yen(evt.fee || 0)}）`);
        mail(tx.email, '【Cinedial】キャンセルと返金のお知らせ', `予約 ${evt.reservationNo} のキャンセルを映画館で確認し、${yen(rf.amount)} を返金しました。`, tx.id);
        break;
      }
      case 'reservation.changed': {
        if (tx.status !== 'confirmed') break;
        tx.seats = evt.seats;
        log(tx, 'reservation.changed', `公式予約詳細で座席変更 → ${evt.seats.join('・')}`);
        if (evt.refundAmount > 0) {
          const rf = await psp.refund(tx.payment.id, evt.refundAmount, `refund:${tx.id}:change:${evt.id}`);
          tx.refunds.push({ id: rf.refundId, amount: rf.amount, reason: '変更差額', at: now() });
          log(tx, 'payment.partial_refund', `差額返金 ${yen(rf.amount)}`);
        }
        tx.amount = evt.total;
        mail(tx.email, '【Cinedial】予約内容変更のお知らせ', `座席が ${evt.seats.join('・')} に変更されました。チケット表示を更新しました。`, tx.id);
        break;
      }
      default: break;
    }
    return { ok: true };
  }

  /** 結果不明の取引を映画館に照会（タブを閉じてもサーバー側で照合） */
  async function reconcile() {
    for (const tx of txs.values()) {
      if (tx.status !== 'confirming') continue;
      const off = official(tx.theaterId);
      try {
        const r = await off.getResult(tx.holdId);
        if (r.status === 'held') {
          // 決済結果通知が届いていない → 冪等な確定要求を再送
          off.confirm(tx.holdId, { paymentId: tx.payment.id, amount: tx.amount }).then((res) => applyResult(tx, res, '再照会')).catch(() => {});
        } else {
          await applyResult(tx, r, '予約結果照会');
        }
      } catch { /* 次回再照会 */ }
    }
    // 上映開始通知（会員・公開日到来）
    const today = jstDateStr(now());
    for (const m of members.values()) {
      for (const fid of m.notify) {
        const f = filmById(fid);
        if (f && f.releaseDate <= today && !m.notified.has(fid)) {
          m.notified.add(fid);
          mail(m.email, `【Cinedial】「${f.title}」の上映が始まりました`, '上映時刻は各映画館の公式サイトでご確認ください。');
        }
      }
    }
  }

  function txView(tx) {
    const th = theaterById(tx.theaterId);
    return {
      id: tx.id, status: tx.status, statusLabel: TX_LABEL[tx.status], theater: publicTheater(th), showing: showingInfo(tx.theaterId, tx.showingId),
      seats: tx.seats, items: tx.items, surcharges: tx.surcharges, amount: tx.amount, currency: tx.currency,
      payment: tx.payment ? { id: tx.payment.id, last4: tx.payment.last4 } : null, refunds: tx.refunds, reservation: tx.reservation,
      guestToken: tx.guestToken, events: tx.events, lastError: tx.lastError, createdAt: tx.createdAt, updatedAt: tx.updatedAt,
      officialDetailUrl: tx.reservation ? `/official/${tx.theaterId}/reservation/${tx.reservation.no}` : null,
      mails: outbox.filter((m) => m.txId === tx.id),
    };
  }

  function reservationByToken(token) {
    const id = txByToken.get(token);
    return id ? txView(txs.get(id)) : null;
  }

  function memberView(id) {
    const m = members.get(id);
    if (!m) return null;
    return { id: m.id, name: m.name, email: m.email, favorites: [...m.favorites], notify: [...m.notify],
      reservations: [...txs.values()].filter((t) => t.memberId === id).sort((a, b) => b.createdAt - a.createdAt).map(txView) };
  }

  function toggleMemberSet(id, field, filmId, on) {
    const m = members.get(id);
    if (!m || !filmById(filmId)) return null;
    if (on) m[field].add(filmId); else m[field].delete(filmId);
    return memberView(id);
  }

  function adminView() {
    return {
      theaters: visibleTheaters.map((th) => ({ ...publicTheater(th), flags: official(th.id)?.flags || null })),
      transactions: [...txs.values()].sort((a, b) => b.createdAt - a.createdAt).map((tx) => ({ ...txView(tx), memberId: tx.memberId, email: tx.email, holdId: tx.holdId, attempts: tx.attempts })),
      outbox: outbox.slice(0, 50),
      links: links.size,
    };
  }

  return { films, schedule, availability, handoff, checkout, pay, handleTheaterEvent, reconcile, reservationByToken, memberView, toggleMemberSet, adminView, members, txs, links, outbox, cfg, psp };
}
