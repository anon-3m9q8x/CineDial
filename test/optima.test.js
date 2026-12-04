import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectFormats, parseAccess, parseInstitution, parseServiceFilms, parseSize } from '../src/optima/tohoParse.js';
import { aggregate, classify, evaluateScreen, fitImage, horizontalFov, matchFormat } from '../src/optima/scoring.js';
import { createReviewStore, validateReview } from '../src/optima/reviews.js';
import { createCatalog } from '../src/optima/catalog.js';

test('施設紹介：崩れた行・IMAX（寸法なし）・別館表記・合計行を正しく読む', async () => {
  const html = await fs.readFile(new URL('./fixtures/toho-sample.html', import.meta.url), 'utf8');
  const s = parseInstitution(html);
  assert.deepEqual(s.map((x) => x.label), ['(本館)SCREEN 1', 'SCREEN 2', 'SCREEN 9', '(本館)SCREEN 4']);
  assert.deepEqual([s[0].seats, s[0].wheelchair, s[0].widthM, s[0].heightM, s[0].soundTier], [321, 2, 14, 5.9, '7.1']);
  assert.equal(s[1].widthM, null, 'IMAX は寸法を推測しない');
  assert.deepEqual(s[1].formats, ['IMAX_DIGITAL']);
  assert.deepEqual(s[2].formats.sort(), ['DOLBY_ATMOS', 'TCX']);
  assert.equal(s[2].soundTier, 'immersive');
  assert.equal(s[3].soundTier, 'goon');
});

test('実際の公式ページ（行タグが崩れた劇場）からも全スクリーンを読む', async () => {
  const buf = await fs.readFile(new URL('./fixtures/toho-021-institution.html', import.meta.url));
  const s = parseInstitution(new TextDecoder('shift_jis').decode(buf));
  assert.ok(s.length >= 8, `${s.length} スクリーン`);
  assert.ok(s.every((x) => x.seats > 0));
});

test('寸法・形式・住所・作品コードの読み取り', () => {
  assert.deepEqual(parseSize('12.6×5.3m　MX4D'), { widthM: 12.6, heightM: 5.3 });
  assert.equal(parseSize('IMAXレーザー'), null);
  assert.deepEqual(detectFormats('IMAX®レーザー'), ['IMAX_LASER']);
  assert.deepEqual(detectFormats('ドルビーシネマ / Dolby Atmos').sort(), ['DOLBY_ATMOS', 'DOLBY_CINEMA']);
  assert.deepEqual(parseAccess('<h4 class="x">住所</h4><div><p>大阪府大阪市中央区難波 5-1-60</p></div>'), { address: '大阪府大阪市中央区難波 5-1-60', prefecture: '大阪府' });
  assert.deepEqual(parseServiceFilms('<a href="/net/movie/TNPI3060J01.do?sakuhin_cd=029201">x</a><a href="?sakuhin_cd=029201">'), ['029201']);
});

test('評価：公式の上映形式に一致したスクリーンを高く評価し、不明は0点にしない', () => {
  const imax = { widthM: null, heightM: null, formats: ['IMAX_LASER'], soundTier: 'imax_12ch' };
  const big = { widthM: 19, heightM: 8, formats: ['TCX', 'DOLBY_ATMOS'], soundTier: 'immersive', sound: 'DOLBY ATMOS(対応作品のみ)' };
  const small = { widthM: 7.6, heightM: 3.2, formats: [], soundTier: '7.1' };
  const film = { formats: ['IMAX'] };
  const a = evaluateScreen(film, imax); const b = evaluateScreen(film, big); const c = evaluateScreen(film, small);
  assert.equal(a.edition, 'IMAXレーザー版');
  assert.equal(a.perCriterion.find((x) => x.key === 'size').score, null, '寸法不明は null');
  assert.equal(a.status, 'reference', '充足率70%は参考');
  assert.ok(a.provisional > b.provisional && b.provisional > c.provisional);
  assert.equal(b.status, 'provisional');
  assert.ok(a.lowerBound <= a.provisional && a.provisional <= a.upperBound);
});

