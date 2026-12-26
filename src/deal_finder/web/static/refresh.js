// Refresh the shops a few at a time. Each shop is its own request, so every
// request stays well inside a hosted function's time limit, and each shop's
// own pages are still read one at a time.
//
// Shops sometimes turn away the hosted app, because it shares its address with
// thousands of others. This page then reads that shop's public feed itself,
// at the same pace.

import { api } from "./ui.js";

const PAGE_SIZE = 250;
const MAX_PAGES = 40;
const PACE = 500; // ms: at most one request to a shop in this time

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

// The shops that take longest start first, so none is left running alone at
// the end: the sale listings, then shops never read, then the biggest.
export function slowestFirst(keys, stores) {
  const weight = (key) => {
    const s = stores.find((x) => x.key === key);
    return s?.kind === "listing" ? 1e9 : s?.products || 1e6;
  };
  return [...keys].sort((a, b) => weight(b) - weight(a));
}

// Only what the app reads: a page of full descriptions and photos is too big to send.
export function slim(p) {
  return {
    id: p.id, handle: p.handle, title: p.title, vendor: p.vendor, product_type: p.product_type, tags: p.tags,
    body_html: (p.body_html || "").replace(/<[^<>]*>/g, " ").replace(/\s+/g, " "),
    options: (p.options || []).map(({ name, values }) => ({ name, values })),
    variants: (p.variants || []).map(({ option1, option2, option3, price, compare_at_price, available }) =>
      ({ option1, option2, option3, price, compare_at_price, available })),
    images: (p.images || []).slice(0, 1).map(({ src }) => ({ src })),
  };
}

const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });

// Saved only once the whole shop is read: a part would look like the rest had sold out.
async function readHere(key, feed) {
  const found = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const next = Date.now() + PACE;
    const r = await fetch(`${feed}?limit=${PAGE_SIZE}&page=${page}`, { credentials: "omit" });
    if (!r.ok) throw new Error(`The shop answered ${r.status}`);
    const { products } = await r.json();
    if (products.length) found.push(...await post(`/sync/${key}/page`, { products: products.map(slim) }));
    if (products.length < PAGE_SIZE) break;
    await pause(next - Date.now());
  }
  return post(`/sync/${key}/save`, { products: found });
}

async function refreshShop(key) {
  const r = await post(`/sync/${key}`, {});
  return r.feed ? readHere(key, r.feed) : r;
}

// Returns how many shops failed; Stores says why.
export async function refreshShops(keys, { parallel, updater, onchange }) {
  const queue = [...keys];
  let failed = 0;
  async function worker() {
    for (let key = queue.shift(); key; key = queue.shift()) {
      updater.current.add(key);
      onchange();
      const r = await refreshShop(key).catch(() => null);
      if (!r || r.error) failed++;
      updater.current.delete(key);
      updater.done++;
      onchange();
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, queue.length) }, worker));
  return failed;
}
