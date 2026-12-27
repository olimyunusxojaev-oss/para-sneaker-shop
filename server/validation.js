import { z } from 'zod';
import { CATEGORIES } from './catalog.js';

const text = (min, max, msg) => z.string({ error: msg }).trim().min(min, msg).max(max, `Не длиннее ${max} символов`);
export const phone = z.string({ error: 'Укажите телефон' }).trim()
  .transform((v) => v.replace(/[\s()-]/g, ''))
  .refine((v) => /^\+?\d{9,15}$/.test(v), 'Укажите телефон, например +998 90 123 45 67');
export const size = z.coerce.number().int().min(34, 'Размер от 34').max(50, 'Размер до 50');
export const price = z.coerce.number({ error: 'Укажите цену числом' }).int('Цена целым числом').min(10000, 'Минимальная цена 10 000 сум').max(100000000, 'Слишком большая цена');
export const productName = text(3, 80, 'Укажите название модели');
export const category = z.enum(Object.keys(CATEGORIES), 'Выберите назначение');

export const orderSchema = z.object({
  items: z.array(z.object({ slug: z.string().max(60), size, qty: z.coerce.number().int().min(1).max(5).default(1) })).min(1, 'Корзина пуста').max(20),
  name: text(2, 80, 'Укажите имя'),
  phone,
  address: text(5, 300, 'Укажите адрес доставки'),
});

export const registerSchema = z.object({
  name: productName,
  category,
  description: z.string().trim().max(600, 'Не длиннее 600 символов').default(''),
  price,
  sizes: z.array(size).min(1, 'Выберите хотя бы один размер').max(17).transform((a) => [...new Set(a)]),
  contact: text(3, 100, 'Оставьте телефон или @ник в Telegram'),
  photo: z.string({ error: 'Добавьте фото пары' }).min(1, 'Добавьте фото пары'),
});

export const quizSchema = z.object({
  purpose: z.enum(Object.keys(CATEGORIES)).nullish(),
  size: size.nullish(),
  budget: z.coerce.number().int().positive().nullish(),
});

/** Проверяем сам файл, а не его расширение. */
export function imageType(buf) {
  if (buf.length > 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}
export const firstIssue = (err) => ({ field: String(err.issues[0].path[0] ?? ''), message: err.issues[0].message });
