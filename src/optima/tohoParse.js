// TOHOシネマズ公式サイト（施設紹介・アクセス・サービス案内）の HTML から、
// スクリーン設備と作品の上映形式を読み取る純関数。取得処理は scripts/scrape-toho-screens.mjs。

const decodeEntities = (s) => s
  .replace(/&reg;|&#174;/g, '®').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const text = (html) => decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/[\s　]+/g, ' ').trim();

/** 上映形式（映像・体感・ブランド）と音響を、表記ゆれを吸収して抽出する */
export function detectFormats(s) {
  const t = String(s).normalize('NFKC').toUpperCase().replace(/®|\(R\)/g, '');
  const out = new Set();
  if (/IMAX\s*レーザー|IMAX\s*LASER/.test(t)) out.add('IMAX_LASER');
  else if (/IMAX\s*デジタル|IMAX\s*DIGITAL/.test(t)) out.add('IMAX_DIGITAL');
  else if (/IMAX/.test(t)) out.add('IMAX');
  if (/ドルビーシネマ|DOLBY\s*CINEMA|ドルビービジョン|DOLBY\s*VISION/.test(t)) out.add('DOLBY_CINEMA');
  if (/MX4D/.test(t)) out.add('MX4D');
  if (/SCREEN\s*X|SCREENX/.test(t)) out.add('SCREENX');
  if (/TCX/.test(t)) out.add('TCX');
  if (/4DX/.test(t)) out.add('4DX');
  if (/ドルビーアトモス|DOLBY\s*ATMOS/.test(t)) out.add('DOLBY_ATMOS');
  if (/DTS:?X/.test(t)) out.add('DTS_X');
  if (/轟音|GOON/.test(t)) out.add('GOON');
  if (/プレミアムシアター|PREMIUM\s*THEATER/.test(t)) out.add('PREMIUM_THEATER');
  return [...out];
}

/** 「12.6×5.3m」→ {widthM, heightM}。見つからなければ null */
export function parseSize(s) {
  const m = /(\d+(?:\.\d+)?)\s*[×xX＊*]\s*(\d+(?:\.\d+)?)\s*m/.exec(String(s).normalize('NFKC'));
  if (!m) return null;
  const w = Number(m[1]); const h = Number(m[2]);
  return w > 0 && h > 0 && w < 60 && h < 40 ? { widthM: w, heightM: h } : null;
}

/** 「86+(2)」→ {seats:86, wheelchair:2} */
export function parseSeats(s) {
  const t = String(s).normalize('NFKC').replace(/,/g, '');
  const m = /(\d+)(?:\s*\+\s*\(?\s*(\d+)\s*\)?)?/.exec(t);
  return m ? { seats: Number(m[1]), wheelchair: m[2] ? Number(m[2]) : 0 } : { seats: null, wheelchair: null };
}

/** 音響の表記から、チャンネル構成の段階を判定する */
export function soundTier(soundText, formats) {
  const t = String(soundText || '').normalize('NFKC').toUpperCase();
  if (formats.includes('DOLBY_ATMOS') || formats.includes('DTS_X') || formats.includes('DOLBY_CINEMA') || /ATMOS|DTS:?X/.test(t)) return 'immersive';
  if (formats.includes('IMAX_LASER')) return 'imax_12ch';
  if (formats.includes('IMAX_DIGITAL') || formats.includes('IMAX')) return 'imax';
  if (/7\.1/.test(t)) return '7.1';
  if (/5\.1/.test(t)) return '5.1';
  if (formats.includes('GOON')) return 'goon';
  return null;
}

/**
 * 施設紹介ページのスクリーン表を読む。
 * 列：スクリーン／座席数（車椅子用）／スクリーンサイズ／デジタル音響（IMAX は colspan で形式名のみのことがある）
 */
export function parseInstitution(html) {
  const screens = [];
  const isLabel = (t) => /(SCREEN|CINEMA|スクリーン|シアター|シネマ)\s*\d+|PREMIER/i.test(t.normalize('NFKC'));
  for (const table of html.match(/<table[\s\S]*?<\/table>/gi) || []) {
    const head = text((/<thead[\s\S]*?<\/thead>/i.exec(table) || [''])[0] || (/<tr[\s\S]*?<\/tr>/i.exec(table) || [''])[0]);
    if (!/スクリーン/.test(head) || !/座席/.test(head)) continue;
    const body = (/<tbody[\s\S]*?<\/tbody>/i.exec(table) || [table])[0];
    // 公式ページには <tr> の開閉が崩れている劇場があるため、行ではなくセルの並びで区切る
    const cells = (body.match(/<td[\s\S]*?<\/td>/gi) || []).map((c) => text(c));
    const rows = [];
    for (const c of cells) {
      if (isLabel(c)) rows.push([c]);
      else if (rows.length && rows.at(-1).length < 4) rows.at(-1).push(c);
    }
    for (const [label, seatText = '', sizeText = '', soundText = ''] of rows) {
      const { seats, wheelchair } = parseSeats(seatText);
      const size = parseSize(sizeText);
      const formats = detectFormats(`${label} ${sizeText} ${soundText}`);
      const nl = label.normalize('NFKC');
      const core = /((?:\([^)]*\))?\s*(?:SCREEN|CINEMA|スクリーン|シアター|シネマ)\s*\d+)/i.exec(nl)?.[1] || nl;
      const note = nl.replace(core, '').trim();
      screens.push({
        label: core.replace(/\s+/g, ' ').trim(),
        ...(note ? { note } : {}),
        seats, wheelchair,
        widthM: size?.widthM ?? null, heightM: size?.heightM ?? null,
        formats,
        sound: soundText || null,
        soundTier: soundTier(`${sizeText} ${soundText}`, formats),
        raw: `${sizeText}${soundText ? ` / ${soundText}` : ''}`.slice(0, 200),
      });
    }
  }
  return screens;
}

/** アクセスページから住所と都道府県 */
export function parseAccess(html) {
  const addr = /<h4[^>]*>\s*住所\s*<\/h4>[\s\S]*?<p>([\s\S]*?)<\/p>/i.exec(html);
  const address = addr ? text(addr[1]) : null;
  const pref = (address && /^(東京都|北海道|(?:京都|大阪)府|.{2,3}県)/.exec(address)?.[1])
    || (/<meta name="keywords" content="[^"]*?(北海道|東京都|京都府|大阪府|[^,"]{2,3}県)"/.exec(html)?.[1]) || null;
  return { address, prefecture: pref };
}

/** サービス案内ページの「上映作品紹介」に載っている作品コード */
export function parseServiceFilms(html) {
  return [...new Set([...String(html).matchAll(/sakuhin_cd=(\d{6})/g)].map((m) => m[1]))];
}
