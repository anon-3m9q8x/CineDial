// シネママップ（https://cinema.pmil.me）の劇場ページから、各スクリーンの寸法（幅×高さ）を読み取り
// data/pmil-screens.json に保存する。対象は data/toho-screens.json にある劇場のみ。
// アクセスは1劇場ずつ、間隔をあけて行う。
import fs from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('data/pmil-screens.json', ROOT);
const BASE = 'https://cinema.pmil.me/ja/';
const WAIT_MS = 800;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (s) => (s === undefined ? null : Number(s));

/** 劇場ページの HTML から screens:[{name_en, number, seats, width_m, height_m}] を取り出す */
export function parseScreens(html) {
  const i = html.indexOf('screens:$R[');
  if (i < 0) return [];
  // この劇場の screens 配列だけを切り出す（周辺劇場のデータが後ろに続くため）
  const start = html.indexOf('[', html.indexOf(']=', i) + 1);
  let depth = 0, end = start;
  for (; end < html.length; end++) {
    if (html[end] === '[') depth++;
    else if (html[end] === ']' && --depth === 0) break;
  }
  const seg = html.slice(start, end + 1);
  const out = [];
  for (const m of seg.matchAll(/\{name_en:"([^"]*)",number:(\d+)([^{}]*?)(?:features:|\})/g)) {
    const rest = m[3];
    const g = (k) => num(rest.match(new RegExp(`${k}:([\\d.]+)`))?.[1]);
    out.push({ name: m[1], number: Number(m[2]), seats: g('seats'), widthM: g('width_m'), heightM: g('height_m') });
    if (out.length > 40) break;
  }
  return out;
}

async function main() {
  const sd = JSON.parse(await fs.readFile(new URL('data/toho-screens.json', ROOT), 'utf8'));
  const theaters = {};
  let ok = 0;
  for (const t of sd.theaters) {
    const url = BASE + encodeURIComponent(t.id);
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'CinedialBot/1.0 (+https://cinedial.onrender.com)' } });
      if (res.ok) {
        const screens = parseScreens(await res.text());
        if (screens.length) { theaters[t.id] = { url, screens }; ok++; }
      }
    } catch (e) { console.error(t.id, e.message); }
    await sleep(WAIT_MS);
  }
  if (!ok) throw new Error('シネママップから1件も読み取れませんでした');
  await fs.writeFile(OUT, JSON.stringify({ source: 'https://cinema.pmil.me/ja/landing/largest-screens', fetchedAt: new Date().toISOString(), theaters }, null, 2) + '\n');
  console.log(`読み取り ${ok}/${sd.theaters.length} 劇場`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
