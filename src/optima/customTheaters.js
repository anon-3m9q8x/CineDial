// 運営が手動で登録した劇場（TOHO・シネママップ以外の映画館など）の保存先。
// DATABASE_URL があれば PostgreSQL、なければ var/custom-theaters.json に保存する。
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PREFS } from './pmil.js';

export const CUSTOM_FORMATS = ['IMAX_LASER', 'IMAX_DIGITAL', 'DOLBY_CINEMA', 'SCREENX', '4DX', 'MX4D', 'ULTIRA', 'DOLBY_ATMOS', 'DTS_X', 'PREMIUM_THEATER'];

const s = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const n = (v, min, max) => { const x = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(x) ? null : x >= min && x <= max ? Math.round(x * 10) / 10 : NaN; };

/** 入力を検証して保存用の劇場データにする。問題があれば { error } */
export function validateTheater(input = {}) {
  const name = s(input.name, 60);
  if (!name) return { error: '劇場名を入力してください' };
  const prefecture = s(input.prefecture, 5);
  if (!PREFS.includes(prefecture)) return { error: '都道府県を選んでください' };
  const url = s(input.url, 300);
  if (url && !/^https?:\/\/[^\s]+$/.test(url)) return { error: '公式サイトのURLは http(s):// から入力してください' };
  const list = Array.isArray(input.screens) ? input.screens.slice(0, 40) : [];
  if (!list.length) return { error: 'スクリーンを1つ以上入力してください' };
  const screens = [];
  for (const [i, x] of list.entries()) {
    const label = s(x?.label, 40) || `Screen ${i + 1}`;
    const seats = n(x?.seats, 1, 3000), widthM = n(x?.widthM, 1, 60), heightM = n(x?.heightM, 0.5, 40);
    if ([seats, widthM, heightM].some(Number.isNaN)) return { error: `${label}：座席数・幅・高さの値を確認してください` };
    if ((widthM === null) !== (heightM === null)) return { error: `${label}：幅と高さは両方入力してください` };
    const formats = (Array.isArray(x?.formats) ? x.formats : []).filter((f) => CUSTOM_FORMATS.includes(f));
    screens.push({ label, seats, widthM, heightM, formats: [...new Set(formats)] });
  }
  return { theater: { name, chain: s(input.chain, 40) || 'その他', prefecture, address: s(input.address, 120), url: url || null, screens } };
}

function fileBackend(file) {
  let rows = null;
  const load = async () => { if (rows) return rows; try { rows = JSON.parse(await fs.readFile(file, 'utf8')); } catch { rows = []; } if (!Array.isArray(rows)) rows = []; return rows; };
  const save = async () => { await fs.mkdir(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; await fs.writeFile(tmp, JSON.stringify(rows, null, 1)); await fs.rename(tmp, file); };
  return {
    kind: 'file',
    all: load,
    async insert(t) { await load(); rows.push(t); await save(); return t; },
    async remove(id) { await load(); const before = rows.length; rows = rows.filter((x) => x.id !== id); if (rows.length !== before) await save(); return rows.length !== before; },
  };
}

async function pgBackend(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 2, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false } });
  await pool.query('CREATE TABLE IF NOT EXISTS cinedial_custom_theaters (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), data jsonb NOT NULL)');
  return {
    kind: 'postgres',
    async all() { return (await pool.query('SELECT id, data FROM cinedial_custom_theaters ORDER BY created_at')).rows.map((r) => ({ ...r.data, id: r.id })); },
    async insert(t) { const { id, ...data } = t; await pool.query('INSERT INTO cinedial_custom_theaters (id, data) VALUES ($1, $2)', [id, data]); return t; },
    async remove(id) { return (await pool.query('DELETE FROM cinedial_custom_theaters WHERE id = $1', [id])).rowCount > 0; },
  };
}

export async function createCustomTheaterStore({ file = process.env.CUSTOM_THEATERS_FILE || new URL('../../var/custom-theaters.json', import.meta.url).pathname, databaseUrl = process.env.DATABASE_URL } = {}) {
  const db = databaseUrl ? await pgBackend(databaseUrl) : fileBackend(file);
  let version = 0;
  return {
    kind: db.kind,
    get version() { return version; },
    all: () => db.all(),
    async add(input) {
      const v = validateTheater(input);
      if (v.error) return v;
      const t = { id: `custom-${crypto.randomBytes(5).toString('hex')}`, createdAt: Date.now(), ...v.theater };
      await db.insert(t); version++;
      return { theater: t };
    },
    async remove(id) { const ok = await db.remove(id); if (ok) version++; return ok; },
  };
}
