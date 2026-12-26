// Deal Finder front end. No framework: a hash router, a tiny element
// builder, and views rendered from the JSON API.

import { brandsView } from "./brands.js";
import { checkLive, detailsGroup, soldOut } from "./details.js";
import { activePills, brandList, clearFilters, filterPanel, queryString, savedFilters } from "./filters.js";
import { foryouView } from "./foryou.js";
import { insightsView } from "./insights.js";
import { photoGroup } from "./photo.js";
import { refreshShops, slowestFirst } from "./refresh.js";
import { lookRows, themeNote, unknownTheme } from "./themes.js";
import { wardrobeView } from "./wardrobe.js";
import {
  $, el, icon, safeUrl, money, ago, sized, api, local, toast,
  choiceChips, segmented, toggle, emptyState, reveal, openSheet, closeSheet, sparkline, tierBadge,
} from "./ui.js";

const view = $("#view");

// ── App state ───────────────────────────────────────────────

let status = { stores: [], categories: [], settings: { sizes: {} }, size_groups: {}, aesthetics: {}, occasions: {}, themes: {} };
let poll = null;

const updater = { running: false, done: 0, total: 0, current: new Set() };
const isSyncing = () => status.syncing || updater.running;

async function updateShops(keys, { rerender = false } = {}) {
  if (updater.running || !keys.length) return null;
  Object.assign(updater, { running: true, done: 0, total: keys.length, current: new Set() });
  const failed = await refreshShops(slowestFirst(keys, status.stores), {
    // On your own machine a browser opens six connections at most; leave one for the page.
    parallel: status.hosted ? 8 : 5,
    updater,
    onchange: () => {
      drawRefreshControls();
      if (location.hash.startsWith("#/stores")) storesView();
    },
  });
  Object.assign(updater, { running: false, current: new Set() });
  const wasEmpty = status.empty;
  await refreshStatus();
  if (rerender || wasEmpty || location.hash.startsWith("#/stores")) route();
  labelNew();
  return { failed, total: keys.length };
}

// Labelling is a bonus, so it follows the refresh and nobody waits for it.
async function labelNew() {
  if (!status.labels?.ai) return;
  try {
    while (!updater.running && (await api("/label", { method: "POST" })).labelled > 0);
  } catch { /* the free rules cover anything left */ }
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

// One control, in the top bar on every page.
const refreshBtn = el("button", { type: "button", class: "btn refresh-btn", onclick: refreshAll });
const refreshNote = el("span", { class: "refresh-note", "aria-live": "polite" });

function drawRefreshControls() {
  const busy = isSyncing();
  refreshBtn.disabled = busy;
  refreshBtn.replaceChildren(icon("refresh", busy ? "spin" : ""), el("span", { class: "refresh-text", text: busy ? "Refreshing" : "Refresh Deals" }));
  refreshBtn.setAttribute("aria-label", busy ? "Refreshing deals" : "Refresh deals");
  refreshNote.textContent = refreshLabel();
  refreshNote.classList.toggle("busy", busy);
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

function page(title, { narrow = false, actions = [], note = null } = {}, ...content) {
  return el("div", { class: `page${narrow ? " narrow" : ""}` },
    el("header", { class: "page-head" }, el("h1", { text: title }), note, actions.length > 0 && el("div", { class: "page-actions" }, ...actions)),
    ...content);
}

function show(node, keepScroll = false) {
  clearInterval(poll);
  const y = window.scrollY;
  view.replaceChildren(node);
  window.scrollTo(0, keepScroll ? y : 0);
  markActive();
}

function storageNotice() {
  if (status.persistent !== false) return null;
  return el("div", { class: "notice" },
    el("div", { class: "badge-icon" }, icon("exclaim")),
    el("div", {},
      el("h3", { text: "Add a database to keep your data" }),
      el("p", { text: "Without one, prices, price history and saved items are lost whenever Vercel restarts the app. In your Vercel project, open Storage and add Neon Postgres (free), then redeploy." })));
}

function syncingNotice() {
  return el("div", { class: "notice" },
    el("div", { class: "badge-icon" }, icon("refresh")),
    el("div", {},
      el("h3", { text: "Fetching shop catalogues" }),
      el("p", { text: "The first update reads every shop’s full range, which takes a couple of minutes. Deals appear as each shop finishes." })));
}

// ── Cards ───────────────────────────────────────────────────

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
    was && el("span", { class: "was", text: money(was) }),
    offPct(d) > 0 && el("span", { class: "off", text: `−${offPct(d)}%` }));
}

