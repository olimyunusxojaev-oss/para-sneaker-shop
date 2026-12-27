import { ApiError, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { CATEGORIES } from './catalog.js';
import { ORDER_STATUS, money, sizesOf } from './db.js';
import { matchProducts } from './match.js';
import { fallbackReply } from './fallback.js';

const SYSTEM = `Ты Макс, AI-консультант магазина кроссовок «Пара». Общаешься в чате на сайте и в Telegram.

Твоя работа: помочь выбрать пару и довести до покупки, а продавцу помочь зарегистрировать товар.

Как отвечать:
- На языке собеседника (русский, узбекский, английский). Коротко: одно-три предложения, обычный текст без Markdown.
- Модели, цены, размеры и остатки бери только из инструментов. Если чего-то там нет, так и скажи.
- Когда не хватает данных для подбора, задай один уточняющий вопрос: для чего пара, какой размер, какой бюджет.
- Советуя модель, вызови show_product, чтобы человек увидел её на экране. Не больше двух моделей за ответ.
- Назвать размер или бюджет ещё не значит согласиться на покупку. Сначала покажи пару и спроси, положить ли её в корзину. Вызывай add_to_cart только после явного согласия: «да», «беру», «клади», «добавь». Сам заказ человек подтверждает в корзине.
- Если пара уже в корзине, второй раз не добавляй.
- Если хотят продать или зарегистрировать товар, вызови open_registration.
- Статус заказа узнавай через order_status по коду вида P123456ABCD.

Условия магазина: доставка по Ташкенту 1-2 дня, по Узбекистану 3-5 дней, бесплатно. Примерка при получении. Оплата при получении, в Telegram-боте возможна оплата картой, если магазин её подключил. Обмен и возврат неношеной пары в течение 10 дней.

Скидок и сроков сверх этого не обещай. Магазин независимый и не представляет компанию Nike. Если вопрос не про обувь и не про магазин, мягко верни разговор к делу. Если спросят, человек ли ты, скажи, что ты AI.`;

const brief = (p) => ({
  slug: p.slug, name: p.name, category: CATEGORIES[p.category], price: money(p.price),
  old_price: p.oldPrice ? money(p.oldPrice) : null, sizes_in_stock: sizesOf(p), description: p.description,
});

const jsonSchema = (schema) => { const { $schema, ...rest } = z.toJSONSchema(schema); return rest; };

/** Инструменты агента. actions уходят в интерфейс: показать товар, положить в корзину, открыть форму. */
export function buildTools(shop) {
  const def = (name, description, schema, run) => ({
    schema, run,
    spec: { name, description, parametersJsonSchema: jsonSchema(schema) },
  });
  const need = (slug) => {
    const p = shop.get(slug);
    if (!p) throw new Error(`Товара ${slug} нет. Сначала вызови search_products.`);
    return p;
  };
  const tools = [
    def('search_products', 'Найти товары в наличии. Без фильтров вернёт весь каталог.',
      z.object({
        category: z.enum(Object.keys(CATEGORIES)).optional().describe('city город, run бег, gym зал, basketball баскетбол'),
        size: z.number().optional().describe('Размер EU'),
        max_price: z.number().optional().describe('Бюджет в сумах'),
      }),
      ({ category, size, max_price }) => matchProducts(shop.list(), { purpose: category, size, budget: max_price })
        .filter((m) => m.hasSize && m.fits && m.purposeMatch).slice(0, 12).map((m) => brief(m.product))),
    def('show_product', 'Показать товар на экране покупателя.', z.object({ slug: z.string() }),
      ({ slug }, emit) => { const p = need(slug); emit({ type: 'show_product', slug: p.slug }); return { shown: p.name }; }),
    def('add_to_cart', 'Положить пару в корзину покупателя. Только если в последнем сообщении он прямо согласился на покупку этой пары.', z.object({ slug: z.string(), size: z.number() }),
      ({ slug, size }, emit) => {
        const p = need(slug);
        if (!sizesOf(p).includes(size)) throw new Error(`Размера ${size} нет. В наличии: ${sizesOf(p).join(', ')}`);
        emit({ type: 'add_to_cart', slug: p.slug, size });
        return { added: p.name, size };
      }),
    def('open_registration', 'Открыть форму регистрации товара для продавца.', z.object({}),
      (_, emit) => { emit({ type: 'open_registration' }); return { opened: true }; }),
    def('order_status', 'Узнать статус заказа по коду.', z.object({ code: z.string() }),
      ({ code }) => {
        const o = shop.order(code);
        // Имя, телефон и адрес в чат не отдаём: код мог попасть к другому человеку.
        return o ? { status: ORDER_STATUS[o.status], items: o.items.map((i) => `${i.name}, ${i.size}`), total: money(o.total) }
          : { error: 'Заказ с таким кодом не найден' };
      }),
  ];
  return new Map(tools.map((t) => [t.spec.name, t]));
}

const MAX_TURNS = 40;
const MAX_STEPS = 6;
const TTL = 60 * 60 * 1000;
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const BLOCKED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'LANGUAGE', 'MODEL_ARMOR']);

