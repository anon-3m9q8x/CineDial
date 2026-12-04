// 鑑賞環境スコア（Cinema Optima / Screen Glow の評価エンジンを CineDial 向けに移植）。
// 決定的な純関数。未知の項目は 0 点にせず、判明分だけの暫定点と、取りうる範囲・充足率で示す。
import { readFileSync } from 'node:fs';

const rubric = JSON.parse(readFileSync(new URL('./rubric.json', import.meta.url), 'utf8'));

export const RUBRIC = rubric;
export const CRITERIA = ['format', 'size', 'sound', 'picture'];
export const LABELS = { format: '上映形式の適合', size: '画面サイズ', sound: '音響', picture: '映像方式' };

/** 作品の上映形式（公式の上映作品紹介に載っているもの） */
export const PREMIUM_IMAGE = ['IMAX_LASER', 'IMAX_DIGITAL', 'IMAX', 'DOLBY_CINEMA'];
export const EXPERIENCE = ['MX4D', '4DX', 'SCREENX'];
export const FORMAT_LABEL = {
  IMAX_LASER: 'IMAXレーザー', IMAX_DIGITAL: 'IMAXデジタル', IMAX: 'IMAX', DOLBY_CINEMA: 'ドルビーシネマ', MX4D: 'MX4D', '4DX': '4DX',
  SCREENX: 'SCREEN X', PREMIUM_THEATER: 'プレミアムシアター', TCX: 'TCX（大型スクリーン）', DOLBY_ATMOS: 'ドルビーアトモス', DTS_X: 'DTS:X', GOON: '轟音シアター', ULTIRA: 'ULTIRA',
};

/** スクリーンの形式が作品の公式形式と一致するか（IMAX系はまとめて扱う） */
export function matchFormat(screenFormats, filmFormats) {
  const fam = (f) => (f.startsWith('IMAX') ? 'IMAX' : f);
  const film = new Set(filmFormats.map(fam));
  const hits = screenFormats.filter((f) => film.has(fam(f)) && (PREMIUM_IMAGE.includes(f) || EXPERIENCE.includes(f)));
  const order = ['IMAX_LASER', 'DOLBY_CINEMA', 'IMAX_DIGITAL', 'IMAX', 'SCREENX', 'MX4D', '4DX'];
  return hits.sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] || null;
}

const crit = (key, score, explanation, sources = []) => ({
  key, label: LABELS[key], weight: rubric.weights[key], score, known: score !== null, explanation, sources,
});

/**
 * @param film   { formats: string[] | null }  公式の上映作品紹介にある形式。null は取得できず不明
 * @param screen { widthM, heightM, formats[], soundTier, sound }
 */