test('評価：作品の形式が取得できないときは形式の項目を不明にする', () => {
  const r = evaluateScreen({ formats: null }, { widthM: 10, heightM: 4, formats: [], soundTier: '7.1' });
  assert.equal(r.perCriterion.find((x) => x.key === 'format').score, null);
  assert.ok(r.coverage < 1);
});

test('評価：形式の照合・集計・比率シミュレーション', () => {
  assert.equal(matchFormat(['IMAX_DIGITAL'], ['IMAX']), 'IMAX_DIGITAL');
  assert.equal(matchFormat(['MX4D', 'IMAX_LASER'], ['IMAX', 'MX4D']), 'IMAX_LASER');
  assert.equal(matchFormat(['TCX'], ['IMAX']), null);
  const agg = aggregate([{ weight: 70, known: true, score: 80 }, { weight: 30, known: false, score: null }]);
  assert.deepEqual([Math.round(agg.provisional), Math.round(agg.lowerBound), Math.round(agg.upperBound)], [80, 56, 86]);
  assert.equal(classify(agg), 'reference');
  const f = fitImage(20, 10, 2.39);
  assert.ok(Math.abs(f.imageH - 8.368) < 0.001 && Math.abs(f.utilization - 0.8368) < 0.0001);
  assert.ok(Math.abs(horizontalFov(20, 20) - 53.13) < 0.01);
});

test('レビュー：入力の検証', () => {
  const ok = validateReview({ filmId: 'toho-1', screenId: 's', viewedOn: '2026-12-01', ratings: { overall: 5, sound: '4' }, comment: 'よかった', nickname: '' }, { today: '2026-12-04' });
  assert.deepEqual(ok.errors, {});
  assert.deepEqual(ok.review.ratings, { overall: 5, sound: 4 });
  assert.equal(ok.review.nickname, '匿名');
  const bad = validateReview({ filmId: 'x', screenId: 's', viewedOn: '2026-12-09', ratings: { overall: 6 }, comment: 'https://spam.example' }, { today: '2026-12-04' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['comment', 'overall', 'viewedOn']);
});

test('レビュー：保存・集計・重複と連投の制限・非表示', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rv-'));
  let t = Date.parse('2026-12-04T03:00:00Z');
  const store = await createReviewStore({ file: path.join(dir, 'r.json'), databaseUrl: '', now: () => t });
  const base = { filmId: 'toho-1', viewedOn: '2026-12-03', ratings: { overall: 4, picture: 5 }, seat: '', comment: '', nickname: 'a' };
  assert.ok((await store.add({ ...base, screenId: 's1' }, { ip: '1.1.1.1' })).review);
  assert.equal((await store.add({ ...base, screenId: 's1' }, { ip: '1.1.1.1' })).error, 'duplicate');
  for (let i = 2; i <= 5; i++) assert.ok((await store.add({ ...base, screenId: `s${i}` }, { ip: '1.1.1.1' })).review);
  assert.equal((await store.add({ ...base, screenId: 's6' }, { ip: '1.1.1.1' })).error, 'rate_limited');
  const second = await store.add({ ...base, screenId: 's1', ratings: { overall: 2 } }, { ip: '2.2.2.2' });
  const stats = await store.stats({ filmId: 'toho-1' });
  assert.deepEqual(stats.get('s1'), { count: 2, avgOverall: 3, avgPicture: 5, avgSound: null, avgSeat: null });
  await store.setHidden(second.review.id, true);
  assert.equal((await store.stats()).get('s1').count, 1, '非表示は集計しない');
  assert.equal((await store.list({ screenId: 's1' })).length, 1);
  assert.ok(!('ipHash' in (await store.list())[0]), '回線のハッシュは公開しない');
  // 再起動後も読み込める
  const again = await createReviewStore({ file: path.join(dir, 'r.json'), databaseUrl: '' });
  assert.equal((await again.list({ includeHidden: true })).length, 6);
  t += 2 * 3600e3;
  assert.ok((await store.add({ ...base, screenId: 's6' }, { ip: '1.1.1.1' })).review, '1時間たてば投稿できる');
});