function dealCard(d, { onopen, selected = false, extra = null } = {}) {
  const card = el("article", {
    class: `card${selected ? " selected" : ""}`, tabindex: 0, role: "button", "data-id": d.id,
    "aria-label": `${d.brand}, ${d.title}, ${money(d.price)}`,
  },
  el("div", { class: "well" }, imageWell(d),
    favButton(d)),
  el("div", { class: "card-body" },
    el("div", { class: "brand-line" }, el("b", { text: d.brand }), tierBadge(d.brand_tier)),
    el("div", { class: "card-name", text: d.title }),
    priceRow(d),
    sizeLine(d),
    el("div", { class: "card-notes" }, signal(d), colourLine(d)),
    extra));
  const open = () => (onopen ? onopen(d) : openProduct(d.id, d.colours));
  card.addEventListener("click", open);
  card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  return card;
}

// Other colours of the same item, folded into this card.
function colourLine(d) {
  const n = d.colours?.length || 0;
  return n > 1 ? el("div", { class: "colours-line", text: `${n} colours` }) : null;
}

// The sizes left, with the person's own picked out.
function sizeLine(d) {
  if (!d.sizes?.length || d.sizes.length > 14) return null;
  const mine = mySizesFor(d.category);
  return el("div", { class: "size-line", "aria-label": `Sizes: ${d.sizes.join(", ")}` },
    d.sizes.map((s) => el("span", { class: mine.includes(s.toLowerCase()) ? "mine" : "", text: s })));
}

// One reason to look, not five: why it suits the theme picked, or the strongest signal a card has.
function signal(d) {
  if (d.theme_note) return el("div", { class: "signal quiet", text: d.theme_note });
  const has = (b) => (d.badges || []).includes(b);
  const [text, cls] = has("Lowest price seen") ? ["Lowest price seen", "low"]
    : has("Just dropped") ? ["Just dropped", "drop"]
      : d.label === "Great deal" ? ["Great deal", "great"] : [];
  return text ? el("div", { class: `signal ${cls}`, text }) : null;
}

function styleText(d) {
  const st = d.style || {};
  return [(st.aesthetics || []).map((a) => status.aesthetics[a]).filter(Boolean).join(", "),
    (st.occasions || []).map((o) => status.occasions[o]).filter(Boolean).join(", ")];
}

const skeletons = (n = 12) => Array.from({ length: n }, () => el("div", { class: "skeleton" }));

// ── Deals ───────────────────────────────────────────────────

let filters = savedFilters(local.get("df.filters", {}));
const saveFilters = () => local.set("df.filters", { ...filters, category: [] });
const SORTS = [["score", "Best deal"], ["discount", "Biggest discount"], ["price", "Price: low to high"], ["price_desc", "Price: high to low"], ["newest", "Newest"]];

function searchBox(onquery) {
  const input = el("input", { type: "search", placeholder: "Search brands, styles, colours", "aria-label": "Search deals", value: filters.q, enterkeyhint: "search" });
  const clear = el("button", { type: "button", class: "search-clear", "aria-label": "Clear search", hidden: !filters.q }, icon("xmark"));
  let debounce;
  const node = el("label", { class: "searchbar" }, icon("search"), input, clear);
  node.set = (v) => { input.value = v; clear.hidden = !v; filters.q = v.trim(); onquery(); };
  input.addEventListener("input", () => {
    clear.hidden = !input.value;
    clearTimeout(debounce);
    debounce = setTimeout(() => node.set(input.value), 250);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && input.value) { e.stopPropagation(); node.set(""); }
    if (e.key === "Enter") input.blur();
  });
  clear.addEventListener("click", () => { node.set(""); input.focus(); });
  return node;
}

function noDeals(search, apply) {
  if (status.empty) return syncingNotice();
  const picked = activePills(filters, { status, brands: [] }).length;
  return emptyState("search", "No deals match",
    filters.q ? `Nothing for “${filters.q}”${picked ? " with these filters" : ""}. Try other words.` : "Try fewer filters or another category.",
    el("div", { class: "empty-actions" },
      filters.q && el("button", { class: "btn", onclick: () => search.set("") }, "Clear Search"),
      picked > 0 && el("button", { class: "btn primary", onclick: () => { clearFilters(filters); apply(); } }, "Clear Filters")));
}

