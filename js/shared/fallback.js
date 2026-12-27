import { CATEGORIES } from './catalog.js';
import { ORDER_STATUS, money, sizesOf } from './format.js';
import { matchProducts } from './match.js';

// Ответы без AI: когда ключа нет или Gemini недоступен. Работает только по каталогу.
const PURPOSE = [
  ['basketball', /баскет|basket|площадк/i],
  ['gym', /зал|трениров|фитнес|кроссфит|gym|training|mashg/i],
  ['run', /бег|пробеж|марафон|run|yugur/i],
  ['city', /город|повседнев|кажд|прогул|стиль|city|casual|shahar/i],
];

export function fallbackReply(shop, session, text, { say, act }) {
  const t = text.toLowerCase();
  const products = shop.list();
  const memo = (session.memo ??= {});

  const code = text.match(/\bP\d{6}[0-9A-F]{4}\b/i)?.[0];
  if (code) {
    const o = shop.order(code);
    say(o ? `Заказ ${o.code}: ${ORDER_STATUS[o.status].toLowerCase()}. Сумма ${money(o.total)}.` : 'Заказа с таким кодом нет. Проверьте код из подтверждения.');
    return;
  }
  if (/(прода(ть|м|ю)|зарегистр|выстав|sell|sotmoq)/i.test(t)) {
    act({ type: 'open_registration' });
    say('Открыл форму регистрации. Нужны название, фото, размеры и цена. После проверки пара появится в коллекции.');
    return;
  }
  if (/достав|deliver|yetkaz/i.test(t)) { say('По Ташкенту привезём за 1-2 дня, по Узбекистану за 3-5 дней. Доставка бесплатная, примерить можно при получении.'); return; }
  if (/возврат|вернуть|обмен|return/i.test(t)) { say('Неношеную пару можно обменять или вернуть в течение 10 дней.'); return; }
  if (/оплат|карт|налич|payme|click|pay|to.?lov/i.test(t)) { say('Оплата при получении, наличными или картой курьеру.'); return; }

  const size = Number(t.match(/\b(3[4-9]|4\d|50)\b(?!\s*(000|тыс|млн|%))/)?.[1]) || null;
  const mln = t.match(/(\d+(?:[.,]\d+)?)\s*(млн|миллион|mln)/);
  const budget = mln ? Number(mln[1].replace(',', '.')) * 1e6 : Number(t.replace(/(\d)\s(?=\d{3})/g, '$1').match(/\b(\d{6,8})\b/)?.[1]) || null;
  const purpose = PURPOSE.find(([, re]) => re.test(t))?.[0] ?? null;
  const named = products.find((p) => t.includes(p.short.toLowerCase()) || t.includes(p.name.toLowerCase()));

  if (size) memo.size = size;
  if (budget) memo.budget = budget;
  if (purpose) memo.purpose = purpose;
  const chosen = named ?? (memo.slug && shop.get(memo.slug));
  if (chosen && /(беру|клади|полож|добав|купл|olaman|add to cart)/i.test(t)) {
    const stock = sizesOf(chosen);
    if (!stock.includes(memo.size)) { say(`Какой размер ${chosen.short} положить? В наличии: ${stock.join(', ') || 'закончились'}.`); return; }
    act({ type: 'add_to_cart', slug: chosen.slug, size: memo.size });
    say(`${chosen.name}, размер ${memo.size}, уже в корзине. Осталось оформить заказ.`);
    return;
  }
  if (named) {
    memo.slug = named.slug;
    act({ type: 'show_product', slug: named.slug });
    say(`${named.name}: ${money(named.price)}. В наличии размеры ${sizesOf(named).join(', ') || 'закончились'}. ${named.description}`);
    return;
  }
  if (!size && !budget && !purpose) {
    say(memo.asked ? 'Напишите размер, бюджет или название модели, и я покажу подходящую пару.' : 'Я Макс, помогу с выбором. Для чего нужна пара: город, бег, зал или баскетбол? И какой у вас размер?');
    memo.asked = true;
    return;
  }
  const [best] = matchProducts(products, memo);
  if (!best) { say('В каталоге сейчас пусто. Загляните позже.'); return; }
  const p = best.product;
  memo.slug = p.slug;
  act({ type: 'show_product', slug: p.slug });
  const notes = [];
  if (!best.purposeMatch) notes.push(`именно для «${CATEGORIES[memo.purpose].toLowerCase()}» под ваши условия ничего нет`);
  if (!best.hasSize) notes.push(`размера ${memo.size} нет, есть ${sizesOf(p).join(', ')}`);
  if (!best.fits) notes.push('цена выше вашего бюджета');
  say(`Посмотрите ${p.name} за ${money(p.price)}. ${p.description}${notes.length ? ` Учтите: ${notes.join('; ')}.` : ''}${memo.size ? '' : ' Какой у вас размер?'}`);
}
