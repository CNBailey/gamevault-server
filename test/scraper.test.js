// IGDB age ratings: which board is shown, from the old and new IGDB fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.GV_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-scraper-'));
test('age rating: PEGI first, then ESRB; old and new IGDB fields', async () => {
  const { ageRating } = await import('../server/scraper.js');
  assert.equal(ageRating([
    { organization: { name: 'ESRB' }, rating_category: { rating: 'M' } },
    { organization: { name: 'PEGI' }, rating_category: { rating: 'PEGI 16' } }
  ]), 'PEGI 16');
  assert.equal(ageRating([{ category: 1, rating: 9 }]), 'ESRB E10+');
  assert.equal(ageRating([{ category: 2, rating: 5 }]), 'PEGI 18');
  assert.equal(ageRating([{ organization: { name: 'PEGI' }, rating_category: { rating: 'Twelve' } }]), 'PEGI 12');
  assert.equal(ageRating([{ organization: { name: 'CERO' }, rating_category: { rating: 'D' } }]), 'CERO D');
  assert.equal(ageRating([]), null);
  assert.equal(ageRating(undefined), null);
});
