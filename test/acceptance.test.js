// 仕様書「受入テスト」1〜7 を API レベルで検証する
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { addDays, jstDateStr } from '../src/util.js';

let app; let base;
const tomorrow = addDays(jstDateStr(), 1);

before(async () => {
  app = createApp({ demo: true, reconcileIntervalMs: 0, config: { confirmTimeoutMs: 150 }, demoOptions: {} });
  app.officials['demo-chuo'].flags.confirmDelayMs = 400;
  await new Promise((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => app.close());

const chuo = () => app.officials['demo-chuo'];
const reset = () => Object.assign(chuo().flags, { feedFail: false, confirmMode: 'ok' });

async function call(method, path, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

async function schedule(date = tomorrow) { return (await call('GET', `/api/schedule?date=${date}`)).data; }
async function showingOf(theaterId, pred = () => true, date = tomorrow) {
  const s = await schedule(date);
  return s.theaters.find((t) => t.theater.id === theaterId).showings.find(pred);
}
async function freeSeats(showingId, n, exclude = []) {
  const a = (await call('GET', `/api/showings/${showingId}/availability`)).data;
  return a.seats.filter((s) => s.status === 'available' && !s.premium && !exclude.includes(s.id)).slice(0, n).map((s) => s.id);
}

/** 本サイト → 公式サイト（仮押さえ・「支払いに進む」）→ 本サイト まで */
async function bookUntilReturn(showingId, { tickets = { adult: 2 }, seats, officialSeats } = {}) {
  seats ||= await freeSeats(showingId, 2);
  const h = await call('POST', '/api/handoff', { showingId, tickets, seats });
  assert.equal(h.status, 200, JSON.stringify(h.data));
  const form = new URLSearchParams({ session: new URL(base + h.data.url).searchParams.get('session') });
  for (const [k, v] of Object.entries(tickets)) form.append(`t_${k}`, v);
  for (const s of officialSeats || seats) form.append('seat', s);
  const res = await fetch(base + h.data.url, { method: 'POST', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  return { linkId: h.data.linkId, officialStatus: res.status, location: res.headers.get('location'), seats, html: res.status === 200 ? await res.text() : '' };
}

async function pay(linkId, key = crypto.randomUUID(), extra = {}) {
  const c = (await call('GET', `/api/checkout/${linkId}`)).data;
  return call('POST', `/api/checkout/${linkId}/pay`, { email: 'guest@example.com', card: '4242424242424242', expectedTotal: c.hold?.total, acceptDiff: true, ...extra }, { 'idempotency-key': key });
}

test('1. 公式が選択不可に変えた席は再取得後に選べず、別の上映回の同じ席番号には影響しない', async () => {
  reset();
  const [a, b] = (await schedule()).theaters.find((t) => t.theater.id === 'demo-chuo').showings.filter((s) => s.filmId === 'f2');
  const [seat] = await freeSeats(a.id, 1);
  const seatOnB = (await call('GET', `/api/showings/${b.id}/availability`)).data.seats.find((s) => s.id === seat).status;
  chuo().setSeatStatus(a.id, seat, 'unknown');
  const after1 = (await call('GET', `/api/showings/${a.id}/availability`)).data.seats.find((s) => s.id === seat);
  assert.equal(after1.status, 'unknown');
  const afterB = (await call('GET', `/api/showings/${b.id}/availability`)).data.seats.find((s) => s.id === seat);
  assert.equal(afterB.status, seatOnB);
  const h = await call('POST', '/api/handoff', { showingId: a.id, tickets: { adult: 1 }, seats: [seat] });
  assert.equal(h.status, 409);
  assert.deepEqual(h.data.unavailable, [seat]);
});

test('2. 混雑区分のみの配信では個別の席を出さず、取得失敗時は過去の空席を選べない', async () => {
  reset();
  const k = await showingOf('demo-kita');
  const a = (await call('GET', `/api/showings/${k.id}/availability`)).data;
  assert.equal(a.type, 'congestion');
  assert.equal(a.seats, undefined);
  assert.ok(['空席あり', '残りわずか', '満席'].includes(a.summary.label));

  const c = await showingOf('demo-chuo');
  const seats = await freeSeats(c.id, 1);
  chuo().flags.feedFail = true;
  const failed = await call('GET', `/api/showings/${c.id}/availability`);
  assert.equal(failed.status, 502);
  assert.equal(failed.data.seats, undefined);
  assert.match(failed.data.message, /公式サイトで確認/);
  const h = await call('POST', '/api/handoff', { showingId: c.id, tickets: { adult: 1 }, seats });
  assert.equal(h.status, 502, '鮮度を確認できない席で公式予約へ進めない');
  reset();
});

test('3. 同じ作品・同じ日の別劇場／別時刻を選ぶと、候補と遷移先が選択した上映回に一致する', async () => {
  reset();
  const s = await schedule();
  const chuoF1 = s.theaters.find((t) => t.theater.id === 'demo-chuo').showings.filter((x) => x.filmId === 'f1');
  const kitaF1 = s.theaters.find((t) => t.theater.id === 'demo-kita').showings.filter((x) => x.filmId === 'f1');
  assert.ok(chuoF1.length >= 2 && kitaF1.length >= 1);
  for (const sh of chuoF1) {
    const a = (await call('GET', `/api/showings/${sh.id}/availability`)).data;
    assert.equal(a.showing.id, sh.id); assert.equal(a.showing.time, sh.time);
    const h = await call('POST', '/api/handoff', { showingId: sh.id, tickets: { adult: 1 }, seats: await freeSeats(sh.id, 1) });
    const ses = chuo().getSession(new URL(base + h.data.url).searchParams.get('session'));
    assert.equal(ses.showingId, sh.id);
    const page = await (await fetch(base + h.data.url)).text();
    assert.ok(page.includes(`${sh.date} ${sh.time}`), '公式画面に選んだ上映回が表示される');
  }
  const k = (await call('GET', `/api/showings/${kitaF1[0].id}/availability`)).data;
  assert.equal(k.theater.id, 'demo-kita');
  assert.equal(k.prices.tickets[0].price, 1900, '料金は選択した館のもの');
  const hk = await call('POST', '/api/handoff', { showingId: kitaF1[0].id });
  assert.equal(hk.data.mode, 'schedule');
  assert.equal(hk.data.url, '/official/demo-kita/');
});

test('4. 選んだ席が公式側で埋まったら最新候補から再選択でき、確保できていない席への支払いは開始しない', async () => {
  reset();
  const sh = await showingOf('demo-chuo', (x) => x.filmId === 'f3');
  const seats = await freeSeats(sh.id, 2);
  const h = await call('POST', '/api/handoff', { showingId: sh.id, tickets: { adult: 2 }, seats });
  // 移動後、公式側で他の利用者が同じ席を確保
  chuo().setSeatStatus(sh.id, seats[0], 'sold');
  const token = new URL(base + h.data.url).searchParams.get('session');
  const r = chuo().hold(token, { tickets: { adult: 2 }, seats });
  assert.equal(r.ok, false); assert.deepEqual(r.taken, [seats[0]]);
  const before = app.booking.psp.payments.size;
  const c = (await call('GET', `/api/checkout/${h.data.linkId}`)).data;
  assert.equal(c.state, 'no_hold');
  const p = await call('POST', `/api/checkout/${h.data.linkId}/pay`, { email: 'a@example.com', card: '4242424242424242', expectedTotal: 4000 }, { 'idempotency-key': 'k4' });
  assert.equal(p.status, 409); assert.equal(p.data.error, 'no_hold');
  assert.equal(app.booking.psp.payments.size, before, '請求は発生しない');
  // 最新候補から再選択
  const a = (await call('GET', `/api/showings/${sh.id}/availability`)).data;
  assert.equal(a.seats.find((s) => s.id === seats[0]).status, 'sold');
  const newSeats = await freeSeats(sh.id, 2, seats);
  const ok = await bookUntilReturn(sh.id, { seats: newSeats });
  assert.equal(ok.officialStatus, 303);
  assert.equal((await call('GET', `/api/checkout/${ok.linkId}`)).data.state, 'ready');
});

test('5. 公式から戻ると確保された席と金額を表示し、連打・再読込・通知再送でも請求と予約成立は各1件', async () => {
  reset();
  const sh = await showingOf('demo-chuo', (x) => x.format === 'IMAX');
  const seats = await freeSeats(sh.id, 2);
  const official = [seats[0], (await freeSeats(sh.id, 3, seats))[0]]; // 公式画面で1席変更
  const b = await bookUntilReturn(sh.id, { seats, officialSeats: official });
  assert.equal(b.officialStatus, 303); assert.equal(b.location, `/#/pay/${b.linkId}`);
  const c = (await call('GET', `/api/checkout/${b.linkId}`)).data;
  assert.equal(c.state, 'ready');
  assert.deepEqual(c.hold.seats, [...official].sort());
  assert.equal(c.hold.total, 2 * 2000 + 2 * 600);
  assert.ok(c.diff?.seatsChanged, '候補からの差分を示す');
  // 差分未確認では決済しない
  const nd = await pay(b.linkId, 'x', { acceptDiff: false });
  assert.equal(nd.data.error, 'diff_unconfirmed');

  const before = app.booking.psp.payments.size;
  const key = crypto.randomUUID();
  const results = await Promise.all([pay(b.linkId, key), pay(b.linkId, key), pay(b.linkId, key), pay(b.linkId), pay(b.linkId)]);
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.data)));
  assert.equal(app.booking.psp.payments.size - before, 1, '請求は1件');
  const txs = [...app.booking.txs.values()].filter((t) => t.linkId === b.linkId);
  assert.equal(txs.length, 1); assert.equal(txs[0].status, 'confirmed');
  // 再読込（checkout 再取得）・再決済でも増えない
  assert.equal((await call('GET', `/api/checkout/${b.linkId}`)).data.state, 'transaction');
  await pay(b.linkId);
  // 通知の再送
  const evt = { id: 'evt-dup-1', type: 'reservation.confirmed', holdId: txs[0].holdId, reservationNo: txs[0].reservation.no, ticketUrl: txs[0].reservation.ticketUrl };
  const r1 = await app.booking.handleTheaterEvent('demo-chuo', evt);
  const r2 = await app.booking.handleTheaterEvent('demo-chuo', evt);
  assert.equal(r2.duplicate, true); assert.ok(r1.ok);
  assert.equal(app.booking.psp.payments.size - before, 1);
  const reservations = [...chuo().holds.values()].filter((h) => h.holdId === txs[0].holdId && h.status === 'confirmed');
  assert.equal(reservations.length, 1, '予約成立は1件');
  assert.equal(app.booking.outbox.filter((m) => m.txId === txs[0].id && m.subject.includes('ご予約完了')).length, 1, '完了メールも1通');
});

test('6. 応答遅延・予約不成立・返金・決済失敗を区別し、完了を誤表示しない', async () => {
  reset();
  const shows = (await schedule()).theaters.find((t) => t.theater.id === 'demo-chuo').showings.filter((s) => s.salesOpen);
  // 応答遅延 → 予約確認中 → 照会で完了
  chuo().flags.confirmMode = 'delay';
  const d = await bookUntilReturn(shows[0].id);
  const pd = await pay(d.linkId);
  assert.equal(pd.data.tx.status, 'confirming');
  assert.equal(pd.data.tx.reservation, null, '完了を表示しない');
  const again = await pay(d.linkId);
  assert.equal(again.data.duplicate, true, '結果不明でも再請求しない');
  await new Promise((r) => setTimeout(r, 600));
  await app.booking.reconcile();
  assert.equal(app.booking.reservationByToken(pd.data.tx.guestToken).status, 'confirmed');

  // 予約不成立 → 決済取消・返金
  chuo().flags.confirmMode = 'reject';
  const j = await bookUntilReturn(shows[1].id);
  const pj = await pay(j.linkId);
  assert.equal(pj.data.tx.status, 'refunded');
  assert.equal(pj.data.tx.refunds[0].amount, pj.data.tx.amount);
  assert.equal(pj.data.tx.reservation, null);

  // 決済失敗 → 期限内なら再試行可
  chuo().flags.confirmMode = 'ok';
  const f = await bookUntilReturn(shows[2].id);
  const pf = await pay(f.linkId, 'k-fail', { card: '4000000000000002' });
  assert.equal(pf.status, 402); assert.equal(pf.data.tx.status, 'payment_failed');
  const pr = await pay(f.linkId, 'k-retry');
  assert.equal(pr.data.tx.status, 'confirmed');

  // 仮押さえ期限切れ → 再選択へ
  const e = await bookUntilReturn(shows[3].id);
  const hold = await chuo().getHoldBySession(app.booking.links.get(e.linkId).session);
  chuo().expireHold(hold.holdId);
  assert.equal((await call('GET', `/api/checkout/${e.linkId}`)).data.state, 'hold_expired');
  assert.equal((await pay(e.linkId)).data.error, 'hold_expired');
  reset();
});

test('7. 本サイト決済に未対応の館は、外部案内と支払い対応館の違いが移動前に分かる', async () => {
  const s = await schedule();
  const caps = Object.fromEntries(s.theaters.map((t) => [t.theater.id, t.theater.capabilities.onsitePayment]));
  assert.deepEqual(caps, { 'tjoy-tokorozawa': false, 'gdcs-ikebukuro': false, toho: false, 'demo-chuo': true, 'demo-kita': false });
  for (const id of ['tjoy-tokorozawa', 'gdcs-ikebukuro', 'toho']) {
    const t = s.theaters.find((x) => x.theater.id === id).theater;
    assert.match(t.entryUrl, /^https:\/\//);
    assert.equal(t.connection.payment, '未確認');
  }
  const k = await showingOf('demo-kita');
  const h = await call('POST', '/api/handoff', { showingId: k.id });
  assert.equal(h.data.mode, 'schedule', '指定回を開けない館は公式の上映時刻表へ案内');
  assert.ok(!h.data.linkId, '本サイト決済を開始しない');
});

test('キャンセル・座席変更の通知で返金とチケット表示を更新する', async () => {
  reset();
  const sh = (await schedule()).theaters.find((t) => t.theater.id === 'demo-chuo').showings.find((s) => s.salesOpen && s.format === '2D');
  const seats = await freeSeats(sh.id, 2);
  const b = await bookUntilReturn(sh.id, { seats });
  const p = await pay(b.linkId);
  const no = p.data.tx.reservation.no;
  const newSeats = await freeSeats(sh.id, 2, seats);
  assert.ok(chuo().changeSeats(no, newSeats).ok);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(app.booking.reservationByToken(p.data.tx.guestToken).seats, [...newSeats].sort());
  assert.ok(chuo().cancel(no).ok);
  await new Promise((r) => setTimeout(r, 20));
  const t = app.booking.reservationByToken(p.data.tx.guestToken);
  assert.equal(t.status, 'cancelled');
  assert.equal(t.refunds.reduce((a, x) => a + x.amount, 0), t.amount);
});

test('映画館からの通知は署名を検証する', async () => {
  const r = await call('POST', '/api/theater-events/demo-chuo', { id: 'x', type: 'reservation.confirmed' }, { 'x-signature': 'bad' });
  assert.equal(r.status, 401);
});
