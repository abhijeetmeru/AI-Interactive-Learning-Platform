// Images as model input: an illustrative image-token formula and the data
// behind the course's sample restaurant bill.
//
// Real vision models cut an image into patches or tiles, turn each into
// vectors ("image tokens") with a vision encoder, and feed them to the
// language model alongside text tokens. Providers publish their own
// formulas for how many tokens an image costs; the one below uses made-up
// round numbers (ILLUSTRATIVE) — it shows the shape of the relationship
// (bigger image → more tiles → more tokens), not any provider's real numbers.

/** Illustrative: images are resized to fit `maxSide`, cut into `tile`×`tile` tiles; each tile costs `perTile` tokens plus a fixed `base`. */
export const ILLUSTRATIVE_IMAGE_COST = Object.freeze({ maxSide: 2000, tile: 500, perTile: 200, base: 50 });

/**
 * @param {{ width: number, height: number }} img pixels
 * @param {typeof ILLUSTRATIVE_IMAGE_COST} [cost]
 * @returns {{ width: number, height: number, tilesX: number, tilesY: number, tiles: number, tokens: number }}
 */
export function imageTokens({ width, height }, cost = ILLUSTRATIVE_IMAGE_COST) {
  if (!(width > 0 && height > 0)) throw new RangeError('width and height must be positive');
  const scale = Math.min(1, cost.maxSide / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const tilesX = Math.ceil(w / cost.tile);
  const tilesY = Math.ceil(h / cost.tile);
  return { width: w, height: h, tilesX, tilesY, tiles: tilesX * tilesY, tokens: cost.base + tilesX * tilesY * cost.perTile };
}

/** The sample bill: a fictional Pune café. Prices in rupees. */
export const SAMPLE_BILL = Object.freeze({
  id: 'acme-cafe-bill',
  restaurant: 'Chai & Chainrings Café, Baner, Pune',
  items: [
    { name: 'Masala chai × 2', amount: 120 },
    { name: 'Veg sandwich', amount: 180 },
    { name: 'Paneer wrap', amount: 220 },
    { name: 'Brownie', amount: 140 },
  ],
  taxRate: 0.05,
  width: 1200,
  height: 2200,
});

/** Subtotal, tax and total of a bill (rounded to whole rupees for tax). */
export function billTotals(bill = SAMPLE_BILL) {
  const subtotal = bill.items.reduce((s, i) => s + i.amount, 0);
  const tax = Math.round(subtotal * bill.taxRate);
  return { subtotal, tax, total: subtotal + tax };
}

/** What a vision model would "read" off the bill — used by the Mock LLM (simulated OCR). */
export function billAsText(bill = SAMPLE_BILL) {
  const t = billTotals(bill);
  return [bill.restaurant, ...bill.items.map((i) => `${i.name} ₹${i.amount}`), `Subtotal ₹${t.subtotal}`, `GST ${Math.round(bill.taxRate * 100)}% ₹${t.tax}`, `Total ₹${t.total}`].join('\n');
}
