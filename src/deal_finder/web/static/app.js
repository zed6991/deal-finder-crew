// Deal Finder front end. No framework: a hash router, a tiny element
// builder, and views rendered from the JSON API.

import { brandsView } from "./brands.js";
import { checkLive, detailsGroup, soldOut } from "./details.js";
import { foryouView } from "./foryou.js";
import { insightsView } from "./insights.js";
import {
  $, el, icon, safeUrl, money, ago, sized, api, local, toast,
  segmented, toggle, emptyState, openSheet, closeSheet, sparkline, tierBadge,
} from "./ui.js";

const view = $("#view");

// ── App state ───────────────────────────────────────────────

let status = { stores: [], categories: [], settings: { sizes: {} }, size_groups: {}, aesthetics: {}, occasions: {} };
let poll = null;

// Each shop refreshes in its own request, so every request stays well inside
// a hosted function's time limit. Several shops run at once (each shop's own
// pages are still read one at a time), biggest first, so the slowest shop
// starts early instead of finishing last.
const PARALLEL_SHOPS = 4;
const updater = { running: false, done: 0, total: 0, current: new Set() };
const isSyncing = () => status.syncing || updater.running;

async function updateShops(keys, { rerender = false } = {}) {
  if (updater.running || !keys.length) return null;
  const size = (k) => status.stores.find((s) => s.key === k)?.products || 0;
  const queue = [...keys].sort((a, b) => size(b) - size(a));
  Object.assign(updater, { running: true, done: 0, total: queue.length, current: new Set() });
  let failed = 0;
  const redraw = () => {
    drawRefreshControls();
    if (location.hash.startsWith("#/stores")) storesView();
  };
  async function worker() {
    for (let key = queue.shift(); key; key = queue.shift()) {
      updater.current.add(key);
      redraw();
      try {
        const r = await api(`/sync/${encodeURIComponent(key)}`, { method: "POST" });
        if (r?.error) failed++;
      } catch { failed++; /* shown in Stores */ }
      updater.current.delete(key);
      updater.done++;
      redraw();
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL_SHOPS, queue.length) }, worker));
  Object.assign(updater, { running: false, current: new Set() });
  const wasEmpty = status.empty;
  await refreshStatus();
  if (rerender || wasEmpty || location.hash.startsWith("#/stores")) route();
  return { failed, total: keys.length };
}

async function refreshAll() {
  const feeds = status.stores.filter((s) => s.kind !== "search").map((s) => s.key);
  toast("Checking every shop for new prices…");
  const r = await updateShops(feeds, { rerender: true });
  if (!r) return;
  toast(r.failed ? `${r.total - r.failed} of ${r.total} shops updated. See Stores for details.` : "Deals are up to date");
}

const lastUpdated = () => status.stores.map((s) => s.synced_at).filter(Boolean).sort().at(-1);

function refreshLabel() {
  if (updater.running) {
    const names = status.stores.filter((s) => updater.current.has(s.key)).map((s) => s.name);
    const now = names.length === 1 ? names[0] : `${names.length} shops`;
    return `Checking ${now} · ${updater.done} of ${updater.total} done`;
  }
  if (status.syncing) return "Checking shops…";
  return `Updated ${ago(lastUpdated())}`;
}

// Every mounted refresh control redraws together as shops update.
const refreshControls = new Set();

function refreshControl({ compact = false } = {}) {
  const btn = el("button", { type: "button", class: "refresh-btn", onclick: refreshAll });
  const note = el("span", { class: "refresh-note", "aria-live": "polite" });
  const node = el("div", { class: `refresh${compact ? " compact" : ""}` }, btn, note);
  node.draw = () => {
    const busy = isSyncing();
    btn.disabled = busy;
    btn.classList.toggle("busy", busy);
    btn.replaceChildren(icon("refresh"), el("span", { class: "refresh-text", text: busy ? "Refreshing" : "Refresh Deals" }));
    btn.setAttribute("aria-label", busy ? "Refreshing deals" : "Refresh deals");
    note.textContent = refreshLabel();
  };
  node.draw();
  refreshControls.add(node);
  return node;
}

function drawRefreshControls() {
  for (const node of refreshControls) {
    if (node.isConnected) node.draw(); else refreshControls.delete(node);
  }
}

function renderFoot() {
  const total = status.stores.reduce((a, s) => a + s.products, 0);
  const shops = status.stores.filter((s) => s.products).length;
  $("#side-foot").textContent = `${total.toLocaleString()} items tracked across ${shops} shops`;
  drawRefreshControls();
}

async function refreshStatus() {
  status = await api("/status");
  const n = await api("/saved").then((s) => s.length).catch(() => 0);
  $("#saved-count").textContent = n || "";
  renderFoot();
  markActive();
}

function markActive() {
  const path = location.hash.slice(2).split("?")[0] || "deals";
  const current = path === "analytics" ? "insights" : path;
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === current));
}

// ── Page chrome ─────────────────────────────────────────────

function page(title, { narrow = false, actions = [], aside = null } = {}, ...content) {
  const nav = el("header", { class: "navbar" },
    el("div", { class: "nav-title", "aria-hidden": "true", text: title }), ...actions);
  const heading = el("h1", { class: "large-title", text: title });
  return el("div", { class: `page${narrow ? " narrow" : ""}` },
    nav, aside ? el("div", { class: "title-row" }, heading, aside) : heading, ...content);
}

function show(node, keepScroll = false) {
  clearInterval(poll);
  const y = window.scrollY;
  view.replaceChildren(node);
  if (keepScroll) { node.style.animation = "none"; window.scrollTo(0, y); } else window.scrollTo(0, 0);
  onScroll();
  markActive();
}

function onScroll() { document.body.classList.toggle("scrolled", window.scrollY > 36); }
window.addEventListener("scroll", onScroll, { passive: true });


function storageNotice() {
  if (status.persistent !== false) return null;
  return el("div", { class: "notice" },
    el("div", { class: "badge-icon" }, icon("exclaim")),
    el("div", {},
      el("h3", { text: "Add a database to keep your data" }),
      el("p", { style: "margin:0", text: "Without one, prices, price history and saved items are lost whenever Vercel restarts the app. In your Vercel project, open Storage and add Neon Postgres (free), then redeploy." })));
}

function syncingNotice() {
  return el("div", { class: "notice" },
    el("div", { class: "badge-icon", style: "background:var(--blue)" }, icon("refresh")),
    el("div", {},
      el("h3", { text: "Fetching shop catalogues" }),
      el("p", { style: "margin:0", text: "The first update reads every shop’s full range, which takes a couple of minutes. Deals appear as each shop finishes." })));
}

// ── Cards ───────────────────────────────────────────────────

function labelClass(label) { return { "Great deal": "great", "Good deal": "good" }[label] || "fair"; }

