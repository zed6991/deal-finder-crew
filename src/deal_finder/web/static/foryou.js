// For You: complete looks from today's deals, picked for one saved style
// profile. First visit asks four quick questions; after that it opens on the
// looks. Tap a piece to swap it, or to say "not for me" so it never returns.

import {
  api, el, icon, money, sized, safeUrl, toast, emptyState, openSheet, closeSheet,
} from "./ui.js";

// Colour words the server understands (stylist.COLOURS), with a swatch each.
const COLOURS = {
  navy: "#1f2a44", black: "#111", white: "#fff", grey: "#9a9a9e", charcoal: "#3d3f44", blue: "#2f6fd6",
  sky: "#8fc1ea", green: "#2f7d4a", olive: "#6b6b2e", khaki: "#b9a77a", stone: "#cbbfa8", beige: "#e3d5b8",
  tan: "#c19a6b", brown: "#6b4226", camel: "#c69c6d", cream: "#f3ead6", burgundy: "#6d1f2c", red: "#d0312d",
  pink: "#f2a7c3", rust: "#b5532a", orange: "#f28c28", yellow: "#f2cc3d", purple: "#7a4fa3",
};
const STEPS = ["Your look", "What you dress for", "Colours", "Budget and fit"];
const SIZE_FIELDS = [["tops", "Tops", "M, L"], ["bottoms", "Waist", "32"], ["tailoring", "Jackets", "40, M"], ["shoes", "Shoes", "9, 42"]];

const lookId = (ids) => [...ids].sort().join("-").slice(0, 200);
const titleCase = (t) => String(t || "").toLowerCase().replace(/(^|[\s/-])\S/g, (c) => c.toUpperCase());

export async function foryouView(app) {
  const { page, show } = app;
  show(page("For You", {}, el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: "Picking your looks…" }))));
  let profile;
  try {
    ({ profile } = await api("/foryou/profile"));
  } catch (err) {
    show(page("For You", {}, el("div", { class: "error-card", text: err.message })));
    return;
  }
  if (!profile) return onboarding(app, null);
  return feed(app, profile);
}

// ── Style profile: four short steps ─────────────────────────

