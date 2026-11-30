// デモ劇場の「公式予約サイト」画面（本サイトとは別の見た目で模擬する）
import { addDays, jstDateStr, yen } from './util.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(title, body) {
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.6 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif;background:#f3f1ec;color:#2b2b2b}
header{background:#1f4d3a;color:#fff;padding:14px 18px}header b{font-size:18px}header small{display:block;opacity:.8}
.demo{background:#fff4c2;color:#5b4800;padding:8px 18px;font-size:13px;border-bottom:1px solid #e6d58a}
main{max-width:860px;margin:0 auto;padding:18px}section{background:#fff;border:1px solid #ddd8cc;border-radius:8px;padding:16px;margin-bottom:14px}
h1{font-size:20px;margin:0 0 8px}h2{font-size:16px;margin:0 0 10px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:6px 4px;text-align:left}
.btn{display:inline-block;background:#1f4d3a;color:#fff;border:0;border-radius:6px;padding:12px 18px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}
.btn.sub{background:#fff;color:#1f4d3a;border:1px solid #1f4d3a}.err{background:#fde8e8;color:#8a1c1c;padding:10px;border-radius:6px}
.grid{display:grid;gap:4px;justify-content:center;overflow-x:auto}.row{display:flex;gap:4px;align-items:center}.lbl{width:18px;font-size:12px;color:#777}
.seat{width:26px;height:26px;border-radius:5px 5px 3px 3px;border:1px solid #9bb5a8;background:#fff;font-size:9px;cursor:pointer;padding:0}
.seat.on{background:#1f4d3a;color:#fff}.seat:disabled{background:#d6d3cc;border-color:#d6d3cc;cursor:not-allowed}.seat.pr{border-color:#b08a2e}.gap{width:12px}
.screen{text-align:center;background:#ddd;border-radius:4px;font-size:12px;margin-bottom:10px;padding:2px}select{font:inherit;padding:4px}
.muted{color:#666;font-size:13px}.qr{width:180px;height:180px;image-rendering:pixelated;border:8px solid #fff;outline:1px solid #ccc}
</style>
<header><b>デモシネマ 公式予約</b><small>DEMO CINEMA OFFICIAL RESERVATION</small></header>
<div class="demo">これは接続テスト用の模擬「映画館公式サイト」です。実在の映画館ではありません。</div>
<main>${body}</main></html>`;
}

export function renderOfficial({ off, films, path, query, method, form }) {
  const filmTitle = (id) => films.find((f) => f.id === id)?.title || id;

  // 上映時刻表
  if (path === '' || path === '/') {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(query.get('date') || '') ? query.get('date') : jstDateStr();
    const days = Array.from({ length: 7 }, (_, i) => addDays(jstDateStr(), i));
    let list = '';
    try {
      const sh = [];
      // listShowings は async だが模擬なので同期的に取り出せるよう getShowing 経由で組み立てる
      for (const d of [date]) for (const s of off.__sync(d)) sh.push(s);
      list = sh.map((s) => `<tr><td>${esc(s.time)}</td><td>${esc(filmTitle(s.filmId))}</td><td>${esc(s.format)}・${esc(s.lang)}</td><td>${esc(s.screen)}</td><td>${s.salesOpen ? esc(s.availability.label) : '販売終了'}</td></tr>`).join('');
    } catch { list = '<tr><td colspan=5>上映情報を表示できません</td></tr>'; }
    return { status: 200, html: page(`${off.name} 上映時刻表`, `<section><h1>${esc(off.name)} 上映時刻表</h1>
      <p>${days.map((d) => `<a href="?date=${d}">${d === date ? `<b>${d.slice(5)}</b>` : d.slice(5)}</a>`).join(' ｜ ')}</p>
      <table><tr><th>開始</th><th>作品</th><th>形式</th><th>スクリーン</th><th>状況</th></tr>${list}</table>
      <p class="muted">${off.mode === 'seats' ? 'オンライン予約は、提携サイトの上映回リンクから座席選択画面へお進みください。' : 'この劇場の上映回へ直接移動するリンクはありません。上の時刻表から希望の回を選び直してください（デモでは窓口販売のみ）。'}</p></section>`) };
  }

  // 予約画面（本サイトから上映回セッションで遷移）
  if (path === '/booking') {
    const token = query.get('session') || form?.session;
    const ses = off.getSession(token);
    if (!ses) return { status: 404, html: page('エラー', '<section class="err">予約セッションが見つからないか、期限が切れています。</section>') };
    const sh = off.getShowing(ses.showingId);
    let error = '';
    if (method === 'POST') {
      const tickets = {};
      for (const t of off.priceTable.tickets) tickets[t.code] = Number(form[`t_${t.code}`] || 0);
      const seats = [].concat(form.seat || []).filter(Boolean);
      const r = off.hold(token, { tickets, seats });
      if (r.ok) {
        // 「支払いに進む」→ 本サイトへ戻る
        return { status: 303, location: ses.returnUrl || `/#/pay/${ses.linkId}` };
      }
      error = r.error;
      ses.tickets = tickets; ses.seats = seats.filter((id) => !(r.taken || []).includes(id));
    }
    const seatMap = off.seatMap(sh.id);
    const rows = {};
    for (const s of seatMap) (rows[s.row] ||= []).push(s);
    const grid = Object.entries(rows).map(([r, seats]) => `<div class="row"><span class="lbl">${r}</span>${seats.map((s) => {
      const mine = ses.seats.includes(s.id) && s.status === 'available';
      return `<label><input type="checkbox" name="seat" value="${s.id}" ${mine ? 'checked' : ''} ${s.status !== 'available' ? 'disabled' : ''} hidden onchange="this.nextElementSibling.classList.toggle('on',this.checked)"><span class="seat ${mine ? 'on' : ''} ${s.premium ? 'pr' : ''}" style="${s.status !== 'available' ? 'background:#d6d3cc;border-color:#d6d3cc' : ''}" title="${s.id}">${s.col}</span></label>${s.aisleAfter ? '<span class="gap"></span>' : ''}`;
    }).join('')}</div>`).join('');
    const ticketRows = off.priceTable.tickets.map((t) => `<tr><td>${esc(t.label)}</td><td>${yen(t.price)}</td><td><select name="t_${t.code}">${[0, 1, 2, 3, 4, 5, 6].map((n) => `<option ${Number(ses.tickets[t.code] || 0) === n ? 'selected' : ''}>${n}</option>`).join('')}</select> 枚</td></tr>`).join('');
    const fmt = off.priceTable.formatSurcharge[sh.format];
    return { status: 200, html: page('座席・券種の選択', `<section><h1>${esc(filmTitle(sh.filmId))}</h1>
      <div>${esc(sh.date)} ${esc(sh.time)}〜 ｜ ${esc(sh.screen)} ｜ ${esc(sh.format)}・${esc(sh.lang)}</div></section>
      ${error ? `<p class="err">${esc(error)}</p>` : ''}
      <form method="post"><input type="hidden" name="session" value="${esc(token)}">
      <section><h2>券種・枚数</h2><table>${ticketRows}</table>
      <p class="muted">${fmt ? `${esc(sh.format)}料金 +${yen(fmt)}／人。` : ''}H列はプレミアシート（+${yen(off.priceTable.premiumSeat.price)}／席）。</p></section>
      <section><h2>座席</h2><div class="screen">SCREEN</div><div class="grid">${grid}</div>
      <p class="muted">灰色の席は選択できません。</p></section>
      <section><p>「支払いに進む」を押すと座席を仮押さえし（${Math.round(off.holdTtlMs / 60000)}分間）、お支払いサイト（Cinedial）へ移動します。</p>
      <button class="btn">支払いに進む</button></section></form>`) };
  }

  // チケット表示
  let m = /^\/ticket\/([A-Z0-9]+)$/.exec(path);
  if (m) {
    const r = off.getReservation(m[1]);
    if (!r) return { status: 404, html: page('チケット', '<section class="err">チケットが見つかりません</section>') };
    const sh = off.getShowing(r.showingId);
    const valid = r.status === 'confirmed';
    return { status: 200, html: page('デジタルチケット', `<section style="text-align:center"><h1>${esc(filmTitle(sh.filmId))}</h1>
      <div>${esc(sh.date)} ${esc(sh.time)}〜 ${esc(sh.screen)}</div><div>座席 ${esc(r.seats.join('・'))}</div>
      ${valid ? `<p><canvas class="qr" id="qr" width="29" height="29"></canvas></p><p>予約番号 <b>${esc(r.reservationNo)}</b></p>
      <script>const c=document.getElementById('qr').getContext('2d');let s=${[...r.reservationNo].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 2147483647};
      for(let y=0;y<29;y++)for(let x=0;x<29;x++){s=s*48271%2147483647;const f=(x<7&&y<7)||(x>21&&y<7)||(x<7&&y>21);const on=f?((x%28<1||x%28>5||y%28<1||y%28>5)&&!(x%28>1&&x%28<5&&y%28>1&&y%28<5)?1:(x%28>1&&x%28<5&&y%28>1&&y%28<5)?1:0):s%2;c.fillStyle=on?'#000':'#fff';c.fillRect(x,y,1,1)}</script>
      <p class="muted">デモ用の模擬QRです（読み取り不可）。</p>` : '<p class="err">このチケットは無効です（キャンセル済み）。</p>'}</section>`) };
  }

  // 予約詳細（変更・キャンセル）
  m = /^\/reservation\/([A-Z0-9]+)$/.exec(path);
  if (m) {
    const r = off.getReservation(m[1]);
    if (!r) return { status: 404, html: page('予約詳細', '<section class="err">予約が見つかりません</section>') };
    let msg = '';
    if (method === 'POST') {
      const res = form.action === 'cancel' ? off.cancel(r.reservationNo) : off.changeSeats(r.reservationNo, [].concat(form.seat || []).filter(Boolean));
      msg = res.ok ? `<p style="background:#e5f4ea;padding:10px;border-radius:6px">${form.action === 'cancel' ? 'キャンセルしました。お支払いサイトへ返金を通知しました。' : '座席を変更しました。お支払いサイトへ通知しました。'}</p>` : `<p class="err">${esc(res.error)}</p>`;
    }
    const sh = off.getShowing(r.showingId);
    const seatMap = off.seatMap(sh.id);
    const grid = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((row) => `<div class="row"><span class="lbl">${row}</span>${seatMap.filter((s) => s.row === row).map((s) => {
      const mine = r.seats.includes(s.id); const ok = mine || s.status === 'available';
      return `<label><input type="checkbox" name="seat" value="${s.id}" ${mine ? 'checked' : ''} ${ok ? '' : 'disabled'} hidden onchange="this.nextElementSibling.classList.toggle('on',this.checked)"><span class="seat ${mine ? 'on' : ''} ${s.premium ? 'pr' : ''}" style="${ok ? '' : 'background:#d6d3cc;border-color:#d6d3cc'}">${s.col}</span></label>${s.aisleAfter ? '<span class="gap"></span>' : ''}`;
    }).join('')}</div>`).join('');
    const active = r.status === 'confirmed';
    return { status: 200, html: page('予約詳細', `${msg}<section><h1>予約詳細 ${esc(r.reservationNo)}</h1>
      <div>${esc(filmTitle(sh.filmId))} ／ ${esc(sh.date)} ${esc(sh.time)}〜 ${esc(sh.screen)}</div>
      <div>座席 ${esc(r.seats.join('・'))} ／ 合計 ${yen(r.total)} ／ 状態 ${active ? '予約済み' : 'キャンセル済み'}</div>
      <p class="muted">変更・キャンセルは上映開始30分前まで（手数料無料）。返金はお支払いサイト（Cinedial）から行われます。</p>
      <a class="btn sub" href="/official/${off.theaterId}/ticket/${esc(r.reservationNo)}">チケットを表示</a></section>
      ${active ? `<form method="post"><section><h2>座席の変更（同じ枚数・差額なしの範囲）</h2><div class="screen">SCREEN</div><div class="grid">${grid}</div>
      <p><button class="btn" name="action" value="change">座席を変更する</button></p></section></form>
      <form method="post" onsubmit="return confirm('キャンセルしますか？')"><section><button class="btn sub" name="action" value="cancel">予約をキャンセルする</button></section></form>` : ''}`) };
  }

  return { status: 404, html: page('Not Found', '<section class="err">ページが見つかりません</section>') };
}
