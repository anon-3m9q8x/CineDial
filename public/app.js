// Cinedial フロントエンド（ハッシュルーティングの小さなSPA）
import { initTheme, renderReviewAdmin, viewFilmEnv, viewOptimaHome, viewReviews, viewScreen, viewTheater, viewTheaters } from './optima.js';
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = (n) => `¥${Number(n).toLocaleString('ja-JP')}`;
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const jstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const clock = (ms) => new Date(ms).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dt = (ms) => new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

let cleanup = [];
const onLeave = (fn) => cleanup.push(fn);
let me = null;
let appConfig = { demo: false };

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'content-type': 'application/json', ...(opts.headers || {}) }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* noop */ }
  return { ok: res.ok, status: res.status, data: data || {} };
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } },
};

// ---------- ポスター（作品ごとのイラスト） ----------
function poster(kind) {
  const P = {
    dawn: `<defs><linearGradient id="gd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d4f86"/><stop offset=".45" stop-color="#d9775a"/><stop offset=".62" stop-color="#f6c06a"/></linearGradient></defs><rect width="160" height="100" fill="url(#gd)"/><circle cx="80" cy="64" r="9" fill="#fff3c4"/><path d="M0 62 30 48 52 58 78 44 104 57 128 46 160 58V100H0z" fill="#3d3a4f" opacity=".85"/><path d="M0 74h160v26H0z" fill="#2b2733"/><path d="M20 72h60v-6H20z" fill="#1d1a22"/><g fill="#f8d98b">${[24, 32, 40, 48, 56, 64, 72].map((x) => `<rect x="${x}" y="67.5" width="4" height="2"/>`).join('')}</g><path d="M0 76h160" stroke="#544a5e" stroke-width="1"/>`,
    city: `<defs><linearGradient id="gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26355e"/><stop offset=".6" stop-color="#8a79b6"/><stop offset="1" stop-color="#e6a7a0"/></linearGradient></defs><rect width="160" height="100" fill="url(#gc)"/><path d="M96 20 92 74h8z" fill="#2a2440"/><path d="M90 44h12M91 56h10" stroke="#2a2440" stroke-width="2"/><circle cx="96" cy="20" r="1.6" fill="#ffb35c"/><path d="M0 100V70h14v-9h10v14h12V62h9v8h13V58h10v18h18V66h12v10h14V60h11v12h13v-8h14V100z" fill="#1f1a33"/><g fill="#ffd58a" opacity=".9">${[[18, 72], [40, 68], [62, 74], [120, 70], [138, 76], [30, 84], [110, 86], [150, 80]].map(([x, y]) => `<rect x="${x}" y="${y}" width="2" height="2"/>`).join('')}</g>`,
    sakura: `<rect width="160" height="100" fill="#bfe0f6"/><circle cx="130" cy="20" r="30" fill="#fff" opacity=".35"/><path d="M60 100c4-30 10-50 30-70" stroke="#7a5a4a" stroke-width="5" fill="none"/><path d="M84 40c16-8 30-10 46-6" stroke="#7a5a4a" stroke-width="3" fill="none"/><g fill="#f7c6d4">${Array.from({ length: 26 }, (_, i) => `<circle cx="${70 + ((i * 37) % 90)}" cy="${8 + ((i * 23) % 46)}" r="${7 + (i % 4)}" opacity="${0.55 + (i % 3) * 0.15}"/>`).join('')}</g><g fill="#fff">${Array.from({ length: 10 }, (_, i) => `<circle cx="${(i * 31) % 160}" cy="${50 + ((i * 17) % 45)}" r="1.4"/>`).join('')}</g>`,
    harbor: `<defs><linearGradient id="gh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f1d45"/><stop offset="1" stop-color="#2e4f8f"/></linearGradient></defs><rect width="160" height="100" fill="url(#gh)"/><g fill="#fff">${Array.from({ length: 22 }, (_, i) => `<circle cx="${(i * 47) % 160}" cy="${(i * 29) % 55}" r="${i % 5 ? 0.7 : 1.3}"/>`).join('')}</g><path d="M120 8 96 30" stroke="#fff" stroke-width="1" opacity=".8"/><path d="M0 72h160v28H0z" fill="#132a5a"/><path d="M34 72V40h8v32z" fill="#e9e3d6"/><path d="M33 40h10l-5-6z" fill="#c94a3a"/><path d="M42 44 90 30v4z" fill="#ffe8a0" opacity=".5"/><path d="M0 80q20-3 40 0t40 0 40 0 40 0" stroke="#4a6fb3" fill="none"/>`,
    snow: `<rect width="160" height="100" fill="#dfe9f2"/><path d="M0 60 40 30 70 52 100 26 160 64V100H0z" fill="#fff"/><path d="M40 30 52 40 46 41 70 52M100 26l14 12-8 1" stroke="#b9c9d8" fill="none"/><path d="M0 78h160v22H0z" fill="#a9c3a0"/><g fill="#5a7a56"><path d="M20 78l6-16 6 16z"/><path d="M128 78l7-18 7 18z"/><path d="M142 78l5-12 5 12z"/></g>`,
  };
  return `<span class="poster" aria-hidden="true"><svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${P[kind] || P.dawn}</svg></span>`;
}

const ICON = {
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  seat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v9H7zM5 10v7h14v-7M7 17v3M17 17v3"/></svg>',
  ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
};

function payTag(th) {
  return th.capabilities.onsitePayment
    ? '<span class="pay-tag onsite">Cinedialで支払い可</span>'
    : '<span class="pay-tag external">公式サイトで予約・決済</span>';
}

// ---------- 各映画館の公式サイトから取得した上映中作品 ----------
let nowShowingCache = null;
async function loadNowShowing() {
  // 10分ごと、または日付が変わったら取り直す（公開日・公開終了を反映）
  if (!nowShowingCache || Date.now() - nowShowingCache.at > 10 * 60e3 || nowShowingCache.data.today !== jstToday()) {
    const r = await api('/api/now-showing');
    if (!r.ok) return null;
    nowShowingCache = { at: Date.now(), data: r.data };
  }
  return nowShowingCache.data;
}

function filmImg(f, cls = 'poster') {
  if (!f.image) return `<span class="${cls}"></span>`;
  // 縦長ポスターは切らずに全体を見せ、背景にぼかした同じ画像を敷く
  if (f.imageShape === 'portrait') return `<span class="${cls} portrait" style="--bg-img:url('${esc(f.image)}')"><img src="${esc(f.image)}" alt="" loading="lazy" decoding="async" onerror="this.parentElement.removeAttribute('style');this.remove()"></span>`;
  return `<span class="${cls}"><img src="${esc(f.image)}" alt="" loading="lazy" decoding="async" onerror="this.remove()"></span>`;
}