async function dealsView(params) {
  const cat = params.get("category");
  filters.category = cat ? [cat] : [];
  if (params.get("min_tier")) filters.min_tier = params.get("min_tier");
  if (params.get("theme") in status.themes) filters.theme = [params.get("theme")];
  saveFilters();

  // A shop or brand link narrows this visit only; saved filters stay as they are.
  let brands = [];
  if (params.get("brand")) brands = await brandList();
  const shop = status.stores.find((s) => s.key === params.get("store"));
  const brand = brands.find((b) => b.key === params.get("brand"));
  const only = brand ? { brand: [brand.key], min_tier: "" } : shop ? { store: [shop.key] } : {};
  const title = brand?.name || shop?.name || cat || "Deals";

  const grid = el("div", { class: "grid" }, skeletons());
  const more = el("div", { class: "load-more" });
  const extraBox = el("div");
  const count = el("span", { class: "page-count", "aria-live": "polite" });
  const pills = el("div", { class: "pills" });
  const about = el("div");
  const apply = () => { saveFilters(); load(); };
  const search = searchBox(apply);
  const sort = el("select", { class: "select", "aria-label": "Sort by" }, SORTS.map(([v, t]) => el("option", { value: v, text: t, selected: v === filters.sort })));
  sort.addEventListener("change", () => { filters.sort = sort.value; apply(); });

  const panels = new Set();
  let counts = null, offset = 0, total = 0, request = 0, loading = false;
  const shown = []; // every deal in the grid, for stepping through them in the sheet
  const newPanel = () => {
    const panel = filterPanel({ filters, status, category: cat, only, onchange: apply });
    panel.name(brands);
    panel.draw(counts);
    panels.add(panel);
    return panel;
  };
  const side = newPanel();
  if (!brands.length) brandList().then((list) => { brands = list; panels.forEach((p) => p.name(list)); drawPills(); }).catch(() => {});

  // On a phone the same panel opens in a sheet.
  const done = el("button", { type: "button", class: "btn primary large", onclick: closeSheet });
  const drawDone = () => { done.textContent = `Show ${total.toLocaleString()} ${total === 1 ? "Deal" : "Deals"}`; };
  const filterBtn = el("button", { type: "button", class: "btn filter-btn", "aria-haspopup": "dialog", onclick: () => {
    drawDone();
    openSheet("Filters", [newPanel(), el("div", { class: "sheet-foot" }, done)], "filter-sheet");
  } });

  function drawPills() {
    const active = activePills(filters, { status, brands });
    about.replaceChildren(filters.theme.length === 1 ? themeNote(status.themes[filters.theme[0]]) : "");
    filterBtn.replaceChildren(icon("sliders"), "Filters", active.length ? el("span", { class: "badge-count", text: active.length }) : "");
    pills.replaceChildren(
      ...(brand || shop ? [el("a", { class: "pill-btn", href: "#/deals", "aria-label": `Remove filter: ${title}` }, title, icon("xmark"))] : []),
      ...active.map(([label, undo]) => el("button", { type: "button", class: "pill-btn", "aria-label": `Remove filter: ${label}`, onclick: () => { undo(); apply(); } }, label, icon("xmark"))),
      ...(active.length > 1 ? [el("button", { type: "button", class: "text-btn", onclick: () => { clearFilters(filters); apply(); } }, "Clear all")] : []));
  }

  // Later requests win: typing fast or picking filters never shows stale results.
  async function load(append = false) {
    const mine = ++request;
    loading = true;
    drawPills();
    if (append) more.replaceChildren(el("span", { class: "spinner" }));
    else {
      offset = 0;
      grid.setAttribute("aria-busy", "true");
    }
    let r;
    try {
      r = await api(`/deals?${queryString({ ...filters, ...only }, offset)}`);
    } catch (err) {
      if (mine !== request) return;
      loading = false;
      (append ? more : grid).replaceChildren(el("div", { class: "error-card" }, err.message, " ", el("button", { class: "text-btn", onclick: () => load(append) }, "Try Again")));
      return;
    } finally {
      if (mine === request) grid.removeAttribute("aria-busy");
    }
    if (mine !== request) return;
    loading = false;
    ({ total, counts } = r);
    panels.forEach((p) => p.draw(counts));
    drawDone();
    count.textContent = `${total.toLocaleString()} ${total === 1 ? "deal" : "deals"}`;
    if (!append) shown.length = 0;
    const cards = r.items.map((d, i) => dealCard(d, { onopen: () => openProduct(d.id, d.colours, { list: shown, at: shown.indexOf(d, i) }) }));
    shown.push(...r.items);
    if (append) grid.append(...cards); else grid.replaceChildren(...cards);
    if (!append && scrollY > shopFloor.offsetTop) scrollTo(0, shopFloor.offsetTop - 60);
    offset += r.items.length;
    more.replaceChildren(offset < total ? el("button", { class: "btn", onclick: () => load(true) }, `Show More · ${(total - offset).toLocaleString()} left`) : "");
    if (!total) grid.replaceChildren(noDeals(search, apply));
    extraPrompt([filters.q, cat].filter(Boolean).join(" "), extraBox);
  }

  // Load the next page as the end of the grid comes into view.
  const sentinel = el("div", { class: "sentinel", "aria-hidden": "true" });
  const io = new IntersectionObserver((entries) => {
    if (!sentinel.isConnected) { io.disconnect(); return; }
    if (entries.some((e) => e.isIntersecting) && !loading && offset && offset < total) load(true);
  }, { rootMargin: "900px 0px" });
  io.observe(sentinel);

  const chips = el("nav", { class: "scroller cats", "aria-label": "Categories" },
    [null, ...status.categories].map((c) => el("a", { class: "chip", href: c ? `#/deals?category=${encodeURIComponent(c)}` : "#/deals", "aria-current": c === cat ? "page" : null, text: c || "All" })));
  const shopFloor = el("div", { class: "shop-floor" },
    el("aside", { class: "shop-side", "aria-label": "Filters" }, side),
    el("div", { class: "shop-main" },
      el("div", { class: "toolbar" }, search, filterBtn, sort),
      chips, pills, about, grid, sentinel, more, extraBox));
  show(page(title, { note: count }, storageNotice(), isSyncing() && status.empty ? syncingNotice() : null, shopFloor));
  const current = chips.querySelector("[aria-current]");
  if (current) chips.scrollLeft = current.offsetLeft - 60;
  load();
  if (isSyncing()) {
    poll = setInterval(async () => {
      await refreshStatus();
      if (!isSyncing()) { clearInterval(poll); load(); }
    }, 5000);
  }
}

