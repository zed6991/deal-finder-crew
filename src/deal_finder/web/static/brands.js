// Brands: the tier list. Tap a brand to browse its deals or move it.

import { api, closeSheet, el, emptyState, icon, openSheet, segmented, tierBadge, toast } from "./ui.js";

const UNRANKED = "Not ranked yet: tap one to place it";
const counted = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

function brandSheet(brand, tiers, redraw) {
  const move = async (tier, done) => {
    try {
      const list = await api(`/brands/${encodeURIComponent(brand.key)}`, { method: "PUT", body: JSON.stringify({ tier }) });
      closeSheet();
      toast(done);
      redraw(list);
    } catch (err) { toast(err.message); }
  };
  openSheet(brand.name, [
    el("p", { class: "subtitle", text: `${counted(brand.on_sale, "item")} on sale, ${brand.items.toLocaleString()} in stock.` }),
    el("div", { class: "group-label", text: "Your rank" }),
    el("div", { class: "group" }, el("div", { class: "row stack" },
      segmented("brand-tier", Object.keys(tiers).map((t) => [t, t]), brand.tier, (t) => move(t, `${brand.name} moved to ${t}`), "wide"))),
    el("p", { class: "group-footer", text: brand.moved
      ? `You moved this one. We had it ${brand.default ? `in ${brand.default}` : "unranked"}.`
      : "Moving a brand changes its deal scores, and yours always wins." }),
    el("div", { class: "form-actions" },
      el("a", { class: "btn primary large", href: `#/deals?brand=${encodeURIComponent(brand.key)}` }, `See ${brand.name} Deals`),
      brand.moved && el("button", { class: "btn large", onclick: () => move("", `${brand.name} is back to our rank`) }, "Use Our Rank")),
  ]);
}

function tierRow(tier, about, brands, open) {
  return el("section", { class: "tier-row", "aria-label": tier ? `${tier} tier` : "Not ranked" },
    el("div", { class: "tier-head" }, tierBadge(tier || "–", "large"), el("p", { text: about })),
    el("div", { class: "chips" }, brands.length
      ? brands.map((b) => el("button", { type: "button", class: "chip", onclick: () => open(b), "aria-label": `${b.name}, ${counted(b.on_sale, "item")} on sale` },
        b.name, el("span", { class: "tier-count", text: b.on_sale.toLocaleString() }), b.moved && icon("check")))
      : el("span", { class: "tier-none", text: "None on sale right now" })));
}

function render(list, ctx) {
  let query = "";
  const rows = el("div", { class: "tiers" });
  const draw = () => {
    const seen = list.brands.filter((b) => (b.on_sale || b.moved) && b.name.toLowerCase().includes(query));
    const open = (b) => brandSheet(b, list.tiers, (next) => { list = next; draw(); });
    const row = (tier, about) => tierRow(tier, about, seen.filter((b) => b.tier === tier), open);
    rows.replaceChildren(...Object.entries(list.tiers).map(([t, about]) => row(t, about)),
      ...(seen.some((b) => !b.tier) ? [row("", UNRANKED)] : []));
  };
  const search = el("input", { type: "search", placeholder: "Find a brand", "aria-label": "Find a brand" });
  search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); draw(); });
  draw();
  return ctx.page("Brands", {},
    el("p", { class: "subtitle", text: "How well regarded each brand on sale is, for make, materials and name. The number is how many items are on sale. These ranks are opinions, so move any brand you see differently." }),
    el("a", { class: "btn primary tier-shop", href: "#/deals?min_tier=A" }, "Shop S and A Brands"),
    el("label", { class: "searchbar tier-search" }, icon("search"), search),
    rows);
}

export async function brandsView(ctx) {
  let list;
  try {
    list = await api("/brands");
  } catch (err) {
    ctx.show(ctx.page("Brands", {}, el("div", { class: "error-card", text: err.message })));
    return;
  }
  if (!location.hash.startsWith("#/brands")) return; // moved on while loading
  ctx.show(list.brands.length ? render(list, ctx)
    : ctx.page("Brands", { aside: ctx.refreshControl() },
      emptyState("check-seal", "No brands yet", "Refresh deals to read every shop. The brands on sale appear here, best first.")));
}
