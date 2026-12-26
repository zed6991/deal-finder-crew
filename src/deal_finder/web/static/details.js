// Reading product pages: a live check when an item opens, and filling in the
// colours and fabrics that sale listings leave out.

import { api, el, icon, toast } from "./ui.js";

const WATCHED = ["price", "was_price", "in_stock", "active", "colour", "composition", "sizes"];

// Ask the shop for this item's price and sizes now; redraw if anything moved.
export async function checkLive(d, redraw) {
  const fresh = await api(`/check/${encodeURIComponent(d.id)}`, { method: "POST" }).catch(() => null);
  const open = document.querySelector("#sheet:not([hidden]) [data-product]")?.dataset.product === d.id;
  if (!fresh || !open) return;
  if (WATCHED.some((k) => JSON.stringify(fresh[k]) !== JSON.stringify(d[k]))) redraw(fresh);
  if (fresh.price !== d.price) toast("Price just updated from the shop");
}

export const soldOut = (d) => !d.in_stock || d.active === false;

const filler = { running: false };

// One batch after another until everything is read or the person stops it.
async function fillAll(draw) {
  filler.running = true;
  while (filler.running) {
    draw("Reading product pages…");
    try {
      const r = await api("/details", { method: "POST" });
      draw();
      if (!r.read || !r.left) break;
    } catch (err) { toast(err.message); break; }
  }
  filler.running = false;
  draw();
}

export function detailsGroup() {
  const note = el("span", { class: "sub" });
  const btn = el("button", { type: "button", class: "btn" });
  const draw = async (busy) => {
    btn.replaceChildren(icon(filler.running ? "xmark" : "refresh"), filler.running ? "Stop" : "Read Details");
    if (busy) { note.textContent = note.textContent || busy; return; }
    const { read, total } = await api("/details");
    note.textContent = `${read.toLocaleString()} of ${total.toLocaleString()} read, best deals first`;
    btn.disabled = read >= total;
  };
  btn.addEventListener("click", () => {
    if (filler.running) { filler.running = false; btn.disabled = true; } else fillAll(draw);
  });
  draw();
  return [
    el("div", { class: "group-label", text: "Colours and fabrics · free" }),
    el("div", { class: "group" }, el("div", { class: "row" },
      el("div", { class: "grow" }, el("span", { text: "THE ICONIC and David Jones" }), note), btn)),
    el("p", { class: "group-footer", text: "Their sale lists leave out colour and fabric, so searches like “camel” or “wool” miss them. This opens each product page, about one a second, so reading them all takes over an hour. The best deals come first. Keep this page open; you can stop and carry on later." }),
  ];
}
