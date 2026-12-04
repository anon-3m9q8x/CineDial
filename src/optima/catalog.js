// 全国の劇場・スクリーン設備（data/toho-screens.json）と作品の上映形式（data/toho-formats.json）を読み込み、
// 作品ごとのおすすめ鑑賞環境を計算する。ファイルは GitHub Actions が定期更新する。
import fs from 'node:fs/promises';
import { evaluateScreen, FORMAT_LABEL } from './scoring.js';
import { fromPmil, screenTypesOf, featureLabel, CHAIN_NAME } from './pmil.js';

const SCREENS_FILE = new URL('../../data/toho-screens.json', import.meta.url);
const FORMATS_FILE = new URL('../../data/toho-formats.json', import.meta.url);
const PMIL_FILE = new URL('../../data/pmil-theaters.json', import.meta.url);

// シネママップ（cinema.pmil.me）のスクリーンと対応づける：番号・本館/別館・座席数で照合
const annexOf = (s) => (/別館/.test(s) ? 'annex' : /本館/.test(s) ? 'main' : /chanter|シャンテ/i.test(s) ? 'chanter' : '');
export function matchPmilScreen(screen, pmilScreens = []) {
  const n = Number(screen.label.match(/\d+/)?.[0]);
  if (!n) return null;
  let c = pmilScreens.filter((x) => x.number === n && annexOf(x.name) === annexOf(screen.label));
  if (c.length > 1) c = c.filter((x) => x.seats === screen.seats);
  const x = c.length === 1 ? c[0] : null;
  // 座席数が両方わかっていて食い違う場合は別スクリーンとみなす
  if (x && screen.seats && x.seats && x.seats !== screen.seats) return null;
  return x;
}