test('カタログ：作品ごとのおすすめ環境と地域の絞り込み', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cat-'));
  const screensFile = path.join(dir, 's.json'); const formatsFile = path.join(dir, 'f.json');
  await fs.writeFile(screensFile, JSON.stringify({ fetchedAt: '2026-12-04T00:00:00Z', theaters: [
    { id: 'toho-076', name: 'TOHOシネマズ 新宿', prefecture: '東京都', screens: [
      { label: 'SCREEN 9', seats: 481, widthM: 19, heightM: 8, formats: ['TCX', 'DOLBY_ATMOS'], soundTier: 'immersive' },
      { label: 'SCREEN 10', seats: 302, widthM: null, heightM: null, formats: ['IMAX_LASER'], soundTier: 'imax_12ch' }] },
    { id: 'toho-032', name: 'TOHOシネマズ なんば', prefecture: '大阪府', screens: [{ label: '(本館)SCREEN 1', seats: 321, widthM: 14, heightM: 5.9, formats: [], soundTier: '7.1' }] },
  ] }));
  await fs.writeFile(formatsFile, JSON.stringify({ fetchedAt: '2026-12-04T00:00:00Z', services: [{ id: 'imax', label: 'IMAX', ok: true, formats: ['IMAX_LASER', 'IMAX_DIGITAL', 'IMAX'], films: ['029201'] }] }));
  const cat = createCatalog({ screensFile, formatsFile, pmilFile: path.join(dir, 'none.json') });
  const r = await cat.recommend({ mcode: '029201' });
  assert.deepEqual(r.filmFormats, ['IMAX']);
  assert.equal(r.screens[0].screen.id, 'toho-076-screen-10');
  assert.equal(r.screens[0].result.edition, 'IMAXレーザー版');
  const osaka = await cat.recommend({ mcode: '029201' }, { pref: '大阪府' });
  assert.deepEqual(osaka.screens.map((x) => x.theater.id), ['toho-032']);
  assert.equal((await cat.theatersList({ region: '近畿' })).length, 1);
  assert.equal((await cat.screen('toho-032-screen-1')).theater.name, 'TOHOシネマズ なんば');
});

test('API：作品ごとのおすすめ環境とレビュー投稿（Origin 確認・検証・集計）', async () => {
  const { createApp } = await import('../src/server.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'api-'));
  const screensFile = path.join(dir, 's.json'); const formatsFile = path.join(dir, 'f.json');
  await fs.writeFile(screensFile, JSON.stringify({ fetchedAt: '2026-12-04T00:00:00Z', theaters: [
    { id: 'toho-076', name: 'TOHOシネマズ 新宿', prefecture: '東京都', url: 'https://www.tohotheater.jp/theater/076/institution.html', scheduleUrl: 'https://hlo.tohotheater.jp/net/schedule/076/TNPI2000J01.do', screens: [
      { label: 'SCREEN 10', seats: 302, widthM: null, heightM: null, formats: ['IMAX_LASER'], soundTier: 'imax_12ch' },
      { label: 'SCREEN 1', seats: 86, widthM: 7.6, heightM: 3.2, formats: [], soundTier: '7.1' }] }] }));
  await fs.writeFile(formatsFile, JSON.stringify({ fetchedAt: '2026-12-04T00:00:00Z', services: [{ id: 'imax', label: 'IMAX', ok: true, formats: ['IMAX_LASER'], films: ['029201'] }] }));
  const sample = { status: 0, data: [{ mcode: '029201', name: 'ゴジラ－０．０', kantokuNm: '山崎貴' }] };
  const app = createApp({ reconcileIntervalMs: 0, feedFetch: async () => ({ ok: true, json: async () => sample }), catalogOptions: { screensFile, formatsFile }, reviewOptions: { file: path.join(dir, 'r.json'), databaseUrl: '' } });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const film = await (await fetch(`${base}/api/optima/films/toho-029201`)).json();
    assert.deepEqual(film.formats, ['IMAX']);
    assert.equal(film.screens[0].screen.id, 'toho-076-screen-10');
    assert.equal(film.screens[0].result.edition, 'IMAXレーザー版');
    const body = { filmId: 'toho-029201', screenId: 'toho-076-screen-10', viewedOn: '2026-12-01', ratings: { overall: 5, sound: 5 }, comment: '最高の音響' };
    const noOrigin = await fetch(`${base}/api/reviews`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(noOrigin.status, 403, 'Origin のない投稿は拒否');
    const headers = { 'content-type': 'application/json', origin: base };
    const bad = await fetch(`${base}/api/reviews`, { method: 'POST', headers, body: JSON.stringify({ ...body, screenId: 'nope', ratings: {} }) });
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).errors.overall);
    const bot = await fetch(`${base}/api/reviews`, { method: 'POST', headers, body: JSON.stringify({ ...body, website: 'http://x' }) });
    assert.equal(bot.status, 400, '隠し欄に入力があれば拒否');
    const ok = await fetch(`${base}/api/reviews`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal(ok.status, 201);
    assert.equal((await ok.json()).review.theaterName, 'TOHOシネマズ 新宿');
    assert.equal((await fetch(`${base}/api/reviews`, { method: 'POST', headers, body: JSON.stringify(body) })).status, 409);
    const scr = await (await fetch(`${base}/api/optima/screens/toho-076-screen-10?film=toho-029201`)).json();
    assert.equal(scr.reviewStats.count, 1);
    assert.equal(scr.evaluation.matchedFormat, 'IMAX_LASER');
    const list = await (await fetch(`${base}/api/optima/films`)).json();
    assert.equal(list.films[0].reviewCount, 1);
    assert.equal(list.films[0].best.screenLabel, 'SCREEN 10');
  } finally { app.close(); }
});

