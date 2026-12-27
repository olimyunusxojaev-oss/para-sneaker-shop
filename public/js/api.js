import { post } from './util.js';

// Связь с сервером. Для GitHub Pages сборка подменяет этот файл на pages/api.js.
export const live = true;
export async function loadShop() {
  const r = await fetch('/api/shop');
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
export const match = (answers) => post('/api/match', answers);
export const order = (data) => post('/api/orders', data);
export const register = (data) => post('/api/register', data);

/** Ответ консультанта по частям: { t: текст } или { a: действие }. */
export async function* chat(session, text) {
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, text }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error);
  const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await rd.read();
    if (done) return;
    buf += value;
    const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) yield JSON.parse(l);
  }
}
