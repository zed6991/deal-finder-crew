// The filters on Deals: what is picked, the query it makes, and the panel that
// shows it. Every change applies at once, and each option carries its count.

import { plainLooks } from "./themes.js";
import { api, el, icon, money, segmented, toggle } from "./ui.js";

export const DEFAULT_FILTERS = {
  q: "", category: [], store: [], brand: [], colour: [], theme: [], min_discount: 0, min_price: "", max_price: "", fabric: "any",
  my_sizes: false, premium_only: false, include_storewide: true, style: "", occasion: "", min_tier: "", sort: "score",
};
const PAGE = 48;

// Old money was a look before it was a theme.
export function savedFilters(saved) {
  const f = { ...structuredClone(DEFAULT_FILTERS), ...saved };
  return f.style === "old_money" ? { ...f, style: "", theme: ["old_money"] } : f;
}

// The same families as COLOUR_WORDS in deals.py.
const COLOURS = {
  black: "#17181a", grey: "#8d9194", white: "#ffffff", beige: "#d6c6a8", brown: "#6f4a30", navy: "#1f2b49",
  blue: "#4a7fc1", green: "#4c6b45", red: "#8f2a33", pink: "#e3a6b4", purple: "#6d5590", yellow: "#dcae3a",
};
const TIERS = [["", "Any"], ["B", "B+"], ["A", "A+"], ["S", "S"]];
const DISCOUNTS = [[0, "Any"], [20, "20%"], [30, "30%"], [50, "50%"]];
const FABRICS = [["any", "Any"], ["stretch", "Some stretch"], ["natural", "Natural"]];
const titled = (word) => word[0].toUpperCase() + word.slice(1);

export function queryString(f, offset = 0) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  for (const k of ["category", "store", "brand", "colour", "theme"]) f[k].forEach((v) => p.append(k, v));
  for (const k of ["min_discount", "fabric", "style", "occasion", "min_tier", "sort"]) if (f[k] !== "") p.set(k, f[k]);
  // An empty or zero price means no limit.
  for (const k of ["min_price", "max_price"]) if (Number(f[k]) > 0) p.set(k, Number(f[k]));
  for (const k of ["my_sizes", "premium_only", "include_storewide"]) p.set(k, f[k]);
  p.set("limit", PAGE);
  p.set("offset", offset);
  return p.toString();
}

function priceText(f) {
  const lo = Number(f.min_price) || 0, hi = Number(f.max_price) || 0;
  if (lo && hi) return `${money(lo)}–${money(hi)}`;
  if (lo) return `From ${money(lo)}`;
  return hi ? `Up to ${money(hi)}` : "";
}

// Everything picked, as [label, undo] pairs.
export function activePills(f, { status, brands }) {
  const nameIn = (list, key) => list.find((x) => x.key === key)?.name || key;
  const without = (k, v) => () => { f[k] = f[k].filter((x) => x !== v); };
  const reset = (...keys) => () => keys.forEach((k) => { f[k] = DEFAULT_FILTERS[k]; });
  const price = priceText(f);
  return [
    ...f.theme.map((t) => [status.themes[t]?.name || t, without("theme", t)]),
    f.my_sizes && ["In my sizes", reset("my_sizes")],
    price && [price, reset("min_price", "max_price")],
    Number(f.min_discount) && [`${f.min_discount}% off or more`, reset("min_discount")],
    ...f.colour.map((c) => [titled(c), without("colour", c)]),
    f.min_tier && [f.min_tier === "S" ? "S-tier brands" : `${f.min_tier}-tier brands and up`, reset("min_tier")],
    ...f.brand.map((b) => [nameIn(brands, b), without("brand", b)]),
    f.premium_only && ["Premium shops", reset("premium_only")],
    !f.include_storewide && ["No store-wide sales", reset("include_storewide")],
    ...f.store.map((s) => [nameIn(status.stores, s), without("store", s)]),
    f.fabric !== "any" && [f.fabric === "natural" ? "Natural fibres" : "Natural, some stretch", reset("fabric")],
    f.style && [status.aesthetics[f.style] || f.style, reset("style")],
    f.occasion && [status.occasions[f.occasion] || f.occasion, reset("occasion")],
  ].filter(Boolean);
}

export function clearFilters(f) {
  Object.assign(f, structuredClone(DEFAULT_FILTERS), { q: f.q, sort: f.sort, category: f.category });
}

// ── The panel ───────────────────────────────────────────────

// New contents, with the keyboard and the scroll left where they were.
function refill(box, kids) {
  const id = box.contains(document.activeElement) && document.activeElement.id;
  const y = box.scrollTop;
  box.replaceChildren(...kids);
  if (id) document.getElementById(id)?.focus({ preventScroll: true });
  box.scrollTop = y;
}

function group(title, { open = false, hidden = false } = {}, ...body) {
  return hidden ? null : el("details", { class: "filter-group", open }, el("summary", {}, title, icon("chevron")), ...body);
}

let panels = 0; // the page and the phone sheet can both hold a panel, so ids carry its number