// The paid search, offered only once there is something to search for.
function extraPrompt(q, box) {
  box.replaceChildren();
  if (!q || !status.extra) return;
  box.append(el("div", { class: "group" },
    el("button", { class: "row row-btn", onclick: () => runExtra(q, box) }, icon("search"),
      el("div", { class: "grow" }, el("span", { text: `Search Country Road and lululemon for “${q}”` }),
        el("span", { class: "sub", text: `Paid search · ${status.extra_used_today} of ${status.extra_cap} used today · cached for a day` })),
      icon("chevron", "chev"))));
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
      onclick: () => { if (!on) openProduct(c.id, colours, trail); },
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
    d.brand_tier && `${/[AS]/.test(d.brand_tier) ? "an" : "a"} ${d.brand_tier}-tier brand`,
  ].filter(Boolean);
}

// `trail` is the list the item was opened from, so the sheet can step along it.
let trail = null;
async function openProduct(id, colours = null, from = null) {
  let d;
  trail = from;
  try { d = await api(`/products/${encodeURIComponent(id)}`); } catch (err) { toast(err.message); return; }
  if (from !== trail) return; // stepped on while loading
  showProduct(d, colours);
  checkLive(d, (fresh) => {
    showProduct(fresh, colours);
    if (soldOut(fresh)) document.querySelectorAll(`.card[data-id="${CSS.escape(id)}"]`).forEach((c) => c.classList.add("gone"));
  });
}

function step(by) {
  const next = trail?.list[trail.at + by];
  if (next) openProduct(next.id, next.colours, { list: trail.list, at: trail.at + by });
}
document.addEventListener("keydown", (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (by && trail && $("#sheet .detail") && !$("#sheet").hidden) step(by);
});

