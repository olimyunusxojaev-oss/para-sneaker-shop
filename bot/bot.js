import { Bot, InlineKeyboard, InputFile, Keyboard, session } from 'grammy';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { CATEGORIES } from '../server/catalog.js';
import { ORDER_STATUS, ShopError, money, sizesOf } from '../server/db.js';
import { matchProducts } from '../server/match.js';
import { imageType, phone as phoneSchema, price as priceSchema, productName, size as sizeSchema } from '../server/validation.js';

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const HTML = { parse_mode: 'HTML' };
const MENU = { catalog: '👟 Каталог', match: '🎯 Подобрать пару', orders: '📦 Мои заказы', sell: '➕ Продать пару' };
const BUDGETS = [1500000, 1800000, 2100000];
const NEXT_STATUS = ['paid', 'packed', 'shipped', 'done', 'cancelled'];

const fresh = () => ({ step: null, draft: {} });
const menu = new Keyboard().text(MENU.catalog).text(MENU.match).row().text(MENU.orders).text(MENU.sell).resized().persistent();

export function createBot({ token, shop, agent, admins = [], siteUrl, uploads, publicDir, paymentToken = null, botConfig }) {
  const bot = new Bot(token, botConfig);
  const isAdmin = (id) => admins.includes(id);
  const fileIds = new Map();

  bot.use(session({ initial: fresh, storage: shop.session, getSessionKey: (ctx) => (ctx.chat?.type === 'private' ? String(ctx.chat.id) : undefined) }));
  // Бот работает в личке: там безопасно спрашивать телефон и адрес.
  bot.use(async (ctx, next) => { if (ctx.preCheckoutQuery || ctx.chat?.type === 'private') await next(); });

  /* ---------- карточки ---------- */
  const photoOf = (p) => {
    if (fileIds.has(p.image)) return fileIds.get(p.image);
    const card = path.join(publicDir, 'img/cards', `${p.slug}.jpg`);
    return new InputFile(existsSync(card) ? card : path.join(p.image.startsWith('/uploads/') ? uploads : publicDir, p.image.replace(/^\/uploads\//, '')));
  };
  const remember = (p, msg) => { const id = msg?.photo?.at(-1)?.file_id; if (id) fileIds.set(p.image, id); };
  const caption = (p) => {
    const sizes = sizesOf(p);
    return `<b>${esc(p.name)}</b>\n${CATEGORIES[p.category]}\n\n${esc(p.description)}\n\n<b>${money(p.price)}</b>${p.oldPrice ? `  <s>${money(p.oldPrice)}</s>` : ''}\n${sizes.length ? `Размеры: ${sizes.join(', ')}` : 'Все размеры закончились'}`;
  };
  const cardKeyboard = (p, nav = true) => {
    const list = shop.list();
    const i = list.findIndex((x) => x.slug === p.slug);
    const kb = new InlineKeyboard();
    if (sizesOf(p).length) kb.text('Купить', `buy:${p.slug}`).row();
    if (nav && list.length > 1) {
      kb.text('←', `card:${list.at(i - 1).slug}`).text(`${i + 1} из ${list.length}`, 'noop').text('→', `card:${list[(i + 1) % list.length].slug}`);
    }
    return kb;
  };
  async function sendCard(ctx, p, nav = true) {
    remember(p, await ctx.replyWithPhoto(photoOf(p), { caption: caption(p), reply_markup: cardKeyboard(p, nav), ...HTML }));
  }

  /* ---------- вход ---------- */
  async function welcome(ctx) {
    ctx.session = fresh();
    await ctx.reply(`Это «Пара», магазин кроссовок.\n\nЗдесь можно выбрать и купить пару, следить за заказом или выставить свою. Просто напишите, что ищете, и Макс, AI-консультант, подскажет.`, { reply_markup: menu });
  }
  bot.command('start', async (ctx) => {
    const arg = ctx.match?.trim() ?? '';
    if (arg.startsWith('p_')) {
      const p = shop.get(arg.slice(2));
      await welcome(ctx);
      if (p) await sendCard(ctx, p); else await ctx.reply('Этой пары уже нет. Посмотрите каталог.');
    } else if (arg.startsWith('o_')) {
      ctx.session = fresh();
      const o = shop.claimOrder(arg.slice(2), ctx.from.id);
      await ctx.reply(o ? `Заказ привязан к этому чату. Сообщу, когда статус изменится.\n\n${orderText(o)}` : 'Заказ не найден или уже привязан к другому Telegram.', { reply_markup: menu, ...HTML });
    } else if (arg === 'sell') { await welcome(ctx); await startSell(ctx); } else await welcome(ctx);
  });
  bot.command('id', (ctx) => ctx.reply(`Ваш Telegram ID: <code>${ctx.from.id}</code>`, HTML));
  bot.command('help', (ctx) => ctx.reply('/start: меню\n/catalog: каталог\n/orders: мои заказы\n/sell: выставить пару\n/cancel: прервать оформление\n/id: ваш Telegram ID', { reply_markup: menu }));
  bot.command('cancel', async (ctx) => { const had = ctx.session.step; ctx.session = fresh(); await ctx.reply(had ? 'Остановились. Ничего не сохранено.' : 'Сейчас ничего не оформляется.', { reply_markup: menu }); });

  /* ---------- каталог ---------- */
  async function showCatalog(ctx) {
    ctx.session = fresh();
    const [p] = shop.list();
    if (p) await sendCard(ctx, p); else await ctx.reply('Каталог пока пуст.');
  }
  bot.command('catalog', showCatalog);
  bot.hears(MENU.catalog, showCatalog);
  bot.callbackQuery('noop', (ctx) => ctx.answerCallbackQuery());
  bot.callbackQuery(/^card:(.+)$/, async (ctx) => {
    const p = shop.get(ctx.match[1]);
    if (!p) return ctx.answerCallbackQuery('Этой пары уже нет');
    await ctx.answerCallbackQuery();
    remember(p, await ctx.editMessageMedia({ type: 'photo', media: photoOf(p), caption: caption(p), ...HTML }, { reply_markup: cardKeyboard(p) }));
  });

  /* ---------- подбор ---------- */
  async function startMatch(ctx) {
    ctx.session = { step: 'match', draft: {} };
    const kb = new InlineKeyboard();
    Object.entries(CATEGORIES).forEach(([k, v], i) => { kb.text(v, `m:p:${k}`); if (i % 2) kb.row(); });
    await ctx.reply('Для чего нужна пара?', { reply_markup: kb });
  }
  bot.hears(MENU.match, startMatch);
  bot.callbackQuery(/^m:p:(\w+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!(ctx.match[1] in CATEGORIES)) return;
    ctx.session = { step: 'match', draft: { purpose: ctx.match[1] } };
    const all = [...new Set(shop.list().flatMap(sizesOf))].sort((a, b) => a - b);
    const kb = new InlineKeyboard();
    all.forEach((s, i) => { kb.text(String(s), `m:s:${s}`); if (i % 4 === 3) kb.row(); });
    await ctx.editMessageText('Какой у вас размер?', { reply_markup: kb });
  });
  bot.callbackQuery(/^m:s:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    ctx.session = { step: 'match', draft: { ...ctx.session.draft, size: Number(ctx.match[1]) } };
    const kb = new InlineKeyboard();
    BUDGETS.forEach((b) => kb.text(`до ${money(b)}`, `m:b:${b}`).row());
    kb.text('Не важно', 'm:b:0');
    await ctx.editMessageText('На какой бюджет смотрим?', { reply_markup: kb });
  });
  bot.callbackQuery(/^m:b:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const q = { ...ctx.session.draft, budget: Number(ctx.match[1]) || null };
    ctx.session = fresh();
    const [best] = matchProducts(shop.list(), q);
    if (!best) return ctx.editMessageText('Каталог пока пуст.');
    const exact = best.purposeMatch && best.hasSize && best.fits;
    await ctx.editMessageText(exact ? 'Вот ваша пара:' : 'Точного совпадения нет. Ближе всего вот эта пара:');
    await sendCard(ctx, best.product, false);
  });

  /* ---------- покупка ---------- */
  async function chooseSize(ctx, p) {
    const kb = new InlineKeyboard();
    sizesOf(p).forEach((s, i) => { kb.text(String(s), `size:${p.slug}:${s}`); if (i % 4 === 3) kb.row(); });
    await ctx.reply(`${esc(p.name)}. Какой размер?`, { reply_markup: kb, ...HTML });
  }
  async function startCheckout(ctx, p, size) {
    if (!sizesOf(p).includes(size)) { await ctx.reply('Этот размер только что закончился. Выберите другой.'); return chooseSize(ctx, p); }
    ctx.session = { step: 'buy:name', draft: { slug: p.slug, size } };
    await ctx.reply(`${esc(p.name)}, размер ${size}, ${money(p.price)}.\n\nКак вас зовут?\n\nПередумали: /cancel`, HTML);
  }
  bot.callbackQuery(/^buy:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const p = shop.get(ctx.match[1]);
    if (!p || !sizesOf(p).length) return ctx.reply('Эта пара закончилась. Посмотрите каталог.');
    await chooseSize(ctx, p);
  });
  bot.callbackQuery(/^size:([^:]+):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const p = shop.get(ctx.match[1]);
    if (!p) return ctx.reply('Этой пары уже нет.');
    await startCheckout(ctx, p, Number(ctx.match[2]));
  });
  async function confirmBuy(ctx) {
    const d = ctx.session.draft;
    const p = shop.get(d.slug);
    if (!p) { ctx.session = fresh(); return ctx.reply('Этой пары уже нет. Посмотрите каталог.', { reply_markup: menu }); }
    ctx.session.step = 'buy:confirm';
    const kb = new InlineKeyboard().text('Заказать, оплата при получении', 'pay:cash').row();
    if (paymentToken) kb.text('Оплатить картой сейчас', 'pay:card').row();
    kb.text('Отменить', 'pay:no');
    await ctx.reply(`<b>Проверьте заказ</b>\n\n${esc(p.name)}, размер ${d.size}\n${esc(d.name)}, ${esc(d.phone)}\n${esc(d.address)}\nДоставка бесплатно\n\nИтого <b>${money(p.price)}</b>`, { reply_markup: kb, ...HTML });
  }
  bot.callbackQuery(/^pay:(cash|card|no)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    // Шаг сбрасываем до создания заказа: двойное нажатие не создаст второй.
    if (ctx.session.step !== 'buy:confirm') return;
    const d = ctx.session.draft;
    const how = ctx.match[1];
    ctx.session = fresh();
    await ctx.editMessageReplyMarkup().catch(() => {});
    if (how === 'no') return ctx.reply('Заказ отменён.', { reply_markup: menu });
    if (how === 'card' && !paymentToken) return ctx.reply('Оплата картой сейчас недоступна.', { reply_markup: menu });
    let o;
    try {
      o = shop.createOrder({ items: [{ slug: d.slug, size: d.size }], name: d.name, phone: d.phone, address: d.address, payment: how, source: 'telegram', tgUser: ctx.from.id });
    } catch (e) {
      if (e instanceof ShopError) return ctx.reply(e.message, { reply_markup: menu });
      throw e;
    }
    await ctx.reply(`Заказ принят.\n\n${orderText(o)}\n\nСообщу здесь, когда статус изменится.`, { reply_markup: menu, ...HTML });
    if (how === 'card') {
      await ctx.api.sendInvoice(ctx.chat.id, `Заказ ${o.code}`, o.items.map((i) => `${i.name}, размер ${i.size}`).join('; ').slice(0, 255), o.code, 'UZS',
        [{ label: 'Кроссовки', amount: o.total * 100 }], { provider_token: paymentToken });
    }
    await notify.order(o);
  });
  bot.on('pre_checkout_query', async (ctx) => {
    const q = ctx.preCheckoutQuery;
    const o = shop.order(q.invoice_payload);
    const ok = o?.status === 'new' && q.total_amount === o.total * 100 && q.currency === 'UZS';
    await ctx.answerPreCheckoutQuery(ok, ok ? undefined : { error_message: 'Этот заказ уже оплачен или отменён.' });
  });
  bot.on('message:successful_payment', async (ctx) => {
    const o = shop.setStatus(ctx.message.successful_payment.invoice_payload, 'paid');
    await ctx.reply('Оплата прошла. Собираем заказ.', { reply_markup: menu });
    if (o) await tellAdmins(`Заказ ${o.code} оплачен картой: ${money(o.total)}.`);
  });

  /* ---------- заказы ---------- */
  const orderText = (o) => `<b>${o.code}</b>: ${ORDER_STATUS[o.status].toLowerCase()}\n${o.items.map((i) => `${esc(i.name)}, размер ${i.size}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join('\n')}\n${money(o.total)}`;
  async function myOrders(ctx) {
    ctx.session = fresh();
    const list = shop.ordersOf(ctx.from.id);
    await ctx.reply(list.length ? list.map(orderText).join('\n\n') : 'Заказов пока нет. Если оформляли на сайте, нажмите там «Следить в Telegram».', { reply_markup: menu, ...HTML });
  }
  bot.command('orders', myOrders);
  bot.hears(MENU.orders, myOrders);

  /* ---------- регистрация товара ---------- */
  async function startSell(ctx) {
    ctx.session = { step: 'sell:name', draft: {} };
    await ctx.reply('Выставим вашу пару. Как называется модель? Например: Nike Dunk Low\n\nПередумали: /cancel', { reply_markup: { remove_keyboard: true } });
  }
  bot.command('sell', startSell);
  bot.hears(MENU.sell, startSell);
  bot.callbackQuery(/^sell:cat:(\w+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (ctx.session.step !== 'sell:category' || !(ctx.match[1] in CATEGORIES)) return;
    ctx.session.draft.category = ctx.match[1];
    ctx.session.step = 'sell:sizes';
    await ctx.editMessageText(`Назначение: ${CATEGORIES[ctx.match[1]]}`);
    await ctx.reply('Какие размеры EU есть? Через запятую, например: 41, 42, 43');
  });
  bot.callbackQuery(/^sell:(ok|no)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (ctx.session.step !== 'sell:confirm') return;
    const d = ctx.session.draft;
    ctx.session = fresh();
    await ctx.editMessageReplyMarkup().catch(() => {});
    if (ctx.match[1] === 'no') return ctx.reply('Не публикуем. Начать заново: /sell', { reply_markup: menu });
    const publish = isAdmin(ctx.from.id);
    const seller = ctx.from.username ? `@${ctx.from.username}` : `${ctx.from.first_name ?? ''} (tg ${ctx.from.id})`;
    const p = shop.register({ ...d, seller, sellerTg: ctx.from.id, publish });
    await ctx.reply(publish ? 'Пара опубликована. Она уже на сайте и в каталоге бота.' : 'Пара зарегистрирована и ждёт проверки. Напишу, когда её опубликуют.', { reply_markup: menu });
    if (!publish) await notify.product(p);
  });
  bot.on('message:photo', async (ctx, next) => {
    if (ctx.session.step !== 'sell:photo') return next();
    const file = await ctx.api.getFile(ctx.message.photo.at(-1).file_id);
    const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
    const buf = res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
    const type = imageType(buf);
    if (!type) return ctx.reply('Не получилось загрузить фото. Отправьте его ещё раз.');
    await mkdir(uploads, { recursive: true });
    const name = `${randomUUID()}.${type}`;
    await writeFile(path.join(uploads, name), buf);
    const d = ctx.session.draft;
    d.image = `/uploads/${name}`;
    ctx.session.step = 'sell:confirm';
    await ctx.replyWithPhoto(ctx.message.photo.at(-1).file_id, {
      caption: `<b>${esc(d.name)}</b>\n${CATEGORIES[d.category]}\nРазмеры: ${d.sizes.join(', ')}\n${money(d.price)}${d.description ? `\n\n${esc(d.description)}` : ''}`,
      reply_markup: new InlineKeyboard().text('Зарегистрировать', 'sell:ok').text('Отменить', 'sell:no'), ...HTML,
    });
  });

  /* ---------- администратор ---------- */
  async function tellAdmins(text, extra = {}) {
    for (const id of admins) await bot.api.sendMessage(id, text, { ...HTML, ...extra }).catch((e) => console.error(`[bot] админ ${id}:`, e.message));
  }
  const statusKeyboard = (o) => {
    const kb = new InlineKeyboard();
    NEXT_STATUS.filter((s) => s !== o.status).forEach((s, i) => { kb.text(ORDER_STATUS[s], `st:${o.code}:${s}`); if (i % 2) kb.row(); });
    return kb;
  };
  const adminOrder = (o) => `${orderText(o)}\n\n${esc(o.name)}, ${esc(o.phone)}\n${esc(o.address)}\n${o.payment === 'card' ? 'Оплата картой' : 'Оплата при получении'}, ${o.source === 'web' ? 'с сайта' : 'из бота'}`;
  const notify = {
    order: (o) => tellAdmins(`Новый заказ\n\n${adminOrder(o)}`, { reply_markup: statusKeyboard(o) }),
    async product(p) {
      for (const id of admins) await sendModeration(id, p).catch((e) => console.error(`[bot] админ ${id}:`, e.message));
    },
  };
  const sendModeration = (chat, p) => bot.api.sendPhoto(chat, photoOf(p), {
    caption: `На проверку\n\n${caption(p)}\n\nПродавец: ${esc(p.seller)}`.slice(0, 1024),
    reply_markup: new InlineKeyboard().text('Опубликовать', `mod:${p.id}:1`).text('Отклонить', `mod:${p.id}:0`), ...HTML,
  });
  bot.command('admin', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply('Команда только для администратора магазина. Ваш ID: /id');
    const orders = shop.openOrders();
    const pending = shop.pending();
    await ctx.reply(`Открытых заказов: ${orders.length}\nТоваров на проверке: ${pending.length}`);
    for (const o of orders.slice(0, 10)) await ctx.reply(adminOrder(o), { reply_markup: statusKeyboard(o), ...HTML });
    for (const p of pending.slice(0, 10)) await sendModeration(ctx.chat.id, p);
  });
  bot.callbackQuery(/^st:([^:]+):(\w+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery('Нет доступа');
    if (!NEXT_STATUS.includes(ctx.match[2])) return ctx.answerCallbackQuery();
    const o = shop.setStatus(ctx.match[1], ctx.match[2]);
    if (!o) return ctx.answerCallbackQuery('Заказ уже закрыт или в этом статусе');
    await ctx.answerCallbackQuery(ORDER_STATUS[o.status]);
    const closed = o.status === 'done' || o.status === 'cancelled';
    await ctx.editMessageText(adminOrder(o), { reply_markup: closed ? undefined : statusKeyboard(o), ...HTML });
    if (o.tgUser) await bot.api.sendMessage(o.tgUser, `Статус заказа изменился.\n\n${orderText(o)}`, HTML).catch((e) => console.error('[bot]', e.message));
  });
  bot.callbackQuery(/^mod:(\d+):([01])$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery('Нет доступа');
    const p = shop.moderate(Number(ctx.match[1]), ctx.match[2] === '1');
    if (!p) return ctx.answerCallbackQuery('Товар уже проверен');
    const ok = p.status === 'published';
    await ctx.answerCallbackQuery(ok ? 'Опубликовано' : 'Отклонено');
    await ctx.editMessageCaption({ caption: `${ok ? 'Опубликовано' : 'Отклонено'}\n\n${caption(p)}`.slice(0, 1024), ...HTML });
    if (p.sellerTg) await bot.api.sendMessage(p.sellerTg, ok ? `«${p.name}» опубликована: ${siteUrl}` : `«${p.name}» не прошла проверку. Проверьте фото и описание и отправьте снова: /sell`).catch((e) => console.error('[bot]', e.message));
  });

  /* ---------- шаги форм и разговор с агентом ---------- */
  const ask = (ctx, v, schema) => { const r = schema.safeParse(v); if (r.success) return r.data; ctx.reply(r.error.issues[0].message).catch(() => {}); return undefined; };
  const steps = {
    async 'buy:name'(ctx, t) {
      if (t.length < 2 || t.length > 80) return ctx.reply('Напишите имя, от 2 до 80 символов.');
      ctx.session.draft.name = t; ctx.session.step = 'buy:phone';
      await ctx.reply('Телефон для курьера?', { reply_markup: new Keyboard().requestContact('Отправить мой номер').resized().oneTime() });
    },
    async 'buy:phone'(ctx, t) {
      const v = ask(ctx, t, phoneSchema); if (!v) return;
      ctx.session.draft.phone = v; ctx.session.step = 'buy:address';
      await ctx.reply('Адрес доставки: город, улица, дом.', { reply_markup: { remove_keyboard: true } });
    },
    async 'buy:address'(ctx, t) {
      if (t.length < 5 || t.length > 300) return ctx.reply('Напишите адрес подробнее: город, улица, дом.');
      ctx.session.draft.address = t; await confirmBuy(ctx);
    },
    async 'sell:name'(ctx, t) {
      const v = ask(ctx, t, productName); if (!v) return;
      ctx.session.draft.name = v; ctx.session.step = 'sell:category';
      const kb = new InlineKeyboard();
      Object.entries(CATEGORIES).forEach(([k, n], i) => { kb.text(n, `sell:cat:${k}`); if (i % 2) kb.row(); });
      await ctx.reply('Для чего эта пара?', { reply_markup: kb });
    },
    async 'sell:sizes'(ctx, t) {
      const parts = t.split(/[\s,;]+/).filter(Boolean);
      const ok = parts.length > 0 && parts.length <= 17 && parts.every((x) => sizeSchema.safeParse(x).success);
      if (!ok) return ctx.reply('Нужны целые размеры от 34 до 50 через запятую, например: 41, 42, 43');
      ctx.session.draft.sizes = [...new Set(parts.map(Number))].sort((a, b) => a - b); ctx.session.step = 'sell:price';
      await ctx.reply('Цена в сумах? Например: 1 200 000');
    },
    async 'sell:price'(ctx, t) {
      const v = ask(ctx, t.replace(/[\s.,]|сум/gi, ''), priceSchema); if (!v) return;
      ctx.session.draft.price = v; ctx.session.step = 'sell:description';
      await ctx.reply('Пара слов о состоянии и цвете. Если добавить нечего, отправьте «-».');
    },
    async 'sell:description'(ctx, t) {
      ctx.session.draft.description = t === '-' ? '' : t.slice(0, 600); ctx.session.step = 'sell:photo';
      await ctx.reply('Теперь фото пары, одно, сбоку.');
    },
    'sell:category': (ctx) => ctx.reply('Выберите назначение кнопкой выше.'),
    'sell:photo': (ctx) => ctx.reply('Жду фото. Отправьте его как изображение, не файлом.'),
    'sell:confirm': (ctx) => ctx.reply('Нажмите «Зарегистрировать» или «Отменить» под фото.'),
    'buy:confirm': (ctx) => ctx.reply('Подтвердите заказ кнопкой выше или отмените: /cancel'),
  };
  bot.on('message:contact', async (ctx) => {
    if (ctx.session.step === 'buy:phone') return steps['buy:phone'](ctx, ctx.message.contact.phone_number);
    await ctx.reply('Номер понадобится при оформлении. Начните с каталога.', { reply_markup: menu });
  });
  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return ctx.reply('Такой команды нет. Список: /help');
    const step = steps[ctx.session.step];
    if (step) return step(ctx, text);
    if (text.length > 1000) return ctx.reply('Слишком длинно. Напишите короче, до 1000 символов.');
    await ctx.replyWithChatAction('typing').catch(() => {});
    let out = '';
    const actions = [];
    await agent.reply(`tg:${ctx.from.id}`, text, { onText: (t) => { out += t; }, onAction: (a) => actions.push(a) });
    if (out.trim()) await ctx.reply(out.trim().slice(0, 4000), { reply_markup: menu });
    for (const a of actions) {
      if (a.type === 'show_product') { const p = shop.get(a.slug); if (p) await sendCard(ctx, p, false); }
      if (a.type === 'add_to_cart') { const p = shop.get(a.slug); if (p) await startCheckout(ctx, p, a.size); }
      if (a.type === 'open_registration') await startSell(ctx);
    }
  });
  bot.on('message', (ctx) => ctx.reply('Понимаю текст и кнопки меню. Что подобрать?', { reply_markup: menu }));
  bot.on('callback_query', (ctx) => ctx.answerCallbackQuery('Кнопка устарела'));

  bot.catch(async ({ error, ctx }) => {
    console.error('[bot]', error?.message ?? error);
    if (ctx.chat) await ctx.reply('Что-то пошло не так. Попробуйте ещё раз или начните с /start.').catch(() => {});
  });

  return { bot, notify };
}
