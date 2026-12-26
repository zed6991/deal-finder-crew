// Themes: who you want to dress like. The server knows each theme's brands
// and pieces; this names them, and lets one be picked.

import { choiceChips, el, emptyState } from "./ui.js";

const names = (themes) => Object.fromEntries(Object.entries(themes).map(([key, t]) => [key, t.name]));

// Old money is both a theme and a look, so looks leave out what themes already offer.
export const plainLooks = ({ aesthetics, themes }) => Object.fromEntries(Object.entries(aesthetics).filter(([key]) => !(key in themes)));

// A theme and a look answer the same question, so picking one clears the other.
export function lookRows(form, status) {
  const box = el("div", { class: "look-rows" });
  const row = (label, options, key, other) => el("div", { class: "row stack" }, el("span", { class: "row-label", text: label }),
    choiceChips(options, form[key], (v) => {
      form[key] = v;
      form[other] = "";
      draw();
    }));
  function draw() {
    const at = [...box.querySelectorAll("button")].indexOf(document.activeElement);
    box.replaceChildren(row("Dress like", names(status.themes), "theme", "aesthetic"), row("Or a look", plainLooks(status), "aesthetic", "theme"));
    if (at >= 0) box.querySelectorAll("button")[at].focus();
  }
  draw();
  box.draw = draw;
  return box;
}

// What a theme is and who makes it, so the person can judge our reading of it.
export function themeNote(theme) {
  const also = theme?.related.slice(0, 5).join(", ");
  return theme ? el("p", { class: "group-footer theme-note" }, `${theme.about}. `, el("b", { text: "Known for " }), `${theme.core.join(", ")}. `,
    el("b", { text: "Also " }), `${also} and more.`) : null;
}

export function unknownTheme({ status, onpick }) {
  return emptyState("sparkles", "We don’t know that one yet",
    status.ai ? "Pick one of these, or turn on Read my brief with AI (paid) and build it again."
      : "Pick one of these. To read any theme, add ANTHROPIC_API_KEY or OPENROUTER_API_KEY to .env (paid).",
    choiceChips(names(status.themes), "", onpick));
}
