import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { q } from './db.js';

const secret = process.env.SESSION_SECRET;
const WEEK = 7 * 24 * 60 * 60 * 1000;

export const randomId = (bytes = 16) => randomBytes(bytes).toString('base64url');

export function hashPassword(password, salt = randomId()) {
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}
function passwordMatches(password, stored) {
  const [salt] = stored.split(':');
  return timingSafeEqual(Buffer.from(hashPassword(password, salt)), Buffer.from(stored));
}

export async function createUser(email, business, password) {
  const rows = await q(
    `INSERT INTO users (email, business, password_hash, mcp_key)
     VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING RETURNING *`,
    [email.toLowerCase(), business, hashPassword(password), randomId(24)]);
  return rows[0];
}
export async function checkLogin(email, password) {
  const [user] = await q('SELECT * FROM users WHERE email=$1', [email.toLowerCase()]);
  return user && passwordMatches(password, user.password_hash) ? user : null;
}

const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url');

export function setSession(res, userId) {
  const value = `${userId}.${Date.now() + WEEK}`;
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie',
    `session=${value}.${sign(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${WEEK / 1000}${secure}`);
}
export const clearSession = (res) =>
  res.setHeader('Set-Cookie', 'session=; HttpOnly; Path=/; Max-Age=0');

export async function currentUser(req) {
  const match = /(?:^|;\s*)session=(\d+)\.(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
  if (!match) return null;
  const [, id, expires, signature] = match;
  const expected = sign(`${id}.${expires}`);
  if (signature.length !== expected.length ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ||
      Number(expires) < Date.now()) return null;
  const [user] = await q('SELECT * FROM users WHERE id=$1', [id]);
  return user || null;
}
