// TOHOシネマズ公式サイトから、全国の劇場のスクリーン設備（座席数・寸法・音響・上映形式）と、
// 上映形式ごとの公式「上映作品紹介」に載っている作品を読み取り、data/ に保存する。
//
//   node scripts/scrape-toho-screens.mjs            # 劇場設備＋作品の上映形式
//   node scripts/scrape-toho-screens.mjs formats    # 作品の上映形式だけ（毎日）
//
// 方針：公式サイトが公開しているページだけを、1件ずつ間隔をあけて取得する。
// 403・429・認証要求などで拒否された場合は回避せずに中止し、前回のファイルを残す。
import fs from 'node:fs/promises';
import { parseAccess, parseInstitution, parseServiceFilms } from '../src/optima/tohoParse.js';

const BASE = 'https://www.tohotheater.jp';
const UA = 'CineDial/0.1 (+https://cinedial.onrender.com; theater facility index)';
const DELAY_MS = Number(process.env.SCRAPE_DELAY_MS || 1500);
const SCREENS_OUT = new URL('../data/toho-screens.json', import.meta.url);
const FORMATS_OUT = new URL('../data/toho-formats.json', import.meta.url);
const SERVICES = [
  { id: 'imax', formats: ['IMAX_LASER', 'IMAX_DIGITAL', 'IMAX'], label: 'IMAX' },
  { id: 'dolby-cinema', formats: ['DOLBY_CINEMA'], label: 'ドルビーシネマ' },
  { id: 'mx4d', formats: ['MX4D'], label: 'MX4D' },
  { id: 'screen_x', formats: ['SCREENX'], label: 'SCREEN X' },
  { id: 'tcx_dolbyatmos', formats: ['TCX', 'DOLBY_ATMOS'], label: 'TCX・ドルビーアトモス' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Refused extends Error {}

async function get(url, { sjis = false, json = false } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: json ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(20e3) });
  if ([401, 403, 429].includes(res.status)) throw new Refused(`${url} → HTTP ${res.status}（取得を中止）`);
  if (!res.ok) return null;
  if (json) return res.json();
  const buf = Buffer.from(await res.arrayBuffer());
  return new TextDecoder(sjis ? 'shift_jis' : 'utf-8').decode(buf);
}

async function scrapeFormats() {
  const out = { source: `${BASE}/service/`, fetchedAt: new Date().toISOString(), services: [] };
  for (const s of SERVICES) {
    const html = await get(`${BASE}/service/${s.id}/`);
    out.services.push({ id: s.id, label: s.label, url: `${BASE}/service/${s.id}/`, formats: s.formats, films: html ? parseServiceFilms(html) : [], ok: !!html });
    await sleep(DELAY_MS);
  }
  await fs.writeFile(FORMATS_OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(`上映形式：${out.services.map((s) => `${s.label} ${s.films.length}作品`).join(' / ')}`);
}

async function scrapeScreens() {
  const list = await get(`${BASE}/responsive/json/theater_list.json`, { json: true });
  if (!Array.isArray(list) || list.length < 30) throw new Error('劇場一覧の形式が想定と違います');
  const seen = new Set();
  const theaters = [];
  for (const t of list) {
    const code = String(t.SITE_CD || '').padStart(3, '0');
    if (!/^\d{3}$/.test(code) || seen.has(code)) continue;
    if (/使用不可/.test(String(t.VIT_GROUP_NM || ''))) continue; // 閉館・統合済みの劇場
    seen.add(code);
    const inst = await get(`${BASE}/theater/${code}/institution.html`, { sjis: true });
    await sleep(DELAY_MS);
    const acc = await get(`${BASE}/theater/${code}/access.html`, { sjis: true });
    await sleep(DELAY_MS);
    const screens = inst ? parseInstitution(inst) : [];
    const { address, prefecture } = acc ? parseAccess(acc) : { address: null, prefecture: null };
    theaters.push({
      id: `toho-${code}`, code, chain: 'TOHOシネマズ',
      name: String(t.THEATER_NAME || t.SITE_NM).normalize('NFKC').replace(/^TOHOシネマズ\s*/, 'TOHOシネマズ '),
      prefecture, address, lat: Number(t.LAT) || null, lng: Number(t.LNG) || null,
      url: `${BASE}/theater/${code}/institution.html`, scheduleUrl: `https://hlo.tohotheater.jp/net/schedule/${code}/TNPI2000J01.do`,
      screens, ok: !!inst,
    });
    console.log(`${code} ${theaters.at(-1).name}：${screens.length}スクリーン`);
  }
  const total = theaters.reduce((n, t) => n + t.screens.length, 0);
  if (theaters.filter((t) => t.screens.length).length < 30) throw new Error(`読み取れた劇場が少なすぎます（${total}スクリーン）。ページ構造が変わった可能性があります`);
  await fs.writeFile(SCREENS_OUT, JSON.stringify({ source: `${BASE}/theater/find.html`, fetchedAt: new Date().toISOString(), theaters }, null, 2) + '\n');
  console.log(`${theaters.length}劇場・${total}スクリーンを保存しました`);
}

try {
  if (process.argv[2] !== 'formats') await scrapeScreens();
  await scrapeFormats();
} catch (e) {
  console.error(e instanceof Refused ? `公式サイトに拒否されました：${e.message}` : e);
  process.exit(1);
}
