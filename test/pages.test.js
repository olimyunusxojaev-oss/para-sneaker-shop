import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../scripts/pages.js';

test('сборка для GitHub Pages работает без сервера и из подпапки', async (t) => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'para-')), 'dist');
  t.after(() => rmSync(path.dirname(out), { recursive: true, force: true }));
  build(out);
  const files = readdirSync(out, { recursive: true }).map(String).filter((f) => /\.(js|html|css|json)$/.test(f) && !f.startsWith('vendor'));
  for (const f of files) {
    const s = readFileSync(path.join(out, f), 'utf8');
    if (!/shared/.test(f)) assert.ok(!/(?:href|src)="\/|url\(\/|['"`]\/(?:api|img|js|css)\//.test(s), `абсолютный путь в ${f}`);
    assert.ok(!/from 'node:|process\.env/.test(s), `серверный код в ${f}`);
  }
  const html = readFileSync(path.join(out, 'index.html'), 'utf8');
  for (const [, url] of html.matchAll(/(?:href|src)="([a-z][\w./-]*\.\w+)"/g)) assert.ok(existsSync(path.join(out, url)), url);
  const shop = JSON.parse(readFileSync(path.join(out, 'shop.json'), 'utf8'));
  assert.equal(shop.products.length, 7);
  for (const p of shop.products) assert.ok(existsSync(path.join(out, p.image)) && !('seller' in p));

  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(shop)));
  const api = await import(pathToFileURL(path.join(out, 'js/api.js')));
  await api.loadShop();
  assert.equal((await api.match({ purpose: 'basketball', size: 43 })).matches[0].slug, 'kyrie-7');
  const said = []; for await (const e of api.chat('s', 'для зала, 41')) said.push(e);
  assert.equal(said[0].a.slug, 'superrep-go');
  const buy = []; for await (const e of api.chat('s', 'беру')) buy.push(e);
  assert.deepEqual(buy[0].a, { type: 'add_to_cart', slug: 'superrep-go', size: 41 });
});
