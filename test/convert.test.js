// End-to-end test of the conversion service with the real PS5 Dump Forge.
// Runs when GV_FORGE_BIN points at the ps5-dump-forge CLI (CI downloads it); skipped otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const forge = process.env.GV_FORGE_BIN;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-conv-'));
process.env.GV_DATA_DIR = path.join(root, 'data');
process.env.GV_INCOMING = path.join(root, 'games', '_incoming');

test('converts a PS5 folder dump and renames a PS4 pkg', { skip: !forge && 'GV_FORGE_BIN not set', timeout: 120000 }, async () => {
  const { db, setSetting } = await import('../server/db.js');
  const conv = await import('../server/convert/service.js');
  const { buildPkg } = await import('./make-fixtures.js');
  const games = path.join(root, 'games');
  for (const p of ['PS5', 'PS4']) {
    fs.mkdirSync(path.join(games, p), { recursive: true });
    db.prepare('INSERT INTO libraries (path, platform) VALUES (?, ?)').run(path.join(games, p), p);
  }
  setSetting('conversion_settle_seconds', '10');
  await conv.startConversionService();
  assert.equal((await conv.checkForge()).available, true);
  await conv.setEnabled(true);

  const dump = path.join(process.env.GV_INCOMING, 'PS5', 'My Game');
  fs.mkdirSync(path.join(dump, 'sce_sys'), { recursive: true });
  fs.writeFileSync(path.join(dump, 'sce_sys', 'param.json'), JSON.stringify({
    titleId: 'PPSA05555', contentId: 'EP9000-PPSA05555_00-TESTGAME00000000', contentVersion: '01.001.000',
    requiredSystemSoftwareVersion: '0x0400000000000000', sdkVersion: '0x0400000000000000',
    localizedParameters: { defaultLanguage: 'en-US', 'en-US': { titleName: 'My Game™: Remastered' } }
  }));
  fs.writeFileSync(path.join(dump, 'eboot.bin'), Buffer.alloc(300000, 3));
  fs.writeFileSync(path.join(process.env.GV_INCOMING, 'PS4', 'x.pkg'), buildPkg({ title: 'Far Cry® 5', titleId: 'CUSA05848', version: '01.00', padMb: 0 }));

  await conv.poll();                      // seen
  await new Promise((r) => setTimeout(r, 10500));
  await conv.poll();                      // settled -> queued and started
  await conv.drain('PS4');
  await conv.drain('PS5');

  const rows = db.prepare('SELECT platform, status, message, output FROM conversions ORDER BY id').all();
  assert.deepEqual(rows.map((r) => [r.platform, r.status, r.message]), [['PS5', 'done', null], ['PS4', 'done', null]]);
  assert.ok(fs.existsSync(path.join(games, 'PS5', 'PPSA05555-My Game Remastered (v01.001.000).exfat')));
  assert.ok(fs.existsSync(path.join(games, 'PS4', 'CUSA05848-Far Cry 5 (v01.00).pkg')));
  assert.ok(fs.existsSync(path.join(process.env.GV_INCOMING, '_done', 'My Game')));
  await conv.stopConversionService();
});

