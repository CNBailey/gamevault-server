// "Update now": asks the updater (Watchtower's HTTP API) and reports what happened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SHA_OLD = 'a'.repeat(40);
const SHA_NEW = 'b'.repeat(40);
let updaterAnswer = 200;
const seen = [];
const fake = http.createServer((req, res) => {
  seen.push({ url: req.url, auth: req.headers.authorization, method: req.method });
  if (req.url.startsWith('/repos/')) {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ workflow_runs: [{ head_sha: SHA_NEW, updated_at: '2026-11-30T14:37:16Z' }] }));
  }
  // like the current updater: only POST
  res.statusCode = req.method !== 'POST' ? 405 : updaterAnswer;
  res.end();
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${fake.address().port}`;
process.env.GV_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-upd-'));
process.env.GV_UPDATER_URL = base;
process.env.GV_UPDATER_TOKEN = 'secret';
process.env.GV_GITHUB_API = base;
process.env.GV_VERSION = `main-${SHA_OLD}`;

const wait = async (fn) => { for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); };

test('reports a newer build and asks the updater with the token', async () => {
  const { default: Fastify } = await import('fastify');
  const { default: api } = await import('../server/routes/api.js');
  const app = Fastify();
  await app.register(api, { prefix: '/api/v1' });

  let s = (await app.inject('/api/v1/server/update')).json();
  assert.equal(s.configured, true);
  assert.equal(s.runningSha, SHA_OLD);
  assert.equal(s.latestSha, SHA_NEW);
  assert.equal(s.newer, true);

  const r = await app.inject({ method: 'POST', url: '/api/v1/server/update' });
  assert.equal(r.statusCode, 202);
  const call = await wait(() => seen.find((x) => x.url.startsWith('/v1/update')));
  assert.equal(call.auth, 'Bearer secret');
  assert.equal(call.method, 'POST');
  assert.match(call.url, /image=ghcr\.io%2Fcnbailey%2Fgamevault-server/);
  // Still running once the updater answered: nothing newer was found.
  s = await wait(async () => { const j = (await app.inject('/api/v1/server/update')).json(); return j.state !== 'updating' && j; });
  assert.equal(s.state, 'current');

  updaterAnswer = 401;
  await app.inject({ method: 'POST', url: '/api/v1/server/update' });
  s = await wait(async () => { const j = (await app.inject('/api/v1/server/update')).json(); return j.state !== 'updating' && j; });
  assert.equal(s.state, 'error');
  assert.match(s.message, /don't match/);
  await app.close();
  fake.close();
});
