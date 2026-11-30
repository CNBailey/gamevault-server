// Forgotten Kids mode PIN on the PS5: the Settings page here shows a one-time code; the
// PS5 sends what's typed to /kids/check. Valid 30 minutes, used once, and dropped after
// five wrong tries.
import crypto from 'node:crypto';

let current = null; // { code, expires, tries }

export function newResetCode() {
  current = { code: String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'), expires: Date.now() + 30 * 60 * 1000, tries: 0 };
  return { code: current.code, expiresAt: new Date(current.expires).toISOString() };
}

export function checkResetCode(code) {
  if (!current || Date.now() > current.expires) { current = null; return false; }
  const a = Buffer.from(String(code || '').padEnd(6).slice(0, 6));
  const ok = crypto.timingSafeEqual(a, Buffer.from(current.code));
  if (ok) { current = null; return true; }
  if (++current.tries >= 5) current = null;
  return false;
}