export function createAgent({ shop, client, model = DEFAULT_MODEL, log = console } = {}) {
  const live = Boolean(client);
  const tools = buildTools(shop);
  const config = {
    systemInstruction: SYSTEM,
    tools: [{ functionDeclarations: [...tools.values()].map((t) => t.spec) }],
    maxOutputTokens: 4000,
    // Чату хватает короткого размышления. Модели 2.x этого параметра не знают.
    ...(/^gemini-2/.test(model) ? {} : { thinkingConfig: { thinkingLevel: 'LOW' } }),
  };
  const sessions = new Map();

  function session(id) {
    const now = Date.now();
    for (const [k, s] of sessions) if (!s.busy && now - s.at > TTL) sessions.delete(k);
    let s = sessions.get(id);
    if (!s || s.turns >= MAX_TURNS) { s = { messages: [], turns: 0, at: now, busy: false }; sessions.set(id, s); }
    s.at = now;
    return s;
  }

  async function runTool(call, emit) {
    const tool = tools.get(call.name);
    const answer = (response) => ({ functionResponse: { ...(call.id && { id: call.id }), name: call.name, response } });
    if (!tool) return answer({ error: 'Неизвестный инструмент' });
    const parsed = tool.schema.safeParse(call.args ?? {});
    if (!parsed.success) return answer({ error: `Неверные параметры: ${parsed.error.issues[0].message}` });
    try { return answer({ result: await tool.run(parsed.data, emit) }); } catch (e) { return answer({ error: e.message }); }
  }

  /** Один запрос к модели. Части ответа храним как пришли: в них подписи, без которых API не примет историю. */
  async function ask(contents, say) {
    const parts = [];
    let finish = null;
    const stream = await client.models.generateContentStream({ model, contents, config: { ...config, abortSignal: AbortSignal.timeout(60_000) } });
    for await (const chunk of stream) {
      if (chunk.promptFeedback?.blockReason) finish = 'SAFETY';
      const c = chunk.candidates?.[0];
      if (c?.finishReason) finish = c.finishReason;
      for (const part of c?.content?.parts ?? []) {
        if (part.text === '' && !part.thoughtSignature) continue;
        parts.push(part);
        if (part.text && !part.thought) say(part.text);
      }
    }
    return { parts, finish };
  }

  /** onText получает текст по мере генерации, onAction получает команды интерфейсу. */
  async function reply(id, text, { onText = () => {}, onAction = () => {} } = {}) {
    const s = session(id);
    if (s.busy) { onText('Секунду, заканчиваю предыдущий ответ.'); return; }
    s.busy = true;
    s.turns += 1;
    // История только дописывается. При сбое откатываемся к началу хода.
    const draft = [...s.messages, { role: 'user', parts: [{ text }] }];
    let spoke = false;
    const say = (t) => { spoke = true; onText(t); };
    // Последнюю показанную пару помнит и запасной режим: он может подхватить разговор.
    const act = (a) => { if (a.slug) (s.memo ??= {}).slug = a.slug; onAction(a); };
    try {
      if (!live) { fallbackReply(shop, s, text, { say, act }); return; }
      for (let step = 0; ; step++) {
        if (step >= MAX_STEPS) { say(`${spoke ? '\n' : ''}Давайте уточним: какую модель и размер вы ищете?`); return; }
        let first = true;
        const { parts, finish } = await ask(draft, (d) => { say(first && spoke ? `\n${d}` : d); first = false; });
        if (BLOCKED.has(finish)) {
          log.warn('[agent] остановка:', finish);
          say(`${spoke ? '\n' : ''}С этим не помогу. Спросите про модели, размеры, доставку или заказ.`);
          return;
        }
        if (finish !== 'STOP' && finish !== 'MAX_TOKENS') throw new Error(`ответ оборвался: ${finish}`);
        const calls = parts.filter((p) => p.functionCall).map((p) => p.functionCall);
        if (calls.length && finish === 'STOP') {
          const results = [];
          for (const c of calls) results.push(await runTool(c, act));
          draft.push({ role: 'model', parts }, { role: 'user', parts: results });
          continue;
        }
        if (!spoke) say('Готово.');
        // Оборванный вызов инструмента в историю не берём.
        if (!calls.length && parts.length) { draft.push({ role: 'model', parts }); s.messages = draft; }
        return;
      }
    } catch (e) {
      if (e instanceof ApiError && [400, 401, 403].includes(e.status) && /api.?key|permission/i.test(e.message)) log.error('[agent] ключ GEMINI_API_KEY не принят');
      else if (e instanceof ApiError && e.status === 429) log.error('[agent] превышен лимит запросов Gemini');
      else if (e instanceof ApiError && e.status === 404) log.error(`[agent] модель ${model} недоступна, проверьте GEMINI_MODEL`);
      else log.error('[agent] ошибка Gemini:', e.status ?? '', String(e.message).slice(0, 300));
      if (spoke) say('\nСвязь прервалась. Повторите вопрос, пожалуйста.');
      else fallbackReply(shop, s, text, { say, act });
    } finally { s.busy = false; s.at = Date.now(); }
  }

  return { live, reply, reset: (id) => sessions.delete(id) };
}

export function clientFromEnv(env = process.env) {
  return env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { retryOptions: { attempts: 2 } } }) : null;
}
