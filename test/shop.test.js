import test from 'node:test';
import assert from 'node:assert/strict';
import { openShop } from '../server/db.js';
import { matchProducts } from '../server/match.js';

const who = { name: 'Тест', phone: '+998901234567', address: 'Ташкент, Навои 1', source: 'web' };

test('заказ считает сумму по базе и списывает остаток', () => {
  const s = openShop();
  const o = s.createOrder({ items: [{ slug: 'air-max-1', size: 44, price: 1 }], ...who });
  assert.equal(o.total, 1890000);
  assert.equal(s.get('air-max-1').stock[44], 0);
  assert.throws(() => s.createOrder({ items: [{ slug: 'air-max-1', size: 44 }], ...who }), /закончился/);
});
test('ошибка в одной позиции откатывает весь заказ', () => {
  const s = openShop();
  assert.throws(() => s.createOrder({ items: [{ slug: 'air-max-1', size: 42 }, { slug: 'kyrie-7', size: 36 }], ...who }));
  assert.equal(s.get('air-max-1').stock[42], 3);
});
test('одна и та же пара двумя строками не уходит в минус', () => {
  const s = openShop();
  assert.throws(() => s.createOrder({ items: [{ slug: 'air-max-1', size: 44 }, { slug: 'air-max-1', size: 44 }], ...who }));
  assert.equal(s.get('air-max-1').stock[44], 1);
});
test('отмена возвращает остаток ровно один раз', () => {
  const s = openShop();
  const o = s.createOrder({ items: [{ slug: 'air-max-1', size: 44 }], ...who });
  assert.equal(s.setStatus(o.code, 'cancelled').status, 'cancelled');
  assert.equal(s.setStatus(o.code, 'cancelled'), null);
  assert.equal(s.setStatus(o.code, 'shipped'), null);
  assert.equal(s.get('air-max-1').stock[44], 1);
});
test('чужой заказ нельзя перепривязать', () => {
  const s = openShop();
  const o = s.createOrder({ items: [{ slug: 'air-max-1', size: 42 }], ...who });
  assert.equal(s.claimOrder(o.code, 1).tgUser, 1);
  assert.equal(s.claimOrder(o.code, 2), null);
});
test('товар виден только после проверки, модерация одноразовая', () => {
  const s = openShop();
  const p = s.register({ name: 'Nike Dunk', category: 'city', price: 900000, sizes: [41], image: '/uploads/x.jpg' });
  assert.equal(s.get(p.slug), undefined);
  assert.equal(s.moderate(p.id, true).status, 'published');
  assert.equal(s.moderate(p.id, false), null);
  assert.ok(s.get(p.slug));
});
test('подбор учитывает назначение, размер и бюджет', () => {
  const l = openShop().list();
  assert.equal(matchProducts(l, { purpose: 'basketball', size: 43 })[0].product.slug, 'kyrie-7');
  assert.equal(matchProducts(l, { purpose: 'run', size: 45 })[0].product.slug, 'free-rn-olive');
  assert.equal(matchProducts(l, { purpose: 'city', size: 37 })[0].product.slug, 'af1-shadow');
});
