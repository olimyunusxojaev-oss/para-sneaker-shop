import test from 'node:test';
import assert from 'node:assert/strict';
import { openShop } from '../server/db.js';
import { createAgent, buildTools } from '../server/agent.js';

const quiet = { warn() {}, error() {} };
/** script: по одному шагу на запрос, шаг = список кусков потока или ошибка. */
function fakeClient(script) {
  const requests = [];
  return { requests, models: { async generateContentStream(req) {
    requests.push(structuredClone({ ...req, config: undefined }));
    const step = script.shift();
    if (step instanceof Error) throw step;
    return (async function* () { yield* step; })();
  } } };
}
const chunk = (parts, finishReason) => ({ candidates: [{ content: { role: 'model', parts }, finishReason }] });
const use = (id, name, args, extra = {}) => ({ functionCall: { id, name, args }, ...extra });
const run = async (agent, text, id = 's') => { let out = ''; const acts = []; await agent.reply(id, text, { onText: (t) => { out += t; }, onAction: (a) => acts.push(a) }); return { out, acts }; };

test('агент вызывает инструменты, история только дописывается', async () => {
  const signed = use('1', 'search_products', { category: 'basketball' }, { thoughtSignature: 'sig' });
  const client = fakeClient([
    [chunk([signed]), chunk([use('2', 'show_product', { slug: 'kyrie-7' })]), chunk([{ text: '' }], 'STOP')],
    [chunk([{ text: 'Вот ' }]), chunk([{ text: 'Kyrie 7.' }], 'STOP')],
    [chunk([{ text: 'Да, есть 43.' }], 'STOP')],
  ]);
  const agent = createAgent({ shop: openShop(), client, log: quiet });
  const a = await run(agent, 'баскетбол');
  assert.equal(a.out, 'Вот Kyrie 7.');
  assert.deepEqual(a.acts, [{ type: 'show_product', slug: 'kyrie-7' }]);
  await run(agent, '43 есть?');
  const [r1, r2, r3] = client.requests;
  const answers = r2.contents.at(-1).parts;
  assert.deepEqual(answers.map((p) => p.functionResponse.id), ['1', '2'], 'оба результата в одном сообщении, со своими id');
  assert.deepEqual(r2.contents.slice(0, r1.contents.length), r1.contents);
  assert.deepEqual(r3.contents.slice(0, r2.contents.length), r2.contents);
  assert.deepEqual(r3.contents[1].parts[0], signed, 'подпись Gemini сохранена');
});
test('выдуманный товар и чужой размер не попадают в корзину', async () => {
  const client = fakeClient([
    [chunk([use('1', 'add_to_cart', { slug: 'yeezy', size: 42 }), use('2', 'add_to_cart', { slug: 'kyrie-7', size: 36 }), use('3', 'add_to_cart', { slug: 'kyrie-7' })], 'STOP')],
    [chunk([{ text: 'Нет размера.' }], 'STOP')],
  ]);
  const { acts } = await run(createAgent({ shop: openShop(), client, log: quiet }), 'беру');
  assert.equal(acts.length, 0);
  assert.ok(client.requests[1].contents.at(-1).parts.every((p) => p.functionResponse.response.error));
});
test('сбой API: ответ по каталогу, испорченный ход не остаётся в истории', async () => {
  const client = fakeClient([new Error('сеть'), [chunk([{ text: 'ок' }], 'STOP')]]);
  const agent = createAgent({ shop: openShop(), client, log: quiet });
  assert.match((await run(agent, 'для бега 42')).out, /Free RN/);
  await run(agent, 'ещё');
  assert.equal(client.requests[1].contents.length, 1);
});
test('отказ и оборванный ответ не запускают инструменты', async () => {
  const bad = (f) => createAgent({ shop: openShop(), client: fakeClient([[chunk([use('1', 'open_registration', {})], f)]]), log: quiet });
  const r = await run(bad('SAFETY'), 'x');
  assert.equal(r.acts.length, 0); assert.match(r.out, /не помогу/);
  assert.equal((await run(bad('MAX_TOKENS'), 'x')).acts.length, 0);
  assert.equal((await run(bad('MALFORMED_FUNCTION_CALL'), 'x')).acts.length, 0);
});
test('запасной режим подхватывает разговор и кладёт пару в корзину', async () => {
  const client = fakeClient([[chunk([use('1', 'show_product', { slug: 'kyrie-7' })], 'STOP')], [chunk([{ text: 'Вот Kyrie 7.' }], 'STOP')], new Error('429'), new Error('429')]);
  const agent = createAgent({ shop: openShop(), client, log: quiet });
  await run(agent, 'баскетбол');
  const ask = await run(agent, 'беру');
  assert.match(ask.out, /Какой размер/); assert.equal(ask.acts.length, 0);
  assert.deepEqual((await run(agent, 'клади 43')).acts, [{ type: 'add_to_cart', slug: 'kyrie-7', size: 43 }]);
});
test('статус заказа не раскрывает личные данные', () => {
  const shop = openShop();
  const o = shop.createOrder({ items: [{ slug: 'kyrie-7', size: 43 }], name: 'Секрет', phone: '+998901112233', address: 'Тайный адрес', source: 'web' });
  const s = JSON.stringify(buildTools(shop).get('order_status').run({ code: o.code }));
  assert.ok(!/Секрет|99890|Тайный/.test(s)); assert.match(s, /Принят/);
});
