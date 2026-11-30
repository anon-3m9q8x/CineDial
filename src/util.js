import crypto from 'node:crypto';

export const newId = (bytes = 16) => crypto.randomBytes(bytes).toString('base64url');

/** 文字列から 0〜1 の決定的な疑似乱数を作る（デモデータ生成用） */
export function hash01(str) {
  const h = crypto.createHash('sha1').update(str).digest();
  return h.readUInt32BE(0) / 0xffffffff;
}

const JST = 9 * 3600e3;
export function jstDateStr(ms = Date.now()) {
  const d = new Date(ms + JST);
  return d.toISOString().slice(0, 10);
}
export function addDays(dateStr, n) {
  return jstDateStr(Date.parse(`${dateStr}T00:00:00+09:00`) + n * 864e5);
}
export function jstMs(dateStr, hhmm) {
  return Date.parse(`${dateStr}T${hhmm}:00+09:00`);
}
export const yen = (n) => `¥${Number(n).toLocaleString('ja-JP')}`;

export function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), ms); }),
  ]);
}

export function hmac(secret, body) {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}
export function safeEqual(a, b) {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