function imageWell(d, width = 500) {
  const src = sized(d.image, width);
  const ph = el("div", { class: "placeholder" }, icon("shirt"), el("span", { text: d.category || "" }));
  if (!src) return [ph];
  const img = el("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer", class: "loading" });
  img.addEventListener("load", () => img.classList.remove("loading"));
  img.addEventListener("error", () => img.replaceWith(ph));
  return [img];
}

function badges(d) {
  const cls = { "Just dropped": "drop", "Lowest price seen": "low", "Store-wide sale": "storewide" };
  return (d.badges || []).map((b) => el("span", { class: `badge ${cls[b] || ""}`, text: b }));
}

function offPct(d) { return Math.max(d.discount_pct || 0, d.drop_pct || 0); }

function favButton(d, onchange) {
  let on = Boolean(d.saved);
  const btn = el("button", { class: `fav${on ? " on" : ""}`, "aria-pressed": String(on), "aria-label": on ? "Remove from Saved" : "Save" },
    icon(on ? "heart-fill" : "heart"));
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    try {
      await api(`/saved/${encodeURIComponent(d.id)}`, { method: on ? "DELETE" : "PUT" });
    } catch (err) { toast(err.message); return; }
    on = !on;
    d.saved = on;
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", String(on));
    btn.setAttribute("aria-label", on ? "Remove from Saved" : "Save");
    btn.replaceChildren(icon(on ? "heart-fill" : "heart"));
    toast(on ? "Saved. We’ll track its price." : "Removed from Saved");
    refreshStatus();
    onchange?.(on);
  });
  return btn;
}

function priceRow(d) {
  const was = d.was_price || d.prev_price;
  return el("div", { class: "price-row" },
    el("span", { class: `price${offPct(d) ? " sale" : ""}`, text: money(d.price) }),
    was && el("span", { class: "was", text: money(was) }));
}

function dealCard(d, { onopen, selected = false, extra = null } = {}) {
  const pct = offPct(d);
  const card = el("article", {
    class: `card${selected ? " selected" : ""}`, tabindex: 0, role: "button",
    "aria-label": `${d.brand}, ${d.title}, ${money(d.price)}`,
  },
  el("div", { class: "well" }, imageWell(d),
    pct > 0 && el("span", { class: "pill sale", text: `−${pct}%` }),
    favButton(d)),
  el("div", { class: "card-body" },
    el("div", { class: "brand-line" }, tierBadge(d.brand_tier), el("b", { text: d.brand }), d.brand !== d.store_name && el("span", { text: d.store_name })),
    el("div", { class: "card-name", text: d.title }),
    colourLine(d),
    priceRow(d),
    signal(d),
    extra));
  const open = () => (onopen ? onopen(d) : openProduct(d.id, d.colours));
  card.addEventListener("click", open);
  card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  return card;
}

// Other colours of the same item, folded into this card.
function colourLine(d) {
  const n = d.colours?.length || 0;
  return n > 1 ? el("div", { class: "colours-line", text: `${n} colours on sale` }) : null;
}

// One reason to look, not five: the strongest signal a card has.
function signal(d) {
  const has = (b) => (d.badges || []).includes(b);
  const [text, cls] = has("Lowest price seen") ? ["Lowest price seen", "low"]
    : has("Just dropped") ? ["Just dropped", "drop"]
      : d.label === "Great deal" ? ["Great deal", "great"] : [];
  return text ? el("div", { class: `signal ${cls}`, text }) : null;
}

// The single best deal, given the room to sell itself.
function featureCard(d) {
  const url = safeUrl(d.url);
  const was = d.was_price || d.prev_price;
  const open = () => openProduct(d.id, d.colours);
  const details = el("button", { class: "btn primary", onclick: (e) => { e.stopPropagation(); open(); } }, "See Details");
  const well = el("div", { class: "well" }, imageWell(d, 900), favButton(d));
  const card = el("article", { class: "feature", "aria-label": "Today’s best deal" },
    well,
    el("div", { class: "feature-body" },
      el("div", { class: "eyebrow", text: "Today’s best deal" }),
      el("div", { class: "brand-line" }, el("b", { text: d.brand }), d.brand !== d.store_name && el("span", { text: `at ${d.store_name}` })),
      el("h2", { text: d.title }),
      el("div", { class: "feature-price" },
        el("span", { class: "price sale", text: money(d.price) }),
        was && el("span", { class: "was", text: money(was) })),
      d.saving > 0 && el("p", { class: "feature-save", text: `You save ${money(d.saving)}. That’s ${offPct(d)}% off.` }),
      colourLine(d),
      el("div", { class: "feature-actions" }, details,
        url && el("a", { class: "btn", href: url, target: "_blank", rel: "noopener noreferrer", onclick: (e) => e.stopPropagation() }, `Shop at ${d.store_name}`, icon("arrow-up-right")))));
  card.addEventListener("click", open);
  return card;
}

// Pick one, or none: tapping the chosen chip again clears it.
function choiceChips(options, value, onpick) {
  let current = value;
  const chips = Object.entries(options).map(([key, label]) => {
    const chip = el("button", { type: "button", class: "chip", "aria-pressed": String(key === current), text: label });
    chip.addEventListener("click", () => {
      current = current === key ? "" : key;
      chips.forEach((c, i) => c.setAttribute("aria-pressed", String(Object.keys(options)[i] === current)));
      onpick(current);
    });
    return chip;
  });
  return el("div", { class: "chips" }, chips);
}

function styleText(d) {
  const st = d.style || {};
  return [(st.aesthetics || []).map((a) => status.aesthetics[a]).filter(Boolean).join(", "),
    (st.occasions || []).map((o) => status.occasions[o]).filter(Boolean).join(", ")];
}

function skeletonGrid(n = 8) {
  return el("div", { class: "grid" }, Array.from({ length: n }, () => el("div", { class: "skeleton" })));
}

// ── Deals ───────────────────────────────────────────────────

const DEFAULT_FILTERS = {
  q: "", category: [], store: [], min_discount: 0, min_price: "", max_price: "", fabric: "any",
  my_sizes: false, premium_only: false, include_storewide: true, style: "", occasion: "", min_tier: "", sort: "score",
};
let filters = { ...DEFAULT_FILTERS, ...local.get("df.filters", {}) };

function filterCount() {
  let n = 0;
  if (filters.store.length) n++;
  if (Number(filters.min_discount)) n++;
  if (Number(filters.min_price) > 0 || Number(filters.max_price) > 0) n++;
  if (filters.fabric !== "any") n++;
  if (filters.my_sizes) n++;
  if (filters.premium_only) n++;
  if (!filters.include_storewide) n++;
  if (filters.style) n++;
  if (filters.occasion) n++;
  if (filters.min_tier) n++;
  return n;
}

