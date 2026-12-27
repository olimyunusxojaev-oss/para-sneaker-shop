import { $, $$, el, money, reduced, store } from './util.js';
import { createStage, createTurn } from './stage.js';
import { createShop, createSellForm } from './shop.js';
import { createChat } from './chat.js';
import { createGate } from './gate.js';

gsap.registerPlugin(ScrollTrigger, Flip);
history.scrollRestoration = 'manual';

async function start() {
  const [data] = await Promise.all([
    fetch('/api/shop').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    document.fonts.load('900 100px "Sofia XC"', 'Air Пара').catch(() => {}),
  ]);
  const shop = createShop(data);
  const stage = createStage(data.products.filter((p) => p.cutout), { onBuy: (p, size, img) => shop.add(p, size, img) });
  createTurn();
  createSellForm(data.categories);
  const chat = createChat({ ai: data.ai, shop, stage });
  const gate = createGate({ ...data, stage, chat, onEnter: () => stage.intro() });

  // ссылки на бота показываем, только когда он действительно запущен
  $$('[data-bot-link]').forEach((a) => { a.hidden = !data.bot; if (data.bot) a.href = `https://t.me/${data.bot}`; });
  $('[data-bot-off]').hidden = Boolean(data.bot);
  $('[data-phone-price]').textContent = money(shop.by('kyrie-7')?.price ?? 0);
  const people = [...new Map(data.products.filter((p) => p.credit).map((p) => [p.credit.author, p.credit])).values()];
  people.forEach((c, i) => $('[data-credits]').append(i ? ', ' : '', el('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.author)));

  // цвет меню под каждым разделом
  const navTheme = [['.turn', '#3b1204', '#ffb79d'], ['.collection', '#17181b', '#e6e6ea'], ['.telegram', '#0d2230', '#a9d3ee'], ['.sell', '#1b2606', '#cdf06a'], ['.foot', '#e9f6c4', '#33450f']];
  const nav = $('.nav');
  const zones = navTheme.map(([sel, ink, bg]) => ({ node: $(sel), ink, bg }));
  let zone;
  const paint = () => {
    const now = zones.findLast((z) => z.node.getBoundingClientRect().top <= 44) ?? null;
    if (now === zone) return;
    zone = now;
    for (const [k, v] of [['--nav', now?.ink], ['--nav-bg', now?.bg]]) v ? nav.style.setProperty(k, v) : nav.style.removeProperty(k);
  };
  addEventListener('scroll', paint, { passive: true });
  ScrollTrigger.addEventListener('refresh', paint);

  if (!reduced) {
    gsap.from('.phone-chat .m', { y: 40, opacity: 0, scale: 0.9, duration: 0.45, stagger: 0.45, ease: 'back.out(1.5)', scrollTrigger: { trigger: '.phone', start: 'top 70%', once: true } });
    gsap.from('.foot-logo', { yPercent: 70, ease: 'none', scrollTrigger: { trigger: '.foot', start: 'top bottom', end: 'bottom bottom', scrub: true } });
  }
  ScrollTrigger.refresh();
  addEventListener('load', () => ScrollTrigger.refresh());

  if (store.get('para:gate', 0)) stage.intro(); else gate.open();
}
start().catch((e) => {
  console.error(e);
  $('.copies').append(el('div', { style: { position: 'absolute', inset: '40% 0 auto', 'text-align': 'center' } }, el('p', {}, 'Витрина не загрузилась. Обновите страницу.')));
});