const nsState = { q: '', mode: 'now' };
const jpDate = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日（${WD[dow(d)]}）`;
const theaterLine = (f) => (f.theaters.length > 2 ? `${f.theaters.length}館` : f.theaters.map((t) => esc(t.name)).join('・'));

function tile(f, mode) {
  return `<li><a class="cd-tile" href="#/film/${encodeURIComponent(f.id)}">
    ${filmImg(f, 'cd-img')}<span class="cd-title">${esc(f.title)}</span>
    <span class="cd-sub">${mode === 'soon' ? `${f.releaseDate ? `${md(f.releaseDate)} 公開` : '公開日未定'}・` : ''}${theaterLine(f)}</span></a></li>`;
}

/** 上映中／公開予定の作品を映画館をまたいで統合したグリッド（映画館は作品を選んだあとに選ぶ） */
async function renderNowShowing(el) {
  const data = await loadNowShowing();
  if (!data) { el.innerHTML = '<p class="note warn">作品を取得できませんでした。各映画館の公式サイトでご確認ください。</p>'; return; }
  const draw = () => {
    const q = nsState.q.trim().normalize('NFKC');
    const list = nsState.mode === 'soon' ? data.upcoming : data.films;
    const films = list.filter((f) => !q || f.title.normalize('NFKC').includes(q));
    const fetched = data.sources.filter((x) => x.fetchedAt);
    let body = '';
    if (!films.length) body = `<p class="empty">${list.length ? '該当する作品はありません。' : '作品を取得できませんでした。'}</p>`;
    else if (nsState.mode === 'soon') {
      const groups = new Map();
      for (const f of films) { const k = f.releaseDate || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
      body = [...groups].map(([d, fs]) => `<h2 class="cd-date">${d ? `${jpDate(d)} 公開` : '公開日未定'}</h2><ul class="cd-grid">${fs.map((f) => tile(f, 'soon')).join('')}</ul>`).join('');
    } else body = `<ul class="cd-grid">${films.map((f) => tile(f, 'now')).join('')}</ul>`;
    el.innerHTML = `
      <div class="cd-tabs" role="tablist" aria-label="表示する作品">
        <button role="tab" data-mode="now" aria-selected="${nsState.mode === 'now'}">上映中 <span>${data.films.length}</span></button>
        <button role="tab" data-mode="soon" aria-selected="${nsState.mode === 'soon'}">公開予定 <span>${data.upcoming.length}</span></button>
      </div>
      <div class="cd-bar"><div class="search">${ICON.search}<input id="nsq" type="search" placeholder="作品名で探す" value="${esc(nsState.q)}" aria-label="作品名で探す"></div>
        <span class="cd-count">${films.length}作品</span></div>
      ${body}
      <p class="cd-src">表示元：${fetched.map((x) => `<a href="${esc(nsState.mode === 'soon' && x.upcomingPageUrl ? x.upcomingPageUrl : x.pageUrl)}" target="_blank" rel="noopener">${esc(x.name)}</a>（取得 ${dt(x.fetchedAt)}）`).join('、') || 'なし'}。
        公開予定の作品は公開日に自動で上映中へ移り、公式の上映中一覧から外れた作品は表示しません。
        ${data.sources.filter((x) => !x.films.length).map((x) => esc(x.name)).join('・')}は自動取得できないため、作品を選んだあと公式サイトでご確認ください。</p>`;
    el.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { nsState.mode = b.dataset.mode; draw(); });
    const inp = el.querySelector('#nsq');
    inp.oninput = () => { nsState.q = inp.value; const pos = inp.selectionStart; draw(); const n = el.querySelector('#nsq'); n.focus(); n.setSelectionRange(pos, pos); };
  };
  draw();
}

/** 作品詳細：ここで映画館を選ぶ */
async function viewFilm(id) {
  app.innerHTML = '<p class="empty">読み込んでいます…</p>';
  const data = await loadNowShowing();
  let f = data?.films.find((x) => x.id === id);
  const soon = !f && data?.upcoming.find((x) => x.id === id);
  f ||= soon;
  if (!f) { app.innerHTML = '<p class="note warn">作品が見つかりません。上映が終了した可能性があります。</p><a class="btn sub" href="#/">上映中の作品へ</a>'; return; }
  const showing = new Set(f.theaters.map((t) => t.theaterId));
  const others = data.sources.filter((x) => !showing.has(x.theaterId));
  app.innerHTML = `<a class="back" href="#/">‹ ${soon ? '公開予定の作品' : '上映中の作品'}</a>
    <article class="cd-film">
      ${filmImg(f, 'cd-img cd-hero')}
      <div class="cd-info">
        <h1>${esc(f.title)}</h1>
        <p class="cd-status">${soon ? (f.releaseDate ? `${jpDate(f.releaseDate)} 公開予定` : '公開日未定') : '上映中'}</p>
        <dl class="cd-dl">${f.director ? `<dt>監督</dt><dd>${esc(f.director)}</dd>` : ''}${f.cast ? `<dt>出演</dt><dd>${esc(f.cast)}</dd>` : ''}</dl>
        <h2 class="cd-label">映画館を選ぶ</h2>
        <ul class="cd-theaters">${f.theaters.map((t) => `<li><a href="${esc(t.url)}" target="_blank" rel="noopener">
          <span><b>${esc(t.name)}</b>${t.formats?.length ? `<span class="cd-sub">${t.formats.map(esc).join('・')}</span>` : ''}${t.subTitle ? `<span class="cd-sub">${esc(t.subTitle)}</span>` : ''}<span class="cd-sub">${soon ? `${t.releaseDate ? `${md(t.releaseDate)} 公開予定` : '公開予定'}・作品情報と前売りは公式サイトで` : '上映中・上映時刻と予約は公式サイトで'}</span></span><span class="cd-go">${soon ? '公式で作品情報を見る' : '公式で上映時刻を見る'} ${ICON.ext}</span></a></li>`).join('')}
          ${others.map((x) => `<li class="muted-row"><a href="${esc(x.pageUrl)}" target="_blank" rel="noopener">
          <span><b>${esc(x.name)}</b><span class="cd-sub">上映状況を取得できません・公式サイトで確認</span></span><span class="cd-go">公式サイトを開く ${ICON.ext}</span></a></li>`).join('')}</ul>
        <p class="cd-src">外部サイト（映画館公式）へ移動します。予約とお支払いは公式サイトで行います。</p>
        ${f.copyright ? `<p class="cd-copy">${esc(f.copyright)}</p>` : ''}
      </div>
    </article>`;
}

// ---------- ホーム：上映スケジュール ----------
const homeState = { date: jstToday(), theater: 'all', lang: 'all', q: '' };
let scheduleCache = new Map();

async function viewHome(params) {
  if (params.get('film')) homeState.q = params.get('film');
  if (params.get('tab') === 'soon') nsState.mode = 'soon';
  if (params.get('date')) homeState.date = params.get('date');
  const today = jstToday();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  if (!days.includes(homeState.date)) homeState.date = today;

  app.innerHTML = `
    <h1 class="cd-h1">作品</h1>
    <section id="official" aria-label="各映画館の上映中作品"><p class="empty">各映画館の公式サイトから上映中作品を読み込んでいます…</p></section>
    ${appConfig.demo ? `<div class="sec-head"><h2>上映時刻表と座席予約（デモ）</h2></div>
    <p class="note info small"><b>接続テスト用デモ劇場</b>上映時刻・空席・座席予約・Cinedialでのお支払いまでの流れを試せるデモ劇場です。下の作品と上映回は架空のものです。</p>
    <div class="dates">
      <button class="arrow" data-scroll="-1" aria-label="前の日付">‹</button>
      <div class="date-list" role="group" aria-label="日付を選ぶ">${days.map((d) => {
        const w = dow(d);
        return `<button class="date ${w === 6 ? 'sat' : w === 0 ? 'sun' : ''}" data-date="${d}" aria-pressed="${d === homeState.date}"><b>${md(d)}</b><span>（${WD[w]}）</span></button>`;
      }).join('')}</div>
      <button class="arrow" data-scroll="1" aria-label="次の日付">›</button>
    </div>
    <div class="filters">
      <div class="search">${ICON.search}<input id="q" type="search" placeholder="作品名で探す" value="${esc(homeState.q)}" aria-label="作品名で探す"></div>
      <div class="seg" role="group" aria-label="字幕・吹替">${[['all', 'すべて'], ['字幕', '字幕'], ['吹替', '吹替']].map(([v, l]) => `<button data-lang="${v}" aria-pressed="${homeState.lang === v}">${l}</button>`).join('')}</div>
    </div>
    <div class="chips" id="thChips" role="group" aria-label="映画館"></div>
    <div id="sched"><p class="empty">上映情報を読み込んでいます…</p></div>` : ''}