// .iso: unpacked with 7-Zip, then the game inside is converted (a folder) or moved in (an .exfat);
// an .iso without a game fails and stays where it is.
test('unpacks an .iso before converting what it holds', { skip: (!forge && 'GV_FORGE_BIN not set') || (!hasTools() && 'xorriso or 7-Zip missing'), timeout: 180000 }, async () => {
  const { execFileSync } = await import('node:child_process');
  const { db } = await import('../server/db.js');
  const conv = await import('../server/convert/service.js');
  const { ps5Exfat, buildPkg } = await import('./make-fixtures.js');
  const games = path.join(root, 'games');
  const incoming = path.join(process.env.GV_INCOMING, 'PS5');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-iso-'));
  const iso = (name, build) => {
    const dir = path.join(stage, name);
    fs.mkdirSync(dir, { recursive: true });
    build(dir);
    execFileSync('xorriso', ['-as', 'mkisofs', '-quiet', '-R', '-J', '-o', path.join(incoming, `${name}.iso`), dir], { stdio: 'ignore' });
  };
  // 1: a game folder inside a subfolder of the .iso
  iso('Folder Game', (dir) => {
    const game = path.join(dir, 'PPSA06666-app', 'sce_sys');
    fs.mkdirSync(game, { recursive: true });
    fs.writeFileSync(path.join(game, 'param.json'), JSON.stringify({
      titleId: 'PPSA06666', contentId: 'EP9000-PPSA06666_00-ISOGAME000000000', contentVersion: '01.002.000',
      requiredSystemSoftwareVersion: '0x0400000000000000', sdkVersion: '0x0400000000000000',
      localizedParameters: { defaultLanguage: 'en-US', 'en-US': { titleName: 'Iso Game' } }
    }));
    fs.writeFileSync(path.join(dir, 'PPSA06666-app', 'eboot.bin'), Buffer.alloc(200000, 5));
  });
  // 2: an .exfat inside the .iso
  iso('Image Game', (dir) => { ps5Exfat(path.join(dir, 'game.exfat'), { title: 'Image Game', titleId: 'PPSA07777', version: '01.000.000' }); });
  // 3: a PS4 package, in the wrong folder
  iso('Ps4 Inside', (dir) => { fs.writeFileSync(path.join(dir, 'game.pkg'), buildPkg({ title: 'Old Game', titleId: 'CUSA01111', padMb: 0 })); });
  fs.writeFileSync(path.join(incoming, 'Wrong Folder.pkg'), buildPkg({ title: 'Old Game', titleId: 'CUSA01111', padMb: 0 }));
  // 4: nothing to convert
  iso('Not A Game', (dir) => { fs.writeFileSync(path.join(dir, 'readme.txt'), 'hello'); });

  const before = db.prepare('SELECT COUNT(*) AS n FROM conversions').get().n;
  await conv.startConversionService();
  await conv.setEnabled(true);
  await conv.poll();
  await new Promise((r) => setTimeout(r, 10500));
  await conv.poll();
  await conv.drain('PS5');
  const rows = db.prepare('SELECT source_name, status, message FROM conversions WHERE id > (SELECT MIN(id) FROM conversions) + ? - 1 ORDER BY source_name').all(before);
  const by = Object.fromEntries(rows.map((r) => [r.source_name, r]));
  assert.equal(by['Folder Game.iso']?.status, 'done', JSON.stringify(rows));
  assert.equal(by['Image Game.iso']?.status, 'done', JSON.stringify(rows));
  assert.equal(by['Not A Game.iso']?.status, 'failed');
  assert.match(by['Not A Game.iso'].message, /No PS5 game was found/);
  assert.match(by['Ps4 Inside.iso']?.message || '', /holds a PS4 package/);
  assert.match(by['Wrong Folder.pkg']?.message || '', /This is a PS4 package/);
  assert.ok(fs.existsSync(path.join(games, 'PS5', 'PPSA06666-Iso Game (v01.002.000).exfat')));
  assert.ok(fs.existsSync(path.join(games, 'PS5', 'PPSA07777-Image Game (v01.000.000).exfat')));
  assert.ok(fs.existsSync(path.join(process.env.GV_INCOMING, '_done', 'Folder Game.iso')));
  assert.ok(fs.existsSync(path.join(process.env.GV_INCOMING, '_done', 'Image Game.iso')));
  assert.ok(fs.existsSync(path.join(incoming, 'Not A Game.iso')), 'a failed .iso stays in the incoming folder');
  assert.deepEqual(fs.readdirSync(path.join(process.env.GV_INCOMING, '_work')), [], 'unpacked files are cleaned up');
  await conv.stopConversionService();
});

function hasTools() {
  const on = (name) => (process.env.PATH || '').split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, name)));
  return on('xorriso') && (on('7zz') || on('7z'));
}