export const REGIONS = [
  ['北海道・東北', ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県']],
  ['関東', ['茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県']],
  ['中部', ['新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県']],
  ['近畿', ['三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県']],
  ['中国・四国', ['鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県']],
  ['九州・沖縄', ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県']],
];
export const regionOf = (pref) => REGIONS.find(([, ps]) => ps.includes(pref))?.[0] || 'その他';

const slug = (s) => s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'screen';

export function createCatalog({ screensFile = SCREENS_FILE, formatsFile = FORMATS_FILE, pmilFile = PMIL_FILE, customStore = null } = {}) {
  let cache = null;

  async function load() {
    const [a, b, pm] = await Promise.all([fs.stat(screensFile).catch(() => null), fs.stat(formatsFile).catch(() => null), fs.stat(pmilFile).catch(() => null)]);
    const key = `${a?.mtimeMs}:${b?.mtimeMs}:${pm?.mtimeMs}:${customStore?.version ?? 0}`;
    if (cache && cache.key === key) return cache;
    const sd = a ? JSON.parse(await fs.readFile(screensFile, 'utf8')) : { theaters: [], fetchedAt: null };
    const fd = b ? JSON.parse(await fs.readFile(formatsFile, 'utf8')) : { services: [], fetchedAt: null };
    const pd = pm ? JSON.parse(await fs.readFile(pmilFile, 'utf8')) : { theaters: [], fetchedAt: null };
    const pmilById = new Map((pd.theaters || []).map((t) => [t.id, t]));
    const withIds = (t, screens) => {
      const used = new Map();
      return screens.map((s) => {
        let id = `${t.id}-${slug(s.label)}`;
        const n = (used.get(id) || 0) + 1; used.set(id, n); if (n > 1) id += `-${n}`;
        return { ...s, id, theaterId: t.id };
      });
    };
    const official = sd.theaters.map((t) => {
      const pt = pmilById.get(t.id);
      const used = new Map();
      const screens = t.screens.map((s) => {
        let id = `${t.id}-${slug(s.label)}`;
        const n = (used.get(id) || 0) + 1; used.set(id, n); if (n > 1) id += `-${n}`;
        // 寸法は公式記載を優先し、記載がないものだけシネママップの値で補う
        if (s.widthM && s.heightM) return { ...s, id, theaterId: t.id, sizeSource: 'official' };
        const x = pt && matchPmilScreen(s, pt.screens);
        if (x?.widthM && x?.heightM) return { ...s, widthM: x.widthM, heightM: x.heightM, id, theaterId: t.id, sizeSource: 'pmil', sizeSourceUrl: pt.pmilUrl };
        return { ...s, id, theaterId: t.id, sizeSource: null };
      }).map((s) => {
        const x = pt && matchPmilScreen(s, pt.screens);
        return { ...s, featureLabels: x ? (x.features || []).map(featureLabel) : (s.formats || []).map((f) => FORMAT_LABEL[f] || f) };
      });
      const feats = pt ? [...(pt.features || []), ...pt.screens.flatMap((x) => x.features || [])] : [];
      const screenTypes = [...new Set([...screens.flatMap((s) => s.formats || []).map((f) => FORMAT_LABEL[f] || f), ...screenTypesOf(feats)])]
        .map((x) => (x === 'SCREEN X' ? 'ScreenX' : x)).filter((x, i, a) => a.indexOf(x) === i);
      return { ...t, chain: CHAIN_NAME.toho, chainKey: 'toho', source: 'official', sourceUrl: pt?.pmilUrl || null, screenTypes, region: regionOf(t.prefecture), screens };
    });
    // TOHO 以外は シネママップ（閉館は除く）
    const officialIds = new Set(official.map((t) => t.id));
    const others = (pd.theaters || []).filter((t) => t.chainType !== 'toho' && !t.closed && !officialIds.has(t.id) && t.screens?.length).map((raw) => {
      const t = fromPmil(raw);
      return { ...t, region: regionOf(t.prefecture), screens: withIds(t, t.screens) };
    });
    // 運営が手動で登録した劇場
    const custom = customStore ? (await customStore.all()).map((c) => {
      const t = { id: c.id, code: null, chain: c.chain || 'その他', chainKey: 'custom', source: 'custom', name: c.name, prefecture: c.prefecture, address: c.address || '', url: c.url || null, scheduleUrl: null, sourceUrl: null };
      const screens = c.screens.map((s) => ({ ...s, wheelchair: null, featureLabels: s.formats.map((f) => FORMAT_LABEL[f] || f), sound: null, soundTier: s.formats.includes('DOLBY_ATMOS') || s.formats.includes('DTS_X') || s.formats.includes('DOLBY_CINEMA') ? 'immersive' : null, sizeSource: s.widthM && s.heightM ? 'custom' : null }));
      return { ...t, screenTypes: [...new Set(screens.flatMap((s) => s.featureLabels))], region: regionOf(t.prefecture), screens: withIds(t, screens) };
    }) : [];
    const theaters = [...official, ...others, ...custom];
    const screenById = new Map(theaters.flatMap((t) => t.screens.map((s) => [s.id, { screen: s, theater: t }])));
    const filmFormats = new Map(); // mcode -> Set(format)
    const okServices = fd.services.filter((s) => s.ok);
    for (const s of okServices) for (const code of s.films) {
      if (!filmFormats.has(code)) filmFormats.set(code, new Set());
      // IMAX はスクリーン側でレーザー／デジタルを区別するため、作品側は IMAX にまとめる
      s.formats.forEach((f) => filmFormats.get(code).add(f.startsWith('IMAX') ? 'IMAX' : f));
    }
    cache = { key, theaters, screenById, filmFormats, formatsOk: okServices.length > 0, screensFetchedAt: sd.fetchedAt, pmilFetchedAt: pd.fetchedAt, officialIds, pmilSource: pd.source || null, formatsFetchedAt: fd.fetchedAt, services: fd.services, source: sd.source };
    return cache;
  }

  /** 作品の公式上映形式。取得できていなければ null（不明） */
  async function formatsOf(mcode) {
    const c = await load();
    if (!c.formatsOk) return null;
    return [...(c.filmFormats.get(String(mcode)) || [])].filter((f) => f !== 'TCX' && f !== 'DOLBY_ATMOS');
  }

  async function theatersList({ pref, region, q, chain } = {}) {
    const c = await load();
    const nq = q ? q.normalize('NFKC').toLowerCase() : '';
    return c.theaters.filter((t) => (!chain || t.chainKey === chain) && (!pref || t.prefecture === pref) && (!region || t.region === region)
      && (!nq || `${t.name}${t.address || ''}`.normalize('NFKC').toLowerCase().includes(nq)));
  }

  async function chains() {
    const c = await load();
    const m = new Map();
    for (const t of c.theaters) { const x = m.get(t.chainKey) || { key: t.chainKey, name: t.chainKey === 'custom' ? '手動登録' : t.chain, count: 0 }; x.count++; m.set(t.chainKey, x); }
    return [...m.values()].sort((a, b) => (a.key === 'toho' ? -1 : b.key === 'toho' ? 1 : a.key === 'custom' ? 1 : b.key === 'custom' ? -1 : b.count - a.count));
  }

  async function recommend(film, { pref, region, limit = 50, reviewStats = new Map(), sort = 'score' } = {}) {
    const c = await load();
    const filmFmt = film.mcode ? await formatsOf(film.mcode) : null;
    const rows = [];
    // 作品の上映形式は TOHO シネマズ公式の情報なので、おすすめは TOHO の劇場だけで計算する
    for (const t of c.theaters) {
      if (t.chainKey !== 'toho') continue;
      if ((pref && t.prefecture !== pref) || (region && t.region !== region)) continue;
      for (const s of t.screens) {
        const r = evaluateScreen({ formats: filmFmt }, s);
        rows.push({ screen: s, theater: { id: t.id, name: t.name, prefecture: t.prefecture, region: t.region, url: t.url, scheduleUrl: t.scheduleUrl }, result: r, reviews: reviewStats.get(s.id) || null });
      }
    }
    const statusRank = { confirmed: 0, provisional: 1, reference: 2 };
    const area = (x) => (x.screen.widthM || 0) * (x.screen.heightM || 0);
    rows.sort(sort === 'reviews'
      ? (a, b) => (b.reviews?.avgOverall ?? -1) - (a.reviews?.avgOverall ?? -1) || (b.reviews?.count ?? 0) - (a.reviews?.count ?? 0)
      : (a, b) => (b.result.provisional ?? -1) - (a.result.provisional ?? -1) || b.result.lowerBound - a.result.lowerBound
        || statusRank[a.result.status] - statusRank[b.result.status] || area(b) - area(a) || (b.screen.seats || 0) - (a.screen.seats || 0));
    // 劇場ごとの代表（最も評価の高いスクリーン）
    const bestByTheater = [];
    const seen = new Set();
    for (const r of rows) if (!seen.has(r.theater.id)) { seen.add(r.theater.id); bestByTheater.push(r); }
    return { filmFormats: filmFmt, total: rows.length, screens: rows.slice(0, limit), theaters: bestByTheater.slice(0, limit), meta: meta(c) };
  }

  function meta(c) {
    return { screensFetchedAt: c.screensFetchedAt, pmilFetchedAt: c.pmilFetchedAt, pmilSource: c.pmilSource, formatsFetchedAt: c.formatsFetchedAt, source: c.source, services: c.services.map(({ id, label, url, ok, films }) => ({ id, label, url, ok, count: films.length })), theaterCount: c.theaters.length, screenCount: c.screenById.size };
  }

  return {
    load, formatsOf, theatersList, recommend, chains,
    async theater(id) { const c = await load(); return c.theaters.find((t) => t.id === id) || null; },
    async screen(id) { const c = await load(); return c.screenById.get(id) || null; },
    async meta() { return meta(await load()); },
    formatLabel: FORMAT_LABEL,
  };
}
