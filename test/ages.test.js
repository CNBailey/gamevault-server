// Age filter: ratings turned into ages, /games?maxAge=, and the Kids mode reset code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { minAge } from '../server/ages.js';

process.env.GV_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-ages-'));

test('turns ratings into ages', () => {
  const cases = { 'PEGI 3': 3, 'PEGI 12': 12, 'PEGI 18': 18, 'ESRB E': 6, 'ESRB E10+': 10, 'ESRB T': 13, 'ESRB M': 17,
    'USK 6': 6, 'CERO B': 12, 'ACB MA15+': 15, 'ClassInd L': 0, 'GRAC 15': 15, 'ESRB RP': null, '': null };
  for (const [r, age] of Object.entries(cases)) assert.equal(minAge(r), age, r);
});

test('filters by age and hands out a one-time reset code', async () => {
  const { db } = await import('../server/db.js');
  const { default: Fastify } = await import('fastify');
  const { default: api } = await import('../server/routes/api.js');
  const app = Fastify();
  await app.register(api, { prefix: '/api/v1' });
  const lib = db.prepare('INSERT INTO libraries (path, platform) VALUES (?, ?)').run('/x', 'PS5').lastInsertRowid;
  for (const [t, r] of [['Kids', 'PEGI 7'], ['Teen', 'ESRB T'], ['Twelve', 'PEGI 12'], ['Adult', 'PEGI 18'], ['Unrated', null]]) {
    db.prepare("INSERT INTO games (library_id, path, kind, platform, title, age_rating, missing, added_at) VALUES (?, ?, 'ps5-exfat', 'PS5', ?, ?, 0, datetime('now'))")
      .run(lib, `/x/${t}.exfat`, t, r);
  }
  const titles = async (q) => (await app.inject(`/api/v1/games?${q}`)).json().games.map((g) => g.title).sort();
  assert.deepEqual(await titles('maxAge=12'), ['Kids', 'Twelve']);
  assert.deepEqual(await titles('maxAge=16'), ['Kids', 'Teen', 'Twelve']);
  assert.equal((await titles('')).length, 5);

  const check = async (code) => (await app.inject({ method: 'POST', url: '/api/v1/kids/check', payload: { code } })).json().ok;
  assert.equal(await check('123456'), false, 'no code issued yet');
  const { code } = (await app.inject({ method: 'POST', url: '/api/v1/kids/reset-code' })).json();
  assert.match(code, /^\d{6}$/);
  assert.equal(await check(code === '000000' ? '111111' : '000000'), false);
  assert.equal(await check(code), true);
  assert.equal(await check(code), false, 'used once');
  const again = (await app.inject({ method: 'POST', url: '/api/v1/kids/reset-code' })).json().code;
  for (let i = 0; i < 5; i++) await check('x');
  assert.equal(await check(again), false, 'dropped after five wrong tries');
  await app.close();
});