function stepper() {
  if (!trail || trail.list.length < 2) return null;
  const arrow = (by, label) => el("button", { type: "button", class: `icon-btn${by < 0 ? " back" : ""}`, "aria-label": label, disabled: !trail.list[trail.at + by], onclick: () => step(by) }, icon("chevron"));
  return el("div", { class: "stepper" }, arrow(-1, "Previous deal"), arrow(1, "Next deal"));
}

function showProduct(d, colours) {
  const url = safeUrl(d.url);
  const fav = favButton(d);
  fav.className = `btn${d.saved ? " on" : ""}`;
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

  const saved = d.saved_price != null && d.price !== d.saved_price
    ? `${d.price < d.saved_price ? "Down" : "Up"} ${money(Math.abs(d.price - d.saved_price))} since you saved it` : d.saving > 0 && `You save ${money(d.saving)}`;
  const gone = soldOut(d);
  const label = (text) => el("h3", { class: "detail-label", text });
  openSheet(null, [el("div", { class: "detail", "data-product": d.id },
    el("div", { class: "detail-photo" }, el("div", { class: "well" }, imageWell(d, 1200))),
    el("div", { class: "detail-body" },
      el("div", { class: "brand-line" }, el("b", { text: d.brand }), tierBadge(d.brand_tier), d.brand !== d.store_name && el("span", { text: `at ${d.store_name}` })),
      el("h2", { id: "sheet-title", text: d.title }),
      priceRow(d),
      gone ? el("p", { class: "detail-gone", text: `Sold out at ${d.store_name}` }) : saved && el("p", { class: "detail-saving", text: saved }),
      d.badges.length > 0 && el("div", { class: "badges" }, badges(d)),
      el("div", { class: "detail-actions" },
        url && el("a", { class: `btn large${gone ? "" : " primary"}`, href: url, target: "_blank", rel: "noopener noreferrer" }, `${gone ? "Check" : "Buy"} at ${d.store_name}`, icon("arrow-up-right")),
        fav, copy),
      colours?.length > 1 && [label(`${colours.length} colours on sale`), colourPicker(colours, d.id)],
      !gone && d.sizes.length > 0 && [label("Sizes in stock"), el("div", { class: "size-chips" },
        d.sizes.map((s) => el("span", { class: mine.includes(s.toLowerCase()) ? "mine" : "", text: s })))],
      !d.sizes.length && !gone && d.category !== "Accessories" && el("p", { class: "group-footer", text: `Sizes not stated. Check your size at ${d.store_name}.` }),
      label("Is it a good deal?"),
      el("div", { class: "score" }, el("b", { text: d.score }), el("div", {}, el("span", { text: d.label }), el("div", { class: "meter" }, el("i", { style: `width:${d.score}%` })))),
      why.length > 0 && el("ul", { class: "why" }, why.map((w) => el("li", {}, icon("check"), w[0].toUpperCase() + w.slice(1)))),
      d.history.length > 0 && [label("Price history"), sparkline(d.history, d.price) || el("p", { class: "group-footer", text: "We’ll chart this price as it changes." })],
      label("Details"),
      el("dl", { class: "facts" }, facts.map(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })]))))], "wide", stepper());
}

// ── Outfit ──────────────────────────────────────────────────

const IDEAS = ["Dress like a tech person", "Finance professional", "Uni student", "Old money date night", "Summer wedding", "Navy blazer, white shirt, brown loafers"];