`;
  renderNowShowing(app.querySelector('#official'));
  if (!appConfig.demo) return;

  app.querySelectorAll('[data-date]').forEach((b) => b.onclick = () => { homeState.date = b.dataset.date; viewHome(new URLSearchParams()); });
  app.querySelectorAll('[data-scroll]').forEach((b) => b.onclick = () => app.querySelector('.date-list').scrollBy({ left: Number(b.dataset.scroll) * 240, behavior: 'smooth' }));
  app.querySelectorAll('[data-lang]').forEach((b) => b.onclick = () => { homeState.lang = b.dataset.lang; app.querySelectorAll('[data-lang]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderSchedule(); });
  const q = app.querySelector('#q');
  q.oninput = () => { homeState.q = q.value; renderSchedule(); };
  app.querySelector(`[data-date="${homeState.date}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });

  let data = scheduleCache.get(homeState.date);
  if (!data || Date.now() - data.at > 30e3) {
    const r = await api(`/api/schedule?date=${homeState.date}`);
    if (!r.ok) { app.querySelector('#sched').innerHTML = '<p class="note bad">上映情報を取得できませんでした。時間をおいて再度お試しください。</p>'; return; }
    data = { at: Date.now(), body: r.data };
    scheduleCache.set(homeState.date, data);
  }
  renderSchedule();

  function renderSchedule() {
    const { films, theaters } = data.body;
    const chips = app.querySelector('#thChips');
    chips.innerHTML = [['all', 'すべての劇場'], ...theaters.map((t) => [t.theater.id, t.theater.name])]
      .map(([id, name]) => `<button class="chip" data-th="${esc(id)}" aria-pressed="${homeState.theater === id}">${esc(name)}</button>`).join('');
    chips.querySelectorAll('[data-th]').forEach((b) => b.onclick = () => { homeState.theater = b.dataset.th; renderSchedule(); });

    const visibleTh = theaters.filter((t) => homeState.theater === 'all' || t.theater.id === homeState.theater);
    const q = homeState.q.trim();
    const matchFilm = (f) => !q || f.title.includes(q);
    const feed = visibleTh.filter((t) => t.theater.capabilities.schedule);
    const extOnly = visibleTh.filter((t) => !t.theater.capabilities.schedule);

    const byFilm = new Map();
    for (const t of feed) {
      for (const s of t.showings) {
        const f = films.find((x) => x.id === s.filmId);
        if (!f || !matchFilm(f)) continue;
        if (homeState.lang !== 'all' && s.lang !== homeState.lang) continue;
        if (!byFilm.has(f.id)) byFilm.set(f.id, { film: f, groups: new Map() });
        const g = byFilm.get(f.id).groups;
        if (!g.has(t.theater.id)) g.set(t.theater.id, { th: t, shows: [] });
        g.get(t.theater.id).shows.push(s);
      }
    }
    const errors = feed.filter((t) => t.error);
    const w = WD[dow(homeState.date)];
    let html = errors.map((t) => `<p class="note warn"><b>${esc(t.theater.name)}</b>${esc(t.error)} <a href="${esc(t.theater.entryUrl)}" target="_blank" rel="noopener">公式の上映時刻表を見る</a></p>`).join('');
    if (!byFilm.size && feed.length && !errors.length) html += '<p class="empty">条件に合う上映回はありません。日付や絞り込みを変えてお試しください。</p>';
    for (const { film, groups } of byFilm.values()) {
      html += `<article class="card film-card"><div class="film-wrap">
        <div class="film-head"><a href="#/films">${poster(film.poster)}</a><div>
          <h3>${esc(film.title)}</h3>
          <span class="badge ${film.releaseDate > jstToday() ? 'soon' : ''}">${film.releaseDate > jstToday() ? '公開予定' : '上映中'}</span>
          <div class="film-date">${md(homeState.date)}<small>（${w}）</small></div>
          <div class="meta">${esc(film.origin)}・${film.minutes}分・${esc(film.rating)}</div>
        </div></div>
        <div class="film-shows">${[...groups.values()].map(({ th, shows }) => `
          <div class="th-block"><div class="th-name">${esc(th.theater.name)} ${payTag(th.theater)}</div>
          <div class="st-rows">${shows.map((s) => showRow(s, th)).join('')}</div></div>`).join('')}
        </div></div></article>`;
    }
    if (extOnly.length) {
      html += `<div class="sec-head"><h2>公式サイトで上映回を探す劇場</h2></div>
        <p class="muted small">以下の劇場は上映情報・空席・本サイト決済の連携を確認できていません。上映回の検索と予約・お支払いは公式サイトで行ってください。</p>
        <div class="ext-grid">${extOnly.map(({ theater: t }) => `<div class="card ext-card">
          <h3>${esc(t.name)}</h3><div class="muted small">${esc(t.area)}</div>
          <div>${payTag(t)}</div>
          <p class="small" style="margin:0">${esc(t.entryGuide)}</p>
          <div class="status-line"><span>上映情報：${esc(t.connection.schedule)}</span><span>座席在庫：${esc(t.connection.seats)}</span><span>上映回リンク：${esc(t.connection.deepLink)}</span><span>本サイト決済：${esc(t.connection.payment)}</span></div>
          <a class="btn sub" href="${esc(t.entryUrl)}" target="_blank" rel="noopener">${esc(t.entryLabel)}を開く ${ICON.ext}</a>
          <div class="muted small">外部サイトへ移動します。Cinedialでのお支払いはありません。</div>
        </div>`).join('')}</div>`;
    }
    app.querySelector('#sched').innerHTML = html;

  }
}

function showRow(s, th) {
  const a = s.availability;
  const closed = !s.salesOpen || a.level === 'full';
  const fmtSur = th.formatSurcharge?.[s.format];
  const remain = a.remaining != null && a.level !== 'full' && a.level !== 'closed' ? `（残${a.remaining}席）` : '';
  return `<div class="st-row">
    <div class="st-time">${esc(s.time)}</div>
    ${closed ? `<span class="btn" aria-disabled="true">${a.level === 'full' ? '満席' : '販売終了'}</span>`
      : `<a class="btn" href="#/showing/${encodeURIComponent(s.id)}">${ICON.seat}料金・座席候補を見る<span class="chev">›</span></a>`}
    <div class="st-info"><span class="fmt">${esc(s.format)}・${esc(s.lang)}</span>　${esc(s.screen)}　<span class="cong ${esc(a.level)}">${esc(a.label)}${esc(remain)}</span>　一般 ${yen(th.adultPrice)}${fmtSur ? `＋${esc(s.format)} ${yen(fmtSur)}` : ''}</div>
  </div>`;
}

