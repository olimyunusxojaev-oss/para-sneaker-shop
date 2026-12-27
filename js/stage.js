import { $, $$, el, money, reduced, sizePicker } from './util.js';

const clamp = gsap.utils.clamp(0, 1);
const mix = (a, b, t) => a + (b - a) * t;
const ease = gsap.parseEase('power3.inOut');
const out = gsap.parseEase('power3.out');
/** Небольшая пауза в начале и конце перехода, чтобы пара успела «постоять» на сцене. */
const phase = (t) => ease(clamp((t - 0.1) / 0.8));

// Боковые кадры чуть наклоняем носком вниз, как у остальных пар.
const TILT = { 'air-max-1': -9, 'kyrie-7': -9, 'superrep-go': -10, 'free-rn-olive': 0 };

export function createStage(products, { onBuy }) {
  const root = $('.stage');
  const view = $('.stage-view');
  const nextBtn = $('.next');
  const N = products.length;
  const parts = products.map((p, i) => {
    const s = p.scene;
    const name = el('div', { class: 'scene-name' }, [...p.short].map((c) => el('span', {}, c === ' ' ? '\u00a0' : c)));
    const scene = el('div', { class: 'scene', style: { '--s-bg': s.bg, '--s-deep': s.deep, '--s-name': s.name, 'z-index': i } }, name);
    const img = el('img', { src: p.image, alt: '', decoding: 'async', fetchPriority: i < 2 ? 'high' : 'low' });
    const tilt = el('div', { class: 'shoe-tilt' }, img);
    const inner = el('div', { class: 'shoe-in' }, tilt);
    const shoe = el('div', { class: 'shoe' }, inner);
    const sizes = sizePicker(p);
    const copy = el('article', { class: 'copy', 'aria-label': p.name, style: { '--chip': s.ink, '--chip-t': s.deep } },
      el('div', {}, el('h2', {}, p.tagline), el('p', { class: 'desc' }, p.description)),
      el('div', {}, el('div', { class: 'price' }, money(p.price)), p.oldPrice && el('div', { class: 'old' }, money(p.oldPrice)), sizes,
        el('button', { class: 'btn', type: 'button', onclick: () => (sizes.value ? onBuy(p, sizes.value, img) : sizes.nudge()) }, 'В корзину')));
    $('.scenes').append(scene); $('.shoes').append(shoe); $('.copies').append(copy);
    gsap.set(img, { rotation: TILT[p.slug] ?? 0 });
    return { p, scene, name, chars: [...name.children], shoe, inner, tilt, img, copy, sizes };
  });

  const state = { p: 0 };
  let active = -1;
  let geo;
  function measure() {
    const w = view.clientWidth, h = view.clientHeight, small = matchMedia('(max-width:760px)').matches;
    geo = {
      w, h, small, th: small ? 0.2 : 0.2,
      tx: small ? w * 0.5 - 62 : w * 0.5 - Math.max(120, w * 0.085),
      ty: small ? h * 0.585 - h * 0.37 : h * 0.56 - h * 0.51,
    };
    geo.cx = w / 2 + geo.tx;
    geo.cy = small ? h * 0.585 : h * 0.56;
    geo.r = Math.hypot(Math.max(geo.cx, w - geo.cx), Math.max(geo.cy, h - geo.cy)) + 40;
    gsap.set(nextBtn, { left: geo.cx, top: geo.cy - (small ? 26 : 34) });
    for (const x of parts) {
      x.name.style.fontSize = '100px';
      // offset*, а не getBoundingClientRect: буквы могут быть сдвинуты анимацией
      const first = x.chars[0], last = x.chars.at(-1);
      const natural = last.offsetLeft + last.offsetWidth - first.offsetLeft;
      x.name.style.fontSize = `${Math.min((w * (small ? 0.94 : 0.93) / natural) * 100, h * (small ? 0.3 : 0.6))}px`;
    }
  }

  function render() {
    const p = state.p;
    parts.forEach((x, i) => {
      const d = p - i;
      const near = d > -2 && d < 1;
      const vis = near ? 'visible' : 'hidden';
      const on = d > -1 && d < 1;
      if (x.float && x.float.paused() === near) x.float.paused(!near); // спрятанные пары не тратят кадры
      const enter = d >= 0 ? 1 : d <= -1 ? 0 : phase(d + 1);
      const leave = d <= 0 ? 0 : d >= 1 ? 1 : phase(d);

      // фон: круг нового цвета раскрывается из превью
      gsap.set(x.scene, { visibility: on ? 'visible' : 'hidden' });
      if (on) {
        x.scene.style.clipPath = enter >= 1 || i === 0 ? 'none' : `circle(${(enter * geo.r).toFixed(1)}px at ${geo.cx}px ${geo.cy}px)`;
        x.chars.forEach((c, k) => {
          const t = i === 0 ? 1 : out(clamp((enter - 0.35 - k * 0.028) / 0.4));
          gsap.set(c, { yPercent: (1 - t) * 105, x: leave * -geo.w * 0.12 * (1 + k * 0.12) });
        });
      }

      // кроссовка: маленькая в углу, вылетает по дуге в центр и уходит влево вверх
      let s = 1, X = 0, Y = 0, R = 0;
      if (d < -1) { s = geo.th * out(clamp(d + 2)); X = geo.tx; Y = geo.ty; R = -18; }
      else if (d < 0) {
        const arc = Math.sin(Math.PI * enter);
        s = mix(geo.th, 1, enter) + arc * 0.16;
        X = mix(geo.tx, 0, enter); Y = mix(geo.ty, 0, enter) + arc * geo.h * 0.13; R = mix(-18, 0, enter) + arc * 26;
      } else if (d > 0) { s = 1 - leave * 0.35; X = -leave * geo.w * 0.85; Y = -leave * geo.h * 0.42; R = leave * -78; }
      gsap.set(x.shoe, { visibility: vis, x: X, y: Y, scale: s, rotation: R, zIndex: d < 0 ? 10 : 5 });

      const a = d < 0 ? clamp((enter - 0.72) / 0.28) : 1 - clamp(leave / 0.25);
      gsap.set(x.copy, { visibility: on && a > 0.01 ? 'visible' : 'hidden', opacity: on ? a : 0, y: d < 0 ? (1 - a) * 46 : -(1 - a) * 30 });
      x.copy.inert = a < 0.6 || !on;
    });
    const i = Math.min(N - 1, Math.floor(p + 0.5));
    const f = p - Math.floor(p);
    const idle = Math.max(1 - clamp(f / 0.2), clamp((f - 0.85) / 0.15));
    const more = i < N - 1;
    gsap.set(nextBtn, { opacity: more ? idle : 0, visibility: more && idle > 0.05 ? 'visible' : 'hidden' });
    if (i !== active) {
      active = i;
      const sc = parts[i].p.scene;
      for (const k of ['bg', 'deep', 'ink', 'name']) document.documentElement.style.setProperty(`--${k}`, sc[k]);
      $('meta[name=theme-color]').content = sc.bg;
      if (more) { $('b', nextBtn).textContent = parts[i + 1].p.short; nextBtn.setAttribute('aria-label', `Дальше: ${parts[i + 1].p.name}`); }
    }
  }

  let trigger = null;
  root.style.height = reduced ? '100svh' : `${100 + (N - 1) * 105}vh`;
  measure(); render();
  if (!reduced && N > 1) {
    trigger = gsap.to(state, {
      p: N - 1, ease: 'none', onUpdate: render,
      scrollTrigger: { trigger: root, start: 'top top', end: 'bottom bottom', scrub: 0.5,
        snap: { snapTo: 1 / (N - 1), inertia: false, duration: { min: 0.25, max: 0.8 }, delay: 0.09, ease: 'power2.inOut' } },
    }).scrollTrigger;
  }
  ScrollTrigger.addEventListener('refreshInit', () => { measure(); render(); });

  function goTo(slug, { instant = false } = {}) {
    const i = parts.findIndex((x) => x.p.slug === slug);
    if (i < 0) return false;
    if (!trigger) { state.p = i; render(); root.scrollIntoView(); return true; }
    const y = trigger.start + (trigger.end - trigger.start) * (i / (N - 1));
    if (instant) { window.scrollTo(0, y); ScrollTrigger.update(); trigger.animation.progress(i / (N - 1)); trigger.getTween?.()?.progress(1); return true; }
    const o = { y: window.scrollY };
    gsap.to(o, { y, duration: gsap.utils.clamp(0.9, 2.4, Math.abs(y - o.y) / 1800), ease: 'power2.inOut', onUpdate: () => window.scrollTo(0, o.y) });
    return true;
  }
  nextBtn.addEventListener('click', () => { const n = parts[active + 1]; if (n) goTo(n.p.slug); });

  // лёгкое парение и наклон за курсором
  if (!reduced) {
    parts.forEach((x, i) => { x.float = gsap.to(x.tilt, { y: -16, rotation: 1.4, duration: 2.6 + (i % 3) * 0.3, ease: 'sine.inOut', yoyo: true, repeat: -1 }); });
    render();
    if (matchMedia('(pointer: fine)').matches) {
      const movers = parts.map((x) => ({ rx: gsap.quickTo(x.inner, 'rotationX', { duration: 0.7, ease: 'power3' }), ry: gsap.quickTo(x.inner, 'rotationY', { duration: 0.7, ease: 'power3' }), x: gsap.quickTo(x.inner, 'x', { duration: 0.9, ease: 'power3' }) }));
      view.addEventListener('pointermove', (e) => {
        const m = movers[active]; if (!m) return;
        const nx = e.clientX / geo.w - 0.5, ny = e.clientY / geo.h - 0.5;
        m.ry(nx * 26); m.rx(ny * -18); m.x(nx * 34);
      });
    }
  }
  function intro() {
    if (reduced) return;
    const x = parts[active];
    gsap.timeline()
      .from(x.chars, { yPercent: 110, duration: 0.9, stagger: 0.045, ease: 'power4.out' }, 0)
      .from(x.img, { y: () => -geo.h * 1.05, rotation: '+=70', duration: 1.25, ease: 'back.out(1.15)' }, 0.12)
      .from([...x.copy.children], { y: 60, opacity: 0, duration: 0.7, stagger: 0.12, ease: 'power3.out' }, 0.75);
  }
  return { goTo, intro, has: (slug) => parts.some((x) => x.p.slug === slug), pickSize: (s) => parts.forEach((x) => x.sizes.pick(s)) };
}