async function onboarding(app, existing) {
  const { page, show, status } = app;
  const st = status();
  const draft = {
    aesthetics: [], occasions: [], colours: [], avoid: [], budget: 600, skip_shops: [],
    ...(existing || {}),
  };
  const sizes = { ...st.settings.sizes };
  let step = 0;
  let samples = {};
  api("/foryou/samples").then((s) => { samples = s; if (step === 0) draw(); }).catch(() => {});

  const body = el("div", { class: "onboard" });
  const back = el("button", { type: "button", class: "btn", onclick: () => { step--; draw(); } }, "Back");
  const next = el("button", { type: "button", class: "btn primary" });
  next.addEventListener("click", async () => {
    if (step < STEPS.length - 1) { step++; draw(); return; }
    if (!draft.aesthetics.length && !draft.occasions.length) {
      toast("Pick a look or an occasion first");
      step = draft.aesthetics.length ? 1 : 0;
      draw();
      return;
    }
    next.disabled = true;
    try {
      await api("/settings", { method: "PUT", body: JSON.stringify({ sizes }) });
      await api("/foryou/profile", { method: "PUT", body: JSON.stringify(draft) });
      await app.refreshStatus();
    } catch (err) { toast(err.message); next.disabled = false; return; }
    feed(app, draft);
  });

  function toggleIn(list, value, max) {
    const i = list.indexOf(value);
    if (i >= 0) list.splice(i, 1);
    else if (list.length < max) list.push(value);
    else { toast(`Pick up to ${max}`); return false; }
    return true;
  }

  function lookTiles() {
    return el("div", { class: "style-tiles" }, Object.entries(st.aesthetics).map(([key, label]) => {
      const pics = (samples[key] || []).map((s) => sized(s.image, 360)).filter(Boolean);
      const on = draft.aesthetics.includes(key);
      const tile = el("button", { type: "button", class: `style-tile${on ? " on" : ""}`, "aria-pressed": String(on) },
        el("div", { class: `collage n${Math.min(pics.length, 3)}` },
          pics.length ? pics.slice(0, 3).map((src) => el("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }))
            : el("span", { class: "collage-ph" }, icon("shirt"))),
        el("span", { class: "style-tile-name" }, label, el("span", { class: "tick" }, icon("check"))));
      tile.addEventListener("click", () => { if (toggleIn(draft.aesthetics, key, 3)) draw(); });
      return tile;
    }));
  }

  function checkRows(options, list, max) {
    return el("div", { class: "group" }, Object.entries(options).map(([key, label]) => {
      const on = list.includes(key);
      const row = el("button", { type: "button", class: "row check-row", "aria-pressed": String(on) },
        el("span", { class: "grow", text: label }), on ? icon("check", "row-check") : null);
      row.addEventListener("click", () => { if (toggleIn(list, key, max)) draw(); });
      return row;
    }));
  }

  function colourChips(list, other) {
    return el("div", { class: "chips colour-chips" }, Object.entries(COLOURS).map(([name, hex]) => {
      const on = list.includes(name);
      const chip = el("button", { type: "button", class: "chip", "aria-pressed": String(on) },
        el("span", { class: "dot", style: `background:${hex}` }), titleCase(name));
      chip.addEventListener("click", () => {
        const i = other.indexOf(name);
        if (i >= 0) other.splice(i, 1); // a colour can't be both liked and avoided
        if (toggleIn(list, name, 12)) draw();
      });
      return chip;
    }));
  }

  function budgetAndFit() {
    const budget = el("input", { type: "number", min: 100, max: 20000, step: 10, inputmode: "numeric", "aria-label": "Budget per outfit", value: draft.budget });
    const slider = el("input", { type: "range", min: 150, max: 2500, step: 10, "aria-label": "Budget slider" });
    const sync = () => {
      slider.value = Math.min(2500, Math.max(150, Number(budget.value) || 150));
      slider.style.setProperty("--pct", `${((slider.value - 150) / 2350) * 100}%`);
      draft.budget = Math.max(100, Number(budget.value) || 600);
    };
    slider.addEventListener("input", () => { budget.value = slider.value; sync(); });
    budget.addEventListener("input", sync);
    sync();
    const feeds = st.stores.filter((s) => s.kind !== "search");
    return [
      el("div", { class: "group-label", text: "Budget per outfit" }),
      el("div", { class: "group" },
        el("div", { class: "row" }, el("span", { text: "Up to" }), el("span", { class: "money-field" }, "$", budget)),
        el("div", { class: "row" }, slider)),
      el("div", { class: "group-label", text: "Your sizes" }),
      el("div", { class: "group" }, SIZE_FIELDS.map(([g, label, hint]) => {
        const input = el("input", { type: "text", id: `fy-size-${g}`, placeholder: hint, value: sizes[g] || "", maxlength: 60 });
        input.addEventListener("input", () => { sizes[g] = input.value.trim(); });
        return el("div", { class: "row" }, el("label", { for: input.id, text: label }), input);
      })),
      el("p", { class: "group-footer", text: "Every piece in your looks will come in these sizes. List each size you wear, separated by commas." }),
      el("div", { class: "group-label", text: "Shops to skip" }),
      el("div", { class: "group" }, el("div", { class: "row stack" }, el("div", { class: "chips" }, feeds.map((s) => {
        const on = draft.skip_shops.includes(s.key);
        const chip = el("button", { type: "button", class: "chip", "aria-pressed": String(on), text: s.name });
        chip.addEventListener("click", () => { toggleIn(draft.skip_shops, s.key, 99); chip.setAttribute("aria-pressed", String(draft.skip_shops.includes(s.key))); });
        return chip;
      })))),
      el("p", { class: "group-footer", text: "Optional. Looks never use pieces from shops you pick here." }),
    ];
  }

  function draw() {
    const content = [
      () => [el("p", { class: "step-lead", text: "Which looks feel like you? Pick up to three." }), lookTiles()],
      () => [el("p", { class: "step-lead", text: "What do you need outfits for? Pick any." }), checkRows(st.occasions, draft.occasions, 5),
        el("p", { class: "group-footer", text: "Each look you picked is paired with each of these, so you get an outfit for every one." })],
      () => [el("p", { class: "step-lead", text: "Colours you love wearing" }), colourChips(draft.colours, draft.avoid),
        el("p", { class: "step-lead", style: "margin-top:28px", text: "Never show me" }), colourChips(draft.avoid, draft.colours)],
      budgetAndFit,
    ][step]();
    body.replaceChildren(
      el("div", { class: "steps", "aria-label": `Step ${step + 1} of ${STEPS.length}` },
        STEPS.map((name, i) => el("span", { class: i === step ? "on" : i < step ? "done" : "", title: name }))),
      el("h2", { class: "step-title", text: STEPS[step] }),
      ...content);
    back.hidden = step === 0;
    const picked = step === 0 ? draft.aesthetics.length : step === 1 ? draft.occasions.length : 1;
    next.textContent = step === STEPS.length - 1 ? "Show My Looks" : picked ? "Next" : "Skip";
    next.disabled = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  draw();
  show(page("For You", { narrow: true, actions: existing ? [el("button", { class: "text-btn", onclick: () => feed(app, existing) }, "Cancel")] : [] },
    el("p", { class: "subtitle", text: existing
      ? "Change anything, and your looks update to match."
      : "Answer four quick questions and get complete outfits from today’s deals, in your sizes and budget." }),
    body,
    el("div", { class: "form-actions onboard-actions" }, back, next)));
}

// ── Looks ───────────────────────────────────────────────────

async function feed(app, profile, round = 0) {
  const { page, show, status } = app;
  const st = status();
  const list = el("div", { class: "looks" }, Array.from({ length: 2 }, () => el("div", { class: "skeleton look-skeleton" })));
  const savedBox = el("div");
  const subtitle = el("p", { class: "subtitle" });
  const edit = el("button", { class: "text-btn", onclick: () => onboarding(app, profile) }, icon("sliders"), "Edit Style");
  const sizesSet = Object.values(st.settings.sizes || {}).some(Boolean);
  show(page("For You", { actions: [edit] },
    subtitle,
    !sizesSet && el("div", { class: "notice" },
      el("div", { class: "badge-icon", style: "background:var(--blue)" }, icon("shirt")),
      el("div", {}, el("h3", { text: "Add your sizes" }),
        el("p", { text: "Looks only use pieces in your sizes once you’ve added them." }),
        el("button", { class: "btn", onclick: () => onboarding(app, profile) }, "Add Sizes"))),
    list, savedBox));

  let saved = [];
  const redrawCards = [];
  const savedIds = () => new Set(saved.map((s) => s.id));
  async function loadSaved() {
    try { saved = await api("/foryou/saved"); } catch { saved = []; }
    drawSaved();
  }

  let r;
  try {
    [r] = await Promise.all([api(`/foryou?round=${round}`), loadSaved()]);
  } catch (err) {
    list.replaceChildren(el("div", { class: "error-card", text: err.message }));
    return;
  }
  if (!r.profile) return onboarding(app, null);
  profile = r.profile;

  const names = profile.aesthetics.map((a) => st.aesthetics[a]).filter(Boolean);
  subtitle.textContent = r.looks.length
    ? `${r.looks.length} ${r.looks.length === 1 ? "look" : "looks"} from today’s deals${names.length ? ` · ${names.join(", ")}` : ""}${r.sized ? " · in your sizes" : ""}`
    : "";

  if (!r.looks.length) {
    list.replaceChildren(emptyState("sparkles", "No looks right now",
      st.empty ? "Shops are still loading. Check back in a couple of minutes."
        : "Nothing on sale fits all of your picks. Try a bigger budget, fewer colours to avoid, or more sizes.",
      el("button", { class: "btn primary", onclick: () => onboarding(app, profile) }, "Edit Style")));
    return;
  }

  list.replaceChildren(...r.looks.map((look, i) => lookCard(look, i)),
    el("div", { class: "load-more" },
      el("button", { class: "btn", onclick: () => feed(app, profile, round + 1) }, icon("refresh"), "Show Different Looks")));

  function lookCard(look, index) {
    const card = el("article", { class: "look", "aria-label": look.title });
    const draw = () => {
      const picks = look.slots.map((s) => s.pick).filter(Boolean);
      const total = picks.reduce((a, d) => a + d.price, 0);
      const saving = picks.reduce((a, d) => a + d.saving, 0);
      const shops = new Set(picks.map((d) => d.store)).size;
      const id = lookId(picks.map((d) => d.id));
      const isSaved = savedIds().has(id);
      const saveBtn = el("button", { class: `btn save-look${isSaved ? " on" : ""}`, "aria-pressed": String(isSaved) },
        icon(isSaved ? "heart-fill" : "heart"), isSaved ? "Saved" : "Save Look");
      saveBtn.addEventListener("click", async () => {
        saveBtn.disabled = true;
        try {
          if (isSaved) await api(`/foryou/saved/${encodeURIComponent(id)}`, { method: "DELETE" });
          else await api("/foryou/saved", { method: "POST", body: JSON.stringify({ title: look.title, why: look.why, ids: picks.map((d) => d.id) }) });
          toast(isSaved ? "Look removed" : "Look saved. Find it at the bottom of For You.");
          await loadSaved();
        } catch (err) { toast(err.message); }
        draw();
      });
      const over = total > r.budget;
      card.replaceChildren(
        el("header", { class: "look-head" },
          el("div", { class: "look-titles" },
            el("div", { class: "eyebrow", text: index === 0 ? "Top pick for you" : `Look ${index + 1} of ${r.looks.length}` }),
            el("h2", { text: look.title }),
            el("p", { class: "look-why", text: look.why })),
          el("div", { class: "look-total" },
            el("div", { class: "v" }, money(total), el("small", { text: ` of ${money(r.budget)}` })),
            el("div", { class: "meter" }, el("i", { style: `width:${Math.min(100, (total / r.budget) * 100)}%;${over ? "background:var(--red)" : ""}` })),
            el("div", { class: "meter-caption" }, saving > 0 ? el("span", { class: "green", text: `You save ${money(saving)}` }) : null,
              ` · ${picks.length} pieces, ${shops} ${shops === 1 ? "shop" : "shops"}`))),
        el("div", { class: "pieces" }, look.slots.map((slot, i) => pieceTile(look, slot, i, draw))),
        el("footer", { class: "look-actions" }, saveBtn,
          el("span", { class: "look-hint", text: "Tap a piece to swap it or say it’s not for you" })));
    };
    draw();
    redrawCards.push(draw);
    return card;
  }

  function pieceTile(look, slot, i, redraw) {
    const d = slot.pick;
    if (!d) {
      return el("div", { class: "piece empty-piece" }, el("div", { class: "piece-img" }, icon("shirt")),
        el("div", { class: "piece-cat", text: slot.category }), el("div", { class: "piece-name", text: "Nothing fits right now" }));
    }
    const src = sized(d.image, 400);
    const pct = Math.max(d.discount_pct || 0, d.drop_pct || 0);
    const tile = el("button", { type: "button", class: "piece", "aria-label": `${slot.category}: ${d.brand}, ${d.title}, ${money(d.price)}. Swap or see details` },
      el("div", { class: "piece-img" },
        src ? el("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : icon("shirt"),
        pct > 0 && el("span", { class: "pill sale", text: `−${pct}%` })),
      el("div", { class: "piece-cat", text: slot.category }),
      el("div", { class: "piece-brand", text: d.brand }),
      el("div", { class: "piece-name", text: d.title }),
      el("div", { class: "price-row" },
        el("span", { class: `price${pct ? " sale" : ""}`, text: money(d.price) }),
        (d.was_price || d.prev_price) && el("span", { class: "was", text: money(d.was_price || d.prev_price) })));
    tile.addEventListener("click", () => swapSheet(look, slot, redraw));
    return tile;
  }

  function swapSheet(look, slot, redraw) {
    const d = slot.pick;
    const url = safeUrl(d.url);
    const src = sized(d.image, 500);
    const replace = (next) => {
      slot.alternates = [d, ...slot.alternates.filter((a) => a.id !== next.id)];
      slot.pick = next;
      redraw();
    };
    const notForMe = el("button", { class: "btn danger" }, icon("xmark"), "Not for Me");
    notForMe.addEventListener("click", async () => {
      notForMe.disabled = true;
      try { await api(`/foryou/dislike/${encodeURIComponent(d.id)}`, { method: "POST" }); } catch (err) { toast(err.message); notForMe.disabled = false; return; }
      // Drop its other colours too, as the server does.
      const fam = `${d.store}:${(d.title.split(" ")[0] || "").toLowerCase()}`;
      const rest = slot.alternates.filter((a) => `${a.store}:${(a.title.split(" ")[0] || "").toLowerCase()}` !== fam);
      slot.pick = rest[0] || null;
      slot.alternates = rest.slice(1);
      redraw();
      closeSheet();
      toast(slot.pick ? "Got it. Swapped, and you won’t see that again." : "Got it. You won’t see that again.");
    });
    openSheet(slot.category, [
      el("div", { class: "swap-current" },
        el("div", { class: "well" }, src ? el("img", { src, alt: "", referrerpolicy: "no-referrer" }) : icon("shirt")),
        el("div", {},
          el("div", { class: "brand-line" }, el("b", { text: d.brand }), d.brand !== d.store_name && el("span", { text: `at ${d.store_name}` })),
          el("h3", { text: d.title }),
          el("div", { class: "price-row" }, el("span", { class: "price sale", text: money(d.price) }),
            (d.was_price || d.prev_price) && el("span", { class: "was", text: money(d.was_price || d.prev_price) })),
          el("div", { class: "swap-actions" },
            url && el("a", { class: "btn primary", href: url, target: "_blank", rel: "noopener noreferrer" }, `Buy at ${d.store_name}`, icon("arrow-up-right")),
            el("button", { class: "btn", onclick: () => app.openProduct(d.id) }, "Details"),
            notForMe))),
      slot.alternates.length > 0 && el("div", { class: "group-label", text: "Swap for" }),
      slot.alternates.length > 0 && el("div", { class: "grid swap-grid" }, slot.alternates.map((a) =>
        app.dealCard(a, { onopen: () => { replace(a); closeSheet(); toast("Swapped"); } }))),
    ]);
  }

  function drawSaved() {
    if (!saved.length) { savedBox.replaceChildren(); return; }
    savedBox.replaceChildren(
      el("div", { class: "section-title" }, "Saved looks", el("span", { class: "retailer", text: `${saved.length}` })),
      el("div", { class: "group saved-looks" }, saved.map((s) => {
        const remove = el("button", { class: "icon-btn danger", "aria-label": `Remove ${s.title}` }, icon("trash"));
        remove.addEventListener("click", async (e) => {
          e.stopPropagation();
          try { await api(`/foryou/saved/${encodeURIComponent(s.id)}`, { method: "DELETE" }); } catch (err) { toast(err.message); return; }
          toast("Look removed");
          await loadSaved();
          redrawCards.forEach((f) => f());
        });
        return el("div", { class: "row saved-look" },
          el("div", { class: "thumbs" }, s.pieces.slice(0, 5).map((d) => {
            const t = sized(d.image, 120);
            return t ? el("img", { src: t, alt: "", loading: "lazy", referrerpolicy: "no-referrer", title: d.title, onclick: () => app.openProduct(d.id) }) : null;
          })),
          el("div", { class: "grow" },
            el("span", { text: s.title }),
            el("span", { class: "sub", text: `${money(s.total)}${s.gone ? ` · ${s.gone} sold out` : ""} · ${s.why}` })),
          remove);
      })));
  }
}
