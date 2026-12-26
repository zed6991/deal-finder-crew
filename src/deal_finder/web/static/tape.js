// The tape measure: money drawn to scale. The tape runs to what you pay; the
// empty outline past the cut is what you save.

import { el, money } from "./ui.js";

const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

// The dollar step that gives about `count` marks along the whole length.
const stepFor = (total, count) => NICE.find((n) => total / n <= count) || total;

export const wasPrice = (d) => Math.max(d.was_price || 0, d.prev_price || 0, d.price);

// A thin tape for a card.
export function tapeLine(d) {
  const was = wasPrice(d);
  if (was <= d.price) return null;
  const step = stepFor(was, 24);
  return el("div", { class: "tape-line", "aria-hidden": "true", style: `--to:${(d.price / was) * 100}%;--tick:${(step / d.price) * 100}%` }, el("i"));
}

// The big tape under the rail. `measure(d)` pulls it to another item.
export function bigTape() {
  const price = el("b", { class: "tape-price" });
  const marks = el("div", { class: "tape-marks", "aria-hidden": "true" });
  const strip = el("div", { class: "tape-strip" }, marks, price);
  const save = el("span", { class: "tape-save" });
  const was = el("span", { class: "tape-was" });
  const node = el("div", { class: "tape" }, el("div", { class: "tape-rest" }, save, was), strip);
  node.measure = (d) => {
    const full = wasPrice(d);
    const share = d.price / full;
    const small = innerWidth < 900;
    const step = stepFor(full, small ? 6 : 12);
    node.style.setProperty("--to", share);
    node.classList.toggle("short", share < 0.26);
    node.classList.toggle("whole", share > 0.72);
    price.textContent = money(d.price);
    save.textContent = full > d.price ? `You save ${money(full - d.price)}` : "";
    was.textContent = full > d.price ? `was ${money(full)}` : "";
    const count = Math.floor(full / step);
    marks.replaceChildren(...Array.from({ length: count }, (_, i) =>
      el("span", { style: `--at:${((i + 1) * step) / full}`, text: ((i + 1) * step).toLocaleString() })));
    marks.style.setProperty("--tick", step / full / (small ? 5 : 10));
  };
  return node;
}

// The deal score, read off a tape that slides to the number.
export function scoreTape(score) {
  const strip = el("div", { class: "score-strip" }, Array.from({ length: 11 }, (_, i) => el("span", { style: `--at:${i * 10}`, text: i * 10 })));
  const node = el("div", { class: "score-tape", role: "img", "aria-label": `Deal score ${score} out of 100` }, strip, el("i", { class: "score-mark" }));
  requestAnimationFrame(() => requestAnimationFrame(() => node.style.setProperty("--score", score)));
  return node;
}
