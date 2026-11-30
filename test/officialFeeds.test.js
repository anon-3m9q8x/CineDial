import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOfficialFeeds } from '../src/officialFeeds.js';

const sample = { status: 0, data: [{ mcode: '029201', name: 'ゴジラ－０．０', kantokuNm: '山崎貴', syutuenSyaNm: '神木隆之介', copyrightNm: '（C） 2026 TOHO' }] };

test('TOHOの上映中作品を公式データから取得し、劇場ページへのリンクを付ける', async () => {
  let calls = 0;
  const feeds = createOfficialFeeds({ fetchImpl: async () => { calls++; return { ok: true, json: async () => sample }; } });
  const { sources } = await feeds.nowShowing();
  const toho = sources.find((s) => s.theaterId === 'toho');
  assert.equal(toho.status, 'ok');
  assert.equal(toho.films[0].title, 'ゴジラ－０．０');
  assert.match(toho.films[0].url, /sakuhin_cd=029201$/);
  assert.equal(toho.films[0].image, null, '画像名がなければ画像なし');
  await feeds.nowShowing();
  assert.equal(calls, 2, 'キャッシュ期間中は再取得しない（上映中・公開予定の2件のみ）');
  for (const id of ['gdcs-ikebukuro', 'tjoy-tokorozawa']) assert.equal(sources.find((s) => s.theaterId === id).status, 'unsupported');
});

test('取得に失敗したら前回の一覧を残し、初回失敗なら公式サイトへ案内する', async () => {
  let t = 0; let fail = false;
  const feeds = createOfficialFeeds({ now: () => t, fetchImpl: async () => { if (fail) throw new Error('down'); return { ok: true, json: async () => sample }; } });
  await feeds.nowShowing();
  fail = true; t += 7 * 3600e3;
  const toho = (await feeds.nowShowing()).sources.find((s) => s.theaterId === 'toho');
  assert.equal(toho.status, 'stale'); assert.equal(toho.films.length, 1);
  const f2 = createOfficialFeeds({ fetchImpl: async () => ({ ok: false, status: 503 }) });
  const e = (await f2.nowShowing()).sources.find((s) => s.theaterId === 'toho');
  assert.equal(e.status, 'error'); assert.equal(e.films.length, 0);
});

test('作品は映画館をまたいで1つに統合し、上映館の一覧を持つ', async () => {
  const { mergeFilms } = await import('../src/officialFeeds.js');
  const films = mergeFilms([
    { theaterId: 'toho', name: 'TOHOシネマズ', films: [{ id: '1', title: 'ゴジラ－０．０', url: 'a', image: 'x.jpg' }] },
    { theaterId: 'gdcs-ikebukuro', name: '池袋', films: [{ id: '9', title: 'ゴジラ-0.0', url: 'b' }, { id: '8', title: '君の話', url: 'c' }] },
  ]);
  assert.equal(films.length, 2);
  assert.deepEqual(films[0].theaters.map((t) => t.theaterId), ['toho', 'gdcs-ikebukuro']);
  assert.equal(films[0].image, 'x.jpg');
});

const jst = (d) => Date.parse(`${d}T12:00:00+09:00`);
function fakeToho(state) {
  return async (url) => ({ ok: true, json: async () => (url.includes('3080') ? state.soon : state.now) });
}

test('公開予定は空欄の公開日を直前の日付で補い、年末年始は翌年として扱う', async () => {
  const { releaseDateFrom } = await import('../src/officialFeeds.js');
  assert.equal(releaseDateFrom('12月4日', '2026-11-30'), '2026-12-04');
  assert.equal(releaseDateFrom('1月8日', '2026-11-30'), '2027-01-08');
  const st = { now: { data: [] }, soon: { data: [
    { mcode: '1', name: 'A', koukaiYotei: '12月4日' }, { mcode: '2', name: 'B', koukaiYotei: '' }, { mcode: '3', name: 'C', koukaiYotei: '1月8日' },
  ] } };
  const feeds = createOfficialFeeds({ now: () => jst('2026-11-30'), fetchImpl: fakeToho(st) });
  const r = await feeds.nowShowing();
  assert.deepEqual(r.upcoming.map((f) => [f.title, f.releaseDate]), [['A', '2026-12-04'], ['B', '2026-12-04'], ['C', '2027-01-08']]);
});

test('公開日になった作品は自動で上映中へ、公式一覧から外れた作品は公開終了として表示しない', async () => {
  let t = jst('2026-12-03');
  const st = {
    now: { data: [{ mcode: '10', name: '上映中の作品' }, { mcode: '11', name: 'まもなく終了' }] },
    soon: { data: [{ mcode: '20', name: '12月4日公開', koukaiYotei: '12月4日' }] },
  };
  let calls = 0;
  const feeds = createOfficialFeeds({ now: () => t, fetchImpl: async (u, o) => { calls++; return fakeToho(st)(u, o); } });
  let r = await feeds.nowShowing();
  assert.deepEqual(r.films.map((f) => f.title), ['上映中の作品', 'まもなく終了']);
  assert.deepEqual(r.upcoming.map((f) => f.title), ['12月4日公開']);

  // 翌日（公開日）：公式の一覧が未更新でも上映中に移り、終了作品は外れる
  st.now = { data: [{ mcode: '10', name: '上映中の作品' }] };
  t = jst('2026-12-04') - 11 * 3600e3 + 60e3; // 日本時間 0:01
  const before = calls;
  r = await feeds.nowShowing();
  assert.ok(calls > before, '日付が変わったら取り直す');
  assert.deepEqual(r.films.map((f) => f.title), ['上映中の作品', '12月4日公開']);
  assert.equal(r.upcoming.length, 0);
  assert.equal(r.sources[0].ended[0].title, 'まもなく終了');
});