test('シネママップの寸法は公式に記載がないスクリーンだけ補う', async () => {
  const { matchPmilScreen } = await import('../src/optima/catalog.js');
  const pm = [{ name: '（本館）Screen 2', number: 2, seats: 452, widthM: null, heightM: null }, { name: 'Screen 11', number: 11, seats: 437, widthM: 17.9, heightM: 7.5 }];
  assert.equal(matchPmilScreen({ label: 'SCREEN 11', seats: 437 }, pm).widthM, 17.9);
  assert.equal(matchPmilScreen({ label: 'SCREEN 11', seats: 120 }, pm), null, '座席数が違えば別スクリーン');
  assert.equal(matchPmilScreen({ label: '(別館)SCREEN 2', seats: 452 }, pm), null, '本館と別館は区別する');
  assert.equal(matchPmilScreen({ label: 'PREMIER', seats: 97 }, pm), null);
});

test('シネママップの劇場データを変換し、TOHO以外の劇場と手動登録の劇場を一覧に含める', async () => {
  const { fromPmil } = await import('../src/optima/pmil.js');
  const t = fromPmil({ id: 'aeon-x', chainType: 'aeon', name: 'イオンシネマ テスト', prefectureCode: '23', address: '愛知県どこか', features: ['ultira', 'dolby_atmos'],
    screens: [{ name: '1スクリーン', number: 1, seats: 300, widthM: 18, heightM: 8, features: ['ultira_dolby_atmos'] }, { name: '2スクリーン', number: 2, seats: 100, widthM: null, heightM: null, features: [] }] });
  assert.equal(t.chain, 'イオンシネマ'); assert.equal(t.prefecture, '愛知県');
  assert.deepEqual(t.screens[0].formats, ['ULTIRA']); assert.equal(t.screens[0].soundTier, 'immersive'); assert.equal(t.screens[0].sizeSource, 'pmil');
  assert.ok(t.screenTypes.includes('ULTIRA'));
  const { validateTheater } = await import('../src/optima/customTheaters.js');
  assert.match(validateTheater({ name: '', prefecture: '東京都', screens: [{}] }).error, /劇場名/);
  assert.match(validateTheater({ name: 'A', prefecture: '東京都', screens: [{ widthM: 10 }] }).error, /幅と高さ/);
  const ok = validateTheater({ name: '名画座', chain: '独立系', prefecture: '東京都', url: 'https://example.com', screens: [{ label: '1', seats: 80, widthM: 6, heightM: 3, formats: ['DOLBY_ATMOS', 'NOPE'] }] });
  assert.deepEqual(ok.theater.screens[0].formats, ['DOLBY_ATMOS']);
});