// ---------- 上映回の料金・座席候補 ----------
async function viewShowing(id) {
  const key = `koma.sel.${id}`;
  const st = { data: null, error: null, tickets: {}, seats: [], fetching: false, ...JSON.parse(sessionStorage.getItem(key) || '{}') };
  st.data = null; st.error = null;
  const save = () => { try { sessionStorage.setItem(key, JSON.stringify({ tickets: st.tickets, seats: st.seats })); } catch { /* noop */ } };
  app.innerHTML = '<p class="empty">料金・座席候補を読み込んでいます…</p>';

  async function load(reason) {
    st.fetching = true;
    const r = await api(`/api/showings/${encodeURIComponent(id)}/availability`);
    st.fetching = false;
    if (r.status === 404) { app.innerHTML = '<p class="note bad">上映回が見つかりません。</p><a class="btn sub" href="#/schedule">上映スケジュールに戻る</a>'; return false; }
    if (!r.ok) { st.error = r.data; render(); return true; }
    st.error = null; st.data = r.data;
    // 埋まった希望席は選択を解除して再選択を案内
    if (st.data.type === 'seats') {
      const avail = new Set(st.data.seats.filter((s) => s.status === 'available').map((s) => s.id));
      const lost = st.seats.filter((x) => !avail.has(x));
      if (lost.length) { st.seats = st.seats.filter((x) => avail.has(x)); save(); toast(`選択していた ${lost.join('・')} が埋まりました。別の席を選び直してください。`); }
    }
    render();
    return true;
  }

  function isStale() {
    if (!st.data) return true;
    return Date.now() - st.data.fetchedAt > st.data.staleMs;
  }

  function quote() {
    const p = st.data.prices;
    const items = p.tickets.map((t) => ({ ...t, qty: Number(st.tickets[t.code] || 0) })).filter((t) => t.qty);
    const count = items.reduce((a, b) => a + b.qty, 0);
    let total = items.reduce((a, b) => a + b.price * b.qty, 0);
    const fmt = p.formatSurcharge[st.data.showing.format] || 0;
    total += fmt * count;
    const prem = st.seats.filter((x) => x.startsWith('H')).length;
    total += prem * p.premiumSeat.price;
    return { count, total, fmt, prem };
  }

  function render() {
    if (!st.data && st.error) {
      const th = st.error.theater;
      app.innerHTML = `<a class="back" href="#/schedule">‹ 上映スケジュール</a><div class="note bad"><b>最新の空席を取得できませんでした</b>${esc(st.error.message || '最新の空席は公式サイトで確認してください')}</div>
        ${th ? `<a class="btn sub" href="${esc(th.entryUrl)}" target="_blank" rel="noopener">${esc(th.name)}の公式サイトで確認 ${ICON.ext}</a>` : ''} <button class="btn ghost" id="retry">再読み込み</button>`;
      app.querySelector('#retry').onclick = () => load('retry');
      return;
    }
    const d = st.data; const th = d.theater; const cap = th.capabilities; const sh = d.showing;
    const stale = isStale() || !!st.error;
    const q = quote();
    const lockSeats = stale || !d.salesOpen;
    const tooMany = d.type === 'seats' && st.seats.length > q.count;
    const ready = d.salesOpen && !stale && (d.type !== 'seats' || !cap.seatHandoff || q.count === 0 || st.seats.length === q.count);

    const ticketRows = d.prices.tickets.map((t) => {
      const n = Number(st.tickets[t.code] || 0);
      return `<tr><td>${esc(t.label)}</td><td class="num">${yen(t.price)}</td><td class="num">${cap.ticketHandoff || cap.availability === 'seats'
        ? `<span class="stepper"><button data-t="${t.code}" data-d="-1" aria-label="${esc(t.label)}を減らす" ${n <= 0 ? 'disabled' : ''}>−</button><output>${n}</output><button data-t="${t.code}" data-d="1" aria-label="${esc(t.label)}を増やす" ${q.count >= 8 ? 'disabled' : ''}>＋</button></span>` : ''}</td></tr>`;
    }).join('');

    const surRows = [
      q.fmt || d.prices.formatSurcharge[sh.format] ? `<tr><td>${esc(sh.format)}料金</td><td class="num">+${yen(d.prices.formatSurcharge[sh.format])}／人</td><td></td></tr>` : '',
      d.type === 'seats' && d.prices.premiumSeat.price ? `<tr><td>${esc(d.prices.premiumSeat.label)}</td><td class="num">+${yen(d.prices.premiumSeat.price)}／席</td><td></td></tr>` : '',
    ].join('');

    let seatHtml = '';
    if (d.type === 'seats') {
      const rows = {};
      for (const s of d.seats) (rows[s.row] ||= []).push(s);
      const label = { available: '選択可', sold: '予約済み', held: '仮押さえ中', blocked: '販売対象外', unknown: '選択不可' };
      seatHtml = `<div class="seatmap-wrap"><div class="screen-bar"></div><div class="seatmap ${lockSeats ? 'locked' : ''}" role="group" aria-label="座席表">${Object.entries(rows).map(([r, seats]) => `<div class="seat-row"><span class="lbl">${r}</span>${seats.map((s) => {
        const sel = st.seats.includes(s.id);
        const can = s.status === 'available' && !lockSeats;
        return `<button class="seat ${s.premium ? 'premium' : ''} ${s.status !== 'available' ? s.status : ''} ${sel ? 'sel' : ''}" data-seat="${s.id}" ${can || sel ? '' : 'disabled'} aria-pressed="${sel}" aria-label="${s.id} ${sel ? '選択中' : label[s.status]}${s.premium ? ' プレミアシート' : ''}" title="${s.id} ${label[s.status]}">${s.col}</button>${s.aisleAfter ? '<span class="aisle"></span>' : ''}`;
      }).join('')}</div>`).join('')}</div></div>
      <div class="legend"><span><i class="seat"></i>選択可</span><span><i class="seat sel"></i>選択中</span><span><i class="seat premium"></i>プレミア</span><span><i class="seat sold"></i>予約済み</span><span><i class="seat held"></i>仮押さえ中</span><span><i class="seat blocked"></i>販売対象外</span><span><i class="seat unknown"></i>選択不可</span></div>
      <div class="sel-line"><span>希望席：<b>${st.seats.length ? esc(st.seats.join('・')) : '未選択'}</b>（${st.seats.length}/${q.count}席）</span>
        <span>${cap.autoSelect ? `<button class="btn ghost" id="auto" ${lockSeats || !q.count ? 'disabled' : ''}>おまかせで選ぶ</button>` : ''}${st.seats.length ? '<button class="btn ghost" id="clear">選択を解除</button>' : ''}</span></div>
      ${tooMany ? '<p class="note warn">選んだ席の数が枚数を超えています。席を減らすか枚数を増やしてください。</p>' : ''}`;
    } else {
      const a = d.summary;
      seatHtml = `<p><span class="cong-big cong ${esc(a.level)}">${esc(a.label)}</span>${a.remaining && a.level !== 'full' ? `　残り ${a.remaining} 席` : ''}</p>
        <p class="note info">この映画館は混雑状況のみを提供しています。個々の空席位置は表示しません。座席表は公式予約画面でご確認ください。</p>`;
    }

    const officialName = th.name;
    let notice = '';
    if (!d.salesOpen) notice = '<div class="note bad"><b>販売終了</b>この上映回は予約の対象外です。</div>';
    else if (st.error) notice = `<div class="note bad"><b>最新の空席を確認できません</b>席の選択を停止しました。最新の空席は公式サイトで確認してください。</div>`;
    else if (stale) notice = '<div class="note warn"><b>空席情報が古くなっています</b>席の選択を停止しました。再取得してください。</div>';
    else if (!cap.deepLink) notice = `<div class="note warn"><b>外部サイトへの案内のみ</b>この映画館は上映回を直接開けません。公式の上映時刻表で ${esc(sh.time)} の回を選び直してください。Cinedialでのお支払いはありません。</div>`;
    else if (!cap.onsitePayment) notice = '<div class="note warn"><b>外部サイトへの案内のみ</b>予約・お支払いは映画館の公式サイトで完了します。Cinedialでのお支払いはありません。</div>';
    else notice = `<div class="note info"><b>公式サイトで仮押さえ → Cinedialでお支払い</b>${cap.seatHandoff && cap.ticketHandoff ? '選んだ券種・枚数・希望席を公式サイトへ引き継ぎます。' : '座席・券種は公式サイトで選択してください。'}希望の選択だけでは席は確保されません。</div>`;

    const ctaLabel = cap.deepLink ? `${esc(officialName)}公式で${esc(sh.time)}の回を予約` : '公式の上映時刻表を見る';
    const ctaDisabled = !d.salesOpen || (cap.deepLink && !ready);

    app.innerHTML = `<a class="back" href="#/schedule">‹ 上映スケジュール</a>
      <div class="detail"><div class="main-col" style="display:grid;gap:16px">
        <section class="card panel"><div class="film-head" style="grid-template-columns:minmax(120px,38%) 1fr">${poster(d.film.poster)}<div>
          <h1 style="font-size:22px">${esc(d.film.title)}</h1>
          <div style="margin:6px 0">${esc(th.name)} ${payTag(th)}</div>
          <dl class="kv"><dt>上映日</dt><dd>${md(sh.date)}（${WD[dow(sh.date)]}）</dd><dt>開始</dt><dd>${esc(sh.time)}</dd><dt>スクリーン</dt><dd>${esc(sh.screen)}</dd><dt>形式</dt><dd>${esc(sh.format)}・${esc(sh.lang)}</dd></dl>
        </div></div></section>
        <section class="card panel"><h2>座席の候補 ${d.type === 'seats' ? '' : '<span class="muted small">（混雑状況）</span>'}</h2>
          <div class="src">表示元：${esc(d.source)} ／ 取得 ${clock(d.fetchedAt)} <span class="fresh ${stale ? 'stale' : 'ok'}">${stale ? '要再取得' : '最新'}</span> <button class="btn ghost" id="reload" ${st.fetching ? 'disabled' : ''}>再取得</button></div>
          ${seatHtml}
        </section>
      </div>
      <div class="side">
        <section class="card panel"><h2>料金の候補</h2>
          <table class="price"><thead><tr><th>券種</th><th class="num">単価</th><th class="num">枚数</th></tr></thead><tbody>${ticketRows}${surRows}</tbody></table>
          ${cap.ticketHandoff || cap.availability === 'seats' ? `<div class="total"><span>合計見込み <small>${q.count}枚</small></span><span>${yen(q.total)}</span></div>` : ''}
          <p class="muted small" style="margin:4px 0 0">最終的な金額は映画館の公式サイトでの確定内容に従います。</p>
        </section>
        <section class="cta-box">${notice}
          ${cap.deepLink ? `<button class="btn wide" id="go" ${ctaDisabled ? 'disabled' : ''}>${ctaLabel} ${ICON.ext}</button>`
            : `<a class="btn wide" href="${esc(th.entryUrl)}" target="_blank" rel="noopener">${ctaLabel} ${ICON.ext}</a>`}
          ${cap.deepLink && !ready && d.salesOpen && !stale ? `<p class="muted small" style="margin:8px 0 0">${q.count ? `座席を${q.count}席選んでください。` : ''}券種・枚数を選ばずに進むこともできます（公式サイトで選択）。</p>` : ''}
        </section>
      </div></div>`;

    app.querySelector('#reload').onclick = () => load('manual');
    app.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => {
      const c = b.dataset.t; st.tickets[c] = Math.max(0, Number(st.tickets[c] || 0) + Number(b.dataset.d));
      const n = quote().count; if (st.seats.length > n) st.seats = st.seats.slice(0, n);
      save(); render();
    });
    app.querySelectorAll('[data-seat]').forEach((b) => b.onclick = () => {
      const sid = b.dataset.seat;
      if (st.seats.includes(sid)) st.seats = st.seats.filter((x) => x !== sid);
      else {
        if (lockSeats) return;
        const n = quote().count;
        if (!n) { toast('先に券種と枚数を選んでください'); return; }
        if (st.seats.length >= n) st.seats = st.seats.slice(1);
        st.seats.push(sid);
      }
      save(); render();
    });
    app.querySelector('#clear')?.addEventListener('click', () => { st.seats = []; save(); render(); });
    app.querySelector('#auto')?.addEventListener('click', () => { st.seats = autoPick(d.seats, quote().count); save(); render(); if (!st.seats.length) toast('連続した空席が見つかりませんでした'); });
    app.querySelector('#go')?.addEventListener('click', go);
  }

  async function go() {
    const btn = app.querySelector('#go'); btn.disabled = true; btn.textContent = '最新の空席を確認しています…';
    const r = await api('/api/handoff', { method: 'POST', body: { showingId: id, tickets: st.tickets, seats: st.seats } });
    if (r.ok) {
      if (r.data.mode === 'session') { sessionStorage.removeItem(key); location.href = r.data.url; return; }
      window.open(r.data.url, '_blank', 'noopener'); render(); return;
    }
    if (r.data.error === 'seat_taken') {
      st.data = { ...r.data.availability, theater: st.data.theater, film: st.data.film, staleMs: st.data.staleMs };
      st.seats = st.seats.filter((x) => !r.data.unavailable.includes(x)); save();
      render();
      toast(r.data.message);
      return;
    }
    if (r.data.error === 'fetch_failed') { st.error = r.data; render(); return; }
    toast(r.data.message || '公式サイトへ移動できませんでした'); await load('retry');
  }

  if (!(await load('open'))) return;
  // 受付中は定期的に再照会（公式の配信間隔に合わせる想定で15秒）
  const iv = setInterval(() => { if (!document.hidden) load('poll'); }, 15e3);
  const tick = setInterval(() => { if (st.data && isStale() && !app.querySelector('.fresh.stale')) render(); }, 5e3);
  onLeave(() => { clearInterval(iv); clearInterval(tick); });
}

