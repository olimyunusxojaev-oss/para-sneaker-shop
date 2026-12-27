import { DatabaseSync } from 'node:sqlite';
import { randomInt, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { SEED } from './catalog.js';

export const ORDER_STATUS = {
  new: 'Принят',
  paid: 'Оплачен',
  packed: 'Собран',
  shipped: 'В пути',
  done: 'Доставлен',
  cancelled: 'Отменён',
};

export class ShopError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const DEFAULT_SCENE = { bg: '#e7e7ea', deep: '#c3c4ca', ink: '#17181b', name: '#ffffff' };

export function openShop(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, short TEXT NOT NULL,
      category TEXT NOT NULL, tagline TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      price INTEGER NOT NULL, old_price INTEGER, stock TEXT NOT NULL, scene TEXT NOT NULL,
      image TEXT NOT NULL, cutout INTEGER NOT NULL DEFAULT 0, credit TEXT,
      status TEXT NOT NULL DEFAULT 'pending', seller TEXT, seller_tg INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL,
      name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, payment TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new', source TEXT NOT NULL, tg_user INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS bot_sessions (key TEXT PRIMARY KEY, data TEXT NOT NULL);
  `);

  const row = (r) => r && {
    id: r.id, slug: r.slug, name: r.name, short: r.short, category: r.category, tagline: r.tagline,
    description: r.description, price: r.price, oldPrice: r.old_price, stock: JSON.parse(r.stock),
    scene: JSON.parse(r.scene), image: r.image, cutout: !!r.cutout, credit: r.credit ? JSON.parse(r.credit) : null,
    status: r.status, seller: r.seller, sellerTg: r.seller_tg,
  };
  const orderRow = (r) => r && {
    id: r.id, code: r.code, items: JSON.parse(r.items), total: r.total, name: r.name, phone: r.phone,
    address: r.address, payment: r.payment, status: r.status, source: r.source, tgUser: r.tg_user, createdAt: r.created_at,
  };

  const insert = db.prepare(`INSERT INTO products
    (slug,name,short,category,tagline,description,price,old_price,stock,scene,image,cutout,credit,status,seller,seller_tg)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  if (db.prepare('SELECT count(*) n FROM products').get().n === 0) {
    for (const p of SEED) {
      insert.run(p.slug, p.name, p.short, p.category, p.tagline, p.description, p.price, p.oldPrice,
        JSON.stringify(p.stock), JSON.stringify(p.scene), p.image, 1, JSON.stringify(p.credit), 'published', null, null);
    }
  }

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const shop = {
    db,
    list: () => db.prepare("SELECT * FROM products WHERE status='published' ORDER BY id").all().map(row),
    get: (slug) => row(db.prepare("SELECT * FROM products WHERE slug=? AND status='published'").get(slug)),
    getById: (id) => row(db.prepare('SELECT * FROM products WHERE id=?').get(id)),
    pending: () => db.prepare("SELECT * FROM products WHERE status='pending' ORDER BY id").all().map(row),

    /** Регистрация товара. Публикуется сразу только у администратора. */
    register({ name, category, description = '', price, sizes, image, seller = null, sellerTg = null, publish = false }) {
      const slug = `item-${randomBytes(5).toString('hex')}`;
      const stock = Object.fromEntries(sizes.map((s) => [s, 1]));
      const short = name.replace(/^nike\s+/i, '').slice(0, 24);
      const { lastInsertRowid } = insert.run(slug, name, short, category, '', description, price, null,
        JSON.stringify(stock), JSON.stringify(DEFAULT_SCENE), image, 0, null, publish ? 'published' : 'pending', seller, sellerTg);
      return shop.getById(Number(lastInsertRowid));
    },
    /** Модерация срабатывает один раз: повторное нажатие кнопки ничего не меняет. */
    moderate(id, approve) {
      const r = db.prepare("UPDATE products SET status=? WHERE id=? AND status='pending'").run(approve ? 'published' : 'rejected', id);
      return r.changes ? shop.getById(id) : null;
    },

    /** Цена и остаток всегда берутся из базы, а не из запроса покупателя. */
    createOrder({ items, name, phone, address, payment = 'cash', source, tgUser = null }) {
      return tx(() => {
        let total = 0;
        const lines = items.map(({ slug, size, qty = 1 }) => {
          const p = shop.get(slug);
          if (!p) throw new ShopError('gone', 'Этой пары больше нет в продаже.');
          const left = p.stock[size] ?? 0;
          if (left < qty) {
            throw new ShopError('stock', left > 0
              ? `${p.name}, размер ${size}: осталось только ${left}.`
              : `${p.name}, размер ${size}: закончился. Выберите другой размер.`);
          }
          p.stock[size] = left - qty;
          db.prepare('UPDATE products SET stock=? WHERE id=?').run(JSON.stringify(p.stock), p.id);
          total += p.price * qty;
          return { slug, name: p.name, size: Number(size), qty, price: p.price };
        });
        const code = `P${randomInt(100000, 999999)}${randomBytes(2).toString('hex').toUpperCase()}`;
        db.prepare('INSERT INTO orders (code,items,total,name,phone,address,payment,source,tg_user) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(code, JSON.stringify(lines), total, name, phone, address, payment, source, tgUser);
        return shop.order(code);
      });
    },
    order: (code) => orderRow(db.prepare('SELECT * FROM orders WHERE code=?').get(String(code).toUpperCase())),
    ordersOf: (tg) => db.prepare('SELECT * FROM orders WHERE tg_user=? ORDER BY id DESC LIMIT 10').all(tg).map(orderRow),
    openOrders: () => db.prepare("SELECT * FROM orders WHERE status NOT IN ('done','cancelled') ORDER BY id DESC LIMIT 20").all().map(orderRow),
    /** Привязать заказ с сайта к Telegram. Чужой заказ перепривязать нельзя. */
    claimOrder(code, tg) {
      const o = shop.order(code);
      if (!o || (o.tgUser && o.tgUser !== tg)) return null;
      db.prepare('UPDATE orders SET tg_user=? WHERE code=?').run(tg, o.code);
      return shop.order(code);
    },
    setStatus(code, status) {
      if (!(status in ORDER_STATUS)) throw new ShopError('status', 'Неизвестный статус.');
      return tx(() => {
        const o = shop.order(code);
        if (!o || o.status === status || o.status === 'cancelled' || o.status === 'done') return null;
        if (status === 'cancelled') {
          for (const l of o.items) {
            const p = row(db.prepare('SELECT * FROM products WHERE slug=?').get(l.slug));
            if (!p) continue;
            p.stock[l.size] = (p.stock[l.size] ?? 0) + l.qty;
            db.prepare('UPDATE products SET stock=? WHERE id=?').run(JSON.stringify(p.stock), p.id);
          }
        }
        db.prepare('UPDATE orders SET status=? WHERE code=?').run(status, o.code);
        return shop.order(code);
      });
    },

    session: {
      read: (key) => { const r = db.prepare('SELECT data FROM bot_sessions WHERE key=?').get(key); return r ? JSON.parse(r.data) : undefined; },
      write: (key, v) => { db.prepare('INSERT INTO bot_sessions VALUES (?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').run(key, JSON.stringify(v)); },
      delete: (key) => { db.prepare('DELETE FROM bot_sessions WHERE key=?').run(key); },
    },
  };
  return shop;
}

export const money = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0сум`;
export const sizesOf = (p) => Object.entries(p.stock).filter(([, q]) => q > 0).map(([s]) => Number(s)).sort((a, b) => a - b);
