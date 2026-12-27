import { $, el, money, reduced, tint } from './util.js';

export function createChat({ ai, shop, stage }) {
  const box = $('.chat'), log = $('.chat-log'), form = $('.chat-form'), ask = $('.ask'), hints = $('.chat-hints');
  const session = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  let busy = false, greeted = false;
  $('[data-chat-mode]').textContent = ai ? 'AI-консультант' : 'Отвечает по каталогу';
  const down = () => { log.scrollTop = log.scrollHeight; };
  const bubble = (text, me) => { const m = el('p', { class: `m${me ? ' me' : ''}` }, text); log.append(m); if (!reduced) gsap.from(m, { y: 16, opacity: 0, duration: 0.25 }); down(); return m; };

  function open() {
    if (box.hidden) {
      box.hidden = false; ask.hidden = true;
      if (!reduced) gsap.fromTo(box, { y: 60, opacity: 0, scale: 0.94, transformOrigin: '100% 100%' }, { y: 0, opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.4)', clearProps: 'transform' });
    }
    if (!greeted) {
      greeted = true;
      bubble('Я Макс. Подберу пару, подскажу размер или найду ваш заказ по коду.');
      for (const h of ['Подбери для бега', 'Как быстро доставите?', 'Хочу продать пару']) hints.append(el('button', { type: 'button', onclick: () => send(h) }, h));
    }
    form.elements.text.focus({ preventScroll: true });
  }
  function close() { box.hidden = true; ask.hidden = false; ask.focus({ preventScroll: true }); }
  ask.addEventListener('click', open);
  $('[data-close-chat]').addEventListener('click', close);
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  function act(a) {
    const p = a.slug && shop.by(a.slug);
    if (a.type === 'open_registration') { $('#sell').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); return; }
    if (!p) return;
    if (a.type === 'show_product') {
      const look = () => { if (!stage.goTo(p.slug)) shop.openProduct(p); else if (innerWidth <= 760) close(); };
      log.append(el('button', { type: 'button', class: 'chat-prod', style: tint(p), 'aria-label': `Показать ${p.name}`, onclick: look },
        el('img', { src: p.image, alt: '' }), el('span', {}, el('b', {}, p.short), money(p.price))));
      if (innerWidth > 760) stage.goTo(p.slug);
      down();
    }
    if (a.type === 'add_to_cart') shop.add(p, a.size);
  }

  async function send(text) {
    text = text.trim(); if (!text || busy) return;
    open(); hints.replaceChildren(); busy = true;
    bubble(text, true); form.reset();
    const wait = el('p', { class: 'm wait', 'aria-label': 'Макс печатает' }, el('i'), el('i'), el('i')); log.append(wait); down();
    let m = null;
    const say = (t) => { wait.remove(); if (!m) m = bubble(''); m.textContent += t; down(); };
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, text }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += value;
        const lines = buf.split('\n'); buf = lines.pop();
        for (const l of lines) { const e = JSON.parse(l); if (e.t) say(e.t); if (e.a) { m = null; act(e.a); } }
      }
      if (!log.lastElementChild || log.lastElementChild === wait) say('Не получил ответа. Повторите вопрос, пожалуйста.');
    } catch (e) { say(e instanceof TypeError || !e.message ? 'Нет связи с магазином. Проверьте интернет и повторите.' : e.message); }
    finally { wait.remove(); busy = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); send(form.elements.text.value); });
  return { open, send };
}
