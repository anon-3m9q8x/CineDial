// 本サイトが持つマスタ情報（作品・映画館・接続状態）。
// 上映予定・料金・在庫は各映画館の公式側を表示元とし、ここには持たない。
import { addDays, jstDateStr } from './util.js';

export function buildFilms(today = jstDateStr()) {
  return [
    { id: 'f1', title: '夜明けの軌道', origin: '洋画', minutes: 118, rating: 'G', langs: ['字幕', '吹替'], poster: 'dawn', releaseDate: addDays(today, -10),
      synopsis: '夜明け前の山あいを走る最終列車。乗り合わせた見知らぬ二人が、それぞれの「始発」を探す一夜の物語。' },
    { id: 'f2', title: 'ガラスの街', origin: '洋画', minutes: 126, rating: 'PG12', langs: ['字幕'], poster: 'city', releaseDate: addDays(today, -24),
      synopsis: '電波塔の灯りが消えた夜、街の記憶が少しずつ失われていく。修理工の青年は塔の最上階を目指す。' },
    { id: 'f3', title: '春のかけら', origin: '邦画', minutes: 104, rating: 'G', langs: ['日本語'], poster: 'sakura', releaseDate: addDays(today, -3),
      synopsis: '閉校が決まった小学校の桜の下で、卒業生たちが十年ぶりに再会する。' },
    { id: 'f4', title: '星降る港のメロディ', origin: 'アニメ', minutes: 97, rating: 'G', langs: ['日本語'], poster: 'harbor', releaseDate: addDays(today, -40),
      synopsis: '港町の灯台守の少女が、流れ星の落ちた夜に不思議な楽譜を拾う。' },
    { id: 'f5', title: '雪どけの約束', origin: '洋画', minutes: 112, rating: 'G', langs: ['字幕', '吹替'], poster: 'snow', releaseDate: addDays(today, 3),
      synopsis: '北の町で交わした約束を果たすため、姉弟は雪どけの季節に旅に出る。（公開予定）' },
  ];
}

const UNVERIFIED = { schedule: '未確認', seats: '未確認', deepLink: '未確認', handoff: '未確認', payment: '未確認' };

/**
 * 映画館ごとの接続条件。capabilities は「接続確認できた機能」だけを true にする。
 * 仕様書時点で実在3館はいずれも動作未確認のため、公式サイトへの外部案内のみ。
 */
export const theaters = [
  {
    id: 'tjoy-tokorozawa', name: 'T・ジョイ エミテラス所沢', area: '埼玉・所沢', kind: 'official',
    entryUrl: 'https://tjoy.jp/t-joy_emiterrace_tokorozawa', entryLabel: '劇場公式ページ',
    entryGuide: '所沢の劇場が選択済みの公式ページから、作品・日付・上映回を選んでください。',
    capabilities: { schedule: false, availability: 'none', deepLink: false, seatHandoff: false, ticketHandoff: false, autoSelect: false, onsitePayment: false },
    connection: UNVERIFIED,
    changePolicy: '日時・座席変更、キャンセルの受付期限・手数料は公式サイトの規定をご確認ください。',
  },
  {
    id: 'gdcs-ikebukuro', name: 'グランドシネマサンシャイン 池袋', area: '東京・池袋', kind: 'official',
    entryUrl: 'https://www.cinemasunshine.co.jp/theater/gdcs/', entryLabel: '劇場公式ページ',
    entryGuide: '池袋の劇場が選択済みの公式ページから、上映形式・作品・上映回を選んでください。',
    capabilities: { schedule: false, availability: 'none', deepLink: false, seatHandoff: false, ticketHandoff: false, autoSelect: false, onsitePayment: false },
    connection: UNVERIFIED,
    changePolicy: '日時・座席変更、キャンセルの受付期限・手数料は公式サイトの規定をご確認ください。',
  },
  {
    id: 'toho', name: 'TOHOシネマズ', area: '全国', kind: 'official',
    entryUrl: 'https://www.tohotheater.jp/', entryLabel: 'TOHOシネマズ公式トップページ',
    entryGuide: '公式トップページの「作品を探す」または「劇場を探す」から、希望の劇場・作品・日付・上映時刻を選んでください。',
    capabilities: { schedule: false, availability: 'none', deepLink: false, seatHandoff: false, ticketHandoff: false, autoSelect: false, onsitePayment: false },
    connection: UNVERIFIED,
    changePolicy: '日時・座席変更、キャンセルの受付期限・手数料は公式サイトの規定をご確認ください。',
  },
  {
    id: 'demo-chuo', name: 'デモシネマ 中央', area: '接続テスト用', kind: 'demo',
    entryUrl: '/official/demo-chuo/', entryLabel: 'デモシネマ公式（模擬）',
    entryGuide: '席単位の在庫・上映回リンク・仮予約引継ぎ・本サイト決済の接続を模擬したテスト劇場です。',
    capabilities: { schedule: true, availability: 'seats', deepLink: true, seatHandoff: true, ticketHandoff: true, autoSelect: true, onsitePayment: true },
    connection: { schedule: 'デモ接続', seats: 'デモ接続', deepLink: 'デモ接続', handoff: 'デモ接続', payment: 'デモ接続' },
    changePolicy: '変更・キャンセルは上映開始30分前まで、公式の予約詳細で受付（手数料無料）。',
  },
  {
    id: 'demo-kita', name: 'デモシネマ 北口', area: '接続テスト用', kind: 'demo',
    entryUrl: '/official/demo-kita/', entryLabel: 'デモシネマ北口公式（模擬）',
    entryGuide: '混雑区分のみ配信・上映回リンク未対応・外部案内のみの館を模擬したテスト劇場です。',
    capabilities: { schedule: true, availability: 'congestion', deepLink: false, seatHandoff: false, ticketHandoff: false, autoSelect: false, onsitePayment: false },
    connection: { schedule: 'デモ接続', seats: '混雑区分のみ', deepLink: '未対応', handoff: '未対応', payment: '対象外' },
    changePolicy: '変更・キャンセルは公式サイトの規定に従います（受付期限：上映開始1時間前／手数料：無料）。',
  },
];

export const theaterById = (id) => theaters.find((t) => t.id === id);
