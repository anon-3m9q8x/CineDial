// シネママップ（cinema.pmil.me）の劇場データを Cinedial の劇場・スクリーン形式に変換する。
export const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

export const CHAIN_NAME = {
  toho: 'TOHOシネマズ', aeon: 'イオンシネマ', united: 'ユナイテッド・シネマ', movix: 'MOVIX（松竹マルチプレックスシアターズ）', tjoy: 'T・ジョイ',
  109: '109シネマズ', sunshine: 'シネマサンシャイン', korona: 'コロナシネマワールド', ttcg: 'TTCG', star: 'スターシアターズ', forum: 'フォーラムシネマネットワーク',
  alex: 'アレックスシネマ', vivacity: 'ビバシティシネマ', parks: 'なんばパークスシネマ', movieon: 'ムービーオン', midland: 'ミッドランドスクエア シネマ',
};
export const chainName = (key) => CHAIN_NAME[key] || String(key || 'その他').toUpperCase();

// 上映形式として扱う設備（スコアの「上映形式」「映像方式」に使う）
const FEATURE_FORMAT = {
  imax_laser: 'IMAX_LASER', imax: 'IMAX_DIGITAL', dolby_cinema: 'DOLBY_CINEMA', screenx: 'SCREENX', '4dx': '4DX', mx4d: 'MX4D',
  ultira: 'ULTIRA', ultira_dolby_atmos: 'ULTIRA', ultira_vive_audio: 'ULTIRA', dolby_atmos: 'DOLBY_ATMOS', dtsx: 'DTS_X', vsound_dtsx: 'DTS_X',
  premium: 'PREMIUM_THEATER', goon: 'GOON',
};
// 表示用の名前（スクリーンタイプ・設備）
export const FEATURE_LABEL = {
  imax_laser: 'IMAXレーザー', imax: 'IMAX', dolby_cinema: 'ドルビーシネマ', screenx: 'ScreenX', '4dx': '4DX', mx4d: 'MX4D', ultira: 'ULTIRA',
  dolby_atmos: 'ドルビーアトモス', dtsx: 'DTS:X', premium: 'プレミアムシアター', goon: '轟音シアター', ch_7_1: '7.1ch', ch_5_1: '5.1ch',
  digital_3d: 'デジタル3D', '4k': '4K', hfr: 'HFR', premier_seat: 'プレミアシート', vive_audio: 'VIVE AUDIO', triple_air_shield: 'トリプル・エアシールド',
  bestia: 'BESTIA', d_box: 'D-BOX', laser: 'レーザー上映', ultira_dolby_atmos: 'ULTIRA（ドルビーアトモス）', ultira_vive_audio: 'ULTIRA（VIVE AUDIO）',
  v_sound: 'V-Sound', vsound_dtsx: 'V-Sound（DTS:X）', saion: 'SAION', cocoon: 'COCOON', gold_class: 'GOLD CLASS', grand_theater: 'グランドシアター',
  thx: 'THX', masterimage_3d: 'MasterImage 3D', kids_theater: 'キッズシアター', '2k': '2K', dolby_digital: 'ドルビーデジタル',
  dolby_digital_surround_ex: 'ドルビーデジタル サラウンドEX', dolby_ims3000: 'Dolby IMS3000', dts: 'DTS', dts_surround_cinema: 'DTS サラウンド',
  sdds: 'SDDS', efa_subwoofer: 'EFA サブウーファー', comfort: 'コンフォートシート', high_grade_seat: 'ハイグレードシート',
  highgrade_comfort: 'ハイグレードコンフォート', upgrade_seat: 'アップグレードシート', mobile_order: 'モバイルオーダー', ticketless: 'チケットレス入場',
};
export const featureLabel = (f) => FEATURE_LABEL[f] || f.replace(/_/g, ' ').toUpperCase();
// スクリーンタイプとして劇場カードに出す順番（大型・特別上映が先）
const TYPE_ORDER = ['imax_laser', 'imax', 'dolby_cinema', 'screenx', 'ultira', 'ultira_dolby_atmos', 'ultira_vive_audio', '4dx', 'mx4d', 'd_box', 'premium', 'grand_theater', 'gold_class',
  'goon', 'dolby_atmos', 'dtsx', 'vsound_dtsx', 'v_sound', 'vive_audio', 'saion', 'thx', 'hfr', 'bestia', 'cocoon'];