/** Три ракурса одной пары: при прокрутке один перетекает в другой. */
export function createTurn() {
  const imgs = $$('.turn-shoe img');
  const facts = $$('.turn-facts li');
  if (reduced) return;
  gsap.set(imgs, { xPercent: -50, yPercent: -50 });
  gsap.set(imgs.slice(1), { opacity: 0 });
  gsap.set(facts.slice(1), { autoAlpha: 0, y: 50 });
  const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: '.turn', start: 'top top', end: 'bottom bottom', scrub: 0.6 } });
  tl.fromTo(imgs[0], { rotation: 7, scale: 0.86 }, { rotation: -4, scale: 1, duration: 1 }, 0)
    .to(imgs[0], { rotation: -34, scale: 0.92, duration: 0.7, ease: 'power1.in' }, 1)
    .to(imgs[0], { opacity: 0, duration: 0.16 }, 1.5)
    .fromTo(imgs[1], { rotation: 16, scale: 0.94 }, { rotation: 0, scale: 1.04, duration: 0.7, ease: 'power1.out' }, 1.45)
    .to(imgs[1], { opacity: 1, duration: 0.14 }, 1.45)
    .to(imgs[1], { rotation: -14, scale: 1, duration: 0.6, ease: 'power1.in' }, 2.35)
    .to(imgs[1], { opacity: 0, duration: 0.16 }, 2.82)
    .fromTo(imgs[2], { rotation: 12, scale: 0.94, y: 20 }, { rotation: -6, scale: 1.1, y: -30, duration: 1.1, ease: 'power1.out' }, 2.76)
    .to(imgs[2], { opacity: 1, duration: 0.14 }, 2.76)
    .to(facts[0], { autoAlpha: 0, y: -50, duration: 0.3 }, 1.15)
    .to(facts[1], { autoAlpha: 1, y: 0, duration: 0.3 }, 1.6)
    .to(facts[1], { autoAlpha: 0, y: -50, duration: 0.3 }, 2.4)
    .to(facts[2], { autoAlpha: 1, y: 0, duration: 0.3 }, 2.95);
}
