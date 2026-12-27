import { $, $$, el, money, reduced, sizePicker, sizesOf, store, tint, toast } from './util.js';
import { live, order, register } from './api.js';

const KEY = 'para:cart';
export function createShop({ products, categories, bot }) {
  const by = (slug) => products.find((p) => p.slug === slug);
  let cart = store.get(KEY, []).filter((l) => by(l.slug)?.stock[l.size] > 0);
  const save = () => {
    store.set(KEY, cart);
    const n = cart.reduce((s, l) => s + l.qty, 0);
    const b = $('[data-cart-count]'); b.textContent = n; b.hidden = !n;
  };
  save();

  /* ---- корзина ---- */
  const dlg = $('.cart');
  const closeOnBackdrop = (d) => d.addEventListener('click', (e) => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
  const closeBtn = (d) => el('button', { type: 'button', class: 'x', 'aria-label': 'Закрыть', onclick: () => d.close() });
  closeOnBackdrop(dlg);
  $('[data-open-cart]').addEventListener('click', openCart);

  function add(p, size, from) {
    const line = cart.find((l) => l.slug === p.slug && l.size === size);
    const have = line?.qty ?? 0;
    if (have >= Math.min(5, p.stock[size] ?? 0)) { toast(have ? 'Больше таких пар нет' : 'Этот размер закончился'); return false; }
    if (line) line.qty += 1; else cart.push({ slug: p.slug, size, qty: 1 });
    save(); fly(from);
    toast(`${p.short}, ${size}: в корзине`);
    return true;
  }
  /** Кроссовка улетает в корзину, чтобы было видно, куда она попала. */
  function fly(img) {
    if (!img || reduced) return;
    const a = img.getBoundingClientRect(), b = $('[data-open-cart]').getBoundingClientRect();
    const c = img.cloneNode();
    c.removeAttribute('style');
    Object.assign(c.style, { position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, objectFit: 'contain', zIndex: 90, pointerEvents: 'none', maxWidth: 'none' });
    (img.closest('dialog') ?? document.body).append(c);
    gsap.timeline({ onComplete: () => c.remove() })
      .to(c, { x: b.left + b.width / 2 - a.left - a.width / 2, duration: 0.8, ease: 'power1.in' }, 0)
      .to(c, { y: b.top + b.height / 2 - a.top - a.height / 2, duration: 0.8, ease: 'back.in(1.3)' }, 0)
      .to(c, { scale: 0.06, rotation: -200, duration: 0.8, ease: 'power2.in' }, 0)
      .fromTo('[data-open-cart]', { scale: 1 }, { scale: 1.16, duration: 0.14, yoyo: true, repeat: 1 }, 0.76);
  }

  function openCart() { drawCart(); if (!dlg.open) dlg.showModal(); if (!reduced) gsap.fromTo(dlg, { xPercent: 100 }, { xPercent: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform' }); }
  const saved = { name: '', phone: '', address: '' };
  function drawCart() {
    if (!cart.length) {
      dlg.replaceChildren(closeBtn(dlg), el('h2', {}, 'Корзина пуста'), el('p', {}, 'Выберите пару и размер на витрине или спросите Макса.'),
        el('button', { class: 'btn', type: 'button', style: { 'margin-top': '24px' }, onclick: () => { dlg.close(); $('#collection').scrollIntoView(); } }, 'К коллекции'));
      return;
    }
    const total = cart.reduce((s, l) => s + by(l.slug).price * l.qty, 0);
    const field = (label, name, extra) => el('label', { class: 'f' }, el('span', {}, label), el('input', { name, required: true, value: saved[name], oninput: (e) => { saved[name] = e.target.value; e.target.removeAttribute('aria-invalid'); }, ...extra }));
    const err = el('p', { class: 'err', role: 'alert' });
    const btn = el('button', { class: 'btn', type: 'submit' }, 'Заказать');
    dlg.replaceChildren(closeBtn(dlg), el('h2', {}, 'Корзина'),
      ...cart.map((l) => { const p = by(l.slug); return el('div', { class: 'line', style: tint(p) }, el('img', { src: p.image, alt: '' }),
        el('div', {}, el('b', {}, p.short), `Размер ${l.size}${l.qty > 1 ? `, ${l.qty} шт.` : ''}`, el('br'), money(p.price * l.qty)),
        el('button', { type: 'button', class: 'x', style: { position: 'relative', inset: 'auto' }, 'aria-label': `Убрать ${p.name}`, onclick: () => { cart = cart.filter((x) => x !== l); save(); drawCart(); } })); }),
      el('div', { class: 'sum' }, 'Итого, доставка бесплатно', el('b', {}, money(total))),
      !live ? viaBot() : el('form', { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); err.textContent = ''; btn.disabled = true; btn.textContent = 'Оформляем';
        try {
          const o = await order({ items: cart, ...saved });
          for (const l of cart) { const p = by(l.slug); p.stock[l.size] -= l.qty; }
          cart = []; save(); drawDone(o);
        } catch (x) {
          err.textContent = x.message; btn.disabled = false; btn.textContent = 'Заказать';
          const bad = $(`[name="${CSS.escape(x.field || '-')}"]`, dlg); bad?.setAttribute('aria-invalid', 'true'); bad?.focus();
        }
      } },
      field('Имя', 'name', { autocomplete: 'name', maxLength: 80 }),
      field('Телефон', 'phone', { type: 'tel', autocomplete: 'tel', placeholder: '+998 90 123 45 67' }),
      field('Адрес доставки', 'address', { autocomplete: 'street-address', placeholder: 'Город, улица, дом', maxLength: 300 }),
      err, btn, el('p', { class: 'note' }, 'Оплата при получении, после примерки.')));
  }
  /** Без сервера заказ принимает бот: по ссылке он сразу открывает нужную пару. */
  function viaBot() {
    const pairs = [...new Map(cart.map((l) => [l.slug, by(l.slug)])).values()];
    return el('div', { class: 'via-bot' }, el('p', {}, 'Заказ оформляется в Telegram: бот спросит размер, адрес и сообщит о доставке.'),
      ...pairs.map((p) => el('a', { class: 'btn', href: `https://t.me/${bot}?start=p_${p.slug}`, target: '_blank', rel: 'noopener' }, pairs.length > 1 ? `Заказать ${p.short}` : 'Оформить в Telegram')),
      el('p', { class: 'note' }, 'Оплата при получении, после примерки.'));
  }
  function drawDone(o) {
    dlg.replaceChildren(closeBtn(dlg), el('h2', {}, 'Заказ принят'),
      el('p', {}, 'Сохраните код. По нему Макс подскажет, где заказ.'),
      el('div', { class: 'code' }, o.code),
      ...o.items.map((i) => el('p', {}, `${i.name}, размер ${i.size}`)),
      el('div', { class: 'sum' }, 'К оплате при получении', el('b', {}, money(o.total))),
      bot ? el('a', { class: 'btn', href: `https://t.me/${bot}?start=o_${o.code}`, target: '_blank', rel: 'noopener' }, 'Следить в Telegram')
        : el('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Вернуться к витрине'));
  }

  /* ---- окно товара ---- */
  const pd = $('.product');
  closeOnBackdrop(pd);
  function openProduct(p) {
    const sizes = sizePicker(p);
    const img = el('img', { src: p.image, alt: p.name });
    pd.classList.toggle('photo', !p.cutout);
    for (const [k, v] of Object.entries({ ...tint(p), '--chip': p.scene.ink, '--chip-t': p.scene.bg })) pd.style.setProperty(k, v);
    const sold = !sizesOf(p).length;
    pd.replaceChildren(closeBtn(pd), el('div', { class: 'big' }, img),
      el('div', { class: 'info' }, el('h2', {}, p.name), el('p', {}, p.description || 'Продавец не добавил описание.'),
        el('div', { class: 'price' }, money(p.price)), p.oldPrice && el('div', { class: 'old' }, money(p.oldPrice)), sizes,
        el('button', { class: 'btn', type: 'button', disabled: sold, onclick: () => { if (!sizes.value) return sizes.nudge(); if (add(p, sizes.value)) { pd.close(); openCart(); } } }, sold ? 'Закончились' : 'В корзину')));
    if (!pd.open) pd.showModal();
    if (!reduced) {
      gsap.fromTo(pd, { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power3.out', clearProps: 'transform,opacity' });
      if (p.cutout) gsap.from(img, { x: -180, rotation: -36, scale: 0.7, duration: 0.8, ease: 'back.out(1.4)' });
    }
  }

  /* ---- коллекция ---- */
  const grid = $('.grid');
  const tiles = products.map((p) => el('button', { type: 'button', class: `tile${p.cutout ? '' : ' photo'}`, style: tint(p), 'data-cat': p.category, onclick: () => openProduct(p) },
    el('span', { class: 'pic' }, el('img', { src: p.image, alt: '', loading: 'lazy' })),
    el('span', { class: 'tile-row' }, el('b', {}, p.name), el('span', {}, p.oldPrice && el('s', {}, money(p.oldPrice)), money(p.price)))));
  grid.append(...tiles);
  const used = Object.entries(categories).filter(([k]) => products.some((p) => p.category === k));
  const filters = $('.filters');
  for (const [k, label] of [['all', 'Все'], ...used]) {
    filters.append(el('button', { type: 'button', 'aria-pressed': String(k === 'all'), onclick: (e) => {
      $$('button', filters).forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      const before = reduced ? null : Flip.getState(tiles);
      const show = tiles.filter((t) => k === 'all' || t.dataset.cat === k);
      // Убираем лишние плитки из сетки, иначе раскладка считает и скрытые.
      grid.replaceChildren(...show);
      if (before) Flip.from(before, { targets: show, duration: 0.6, ease: 'power3.inOut', onEnter: (n) => gsap.fromTo(n, { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.4 }), onComplete: () => ScrollTrigger.refresh() });
      else ScrollTrigger.refresh();
    } }, label));
  }
  return { add, openCart, openProduct, by, products };
}

/* ---- регистрация товара ---- */
export function createSellForm({ categories, products, bot }) {
  const form = $('.sell-form');
  if (!live) {
    const p = products.at(-1);
    form.replaceChildren($('h2', form), el('p', { class: 'lead' }, 'Отправьте боту название, размеры, цену и фото. Мы проверим товар, и он появится в продаже.'),
      el('a', { class: 'btn', href: `https://t.me/${bot}?start=sell`, target: '_blank', rel: 'noopener' }, 'Зарегистрировать в Telegram'));
    const img = $('.preview-photo img'); img.src = `img/cards/${p.slug}.jpg`; img.hidden = false; img.nextElementSibling.hidden = true;
    $('[data-pv-name]').textContent = p.name; $('[data-pv-price]').textContent = money(p.price); $('[data-pv-sizes]').textContent = `Размеры: ${sizesOf(p).join(', ')}`;
    return;
  }
  const err = $('.err', form);
  const picked = new Set();
  let photo = '';
  form.category.append(...Object.entries(categories).map(([k, v]) => el('option', { value: k }, v)));
  const digits = () => Number(form.price.value.replace(/\D/g, ''));
  const preview = () => {
    $('[data-pv-name]').textContent = form.name.value || 'Ваша модель';
    $('[data-pv-price]').textContent = digits() ? money(digits()) : '';
    $('[data-pv-sizes]').textContent = picked.size ? `Размеры: ${[...picked].sort((a, b) => a - b).join(', ')}` : '';
  };
  form.addEventListener('input', (e) => {
    e.target.removeAttribute('aria-invalid');
    if (e.target === form.price) form.price.value = digits() ? digits().toLocaleString('ru-RU') : '';
    preview();
  });
  const row = $('[data-sell-sizes]');
  for (let s = 36; s <= 46; s++) row.append(el('button', { type: 'button', 'aria-pressed': 'false', onclick: (e) => { const on = !picked.has(s); on ? picked.add(s) : picked.delete(s); e.currentTarget.setAttribute('aria-pressed', String(on)); preview(); } }, String(s)));

  const file = form.photo, label = $('.file em'), pv = $('.preview-photo img');
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    err.textContent = '';
    try {
      // Сжимаем в браузере: быстрее отправка, и координаты съёмки из фото не уходят на сервер.
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      photo = c.toDataURL('image/jpeg', 0.86);
      pv.src = photo; pv.hidden = false; pv.nextElementSibling.hidden = true; label.textContent = `${f.name}. Выбрать другое`;
    } catch { photo = ''; err.textContent = 'Этот файл не открывается как фото. Выберите JPG, PNG или WebP.'; }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const btn = $('button[type=submit]', form); btn.disabled = true; btn.textContent = 'Отправляем';
    try {
      await register({ name: form.name.value, category: form.category.value, price: digits() || undefined, sizes: [...picked], description: form.description.value, contact: form.contact.value, photo });
      form.reset(); picked.clear(); photo = ''; $$('button', row).forEach((b) => b.setAttribute('aria-pressed', 'false'));
      pv.hidden = true; pv.nextElementSibling.hidden = false; label.textContent = 'Выбрать фото'; preview();
      toast('Товар зарегистрирован, ждёт проверки');
    } catch (x) {
      err.textContent = x.message;
      const bad = x.field && form.elements.namedItem(x.field); if (bad) { bad.setAttribute('aria-invalid', 'true'); bad.focus(); }
    } finally { btn.disabled = false; btn.textContent = 'Зарегистрировать товар'; }
  });
}
