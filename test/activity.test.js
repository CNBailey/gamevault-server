// Activity: devices seen, and downloads grouped by device and game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-act-'));
process.env.GV_DATA_DIR = path.join(root, 'data');

test('lists devices and active downloads', async () => {
  const { db } = await import('../server/db.js');
  const { default: Fastify } = await import('fastify');
  const { default: api } = await import('../server/routes/api.js');
  const app = Fastify();
  await app.register(api, { prefix: '/api/v1' });

  const dir = path.join(root, 'PS5', 'Game');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'eboot.bin'), Buffer.alloc(3 * 1024 * 1024, 7));
  const lib = db.prepare('INSERT INTO libraries (path, platform) VALUES (?, ?)').run(path.join(root, 'PS5'), 'PS5').lastInsertRowid;
  const id = db.prepare("INSERT INTO games (library_id, path, kind, platform, title, size_bytes, missing, added_at) VALUES (?, ?, 'ps5-folder', 'PS5', 'Astro Bot', ?, 0, datetime('now'))")
    .run(lib, dir, 3 * 1024 * 1024).lastInsertRowid;

  const ps5 = { 'user-agent': 'GameVault-PS5' };
  await app.inject({ url: '/api/v1/games', headers: { 'user-agent': 'Mozilla/5.0' }, remoteAddress: '192.168.0.20' });
  // two connections, two halves of the file
  const half = 1.5 * 1024 * 1024;
  const [a, b] = await Promise.all([
    app.inject({ url: `/api/v1/games/${id}/files/eboot.bin`, headers: { ...ps5, range: `bytes=0-${half - 1}` }, remoteAddress: '192.168.0.50' }),
    app.inject({ url: `/api/v1/games/${id}/files/eboot.bin`, headers: { ...ps5, range: `bytes=${half}-` }, remoteAddress: '192.168.0.50' })
  ]);
  assert.equal(a.statusCode, 206);
  assert.equal(b.statusCode, 206);

  const act = (await app.inject({ url: '/api/v1/activity', remoteAddress: '192.168.0.20' })).json();
  const ps = act.clients.find((c) => c.ip === '192.168.0.50');
  assert.equal(ps.kind, 'PS5');
  assert.equal(act.clients.find((c) => c.ip === '192.168.0.20').kind, 'Web browser');
  assert.equal(act.downloads.length, 1, 'both connections are one download');
  const d = act.downloads[0];
  assert.equal(d.title, 'Astro Bot');
  assert.equal(d.sent, 3 * 1024 * 1024);
  assert.equal(d.client.ip, '192.168.0.50');
  assert.ok(d.speed > 0);
  assert.equal(ps.downloading, 1);

  // Behind Docker's gateway: the PS5 says its own address; a browser is kept apart and marked hidden
  const gw = '172.21.0.1';
  await app.inject({ url: '/api/v1/games', headers: { 'user-agent': 'GameVault-PS5', 'x-gamevault-device': '192.168.0.77' }, remoteAddress: gw });
  await app.inject({ url: '/api/v1/games', headers: { 'user-agent': 'Mozilla/5.0' }, remoteAddress: gw });
  const behind = (await app.inject({ url: '/api/v1/activity', remoteAddress: gw })).json().clients;
  const told = behind.find((c) => c.ip === '192.168.0.77');
  assert.ok(told && told.kind === 'PS5' && !told.hidden);
  const browser = behind.find((c) => c.ip === gw);
  assert.ok(browser && browser.hidden && browser.kind === 'Web browser');
  await app.close();
});
