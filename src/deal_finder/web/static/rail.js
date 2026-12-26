// The rail: a run of garments you can drag along, brush past and pull out.
// The one in front faces you; the rest hang side on, as they do in a shop.

import {
  BoxGeometry, BufferAttribute, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, DoubleSide,
  Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, Raycaster, Scene, ShadowMaterial, Sphere, SRGBColorSpace, TubeGeometry, Vector2, Vector3,
  WebGLRenderer,
} from "/vendor/three.min.js";
import { Cloth, COLS, ROWS } from "./cloth.js";
import { cutout } from "./cutout.js";
import { sized } from "./ui.js";

const RAIL_Y = 0.98;
const NECK = 0.17; // from the rail down to the top of a garment
const TALL = 1.55;
const LOOPS = 10; // from this many garments, the rail runs in an endless loop
const SET = 1.03; // half the height of the scene above the tape
const EYE = 0.16;
const STEP = 1 / 60;
const TURN = 1.12; // how far the garments at the sides turn away, in radians
const SLOW = 50; // milliseconds a frame: past this, dragging feels broken
const INK = "#101a33", TAPE = "#ffc92e";

const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (v, n) => ((v % n) + n) % n;

function canvasTexture(w, h, draw) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: w, height: h });
  draw(canvas.getContext("2d"), w, h);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// For items without a photo we can use: plain cloth with the brand sewn on.
function plainCloth(item) {
  return canvasTexture(600, 800, (ctx, w, h) => {
    ctx.fillStyle = item.cloth || "#2b3a63";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,.14)";
    for (let x = 24; x < w; x += 48) ctx.fillRect(x, 0, 2, h);
    if (!item.brand) return;
    ctx.fillStyle = "#f6f9fc";
    ctx.fillRect(w / 2 - 170, 250, 340, 110);
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 46px Archivo, sans-serif";
    ctx.fillText(item.brand, w / 2, 307, 300);
  });
}

function ticketTexture(pct) {
  return canvasTexture(160, 240, (ctx, w, h) => {
    ctx.fillStyle = TAPE;
    ctx.beginPath();
    ctx.moveTo(40, 0); ctx.lineTo(w - 40, 0); ctx.lineTo(w, 44); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.lineTo(0, 44);
    ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath(); ctx.arc(w / 2, 34, 11, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    ctx.font = "800 78px Archivo, sans-serif";
    ctx.fillText(`${pct}%`, w / 2, 142, w - 18);
    ctx.font = "600 40px Archivo, sans-serif";
    ctx.fillText("off", w / 2, 192);
  });
}

function loadPhoto(url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

// What to print on the cloth, and how that cloth should behave.
async function fabricFor(item) {
  const url = sized(item.image, 700);
  const photo = url && await loadPhoto(url);
  if (!photo) return { texture: plainCloth(item), aspect: 0.75, cut: false };
  const cut = cutout(photo);
  const source = cut || photo;
  const w = source.width, h = source.height;
  return { texture: canvasTexture(w, h, (ctx) => ctx.drawImage(source, 0, 0)), aspect: w / h, cut: Boolean(cut) };
}

// Soft boxes around the scene, so the chrome has something to reflect.
function studio(renderer) {
  const room = new Scene();
  room.background = new Color("#46526f");
  const panel = (at, [w, h], light) => {
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(light, light, light), side: DoubleSide }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel([0, 5, 2], [9, 2], 5);
  panel([-5, 1, 4], [2, 5], 3);
  panel([5, 0, 3], [1, 5], 2);
  panel([0, -5, 0], [9, 4], 0.05);
  const maker = new PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.03);
  maker.dispose();
  return texture;
}

function hookGeometry() {
  const points = [[0, -0.2], [0, -0.09], [0.012, -0.055], [0.042, -0.02], [0.04, 0.022], [0, 0.042], [-0.036, 0.022], [-0.04, -0.004]];
  return new TubeGeometry(new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0))), 40, 0.0075, 8);
}

function clothGeometry() {
  return new PlaneGeometry(1, 1, COLS - 1, ROWS - 1);
}

