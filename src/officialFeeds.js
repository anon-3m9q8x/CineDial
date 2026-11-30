// 各映画館の公式サイトから「上映中作品」を取得する。
// 公式ページ自身が読み込む公開データのみを使い、取得結果はキャッシュして公式サイトへの負荷を抑える。
const UA = 'CineDial/0.1 (+https://cinedial.onrender.com)';
const TTL_MS = 6 * 3600e3;      // 正常時の再取得間隔
const RETRY_MS = 15 * 60e3;     // 失敗時の再試行間隔

const SOURCES = [
  {
    theaterId: 'toho',
    name: 'TOHOシネマズ',
    pageUrl: 'https://hlo.tohotheater.jp/net/movie/TNPI3090J01.do',
    dataUrl: 'https://hlo.tohotheater.jp/data_net/json/movie/TNPI3090.JSON',
    note: 'TOHOシネマズ全体の上映中作品です。劇場ごとの上映時刻は公式サイトでご確認ください。',
    parse(json) {
      if (!json || !Array.isArray(json.data)) throw new Error('unexpected format');
      return json.data.filter((m) => m && m.name && m.mcode).map((m) => ({
        id: String(m.mcode),
        title: String(m.name),
        director: m.kantokuNm || '',
        cast: m.syutuenSyaNm || '',
        copyright: m.copyrightNm || '',
        image: m.sakuhinGazouNm && /^[\w.-]+$/.test(m.sakuhinGazouNm) && /^\d+$/.test(m.mcode) ? `https://www.tohotheater.jp/images_net/movie/${m.mcode}/${m.sakuhinGazouNm}` : null,
        url: `https://hlo.tohotheater.jp/net/movie/TNPI3060J01.do?sakuhin_cd=${encodeURIComponent(m.mcode)}`,
      }));
    },
  },
  {
    theaterId: 'gdcs-ikebukuro',
    name: 'グランドシネマサンシャイン 池袋',
    pageUrl: 'https://www.cinemasunshine.co.jp/theater/gdcs/movies/',
    unsupported: '公式ページの作品一覧は画面上で組み立てられる形式のため、自動取得に対応していません。公式の作品一覧でご確認ください。',
  },
  {
    theaterId: 'tjoy-tokorozawa',
    name: 'T・ジョイ エミテラス所沢',
    pageUrl: 'https://tjoy.jp/t-joy_emiterrace_tokorozawa',
    unsupported: '公式サイトが自動取得を受け付けていないため、取得していません。公式の劇場ページでご確認ください。',
  },
];

export function createOfficialFeeds({ fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const state = new Map(); // theaterId -> { films, fetchedAt, error, nextAt, inflight }

  async function refresh(src) {
    const st = state.get(src.theaterId) || { films: null, fetchedAt: null, error: null, nextAt: 0 };
    state.set(src.theaterId, st);
    if (st.inflight) return st.inflight;
    st.inflight = (async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 15e3);
        const res = await fetchImpl(src.dataUrl, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctrl.signal });
        clearTimeout(t);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const films = src.parse(await res.json());
        Object.assign(st, { films, fetchedAt: now(), error: null, nextAt: now() + TTL_MS });
      } catch (e) {
        Object.assign(st, { error: String(e.message || e), nextAt: now() + RETRY_MS });
      } finally {
        st.inflight = null;
      }
    })();
    return st.inflight;
  }

  async function nowShowing() {
    const out = [];
    for (const src of SOURCES) {
      if (src.unsupported) {
        out.push({ theaterId: src.theaterId, name: src.name, pageUrl: src.pageUrl, status: 'unsupported', message: src.unsupported, films: [] });
        continue;
      }
      const st = state.get(src.theaterId);
      if (!st || now() >= st.nextAt) await refresh(src);
      const s = state.get(src.theaterId);
      out.push({
        theaterId: src.theaterId, name: src.name, pageUrl: src.pageUrl, note: src.note,
        status: s.films ? (s.error ? 'stale' : 'ok') : 'error',
        message: s.films ? (s.error ? '最新の取得に失敗したため、前回取得した一覧を表示しています。' : null) : '公式サイトから上映中作品を取得できませんでした。公式サイトでご確認ください。',
        fetchedAt: s.fetchedAt, films: s.films || [],
      });
    }
    return { sources: out, films: mergeFilms(out) };
  }

  return { nowShowing };
}

const normTitle = (t) => t.normalize('NFKC').replace(/[\s　・:：「」『』"'“”]/g, '').toLowerCase();

/** 各映画館の上映中作品を作品単位に統合する（同じ作品名は1つにまとめ、上映館を並べる） */
export function mergeFilms(sources) {
  const map = new Map();
  for (const src of sources) {
    for (const f of src.films) {
      const key = normTitle(f.title);
      if (!map.has(key)) map.set(key, { id: `${src.theaterId}-${f.id}`, title: f.title, image: f.image, director: f.director, cast: f.cast, copyright: f.copyright, theaters: [] });
      const m = map.get(key);
      m.image ||= f.image; m.director ||= f.director; m.cast ||= f.cast; m.copyright ||= f.copyright;
      m.theaters.push({ theaterId: src.theaterId, name: src.name, url: f.url });
    }
  }
  return [...map.values()];
}
