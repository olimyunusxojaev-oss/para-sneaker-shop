import { $, $$, el, money, reduced, sizesOf, store } from './util.js';
import { match } from './api.js';

/** Вход: Макс спрашивает, что нужно, а неподходящие пары выбывают из ряда. */
export function createGate({ products, categories, stage, onEnter, chat }) {
  const gate = $('.gate'), q = $('.gate-q'), opts = $('.gate-opts'), line = $('.gate-line'), free = $('.gate-free');
  const page = [$('.nav'), $('main'), $('.foot'), $('.ask')];
  const pool = products.filter((p) => p.cutout);
  let answers = {}, opener = null, left = [];

  function lineup(keep) {
    const imgs = $$('img', line);
    const gone = imgs.filter((i) => !keep.some((p) => p.slug === i.dataset.slug));
    left = keep;
    const settle = () => {
      const st = reduced ? null : Flip.getState(imgs.filter((i) => !gone.includes(i)));
      gone.forEach((i) => i.remove());
      line.classList.toggle('few', keep.length > 1 && keep.length < 4); line.classList.toggle('one', keep.length === 1);
      if (st) Flip.from(st, { duration: 0.55, ease: 'back.out(1.3)' });
    };
    if (reduced || !gone.length) return settle();
    gsap.to(gone, { yPercent: 130, rotation: () => gsap.utils.random(-50, 50), duration: 0.45, stagger: 0.05, ease: 'back.in(1.6)', onComplete: settle });
  }
  function step(question, buttons, withInput = false) {
    q.textContent = question;
    opts.replaceChildren(...buttons.map(([label, fn, alt]) => el('button', { type: 'button', class: alt ? 'alt' : '', onclick: fn }, label)));
    free.hidden = !withInput;
    if (!reduced) {
      gsap.from(q, { y: 40, opacity: 0, duration: 0.45, ease: 'power3.out' });
      gsap.from(opts.children, { y: 26, opacity: 0, duration: 0.35, stagger: 0.035, ease: 'power3.out', delay: 0.1, clearProps: 'all' });
    }
    q.focus({ preventScroll: true });
  }
  const askStart = () => step('Что вам нужно сегодня?', [
    ['Ищу себе пару', askPurpose], ['Хочу зарегистрировать свою', () => leave({ to: 'sell' }), true],
  ], true);
  function askPurpose() {
    const cats = Object.entries(categories).filter(([k]) => pool.some((p) => p.category === k));
    step('Где будете в них ходить?', cats.map(([k, v]) => [v, () => { answers.purpose = k; lineup(pool.filter((p) => p.category === k)); askSize(); }]));
  }
  function askSize() {
    const all = [...new Set(pool.flatMap(sizesOf))].sort((a, b) => a - b);
    step('Какой у вас размер?', [...all.map((s) => [String(s), () => { answers.size = s; const k = left.filter((p) => sizesOf(p).includes(s)); if (k.length) lineup(k); askBudget(); }]), ['Не знаю', askBudget, true]]);
  }
  function askBudget() {
    step('На какой бюджет смотрим?', [...[1500000, 1800000, 2100000].map((b) => [`До ${money(b)}`, () => { answers.budget = b; result(); }]), ['Не важно', result, true]]);
  }
  async function result() {
    let best;
    try { best = (await match(answers)).matches[0]; } catch { best = null; }
    const p = products.find((x) => x.slug === best?.slug) ?? left[0] ?? pool[0];
    const miss = best && [!best.purposeMatch && 'назначение другое', !best.hasSize && `есть ${sizesOf(p).join(', ')}`, !best.fits && 'цена выше бюджета'].filter(Boolean);
    if (!$$('img', line).some((i) => i.dataset.slug === p.slug) && p.cutout) line.append(el('img', { src: p.image, alt: '', 'data-slug': p.slug }));
    lineup([p]);
    step(miss?.length ? `Ближе всего ${p.short}, но ${miss.join(', ')}` : `Ваша пара: ${p.short}`, [
      ['Показать на витрине', () => leave({ product: p })], ['Начать заново', () => { reset(); askPurpose(); }, true]]);
  }
  function reset() {
    answers = {};
    line.className = 'gate-line';
    line.replaceChildren(...pool.map((p) => el('img', { src: p.image, alt: '', 'data-slug': p.slug })));
    left = pool;
  }
  function leave({ product = null, to = null, text = null } = {}) {
    store.set('para:gate', 1);
    document.body.classList.remove('lock'); page.forEach((n) => { n.inert = false; });
    ScrollTrigger.refresh();
    if (answers.size) stage.pickSize(answers.size);
    if (product && !stage.goTo(product.slug, { instant: true })) to = 'collection';
    if (to) $(`#${to}`).scrollIntoView();
    const done = () => { gate.hidden = true; gate.style.clipPath = ''; document.removeEventListener('keydown', esc); if (!text) (opener ?? $('.logo')).focus({ preventScroll: true }); };
    if (text) chat.send(text); // не ждём анимацию: ответ придёт раньше
    if (reduced) return done();
    gsap.fromTo(gate, { clipPath: 'inset(0% 0% 0% 0% round 0px)' }, { clipPath: 'inset(0% 0% 100% 0% round 60px)', duration: 0.8, ease: 'power4.inOut', onComplete: done });
    if (!to) gsap.delayedCall(0.3, onEnter);
  }
  const esc = (e) => { if (e.key === 'Escape') leave(); };
  function open(from = null) {
    opener = from; reset();
    gate.hidden = false; document.body.classList.add('lock'); page.forEach((n) => { n.inert = true; });
    document.addEventListener('keydown', esc);
    askStart();
    if (!reduced) gsap.from(line.children, { y: 260, rotation: () => gsap.utils.random(-30, 30), duration: 0.9, stagger: 0.07, ease: 'back.out(1.2)', delay: 0.15 });
  }
  $('.gate-skip').addEventListener('click', () => leave());
  free.addEventListener('submit', (e) => { e.preventDefault(); const t = free.elements.text.value.trim(); if (t) { free.reset(); leave({ text: t }); } else free.elements.text.focus(); });
  $$('[data-open-gate]').forEach((b) => b.addEventListener('click', () => open(b)));
  return { open };
}