function autoPick(seats, n) {
  if (!n) return [];
  const rows = {};
  for (const s of seats) (rows[s.row] ||= []).push(s);
  const order = ['E', 'F', 'D', 'G', 'C', 'B', 'H', 'A'];
  for (const r of order) {
    const list = (rows[r] || []).filter((s) => !s.premium);
    const mid = 7.5;
    let best = null;
    for (let i = 0; i + n <= list.length; i++) {
      const win = list.slice(i, i + n);
      if (win.every((s) => s.status === 'available') && win.every((s, k) => k === 0 || s.col === win[k - 1].col + 1)) {
        const dist = Math.abs((win[0].col + win[n - 1].col) / 2 - mid);
        if (!best || dist < best.dist) best = { dist, ids: win.map((s) => s.id) };
      }
    }
    if (best) return best.ids;
  }
  return [];
}

// ---------- 支払い ----------
async function viewPay(linkId) {
  app.innerHTML = '<p class="empty">映画館の仮押さえ内容を確認しています…</p>';
  const r = await api(`/api/checkout/${encodeURIComponent(linkId)}`);
  const c = r.data;
  if (c.state === 'transaction') { remember(c.tx); location.replace(`#/r/${c.tx.guestToken}`); return; }
  const head = c.showing ? `<section class="card panel"><h2>${esc(c.showing.film.title)}</h2><dl class="kv"><dt>映画館</dt><dd>${esc(c.theater.name)}</dd><dt>上映</dt><dd>${md(c.showing.date)}（${WD[dow(c.showing.date)]}）${esc(c.showing.time)}〜 ${esc(c.showing.screen)}</dd><dt>形式</dt><dd>${esc(c.showing.format)}・${esc(c.showing.lang)}</dd></dl></section>` : '';
  if (c.state !== 'ready') {
    app.innerHTML = `<h1 class="page-title">お支払い</h1>${head}<div class="note ${c.state === 'no_hold' ? 'warn' : 'bad'}"><b>${{ invalid_link: '連携IDが無効です', link_expired: '連携の有効期限切れ', hold_expired: '仮押さえの期限切れ', no_hold: '座席がまだ確保されていません' }[c.state] || 'お支払いできません'}</b>${esc(c.message || '')}<br>確保できていない席へのお支払いは開始しません。</div>
      ${c.officialUrl ? `<a class="btn" href="${esc(c.officialUrl)}">公式サイトの予約手続きに戻る</a> ` : ''}
      ${c.showing ? `<a class="btn sub" href="#/showing/${encodeURIComponent(c.showing.id)}">座席の選択からやり直す</a>` : '<a class="btn sub" href="#/schedule">上映スケジュールへ</a>'}`;
    return;
  }
  const h = c.hold;
  const ikKey = `koma.ik.${linkId}`;
  let ik = sessionStorage.getItem(ikKey);
  if (!ik) { ik = crypto.randomUUID(); sessionStorage.setItem(ikKey, ik); }
  const rows = [...h.items.map((i) => `<tr><td>${esc(i.label)} × ${i.qty}</td><td class="num">${yen(i.unitPrice)}</td><td class="num">${yen(i.subtotal)}</td></tr>`),
    ...h.surcharges.map((s) => `<tr><td>${esc(s.label)} × ${s.qty}</td><td class="num">+${yen(s.unitPrice)}</td><td class="num">${yen(s.subtotal)}</td></tr>`)].join('');
  const d = c.diff;
  app.innerHTML = `<h1 class="page-title">お支払い</h1>
    <div class="detail"><div style="display:grid;gap:16px">${head}
      <section class="card panel"><h2>映画館が確保した内容</h2>
        <dl class="kv"><dt>座席</dt><dd>${esc(h.seats.join('・'))}</dd><dt>仮押さえ期限</dt><dd><span class="countdown" id="cd"></span>（${clock(h.expiresAt)} まで）</dd><dt>仮予約ID</dt><dd>${esc(h.holdId)}</dd></dl>
        <table class="price" style="margin-top:10px"><thead><tr><th>内訳</th><th class="num">単価</th><th class="num">小計</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="total"><span>お支払い総額</span><span>${yen(h.total)}</span></div>
      </section>
      ${d ? `<section class="card panel"><div class="note warn" style="margin:0"><b>候補表示時から内容が変わっています</b>
        <div class="diff"><span></span><span>候補表示時</span><span>確保された内容</span>
        ${d.seatsChanged ? `<span>座席</span><span class="old">${esc(d.before.seats.join('・') || '未指定')}</span><span class="new">${esc(d.after.seats.join('・'))}</span>` : ''}
        ${d.totalChanged ? `<span>金額</span><span class="old">${yen(d.before.total)}</span><span class="new">${yen(d.after.total)}</span>` : ''}</div>
        <label class="check"><input type="checkbox" id="accept"> 変更後の内容を確認しました</label></div></section>` : ''}
    </div>
    <div class="side"><section class="card panel"><h2>お支払い方法</h2>
      ${c.lastError ? `<div class="note bad"><b>前回の決済は失敗しました</b>${esc(c.lastError)}。仮押さえ期限内であれば再試行できます。</div>` : ''}
      <form id="payForm" novalidate>
        ${me ? `<p class="small">確認メール送信先：<b>${esc(me.email)}</b>（${esc(me.name)}）</p>` : `<div class="field"><label for="email">確認メールの送信先</label><input id="email" type="email" autocomplete="email" required placeholder="you@example.com"></div>`}
        <div class="field"><label for="card">カード番号</label><input id="card" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242" required></div>
        <p class="muted small">デモ決済：任意の12桁以上の番号で承認されます。末尾0002は承認拒否になります。</p>
        <button class="btn wide" id="payBtn">${yen(h.total)} を支払う</button>
        <p class="muted small">お支払い後、映画館での予約成立を確認してから完了となります。</p>
      </form></section></div></div>`;

  const cd = app.querySelector('#cd'); const payBtn = app.querySelector('#payBtn');
  const tick = () => {
    const left = h.expiresAt - Date.now();
    if (left <= 0) { cd.textContent = '期限切れ'; payBtn.disabled = true; payBtn.textContent = '仮押さえの期限が切れました'; clearInterval(iv); return; }
    cd.textContent = `残り ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
  };
  const iv = setInterval(tick, 1000); tick(); onLeave(() => clearInterval(iv));

  app.querySelector('#payForm').onsubmit = async (e) => {
    e.preventDefault();
    if (payBtn.disabled) return;
    if (d && !app.querySelector('#accept').checked) { toast('変更後の内容を確認してチェックしてください'); return; }
    payBtn.disabled = true; payBtn.textContent = '決済しています…';
    const res = await api(`/api/checkout/${encodeURIComponent(linkId)}/pay`, { method: 'POST', headers: { 'idempotency-key': ik },
      body: { email: app.querySelector('#email')?.value, card: app.querySelector('#card').value, expectedTotal: h.total, acceptDiff: !!d } });
    if (res.data.tx && res.data.tx.status !== 'payment_failed') { sessionStorage.removeItem(ikKey); remember(res.data.tx); location.replace(`#/r/${res.data.tx.guestToken}`); return; }
    if (res.status === 402) sessionStorage.setItem(ikKey, crypto.randomUUID()); // 失敗後の再試行は新しい試行として扱う
    toast(res.data.message || '決済できませんでした');
    viewPay(linkId);
  };
}

