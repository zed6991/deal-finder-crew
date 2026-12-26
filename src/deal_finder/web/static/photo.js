// Match a photo: shrink it here, have it read once (paid), and fill the outfit for free.

import { api, el, icon, reveal, toast } from "./ui.js";

const LONGEST = 1024; // enough to tell the clothes, and small to send

// Redrawing also drops what the camera wrote in the file, such as where it was taken.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

// The picture stays on this page, so the outfit can be judged against it.
const reference = (image) => el("figure", { class: "reference" },
  el("img", { src: `data:image/jpeg;base64,${image}`, alt: "Your outfit photo" }),
  el("figcaption", {}, el("strong", { text: "Your photo" }),
    el("span", { text: "Each piece below is the same kind of garment, in the closest colour on sale." })));

const imageIn = (transfer) => [...(transfer?.files || [])].find((f) => f.type.startsWith("image/"));

// `options` gives the budget and filters on the page; `onresult` draws the outfit.
export function photoGroup({ status, options, results, onresult }) {
  const { used_today: used, cap } = status.photos;
  const input = el("input", { type: "file", accept: "image/*", hidden: true, "aria-label": "Outfit photo" });
  const btn = el("button", { type: "button", class: "btn", onclick: () => input.click() }, icon("shirt"), "Choose Photo");
  btn.disabled = !status.ai;
  const match = async (file) => {
    if (!file || btn.disabled) return;
    btn.disabled = true;
    results.replaceChildren(el("div", { class: "result-meta" }, el("span", { class: "spinner" }), el("span", { text: "Reading your photo…" })));
    reveal(results);
    try {
      const image = await shrink(file).catch(() => { throw new Error("That file can’t be opened as a photo"); });
      onresult(await api("/photo", { method: "POST", body: JSON.stringify({ ...options(), image }) }));
      results.prepend(reference(image));
    } catch (err) {
      results.replaceChildren();
      toast(err.message);
    }
    btn.disabled = false;
  };
  input.addEventListener("change", () => {
    const [file] = input.files;
    input.value = "";
    match(file);
  });
  const drop = el("div", { class: "group photo-drop" });
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.toggle("over", !btn.disabled); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    const file = imageIn(e.dataTransfer);
    if (file) match(file);
    else if (!btn.disabled) toast("Save the picture first, or copy the image and paste it here");
  });
  const onpaste = (e) => {
    if (!btn.isConnected) { document.removeEventListener("paste", onpaste); return; }
    const file = imageIn(e.clipboardData);
    if (file) { e.preventDefault(); match(file); }
  };
  document.addEventListener("paste", onpaste);
  drop.append(el("div", { class: "row" },
    el("div", { class: "grow" }, "Find an outfit like one in a photo",
      el("span", { class: "sub", text: status.ai
        ? `Choose, paste or drop a picture. About 2 US cents each; repeats are free. ${used} of ${cap} used today`
        : "Add ANTHROPIC_API_KEY or OPENROUTER_API_KEY to .env to turn on" })),
    btn, input));
  return [
    el("div", { class: "group-label", text: "Match a photo · paid" }),
    drop,
    el("p", { class: "group-footer", text: "Uses the budget and options above. The photo is sent to Claude to be read, and is never stored here." }),
  ];
}
