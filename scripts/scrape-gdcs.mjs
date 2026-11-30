// グランドシネマサンシャイン 池袋の公式「作品一覧」ページをブラウザで開き、
// 上映中作品・上映予定作品を読み取って data/gdcs.json に保存する。
// GitHub Actions から1日2回実行する（.github/workflows/gdcs.yml）。
import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const PAGE = 'https://www.cinemasunshine.co.jp/theater/gdcs/movies/';
const OUT = new URL('../data/gdcs.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; CineDialBot/0.1; +https://cinedial.onrender.com) HeadlessChrome';

async function readList(page) {
  return page.$$eval('.t-movie_list__area .movie', (cards) => cards.map((c) => {
    const a = c.querySelector('.movie__title__link');
    const img = c.querySelector('.movie__image__thumbnail');
    const dateText = [...c.querySelectorAll('.movie__content > div')].map((d) => d.textContent.trim()).find((t) => /公開/.test(t)) || '';
    return {
      title: (a?.textContent || '').trim(),
      subTitle: (c.querySelector('.movie__sub_title')?.textContent || '').trim(),
      url: a ? new URL(a.getAttribute('href'), location.href).href : null,
      image: img?.src || null,
      formats: [...c.querySelectorAll('.movie__tags img')].map((i) => i.alt).filter(Boolean),
      releaseText: dateText,
    };
  }).filter((m) => m.title && m.url));
}

const toDate = (t) => { const m = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(t || ''); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null; };
const idOf = (url) => (/\/movies\/(\d+)\//.exec(url) || [])[1] || url;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ userAgent: UA });
  await page.goto(PAGE, { waitUntil: 'networkidle', timeout: 90e3 });
  await page.waitForSelector('.t-movie_list__area .movie', { timeout: 30e3 });
  const now = await readList(page);
  await page.selectOption('.t-movie_list__area select, select', 'will');
  await page.waitForFunction((n) => document.querySelectorAll('.t-movie_list__area .movie').length !== n || document.querySelector('.movie__content svg.fa-video'), now.length, { timeout: 30e3 }).catch(() => {});
  await page.waitForTimeout(1500);
  const will = await readList(page);

  if (now.length < 3) throw new Error(`上映中作品が少なすぎます（${now.length}件）。ページ構造が変わった可能性があります`);
  const data = {
    source: PAGE,
    fetchedAt: new Date().toISOString(),
    now: now.map((m) => ({ id: idOf(m.url), title: m.title, subTitle: m.subTitle, url: m.url, image: m.image, formats: m.formats })),
    upcoming: will.map((m) => ({ id: idOf(m.url), title: m.title, subTitle: m.subTitle, url: m.url, image: m.image, formats: m.formats, releaseDate: toDate(m.releaseText), releaseLabel: m.releaseText || null })),
  };
  await fs.writeFile(OUT, JSON.stringify(data, null, 2) + '\n');
  console.log(`上映中 ${data.now.length} 件 / 上映予定 ${data.upcoming.length} 件を保存しました`);
} finally {
  await browser.close();
}
