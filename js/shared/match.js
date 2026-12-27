import { sizesOf } from './format.js';

/** Подбор пары по ответам на входе. Возвращает товары от лучшего к худшему. */
export function matchProducts(products, { purpose, size, budget } = {}) {
  return products
    .map((p) => {
      const hasSize = !size || sizesOf(p).includes(Number(size));
      const fits = !budget || p.price <= Number(budget);
      const score = (purpose && p.category === purpose ? 4 : 0) + (hasSize ? 3 : 0) + (fits ? 2 : 0);
      return { product: p, score, hasSize, fits, purposeMatch: !purpose || p.category === purpose };
    })
    .sort((a, b) => b.score - a.score || a.product.price - b.product.price);
}
