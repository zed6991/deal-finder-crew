// Match a photo: shrink it here, have it read once (paid), and fill the outfit for free.

import { api, el, icon, toast } from "./ui.js";

const LONGEST = 1024; // enough to tell the clothes, and small to send

// Redrawing also drops what the camera wrote in the file, such as where it was taken.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

// `options` gives the budget and filters on the page; `onresult` draws the outfit.
export function photoGroup({ status, options, results, onresult }) {
  const { used_today: used, cap } = status.photos;
  const input = el("input", { type: "file", accept: "image/*", hidden: true, "aria-label": "Outfit photo" });
  const btn = el("button", { type: "button", class: "btn", onclick: () => input.click() }, icon("shirt"), "Choose Photo");
  btn.disabled = !status.ai;
  input.addEventListener("change", async () => {
    const [file] = input.files;
    input.value = "";
    if (!file) return;
    btn.disabled = true;
    results.replaceChildren(el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: "Reading your photo…" })));
    results.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      const image = await shrink(file).catch(() => { throw new Error("That file can’t be opened as a photo"); });
      onresult(await api("/photo", { method: "POST", body: JSON.stringify({ ...options(), image }) }));
    } catch (err) {
      results.replaceChildren();
      toast(err.message);
    }
    btn.disabled = false;
  });
  return [
    el("div", { class: "group-label", text: "Match a photo · paid" }),
    el("div", { class: "group" }, el("div", { class: "row" },
      el("div", { class: "grow" }, "Find an outfit like one in a photo",
        el("span", { class: "sub", text: status.ai
          ? `About 2 US cents a photo; repeats are free. ${used} of ${cap} used today`
          : "Add ANTHROPIC_API_KEY or OPENROUTER_API_KEY to .env to turn on" })),
      btn, input)),
    el("p", { class: "group-footer", text: "Uses the budget and options above. The photo is sent to Claude to be read, and is never stored here." }),
  ];
}
