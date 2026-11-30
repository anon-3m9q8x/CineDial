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
  assert.equal(calls, 1, 'キャッシュ期間中は再取得しない');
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