function remember(tx) {
  const list = store.get('koma.recent', []).filter((x) => x.token !== tx.guestToken);
  list.unshift({ token: tx.guestToken, title: tx.showing?.film?.title, date: tx.showing?.date, time: tx.showing?.time, theater: tx.theater?.name });
  store.set('koma.recent', list.slice(0, 20));
}

// ---------- 予約結果 ----------
async function viewReservation(token) {
  const r = await api(`/api/reservations/${encodeURIComponent(token)}`);
  if (!r.ok) { app.innerHTML = '<p class="note bad">予約が見つかりません。リンクをご確認ください。</p>'; return; }
  const t = r.data; remember(t);
  const s = t.showing;
  const hero = {
    processing: ['決済を処理しています', ''],
    confirming: ['予約確認中', '決済は完了しています。映画館での予約成立を確認中です。再度お支払いいただく必要はありません。この画面を閉じても、結果はメールと予約詳細でお知らせします。'],
    confirmed: ['予約完了', '映画館で予約が成立し、お支払いが完了しました。'],
    refunding: ['返金処理中', ''],
    refunded: ['予約不成立・返金済み', '映画館で予約が成立しなかったため、お支払いを取り消し・返金しました。'],
    cancelled: ['キャンセル済み', '映画館でのキャンセルを確認し、返金しました。'],
    payment_failed: ['決済失敗', '決済が完了していません。仮押さえ期限内であれば再試行できます。'],
  }[t.status] || [t.statusLabel, ''];
  const rows = [...(t.items || []).map((i) => `<tr><td>${esc(i.label)} × ${i.qty}</td><td class="num">${yen(i.subtotal)}</td></tr>`), ...(t.surcharges || []).map((x) => `<tr><td>${esc(x.label)} × ${x.qty}</td><td class="num">${yen(x.subtotal)}</td></tr>`)].join('');
  const refunded = (t.refunds || []).reduce((a, b) => a + b.amount, 0);
  app.innerHTML = `<section class="card status-hero"><span class="pill ${esc(t.status)}">${esc(hero[0])}</span>
      ${t.status === 'confirmed' ? `<div class="muted small" style="margin-top:12px">公式予約番号</div><div class="resno">${esc(t.reservation.no)}</div>
        <a class="btn" href="${esc(t.reservation.ticketUrl)}" target="_blank" rel="noopener">映画館発行のチケットを表示 ${ICON.ext}</a>` : ''}
      ${t.status === 'confirming' ? '<div class="spinner" aria-hidden="true"></div>' : ''}
      <p class="muted" style="max-width:560px;margin:12px auto 0">${esc(hero[1])}</p></section>
    <div class="detail" style="margin-top:16px"><div style="display:grid;gap:16px">
      <section class="card panel"><h2>${esc(s.film.title)}</h2><dl class="kv"><dt>映画館</dt><dd>${esc(t.theater.name)}</dd><dt>上映</dt><dd>${md(s.date)}（${WD[dow(s.date)]}）${esc(s.time)}〜 ${esc(s.screen)}</dd><dt>形式</dt><dd>${esc(s.format)}・${esc(s.lang)}</dd><dt>座席</dt><dd>${esc(t.seats.join('・'))}</dd></dl>
        <table class="price" style="margin-top:10px"><tbody>${rows}</tbody></table>
        <div class="total"><span>お支払い</span><span>${yen(t.amount)}</span></div>
        ${refunded ? `<p class="small" style="margin:4px 0 0">返金済み：<b>${yen(refunded)}</b></p>` : ''}
        ${t.payment ? `<p class="muted small" style="margin:4px 0 0">決済ID ${esc(t.payment.id)}（カード末尾 ${esc(t.payment.last4)}）</p>` : ''}
      </section>
      <section class="card panel"><h2>処理の履歴</h2><ul class="timeline">${t.events.map((e) => `<li><time>${dt(e.at)}</time>${esc(e.msg)}</li>`).join('')}</ul></section>
    </div><div class="side">
      ${t.status === 'confirmed' ? `<section class="card panel"><h2>変更・キャンセル</h2><p class="small">${esc(t.theater.changePolicy)}</p>
        <p class="small muted">日時・座席の変更やキャンセルは映画館の公式予約詳細で行います。結果に応じて、Cinedialでの差額返金・返金とチケット表示を更新します。</p>
        <a class="btn sub wide" href="${esc(t.officialDetailUrl)}" target="_blank" rel="noopener">公式の予約詳細を開く ${ICON.ext}</a></section>` : ''}
      <section class="card panel"><h2>送信したメール</h2>${t.mails.length ? t.mails.map((m) => `<div class="mail"><b>${esc(m.subject)}</b><span class="muted">${dt(m.at)} → ${esc(m.to)}</span>\n${esc(m.body)}</div>`).join('') : '<p class="muted small">まだありません</p>'}</section>
      <section class="card panel"><h2>このページのリンク</h2><p class="small muted">ゲストの方は、このページのURLで予約とお支払いを確認できます（確認メールにも記載）。</p></section>
    </div></div>`;
  if (['confirming', 'processing', 'refunding'].includes(t.status)) {
    const iv = setTimeout(() => viewReservation(token), 3000); onLeave(() => clearTimeout(iv));
  }
}