function outfitView() {
  const last = local.get("df.outfit", {});
  const form = { brief: "", theme: "", aesthetic: "", occasion: "", budget: 600, use_ai: false, my_sizes: true, premium_only: false, min_tier: "", fabric: "any", include_storewide: true, ...last };
  if (form.aesthetic in status.themes) Object.assign(form, { theme: form.aesthetic, aesthetic: "" }); // saved before themes

  const brief = el("textarea", { rows: 3, maxlength: 400, "aria-label": "Describe what you need", placeholder: "Who or what for? e.g. tech person, or smart casual dinner in navy. Or list pieces: navy blazer, white shirt, brown loafers" });
  brief.value = form.brief;
  const ideas = el("div", { class: "chips" }, IDEAS.map((i) => el("button", { type: "button", class: "chip", text: i, onclick: () => { brief.value = i; brief.focus(); } })));

  const budget = el("input", { type: "number", min: 50, max: 20000, step: 10, inputmode: "numeric", "aria-label": "Budget", value: form.budget });
  const slider = el("input", { type: "range", min: 100, max: 3000, step: 10, "aria-label": "Budget slider" });
  const sync = () => { slider.value = Math.min(3000, Math.max(100, Number(budget.value) || 100)); slider.style.setProperty("--pct", `${((slider.value - 100) / 2900) * 100}%`); };
  slider.addEventListener("input", () => { budget.value = slider.value; sync(); });
  budget.addEventListener("input", sync);
  sync();

  const results = el("div", {}, emptyState("sparkles", "Your outfit appears here", "Describe a look or pick one, set a budget, then build it."));
  const go = el("button", { type: "submit", class: "btn primary large" }, icon("sparkles"), "Build Outfit");

  const outfitLooks = lookRows(form, status);
  const formEl = el("form", {},
    el("div", { class: "composer" }, brief, ideas),
    el("div", { class: "group-label", text: "Theme and occasion" }),
    el("div", { class: "group" },
      outfitLooks,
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
    if (body.brief.length < 2 && !body.theme && !body.aesthetic && !body.occasion) { brief.focus(); toast("Describe what you need, or pick a theme"); return; }
    local.set("df.outfit", body);
    go.disabled = true;
    results.replaceChildren(el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: body.use_ai ? "Reading your brief…" : "Picking pieces…" })));
    reveal(results);
    try {
      const r = await api("/outfit", { method: "POST", body: JSON.stringify(body) });
      if (r.plan.understood) renderOutfit(r, results);
      else results.replaceChildren(unknownTheme({ status, onpick: (theme) => { brief.value = ""; Object.assign(form, { theme, aesthetic: "" }); outfitLooks.draw(); formEl.requestSubmit(); } }));
    } catch (err) {
      results.replaceChildren(el("div", { class: "error-card", text: err.message }));
    }
    go.disabled = false;
  });

  const photo = photoGroup({ status, results, options: () => ({ ...form, budget: Number(budget.value) }), onresult: (r) => { renderOutfit(r, results); refreshStatus(); } });
  show(page("Outfit", { actions: [el("a", { class: "btn", href: "#/wardrobe" }, icon("shirt"), "Build a Wardrobe")] },
    el("p", { class: "subtitle", text: "Say who you want to dress like, or describe a look, and set a budget. You get up to three outfits that go together, with other options for every piece." }),
    storageNotice(), status.empty ? syncingNotice() : null,
    el("div", { class: "bench" }, el("div", {}, formEl, ...photo), results)));
}

