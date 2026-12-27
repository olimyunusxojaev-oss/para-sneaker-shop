// Версия для GitHub Pages: сервера там нет, поэтому подбор и ответы считаются в браузере.
// Заказ и регистрация идут через Telegram-бота, здесь они ничего не сохраняют.
import { fallbackReply } from './shared/fallback.js';
import { matchProducts } from './shared/match.js';

export const live = false;
let data;
export async function loadShop() {
  const r = await fetch('shop.json');
  if (!r.ok) throw new Error(r.status);
  data = await r.json();
  return data;
}
export const match = async (answers) => ({ matches: matchProducts(data.products, answers).slice(0, 3).map(({ product, ...m }) => ({ slug: product.slug, ...m })) });
const viaBot = async () => { throw new Error('Оформите это в Telegram-боте.'); };
export const order = viaBot;
export const register = viaBot;

const memory = {};
export async function* chat(_session, text) {
  if (/\bP\d{6}[0-9A-F]{4}\b/i.test(text)) { yield { t: 'Статус заказа покажет Telegram-бот: команда /orders.' }; return; }
  const out = [];
  const shop = { list: () => data.products, get: (slug) => data.products.find((p) => p.slug === slug), order: () => null };
  fallbackReply(shop, memory, text, { say: (t) => out.push({ t }), act: (a) => out.push({ a }) });
  const sell = out.some((e) => e.a?.type === 'open_registration');
  for (const e of out) yield e.t && sell ? { t: 'Открыл раздел регистрации. Свою пару можно выставить в Telegram-боте.' } : e;
}
