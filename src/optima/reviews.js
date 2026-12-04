// 鑑賞環境レビュー（作品 × 劇場 × スクリーン）。
// 保存先：DATABASE_URL があれば PostgreSQL（pg パッケージを遅延読み込み）、なければ JSON ファイル。
// Render の無料プランはディスクが消えるため、レビューを残すには DATABASE_URL の設定が必要（README 参照）。
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const LIMITS = { comment: 1000, nickname: 20, seat: 20, perHour: 5 };
const RATING_KEYS = ['overall', 'picture', 'sound', 'seat'];

const clean = (s, max) => String(s ?? '').normalize('NFKC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);

/** 入力を検証・正規化する。errors が空なら review を返す */
export function validateReview(input, { today }) {
  const errors = {};
  const ratings = {};
  for (const k of RATING_KEYS) {
    const v = input?.ratings?.[k];
    if (v === undefined || v === null || v === '') { if (k === 'overall') errors.overall = '総合評価を選んでください'; continue; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 5) errors[k] = '1〜5で選んでください';
    else ratings[k] = n;
  }
  const viewedOn = String(input?.viewedOn || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(viewedOn) || Number.isNaN(Date.parse(viewedOn))) errors.viewedOn = '鑑賞日を入力してください';
  else if (viewedOn > today) errors.viewedOn = '鑑賞日に未来の日付は指定できません';
  const comment = clean(input?.comment, LIMITS.comment + 1);
  if (comment.length > LIMITS.comment) errors.comment = `感想は${LIMITS.comment}文字以内で入力してください`;
  if (/https?:\/\//i.test(comment)) errors.comment = 'URL は書き込めません';
  if (!input?.screenId) errors.screenId = 'スクリーンを選んでください';
  if (!input?.filmId) errors.filmId = '作品を選んでください';
  return {
    errors,
    review: {
      filmId: clean(input?.filmId, 80), screenId: clean(input?.screenId, 80), viewedOn, ratings,
      seat: clean(input?.seat, LIMITS.seat), comment: comment.slice(0, LIMITS.comment), nickname: clean(input?.nickname, LIMITS.nickname) || '匿名',
    },
  };
}

export function summarize(list) {
  const stats = new Map();
  for (const r of list) {
    const s = stats.get(r.screenId) || { count: 0, sum: { overall: 0, picture: 0, sound: 0, seat: 0 }, n: { overall: 0, picture: 0, sound: 0, seat: 0 } };
    s.count++;
    for (const k of RATING_KEYS) if (r.ratings[k]) { s.sum[k] += r.ratings[k]; s.n[k]++; }
    stats.set(r.screenId, s);
  }
  const out = new Map();
  for (const [id, s] of stats) {
    const avg = (k) => (s.n[k] ? Math.round((s.sum[k] / s.n[k]) * 10) / 10 : null);
    out.set(id, { count: s.count, avgOverall: avg('overall'), avgPicture: avg('picture'), avgSound: avg('sound'), avgSeat: avg('seat') });
  }
  return out;
}

const publicView = ({ ipHash, ...r }) => r;

function fileBackend(file) {
  let rows = null;
  let chain = Promise.resolve();
  async function all() {
    if (rows) return rows;
    try { rows = JSON.parse(await fs.readFile(file, 'utf8')); if (!Array.isArray(rows)) rows = []; } catch { rows = []; }
    return rows;
  }
  async function persist() {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(rows, null, 1));
    await fs.rename(tmp, file);
  }
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  return {
    kind: 'file',
    all,
    insert: (r) => serial(async () => { await all(); rows.push(r); await persist(); return r; }),
    setHidden: (id, hidden) => serial(async () => { await all(); const r = rows.find((x) => x.id === id); if (!r) return null; r.hidden = hidden; await persist(); return r; }),
  };
}

async function pgBackend(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 4, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false } });
  await pool.query(`CREATE TABLE IF NOT EXISTS cinedial_reviews (
    id text PRIMARY KEY, created_at timestamptz NOT NULL, data jsonb NOT NULL, hidden boolean NOT NULL DEFAULT false)`);
  const toRow = (x) => ({ ...x.data, id: x.id, createdAt: new Date(x.created_at).getTime(), hidden: x.hidden });
  return {
    kind: 'postgres',
    async all() { return (await pool.query('SELECT * FROM cinedial_reviews ORDER BY created_at')).rows.map(toRow); },
    async insert(r) {
      const { id, createdAt, hidden, ...data } = r;
      await pool.query('INSERT INTO cinedial_reviews (id, created_at, data, hidden) VALUES ($1, to_timestamp($2 / 1000.0), $3, $4)', [id, createdAt, data, hidden]);
      return r;
    },
    async setHidden(id, hidden) { const q = await pool.query('UPDATE cinedial_reviews SET hidden = $2 WHERE id = $1 RETURNING *', [id, hidden]); return q.rows[0] ? toRow(q.rows[0]) : null; },
    close: () => pool.end(),
  };
}

export async function createReviewStore({ file = process.env.REVIEWS_FILE || new URL('../../var/reviews.json', import.meta.url).pathname, databaseUrl = process.env.DATABASE_URL, now = () => Date.now(), salt = process.env.REVIEW_SALT || crypto.randomBytes(16).toString('hex') } = {}) {
  const db = databaseUrl ? await pgBackend(databaseUrl) : fileBackend(file);
  const ipHashOf = (ip) => crypto.createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 24);

  return {
    kind: db.kind,
    /** 投稿。rate: 同じ回線から1時間に5件まで／同じ作品×スクリーンは24時間に1件 */
    async add(review, { ip, extra = {} }) {
      const list = await db.all();
      const ipHash = ipHashOf(ip || 'unknown');
      const t = now();
      if (list.filter((r) => r.ipHash === ipHash && t - r.createdAt < 3600e3).length >= LIMITS.perHour) return { error: 'rate_limited' };
      if (list.some((r) => r.ipHash === ipHash && r.filmId === review.filmId && r.screenId === review.screenId && t - r.createdAt < 86400e3)) return { error: 'duplicate' };
      const r = { id: crypto.randomUUID(), createdAt: t, hidden: false, ipHash, ...review, ...extra };
      await db.insert(r);
      return { review: publicView(r) };
    },
    async list({ filmId, screenId, theaterId, includeHidden = false, limit = 50 } = {}) {
      const list = (await db.all()).filter((r) => (includeHidden || !r.hidden)
        && (!filmId || r.filmId === filmId) && (!screenId || r.screenId === screenId) && (!theaterId || r.theaterId === theaterId));
      return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(publicView);
    },
    async stats({ filmId } = {}) { return summarize((await db.all()).filter((r) => !r.hidden && (!filmId || r.filmId === filmId))); },
    async setHidden(id, hidden) { const r = await db.setHidden(id, hidden); return r ? publicView(r) : null; },
    close: () => db.close?.(),
  };
}
