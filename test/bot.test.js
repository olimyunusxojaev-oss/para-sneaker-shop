import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { openShop } from '../server/db.js';
import { createAgent } from '../server/agent.js';
import { createBot } from '../bot/bot.js';

const ADMIN = 900;
function setup(opts = {}) {
  const shop = openShop();
  const uploads = mkdtempSync(path.join(tmpdir(), 'para-bot-'));
  const { bot, notify } = createBot({ token: '1:test', shop, agent: createAgent({ shop }), admins: [ADMIN], siteUrl: 'http://x', uploads, publicDir: path.resolve('public'),
    botConfig: { botInfo: { id: 1, is_bot: true, first_name: 'Пара', username: 'para_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } }, ...opts });
  const calls = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, ...payload });
    if (method === 'getFile') return { ok: true, result: { file_id: 'f', file_path: 'photos/1.jpg' } };
    return { ok: true, result: method === 'sendPhoto' ? { message_id: 1, photo: [{ file_id: 'F' }] } : { message_id: 1 } };
  });
  let n = 1;
  const from = (id) => ({ id, is_bot: false, first_name: 'Али', username: `u${id}` });
  const chat = (id) => ({ id, type: 'private', first_name: 'Али' });
  const msg = (id, extra) => bot.handleUpdate({ update_id: n++, message: { message_id: n, date: 0, chat: chat(id), from: from(id), ...extra } });
  return { shop, bot, notify, calls,
    text: (t, id = 5) => msg(id, { text: t, ...(t.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: t.split(' ')[0].length }] } : {}) }),
    msg, tap: (data, id = 5) => bot.handleUpdate({ update_id: n++, callback_query: { id: String(n), from: from(id), chat_instance: '1', data, message: { message_id: 1, date: 1, chat: chat(id), text: 'x' } } }),
    last: () => calls.filter((c) => c.method.startsWith('send')).at(-1) };
}

test('покупка от карточки до статуса «Доставлен»', async () => {
  const t = setup();
  await t.text('/start p_kyrie-7');
  assert.equal(t.last().method, 'sendPhoto');
  await t.tap('buy:kyrie-7'); await t.tap('size:kyrie-7:43');
  await t.text('Али'); await t.text('абв');
  assert.match(t.last().text, /телефон/i);
  await t.msg(5, { contact: { phone_number: '998901234567', first_name: 'Али' } });
  await t.text('Ташкент, Чиланзар 5');
  assert.match(t.last().text, /Проверьте заказ/);
  await t.tap('pay:cash'); await t.tap('pay:cash');
  const [o, extra] = t.shop.ordersOf(5);
  assert.equal(extra, undefined, 'двойное нажатие не создаёт второй заказ');
  assert.equal(o.total, 2150000);
  assert.ok(t.calls.some((c) => c.chat_id === ADMIN && /Новый заказ/.test(c.text)));
  await t.tap(`st:${o.code}:done`, 5);
  assert.equal(t.shop.order(o.code).status, 'new', 'покупатель не меняет статус');
  await t.tap(`st:${o.code}:done`, ADMIN);
  assert.equal(t.shop.order(o.code).status, 'done');
  assert.ok(t.calls.some((c) => c.chat_id === 5 && /доставлен/.test(c.text ?? '')));
});
test('регистрация товара: фото, проверка, публикация', async (ctx) => {
  const t = setup();
  ctx.mock.method(globalThis, 'fetch', async () => new Response(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(30)])));
  await t.text('/sell'); await t.text('Nike <b>Dunk</b>'); await t.tap('sell:cat:city');
  await t.text('41, абв'); assert.match(t.last().text, /целые размеры/);
  await t.text('42, 41'); await t.text('1 200 000 сум'); await t.text('-');
  await t.msg(5, { photo: [{ file_id: 'a', file_unique_id: 'a', width: 1, height: 1 }] });
  assert.match(t.last().caption, /&lt;b&gt;Dunk/);
  await t.tap('sell:ok');
  const [p] = t.shop.pending();
  assert.equal(p.price, 1200000); assert.deepEqual(Object.keys(p.stock), ['41', '42']);
  await t.tap(`mod:${p.id}:1`, 5); assert.equal(t.shop.pending().length, 1, 'посторонний не публикует');
  await t.tap(`mod:${p.id}:1`, ADMIN);
  assert.equal(t.shop.list().length, 8);
  assert.ok(t.calls.some((c) => c.chat_id === 5 && /опубликована/.test(c.text ?? '')));
});
test('подбор кнопками и вопрос текстом', async () => {
  const t = setup();
  await t.text('🎯 Подобрать пару'); await t.tap('m:p:run'); await t.tap('m:s:45'); await t.tap('m:b:0');
  assert.match(t.last().caption, /Flyknit 2018/);
  await t.text('есть что-то в зал, 41 размер?');
  assert.match(t.last().caption, /SuperRep/);
});
test('заказ с сайта привязывается, чужой нет', async () => {
  const t = setup();
  const o = t.shop.createOrder({ items: [{ slug: 'kyrie-7', size: 43 }], name: 'А', phone: '+998901112233', address: 'Ташкент', source: 'web' });
  await t.text(`/start o_${o.code}`, 5); assert.equal(t.shop.order(o.code).tgUser, 5);
  await t.text(`/start o_${o.code}`, 6); assert.match(t.last().text, /уже привязан/);
});
test('оплата картой: счёт, проверка, статус', async () => {
  const t = setup({ paymentToken: 'TEST' });
  await t.tap('size:kyrie-7:43'); await t.text('Али'); await t.text('+998901234567'); await t.text('Ташкент, 5'); await t.tap('pay:card');
  const inv = t.calls.find((c) => c.method === 'sendInvoice');
  assert.equal(inv.prices[0].amount, 215000000);
  await t.bot.handleUpdate({ update_id: 999, pre_checkout_query: { id: 'q', from: { id: 5, is_bot: false, first_name: 'А' }, currency: 'UZS', total_amount: 215000000, invoice_payload: inv.payload } });
  assert.equal(t.calls.at(-1).ok, true);
  await t.msg(5, { successful_payment: { currency: 'UZS', total_amount: 215000000, invoice_payload: inv.payload, telegram_payment_charge_id: '1', provider_payment_charge_id: '1' } });
  assert.equal(t.shop.order(inv.payload).status, 'paid');
});
