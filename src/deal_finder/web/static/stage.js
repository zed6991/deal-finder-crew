// The stage: today's best deals hung on the rail, with the tape measure below.
// 3D loads after the page and only where it runs well; elsewhere, and until it
// is ready, the same deals hang flat.

import { el, icon, safeUrl, sized } from "./ui.js";
import { bigTape } from "./tape.js";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
let rail; // one 3D scene for the whole visit; undefined until first asked for
const hooks = {};

async function getRail() {
  if (rail !== undefined) return rail;
  const { Rail } = await import("./rail.js");
  await document.fonts.ready;
  rail ??= Rail.create({ still, onmove: (i) => hooks.onmove?.(i), onpick: (i) => hooks.onpick?.(i) });
  return rail;
}

const offPct = (d) => Math.max(d.discount_pct || 0, d.drop_pct || 0);
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;

// Hang `items` inside `box`, and keep the scene the size of the box.
export async function mountRail(box, items, { onmove, onpick, start = 0 } = {}) {
  const live = await getRail();
  if (!live || !box.isConnected) return null;
  Object.assign(hooks, { onmove, onpick });
  live.onslow = () => {
    rail = null;
    box.classList.remove("live");
    live.canvas.remove();
    live.renderer.dispose();
  };
  await live.hang(items);
  if (!box.isConnected) return null;
  box.append(live.canvas);
  box.classList.add("live");
  live.resize();
  if (start) live.go(start);
  const sizes = new ResizeObserver(() => (box.isConnected ? live.resize() : sizes.disconnect()));
  sizes.observe(box);
  const seen = new IntersectionObserver(([entry]) => {
    if (!box.isConnected) { seen.disconnect(); return; }
    if (entry.isIntersecting) live.start(); else live.stop();
  });
  seen.observe(box);
  return live;
}

// Bolts of plain cloth, for the sign-in page.
export const hangCloth = (box) => mountRail(box, ["#1f2d52", "#7d8797", "#ffc92e", "#5b2030", "#33483c", "#b99b74", "#8fb1d6"].map((cloth) => ({ cloth })), { start: 3 });

function flatRail(items, open, go) {
  const hung = items.map((d, i) => {
    const src = sized(d.image, 600);
    return el("div", { class: "flat-piece", onclick: () => (i === flat.front ? open(d) : go(i)) },
      src ? el("img", { src, alt: "", referrerpolicy: "no-referrer", loading: i < 4 ? "eager" : "lazy" }) : el("span", {}, d.brand));
  });
  const flat = el("div", { class: "flat-rail", "aria-hidden": "true" }, hung);
  flat.show = (front) => {
    flat.front = front;
    hung.forEach((node, i) => {
      node.style.setProperty("--away", i - front);
      node.style.setProperty("--side", Math.sign(i - front));
      node.style.zIndex = 50 - Math.abs(i - front);
      node.classList.toggle("front", i === front);
    });
  };
  return flat;
}

export function stage(items, { open, best }) {
  let front = 0, live = null;
  const tape = bigTape();
  const rank = el("p", { class: "stage-rank" });
  const name = el("h2", { class: "stage-name" });
  const from = el("p", { class: "stage-from" });
  const shop = el("a", { class: "btn", target: "_blank", rel: "noopener noreferrer" });
  const details = el("button", { type: "button", class: "btn primary", onclick: () => open(items[front]) }, "See Details");
  const arrow = (by, label) => el("button", { type: "button", class: `stage-arrow${by < 0 ? " back" : ""}`, "aria-label": label, onclick: () => go(front + by) }, icon("chevron"));
  const back = arrow(-1, "Previous deal"), next = arrow(1, "Next deal");

  function draw(i) {
    front = i;
    const d = items[i];
    tape.measure(d);
    rank.textContent = i === 0 ? best : `${ordinal(i + 1)} best deal`;
    name.textContent = d.title;
    from.replaceChildren(el("b", { text: d.brand }), d.brand === d.store_name ? "" : ` at ${d.store_name}`,
      d.colours?.length > 1 ? `, ${d.colours.length} colours on sale` : "");
    const url = safeUrl(d.url);
    shop.hidden = !url;
    if (url) shop.href = url;
    shop.replaceChildren(`Shop at ${d.store_name}`, icon("arrow-up-right"));
    flat.show(i);
  }
  // Past either end, start again from the other.
  function go(to) {
    const i = (to + items.length) % items.length;
    if (live) live.go(i); else draw(i);
  }

  const flat = flatRail(items, open, go);
  const set = el("div", { class: "stage-set" }, flat);
  const node = el("section", { class: "stage", "aria-label": best, tabindex: -1 }, set, tape,
    el("div", { class: "stage-caption" },
      el("div", { class: "stage-words", "aria-live": "polite" }, rank, name, from),
      el("div", { class: "stage-actions" }, back, next, details, shop)));
  node.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") go(front + 1);
    if (e.key === "ArrowLeft") go(front - 1);
  });
  draw(0);
  requestAnimationFrame(async () => {
    live = await mountRail(set, items.map((d) => ({ image: d.image, brand: d.brand, pct: offPct(d) })), { onmove: draw, onpick: (i) => open(items[i]) });
    if (live && front) live.go(front);
  });
  return node;
}