function queryString(f, offset = 0) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  f.category.forEach((c) => p.append("category", c));
  f.store.forEach((s) => p.append("store", s));
  if (f.brand) p.set("brand", f.brand);
  for (const k of ["min_discount", "fabric", "style", "occasion", "min_tier", "sort"]) if (f[k] !== "" && f[k] != null) p.set(k, f[k]);
  // An empty or zero price means no limit.
  for (const k of ["min_price", "max_price"]) if (Number(f[k]) > 0) p.set(k, Number(f[k]));
  for (const k of ["my_sizes", "premium_only", "include_storewide"]) p.set(k, f[k]);
  p.set("limit", 48);
  p.set("offset", offset);
  return p.toString();
}

const saveFilters = () => local.set("df.filters", { ...filters, category: [] });
const sizesSet = () => Object.values(status.settings.sizes || {}).some(Boolean);

// One-tap filters people reach for most, shown on the page rather than in the sheet.
const QUICK = [
  { label: "50%+ off", on: (f) => Number(f.min_discount) >= 50, set: (f, on) => { f.min_discount = on ? 50 : 0; } },
  { label: "Under $100", on: (f) => Number(f.max_price) === 100 && !Number(f.min_price), set: (f, on) => { f.max_price = on ? 100 : ""; f.min_price = ""; } },
  { label: "In my sizes", on: (f) => f.my_sizes, set: (f, on) => { f.my_sizes = on; }, needsSizes: true },
  { label: "Top brands", on: (f) => f.min_tier === "A", set: (f, on) => { f.min_tier = on ? "A" : ""; } },
  { label: "Premium shops", on: (f) => f.premium_only, set: (f, on) => { f.premium_only = on; } },
  { label: "Natural fibres", on: (f) => f.fabric === "natural", set: (f, on) => { f.fabric = on ? "natural" : "any"; } },
];

// Filters set in the sheet that no quick chip shows, each removable with one tap.
function activePills(f) {
  const shopNames = f.store.map((k) => status.stores.find((s) => s.key === k)?.name).filter(Boolean);
  const disc = Number(f.min_discount);
  const lo = Number(f.min_price) || 0, hi = Number(f.max_price) || 0;
  return [
    f.style && [status.aesthetics[f.style] || f.style, () => { f.style = ""; }],
    f.occasion && [status.occasions[f.occasion] || f.occasion, () => { f.occasion = ""; }],
    disc && disc !== 50 && [`${disc}%+ off`, () => { f.min_discount = 0; }],
    (lo || hi) && !(hi === 100 && !lo) && [lo && hi ? `${money(lo)}–${money(hi)}` : lo ? `From ${money(lo)}` : `Up to ${money(hi)}`,
      () => { f.min_price = ""; f.max_price = ""; }],
    f.min_tier && f.min_tier !== "A" && [f.min_tier === "S" ? "S brands" : `${f.min_tier} brands and up`, () => { f.min_tier = ""; }],
    f.fabric === "stretch" && ["Natural + stretch", () => { f.fabric = "any"; }],
    !f.include_storewide && ["No store-wide sales", () => { f.include_storewide = true; }],
    shopNames.length && [shopNames.length === 1 ? shopNames[0] : `${shopNames.length} shops`, () => { f.store = []; }],
  ].filter(Boolean);
}