export class Rail {
  // Returns null where 3D would be missing or too slow to be pleasant.
  static create(options) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2", { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true });
    return context ? new Rail(canvas, context, options) : null;
  }

  constructor(canvas, context, { onmove, onpick, still = false }) {
    Object.assign(this, { canvas, onmove, onpick, still, garments: [], at: 0, target: 0, front: 0, time: 0, owed: 0, hand: null, gap: 0.46, clearing: 0.62 });
    this.renderer = new WebGLRenderer({ canvas, context, alpha: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(30, 1, 0.1, 30);
    this.buildSet();
    this.listen();
    this.frame = this.frame.bind(this);
  }

  buildSet() {
    const sun = new DirectionalLight("#fff6e6", 2.1);
    sun.position.set(-2.4, 3.6, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 2.6, bottom: -2.6, near: 1, far: 12 });
    const fill = new DirectionalLight("#ffffff", 0.9);
    fill.position.set(4, 1.5, 4);
    this.sun = sun;
    const wall = new Mesh(new PlaneGeometry(16, 7), new ShadowMaterial({ color: "#0a1330", opacity: 0.2 }));
    wall.position.z = -0.85;
    wall.receiveShadow = true;
    this.chrome = new MeshStandardMaterial({ color: "#c4ccd9", metalness: 1, roughness: 0.16, envMap: studio(this.renderer) });
    this.wood = new MeshStandardMaterial({ color: "#7a4a2b", roughness: 0.45 });
    const bar = new Mesh(new CylinderGeometry(0.026, 0.026, 18, 24), this.chrome);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = RAIL_Y;
    this.scene.add(sun, fill, new HemisphereLight("#ffffff", "#c9d4ea", 1.9), wall, bar);
    this.shapes = { hook: hookGeometry(), bar: new BoxGeometry(1, 0.05, 0.1), ticket: new PlaneGeometry(0.17, 0.255) };
  }

  // Swap everything on the rail. New garments slide in from the right.
  async hang(items) {
    const turn = this.turn = (this.turn || 0) + 1;
    const fabrics = await Promise.all(items.map(fabricFor));
    if (turn !== this.turn) return;
    this.garments.forEach((g) => this.takeDown(g));
    this.garments = items.map((item, i) => this.makeGarment(item, fabrics[i], i));
    Object.assign(this, { at: 0, target: 0, front: 0 });
    this.resize();
    this.start();
  }

  makeGarment(item, { texture, aspect, cut }, index) {
    const height = cut ? Math.min(TALL, 1.32 / aspect) : Math.min(TALL * 0.95, 1.2 / aspect);
    const width = height * aspect;
    const cloth = new Cloth({ width, height, held: cut ? 0.2 : 0, body: cut ? 0.05 : 0.02, bulge: cut ? 0.13 : 0.03 });
    const material = new MeshStandardMaterial({
      map: texture, roughness: 0.92, side: DoubleSide, transparent: cut, alphaTest: cut ? 0.12 : 0,
    });
    const mesh = new Mesh(clothGeometry(), material);
    mesh.geometry.setAttribute("position", new BufferAttribute(cloth.pos, 3));
    mesh.geometry.boundingSphere = new Sphere(new Vector3(), 50);
    Object.assign(mesh, { castShadow: true, receiveShadow: true, frustumCulled: false });
    mesh.userData.index = index;

    const hanger = new Group();
    const hook = new Mesh(this.shapes.hook, this.chrome);
    hook.castShadow = true;
    hanger.add(hook);
    if (!cut) {
      const bar = new Mesh(this.shapes.bar, this.wood);
      bar.scale.x = width + 0.05;
      bar.position.set(0, -NECK, 0.03);
      bar.castShadow = true;
      hanger.add(bar);
    }
    const garment = { item, mesh, cloth, hanger, width, entry: this.still ? 0 : 5 + index * 0.55, swing: 0, spin: 0, lastX: null, away: 0 };
    if (item.pct > 0) {
      const ticket = new Mesh(this.shapes.ticket, new MeshStandardMaterial({ map: ticketTexture(item.pct), transparent: true, alphaTest: 0.12, side: DoubleSide, roughness: 0.7 }));
      ticket.castShadow = true;
      garment.ticket = ticket;
      this.scene.add(ticket);
    }
    this.scene.add(mesh, hanger);
    this.pose(garment, index);
    cloth.settle();
    return garment;
  }

  takeDown({ mesh, hanger, ticket }) {
    this.scene.remove(mesh, hanger);
    mesh.geometry.dispose();
    for (const { material } of [mesh, ticket].filter(Boolean)) { material.map.dispose(); material.dispose(); }
    if (ticket) this.scene.remove(ticket);
  }

  // Put a garment's hanger where it belongs for the current scroll position.
  pose(g, index) {
    const away = this.fromFront(index) + g.entry;
    const looped = Math.abs(away - g.away) > this.garments.length / 2;
    g.away = away;
    const side = Math.sign(away), near = ease(Math.min(1, Math.abs(away)));
    const x = away * this.gap + side * near * this.clearing;
    const angle = -side * near * TURN;
    g.hanger.position.set(x, RAIL_Y, 0);
    g.hanger.rotation.y = angle;
    g.cloth.place(x, RAIL_Y - NECK, 0.01, angle);
    // Off one end and on at the other: arrive hanging still.
    if (looped) { g.cloth.settle(); g.lastX = null; }
    g.mesh.renderOrder = -Math.abs(away);
    if (g.ticket) this.poseTicket(g, x);
  }

  // The swing ticket hangs off the cloth and lags behind it.
  poseTicket(g, x) {
    const moved = g.lastX === null ? 0 : x - g.lastX;
    g.lastX = x;
    g.spin = (g.spin - g.swing * 0.045 - moved * 0.35) * 0.955;
    g.swing = clamp(g.swing + g.spin, -1.1, 1.1);
    const k = (Math.round(ROWS * 0.3) * COLS + COLS - 3) * 3;
    const angle = g.hanger.rotation.y;
    const { pos } = g.cloth;
    g.ticket.position.set(pos[k] + Math.sin(angle) * 0.06, pos[k + 1], pos[k + 2] + Math.cos(angle) * 0.06);
    g.ticket.rotation.set(0, angle, 0);
    g.ticket.rotateZ(g.swing);
    g.ticket.translateY(-0.11);
    g.ticket.renderOrder = g.mesh.renderOrder + 0.1;
  }

  get loops() { return this.garments.length >= LOOPS; }

  // Steps from the garment in front, the short way round when the rail loops.
  fromFront(index) {
    const n = this.garments.length, away = index - this.at;
    return this.loops ? wrap(away + n / 2, n) - n / 2 : away;
  }

  // Bring a garment to the front, the short way round. It counts as in front from
  // the moment it is asked for, not once the rail has travelled there.
  go(index) {
    const n = this.garments.length, away = index - this.target;
    this.target = this.loops ? Math.round(this.target + wrap(away + n / 2, n) - n / 2) : clamp(index, 0, n - 1);
    if (this.still) this.at = this.target;
    this.front = index;
    this.dragging = false;
    this.onmove?.(index);
    this.start();
  }

  // Fit the scene to the box: phones see one garment well, wide screens see the run.
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.plain ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    const wide = w / h;
    this.camera.aspect = wide;
    const half = Math.tan((this.camera.fov / 2) * (Math.PI / 180));
    // The canvas runs on behind the tape so shadows fall past it; frame the part above.
    const above = this.canvas.parentElement.clientHeight / h;
    const reachY = Math.max(SET / above, 0.7 / wide);
    this.middle = EYE + SET - reachY;
    this.reachX = reachY * wide;
    this.camera.position.set(0, this.middle, reachY / half);
    this.camera.lookAt(0, this.middle, 0);
    this.camera.updateProjectionMatrix();
    this.clearing = wide > 1 ? 0.62 : 0.42;
    this.gap = this.loops ? Math.max(0.46, (this.reachX + 0.3) / (this.garments.length / 2)) : 0.46;
    this.start();
  }

  toWorld(event) {
    const box = this.canvas.getBoundingClientRect();
    this.pointer = new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    return { x: this.pointer.x * this.reachX, y: this.pointer.y * (this.reachX / this.camera.aspect) + this.middle };
  }

  listen() {
    const { canvas } = this;
    let grip = null;
    canvas.addEventListener("pointerdown", (e) => {
      grip = { x: this.toWorld(e).x, at: this.target, far: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      const now = this.toWorld(e);
      if (this.last && !this.still) {
        this.hand = { ...now, dx: clamp((now.x - this.last.x) * 0.22, -0.05, 0.05), dy: clamp((now.y - this.last.y) * 0.22, -0.05, 0.05), reach: 0.42 };
      }
      this.last = now;
      if (!grip) { canvas.style.cursor = this.under() ? "pointer" : "grab"; return; }
      this.dragging = true;
      grip.far = Math.max(grip.far, Math.abs(now.x - grip.x));
      if (grip.far > 0.04) canvas.style.cursor = "grabbing";
      const to = grip.at - (now.x - grip.x) / (this.gap * 1.5);
      this.target = this.loops ? to : clamp(to, -0.4, this.garments.length - 0.6);
      if (this.still) this.at = this.target;
    });
    const release = (e) => {
      if (!grip) return;
      const tapped = grip.far <= 0.04 && e.type === "pointerup";
      grip = null;
      if (tapped) { this.toWorld(e); this.tap(); } else this.go(this.nearest(this.target));
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("pointerleave", () => { this.last = null; });
  }

  nearest(at) {
    const n = this.garments.length;
    return this.loops ? wrap(Math.round(at), n) : clamp(Math.round(at), 0, n - 1);
  }

  under() {
    this.ray ||= new Raycaster();
    this.ray.setFromCamera(this.pointer, this.camera);
    return this.ray.intersectObjects(this.garments.map((g) => g.mesh), false)[0];
  }

  tap() {
    const hit = this.under();
    if (!hit) return;
    const { index } = hit.object.userData;
    if (index === this.front) this.onpick?.(index); else this.go(index);
  }

  start() {
    if (this.running || !this.canvas.isConnected || !this.garments.length) return;
    this.running = true;
    this.then = performance.now();
    requestAnimationFrame(this.frame);
  }

  stop() { this.running = false; }

  // On a slow machine, first drop the shadows and extra pixels, then give up.
  watch(ms) {
    ms = Math.min(ms, 400); // a hidden tab comes back with one long frame
    this.spent = (this.spent || 0) + ms;
    this.drawn = (this.drawn || 0) + 1;
    if (this.spent < 1500) return;
    const slow = this.spent / this.drawn > SLOW;
    Object.assign(this, { spent: 0, drawn: 0 });
    if (!slow) return;
    if (this.plain) { this.stop(); this.onslow?.(); return; }
    this.plain = true;
    this.sun.castShadow = false;
    this.resize();
  }

  frame(now) {
    if (!this.running) return;
    if (!this.canvas.isConnected) { this.running = false; return; }
    this.watch(now - this.then);
    this.owed = Math.min(this.owed + (now - this.then) / 1000, STEP * 3);
    this.then = now;
    while (this.owed >= STEP) { this.owed -= STEP; this.advance(); }
    for (const { mesh } of this.garments) {
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.frame);
  }

  advance() {
    this.time += STEP;
    this.at += (this.target - this.at) * 0.095;
    const t = this.time;
    const air = this.still ? () => 0 : (x, y) => Math.sin(t * 1.1 + x * 1.7) * 0.5 + Math.sin(t * 2.3 + y * 3 + x) * 0.35;
    this.garments.forEach((g, i) => {
      g.entry *= 0.94;
      this.pose(g, i);
      g.cloth.step(STEP, air, this.hand);
    });
    this.hand = null;
    const front = this.nearest(this.at);
    if (this.dragging && front !== this.front) { this.front = front; this.onmove?.(front); }
  }
}