// ---------- 作品一覧 ----------
async function viewFilms() {
  app.innerHTML = `<h1 class="cd-h1">作品を探す</h1><section id="official"><p class="empty">読み込んでいます…</p></section>${appConfig.demo ? '<div id="demoFilms"></div>' : ''}`;
  await renderNowShowing(app.querySelector('#official'));
  app.querySelector('#nsq')?.focus();
  if (!appConfig.demo) return;
  const r = await api('/api/films');
  const films = r.data.films || [];
  const fav = new Set(me?.favorites || []); const ntf = new Set(me?.notify || []);
  const box = app.querySelector('#demoFilms');
  box.innerHTML = `<div class="sec-head"><h2>デモ劇場の作品（架空）</h2></div>
    ${me ? '' : '<p class="note info">お気に入り作品と上映開始通知は会員向けの機能です。<a href="#/mypage">ログイン</a></p>'}
    <div class="films-grid">${films.map((f) => `<article class="card">${poster(f.poster)}
      <h2 style="font-size:18px">${esc(f.title)}</h2>
      <div class="meta">${esc(f.origin)}・${f.minutes}分・${esc(f.rating)}・${esc(f.langs.join('／'))}　${f.releaseDate > jstToday() ? `<b style="color:var(--warn)">${md(f.releaseDate)} 公開予定</b>` : '上映中'}</div>
      <p class="small" style="margin:0">${esc(f.synopsis)}</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:auto">
        ${f.releaseDate <= jstToday() ? `<a class="btn" href="#/?film=${encodeURIComponent(f.title)}" style="flex:1">上映スケジュール</a>` : ''}
        ${me ? `<button class="toggle" data-fav="${f.id}" aria-pressed="${fav.has(f.id)}">${fav.has(f.id) ? '★' : '☆'} お気に入り</button>
        <button class="toggle" data-ntf="${f.id}" aria-pressed="${ntf.has(f.id)}">🔔 上映開始通知</button>` : ''}
      </div></article>`).join('')}</div>`;
  box.querySelectorAll('[data-fav],[data-ntf]').forEach((b) => b.onclick = async () => {
    const field = b.dataset.fav ? 'favorites' : 'notify';
    const filmId = b.dataset.fav || b.dataset.ntf;
    const res = await api(`/api/me/${field}`, { method: 'POST', body: { filmId, on: b.getAttribute('aria-pressed') !== 'true' } });
    if (res.ok) { me = res.data.member; viewFilms(); }
  });
}

// ---------- チケット確認・マイページ ----------
function resList(list) {
  if (!list.length) return '<p class="muted small">予約はまだありません。</p>';
  return list.map((t) => `<a class="list-row" href="#/r/${esc(t.guestToken || t.token)}"><div class="grow"><b>${esc(t.showing?.film?.title || t.title)}</b><div class="muted small">${esc(t.theater?.name || t.theater)} ／ ${md(t.showing?.date || t.date)} ${esc(t.showing?.time || t.time)}</div></div>${t.statusLabel ? `<span class="pill ${esc(t.status)}" style="font-size:12px;padding:2px 10px;border-radius:999px">${esc(t.statusLabel)}</span>` : ''}<span>›</span></a>`).join('');
}

async function viewTickets() {
  const recent = store.get('koma.recent', []);
  app.innerHTML = `<h1 class="page-title">チケット確認</h1>
    ${me ? `<section class="card panel"><h2>予約履歴（${esc(me.name)}）</h2>${resList(me.reservations)}</section>` : ''}
    <section class="card panel" style="margin-top:16px"><h2>この端末で見た予約</h2>${resList(recent)}
      <p class="muted small">ゲストでのご予約は、確認メールに記載の専用リンクから確認できます。</p></section>`;
}