async function dealsView(params) {
  const cat = params.get("category");
  filters.category = cat ? [cat] : [];
  if (params.get("min_tier")) filters.min_tier = params.get("min_tier");
  saveFilters();

  // A shop link (from Insights) narrows this visit only; saved filters stay as they are.
  const shop = status.stores.find((s) => s.key === params.get("store"));
  const brand = params.get("brand") && (await api("/brands")).brands.find((b) => b.key === params.get("brand"));
  const only = brand ? { brand: brand.key } : shop ? { store: [shop.key] } : {};
  const title = brand?.name || shop?.name || cat || "Deals";
  const grid = el("div", { class: "grid" });
  const meta = el("div", { class: "result-meta" });
  const more = el("div", { class: "load-more" });
  const extraBox = el("div");
  const hero = el("div");
  const refine = el("div", { class: "scroller refine", role: "toolbar", "aria-label": "Quick filters" });

  const search = el("input", { type: "search", placeholder: "Search brands, styles, colours", "aria-label": "Search deals", value: filters.q, enterkeyhint: "search" });
  const clearSearch = el("button", { type: "button", class: "search-clear", "aria-label": "Clear search", hidden: !filters.q }, icon("xmark"));
  let debounce;
  const setQuery = (v) => { filters.q = v.trim(); saveFilters(); load(); };
  search.addEventListener("input", () => {
    clearSearch.hidden = !search.value;
    clearTimeout(debounce);
    debounce = setTimeout(() => setQuery(search.value), 250);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && search.value) { e.stopPropagation(); search.value = ""; clearSearch.hidden = true; setQuery(""); }
    if (e.key === "Enter") search.blur();
  });
  clearSearch.addEventListener("click", () => { search.value = ""; clearSearch.hidden = true; setQuery(""); search.focus(); });

  const chips = el("div", { class: "scroller cats" },
    el("a", { class: "chip", href: "#/deals", "aria-pressed": String(!cat), text: "All" }),
    status.categories.map((c) => el("a", { class: "chip", href: `#/deals?category=${encodeURIComponent(c)}`, "aria-pressed": String(c === cat), text: c })));
  // Keep the chosen category in view when the row scrolls.
  requestAnimationFrame(() => chips.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" }));

  const sortSel = el("select", { "aria-label": "Sort by" },
    [["score", "Best deal"], ["discount", "Biggest discount"], ["price", "Price: low to high"], ["price_desc", "Price: high to low"], ["newest", "Newest"]]
      .map(([v, t]) => el("option", { value: v, text: t, selected: v === filters.sort })));
  sortSel.addEventListener("change", () => { filters.sort = sortSel.value; saveFilters(); load(); });

  const apply = () => { saveFilters(); load(); };
  function drawRefine() {
    const n = filterCount();
    const all = el("button", { type: "button", class: "chip filters-chip", "aria-haspopup": "dialog", onclick: () => openFilters(load) },
      icon("sliders"), "Filters", n ? el("span", { class: "count", text: n }) : null);
    const quick = QUICK.map((q) => {
      const on = q.on(filters);
      return el("button", { type: "button", class: "chip", "aria-pressed": String(on), onclick: () => {
        if (q.needsSizes && !on && !sizesSet()) { toast("Add your sizes in Stores first"); location.hash = "#/stores"; return; }
        q.set(filters, !on); apply();
      } }, q.label);
    });
    const pills = activePills(filters).map(([label, clear]) =>
      el("button", { type: "button", class: "chip removable", "aria-label": `Remove filter: ${label}`, onclick: () => { clear(); apply(); } },
        label, icon("xmark")));
    const reset = n ? el("button", { type: "button", class: "chip plain", onclick: () => {
      Object.assign(filters, { ...DEFAULT_FILTERS, q: filters.q, sort: filters.sort, category: filters.category }); apply();
    } }, "Clear all") : null;
    const tierList = el("a", { class: "chip", href: "#/brands" }, icon("check-seal"), "Tier list");
    refine.replaceChildren(...[all, tierList, ...pills, ...quick, reset].filter(Boolean));
  }

  const subtitle = el("p", { class: "subtitle deals-sub" });
  function subtitleText() {
    const n = status.stores.filter((s) => s.kind !== "search" && s.products).length;
    const styled = [status.aesthetics[filters.style], status.occasions[filters.occasion] && `for ${status.occasions[filters.occasion].toLowerCase()}`].filter(Boolean).join(" ");
    if (brand) return `${brand.name} on sale${brand.tier ? `, ${brand.tier} tier` : ""}, best value first.`;
    if (shop) return `Everything marked down at ${shop.name}, best value first.`;
    if (cat) return `Marked-down ${cat.toLowerCase()} from ${n} shops, best value first.`;
    return styled ? `${styled} markdowns from ${n} shops, ranked by real value.` : `The best markdowns from ${n} shops, ranked by real value.`;
  }

  // Later requests win: typing fast or tapping chips never shows stale results.
  let offset = 0, total = 0, request = 0, loading = false;
  async function load(append = false) {
    const mine = ++request;
    loading = true;
    drawRefine();
    subtitle.textContent = subtitleText();
    if (!append) {
      offset = 0;
      grid.setAttribute("aria-busy", "true");
      grid.replaceChildren(...skeletonGrid().children);
      more.replaceChildren();
    } else {
      more.replaceChildren(el("span", { class: "spinner" }));
    }
    let r;
    try {
      r = await api(`/deals?${queryString({ ...filters, ...only }, offset)}`);
    } catch (err) {
      if (mine !== request) return;
      loading = false;
      (append ? more : grid).replaceChildren(el("div", { class: "error-card", style: "grid-column:1/-1" }, err.message, " ",
        el("button", { class: "text-btn", onclick: () => load(append) }, "Try Again")));
      return;
    }
    if (mine !== request) return;
    loading = false;
    total = r.total;
    grid.removeAttribute("aria-busy");
    // The unfiltered front page leads with its single best deal.
    const lead = !append && !cat && !shop && !brand && !filters.q && !filterCount() && filters.sort === "score" && r.items.length > 4;
    if (!append) hero.replaceChildren(lead ? featureCard(r.items[0]) : "");
    const cards = (lead ? r.items.slice(1) : r.items).map((d) => dealCard(d));
    if (append) grid.append(...cards); else grid.replaceChildren(...cards);
    offset += r.items.length;
    meta.replaceChildren(
      el("span", { class: "count", "aria-live": "polite", text: `${r.total.toLocaleString()} ${r.total === 1 ? "deal" : "deals"}` }),
      el("label", { class: "sort" }, el("span", { class: "sort-label", text: "Sort" }), sortSel));
    more.replaceChildren(offset < r.total
      ? el("button", { class: "btn", onclick: () => load(true) }, `Show More · ${(r.total - offset).toLocaleString()} left`)
      : r.total > 12 ? el("p", { class: "end-note", text: "That’s everything. Try another category or fewer filters for more." }) : "");
    if (!r.total) {
      grid.replaceChildren(el("div", { style: "grid-column:1/-1" }, status.empty
        ? syncingNotice()
        : emptyState("search", "No deals match", filters.q ? `Nothing for “${filters.q}”${filterCount() ? " with these filters" : ""}. Try other words.` : "Try fewer filters or another category.",
          el("div", { class: "empty-actions" },
            filters.q ? el("button", { class: "btn", onclick: () => { search.value = ""; clearSearch.hidden = true; setQuery(""); } }, "Clear Search") : null,
            filterCount() ? el("button", { class: "btn primary", onclick: () => { Object.assign(filters, { ...DEFAULT_FILTERS, q: filters.q, sort: filters.sort }); apply(); } }, "Clear Filters") : null))));
    }
    renderExtraPrompt();
  }

  // Load the next page as the end of the grid comes into view.
  const sentinel = el("div", { class: "sentinel", "aria-hidden": "true" });
  const io = new IntersectionObserver((entries) => {
    if (!sentinel.isConnected) { io.disconnect(); return; }
    if (entries.some((e) => e.isIntersecting) && !loading && offset && offset < total) load(true);
  }, { rootMargin: "900px 0px" });
  io.observe(sentinel);

  function renderExtraPrompt() {
    const q = [filters.q, cat].filter(Boolean).join(" ");
    extraBox.replaceChildren();
    if (!q || !status.extra) return;
    extraBox.append(el("div", { class: "group", style: "margin-top:24px" },
      el("button", { class: "row", style: "width:100%;border:0;background:none;cursor:pointer;text-align:left", onclick: () => runExtra(q, extraBox) },
        el("div", { class: "badge-icon", style: "width:30px;height:30px;border-radius:7px;background:var(--indigo);color:#fff;display:grid;place-items:center" }, icon("search")),
        el("div", { class: "grow" }, el("span", { text: `Search Country Road for “${q}”` }),
          el("span", { class: "sub", text: `Paid search · ${status.extra_used_today} of ${status.extra_cap} used today · cached for a day` })),
        icon("chevron", "chev"))));
  }

  subtitle.textContent = subtitleText();
  show(page(title, { aside: refreshControl() },
    subtitle,
    storageNotice(),
    isSyncing() && status.empty ? syncingNotice() : null,
    hero,
    el("div", { class: "toolbar" },
      el("div", { class: "search-row" }, el("label", { class: "searchbar" }, icon("search"), search, clearSearch)),
      chips),
    refine, meta, grid, sentinel, more, extraBox));
  load();
  if (isSyncing()) {
    poll = setInterval(async () => {
      await refreshStatus();
      if (!isSyncing()) { clearInterval(poll); load(); }
    }, 5000);
  }
}

// "/" jumps to search on the Deals page, as on most sites with a search box.
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || !$("#sheet").hidden) return;
  const box = $('.searchbar input');
  if (box) { e.preventDefault(); box.focus(); }
});