// 劇場カードの「スクリーンタイプ」には出さない一般的な設備（スクリーンごとの設備欄には出す）
const MINOR = new Set(['ch_7_1', 'ch_5_1', 'digital_3d', '4k', '2k', 'premier_seat', 'triple_air_shield', 'dolby_digital', 'dolby_digital_surround_ex', 'dolby_ims3000',
  'dts', 'dts_surround_cinema', 'sdds', 'efa_subwoofer', 'comfort', 'high_grade_seat', 'highgrade_comfort', 'upgrade_seat', 'mobile_order', 'ticketless', 'kids_theater', 'masterimage_3d']);

export function screenTypesOf(features = []) {
  const fs = [...new Set(features)].filter((f) => !MINOR.has(f) && !(f === 'imax' && features.includes('imax_laser')));
  return fs.sort((a, b) => (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99)).map(featureLabel);
}

export function formatsOf(features = [], theaterFeatures = []) {
  const out = [];
  // 劇場が IMAX レーザーで、スクリーン側が単に imax と書かれている場合はレーザーとみなす
  if (features.includes('imax') && !features.includes('imax_laser') && theaterFeatures.includes('imax_laser') && !theaterFeatures.includes('imax_digital')) features = [...features, 'imax_laser'];
  for (const f of features) {
    const c = FEATURE_FORMAT[f];
    if (!c) continue;
    if (c === 'IMAX_DIGITAL' && features.includes('imax_laser')) continue;
    out.push(c);
  }
  return [...new Set(out)];
}

function soundOf(features = []) {
  if (['dolby_atmos', 'dtsx', 'dolby_cinema', 'ultira_dolby_atmos', 'vsound_dtsx'].some((f) => features.includes(f))) return { soundTier: 'immersive', sound: features.includes('dtsx') ? 'DTS:X' : 'ドルビーアトモス' };
  if (features.some((f) => f.startsWith('imax'))) return { soundTier: 'imax', sound: 'IMAX' };
  if (features.includes('goon')) return { soundTier: 'goon', sound: '轟音' };
  if (features.includes('ch_7_1')) return { soundTier: '7.1', sound: '7.1ch' };
  if (features.includes('ch_5_1')) return { soundTier: '5.1', sound: '5.1ch' };
  return { soundTier: null, sound: null };
}

/** シネママップの劇場1件を Cinedial の劇場オブジェクト（スクリーン id 未付与）に変換 */
export function fromPmil(t) {
  const prefecture = PREFS[Number(t.prefectureCode) - 1] || (t.address || '').match(/^(.{2,3}?[都道府県])/)?.[1] || '';
  const screens = (t.screens || []).map((s) => ({
    label: s.name || `Screen ${s.number}`, number: s.number, seats: s.seats, wheelchair: null,
    widthM: s.widthM, heightM: s.heightM, formats: formatsOf(s.features, t.features), featureLabels: (s.features || []).map(featureLabel),
    ...soundOf(s.features), raw: null, sizeSource: s.widthM && s.heightM ? 'pmil' : null,
  }));
  const allFeatures = [...new Set([...(t.features || []), ...(t.screens || []).flatMap((s) => s.features || [])])];
  return {
    id: t.id, code: null, chain: chainName(t.chainType), chainKey: t.chainType || 'other', source: 'pmil',
    name: (t.name || '').normalize('NFKC'), prefecture, address: (t.address || '').split('\n')[0], lat: t.lat, lng: t.lng,
    url: t.officialUrl || null, scheduleUrl: null, sourceUrl: t.pmilUrl || null,
    screenTypes: screenTypesOf(allFeatures), screens,
  };
}
