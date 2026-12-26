// Wardrobe: a few pieces that all go together, counting what you already own.

import { api, choiceChips, el, emptyState, icon, local, money, reveal, segmented, toast, toggle } from "./ui.js";

const counted = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const ROLE_WORDS = { top: "a top", trousers: "trousers", shoes: "shoes" };

function ownedGroup(items, changed) {
  const input = el("input", { type: "text", class: "field", maxlength: 60, placeholder: "e.g. navy chinos", "aria-label": "Something you own" });
  const send = async (path, opts) => {
    try { changed(await api(`/wardrobe/owned${path}`, opts)); } catch (err) { toast(err.message); }
  };
  return [
    el("div", { class: "group-label", text: "What you own" }),
    el("form", { class: "group own-form", onsubmit: (e) => {
      e.preventDefault();
      if (input.value.trim()) send("", { method: "POST", body: JSON.stringify({ text: input.value.trim() }) });
    } },
    el("div", { class: "row" }, el("div", { class: "grow" }, input), el("button", { type: "submit", class: "btn" }, "Add Piece")),
    items.length > 0 && el("div", { class: "row" }, el("div", { class: "chips" }, items.map((d) => el("button", {
      type: "button", class: "chip", "aria-label": `Remove ${d.title}`,
      onclick: () => send(`/${encodeURIComponent(d.id)}`, { method: "DELETE" }),
    }, d.title, icon("xmark")))))),
    el("p", { class: "group-footer", text: "Tops, trousers, jackets and shoes you already have. They count in every outfit and cost nothing." }),
  ];
}

function outfitCard(ids, pieces, ctx) {
  return el("li", { class: "combo" }, ids.map((id) => pieces.get(id)).map((d) => {
    const inside = [el("span", { class: "well" }, ctx.imageWell(d, 200)), el("span", { class: "combo-name", text: d.title })];
    return d.store === "own" ? el("div", {}, inside)
      : el("button", { type: "button", onclick: () => ctx.openProduct(d.id) }, inside);
  }));
}

function renderResult(r, ctx, own) {
  const pieces = new Map([...r.owned, ...r.buy].map((d) => [d.id, d]));
  const missing = r.missing.map((m) => ROLE_WORDS[m]).join(" and ");
  return [
    el("div", { class: "section-title", text: counted(r.outfits, "outfit") }),
    el("div", { class: "summary" },
      el("div", {},
        el("div", { class: "k", text: `${counted(r.buy.length, "piece")} to buy` }),
        el("div", { class: "v" }, money(r.total), el("small", { text: ` of ${money(r.budget)}` })),
        el("div", { class: "meter" }, el("i", { style: `width:${Math.min(100, (r.total / r.budget) * 100)}%` })),
        el("div", { class: "meter-caption", text: `${money(r.budget - r.total)} left` })),
      el("div", {}, el("div", { class: "k", text: "You save" }), el("div", { class: `v${r.saved ? " green" : ""}`, text: money(r.saved) })),
      el("div", {}, el("div", { class: "k", text: "Before buying" }), el("div", { class: "v", text: counted(r.outfits_before, "outfit") }))),
    missing && el("div", { class: "error-card", text: `Nothing fits the budget and sizes for ${missing}. Raise the budget or turn off a filter.` }),
    r.buy.length > 0 && el("div", { class: "section-title", text: "To buy" }),
    el("div", { class: "grid" }, r.buy.map((d) => ctx.dealCard(d, {
      extra: el("button", { type: "button", class: "btn own-btn", onclick: (e) => { e.stopPropagation(); own(d); } }, icon("check"), "I Own This"),
    }))),
    r.examples.length > 0 && el("div", { class: "section-title", text: r.examples.length < r.outfits ? `${r.examples.length} of the outfits` : "The outfits" }),
    el("ul", { class: "combos" }, r.examples.map((ids) => outfitCard(ids, pieces, ctx))),
  ];
}

export async function wardrobeView(ctx) {
  const status = ctx.status();
  const form = { aesthetic: "", budget: 800, pieces: 8, my_sizes: true, min_tier: "", ...local.get("df.wardrobe", {}) };
  const results = el("div", {}, emptyState("shirt", "Your wardrobe appears here", "Add what you own, set a budget, then build it."));
  const ownedBox = el("div");
  const budget = el("input", { type: "number", min: 50, max: 20000, step: 10, inputmode: "numeric", "aria-label": "Budget", value: form.budget });
  let built = false;

  const build = async () => {
    form.budget = Number(budget.value);
    local.set("df.wardrobe", form);
    results.replaceChildren(el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: "Matching pieces…" })));
    reveal(results);
    try {
      results.replaceChildren(...renderResult(await api("/wardrobe", { method: "POST", body: JSON.stringify(form) }), ctx, own).filter(Boolean));
      built = true;
    } catch (err) { results.replaceChildren(el("div", { class: "error-card", text: err.message })); }
  };
  const drawOwned = (items) => ownedBox.replaceChildren(...ownedGroup(items, changed));
  const changed = (items) => { drawOwned(items); if (built) build(); };
  const own = async (d) => {
    try {
      changed(await api(`/wardrobe/owned/${encodeURIComponent(d.id)}`, { method: "PUT" }));
      toast("Added to what you own");
    } catch (err) { toast(err.message); }
  };
  drawOwned(await api("/wardrobe/owned"));

  const row = (label, sub, control) => el("div", { class: "row" }, el("div", { class: "grow" }, label, sub && el("span", { class: "sub", text: sub })), control);
  ctx.show(ctx.page("Wardrobe", {},
    el("p", { class: "subtitle", text: "A few pieces that all go together, chosen to make the most outfits for your budget." }),
    el("div", { class: "bench" }, el("div", {}, ownedBox, el("form", { onsubmit: (e) => { e.preventDefault(); build(); } },
      el("div", { class: "group-label", text: "What to buy" }),
      el("div", { class: "group" },
        row("Total to spend", null, el("span", { class: "money-field" }, "$", budget)),
        el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Most pieces to buy" }),
          segmented("w-pieces", [4, 6, 8, 10].map((n) => [n, String(n)]), form.pieces, (v) => { form.pieces = Number(v); }, "wide")),
        el("div", { class: "row stack" }, el("span", { class: "row-label", text: "Look" }),
          choiceChips(status.aesthetics, form.aesthetic, (v) => { form.aesthetic = v; })),
        row("In my sizes", "Set sizes in Stores", toggle(form.my_sizes, (v) => { form.my_sizes = v; }, "In my sizes")),
        row("Top brands only", "Ranked S or A in Brands", toggle(form.min_tier === "A", (v) => { form.min_tier = v ? "A" : ""; }, "Top brands only"))),
      el("div", { class: "form-actions" }, el("button", { type: "submit", class: "btn primary large" }, icon("shirt"), "Build Wardrobe")))),
    results)));
}
