// シネママップ（https://cinema.pmil.me）の全国の劇場ページから、劇場の採用スクリーンタイプ（設備）と
// 各スクリーンの寸法・座席数・設備を読み取り data/pmil-theaters.json に保存する。
// 劇場の一覧は sitemap.xml から作る。アクセスは1件ずつ、間隔をあけて行う。
import fs from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('data/pmil-theaters.json', ROOT);
const SITE = 'https://cinema.pmil.me';
const WAIT_MS = Number(process.env.PMIL_WAIT_MS || 400);
const UA = { 'user-agent': 'CinedialBot/1.0 (+https://cinedial.onrender.com)' };
const NON_THEATER = new Set(['prefecture', 'feature', 'chain', 'chains', 'landing', 'guides', 'disclaimer']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 開き括弧の位置から対応する閉じ括弧までを返す（文字列中の括弧は考慮） */
function block(s, start) {
  const open = s[start], close = open === '[' ? ']' : '}';
  let depth = 0, q = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === '"') q = false; continue; }
    if (c === '"') q = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return s.slice(start, i + 1);
  }
  return s.slice(start);
}
const str = (seg, k) => { const m = seg.match(new RegExp(`(?:^|[,{])${k}:"((?:[^"\\\\]|\\\\.)*)"`)); return m ? JSON.parse(`"${m[1]}"`) : null; };
const numv = (seg, k) => { const m = seg.match(new RegExp(`(?:^|[,{])${k}:(-?[\\d.]+)`)); return m ? Number(m[1]) : null; };
const bool = (seg, k) => new RegExp(`(?:^|[,{])${k}:!0`).test(seg);
const arr = (seg, k) => {
  const m = seg.match(new RegExp(`(?:^|[,{])${k}:(?:\\$R\\[\\d+\\]=)?\\[`));
  if (!m) return [];
  const b = block(seg, m.index + m[0].length - 1);
  return [...b.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
};

/** 劇場ページの HTML から劇場情報とスクリーン一覧を取り出す */
export function parseTheater(html) {
  const ti = html.indexOf('theater:$R[');
  if (ti < 0) return null;
  const obj = block(html, html.indexOf('{', ti));
  const sm = obj.match(/[,{]screens:(?:\$R\[\d+\]=)?\[/);
  const si = sm ? sm.index : -1;
  const head = si >= 0 ? obj.slice(0, si) : obj;
  const screensSeg = si >= 0 ? block(obj, si + sm[0].length - 1) : '[]';
  const screens = [];
  for (const m of screensSeg.matchAll(/\$R\[\d+\]=(?=\{)/g)) {
    const seg = block(screensSeg, m.index + m[0].length);
    screens.push({
      name: str(seg, 'name_ja') || str(seg, 'name_en'), number: numv(seg, 'number'), seats: numv(seg, 'seats'),
      widthM: numv(seg, 'width_m'), heightM: numv(seg, 'height_m'), features: arr(seg, 'features'),
    });
  }
  const headNoNearby = head.replace(/nearby_theater_ids:(?:\$R\[\d+\]=)?\[[^\]]*\]/, '').replace(/related_articles:(?:\$R\[\d+\]=)?\[.*?\}\]/, '');
  return {
    id: str(headNoNearby, 'id'), chainType: str(headNoNearby, 'type'), name: str(headNoNearby, 'name_ja') || str(headNoNearby, 'name_en'),
    address: str(headNoNearby, 'location_ja'), officialUrl: str(headNoNearby, 'url'),
    prefectureCode: str(headNoNearby, 'prefecture'), lat: numv(headNoNearby, 'latitude'), lng: numv(headNoNearby, 'longitude'),
    closed: str(headNoNearby, 'operational_status') === 'closed', closedDate: str(headNoNearby, 'closed_date'),
    features: arr(headNoNearby, 'features'), screens,
  };
}

async function theaterSlugs() {
  const xml = await (await fetch(`${SITE}/sitemap.xml`, { headers: UA })).text();
  const slugs = new Set();
  for (const m of xml.matchAll(/<loc>https:\/\/cinema\.pmil\.me\/ja\/([^<\/?#]+)<\/loc>/g)) {
    const slug = m[1];
    if (!NON_THEATER.has(slug.split('-')[0]) && !NON_THEATER.has(slug)) slugs.add(slug);
  }
  return [...slugs];
}

async function main() {
  const slugs = await theaterSlugs();
  const theaters = [];
  for (const slug of slugs) {
    try {
      const res = await fetch(`${SITE}/ja/${encodeURIComponent(slug)}`, { headers: UA });
      if (res.ok) {
        const t = parseTheater(await res.text());
        if (t?.id) theaters.push({ ...t, pmilUrl: `${SITE}/ja/${slug}` });
      }
    } catch (e) { console.error(slug, e.message); }
    await sleep(WAIT_MS);
  }
  if (theaters.length < 100) throw new Error(`読み取れた劇場が少なすぎます（${theaters.length}件）`);
  await fs.writeFile(OUT, JSON.stringify({ source: `${SITE}/ja/landing/largest-screens`, fetchedAt: new Date().toISOString(), theaters }, null, 1) + '\n');
  console.log(`読み取り ${theaters.length}/${slugs.length} 劇場`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
