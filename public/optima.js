// 鑑賞環境（Cinema Optima / Screen Glow を統合）：作品ごとのおすすめ環境・全国の劇場とスクリーン・レビュー
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const dt = (ms) => (ms ? new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const num = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? '—' : (Math.round(v * 10 ** d) / 10 ** d).toFixed(d));
const enc = encodeURIComponent;

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let data = {};
  try { data = await res.json(); } catch { /* noop */ }
  return { ok: res.ok, status: res.status, data };
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

export const FORMAT_LABEL = {
  IMAX_LASER: 'IMAXレーザー', IMAX_DIGITAL: 'IMAXデジタル', IMAX: 'IMAX', DOLBY_CINEMA: 'ドルビーシネマ', MX4D: 'MX4D', '4DX': '4DX',
  SCREENX: 'SCREEN X', PREMIUM_THEATER: 'プレミアムシアター', TCX: 'TCX', DOLBY_ATMOS: 'ドルビーアトモス', DTS_X: 'DTS:X', GOON: '轟音シアター',
};
const STATUS = { confirmed: ['ok', '● 確定'], provisional: ['warn', '◐ 暫定'], reference: ['ref', '○ 参考'] };
const SOUND = { immersive: 'イマーシブ音響', imax_12ch: 'IMAX 12ch', imax: 'IMAXサウンド', goon: '轟音シアター', '7.1': '7.1ch', '5.1': '5.1ch' };
const I = {
  ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z"/></svg>',
};

const chips = (formats = [], cls = '') => formats.filter((f) => FORMAT_LABEL[f]).map((f) => `<span class="op-chip ${cls} ${f.startsWith('IMAX') || f === 'DOLBY_CINEMA' ? 'hi' : ''}">${esc(FORMAT_LABEL[f])}</span>`).join('');
const statusBadge = (s) => `<span class="op-badge ${STATUS[s][0]}">${STATUS[s][1]}</span>`;
const stars = (v) => (v ? `<span class="op-stars" aria-label="5点中${num(v)}点"><span style="--v:${(v / 5) * 100}%"></span></span><b class="num">${num(v)}</b>` : '<span class="muted">—</span>');
const filmImg = (f, cls = 'op-img') => filmArt(f, cls);
const sizeText = (s) => (s.widthM && s.heightM ? `${s.widthM}×${s.heightM}m（${num(s.widthM * s.heightM, 0)}m²）` : '寸法非公表');

function scoreBlock(r, size = 'md') {
  return `<div class="op-score ${size}">
    <span class="num big ${r.status === 'reference' ? 'muted' : ''}">${num(r.provisional)}</span>
    ${statusBadge(r.status)}
    ${r.status !== 'confirmed' ? `<span class="op-range num">範囲 ${num(r.lowerBound)}–${num(r.upperBound)}・充足率 ${Math.round(r.coverage * 100)}%</span>` : ''}
  </div>`;
}

