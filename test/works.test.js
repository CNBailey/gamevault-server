// Marking whether a game runs on the console: set, filter, add a note, clear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-works-'));
process.env.GV_DATA_DIR = path.join(root, 'data');

test('marks a game as working or not, with a note, and filters by it', async () => {
  const { db } = await import('../server/db.js');
  const { default: Fastify } = await import('fastify');
  const { default: api } = await import('../server/routes/api.js');
  const app = Fastify();
  await app.register(api, { prefix: '/api/v1' });

  const lib = db.prepare('INSERT INTO libraries (path, platform) VALUES (?, ?)').run(path.join(root, 'PS5'), 'PS5').lastInsertRowid;
  const add = (title) => db.prepare(
    "INSERT INTO games (library_id, path, kind, platform, title, missing, added_at) VALUES (?, ?, 'ps5-exfat', 'PS5', ?, 0, datetime('now'))"
  ).run(lib, path.join(root, 'PS5', `${title}.exfat`), title).lastInsertRowid;
  const bl = add('Borderlands 3');
  const ok = add('Astro Bot');
  add('Untried');

  const put = (id, body) => app.inject({ method: 'PUT', url: `/api/v1/games/${id}/works`, payload: body });
  let r = await put(bl, { works: 'no', note: '  Black screen after the logo  ' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().works, 'no');
  assert.equal(r.json().worksNote, 'Black screen after the logo');
  assert.ok(r.json().worksAt);
  assert.equal((await put(ok, { works: 'yes' })).json().works, 'yes');
  assert.equal((await put(ok, { works: 'maybe' })).statusCode, 400);
  assert.equal((await put(ok, {})).statusCode, 400);
  assert.equal((await put(9999, { works: 'yes' })).statusCode, 404);

  // Changing the mark without a note keeps the note; clearing it drops both.
  assert.equal((await put(bl, { works: 'no' })).json().worksNote, 'Black screen after the logo');
  const titles = async (q) => (await app.inject(`/api/v1/games?works=${q}`)).json().games.map((g) => g.title);
  assert.deepEqual(await titles('no'), ['Borderlands 3']);
  assert.deepEqual(await titles('yes'), ['Astro Bot']);
  assert.deepEqual(await titles('untested'), ['Untried']);
  assert.deepEqual(await titles('no,untested'), ['Borderlands 3', 'Untried']);
  const cleared = (await put(bl, { works: null })).json();
  assert.equal(cleared.works, null);
  assert.equal(cleared.worksNote, null);
  assert.equal((await app.inject(`/api/v1/games/${bl}`)).json().works, null);
  await app.close();
});
