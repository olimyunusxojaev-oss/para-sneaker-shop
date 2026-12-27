// Чистые функции без базы: ими пользуются и сервер, и версия сайта для GitHub Pages.
export const ORDER_STATUS = {
  new: 'Принят',
  paid: 'Оплачен',
  packed: 'Собран',
  shipped: 'В пути',
  done: 'Доставлен',
  cancelled: 'Отменён',
};
export const money = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0сум`;
export const sizesOf = (p) => Object.entries(p.stock).filter(([, q]) => q > 0).map(([s]) => Number(s)).sort((a, b) => a - b);