async function viewMypage() {
  if (!me) {
    app.innerHTML = `<h1 class="page-title">マイページ</h1><section class="card panel"><p>会員になると、予約履歴・お気に入り作品・上映開始通知を利用できます。</p>
      <button class="btn" id="login">デモ会員としてログイン</button><p class="muted small">デモ環境のため、パスワードなしでデモ会員としてログインします。</p></section>`;
    app.querySelector('#login').onclick = async () => { const r = await api('/api/login', { method: 'POST' }); me = r.data.member; viewMypage(); };
    return;
  }
  const films = (await api('/api/films')).data.films || [];
  const name = (id) => films.find((f) => f.id === id)?.title || id;
  app.innerHTML = `<h1 class="page-title">マイページ</h1>
    <section class="card panel"><h2>${esc(me.name)} <span class="muted small">${esc(me.email)}</span></h2><button class="btn ghost" id="logout">ログアウト</button></section>
    <section class="card panel" style="margin-top:16px"><h2>予約履歴</h2>${resList(me.reservations)}</section>
    <section class="card panel" style="margin-top:16px"><h2>お気に入り作品</h2><p>${me.favorites.map((f) => `<span class="chip" style="display:inline-block;margin:2px">${esc(name(f))}</span>`).join('') || '<span class="muted small">なし</span>'}</p>
      <h2>上映開始通知</h2><p>${me.notify.map((f) => `<span class="chip" style="display:inline-block;margin:2px">🔔 ${esc(name(f))}</span>`).join('') || '<span class="muted small">なし</span>'}</p><a href="#/films">作品一覧で設定する ›</a></section>`;
  app.querySelector('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); me = null; viewMypage(); };
}

// ---------- 運営画面 ----------
async function viewAdmin() {
  const r = await api('/api/admin');
  if (!r.ok) {
    app.innerHTML = `<div class="admin"><h1 class="page-title">運営画面</h1><form id="adminLogin" class="card panel" style="max-width:420px;display:grid;gap:10px">
      <label class="field">運営トークン<input name="token" type="password" autocomplete="current-password" required></label>
      <button class="btn">ログイン</button><p class="muted small" id="adminErr" role="alert"></p></form></div>`;
    app.querySelector('#adminLogin').onsubmit = async (e) => {
      e.preventDefault();
      const x = await api('/api/admin/login', { method: 'POST', body: { token: new FormData(e.target).get('token') } });
      if (x.ok) viewAdmin(); else app.querySelector('#adminErr').textContent = x.status === 429 ? '試行回数が多すぎます。15分後にお試しください。' : 'トークンが違います。';
    };
    return;
  }
  const a = r.data;
  const demo = a.theaters.filter((t) => t.flags);
  app.innerHTML = `<div class="admin"><h1 class="page-title">運営画面</h1>
    <p class="note warn">デモ環境の運営画面です。上映予定・在庫・価格は各映画館の公式側を表示元とします。</p>
    <section class="card panel"><h2>映画館別の連携状態</h2><div class="scroll"><table><thead><tr><th>映画館</th><th>上映回</th><th>座席在庫</th><th>上映回リンク</th><th>仮予約引継ぎ</th><th>本サイト決済</th></tr></thead><tbody>
      ${a.theaters.map((t) => `<tr><td><b>${esc(t.name)}</b><br><span class="muted">${esc(t.area)}</span></td><td>${esc(t.connection.schedule)}</td><td>${esc(t.connection.seats)}</td><td>${esc(t.connection.deepLink)}</td><td>${esc(t.connection.handoff)}</td><td>${esc(t.connection.payment)}</td></tr>`).join('')}
    </tbody></table></div></section>
    <section class="card panel" style="margin-top:16px"><h2>テスト用の障害・状態の切り替え（デモ劇場）</h2>
      ${demo.map((t) => `<div class="inline-form" style="margin-bottom:10px"><b style="min-width:140px">${esc(t.name)}</b>
        <label class="check" style="margin:0"><input type="checkbox" data-feed="${t.id}" ${t.flags.feedFail ? 'checked' : ''}> 上映回・空席の取得失敗</label>
        ${t.capabilities.onsitePayment ? `<label>予約確定の応答 <select data-confirm="${t.id}">${[['ok', '正常に成立'], ['reject', '予約不成立'], ['delay', '応答遅延（6秒）']].map(([v, l]) => `<option value="${v}" ${t.flags.confirmMode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="btn ghost" data-resend="${t.id}">直近の通知を再送</button>` : ''}</div>`).join('')}
      <form class="inline-form" id="seatForm"><b>座席の状態変更（デモシネマ 中央）</b>
        <input name="showingId" placeholder="上映回ID 例: demo-chuo_20261130_1430_1" size="30" required><input name="seatId" placeholder="席 例: E7" size="5" required>
        <select name="status"><option value="unknown">選択不可</option><option value="sold">予約済み</option><option value="blocked">販売対象外</option><option value="">元に戻す</option></select><button class="btn sub">反映</button></form>
      <p class="muted small">上映回IDは座席候補画面のURL（#/showing/…）で確認できます。</p>
    </section>
    <section class="card panel" style="margin-top:16px"><h2>予約と決済の対応 <button class="btn ghost" id="recon">今すぐ照会</button></h2><div class="scroll"><table><thead><tr><th>取引</th><th>状態</th><th>上映回</th><th>座席</th><th>金額</th><th>決済</th><th>公式予約番号</th><th>返金</th></tr></thead><tbody>
      ${a.transactions.map((t) => `<tr><td><a href="#/r/${esc(t.guestToken)}">${esc(t.id)}</a><br><span class="muted">${dt(t.createdAt)} ${esc(t.memberId || 'ゲスト')}</span></td><td><span class="pill ${esc(t.status)}" style="font-size:12px;padding:2px 8px;border-radius:999px;white-space:nowrap">${esc(t.statusLabel)}</span></td>
        <td>${esc(t.theater.name)}<br>${esc(t.showing.film.title)} ${md(t.showing.date)} ${esc(t.showing.time)}</td><td>${esc(t.seats.join('・'))}</td><td>${yen(t.amount)}</td><td>${esc(t.payment?.id || '—')}<br><span class="muted">試行${t.attempts}回</span></td><td>${esc(t.reservation?.no || '—')}</td><td>${t.refunds.map((x) => `${yen(x.amount)}（${esc(x.reason)}）`).join('<br>') || '—'}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">取引はまだありません</td></tr>'}
    </tbody></table></div></section>
    <div id="review-admin"></div>
    <section class="card panel" style="margin-top:16px"><h2>送信メール（最新50件）</h2>${a.outbox.map((m) => `<div class="mail"><b>${esc(m.subject)}</b><span class="muted">${dt(m.at)} → ${esc(m.to)}</span>\n${esc(m.body)}</div>`).join('') || '<p class="muted small">なし</p>'}</section></div>`;
  renderReviewAdmin(app.querySelector('#review-admin'));
  app.querySelectorAll('[data-feed]').forEach((el) => el.onchange = async () => { await api('/api/admin/flags', { method: 'POST', body: { theaterId: el.dataset.feed, feedFail: el.checked } }); scheduleCache.clear(); toast('切り替えました'); });
  app.querySelectorAll('[data-confirm]').forEach((el) => el.onchange = async () => { await api('/api/admin/flags', { method: 'POST', body: { theaterId: el.dataset.confirm, confirmMode: el.value } }); toast('切り替えました'); });
  app.querySelectorAll('[data-resend]').forEach((el) => el.onclick = async () => { const x = await api('/api/admin/resend-event', { method: 'POST', body: { theaterId: el.dataset.resend } }); toast(x.data.event ? `通知 ${x.data.event.type} を再送しました` : '再送できる通知がありません'); setTimeout(viewAdmin, 300); });
  app.querySelector('#recon').onclick = async () => { await api('/api/admin/reconcile', { method: 'POST' }); viewAdmin(); };
  app.querySelector('#seatForm').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    await api('/api/admin/seat', { method: 'POST', body: { theaterId: 'demo-chuo', showingId: f.get('showingId'), seatId: f.get('seatId'), status: f.get('status') } });
    toast('座席の状態を変更しました');
  };
}

// ---------- ルーター ----------
async function router() {
  cleanup.forEach((fn) => fn()); cleanup = [];
  const hash = location.hash.slice(1) || '/';
  const [p, qs] = hash.split('?');
  const params = new URLSearchParams(qs || '');
  const parts = p.split('/').filter(Boolean);
  const nav = { '': 'home', film: 'home', schedule: 'schedule', films: 'films', tickets: 'tickets', mypage: 'mypage', theaters: 'theaters', theater: 'theaters', screen: 'theaters', reviews: 'reviews' }[parts[0] || ''] || '';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === nav));
  document.getElementById('menu').hidden = true;
  if (!me) { const r = await api('/api/me'); me = r.data.member; }
  if (!appConfig.loaded) { const c = await api('/api/config'); appConfig = { demo: !!c.data.demo, loaded: true }; }
  window.scrollTo(0, 0);
  try {
    if (!parts.length) return await viewOptimaHome(app);
    if (parts[0] === 'schedule') return await viewHome(params);
    if (parts[0] === 'film') return await viewFilmEnv(app, decodeURIComponent(parts[1] || ''));
    if (parts[0] === 'theaters') return await viewTheaters(app);
    if (parts[0] === 'theater') return await viewTheater(app, decodeURIComponent(parts[1] || ''));
    if (parts[0] === 'screen') return await viewScreen(app, decodeURIComponent((parts[1] || '').split('#')[0]), params);
    if (parts[0] === 'reviews') return await viewReviews(app);
    if (parts[0] === 'official-film') return await viewFilm(decodeURIComponent(parts[1] || ''));
    if (parts[0] === 'showing') return await viewShowing(decodeURIComponent(parts[1]));
    if (parts[0] === 'pay') return await viewPay(parts[1]);
    if (parts[0] === 'r') { const r = await api('/api/me'); me = r.data.member; return await viewReservation(parts[1]); }
    if (parts[0] === 'films') return await viewFilms();
    if (parts[0] === 'tickets') { const r = await api('/api/me'); me = r.data.member; return await viewTickets(); }
    if (parts[0] === 'mypage') { const r = await api('/api/me'); me = r.data.member; return await viewMypage(); }
    if (parts[0] === 'admin') return await viewAdmin();
    app.innerHTML = '<p class="empty">ページが見つかりません。</p>';
  } catch (e) {
    console.error(e);
    app.innerHTML = '<p class="note bad">表示中にエラーが発生しました。再読み込みしてください。</p>';
  }
}

document.getElementById('menuBtn').onclick = () => {
  const m = document.getElementById('menu'); m.hidden = !m.hidden;
  document.getElementById('menuBtn').setAttribute('aria-expanded', String(!m.hidden));
};
window.addEventListener('hashchange', router);
initTheme();
router();