async function runExtra(q, box) {
  box.replaceChildren(el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: "Searching other shops…" })));
  try {
    const r = await api(`/extra?q=${encodeURIComponent(q)}`);
    status.extra_used_today = r.used_today;
    box.replaceChildren(
      el("div", { class: "section-title" }, "Other shops", el("span", { class: "retailer", text: r.cached ? "From earlier today" : "Current prices" })),
      r.items.length ? el("div", { class: "group extra-list" }, r.items.map((x) =>
        el("a", { class: "row", href: safeUrl(x.url) || "#", target: "_blank", rel: "noopener noreferrer" },
          sized(x.image, 120) ? el("img", { src: sized(x.image, 120), alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : null,
          el("div", { class: "grow" }, el("div", { class: "t1", text: x.title }), el("div", { class: "t2", text: x.store_name })),
          el("span", { class: "price", text: money(x.price) }), icon("arrow-up-right", "chev"))))
        : el("p", { class: "subtitle", text: "No men’s results from those shops." }),
      el("p", { class: "group-footer", text: "These shops block catalogue reads, so only the current price is known; discounts are not checked." }));
  } catch (err) {
    box.replaceChildren(el("div", { class: "error-card", text: err.message }));
  }
}

function openFilters(onapply) {
  const draft = structuredClone(filters);
  const feeds = status.stores.filter((s) => s.kind !== "search");
  const storeChips = el("div", { class: "chips" }, feeds.map((s) => {
    const chip = el("button", { type: "button", class: "chip", "aria-pressed": String(draft.store.includes(s.key)), text: s.name });
    chip.addEventListener("click", () => {
      draft.store = draft.store.includes(s.key) ? draft.store.filter((k) => k !== s.key) : [...draft.store, s.key];
      chip.setAttribute("aria-pressed", String(draft.store.includes(s.key)));
    });
    return chip;
  }));
  const priceInput = (key, label) => {
    const input = el("input", { type: "number", inputmode: "numeric", min: 0, step: 10, placeholder: "Any", value: Number(draft[key]) > 0 ? draft[key] : "", "aria-label": label });
    input.addEventListener("input", () => { draft[key] = input.value; });
    return input;
  };
  const minPrice = priceInput("min_price", "Minimum price");
  const maxPrice = priceInput("max_price", "Maximum price");
  const sizesSet = Object.values(status.settings.sizes).some(Boolean);

  openSheet("Filters", [
    el("div", { class: "group-label", text: "Style" }),
    el("div", { class: "group" },
      el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Look" }),
        choiceChips(status.aesthetics, draft.style, (v) => { draft.style = v; })),
      el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Occasion" }),
        choiceChips(status.occasions, draft.occasion, (v) => { draft.occasion = v; }))),
    el("div", { class: "group-label", text: "Discount" }),
    el("div", { class: "group" },
      el("div", { class: "row stack" }, segmented("f-disc", [[0, "Any"], [20, "20%+"], [30, "30%+"], [50, "50%+"]], draft.min_discount, (v) => { draft.min_discount = Number(v); }, "wide")),
      el("div", { class: "row" }, el("div", { class: "grow" }, "Include store-wide sales", el("span", { class: "sub", text: "Shops that mark most of their range down" })),
        toggle(draft.include_storewide, (v) => { draft.include_storewide = v; }, "Include store-wide sales"))),
    el("div", { class: "group-label", text: "Price and fit" }),
    el("div", { class: "group" },
      el("div", { class: "row" }, el("span", { text: "From" }), el("span", { class: "money-field" }, "$", minPrice)),
      el("div", { class: "row" }, el("span", { text: "Up to" }), el("span", { class: "money-field" }, "$", maxPrice)),
      el("div", { class: "row" }, el("div", { class: "grow" }, "In my sizes", el("span", { class: "sub", text: sizesSet ? "Uses the sizes saved in Stores" : "Set your sizes in Stores first" })),
        toggle(draft.my_sizes, (v) => { draft.my_sizes = v; }, "In my sizes"))),
    el("div", { class: "group-label", text: "Fabric" }),
    el("div", { class: "group" }, el("div", { class: "row stack" },
      segmented("f-fab", [["any", "Any"], ["stretch", "Natural + stretch"], ["natural", "Natural only"]], draft.fabric, (v) => { draft.fabric = v; }, "wide"))),
    el("div", { class: "group-label", text: "Brand tier" }),
    el("div", { class: "group" }, el("div", { class: "row stack" },
      segmented("f-tier", [["", "Any"], ["C", "C+"], ["B", "B+"], ["A", "A+"], ["S", "S"]], draft.min_tier, (v) => { draft.min_tier = v; }, "wide"))),
    el("p", { class: "group-footer", text: "How well regarded the brand is. See and change the ranks in Brands." }),
    el("div", { class: "group-label", text: "Shops" }),
    el("div", { class: "group" },
      el("div", { class: "row" }, el("div", { class: "grow" }, "Premium shops only", el("span", { class: "sub", text: "M.J. Bale, P. Johnson, Harrolds, Aquila, Venroy, Bassike, Calibre" })),
        toggle(draft.premium_only, (v) => { draft.premium_only = v; }, "Premium shops only")),
      el("div", { class: "row stack" }, storeChips)),
    el("p", { class: "group-footer", text: "Pick shops to limit results to them. None picked means all." }),
    el("div", { class: "form-actions", style: "display:grid;grid-template-columns:auto 1fr;gap:10px" },
      el("button", { class: "btn", onclick: () => { Object.assign(filters, { ...DEFAULT_FILTERS, q: filters.q, sort: filters.sort, category: filters.category }); local.set("df.filters", { ...filters, category: [] }); closeSheet(); onapply(); } }, "Reset"),
      el("button", { class: "btn primary", onclick: () => { Object.assign(filters, draft); local.set("df.filters", { ...filters, category: [] }); closeSheet(); onapply(); } }, "Show Deals")),
  ]);
}

// ── Product sheet ───────────────────────────────────────────

