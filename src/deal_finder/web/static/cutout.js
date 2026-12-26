// Cut a garment out of its product photo, so it can hang as itself. Works on
// photos of the garment alone on a plain background. Anything else, such as a
// photo with a person in it, returns null and hangs as a print.

const SAME = 13; // how far a channel may drift and still be background
const CORNERS_AGREE = 14;
const SHADE = 60; // a dark garment's own soft shadow on the background is within this
const SHADE_DEEP = 12; // and no more than this many pixels from its edge

function backgroundOf(data, w, h) {
  const spots = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]].map(([x, y]) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  });
  const spread = [0, 1, 2].map((c) => Math.max(...spots.map((s) => s[c])) - Math.min(...spots.map((s) => s[c])));
  if (Math.max(...spread) > CORNERS_AGREE) return null;
  const mean = [0, 1, 2].map((c) => spots.reduce((sum, s) => sum + s[c], 0) / 4);
  return Math.min(...mean) > 205 ? mean : null;
}

// Spread out from `starts` through every pixel `open` allows, marking each one.
function flood(starts, open, mark, w, h) {
  const queue = [];
  const visit = (p) => { if (!mark[p] && open(p)) { mark[p] = 1; queue.push(p); } };
  starts.forEach(visit);
  for (let n = 0; n < queue.length; n++) {
    const p = queue[n], x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < w * (h - 1)) visit(p + w);
  }
  return queue;
}

function edges(w, h) {
  const list = [];
  for (let x = 0; x < w; x++) list.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) list.push(y * w, y * w + w - 1);
  return list;
}

// The biggest single piece: drops shop logos and trousers folded beside a jacket.
function biggestPiece(outside, w, h) {
  const seen = new Uint8Array(w * h);
  let best = [];
  for (let p = 0; p < w * h; p += 3) {
    if (outside[p] || seen[p]) continue;
    const piece = flood([p], (q) => !outside[q], seen, w, h);
    if (piece.length > best.length) best = piece;
  }
  return best;
}

function measure(piece, w, h) {
  const left = new Int32Array(h).fill(w), right = new Int32Array(h).fill(-1);
  for (const p of piece) {
    const x = p % w, y = (p - x) / w;
    if (x < left[y]) left[y] = x;
    if (x > right[y]) right[y] = x;
  }
  const rows = [...left.keys()].filter((y) => right[y] >= 0);
  return {
    top: rows[0], bottom: rows.at(-1),
    left: Math.min(...rows.map((y) => left[y])), right: Math.max(...rows.map((y) => right[y])),
    widths: rows.map((y) => right[y] - left[y] + 1),
  };
}

// A head is wider than the neck below it. A garment only widens from its collar.
function hasHead(widths) {
  let widest = 0;
  for (const width of widths.slice(4, Math.round(widths.length * 0.32))) {
    if (width < widest * 0.88) return true;
    widest = Math.max(widest, width);
  }
  return false;
}

function hangs(box, piece, w, h) {
  const across = box.right - box.left, down = box.bottom - box.top;
  const touches = box.left < 3 || box.right > w - 4 || box.top < 3 || box.bottom > h - 4;
  const solid = piece.length / (across * down);
  return !touches && down > h * 0.3 && across / down > 0.35 && across / down < 1.5 && solid > 0.5 && !hasHead(box.widths);
}

// Peel the photo's soft shadow off a dark garment. Pale ones are left alone, as
// their cloth and their shadow look the same.
function peelShadow(piece, far, inside, w) {
  const typical = piece.reduce((sum, p) => sum + far(p), 0) / piece.length;
  if (typical < SHADE * 1.6) return;
  for (let pass = 0; pass < SHADE_DEEP; pass++) {
    const rim = piece.filter((p) => inside[p] && far(p) < SHADE && [1, -1, w, -w].some((n) => !inside[p + n]));
    for (const p of rim) inside[p] = 0;
  }
}

export function cutout(image) {
  const w = image.naturalWidth, h = image.naturalHeight;
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: w, height: h });
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const photo = ctx.getImageData(0, 0, w, h);
  const { data } = photo;
  const bg = backgroundOf(data, w, h);
  if (!bg) return null;

  const far = (p) => Math.max(Math.abs(data[p * 4] - bg[0]), Math.abs(data[p * 4 + 1] - bg[1]), Math.abs(data[p * 4 + 2] - bg[2]));
  const isBackground = (p) => far(p) <= SAME;
  const outside = new Uint8Array(w * h);
  flood(edges(w, h), isBackground, outside, w, h);
  const piece = biggestPiece(outside, w, h);
  if (piece.length < w * h * 0.08) return null;
  const box = measure(piece, w, h);
  if (!hangs(box, piece, w, h)) return null;

  // Trim the outermost pixel, which has the background mixed in, and soften the next two.
  const inside = new Uint8Array(w * h);
  for (const p of piece) inside[p] = 1;
  peelShadow(piece, far, inside, w);
  const near = [1, -1, w, -w];
  const further = [2, -2, 2 * w, -2 * w, w + 1, w - 1, 1 - w, -w - 1];
  const furthest = [3, -3, 3 * w, -3 * w];
  for (let p = 0; p < w * h; p++) {
    if (!inside[p] || near.some((n) => !inside[p + n])) data[p * 4 + 3] = 0;
    else if (further.some((n) => !inside[p + n])) data[p * 4 + 3] = 90;
    else if (furthest.some((n) => !inside[p + n])) data[p * 4 + 3] = 190;
  }
  ctx.putImageData(photo, 0, 0);

  const out = document.createElement("canvas");
  Object.assign(out, { width: box.right - box.left + 1, height: box.bottom - box.top + 1 });
  out.getContext("2d").drawImage(canvas, -box.left, -box.top);
  return out;
}
