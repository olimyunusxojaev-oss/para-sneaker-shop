import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openShop } from '../server/db.js';
import { createAgent } from '../server/agent.js';
import { createApp } from '../server/app.js';

let base, server, shop, dir;
const seen = [];
before(async () => {
  shop = openShop(); dir = mkdtempSync(path.join(tmpdir(), 'para-'));
  const app = createApp({ shop, agent: createAgent({ shop }), uploads: dir, limits: { orders: 100, register: 100, chat: 100 },
    notify: { order: (o) => { seen.push(o.code); throw new Error('telegram недоступен'); }, product: (p) => seen.push(p.id) } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const order = { items: [{ slug: 'kyrie-7', size: 43 }], name: 'Али', phone: '+998 90 123-45-67', address: 'Ташкент, Чиланзар 5' };
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]).toString('base64');

test('каталог не раскрывает данные продавца', async () => {
  const d = await (await fetch(`${base}/api/shop`)).json();
  assert.equal(d.products.length, 7);
  assert.ok(!('seller' in d.products[0]) && !('sellerTg' in d.products[0]));
  for (const p of d.products) assert.equal((await fetch(base + p.image)).status, 200, p.image);
});
test('заказ проходит, даже если уведомление упало', async () => {
  const r = await post('/api/orders', order);
  assert.equal(r.status, 201);
  const o = await r.json();
  assert.ok(seen.includes(o.code));
  assert.equal(shop.order(o.code).phone, '+998901234567');
});
test('ошибки заказа понятны и указывают поле', async () => {
  const r = await post('/api/orders', { ...order, phone: '123' });
  assert.equal(r.status, 400); assert.equal((await r.json()).field, 'phone');
  assert.equal((await post('/api/orders', { ...order, items: [{ slug: 'kyrie-7', size: 36 }] })).status, 409);
  assert.equal((await post('/api/orders', { ...order, items: [{ slug: 'kyrie-7', size: 43, qty: -1 }] })).status, 400);
});
test('регистрация сохраняет фото и ждёт проверки', async () => {
  const good = { name: 'Nike Dunk Low', category: 'city', price: 1200000, sizes: [41, 41, 42], contact: '@ali', photo: `data:image/jpeg;base64,${JPG}` };
  const r = await post('/api/register', good);
  assert.equal(r.status, 201); assert.equal((await r.json()).status, 'pending');
  assert.equal(readdirSync(dir).length, 1);
  assert.equal(shop.list().length, 7);
  assert.equal((await post('/api/register', { ...good, photo: Buffer.from('<svg onload=alert(1)>').toString('base64') })).status, 400);
});
test('чат без ключа отвечает по каталогу и показывает товар', async () => {
  const r = await post('/api/chat', { session: 'a'.repeat(20), text: 'нужны кроссовки для баскетбола 43 размер' });
  const ev = (await r.text()).trim().split('\n').map(JSON.parse);
  assert.deepEqual(ev.find((e) => e.a).a, { type: 'show_product', slug: 'kyrie-7' });
  assert.match(ev.map((e) => e.t ?? '').join(''), /Kyrie 7/);
  assert.equal((await post('/api/chat', { session: 'x', text: 'привет' })).status, 400);
});