function mySizesFor(category) {
  const group = Object.entries(status.size_groups).find(([, cats]) => cats.includes(category))?.[0];
  return (status.settings.sizes[group] || "").split(/[,/]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
}

const titleCase = (t) => String(t || "").toLowerCase().replace(/(^|[\s/-])\S/g, (c) => c.toUpperCase());

function colourPicker(colours, currentId) {
  if (!colours || colours.length < 2) return null;
  return el("div", { class: "colour-picker", role: "list" }, colours.map((c) => {
    const src = sized(c.image, 160);
    const on = c.id === currentId;
    return el("button", {
      type: "button", class: `swatch${on ? " on" : ""}`, role: "listitem", "aria-current": on ? "true" : null,
      "aria-label": `${titleCase(c.colour) || "Colour"}, ${money(c.price)}`,
      onclick: () => { if (!on) openProduct(c.id, colours); },
    },
    src ? el("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : el("span", { class: "swatch-ph" }, icon("shirt")),
    el("span", { class: "swatch-name", text: titleCase(c.colour) || "—" }),
    el("span", { class: "swatch-price", text: money(c.price) }));
  }));
}

function whyScore(d) {
  return [
    d.discount_pct && `${d.discount_pct}% off the shop’s “was” price${d.badges.includes("Store-wide sale") ? " (counted at half: this shop marks most of its range down)" : ""}`,
    d.drop_pct && `dropped ${d.drop_pct}% since we last checked`,
    d.badges.includes("Lowest price seen") && "the lowest price we’ve recorded",
    d.fabric === "natural" && "natural fibres",
    d.brand_tier && `a ${d.brand_tier}-tier brand`,
  ].filter(Boolean);
}

async function openProduct(id, colours = null) {
  let d;
  try { d = await api(`/products/${encodeURIComponent(id)}`); } catch (err) { toast(err.message); return; }
  showProduct(d, colours);
  checkLive(d, (fresh) => showProduct(fresh, colours));
}

function showProduct(d, colours) {
  const url = safeUrl(d.url);
  const pct = offPct(d);
  const ringColour = d.score >= 75 ? "var(--green)" : d.score >= 55 ? "var(--blue)" : "var(--label-3)";
  const ring = el("div", { class: "ring", style: `--p:0;--c:${ringColour}` });
  ring.innerHTML = '<svg viewBox="0 0 40 40"><circle class="track" cx="20" cy="20" r="15.9" pathLength="100"/><circle class="bar" cx="20" cy="20" r="15.9" pathLength="100"/></svg>';
  ring.append(el("b", { text: d.score }));
  requestAnimationFrame(() => requestAnimationFrame(() => ring.style.setProperty("--p", d.score)));

  const fav = favButton(d);
  fav.className = `btn${d.saved ? " on" : ""}`;
  fav.style.position = "static";
  const copy = el("button", { class: "btn", "aria-label": "Copy link", title: "Copy link" }, icon("link"));
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(d.url); toast("Link copied"); } catch { toast("Couldn’t copy"); }
  });

  const mine = mySizesFor(d.category);
  const fabricText = { natural: "Natural fibres", stretch: "Natural with stretch", synthetic: "Contains synthetics", unknown: "Not listed" }[d.fabric];
  const [looks, occasions] = styleText(d);
  const facts = [
    ["Shop", d.store_name],
    ["Brand tier", d.brand_tier || "Not ranked"],
    ["Style", looks],
    ["Good for", occasions],
    ["Colour", d.colour],
    ["Fabric", [d.composition, fabricText].filter(Boolean).join(" · ")],
    d.saved_price != null && ["Price when saved", money(d.saved_price)],
    ["Checked with the shop", d.checked_at && ago(d.checked_at)],
    ["Tracking since", d.first_seen ? new Date(d.first_seen).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "—"],
  ].filter((f) => f && f[1]);

  const why = whyScore(d);

  openSheet(null, [
    el("div", { class: "detail-hero", "data-product": d.id },
      el("div", { class: "well" }, imageWell(d, 900), pct > 0 && el("span", { class: "pill sale", text: `−${pct}%` })),
      el("div", {},
        el("div", { class: "brand-line" }, el("b", { text: d.brand }), d.brand !== d.store_name && el("span", { text: `at ${d.store_name}` })),
        el("h2", { id: "sheet-title", text: d.title }),
        el("div", { class: "detail-price" },
          el("span", { class: `price${pct ? " sale" : ""}`, text: money(d.price) }),
          (d.was_price || d.prev_price) && el("span", { class: "was", text: money(d.was_price || d.prev_price) }),
          soldOut(d) ? el("span", { class: "pill sale", text: "Sold out" }) : el("span", { class: `pill ${labelClass(d.label)}`, text: d.label })),
        d.badges.length > 0 && el("div", { class: "badges", style: "margin:-6px 0 12px" }, badges(d)),
        el("div", { class: "score-line" }, ring,
          el("div", {}, el("div", { class: "k", text: "Deal score" }),
            el("div", { class: "v", text: d.saved_price != null && d.price !== d.saved_price
              ? `${d.price < d.saved_price ? "Down" : "Up"} ${money(Math.abs(d.price - d.saved_price))} since you saved it` : `You save ${money(d.saving)}` }))),
        el("div", { class: "detail-actions" },
          url ? el("a", { class: "btn primary", href: url, target: "_blank", rel: "noopener noreferrer" }, `Buy at ${d.store_name}`, icon("arrow-up-right")) : el("span"),
          fav, copy))),
    colours?.length > 1 && el("div", { class: "group-label", text: `${colours.length} colours on sale` }),
    colourPicker(colours, d.id),
    why.length > 0 && el("div", { class: "quote" }, el("b", { text: "Why this score" }), `${why.join(", ")}.`.replace(/^./, (c) => c.toUpperCase())),
    d.history.length > 0 && el("div", { class: "group-label", text: "Price history" }),
    d.history.length > 0 && el("div", { class: "group" }, sparkline(d.history, d.price)
      || el("div", { class: "row", text: "We’ll chart this price as it changes." })),
    d.sizes.length > 0 && el("div", { class: "group-label", text: "Sizes in stock" }),
    d.sizes.length > 0 && el("div", { class: "group" }, el("div", { class: "size-chips" },
      d.sizes.map((s) => el("span", { class: mine.includes(s.toLowerCase()) ? "mine" : "", text: s })))),
    !d.sizes.length && !soldOut(d) && d.category !== "Accessories" && el("p", { class: "group-footer", text: `Sizes not stated. Check your size at ${d.store_name}.` }),
    el("div", { class: "group-label", text: "Details" }),
    el("div", { class: "group" }, facts.map(([k, v]) => el("div", { class: "row" }, el("span", { text: k }), el("span", { class: "value", text: v })))),
  ]);
}


// ── Outfit ──────────────────────────────────────────────────

const IDEAS = ["Old money date night", "Office, navy and grey", "Summer wedding", "Weekend, relaxed", "Winter layers", "Navy blazer, white shirt, brown loafers"];