// `only` names what the page is already narrowed to by a link, such as one brand.
export function filterPanel({ filters: f, status, category, only, onchange }) {
  const uid = `filter${++panels}`;
  let counts = null, brands = [], find = "";

  const checks = (list, key, swatch) => list.map((o) => {
    const id = `${uid}-${key}-${o.key}`;
    const n = counts?.[key]?.[o.key] || 0;
    const on = f[key].includes(o.key);
    const input = el("input", { type: "checkbox", id, checked: on });
    input.addEventListener("change", () => {
      f[key] = input.checked ? [...f[key], o.key] : f[key].filter((v) => v !== o.key);
      onchange();
    });
    return el("label", { class: `check${n || on ? "" : " none"}`, for: id }, input,
      swatch && el("span", { class: "dot", style: `background:${swatch[o.key]}` }),
      el("span", { class: "check-name", text: o.name }), counts && el("span", { class: "n", text: n.toLocaleString() }));
  });

  const price = (key, label, placeholder) => {
    const input = el("input", { type: "number", inputmode: "numeric", min: 0, step: 10, placeholder, "aria-label": label });
    let wait;
    input.addEventListener("input", () => {
      clearTimeout(wait);
      wait = setTimeout(() => { f[key] = input.value; onchange(); }, 400);
    });
    return input;
  };
  const min = price("min_price", "Minimum price", "Min"), max = price("max_price", "Maximum price", "Max");
  const pick = (key, label, options) => {
    const select = el("select", { class: "select", "aria-label": label },
      el("option", { value: "", text: `Any ${label.toLowerCase()}` }), Object.entries(options).map(([value, text]) => el("option", { value, text })));
    select.addEventListener("change", () => { f[key] = select.value; onchange(); });
    return select;
  };
  const style = pick("style", "Look", plainLooks(status)), occasion = pick("occasion", "Occasion", status.occasions);
  const radios = (key, options, as = String) => segmented(`${uid}-${key}`, options, f[key], (v) => { f[key] = as(v); onchange(); });
  const tier = radios("min_tier", TIERS), discount = radios("min_discount", DISCOUNTS, Number), fabric = radios("fabric", FABRICS);
  const flip = (key, label, sub) => {
    const control = toggle(f[key], (on) => { f[key] = on; onchange(); }, label);
    return { input: control.querySelector("input"), row: el("div", { class: "flip" }, el("div", {}, label, sub && el("span", { class: "sub", text: sub })), control) };
  };
  const hasSizes = Object.values(status.settings.sizes || {}).some(Boolean);
  const sizes = flip("my_sizes", "In my sizes");
  const premium = flip("premium_only", "Premium shops only");
  const storewide = flip("include_storewide", "Store-wide sales", "Shops that mark most of their range down");

  const cats = el("nav", { class: "filter-cats", "aria-label": "Categories" });
  const themeBox = el("div", { class: "checks" });
  const colourBox = el("div", { class: "checks two" });
  const brandBox = el("div", { class: "checks tall" });
  const shopBox = el("div", { class: "checks" });
  const search = el("input", { type: "search", class: "field", placeholder: "Find a brand", "aria-label": "Find a brand" });
  search.addEventListener("input", () => { find = search.value.trim().toLowerCase(); drawBrands(); });

  function drawBrands() {
    const n = (b) => counts?.brand[b.key] || 0;
    const shown = brands.filter((b) => (n(b) || f.brand.includes(b.key)) && b.name.toLowerCase().includes(find))
      .sort((a, b) => f.brand.includes(b.key) - f.brand.includes(a.key) || n(b) - n(a));
    refill(brandBox, shown.length ? checks(shown, "brand") : [el("p", { class: "sub", text: "No brands to show" })]);
  }

  function drawCats() {
    const all = Object.values(counts?.category || {}).reduce((a, n) => a + n, 0);
    const link = (name, href, on, n) => el("a", { href, "aria-current": on ? "page" : null },
      el("span", { text: name }), counts && el("span", { class: "n", text: (n || 0).toLocaleString() }));
    refill(cats, [link("All", "#/deals", !category, all),
      ...status.categories.map((c) => link(c, `#/deals?category=${encodeURIComponent(c)}`, c === category, counts?.category[c]))]);
  }

  const shops = status.stores.filter((s) => s.kind !== "search" && s.products);
  const node = el("div", { class: "filters" }, cats,
    el("div", { class: "filter-group plain" }, hasSizes ? sizes.row
      : el("a", { class: "flip link", href: "#/stores" }, "Add your sizes", icon("chevron"))),
    group("Dress like", { open: true }, themeBox),
    group("Price", { open: true }, el("div", { class: "price-range" }, min, el("span", { text: "to" }), max)),
    group("Discount", { open: true }, discount),
    group("Colour", { open: true }, colourBox),
    group("Brand", { open: true, hidden: only.brand }, el("div", { class: "filter-label" }, "Brand tier", el("a", { href: "#/brands", text: "See tiers" })), tier, search, brandBox),
    group("Shop", { hidden: only.store }, premium.row, storewide.row, shopBox),
    group("Fabric", {}, fabric),
    group("Look and occasion", {}, style, occasion));

  node.draw = (next = counts) => {
    counts = next;
    drawCats();
    drawBrands();
    refill(themeBox, checks(Object.entries(status.themes).map(([key, t]) => ({ key, name: t.name })), "theme"));
    refill(colourBox, checks(Object.keys(COLOURS).map((key) => ({ key, name: titled(key) })), "colour", COLOURS));
    refill(shopBox, checks(shops, "store"));
    for (const [input, key] of [[min, "min_price"], [max, "max_price"]]) if (document.activeElement !== input) input.value = f[key];
    for (const [{ input }, key] of [[sizes, "my_sizes"], [premium, "premium_only"], [storewide, "include_storewide"]]) input.checked = f[key];
    for (const [box, key] of [[tier, "min_tier"], [discount, "min_discount"], [fabric, "fabric"]]) {
      box.querySelectorAll("input").forEach((i) => { i.checked = i.value === String(f[key]); });
    }
    style.value = f.style;
    occasion.value = f.occasion;
  };
  node.name = (list) => { brands = list; drawBrands(); };
  node.draw();
  return node;
}

export const brandList = () => api("/brands").then((r) => r.brands);
