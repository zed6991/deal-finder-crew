// Cloth: a sheet of points held together by threads, hung from its top edge.
// Points live in world space, so moving the hanger makes the sheet swing.

export const COLS = 13;
export const ROWS = 17;
const COUNT = COLS * ROWS;
const GRAVITY = 5.5;
const DRAG = 0.982;
const PASSES = 4;

const at = (c, r) => r * COLS + c;

// Every thread: to the neighbours, across the diagonals, and two along to resist folding.
function threads(rest) {
  const list = [];
  const link = (a, c, r, give) => {
    if (c < 0 || c >= COLS || r >= ROWS) return;
    const b = at(c, r);
    const length = Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
    list.push([a, b, length, give]);
  };
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = at(c, r);
      link(a, c + 1, r, 0.5);
      link(a, c, r + 1, 0.5);
      link(a, c + 1, r + 1, 0.25);
      link(a, c - 1, r + 1, 0.25);
      link(a, c + 2, r, 0.08);
      link(a, c, r + 2, 0.08);
    }
  }
  return list;
}

// `held` is how much of the height the hanger holds; `body` is how firmly the
// sheet keeps its shape, from loose silk (0) to a structured jacket.
export class Cloth {
  constructor({ width, height, held, body, bulge }) {
    this.rest = new Float32Array(COUNT * 3);
    this.pos = new Float32Array(COUNT * 3);
    this.old = new Float32Array(COUNT * 3);
    this.goal = new Float32Array(COUNT * 3);
    this.pinned = new Uint8Array(COUNT);
    this.body = body;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = at(c, r);
        const across = c / (COLS - 1) - 0.5;
        this.rest[i * 3] = across * width;
        this.rest[i * 3 + 1] = -(r / (ROWS - 1)) * height;
        this.rest[i * 3 + 2] = bulge * Math.cos(across * Math.PI);
        this.pinned[i] = r === 0 || r / (ROWS - 1) < held ? 1 : 0;
      }
    }
    this.threads = threads(this.rest);
  }

  // Where the hanger would put every point if the cloth were stiff.
  place(x, y, z, angle) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (let i = 0; i < COUNT * 3; i += 3) {
      this.goal[i] = x + this.rest[i] * cos + this.rest[i + 2] * sin;
      this.goal[i + 1] = y + this.rest[i + 1];
      this.goal[i + 2] = z - this.rest[i] * sin + this.rest[i + 2] * cos;
    }
  }

  settle() {
    this.pos.set(this.goal);
    this.old.set(this.goal);
  }

  step(dt, air, hand) {
    const { pos, old, goal, pinned } = this;
    const fall = GRAVITY * dt * dt;
    for (let i = 0; i < COUNT; i++) {
      const k = i * 3;
      for (let axis = 0; axis < 3; axis++) {
        const now = pos[k + axis];
        const next = pinned[i] ? goal[k + axis] : now + (now - old[k + axis]) * DRAG + (goal[k + axis] - now) * this.body;
        old[k + axis] = now;
        pos[k + axis] = next;
      }
      if (pinned[i]) continue;
      pos[k + 1] -= fall;
      pos[k + 2] += air(pos[k], pos[k + 1]) * dt * dt;
      if (hand) this.brush(k, hand);
    }
    for (let pass = 0; pass < PASSES; pass++) this.tighten();
  }

  // A pointer moving past pushes the cloth the way it is going.
  brush(k, { x, y, dx, dy, reach }) {
    const near = 1 - Math.hypot(this.pos[k] - x, this.pos[k + 1] - y) / reach;
    if (near <= 0) return;
    this.pos[k] += dx * near;
    this.pos[k + 1] += dy * near * 0.4;
    this.pos[k + 2] -= Math.hypot(dx, dy) * near * 0.9;
  }

  tighten() {
    const { pos, pinned } = this;
    for (const [a, b, length, give] of this.threads) {
      if (pinned[a] && pinned[b]) continue;
      const p = a * 3, q = b * 3;
      const x = pos[q] - pos[p], y = pos[q + 1] - pos[p + 1], z = pos[q + 2] - pos[p + 2];
      const far = Math.hypot(x, y, z) || 1;
      const pull = ((far - length) / far) * give;
      const pa = pinned[a] ? 0 : pinned[b] ? 2 : 1;
      const pb = pinned[b] ? 0 : pinned[a] ? 2 : 1;
      pos[p] += x * pull * pa; pos[p + 1] += y * pull * pa; pos[p + 2] += z * pull * pa;
      pos[q] -= x * pull * pb; pos[q + 1] -= y * pull * pb; pos[q + 2] -= z * pull * pb;
    }
  }
}