// Says what is really in the way: the options picked, or nothing like it in the shops.
function emptySlot({ none, slot, held_back: held }) {
  if (!none || !slot.garment) return "Nothing fits the budget and sizes. Try one of the others.";
  if (!held?.count) return `No ${slot.garment} in these shops right now, so this is left empty rather than filled with something else.`;
  const names = held.options.map((name) => `“${name}”`);
  const several = held.options.length > 1;
  return `Found ${held.count.toLocaleString()} for ${slot.garment}, but your options hide ${held.count === 1 ? "it" : "them all"}. Loosen ${names.join(several ? " or " : "")} to see more.`;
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
      el("div", {}, el("div", { class: "k", text: "Read by" }), el("div", { class: "v", text: { ai: "AI", preset: "Preset", keywords: "Your list" }[r.plan.source] })));
  };

  const draws = [];
  const slots = r.slots.map((s, i) => {
    const body = el("div", { class: "slot-body" });
    const draw = () => {
      const pick = picks[i];
      const options = [pick, s.pick, ...s.alternates].filter(Boolean).filter((d, j, a) => a.findIndex((x) => x.id === d.id) === j);
      body.replaceChildren(...[
        pick ? dealCard(pick) : el("div", { class: "error-card", text: emptySlot(s) }),
        options.length > 1 ? el("div", {},
          el("div", { class: "alts-label", text: "Tap to swap" }),
          el("div", { class: "alts" }, options.map((d) => dealCard(d, {
            selected: pick && d.id === pick.id,
            onopen: () => { picks[i] = d; draw(); drawSummary(); },
          })))) : null].filter(Boolean));
    };
    draws.push(draw);
    const words = s.slot.garment ? [s.slot.colours[0], s.slot.garment].filter(Boolean).join(" ") : [...s.slot.colours, ...s.slot.keywords].slice(0, 4).join(", ");
    return el("section", { class: "slot" },
      el("div", { class: "slot-head" }, el("h3", { text: s.slot.category }), el("span", { text: words })), body);
  });
  const drawAll = () => { draws.forEach((d) => d()); drawSummary(); };
  drawAll();

  const switcher = looks.length > 1 ? el("div", { class: "look-switch" },
    segmented("o-look", looks.map((l, i) => [i, `Look ${i + 1} · ${money(l.total)}`]), 0, (v) => { picks = [...looks[Number(v)].picks]; drawAll(); }, "wide")) : null;

  const extraBox = el("div");
  box.replaceChildren(...[
    el("div", { class: "section-title", text: looks.length > 1 ? `${looks.length} outfits` : "Your outfit" }),
    switcher, summary,
    r.plan.theme && themeNote(status.themes[r.plan.theme]),
    ...slots,
    r.plan.theme && el("p", {}, el("a", { class: "btn", href: `#/deals?theme=${r.plan.theme}` }, `See All ${status.themes[r.plan.theme].name} Deals`)),
    status.extra && el("div", { class: "group", style: "margin-top:28px" },
      el("button", { class: "row row-btn", onclick: () => runExtra(`${r.plan.look} ${r.slots.map((s) => s.slot.category).slice(0, 2).join(" ")}`, extraBox) },
        el("span", { class: "grow", text: "Also check Country Road and lululemon" }), icon("chevron", "chev"))),
    extraBox,
  ].filter(Boolean));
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
    extra: d.change ? el("div", { class: `change ${d.change < 0 ? "down" : "up"}`,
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

  show(page("Stores", { narrow: true },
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
        el("span", { class: "value", text: s.tier === "premium" ? "Premium" : "Mid" })))),
    ...detailsGroup(),
    el("div", { class: "group-label", text: "Searched on request · paid" }),
    el("div", { class: "group" }, searched.map((s) =>
      el("div", { class: "row" }, el("span", { class: "grow", text: s.name }), el("span", { class: "value", text: status.extra ? "Ready" : "Needs key" })))),
    el("p", { class: "group-footer", text: status.extra
      ? `These shops block catalogue reads. Search them from Deals or Outfit through Serper, about A$0.002 a search. ${status.extra_used_today} of ${status.extra_cap} searches used today.`
      : "These shops block catalogue reads. Add SERPER_API_KEY to .env to search them on request (free for the first 2,500 searches)." }),
    el("div", { class: "group-label", text: "AI" }),
    el("div", { class: "group" },
      el("div", { class: "row" }, el("span", { class: "grow", text: "Read briefs with Claude" }),
        el("span", { class: "value", text: status.ai ? status.ai_model : "Needs ANTHROPIC_API_KEY or OPENROUTER_API_KEY" })),
      el("div", { class: "row" }, el("div", { class: "grow" }, "Style labels",
        el("span", { class: "sub", text: status.labels?.ai
          ? `${status.labels.labelled.toLocaleString()} of ${status.labels.total.toLocaleString()} items labelled by ${status.labels.model} · ${status.labels.used_today.toLocaleString()} of ${status.labels.cap.toLocaleString()} today`
          : "Free rules label every item. Add OPENROUTER_API_KEY for sharper labels." })),
        el("span", { class: "value", text: status.labels?.ai ? "Paid" : "Free" }))),
    status.labels?.ai && el("p", { class: "group-footer", text: "New items are labelled once, after shops update, about US$0.0001 each, capped per day. Anything not yet labelled uses the free rules." }),
    status.signed_in && el("div", { class: "group", style: "margin-top:28px" },
      el("button", { class: "row row-btn danger",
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
  if (path === "brands") return brandsView({ page, show });
  if (path === "outfit") return outfitView();
  if (path === "wardrobe") return wardrobeView({ page, show, dealCard, openProduct, imageWell, status: () => status });
  if (path === "saved") return savedView();
  if (path === "insights" || path === "analytics") {
    return insightsView({ page, show, dealCard, status: () => status });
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
  $("#side-refresh").replaceChildren(refreshNote, refreshBtn);
  drawRefreshControls();
  if (!location.hash) history.replaceState(null, "", "#/deals");
  route();
})();