export function evaluateScreen(film, screen, r = rubric) {
  const sf = screen.formats || [];
  const filmFormats = film.formats;
  const hit = filmFormats ? matchFormat(sf, filmFormats) : null;
  const screenPremium = sf.filter((f) => PREMIUM_IMAGE.includes(f) || EXPERIENCE.includes(f));
  const filmPremium = (filmFormats || []).filter((f) => PREMIUM_IMAGE.includes(f) || EXPERIENCE.includes(f));
  let format;
  let edition;
  if (!filmFormats) {
    format = crit('format', null, '作品の上映形式を公式サイトから取得できなかったため不明');
    edition = screenPremium.length ? `${FORMAT_LABEL[screenPremium[0]]}（作品の対応は不明）` : '通常上映';
  } else if (hit) {
    const v = PREMIUM_IMAGE.includes(hit) ? r.format.premiumImageMatch : r.format.experienceMatch;
    format = crit('format', v, `公式の${FORMAT_LABEL[hit]}上映作品紹介に掲載。${EXPERIENCE.includes(hit) ? '体感型・多面上映は映像品質とは別の体験として扱います。' : ''}`);
    edition = `${FORMAT_LABEL[hit]}版`;
  } else if (screenPremium.length) {
    format = crit('format', r.format.premiumScreenWithoutListing, `${screenPremium.map((f) => FORMAT_LABEL[f]).join('・')}のスクリーンですが、この作品は公式の同形式の上映作品紹介にありません（通常版の上映がある場合のみ）`);
    edition = '通常上映（形式不一致）';
  } else if (filmPremium.length) {
    format = crit('format', r.format.standardWhenPremiumExists, `この作品は${filmPremium.map((f) => FORMAT_LABEL[f]).join('・')}でも上映されます。ここは通常上映`);
    edition = '通常上映';
  } else {
    format = crit('format', r.format.standardWhenNoPremium, '公式の特別上映形式の紹介に載っていない作品のため、通常上映が標準');
    edition = '通常上映';
  }

  const area = screen.widthM && screen.heightM ? screen.widthM * screen.heightM : null;
  const size = area === null
    ? crit('size', null, sf.some((f) => f.startsWith('IMAX')) ? 'IMAXスクリーンの寸法は公式の施設紹介に記載がないため不明' : 'スクリーン寸法が公式に記載されていないため不明')
    : crit('size', 100 * Math.min(area / r.size.saturationM2, 1), `${screen.sizeSource === 'pmil' ? 'シネママップ掲載' : '公式記載'} ${screen.widthM}×${screen.heightM}m（${area.toFixed(1)}m²）。${r.size.saturationM2}m² で満点の暫定基準（最適な大きさを意味しない）`);

  const tierLabel = { immersive: 'イマーシブ音響（ドルビーアトモス等）', imax_12ch: 'IMAX 12chサウンド', imax: 'IMAXサウンド', goon: '轟音シアター（強化した音響システム）', '7.1': '7.1ch', '5.1': '5.1ch' };
  const sv = screen.soundTier ? r.sound[screen.soundTier] ?? null : null;
  const sound = crit('sound', sv, sv === null ? '音響設備が公式に記載されていないため不明'
    : `${tierLabel[screen.soundTier]}（公式記載：${screen.sound || FORMAT_LABEL[sf.find((f) => f.startsWith('IMAX'))] || '—'}）。${/対応作品のみ/.test(screen.sound || '') ? 'アトモスは対応作品のみ。' : ''}作品側の音声ミックスは未確認`);

  const pk = sf.find((f) => f in r.picture);
  const picture = pk
    ? crit('picture', r.picture[pk], `${FORMAT_LABEL[pk]}（公式サービス案内に記載の映写方式）`)
    : crit('picture', null, '映写機・光源が公式に記載されていないため不明');

  const perCriterion = [format, size, sound, picture];
  const agg = aggregate(perCriterion);
  return { edition, matchedFormat: hit, perCriterion, ...agg, status: classify(agg, r), rubricVersion: r.version };
}

/** 判明した配点だけで正規化した暫定点と、取りうる範囲 */
export function aggregate(list) {
  const total = list.reduce((s, c) => s + c.weight, 0);
  const knownWeight = list.reduce((s, c) => s + (c.known ? c.weight : 0), 0);
  const raw = list.reduce((s, c) => s + (c.known ? (c.weight * c.score) / 100 : 0), 0);
  return {
    knownWeight, raw, coverage: total ? knownWeight / total : 0,
    provisional: knownWeight > 0 ? (100 * raw) / knownWeight : null,
    lowerBound: (100 * raw) / total, upperBound: (100 * (raw + total - knownWeight)) / total,
  };
}

export function classify(agg, r = rubric) {
  if (agg.coverage >= 1 - 1e-9) return 'confirmed';
  if (agg.coverage >= r.status.provisionalMinCoverage - 1e-9) return 'provisional';
  return 'reference';
}

/** 平面スクリーンへの fit 表示（Screen Glow の比率シミュレーション） */
export function fitImage(W, H, ratio) {
  const imageW = Math.min(W, H * ratio);
  const imageH = imageW / ratio;
  return { imageW, imageH, area: imageW * imageH, utilization: (imageW * imageH) / (W * H) };
}

/** 中央席の水平視野角（度） */
export const horizontalFov = (imageW, distance) => (2 * Math.atan(imageW / 2 / distance) * 180) / Math.PI;
