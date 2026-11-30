// 各映画館の公式サイトから「上映中作品」「公開予定作品」を取得する。
// 公式ページ自身が読み込む公開データのみを使い、取得結果はキャッシュして公式サイトへの負荷を抑える。
//
// 自動更新の考え方
// - 公開予定作品：公式の公開日（日本時間）になったら、その日から「上映中」として表示する。
// - 上映中作品の公開終了：公式データに終了日がないため、公式の上映中一覧から外れた時点で表示しない。
// - 日付が変わったら（日本時間0時）キャッシュを無視して公式データを取り直す。
import fs from 'node:fs/promises';
import { jstDateStr } from './util.js';

const GDCS_FILE = new URL('../data/gdcs.json', import.meta.url);
const FILE_STALE_MS = 36 * 3600e3; // GitHub Actions の取得がこれより古ければ注意を表示

const UA = 'CineDial/0.1 (+https://cinedial.onrender.com)';
const TTL_MS = 6 * 3600e3;      // 正常時の再取得間隔
const RETRY_MS = 15 * 60e3;     // 失敗時の再試行間隔

function tohoFilm(m) {
  return {
    id: String(m.mcode),
    title: String(m.name),
    director: m.kantokuNm || '',
    cast: m.syutuenSyaNm || '',
    copyright: m.copyrightNm || '',
    image: m.sakuhinGazouNm && /^[\w.-]+$/.test(m.sakuhinGazouNm) && /^\d+$/.test(m.mcode) ? `https://www.tohotheater.jp/images_net/movie/${m.mcode}/${m.sakuhinGazouNm}` : null,
    url: `https://hlo.tohotheater.jp/net/movie/TNPI3060J01.do?sakuhin_cd=${encodeURIComponent(m.mcode)}`,
  };
}

