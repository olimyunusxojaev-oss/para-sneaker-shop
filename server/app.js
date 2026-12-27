import express from 'express';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from './catalog.js';
import { ShopError, ORDER_STATUS } from './db.js';
import { matchProducts } from './match.js';
import { orderSchema, registerSchema, quizSchema, imageType, firstIssue } from './validation.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export const VENDOR = { 'gsap.js': 'gsap/dist/gsap.min.js', 'ScrollTrigger.js': 'gsap/dist/ScrollTrigger.min.js', 'Flip.js': 'gsap/dist/Flip.min.js' };

/** Простой лимит запросов в памяти: защищает ключ API и форму от спама. */
function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    const h = hits.get(req.ip);
    if (!h || h.until < now) hits.set(req.ip, { n: 1, until: now + windowMs });
    else if (++h.n > max) return res.status(429).json({ error: 'Слишком много запросов. Подождите минуту и повторите.' });
    next();
  };
}

export const publicProduct = ({ sellerTg, seller, status, ...p }) => p;

export function createApp({ shop, agent, notify = {}, botName = () => null, uploads = path.join(root, 'public/uploads'), limits = {} }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    next();
  });
  // Ошибка уведомления в Telegram не должна ломать заказ, который уже сохранён.
  const tell = (fn, arg) => Promise.resolve().then(() => fn?.(arg)).catch((e) => console.error('[notify]', e.message));

  const vendor = VENDOR;
  app.get('/vendor/:file', (req, res) => {
    const f = Object.hasOwn(vendor, req.params.file) && vendor[req.params.file];
    if (!f) return res.sendStatus(404);
    res.sendFile(path.join(root, 'node_modules', f), { maxAge: '7d' });
  });
  app.use('/uploads', express.static(uploads));
  app.use(express.static(path.join(root, 'public'), { extensions: ['html'] }));

  app.get('/api/shop', (_, res) => res.json({
    products: shop.list().map(publicProduct), categories: CATEGORIES, bot: botName(), ai: agent.live,
  }));

  app.post('/api/match', express.json({ limit: '2kb' }), (req, res) => {
    const q = quizSchema.safeParse(req.body ?? {});
    if (!q.success) return res.status(400).json({ error: firstIssue(q.error).message });
    res.json({ matches: matchProducts(shop.list(), q.data).slice(0, 3).map(({ product, ...m }) => ({ slug: product.slug, ...m })) });
  });

  app.post('/api/orders', limiter(limits.orders ?? 10, 60_000), express.json({ limit: '10kb' }), (req, res) => {
    const q = orderSchema.safeParse(req.body ?? {});
    if (!q.success) return res.status(400).json({ error: firstIssue(q.error).message, field: firstIssue(q.error).field });
    const o = shop.createOrder({ ...q.data, source: 'web' });
    tell(notify.order, o);
    res.status(201).json({ code: o.code, total: o.total, items: o.items, status: ORDER_STATUS[o.status] });
  });

  app.post('/api/register', limiter(limits.register ?? 5, 60_000), express.json({ limit: '8mb' }), async (req, res) => {
    const q = registerSchema.safeParse(req.body ?? {});
    if (!q.success) return res.status(400).json({ error: firstIssue(q.error).message, field: firstIssue(q.error).field });
    const { photo, contact, ...data } = q.data;
    const buf = Buffer.from(photo.replace(/^data:[^,]*,/, ''), 'base64');
    const type = imageType(buf);
    if (!type) return res.status(400).json({ error: 'Фото должно быть в формате JPG, PNG или WebP', field: 'photo' });
    await mkdir(uploads, { recursive: true });
    const file = `${randomUUID()}.${type}`;
    await writeFile(path.join(uploads, file), buf);
    const p = shop.register({ ...data, seller: contact, image: `/uploads/${file}` });
    tell(notify.product, p);
    res.status(201).json({ id: p.id, name: p.name, status: p.status });
  });

  app.post('/api/chat', limiter(limits.chat ?? 20, 60_000), express.json({ limit: '10kb' }), async (req, res) => {
    const { session, text } = req.body ?? {};
    if (typeof session !== 'string' || !/^[\w-]{16,64}$/.test(session)) return res.status(400).json({ error: 'Нет сессии чата' });
    if (typeof text !== 'string' || !text.trim() || text.length > 1000) return res.status(400).json({ error: 'Сообщение от 1 до 1000 символов' });
    res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const send = (o) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
    await agent.reply(`web:${session}`, text.trim(), { onText: (t) => send({ t }), onAction: (a) => send({ a }) });
    res.end();
  });

  app.use('/api', (_, res) => res.status(404).json({ error: 'Не найдено' }));
  app.use((err, _req, res, _next) => {
    if (res.headersSent) return res.end();
    if (err instanceof ShopError) return res.status(409).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Файл слишком большой. Выберите фото до 5 МБ.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Неверный запрос' });
    console.error(err);
    res.status(500).json({ error: 'Что-то сломалось на сервере. Попробуйте ещё раз.' });
  });
  return app;
}