function outfitView() {
  const last = local.get("df.outfit", {});
  const form = { brief: "", aesthetic: "", occasion: "", budget: 600, use_ai: false, my_sizes: true, premium_only: false, min_tier: "", fabric: "any", include_storewide: true, ...last };

  const brief = el("textarea", { rows: 3, maxlength: 400, "aria-label": "Describe what you need", placeholder: "What’s it for? e.g. smart casual dinner, navy and stone. Or list pieces: navy blazer, white shirt, brown loafers" });
  brief.value = form.brief;
  const ideas = el("div", { class: "chips" }, IDEAS.map((i) => el("button", { type: "button", class: "chip", text: i, onclick: () => { brief.value = i; brief.focus(); } })));

  const budget = el("input", { type: "number", min: 50, max: 20000, step: 10, inputmode: "numeric", "aria-label": "Budget", value: form.budget });
  const slider = el("input", { type: "range", min: 100, max: 3000, step: 10, "aria-label": "Budget slider" });
  const sync = () => { slider.value = Math.min(3000, Math.max(100, Number(budget.value) || 100)); slider.style.setProperty("--pct", `${((slider.value - 100) / 2900) * 100}%`); };
  slider.addEventListener("input", () => { budget.value = slider.value; sync(); });
  budget.addEventListener("input", sync);
  sync();

  const results = el("div");
  const go = el("button", { type: "submit", class: "btn primary large" }, icon("sparkles"), "Build Outfit");

  const formEl = el("form", {},
    el("div", { class: "composer" }, brief, ideas),
    el("div", { class: "group-label", text: "Look and occasion" }),
    el("div", { class: "group" },
      el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Look" }),
        choiceChips(status.aesthetics, form.aesthetic, (v) => { form.aesthetic = v; })),
      el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Occasion" }),
        choiceChips(status.occasions, form.occasion, (v) => { form.occasion = v; }))),
    el("p", { class: "group-footer", text: "Optional. Picks here beat what the brief suggests. Pick one and you can leave the brief empty." }),
    el("div", { class: "group-label", text: "Budget" }),
    el("div", { class: "group" },
      el("div", { class: "row" }, el("span", { text: "Total to spend" }), el("span", { class: "money-field" }, "$", budget)),
      el("div", { class: "row" }, slider)),
    el("div", { class: "group-label", text: "Options" }),
    el("div", { class: "group" },
      el("div", { class: "row" }, el("div", { class: "grow" }, "In my sizes", el("span", { class: "sub", text: "Set sizes in Stores" })), toggle(form.my_sizes, (v) => { form.my_sizes = v; }, "In my sizes")),
      el("div", { class: "row" }, el("div", { class: "grow" }, "Top brands only", el("span", { class: "sub", text: "Ranked S or A in Brands" })), toggle(form.min_tier === "A", (v) => { form.min_tier = v ? "A" : ""; }, "Top brands only")),
      el("div", { class: "row" }, el("span", { class: "grow", text: "Premium shops only" }), toggle(form.premium_only, (v) => { form.premium_only = v; }, "Premium shops only")),
      el("div", { class: "row" }, el("div", { class: "grow" }, "Read my brief with AI",
        el("span", { class: "sub", text: status.ai ? "One small Claude call, under a cent; repeats are free" : "Add ANTHROPIC_API_KEY or OPENROUTER_API_KEY to .env to turn on" })),
      toggle(form.use_ai && status.ai, (v) => { form.use_ai = v; }, "Read my brief with AI")),
      el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Fabric" }),
        segmented("o-fab", [["any", "Any"], ["stretch", "Natural + stretch"], ["natural", "Natural only"]], form.fabric, (v) => { form.fabric = v; }))),
    el("p", { class: "group-footer", text: "Without AI, looks like “office” or “summer” use a preset, and lists like “navy blazer, white shirt” are read word by word. Both are free." }),
    el("div", { class: "form-actions" }, go));
  if (!status.ai) formEl.querySelector('[aria-label="Read my brief with AI"]').disabled = true;

  formEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { ...form, brief: brief.value.trim(), budget: Number(budget.value), use_ai: form.use_ai && status.ai };
    if (body.brief.length < 2 && !body.aesthetic && !body.occasion) { brief.focus(); toast("Describe what you need, or pick a look"); return; }
    local.set("df.outfit", body);
    go.disabled = true;
    results.replaceChildren(el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: body.use_ai ? "Reading your brief…" : "Picking pieces…" })));
    results.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      renderOutfit(await api("/outfit", { method: "POST", body: JSON.stringify(body) }), results);
    } catch (err) {
      results.replaceChildren(el("div", { class: "error-card", text: err.message }));
    }
    go.disabled = false;
  });

  show(page("Outfit", { narrow: true },
    el("p", { class: "subtitle", text: "Describe a look, or pick one, and set a budget. You get up to three outfits that go together, mixing shops, with alternatives for every piece." }),
    storageNotice(), status.empty ? syncingNotice() : null, formEl, results));
}

function renderOutfit(r, box) {
  const looks = r.looks?.length ? r.looks : [{ picks: r.slots.map((s) => s.pick) }];
  let picks = [...looks[0].picks];
  const summary = el("div", { class: "summary" });
  const drawSummary = () => {
    const chosen = picks.filter(Boolean);
    const total = chosen.reduce((a, d) => a + d.price, 0);
    const saved = chosen.reduce((a, d) => a + d.saving, 0);
    const shops = new Set(chosen.map((d) => d.store)).size;
    summary.replaceChildren(
      el("div", {},
        el("div", { class: "k", text: r.plan.look }),
        el("div", { class: "v" }, money(total), el("small", { text: ` of ${money(r.budget)}` })),
        el("div", { class: "meter" }, el("i", { style: `width:${Math.min(100, (total / r.budget) * 100)}%;${total > r.budget ? "background:var(--red)" : ""}` })),
        el("div", { class: "meter-caption", text: total > r.budget ? `${money(total - r.budget)} over budget` : `${money(r.budget - total)} left · ${chosen.length} pieces from ${shops} ${shops === 1 ? "shop" : "shops"}` })),
      el("div", {}, el("div", { class: "k", text: "You save" }), el("div", { class: `v${saved ? " green" : ""}`, text: money(saved) })),
      el("div", {}, el("div", { class: "k", text: "Read by" }), el("div", { class: "v", style: "font-size:22px", text: { ai: "AI", preset: "Preset", keywords: "Your list" }[r.plan.source] })));
  };

  const draws = [];
  const slots = r.slots.map((s, i) => {
    const body = el("div", { class: "slot-body" });
    const draw = () => {
      const pick = picks[i];
      const options = [pick, s.pick, ...s.alternates].filter(Boolean).filter((d, j, a) => a.findIndex((x) => x.id === d.id) === j);
      body.replaceChildren(
        pick ? dealCard(pick) : el("div", { class: "error-card", text: "Nothing fits the budget and sizes. Alternatives are on the right." }),
        options.length > 1 ? el("div", {},
          el("div", { class: "alts-label", text: "Tap to swap" }),
          el("div", { class: "alts" }, options.map((d) => dealCard(d, {
            selected: pick && d.id === pick.id,
            onopen: () => { picks[i] = d; draw(); drawSummary(); },
          })))) : null);
    };
    draws.push(draw);
    const words = [...s.slot.colours, ...s.slot.keywords].slice(0, 4).join(", ");
    return el("section", { class: "slot" },
      el("div", { class: "slot-head" }, el("h3", { text: s.slot.category }), el("span", { text: words })), body);
  });
  const drawAll = () => { draws.forEach((d) => d()); drawSummary(); };
  drawAll();

  const switcher = looks.length > 1 ? el("div", { class: "row stack", style: "padding:0;margin:0 0 16px" },
    segmented("o-look", looks.map((l, i) => [i, `Look ${i + 1} · ${money(l.total)}`]), 0, (v) => { picks = [...looks[Number(v)].picks]; drawAll(); }, "wide")) : null;

  const extraBox = el("div");
  box.replaceChildren(
    el("div", { class: "section-title", text: looks.length > 1 ? `${looks.length} outfits` : "Your outfit" }),
    switcher, summary, ...slots,
    status.extra && el("div", { class: "group", style: "margin-top:28px" },
      el("button", { class: "row", style: "width:100%;border:0;background:none;cursor:pointer;text-align:left", onclick: () => runExtra(`${r.plan.look} ${r.slots.map((s) => s.slot.category).slice(0, 2).join(" ")}`, extraBox) },
        el("span", { class: "grow", text: "Also check Country Road" }), icon("chevron", "chev"))),
    extraBox);
}

// ── Saved ───────────────────────────────────────────────────

