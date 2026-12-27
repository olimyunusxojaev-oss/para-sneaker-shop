export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const money = (n) => `${Number(n).toLocaleString('ru-RU')}\u00a0сум`;
export const sizesOf = (p) => Object.keys(p.stock).map(Number).filter((s) => p.stock[s] > 0).sort((a, b) => a - b);

/** Элемент без innerHTML: названия товаров приходят от продавцов, вставляем их только как текст. */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') for (const [a, b] of Object.entries(v)) n.style.setProperty(a, b);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}
export const tint = (p) => ({ '--t-bg': p.scene.bg, '--t-ink': p.scene.ink });
export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};
export async function post(url, body) {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw Object.assign(new Error('Нет связи с магазином. Проверьте интернет и повторите.'), { field: '' }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Не получилось. Попробуйте ещё раз.'), { field: d.field });
  return d;
}
let timer;
export function toast(text) {
  const t = $('.toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 2600);
}
/** Кнопки размеров. Выбор хранится в самом узле: node.value */
export function sizePicker(p) {
  const row = el('div', { class: 'sizes', role: 'group', 'aria-label': 'Размер EU' });
  row.value = null;
  for (const s of Object.keys(p.stock).map(Number).sort((a, b) => a - b)) {
    row.append(el('button', { type: 'button', disabled: !p.stock[s], 'aria-pressed': 'false', onclick: (e) => row.pick(s, e.currentTarget) }, el('span', {}, String(s))));
  }
  row.pick = (s, b = $$('button', row).find((x) => x.textContent === String(s))) => {
    if (!b || b.disabled) return;
    $$('button', row).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    row.value = s;
  };
  row.nudge = () => { if (!reduced) gsap.fromTo(row.children, { y: 0 }, { y: -9, duration: 0.14, stagger: 0.035, yoyo: true, repeat: 1, ease: 'power2.out' }); toast('Сначала выберите размер'); };
  return row;
}