/** 「12月4日」を年つきの日付にする（今日より前の月なら翌年） */
export function releaseDateFrom(text, today) {
  const m = /(\d{1,2})月(\d{1,2})日/.exec(String(text || '').normalize('NFKC'));
  if (!m) return null;
  const [ty, tm] = today.split('-').map(Number);
  const mm = Number(m[1]); const dd = Number(m[2]);
  const year = mm < tm - 1 ? ty + 1 : ty; // 前月以前の月は翌年（年末年始をまたぐ一覧に対応）
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

const SOURCES = [
  {
    theaterId: 'toho',
    name: 'TOHOシネマズ',
    pageUrl: 'https://hlo.tohotheater.jp/net/movie/TNPI3090J01.do',
    upcomingPageUrl: 'https://hlo.tohotheater.jp/net/movie/TNPI3080J01.do',
    dataUrl: 'https://hlo.tohotheater.jp/data_net/json/movie/TNPI3090.JSON',
    upcomingUrl: 'https://hlo.tohotheater.jp/data_net/json/movie/TNPI3080.JSON',
    note: 'TOHOシネマズ全体の作品です。劇場ごとの上映時刻は公式サイトでご確認ください。',
    parse(json) {
      if (!json || !Array.isArray(json.data)) throw new Error('unexpected format');
      return json.data.filter((m) => m && m.name && m.mcode).map(tohoFilm);
    },
    /** 公開予定：公開日は同じ日の先頭の作品にだけ書かれているので、空欄は直前の日付を引き継ぐ */
    parseUpcoming(json, today) {
      if (!json || !Array.isArray(json.data)) throw new Error('unexpected format');
      let current = null;
      const out = [];
      for (const m of json.data) {
        if (!m || !m.name || !m.mcode) continue;
        const d = releaseDateFrom(m.koukaiYotei, today);
        if (d) current = d;
        else if (m.koukaiYotei) current = null;
        out.push({ ...tohoFilm(m), releaseDate: current, releaseLabel: (m.koukaiYotei || '').trim() || null });
      }
      return out;
    },
  },
  {
    theaterId: 'gdcs-ikebukuro',
    name: 'グランドシネマサンシャイン 池袋',
    pageUrl: 'https://www.cinemasunshine.co.jp/theater/gdcs/movies/',
    upcomingPageUrl: 'https://www.cinemasunshine.co.jp/theater/gdcs/movies/',
    note: '公式の作品一覧ページを1日2回読み取っています（GitHub Actions）。',
    // scripts/scrape-gdcs.mjs が保存したファイルを読む
    async load({ today, files }) {
      const d = JSON.parse(await fs.readFile(files.gdcs || GDCS_FILE, 'utf8'));
      if (!Array.isArray(d.now)) throw new Error('unexpected format');
      const map = (m) => ({ id: String(m.id), title: m.title, subTitle: m.subTitle || '', director: '', cast: '', copyright: '', image: m.image || null, imageShape: 'portrait', formats: m.formats || [], url: m.url });
      return {
        films: d.now.map(map),
        upcoming: (d.upcoming || []).map((m) => ({ ...map(m), releaseDate: m.releaseDate || null, releaseLabel: m.releaseLabel || null })),
        fetchedAt: Date.parse(d.fetchedAt),
        today,
      };
    },
  },
  {
    theaterId: 'tjoy-tokorozawa',
    name: 'T・ジョイ エミテラス所沢',
    pageUrl: 'https://tjoy.jp/t-joy_emiterrace_tokorozawa',
    unsupported: '公式サイトが自動取得を受け付けていないため、取得していません。公式の劇場ページでご確認ください。',
  },
];

export function createOfficialFeeds({ fetchImpl = globalThis.fetch, now = () => Date.now(), files = {} } = {}) {
  const state = new Map(); // theaterId -> { films, upcoming, fetchedAt, fetchedDay, error, nextAt, inflight, ended }

  async function getJson(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15e3);
    try {
      const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally { clearTimeout(t); }
  }

  async function refresh(src) {
    const st = state.get(src.theaterId) || { films: null, upcoming: [], fetchedAt: null, fetchedDay: null, error: null, nextAt: 0, ended: [] };
    state.set(src.theaterId, st);
    if (st.inflight) return st.inflight;
    st.inflight = (async () => {
      const today = jstDateStr(now());
      try {
        let films; let upcoming = st.upcoming; let fetchedAt = now();
        if (src.load) {
          ({ films, upcoming, fetchedAt } = await src.load({ today, files }));
          if (now() - fetchedAt > FILE_STALE_MS) st.fileStale = true; else st.fileStale = false;
        } else {
          films = src.parse(await getJson(src.dataUrl));
          if (src.upcomingUrl) {
            try { upcoming = src.parseUpcoming(await getJson(src.upcomingUrl), today); } catch { /* 公開予定だけ失敗したら前回分を使う */ }
          }
        }
        // 前回は上映中だったが今回の公式一覧にない作品＝公開終了
        if (st.films) {
          const ids = new Set(films.map((f) => f.id));
          const ended = st.films.filter((f) => !ids.has(f.id)).map((f) => ({ id: f.id, title: f.title, endedOn: today }));
          st.ended = [...ended, ...st.ended].slice(0, 100);
        }
        Object.assign(st, { films, upcoming, fetchedAt, fetchedDay: today, error: null, nextAt: now() + (src.load ? 10 * 60e3 : TTL_MS) });
      } catch (e) {
        Object.assign(st, { error: String(e.message || e), nextAt: now() + RETRY_MS });
      } finally {
        st.inflight = null;
      }
    })();
    return st.inflight;
  }

  async function nowShowing() {
    const today = jstDateStr(now());
    const out = [];
    for (const src of SOURCES) {
      if (src.unsupported) {
        out.push({ theaterId: src.theaterId, name: src.name, pageUrl: src.pageUrl, status: 'unsupported', message: src.unsupported, films: [], upcoming: [] });
        continue;
      }
      const st = state.get(src.theaterId);
      // 期限切れ、または日付が変わったら公式データを取り直す
      if (!st || now() >= st.nextAt || st.fetchedDay !== today) await refresh(src);
      const s = state.get(src.theaterId);
      const nowIds = new Set((s.films || []).map((f) => f.id));
      // 公開日を迎えた公開予定作品は、公式の上映中一覧の更新を待たずに上映中へ
      const opened = (s.upcoming || []).filter((f) => f.releaseDate && f.releaseDate <= today && !nowIds.has(f.id));
      const upcoming = (s.upcoming || []).filter((f) => !nowIds.has(f.id) && !(f.releaseDate && f.releaseDate <= today));
      out.push({
        theaterId: src.theaterId, name: src.name, pageUrl: src.pageUrl, upcomingPageUrl: src.upcomingPageUrl, note: src.note,
        status: s.films ? (s.error || s.fileStale ? 'stale' : 'ok') : 'error',
        message: s.films ? (s.error || s.fileStale ? '最新の取得に失敗したため、前回取得した一覧を表示しています。' : null) : '公式サイトから作品を取得できませんでした。公式サイトでご確認ください。',
        fetchedAt: s.fetchedAt,
        films: [...(s.films || []), ...opened.map(({ releaseLabel, ...f }) => ({ ...f, openedOn: f.releaseDate }))],
        upcoming,
        ended: s.ended || [],
      });
    }
    return { today, sources: out, films: mergeFilms(out, 'films'), upcoming: mergeFilms(out, 'upcoming').sort(byRelease) };
  }

  return { nowShowing };
}

const byRelease = (a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999');
const normTitle = (t) => t.normalize('NFKC').replace(/[\s　・:：「」『』"'“”]/g, '').toLowerCase();

/** 各映画館の作品を作品単位に統合する（同じ作品名は1つにまとめ、上映館を並べる） */
export function mergeFilms(sources, field = 'films') {
  const map = new Map();
  for (const src of sources) {
    for (const f of src[field] || []) {
      const key = normTitle(f.title);
      if (!map.has(key)) map.set(key, { id: `${src.theaterId}-${f.id}`, title: f.title, image: f.image, imageShape: f.image ? (f.imageShape || 'wide') : null, director: f.director, cast: f.cast, copyright: f.copyright, releaseDate: f.releaseDate || null, theaters: [] });
      const m = map.get(key);
      if (!m.image && f.image) { m.image = f.image; m.imageShape = f.imageShape || 'wide'; } m.director ||= f.director; m.cast ||= f.cast; m.copyright ||= f.copyright;
      if (f.releaseDate && (!m.releaseDate || f.releaseDate < m.releaseDate)) m.releaseDate = f.releaseDate;
      m.theaters.push({ theaterId: src.theaterId, name: src.name, url: f.url, releaseDate: f.releaseDate || null, subTitle: f.subTitle || '', formats: f.formats || [] });
    }
  }
  return [...map.values()];
}