async function savedView() {
  const items = await api("/saved");
  if (!items.length) {
    show(page("Saved", {}, emptyState("heart", "Nothing saved yet", "Tap the heart on any piece. We’ll track its price and show you when it drops.",
      el("a", { class: "btn primary", href: "#/deals" }, "Browse Deals"))));
    return;
  }
  const down = items.filter((d) => d.change < 0);
  const cards = items.map((d) => dealCard(d, {
    extra: d.change ? el("div", { class: `change ${d.change < 0 ? "down" : "up"}`, style: "margin-top:6px;font-size:13px",
      text: `${d.change < 0 ? "↓" : "↑"} ${money(Math.abs(d.change))} since saved` })
      : !d.active ? el("div", { class: "reason", text: "No longer listed" }) : null,
  }));
  show(page("Saved", {},
    el("p", { class: "subtitle", text: down.length ? `${down.length} of ${items.length} have dropped in price since you saved them.` : `${items.length} saved. Prices update when you tap Refresh Deals.` }),
    el("div", { class: "grid" }, cards)));
}

// ── Stores ──────────────────────────────────────────────────

function storesView() {
  const labels = { tops: "Tops", bottoms: "Waist", tailoring: "Jackets & suits", shoes: "Shoes" };
  const hints = { tops: "M, L", bottoms: "32, 82", tailoring: "40, 100, M", shoes: "9, 42, UK 9" };
  const inputs = Object.keys(labels).map((g) => {
    const input = el("input", { type: "text", id: `size-${g}`, placeholder: hints[g], value: status.settings.sizes[g] || "", maxlength: 60 });
    return [g, input];
  });
  const saveSizes = async () => {
    const sizes = Object.fromEntries(inputs.map(([g, i]) => [g, i.value.trim()]));
    status.settings = await api("/settings", { method: "PUT", body: JSON.stringify({ sizes }) });
    toast("Sizes saved");
  };
  inputs.forEach(([, i]) => i.addEventListener("change", saveSizes));

  const feeds = status.stores.filter((s) => s.kind !== "search");
  const searched = status.stores.filter((s) => s.kind === "search");
  const syncBtn = el("button", { class: "text-btn", disabled: isSyncing(), onclick: refreshAll },
    icon("refresh"), isSyncing() ? "Updating…" : "Update Now");

  show(page("Stores", { narrow: true, actions: [syncBtn] },
    el("p", { class: "subtitle", text: "Deal Finder reads these shops’ public catalogues for free and records every price change." }),
    el("div", { class: "group-label", text: "My sizes" }),
    el("div", { class: "group" }, inputs.map(([g, input]) =>
      el("div", { class: "row" }, el("label", { for: input.id, text: labels[g] }), input))),
    el("p", { class: "group-footer", text: "List every size you wear in each shop’s system, separated by commas. Jackets come in 40, 100 or M depending on the shop." }),
    el("div", { class: "group-label", text: `Catalogues · free` }),
    el("div", { class: "group" }, feeds.map((s) =>
      el("div", { class: "row" },
        s.syncing || updater.current.has(s.key) ? el("span", { class: "spinner" }) : el("span", { class: `store-dot${s.ok === false ? " bad" : s.ok == null ? " never" : ""}` }),
        el("div", { class: "grow" },
          el("span", { text: s.name }),
          el("span", { class: "sub", text: s.ok === false ? `Couldn’t update: ${s.error || "unknown error"}`
            : `${s.products.toLocaleString()} items · ${s.on_sale.toLocaleString()} marked down${s.storewide ? " (store-wide)" : ""} · ${ago(s.synced_at)}` })),
        el("span", { class: "value", style: "font-size:13px", text: s.tier === "premium" ? "Premium" : "Mid" })))),
    ...detailsGroup(),
    el("div", { class: "group-label", text: "Searched on request · paid" }),
    el("div", { class: "group" }, searched.map((s) =>
      el("div", { class: "row" }, el("span", { class: "grow", text: s.name }), el("span", { class: "value", style: "font-size:13px", text: status.extra ? "Ready" : "Needs key" })))),
    el("p", { class: "group-footer", text: status.extra
      ? `These shops block catalogue reads. Search them from Deals or Outfit through Serper, about A$0.002 a search. ${status.extra_used_today} of ${status.extra_cap} searches used today.`
      : "These shops block catalogue reads. Add SERPER_API_KEY to .env to search them on request (free for the first 2,500 searches)." }),
    el("div", { class: "group-label", text: "AI" }),
    el("div", { class: "group" },
      el("div", { class: "row" }, el("span", { class: "grow", text: "Read briefs with Claude" }),
        el("span", { class: "value", style: "font-size:13px", text: status.ai ? status.ai_model : "Needs ANTHROPIC_API_KEY or OPENROUTER_API_KEY" })),
      el("div", { class: "row" }, el("div", { class: "grow" }, "Style labels",
        el("span", { class: "sub", text: status.labels?.ai
          ? `${status.labels.labelled.toLocaleString()} of ${status.labels.total.toLocaleString()} items labelled by ${status.labels.model} · ${status.labels.used_today.toLocaleString()} of ${status.labels.cap.toLocaleString()} today`
          : "Free rules label every item. Add OPENROUTER_API_KEY for sharper labels." })),
        el("span", { class: "value", style: "font-size:13px", text: status.labels?.ai ? "Paid" : "Free" }))),
    status.labels?.ai && el("p", { class: "group-footer", text: "New items are labelled once as shops update, about US$0.0001 each, capped per day. Anything not yet labelled uses the free rules." }),
    status.signed_in && el("div", { class: "group", style: "margin-top:28px" },
      el("button", { class: "row", style: "width:100%;border:0;background:none;cursor:pointer;color:var(--red);font-size:17px",
        onclick: async () => { await api("/logout", { method: "POST" }); location.href = "/login"; } }, "Sign Out")),
  ));
  if (status.syncing) {
    poll = setInterval(async () => {
      await refreshStatus();
      if (location.hash.startsWith("#/stores")) storesView();
      if (!status.syncing) clearInterval(poll);
    }, 3000);
  }
}

// ── Router ──────────────────────────────────────────────────

async function route() {
  closeSheet();
  const [path, qs] = location.hash.slice(2).split("?");
  const params = new URLSearchParams(qs || "");
  if (path === "foryou") return foryouView({ page, show, dealCard, openProduct, refreshStatus, status: () => status });
  if (path === "brands") return brandsView({ page, show, refreshControl });
  if (path === "outfit") return outfitView();
  if (path === "saved") return savedView();
  if (path === "insights" || path === "analytics") {
    return insightsView({ page, show, dealCard, refreshControl, status: () => status });
  }
  if (path === "stores") return storesView();
  return dealsView(params);
}

window.addEventListener("hashchange", route);

(async function start() {
  try {
    await refreshStatus();
  } catch (err) {
    view.replaceChildren(emptyState("exclaim", "Can’t reach Deal Finder", err.message));
    return;
  }
  $("#side-refresh").replaceChildren(refreshControl({ compact: true }));
  if (!location.hash) history.replaceState(null, "", "#/deals");
  route();
})();