// ---------- 作品カード（公式画像は使わず、作品名から決まる配色で描くオリジナルの図版） ----------
const hashStr = (s) => { let h = 2166136261; for (const c of String(s ?? '')) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// [奥の色, 中間色, 光の色, 文字色]：ベルベット・真鍮・夜明けなど映画館の質感から取った配色
const PALETTES = [
  ['#2A0E14', '#7A1F2B', '#F3B562', '#FFF4E2'], ['#0E2226', '#1F5A5C', '#E9C46A', '#F6F1E3'], ['#1B1030', '#5B2A6E', '#FF9E7A', '#FFEFE6'],
  ['#12210F', '#3E5A2B', '#D9C27E', '#F4F1E4'], ['#0D1424', '#24406B', '#FF7A59', '#FDF1E9'], ['#2B1A0E', '#8C4A1E', '#FFD38A', '#FFF6E8'],
  ['#1A0F1F', '#6B2346', '#F7C6A3', '#FFF1EC'], ['#0F1A1C', '#2D4F4A', '#F28F6B', '#F3EFE8'], ['#221616', '#5E3A2E', '#9FD3C7', '#F5EFEA'],
  ['#10131F', '#3B3F7A', '#F5D06F', '#F7F3E8'],
];
export function filmPalette(title) { return PALETTES[hashStr(title) % PALETTES.length]; }
const BADGE = { IMAX: 'IMAX', DOLBY_CINEMA: 'DOLBY CINEMA', MX4D: 'MX4D', '4DX': '4DX', SCREENX: 'SCREEN X' };
function premiumBadges(f) {
  const fm = new Set([...(f?.formats || []), ...(f?.theaters || []).flatMap((t) => t.formats || [])].map((x) => (x.startsWith('IMAX') ? 'IMAX' : x)));
  return Object.keys(BADGE).filter((k) => fm.has(k)).slice(0, 3).map((k) => `<b class="fa-badge${k === 'IMAX' || k === 'DOLBY_CINEMA' ? ' hi' : ''}">${BADGE[k]}</b>`).join('');
}
let artSeq = 0;
export function filmArt(f, cls = 'op-img') {
  const title = f?.title || '';
  const h = hashStr(title); const r = rng(h); const [deep, mid, light, ink] = filmPalette(title);
  const id = `fa${(artSeq++).toString(36)}`;
  const left = h & 1; const px = left ? 30 + r() * 60 : 230 + r() * 60; // 映写窓の位置
  const tilt = (r() - 0.5) * 60;
  const dust = Array.from({ length: 18 }, () => { const t = r(); const x = px + (160 + tilt - px) * t + (r() - 0.5) * 120 * t; const y = 6 + t * 150; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(0.4 + r() * 1.3).toFixed(2)}" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`; }).join('');
  const seats = [0, 1].map((row) => { const y = 168 + row * 18; const w = 26 + row * 4; const n = Math.ceil(340 / (w + 4)) + 1; const off = row ? -w / 2 : 0;
    return Array.from({ length: n }, (_, i) => `<rect x="${(off + i * (w + 4) - 8).toFixed(1)}" y="${y}" width="${w}" height="30" rx="${w * 0.35}"/>`).join(''); }).join('');
  const sprockets = Array.from({ length: 12 }, (_, i) => `<rect x="${left ? 306 : 4}" y="${6 + i * 16.5}" width="9" height="7" rx="1.6"/>`).join('');
  const vertical = [...title].length <= 6 && !/[A-Za-z]{4}/.test(title);
  return `<span class="${cls} film-art${vertical ? ' v' : ''}" style="--fa-deep:${deep};--fa-mid:${mid};--fa-light:${light};--fa-ink:${ink}" role="img" aria-label="${esc(title)}">
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>
      <linearGradient id="${id}g" x1="0" y1="0" x2="${left ? 1 : 0}" y2="1"><stop offset="0" stop-color="${mid}"/><stop offset=".75" stop-color="${deep}"/></linearGradient>
      <linearGradient id="${id}b" x1="${left ? 0 : 1}" y1="0" x2="${left ? 1 : 0}" y2="1"><stop offset="0" stop-color="${light}" stop-opacity=".75"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}v" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
      <filter id="${id}n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="${h % 97}" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0"/></filter>
      <filter id="${id}s"><feGaussianBlur stdDeviation="6"/></filter></defs>
    <rect width="320" height="200" fill="url(#${id}g)"/>
    <circle cx="${(left ? 250 : 70) + (r() - 0.5) * 40}" cy="${40 + r() * 40}" r="${50 + r() * 40}" fill="${light}" opacity=".12" filter="url(#${id}s)"/>
    <polygon points="${px - 4},0 ${px + 4},0 ${190 + tilt},210 ${110 + tilt},210" fill="url(#${id}b)" opacity=".55" filter="url(#${id}s)"/>
    <polygon points="${px - 1.5},0 ${px + 1.5},0 ${168 + tilt},210 ${142 + tilt},210" fill="url(#${id}b)" opacity=".5"/>
    <circle cx="${px}" cy="0" r="10" fill="${light}" opacity=".9" filter="url(#${id}s)"/>
    <g fill="${ink}">${dust}</g>
    <g fill="${deep}" opacity=".92">${seats}</g>
    <g fill="${deep}" opacity=".35">${sprockets}</g>
    <rect width="320" height="200" fill="url(#${id}v)"/>
    <rect width="320" height="200" filter="url(#${id}n)" opacity=".16" style="mix-blend-mode:overlay"/>
  </svg>
  <span class="fa-badges">${premiumBadges(f)}</span>
  <span class="fa-title" aria-hidden="true">${esc(title)}</span></span>`;
}

/** スクリーンに映る光（作品の配色で描くグラデーションと光の筋。ポスター画像は使わない） */
function screenLight({ ix, iy, iw, ih, id, title }) {
  const [deep, mid, light] = filmPalette(title); const r = rng(hashStr(title));
  const streaks = Array.from({ length: 5 }, () => { const x = ix + r() * iw; const w = iw * (0.04 + r() * 0.1); return `<rect x="${x.toFixed(1)}" y="${iy}" width="${w.toFixed(1)}" height="${ih}" fill="${light}" opacity="${(0.05 + r() * 0.12).toFixed(2)}" transform="skewX(${((r() - 0.5) * 30).toFixed(1)})"/>`; }).join('');
  return `<defs><linearGradient id="${id}sc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mid}"/><stop offset=".55" stop-color="${deep}"/><stop offset="1" stop-color="${mid}"/></linearGradient>
    <radialGradient id="${id}sh" cx="${(0.3 + r() * 0.4).toFixed(2)}" cy=".35" r=".6"><stop offset="0" stop-color="${light}" stop-opacity=".75"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
    <clipPath id="${id}cp"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}"/></clipPath></defs>
    <g clip-path="url(#${id}cp)"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="url(#${id}sc)"/><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="url(#${id}sh)"/>${streaks}</g>`;
}

/** 客席から見たスクリーン（比率を切り替えると映像と黒帯が変わる） */
function hallSvg({ widthM, heightM, ratio, film, label }) {
  const W = widthM || 20; const H = heightM || 9;
  const s = Math.min(300 / W, 190 / H); const sw = W * s; const sh = H * s; const sx = 500 - sw / 2; const sy = 24;
  const iw = Math.min(W, H * ratio) * s; const ih = iw / ratio; const ix = sx + (sw - iw) / 2; const iy = sy + (sh - ih) / 2;
  const id = `h${Math.random().toString(36).slice(2, 8)}`;
  const rows = Array.from({ length: 8 }, (_, i) => {
    const t = i / 7; const y = 246 + t * 112 + t * t * 14; const w = 13 + t * 18; const g = 3 + t * 3; const h = 8 + t * 9; const aisle = w * 0.8;
    const tot = 16 * w + 15 * g + 2 * aisle; const x0 = 500 - tot / 2;
    return Array.from({ length: 16 }, (_, j) => `<rect x="${x0 + j * (w + g) + (j >= 4 ? aisle : 0) + (j >= 12 ? aisle : 0)}" y="${y}" width="${w}" height="${h}" rx="${w * 0.28}" fill="${i === 5 && (j === 7 || j === 8) ? '#68B5FF' : '#0F1C2E'}"/>`).join('');
  }).join('');
  const band = (sh - ih) / 2;
  return `<svg class="op-hall" viewBox="0 0 1000 400" role="img" aria-label="${esc(label)}の客席から見た ${ratio.toFixed(2)}:1 の映像範囲">
    <defs><linearGradient id="${id}b" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#68B5FF" stop-opacity="0"/><stop offset="1" stop-color="#9BD0FF" stop-opacity=".16"/></linearGradient>
    <radialGradient id="${id}s" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#68B5FF" stop-opacity=".28"/><stop offset="1" stop-color="#68B5FF" stop-opacity="0"/></radialGradient>
    <filter id="${id}f" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22"/></filter></defs>
    <rect width="1000" height="400" fill="#060B14"/>
    <polygon points="0,0 ${sx - 46},0 ${sx - 46},${sy + sh + 18} 0,400" fill="#0B1626"/><polygon points="1000,0 ${sx + sw + 46},0 ${sx + sw + 46},${sy + sh + 18} 1000,400" fill="#0B1626"/>
    <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="#68B5FF" opacity=".5" filter="url(#${id}f)"/>
    <polygon points="${ix},${iy} ${ix + iw},${iy} ${ix + iw},${iy + ih} 540,400 460,400 ${ix},${iy + ih}" fill="url(#${id}b)"/>
    <ellipse cx="500" cy="${sy + sh + 26}" rx="360" ry="60" fill="url(#${id}s)"/>
    <rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="#020509" stroke="rgba(255,255,255,.16)"/>
    ${screenLight({ ix, iy, iw, ih, id, title: film?.title || label })}
    ${band > 14 ? `<text x="500" y="${sy + band / 2 + 4}" text-anchor="middle" fill="rgba(241,245,250,.45)" font-size="11">黒帯</text><text x="500" y="${sy + sh - band / 2 + 4}" text-anchor="middle" fill="rgba(241,245,250,.45)" font-size="11">黒帯</text>` : ''}
    ${rows}
  </svg>`;
}

// ---------- データ ----------
let filmsCache = null;
async function loadFilms() {
  if (!filmsCache || Date.now() - filmsCache.at > 10 * 60e3) {
    const r = await api('/api/optima/films');
    if (!r.ok) return null;
    filmsCache = { at: Date.now(), data: r.data };
  }
  return filmsCache.data;
}

function filmTile(f) {
  const b = f.best;
  return `<li><a class="op-tile" href="#/film/${enc(f.id)}">
    ${filmImg(f)}
    <span class="op-tile-title">${esc(f.title)}</span>
    <span class="op-tile-chips">${chips(f.formats || [])}</span>
    ${b ? `<span class="op-tile-best"><span class="muted">おすすめ</span> ${esc(b.theaterName.replace('TOHOシネマズ ', ''))} ${esc(b.screenLabel)}（${esc(b.edition)}）</span>` : ''}
    ${f.reviewCount ? `<span class="op-tile-rv">レビュー ${f.reviewCount}件</span>` : ''}
  </a></li>`;
}

const homeState = { q: '', fmt: 'all' };

export async function viewOptimaHome(app) {
  app.innerHTML = '<div class="op-skel" aria-busy="true"></div>';
  const data = await loadFilms();
  if (!data) { app.innerHTML = '<p class="note warn">作品を取得できませんでした。時間をおいて再度お試しください。</p>'; return; }
  const latest = await api('/api/reviews?limit=6');
  const films = data.films;
  const featured = [...films].filter((f) => f.best).sort((a, b) => (b.formats?.length || 0) - (a.formats?.length || 0) || (b.best.provisional || 0) - (a.best.provisional || 0))[0];
  const draw = () => {
    const q = homeState.q.trim().normalize('NFKC');
    const list = films.filter((f) => (!q || f.title.normalize('NFKC').includes(q)) && (homeState.fmt === 'all' || (homeState.fmt === 'premium' ? f.formats?.length : (f.formats || []).includes(homeState.fmt))));
    app.innerHTML = `
      ${featured ? `<section class="op-hero panel" aria-labelledby="hero-t">
        <div class="op-hero-info">
          <span class="eyebrow">今、いちばん良い環境で観るなら</span>
          <h1 id="hero-t">${esc(featured.title)}</h1>
          <div class="op-chips">${chips(featured.formats)}</div>
          <p>全国 ${data.meta.theaterCount} 劇場・${data.meta.screenCount} スクリーンのうち、<b>${esc(featured.best.theaterName)} ${esc(featured.best.screenLabel)}</b>（${esc(featured.best.edition)}）が最も適合します。</p>
          <div class="op-actions"><a class="btn" href="#/film/${enc(featured.id)}">おすすめの上映環境を見る</a><a class="btn sub" href="#/reviews">みんなのレビュー</a></div>
        </div>
        <div class="op-hero-hall">${hallSvg({ widthM: 25, heightM: 12, ratio: featured.formats?.some((x) => x.startsWith('IMAX')) ? 1.9 : 2.39, film: featured, label: featured.best.screenLabel })}</div>
      </section>` : ''}
      <section aria-labelledby="ns-t">
        <div class="op-sec-head"><h2 id="ns-t">上映中の作品 <span class="muted num">${list.length}</span></h2>
          <div class="op-filter">
            <div class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="opq" type="search" placeholder="作品名で探す" value="${esc(homeState.q)}" aria-label="作品名で探す"></div>
            <div class="op-seg" role="group" aria-label="上映形式">${[['all', 'すべて'], ['premium', '特別上映あり'], ['IMAX', 'IMAX'], ['DOLBY_CINEMA', 'ドルビーシネマ'], ['MX4D', 'MX4D']].map(([k, l]) => `<button type="button" data-fmt="${k}" aria-pressed="${homeState.fmt === k}">${l}</button>`).join('')}</div>
          </div>
        </div>
        ${list.length ? `<ul class="op-grid">${list.map(filmTile).join('')}</ul>` : '<p class="empty">該当する作品はありません。</p>'}
      </section>
      ${latest.data.reviews?.length ? `<section class="op-strip" aria-labelledby="rv-t"><div class="op-sec-head"><h2 id="rv-t">最新のレビュー</h2><a href="#/reviews">すべて見る</a></div>
        <ul class="op-reviews compact">${latest.data.reviews.map((r) => reviewItem(r, { showFilm: true })).join('')}</ul></section>` : ''}
      <p class="cd-src">作品：<a href="https://hlo.tohotheater.jp/net/movie/TNPI3090J01.do" target="_blank" rel="noopener">TOHOシネマズ公式「上映中作品」</a>。劇場設備：TOHOシネマズ公式「施設紹介」（取得 ${dt(Date.parse(data.meta.screensFetchedAt))}）。上映形式：公式サービス案内の上映作品紹介（取得 ${dt(Date.parse(data.meta.formatsFetchedAt))}）。
        点数は公式に記載された設備だけで出した独自の比較指標です。各劇場での上映の有無・上映時刻は公式サイトでご確認ください。</p>`;
    app.querySelectorAll('[data-fmt]').forEach((b) => (b.onclick = () => { homeState.fmt = b.dataset.fmt; draw(); }));
    const inp = app.querySelector('#opq');
    inp.oninput = () => { homeState.q = inp.value; const p = inp.selectionStart; draw(); const n = app.querySelector('#opq'); n.focus(); n.setSelectionRange(p, p); };
  };
  draw();
}

// ---------- 作品ごとのおすすめ環境 ----------
function regionSelect(meta, sel) {
  return `<label class="op-field">地域<select id="op-region"><option value="">全国</option>${meta.regions.map(([r, ps]) => `<optgroup label="${esc(r)}"><option value="r:${esc(r)}" ${sel.region === r ? 'selected' : ''}>${esc(r)}すべて</option>${ps.map((p) => `<option value="p:${esc(p)}" ${sel.pref === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
}

function candidate(x, rank, film) {
  const s = x.screen; const r = x.result; const rv = x.reviews;
  return `<article class="ticket">
    <div class="ticket-l">
      <div class="op-row"><span class="num muted">${String(rank).padStart(2, '0')}</span>
        <a href="#/screen/${enc(s.id)}${film ? `?film=${enc(film.id)}` : ''}"><b>${esc(x.theater.name)} / ${esc(s.label)}</b></a>
        <span class="muted">${esc(x.theater.prefecture || '')}</span></div>
      <div>${esc(r.edition)}　${chips(s.formats)}</div>
      <div class="muted small">${sizeText(s)}・${SOUND[s.soundTier] || '音響不明'}・${s.seats ? `${s.seats}席` : '席数不明'}</div>
      <div class="small">${rv ? `レビュー ${stars(rv.avgOverall)} <span class="muted">（${rv.count}件）</span>` : '<span class="muted">レビューはまだありません</span>'}</div>
      <div class="op-links small"><a href="#/screen/${enc(s.id)}${film ? `?film=${enc(film.id)}` : ''}#review">レビューを書く</a></div>
    </div>
    <div class="ticket-r">${scoreBlock(r)}</div>
  </article>`;
}

function breakdown(r) {
  return `<table class="op-tbl"><thead><tr><th>項目</th><th class="r">配点</th><th class="r">点</th><th>根拠</th></tr></thead><tbody>
    ${r.perCriterion.map((c) => `<tr><td>${esc(c.label)}</td><td class="r num">${c.weight}</td><td class="r num">${c.known ? num(c.score) : '不明'}</td><td class="small">${esc(c.explanation)}</td></tr>`).join('')}
  </tbody></table>`;
}

const filmState = { region: '', pref: '', sort: 'score', unit: 'screen' };

export async function viewFilmEnv(app, id) {
  app.innerHTML = '<div class="op-skel" aria-busy="true"></div>';
  const qs = new URLSearchParams({ ...(filmState.pref ? { pref: filmState.pref } : {}), ...(filmState.region ? { region: filmState.region } : {}), sort: filmState.sort });
  const r = await api(`/api/optima/films/${enc(id)}?${qs}`);
  if (!r.ok) { app.innerHTML = '<p class="note warn">作品が見つかりません。上映が終了した可能性があります。</p><a class="btn sub" href="#/">上映中の作品へ</a>'; return; }
  const d = r.data; const f = d.film;
  const list = filmState.unit === 'theater' ? d.theaters : d.screens;
  const top = d.screens[0];
  app.innerHTML = `<a class="back" href="#/">‹ 上映中の作品</a>
    <article class="op-film">
      ${filmImg(d.formats ? { ...f, formats: d.formats, theaters: [] } : f, 'op-img op-film-img')}
      <div class="op-film-info">
        <h1>${esc(f.title)}</h1>
        <p class="muted">${f.upcoming ? `${f.releaseDate ? `${esc(f.releaseDate)} 公開予定` : '公開予定'}` : '上映中'}${f.director ? `・監督 ${esc(f.director)}` : ''}</p>
        ${f.cast ? `<p class="small muted">出演 ${esc(f.cast)}</p>` : ''}
        <div class="op-chips">${d.formats === null ? '<span class="muted small">上映形式を取得できませんでした</span>' : d.formats.length ? chips(d.formats) : '<span class="op-chip">通常上映</span>'}</div>
        <p class="small muted">上映形式は TOHOシネマズ公式のサービス案内（上映作品紹介）に載っているものです。</p>
        ${[...new Map((f.theaters || []).map((t) => [t.url, t])).values()].map((t) => `<a class="op-ext" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.name)}公式の作品ページ ${I.ext}</a>`).join('')}
      </div>
    </article>
    ${top ? `<section class="panel op-pad" aria-labelledby="top-t">
      <h2 id="top-t">いちばんのおすすめ：${esc(top.theater.name)} ${esc(top.screen.label)}</h2>
      <div class="op-top">
        <div>${hallSvg({ widthM: top.screen.widthM, heightM: top.screen.heightM, ratio: top.result.matchedFormat?.startsWith('IMAX') ? 1.9 : 2.39, film: f, label: `${top.theater.name} ${top.screen.label}` })}
          <p class="small muted">${top.screen.widthM ? '' : 'スクリーン寸法が非公表のため、図の大きさは目安です。'}作品の画面比率は公表されていないため、IMAX は 1.90:1、それ以外は 2.39:1 で描いています。</p></div>
        <div>${scoreBlock(top.result, 'lg')}<p>${esc(top.result.edition)}　${chips(top.screen.formats)}</p>${breakdown(top.result)}</div>
      </div>
    </section>` : ''}
    <section aria-labelledby="cand-t">
      <div class="op-sec-head"><h2 id="cand-t">上映環境のランキング <span class="muted small">全国 ${d.total} スクリーンを評価</span></h2></div>
      <div class="op-filter">
        ${regionSelect(d.meta.regions ? d.meta : { regions: (await api('/api/optima/meta')).data.regions }, filmState)}
        <div class="op-seg" role="group" aria-label="並べ替え"><button type="button" data-sort="score" aria-pressed="${filmState.sort === 'score'}">環境スコア</button><button type="button" data-sort="reviews" aria-pressed="${filmState.sort === 'reviews'}">レビュー評価</button></div>
        <div class="op-seg" role="group" aria-label="単位"><button type="button" data-unit="screen" aria-pressed="${filmState.unit === 'screen'}">スクリーンごと</button><button type="button" data-unit="theater" aria-pressed="${filmState.unit === 'theater'}">劇場ごと</button></div>
      </div>
      ${filmState.unit === 'theater' ? '<p class="small muted">劇場ごとは、この作品で最も評価の高いスクリーンを代表にしています（劇場全体の品質ではありません）。</p>' : ''}
      ${list.length ? `<div class="op-list">${list.slice(0, 30).map((x, i) => candidate(x, i + 1, f)).join('')}</div>` : '<p class="empty">この地域には対象のスクリーンがありません。</p>'}
      <p class="small muted">各劇場でこの作品を上映しているか、どの上映形式で上映するかは確認していません（設備の適合のみの評価）。上映時刻と予約は公式サイトでご確認ください。不明な項目は0点にせず、暫定点と取りうる範囲で示しています。</p>
    </section>
    <section class="panel op-pad" aria-labelledby="rv-t">
      <div class="op-sec-head"><h2 id="rv-t">この作品のレビュー <span class="muted num">${d.reviews.length}</span></h2></div>
      ${d.reviews.length ? `<ul class="op-reviews">${d.reviews.map((x) => reviewItem(x, { showScreen: true })).join('')}</ul>` : '<p class="muted">まだレビューはありません。観たスクリーンのページから投稿できます。</p>'}
    </section>`;
  app.querySelector('#op-region').onchange = (e) => { const v = e.target.value; filmState.region = v.startsWith('r:') ? v.slice(2) : ''; filmState.pref = v.startsWith('p:') ? v.slice(2) : ''; viewFilmEnv(app, id); };
  app.querySelectorAll('[data-sort]').forEach((b) => (b.onclick = () => { filmState.sort = b.dataset.sort; viewFilmEnv(app, id); }));
  app.querySelectorAll('[data-unit]').forEach((b) => (b.onclick = () => { filmState.unit = b.dataset.unit; viewFilmEnv(app, id); }));
}

// ---------- 劇場 ----------
// チェーンごとの差し色（全チェーンを同じ扱いで見せるため、TOHO だけを強調しない）
const CHAIN_HUE = { toho: 4, aeon: 330, movix: 210, united: 28, tjoy: 190, '109': 265, sunshine: 45, corona: 150, korona: 150, forum: 120, star: 55, ttcg: 175, kinezo: 300, custom: 95 };
const chainHue = (key, name) => CHAIN_HUE[key] ?? (hashStr(name || key || '') % 360);
const chainTag = (t) => `<span class="op-chain" style="--ch:${chainHue(t.chainKey, t.chain)}">${esc(t.chain || 'その他')}</span>`;
const typeBadges = (types = []) => (types || []).map((x) => `<span class="op-type${/IMAX|ドルビーシネマ/.test(x) ? ' hi' : ''}">${esc(x)}</span>`).join('');
const fmtLabel = (formatLabels, f) => formatLabels?.[f] || FORMAT_LABEL[f] || f;
const SRC_NOTE = { official: '公式記載', pmil: 'シネママップ掲載', custom: '手動登録' };
const srcNote = (src) => SRC_NOTE[src] || '';
const sizeOf = (t) => (t.maxSize?.widthM && t.maxSize?.heightM ? `${t.maxSize.widthM}×${t.maxSize.heightM}m` : '');

function theaterCredit(t, meta = {}) {
  if (t.source === 'pmil') return `出典：${t.sourceUrl ? `<a href="${esc(t.sourceUrl)}" target="_blank" rel="noopener">シネママップ</a>` : '<a href="https://cinema.pmil.me/" target="_blank" rel="noopener">シネママップ</a>'}${meta.pmilFetchedAt ? `（取得 ${dt(Date.parse(meta.pmilFetchedAt))}）` : ''}。寸法・設備は掲載値で、実際の映写範囲や最新の設備とは異なる場合があります。`;
  if (t.source === 'custom') return '運営が手動で登録した劇場です。寸法・設備は登録時点の情報で、実際とは異なる場合があります。';
  return `出典：TOHOシネマズ公式「施設紹介」${meta.screensFetchedAt ? `（取得 ${dt(Date.parse(meta.screensFetchedAt))}）` : ''}。${meta.pmilFetchedAt ? `公式に寸法の記載がないスクリーンは<a href="https://cinema.pmil.me/ja/landing/largest-screens" target="_blank" rel="noopener">シネママップ</a>の掲載値で補っています（取得 ${dt(Date.parse(meta.pmilFetchedAt))}）。` : ''}寸法は掲載値で、実際の映写範囲とは異なる場合があります。`;
}

function theaterCard(t, formatLabels) {
  const size = sizeOf(t);
  const fm = (t.formats || []).map((f) => fmtLabel(formatLabels, f));
  const types = t.screenTypes?.length ? t.screenTypes : fm;
  return `<li><a class="panel op-card op-thcard" href="#/theater/${enc(t.id)}" style="--ch:${chainHue(t.chainKey, t.chain)}">
    <span class="op-card-top">${chainTag(t)}<span class="muted small">${esc(t.prefecture || '都道府県不明')}</span></span>
    <b class="op-card-name">${esc(t.name)}</b>
    <span class="muted small">${t.screenCount ? `${t.screenCount}スクリーン` : 'スクリーン数不明'}${t.seats ? `・${Number(t.seats).toLocaleString('ja-JP')}席` : ''}${t.reviewCount ? `・レビュー ${t.reviewCount}件` : ''}</span>
    <span class="op-card-size small">${size ? `<span class="muted">最大</span> <b class="num">${size}</b>${t.maxArea ? ` <span class="muted num">（${num(t.maxArea, 0)}m²）</span>` : ''}` : t.maxArea ? `<span class="muted">最大</span> <b class="num">${num(t.maxArea, 0)}m²</b>` : '<span class="muted">寸法の掲載なし</span>'}</span>
    ${types.length ? `<span class="op-types">${typeBadges(types)}</span>` : ''}</a></li>`;
}

const thState = { region: '', pref: '', q: '', chain: '', shown: 60 };
const TH_PAGE = 60;
export async function viewTheaters(app) {
  const qs = new URLSearchParams({ ...(thState.region ? { region: thState.region } : {}), ...(thState.pref ? { pref: thState.pref } : {}), ...(thState.q ? { q: thState.q } : {}), ...(thState.chain ? { chain: thState.chain } : {}) });
  if (!app.querySelector('.op-cards')) app.innerHTML = '<div class="op-skel" aria-busy="true"></div>';
  const r = await api(`/api/optima/theaters?${qs}`);
  if (!r.ok) { app.innerHTML = '<p class="note warn">劇場の情報を取得できませんでした。</p>'; return; }
  const d = r.data; const theaters = d.theaters || []; const meta = d.meta || {};
  const chainsList = (d.chains || []).filter((c) => c && c.key);
  const totalAll = chainsList.reduce((a, c) => a + (c.count || 0), 0) || theaters.length;
  const regions = d.regions ? d : meta.regions ? meta : { regions: [] };
  const draw = () => {
    const list = theaters.slice(0, thState.shown);
    app.innerHTML = `<div class="op-sec-head"><h1>全国の劇場・スクリーン <span class="muted num">${theaters.length}館</span></h1></div>
      <div class="op-chainbar" role="group" aria-label="チェーンで絞り込む">
        <button type="button" class="op-chainchip" data-chain="" aria-pressed="${!thState.chain}">すべて <span class="num">${totalAll}</span></button>
        ${chainsList.map((c) => `<button type="button" class="op-chainchip" data-chain="${esc(c.key)}" style="--ch:${chainHue(c.key, c.name)}" aria-pressed="${thState.chain === c.key}">${esc(c.name)} <span class="num">${c.count ?? ''}</span></button>`).join('')}
      </div>
      <div class="op-filter">${regionSelect(regions, thState)}
        <form id="thq" class="search" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input name="q" type="search" placeholder="劇場名・住所で探す" value="${esc(thState.q)}" aria-label="劇場名・住所で探す"></form></div>
      ${theaters.length ? `<ul class="op-cards">${list.map((t) => theaterCard(t, d.formatLabels)).join('')}</ul>
        ${theaters.length > list.length ? `<div class="op-more"><button type="button" class="btn sub" id="th-more">もっと見る <span class="muted num">（残り ${theaters.length - list.length}館）</span></button></div>` : ''}` : '<p class="empty">該当する劇場はありません。</p>'}
      <p class="cd-src">TOHOシネマズの劇場は公式「施設紹介」${meta.screensFetchedAt ? `（取得 ${dt(Date.parse(meta.screensFetchedAt))}）` : ''}、その他のチェーンは<a href="https://cinema.pmil.me/" target="_blank" rel="noopener">シネママップ</a>の掲載情報${meta.pmilFetchedAt ? `（取得 ${dt(Date.parse(meta.pmilFetchedAt))}）` : ''}と運営による手動登録をもとにしています。設備や寸法は変わることがあるため、最新の情報は各劇場の公式サイトでご確認ください。</p>`;
    app.querySelectorAll('[data-chain]').forEach((b) => (b.onclick = () => { thState.chain = b.dataset.chain; thState.shown = TH_PAGE; viewTheaters(app); }));
    app.querySelector('#op-region').onchange = (e) => { const v = e.target.value; thState.region = v.startsWith('r:') ? v.slice(2) : ''; thState.pref = v.startsWith('p:') ? v.slice(2) : ''; thState.shown = TH_PAGE; viewTheaters(app); };
    app.querySelector('#thq').onsubmit = (e) => { e.preventDefault(); thState.q = e.target.q.value.trim(); thState.shown = TH_PAGE; viewTheaters(app); };
    const more = app.querySelector('#th-more');
    if (more) more.onclick = () => { const y = window.scrollY; thState.shown += TH_PAGE; draw(); window.scrollTo(0, y); };
  };
  draw();
}

export async function viewTheater(app, id) {
  const r = await api(`/api/optima/theaters/${enc(id)}`);
  if (!r.ok) { app.innerHTML = '<p class="note warn">劇場が見つかりません。</p><a class="btn sub" href="#/theaters">劇場一覧へ</a>'; return; }
  const t = r.data.theater; const meta = r.data.meta || {}; const fl = r.data.formatLabels || meta.formatLabels;
  const screens = t.screens || []; const reviews = r.data.reviews || [];
  const featureCell = (s) => {
    const labels = s.featureLabels?.length ? s.featureLabels : (s.formats || []).map((f) => fmtLabel(fl, f));
    return labels.length ? `<span class="op-types">${typeBadges(labels)}</span>` : '<span class="muted small">通常</span>';
  };
  app.innerHTML = `<a class="back" href="#/theaters">‹ 劇場一覧</a>
    <div class="op-th-head" style="--ch:${chainHue(t.chainKey, t.chain)}">
      <div class="op-card-top">${chainTag(t)}<span class="muted small">${esc(t.prefecture || '')}</span></div>
      <h1>${esc(t.name)}</h1>
      <p class="muted">${esc(t.address || t.prefecture || '')}</p>
      ${t.screenTypes?.length ? `<div class="op-types">${typeBadges(t.screenTypes)}</div>` : ''}
      ${t.url ? `<div class="op-actions"><a class="btn sub" href="${esc(t.url)}" target="_blank" rel="noopener">${t.source === 'official' || t.chainKey === 'toho' ? '公式の施設紹介' : '劇場の公式サイト'} ${I.ext}</a></div>` : ''}
    </div>
    ${screens.length ? `<div class="op-tbl-wrap panel"><table class="op-tbl"><thead><tr><th>スクリーン</th><th class="r">座席</th><th class="r">幅×高さ</th><th class="r">面積</th><th>設備・上映形式</th><th>音響</th><th>レビュー</th></tr></thead><tbody>
      ${screens.map((s) => `<tr><td><a href="#/screen/${enc(s.id)}"><b>${esc(s.label)}</b></a></td><td class="r num">${s.seats ?? '—'}${s.wheelchair ? `<span class="muted small">+${s.wheelchair}</span>` : ''}</td>
        <td class="r num">${s.widthM && s.heightM ? `${s.widthM}×${s.heightM}m${s.sizeSource ? `<span class="op-src">${srcNote(s.sizeSource)}</span>` : ''}` : '掲載なし'}</td><td class="r num">${s.widthM && s.heightM ? `${num(s.widthM * s.heightM, 0)}m²` : '—'}</td>
        <td>${featureCell(s)}</td><td class="small">${esc(s.sound || SOUND[s.soundTier] || '—')}</td>
        <td>${s.reviews ? `${stars(s.reviews.avgOverall)} <span class="muted small">${s.reviews.count}件</span>` : '<span class="muted small">—</span>'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">スクリーンの情報はまだありません。</p>'}
    <section class="panel op-pad"><h2>この劇場のレビュー</h2>${reviews.length ? `<ul class="op-reviews">${reviews.map((x) => reviewItem(x, { showFilm: true, showScreen: true })).join('')}</ul>` : '<p class="muted">まだレビューはありません。</p>'}</section>
    <p class="cd-src">${theaterCredit(t, meta)}</p>`;
}

// ---------- スクリーン（シミュレーターとレビュー投稿） ----------
export async function viewScreen(app, id, params) {
  const filmId = params.get('film') || '';
  const [r, films] = await Promise.all([api(`/api/optima/screens/${enc(id)}${filmId ? `?film=${enc(filmId)}` : ''}`), loadFilms()]);
  if (!r.ok) { app.innerHTML = '<p class="note warn">スクリーンが見つかりません。</p><a class="btn sub" href="#/theaters">劇場一覧へ</a>'; return; }
  const { screen: s, evaluation, film, reviews, reviewStats } = r.data;
  let t = r.data.theater || {};
  if (!t.source && t.id) { const th = await api(`/api/optima/theaters/${enc(t.id)}`); if (th.ok && th.data.theater) { const { screens: _s, ...rest } = th.data.theater; t = { ...rest, ...t, source: rest.source, chain: rest.chain, chainKey: rest.chainKey, sourceUrl: rest.sourceUrl }; } }
  const noSize = t.source === 'official' || t.chainKey === 'toho' ? '非公表' : '掲載なし';
  const filmObj = films?.films.find((x) => x.id === filmId);
  const ratios = (s.formats || []).some((f) => f.startsWith('IMAX')) ? [1.43, 1.9, 2.39] : [1.85, 2.39];
  let ratio = ratios.includes(1.9) ? 1.9 : 2.39; let dist = s.widthM ? Math.round(s.widthM * 1.2) : 15;
  app.innerHTML = `<a class="back" href="#/theater/${enc(t.id)}">‹ ${esc(t.name)}</a>
    <div class="op-sec-head"><h1>${esc(t.name)} ${esc(s.label)}</h1></div>
    <div class="op-card-top">${chainTag(t)}<span class="muted small">${esc(t.prefecture || '')}</span></div>
    <div class="op-chips">${s.featureLabels?.length ? typeBadges(s.featureLabels) : chips(s.formats || [])}</div>
    <div class="op-specs">
      <div class="panel op-pad"><span class="eyebrow">座席</span><b class="num big">${s.seats ?? '—'}</b><span class="muted small">${s.wheelchair ? `車椅子 ${s.wheelchair}` : ''}</span></div>
      <div class="panel op-pad"><span class="eyebrow">スクリーン</span><b class="num big">${s.widthM ? `${s.widthM}×${s.heightM}m` : noSize}</b><span class="muted small">${s.widthM ? `${num(s.widthM * s.heightM, 0)}m²${srcNote(s.sizeSource) ? `（${srcNote(s.sizeSource)}）` : ''}` : '寸法の掲載なし'}</span></div>
      <div class="panel op-pad"><span class="eyebrow">音響</span><b>${esc(SOUND[s.soundTier] || '不明')}</b><span class="muted small">${esc(s.sound || '')}</span></div>
      <div class="panel op-pad"><span class="eyebrow">レビュー</span>${reviewStats ? `<span>${stars(reviewStats.avgOverall)}</span><span class="muted small">${reviewStats.count}件・映像 ${num(reviewStats.avgPicture)}／音響 ${num(reviewStats.avgSound)}／座席 ${num(reviewStats.avgSeat)}</span>` : '<span class="muted">まだありません</span>'}</div>
    </div>
    <section class="panel op-pad" aria-labelledby="sim-t">
      <h2 id="sim-t">見え方のシミュレーション</h2>
      <div id="op-hall"></div>
      <div class="op-filter">
        <div class="op-seg" role="group" aria-label="画面比率">${ratios.map((x) => `<button type="button" data-ratio="${x}" class="num">${x.toFixed(2)}:1</button>`).join('')}</div>
        ${s.widthM ? `<label class="op-field op-range-field" for="op-dist">スクリーンからの距離 <b class="num" id="op-distv"></b><input id="op-dist" type="range" min="4" max="${Math.max(30, Math.round(s.widthM * 2.5))}" step="0.5" value="${dist}"></label>` : ''}
      </div>
      <dl class="op-kv" id="op-kv"></dl>
      <p class="small muted">平面スクリーンに映像を収める簡易モデルです。${s.widthM ? `寸法は${srcNote(s.sizeSource) || '掲載'}の最大寸法で、実際の映写範囲や座席位置は考慮していません。` : 'このスクリーンは寸法の掲載がないため、図の大きさは目安で視野角は計算しません。'}</p>
    </section>
    <section class="panel op-pad" aria-labelledby="ev-t">
      <h2 id="ev-t">作品で評価する</h2>
      <label class="op-field">作品<select id="op-film"><option value="">作品を選ぶ</option>${(films?.films || []).map((f) => `<option value="${esc(f.id)}" ${f.id === filmId ? 'selected' : ''}>${esc(f.title)}</option>`).join('')}</select></label>
      ${evaluation ? `<div class="op-top"><div>${scoreBlock(evaluation, 'lg')}<p>${esc(evaluation.edition)}</p></div><div>${breakdown(evaluation)}</div></div>` : '<p class="muted small">作品を選ぶと、このスクリーンでの環境スコアと根拠を表示します。</p>'}
    </section>
    <section class="panel op-pad" id="review" aria-labelledby="rf-t">
      <h2 id="rf-t">レビューを書く</h2>
      ${reviewForm({ films: films?.films || [], filmId, screenId: s.id })}
    </section>
    <section class="panel op-pad" aria-labelledby="rl-t">
      <h2 id="rl-t">このスクリーンのレビュー <span class="muted num">${reviews.length}</span></h2>
      ${reviews.length ? `<ul class="op-reviews">${reviews.map((x) => reviewItem(x, { showFilm: true })).join('')}</ul>` : '<p class="muted">まだレビューはありません。</p>'}
    </section>
    <p class="cd-src">${t.source === 'pmil' || t.source === 'custom' ? theaterCredit(t, r.data.meta || {}) : `出典：${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">TOHOシネマズ公式「施設紹介」</a>` : 'TOHOシネマズ公式「施設紹介」'}${r.data.meta?.screensFetchedAt ? `（取得 ${dt(Date.parse(r.data.meta.screensFetchedAt))}）` : ''}。`}${t.url && t.source !== 'official' && t.chainKey !== 'toho' ? ` <a href="${esc(t.url)}" target="_blank" rel="noopener">劇場の公式サイト ${I.ext}</a>` : ''}</p>`;
  const drawHall = () => {
    app.querySelector('#op-hall').innerHTML = hallSvg({ widthM: s.widthM, heightM: s.heightM, ratio, film: filmObj, label: `${t.name} ${s.label}` });
    app.querySelectorAll('[data-ratio]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ratio) === ratio)));
    const kv = [];
    if (s.widthM) {
      const iw = Math.min(s.widthM, s.heightM * ratio); const ih = iw / ratio;
      const fov = (2 * Math.atan(iw / 2 / dist) * 180) / Math.PI;
      kv.push(['映像サイズ', `${num(iw)}×${num(ih)}m`], ['映像面積', `${num(iw * ih)}m²`], ['画面利用率', `${num((iw * ih * 100) / (s.widthM * s.heightM))}%`], ['水平視野角（中央席）', `${num(fov)}°`]);
      const dv = app.querySelector('#op-distv'); if (dv) dv.textContent = `${num(dist)}m`;
    } else kv.push(['映像サイズ', '寸法非公表のため不明']);
    app.querySelector('#op-kv').innerHTML = kv.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('');
  };
  app.querySelectorAll('[data-ratio]').forEach((b) => (b.onclick = () => { ratio = Number(b.dataset.ratio); drawHall(); }));
  const rng = app.querySelector('#op-dist'); if (rng) rng.oninput = () => { dist = Number(rng.value); drawHall(); };
  drawHall();
  app.querySelector('#op-film').onchange = (e) => { location.hash = `#/screen/${enc(s.id)}${e.target.value ? `?film=${enc(e.target.value)}` : ''}`; };
  bindReviewForm(app, () => viewScreen(app, id, params));
  if (location.hash.endsWith('#review') || params.get('write')) app.querySelector('#review')?.scrollIntoView();
}

// ---------- レビュー ----------
function reviewItem(r, { showFilm = false, showScreen = false } = {}) {
  const sub = [['映像', r.ratings.picture], ['音響', r.ratings.sound], ['座席', r.ratings.seat]].filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join('・');
  return `<li class="op-review">
    <div class="op-row">${stars(r.ratings.overall)}<span class="muted small">${esc(r.nickname)}・${esc(r.viewedOn)} 鑑賞${r.seat ? `・座席 ${esc(r.seat)}` : ''}</span></div>
    ${showFilm ? `<a class="small" href="#/film/${enc(r.filmId)}"><b>${esc(r.filmTitle || '')}</b></a>` : ''}
    ${showScreen || showFilm ? `<a class="small muted" href="#/screen/${enc(r.screenId)}">${esc(r.theaterName || '')} ${esc(r.screenLabel || '')}</a>` : ''}
    ${sub ? `<span class="small muted">${sub}</span>` : ''}
    ${r.comment ? `<p>${esc(r.comment)}</p>` : ''}
  </li>`;
}

function ratingInput(key, label, required) {
  return `<fieldset class="op-rate"><legend>${label}${required ? '（必須）' : '（任意）'}</legend>
    ${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="r-${key}" value="${n}"><span aria-hidden="true">${I.star}</span><span class="sr">${n}点</span></label>`).join('')}
    <span class="op-err small" data-err="${key}"></span></fieldset>`;
}

function reviewForm({ films, filmId, screenId }) {
  return `<form id="op-rf" class="op-form" novalidate>
    <input type="hidden" name="screenId" value="${esc(screenId)}">
    <label class="op-field">観た作品<select name="filmId" required><option value="">選んでください</option>${films.map((f) => `<option value="${esc(f.id)}" ${f.id === filmId ? 'selected' : ''}>${esc(f.title)}</option>`).join('')}</select><span class="op-err small" data-err="filmId"></span></label>
    <label class="op-field">鑑賞日<input type="date" name="viewedOn" max="${jstToday()}" value="${jstToday()}" required><span class="op-err small" data-err="viewedOn"></span></label>
    ${ratingInput('overall', '総合', true)}${ratingInput('picture', '映像', false)}${ratingInput('sound', '音響', false)}${ratingInput('seat', '座席の見やすさ', false)}
    <label class="op-field">座った席（任意）<input name="seat" maxlength="20" placeholder="例：G列中央"></label>
    <label class="op-field">感想（任意・1000文字まで）<textarea name="comment" maxlength="1000" rows="4" placeholder="映像・音響・座席について気づいたこと"></textarea><span class="op-err small" data-err="comment"></span></label>
    <label class="op-field">ニックネーム（任意）<input name="nickname" maxlength="20" placeholder="匿名"></label>
    <label class="op-hp" aria-hidden="true">ウェブサイト<input name="website" tabindex="-1" autocomplete="off"></label>
    <button class="btn" type="submit">レビューを投稿</button>
    <p class="small muted">投稿内容は公開されます。個人情報やURLは書き込まないでください。不適切な投稿は運営が非表示にします。</p>
  </form>`;
}

function bindReviewForm(app, reload) {
  const f = app.querySelector('#op-rf');
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const ratings = Object.fromEntries(['overall', 'picture', 'sound', 'seat'].map((k) => [k, fd.get(`r-${k}`) || undefined]));
    f.querySelectorAll('[data-err]').forEach((x) => (x.textContent = ''));
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    const res = await api('/api/reviews', { method: 'POST', body: { filmId: fd.get('filmId'), screenId: fd.get('screenId'), viewedOn: fd.get('viewedOn'), ratings, seat: fd.get('seat'), comment: fd.get('comment'), nickname: fd.get('nickname'), website: fd.get('website') } });
    btn.disabled = false;
    if (res.ok) { toast('レビューを投稿しました'); filmsCache = null; reload(); return; }
    if (res.data.errors) {
      for (const [k, v] of Object.entries(res.data.errors)) { const el = f.querySelector(`[data-err="${k}"]`); if (el) el.textContent = v; else toast(v); }
      f.querySelector('[data-err]:not(:empty)')?.closest('label, fieldset')?.scrollIntoView({ block: 'center' });
    } else toast(res.data.message || '投稿できませんでした。時間をおいて再度お試しください。');
  };
}

export async function viewReviews(app) {
  const r = await api('/api/reviews?limit=100');
  app.innerHTML = `<div class="op-sec-head"><h1>みんなのレビュー</h1></div>
    <p class="muted">作品とスクリーンの組み合わせごとのレビューです。投稿は各スクリーンのページから行えます。</p>
    ${r.data.reviews?.length ? `<ul class="op-reviews">${r.data.reviews.map((x) => reviewItem(x, { showFilm: true })).join('')}</ul>` : '<div class="empty">まだレビューはありません。<a href="#/">上映中の作品</a>からスクリーンを選んで、最初のレビューを書いてください。</div>'}`;
}

// ---------- テーマ ----------
export function initTheme() {
  const btn = document.getElementById('themeBtn');
  if (!btn) return;
  const cur = () => document.documentElement.dataset.theme || 'dark';
  const label = () => { btn.setAttribute('aria-label', cur() === 'dark' ? 'ライトテーマに切り替える' : 'ダークテーマに切り替える'); };
  label();
  btn.onclick = () => {
    const next = cur() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('cd-theme', next); } catch { /* noop */ }
    label();
  };
}

// ---------- 運営：レビューの非表示 ----------
export async function renderReviewAdmin(el) {
  const r = await api('/api/admin/reviews');
  if (!r.ok) { el.innerHTML = ''; return; }
  const list = r.data.reviews || [];
  el.innerHTML = `<section class="card panel" style="margin-top:16px"><h2>レビュー（最新200件）</h2>
    ${list.length ? `<div class="scroll"><table><thead><tr><th>投稿</th><th>作品・スクリーン</th><th>評価</th><th>感想</th><th>表示</th></tr></thead><tbody>
    ${list.map((x) => `<tr><td>${dt(x.createdAt)}<br><span class="muted">${esc(x.nickname)}</span></td><td>${esc(x.filmTitle || x.filmId)}<br><span class="muted">${esc(x.theaterName || '')} ${esc(x.screenLabel || '')}</span></td>
      <td class="num">${x.ratings.overall}</td><td style="max-width:360px">${esc(x.comment || '—')}</td>
      <td><label class="check" style="margin:0"><input type="checkbox" data-hide="${esc(x.id)}" ${x.hidden ? 'checked' : ''}> 非表示</label></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted small">レビューはまだありません。</p>'}</section>`;
  el.querySelectorAll('[data-hide]').forEach((c) => (c.onchange = async () => {
    const res = await api(`/api/admin/reviews/${enc(c.dataset.hide)}`, { method: 'POST', body: { hidden: c.checked } });
    toast(res.ok ? (c.checked ? '非表示にしました' : '表示に戻しました') : '変更できませんでした');
  }));
}
