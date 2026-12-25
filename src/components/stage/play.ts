// Moves the painted scene. Every drawing is a sheet that can be bent: her head turns, her eyes and lids move, the bill runs
// out of her hand. What it shows comes from outside (the number, her mood, the stage of the sale); nothing here decides anything.
// Without WebGL the still pictures in Room.tsx stay in place and say the same.

import { ARM, ARM_K, ARM_X, ARM_Y, BILL_TOP, billLength, billTurn, billWidth, type Box, HER, HER_AT, HIGH, HOLDS, MUG, NOTE, OPEN_HAND, PALM, pic, type PoseName, POSE_FOR, POSES, reach, TABLE, TAG, TAG_HERS, TAG_HIS, WIDE } from "./cast";

export interface Beat { mood: string; stage: "pick" | "sold" | "stamped"; fresh: boolean; rolling: boolean; skipped: boolean; n: number }
export interface Play { set(b: Beat): void; away(yes: boolean): void; close(): void }

/** Room left under the painting for the end of a long bill. */
export const SPILL = 116;
const PINS = 7;
const GRID = 44;

const SHEET_V = `
attribute vec2 a; uniform vec4 uBox; uniform mat3 uM; uniform vec4 uP[${PINS}]; uniform vec4 uQ[${PINS}]; uniform vec2 uR[${PINS}];
uniform vec4 uHold; uniform vec2 uBoil; varying vec2 vP;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 p = uBox.xy + a * uBox.zw; vP = p; vec2 d = vec2(0.0);
  float hold = 1.0 - smoothstep(0.62, 1.0, length((p - uHold.xy) / uHold.zw));
  for (int i = 0; i < ${PINS}; i++) {
    float w = 1.0 - smoothstep(0.6, 1.04, length((p - uP[i].xy) / uP[i].zw));
    if (i == 0) w *= 1.0 - hold;
    vec2 q = p - uQ[i].xy; float c = cos(uR[i].x), s = sin(uR[i].x);
    d += w * (vec2(c * q.x - s * q.y, s * q.x + c * q.y) * uR[i].y - q + uQ[i].zw);
  }
  d += (vec2(h(a * 91.7 + uBoil.y), h(a * 57.3 + uBoil.y + 3.1)) - 0.5) * uBoil.x;
  gl_Position = vec4((uM * vec3(p + d, 1.0)).xy, 0.0, 1.0);
}`;
const SHEET_F = `
precision highp float; varying vec2 vP; uniform sampler2D uT; uniform vec4 uBox, uClip, uE0, uE1, uLook; uniform vec3 uTilt; uniform vec4 uShade;
vec2 eye(vec2 p, vec4 e, float t){
  float c = cos(t), s = sin(t); vec2 d = p - e.xy; vec2 q = vec2(c * d.x + s * d.y, c * d.y - s * d.x);
  float k = 1.0 - q.x * q.x / (e.z * e.z);
  if (k <= 0.0 || abs(q.y) > e.w * 5.0) return p;
  k = sqrt(k); float top = -e.w * k, bot = e.w * k, lid = mix(top, bot, uLook.z), y0 = top - e.w * 1.5, m = 6.0 * k;
  if (q.y > y0 && q.y < lid) q.y = q.y > lid - m ? top - (lid - q.y) : y0 + (q.y - y0) * (top - m - y0) / (lid - m - y0);
  else if (q.y >= lid && q.y < bot) q -= uLook.xy * max(0.0, 1.0 - q.x * q.x / (e.z * e.z) - q.y * q.y / (e.w * e.w));
  return e.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
}
void main(){
  vec2 p = vP;
  if (p.x < uClip.x || p.y < uClip.y || p.x > uClip.z || p.y > uClip.w) discard;
  if (uTilt.z > 0.5) p = eye(eye(p, uE0, uTilt.x), uE1, uTilt.y);
  vec4 c = texture2D(uT, (p - uBox.xy) / uBox.zw);
  gl_FragColor = uShade.w < 0.0 ? vec4(uShade.rgb, 1.0) * c.a * -uShade.w : c * uShade.w;
}`;
const RIBBON_V = `attribute vec2 a; attribute vec2 b; attribute vec4 c; uniform mat3 uM; varying vec2 vU; varying vec4 vC;
void main(){ vU = b; vC = c; gl_Position = vec4((uM * vec3(a, 1.0)).xy, 0.0, 1.0); }`;
// Mode 1: the bill, a picture with a shadow. Mode 0: a brush stroke with soft sides.
const RIBBON_F = `precision mediump float; varying vec2 vU; varying vec4 vC; uniform sampler2D uT; uniform float uMode;
void main(){ if (uMode > 0.5) { vec4 t = texture2D(uT, vU); gl_FragColor = vec4(t.rgb * vC.rgb, t.a) * vC.a; }
  else { float a = vC.a * (1.0 - smoothstep(0.35, 1.0, abs(vU.x))); gl_FragColor = vec4(vC.rgb * a, a); } }`;

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** Turn and stretch around a point, then move. */
const about = (px: number, py: number, rot: number, sx: number, sy: number, dx = 0, dy = 0): M => {
  const c = Math.cos(rot), s = Math.sin(rot);
  const m: M = [c * sx, s * sx, -s * sy, c * sy, 0, 0];
  return [m[0], m[1], m[2], m[3], px + dx - m[0] * px - m[2] * py, py + dy - m[1] * px - m[3] * py];
};
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (t: number) => { const k = clamp(t); return k * k * (3 - 2 * k); };

class Spring {
  v = 0;
  to: number;
  constructor(public x: number, private k: number, private c: number) { this.to = x; }
  step(dt: number) { this.v += ((this.to - this.x) * this.k - this.v * this.c) * dt; this.x += this.v * dt; }
  end() { this.x = this.to; this.v = 0; }
}
interface Pin { x: number; y: number; rx: number; ry: number; px: number; py: number; dx: number; dy: number; rot: number; s: number }
const pin = (x: number, y: number, rx: number, ry: number, dx = 0, dy = 0, rot = 0, s = 1, px = x, py = y): Pin => ({ x, y, rx, ry, dx, dy, rot, s, px, py });
const step = (a: number, b: number, x: number) => ease((x - a) / (b - a));
/** The same bend as in the shader, for the things that hang on her or on him. */
const bend = (pins: Pin[], x: number, y: number): [number, number] => {
  let [dx, dy] = [0, 0];
  for (const p of pins) {
    const w = 1 - step(0.6, 1.04, Math.hypot((x - p.x) / p.rx, (y - p.y) / p.ry));
    if (!w) continue;
    const [qx, qy, c, s] = [x - p.px, y - p.py, Math.cos(p.rot), Math.sin(p.rot)];
    dx += w * ((c * qx - s * qy) * p.s - qx + p.dx);
    dy += w * ((s * qx + c * qy) * p.s - qy + p.dy);
  }
  return [x + dx, y + dy];
};

interface Sheet { box: Box; m: M; pins?: Pin[]; hold?: boolean; boil?: number; clip?: readonly [number, number, number, number]; alpha?: number; shadow?: [number, number, number]; pose?: PoseName }

export function play(canvas: HTMLCanvasElement, root: HTMLElement, value: () => number, first: Beat): Play | null {
  const opts = { failIfMajorPerformanceCaveat: true, alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: "low-power" as const };
  const gl2 = canvas.getContext("webgl2", opts) as WebGL2RenderingContext | null;
  const gl = (gl2 ?? canvas.getContext("webgl", opts)) as WebGLRenderingContext | null;
  if (!gl) return null;
  // No graphics chip: every frame would take the processor a fifth of a second. The still pictures are better there.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))) return null;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ---------- drawing ----------
  const program = (v: string, f: string) => {
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const seen = new Map<string, WebGLUniformLocation | null>();
    return { p, ok: gl.getProgramParameter(p, gl.LINK_STATUS) as boolean, u: (n: string) => { if (!seen.has(n)) seen.set(n, gl.getUniformLocation(p, n)); return seen.get(n)!; } };
  };
  const sheet = program(SHEET_V, SHEET_F), ribbon = program(RIBBON_V, RIBBON_F);
  if (!sheet.ok || !ribbon.ok) return null;
  const grid = gl.createBuffer(), order = gl.createBuffer(), strip = gl.createBuffer();
  const dots = new Float32Array((GRID + 1) ** 2 * 2), tris = new Uint16Array(GRID * GRID * 6);
  for (let j = 0, k = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) { dots[k++] = i / GRID; dots[k++] = j / GRID; }
  for (let j = 0, k = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const n = j * (GRID + 1) + i; tris.set([n, n + 1, n + GRID + 1, n + 1, n + GRID + 2, n + GRID + 1], k); k += 6; }
  gl.bindBuffer(gl.ARRAY_BUFFER, grid);
  gl.bufferData(gl.ARRAY_BUFFER, dots, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tris, gl.STATIC_DRAW);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const pictures = new Map<string, WebGLTexture>();
  const upload = (name: string, src: TexImageSource) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (gl2) gl2.generateMipmap(gl2.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    pictures.set(name, t);
  };
  let shut = false;
  const load = async (name: string) => {
    const i = new Image();
    i.src = pic(name);
    await i.decode().catch(() => {});
    if (!shut && i.naturalWidth) upload(name, i);
  };

  let view: M = [1, 0, 0, 1, 0, 0];
  const mat = (m: M) => { const n = mul(view, m); return new Float32Array([n[0], n[1], 0, n[2], n[3], 0, n[4], n[5], 1]); };
  const [uP, uQ, uR] = [new Float32Array(PINS * 4), new Float32Array(PINS * 4), new Float32Array(PINS * 2)];
  let seed = 0, lid = 0;
  const look = { x: new Spring(0, 520, 34), y: new Spring(0, 520, 34) };
  const draw = (name: string, o: Sheet) => {
    const t = pictures.get(name);
    if (!t) return;
    gl.useProgram(sheet.p);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.bindBuffer(gl.ARRAY_BUFFER, grid);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    for (let i = 0; i < 3; i++) gl.disableVertexAttribArray(i);
    const a = gl.getAttribLocation(sheet.p, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (let i = 0; i < PINS; i++) {
      const p = o.pins?.[i];
      uP.set(p ? [p.x, p.y, p.rx, p.ry] : [-9e3, -9e3, 1, 1], i * 4);
      uQ.set(p ? [p.px, p.py, p.dx, p.dy] : [0, 0, 0, 0], i * 4);
      uR.set(p ? [p.rot, p.s] : [0, 1], i * 2);
    }
    gl.uniform4fv(sheet.u("uP"), uP);
    gl.uniform4fv(sheet.u("uQ"), uQ);
    gl.uniform2fv(sheet.u("uR"), uR);
    gl.uniform4fv(sheet.u("uBox"), o.box);
    gl.uniformMatrix3fv(sheet.u("uM"), false, mat(o.m));
    gl.uniform4f(sheet.u("uHold"), o.hold ? HOLDS.x : -9e3, HOLDS.y, HOLDS.rx, HOLDS.ry);
    gl.uniform2f(sheet.u("uBoil"), calm.matches ? 0 : (o.boil ?? 0), seed);
    const c = o.clip ?? [-1e4, -1e4, 1e4, 1e4];
    gl.uniform4f(sheet.u("uClip"), c[0], c[1], c[2], c[3]);
    const e = o.pose && POSES[o.pose].eyes;
    gl.uniform3f(sheet.u("uTilt"), e ? e[0].tilt : 0, e ? e[1].tilt : 0, e ? 1 : 0);
    if (e) {
      gl.uniform4f(sheet.u("uE0"), e[0].x, e[0].y, e[0].w, e[0].h);
      gl.uniform4f(sheet.u("uE1"), e[1].x, e[1].y, e[1].w, e[1].h);
      gl.uniform4f(sheet.u("uLook"), look.x.x, look.y.x, lid, 0);
    }
    gl.uniform4f(sheet.u("uShade"), ...(o.shadow ?? [0, 0, 0]), o.shadow ? -(o.alpha ?? 1) : (o.alpha ?? 1));
    gl.drawElements(gl.TRIANGLES, tris.length, gl.UNSIGNED_SHORT, 0);
  };
  const band = new Float32Array(160 * 8);
  /** Draws a strip through pairs of points: left x, y, right x, y, how far along the picture, colour. */
  const lay = (n: number, texture?: string) => {
    const t = texture && pictures.get(texture);
    if (texture && !t) return;
    gl.useProgram(ribbon.p);
    if (t) gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1f(ribbon.u("uMode"), t ? 1 : 0);
    gl.uniformMatrix3fv(ribbon.u("uM"), false, mat([1, 0, 0, 1, 0, 0]));
    gl.bindBuffer(gl.ARRAY_BUFFER, strip);
    gl.bufferData(gl.ARRAY_BUFFER, band.subarray(0, n * 8), gl.DYNAMIC_DRAW);
    for (const [name, size, off] of [["a", 2, 0], ["b", 2, 8], ["c", 4, 16]] as const) {
      const l = gl.getAttribLocation(ribbon.p, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 32, off);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n);
  };
  /** One soft brush stroke along f(0..1), thin at both ends. */
  const stroke = (f: (u: number) => [number, number], from: number, to: number, width: number, rgb: [number, number, number], alpha: number) => {
    if (alpha <= 0.01 || to <= from) return;
    const N = 18;
    for (let i = 0; i <= N; i++) {
      const u = from + ((to - from) * i) / N, [x, y] = f(u), [x2, y2] = f(u + 0.01), l = Math.hypot(x2 - x, y2 - y) || 1;
      const w = width * Math.sin((Math.PI * (i + 0.35)) / (N + 0.7)) ** 0.7, nx = (-(y2 - y) / l) * w, ny = ((x2 - x) / l) * w;
      band.set([x + nx, y + ny, -1, 0, ...rgb, alpha, x - nx, y - ny, 1, 0, ...rgb, alpha], i * 16);
    }
    lay((N + 1) * 2);
  };

  // ---------- acting ----------
  let beat = first;
  let shown: PoseName = "worry", next: PoseName | null = null;
  let t = 0, moodAt = 0, last = 0, raf = 0, off = false, live = false, slow = 0, fine = 1;
  let plans: { at: number; go: () => void }[] = [];
  const plan = (after: number, go: () => void) => { if (calm.matches) go(); else plans.push({ at: t + after, go }); };
  const s = {
    squash: new Spring(0, 620, 24), grow: new Spring(1, 260, 22), x: new Spring(0, 240, 22), y: new Spring(0, 320, 20), lean: new Spring(0, 200, 19),
    headTurn: new Spring(0, 260, 21), headX: new Spring(0, 300, 22), headY: new Spring(0, 300, 22), browL: new Spring(0, 420, 28), browR: new Spring(0, 420, 28),
    handX: new Spring(0, 260, 20), handY: new Spring(0, 380, 20), armX: new Spring(ARM_X.offer, 190, 20), armY: new Spring(0, 260, 14), armTurn: new Spring(0, 150, 9),
    tag: new Spring(0, 46, 2.1), bill: new Spring(billLength(value()), 520, 27), mug: new Spring(0, 700, 17), thump: new Spring(0, 900, 26), wind: new Spring(0.8, 60, 14), curtain: new Spring(0, 34, 3.2), leaf: new Spring(0, 60, 4),
  };
  const all = [...Object.values(s), look.x, look.y];
  /** How wildly the bill still swings. */
  let wave = 0;
  let hers = false, open = false, ripple = -9, huff = -9, flip = -9, days = first.n, blink = 1.4, tagShown = 1;
  const cash = { from: -9, back: -9 };

  const soon = (d: number) => (calm.matches ? t - 1 : t + d);
  const jolt = (f: number) => { s.mug.v -= 330 * f; s.thump.v += 210 * f; s.tag.v += 2.4 * f; s.armY.v -= 130 * f; wave += 0.16 * f; ripple = t; };
  const strike = (p: PoseName) => {
    // Two quick drawings, no fade: she sinks, then the new pose springs up.
    if (calm.matches) { shown = p; return; }
    s.squash.v = -2.6;
    next = p;
    plans = plans.filter((x) => x.go !== swap);
    plans.push({ at: t + 0.05, go: swap });
  };
  function swap() {
    if (!next) return;
    if (!pictures.has("aunty-" + next)) { plan(0.05, swap); return; }
    shown = next;
    next = null;
    s.squash.x = -0.075;
    s.squash.v = 3.1;
  }
  const newMood = (mood: string) => {
    moodAt = t;
    const p = POSE_FOR[mood];
    if (mood === "joy") {
      // She goes for the plug, and has it.
      strike("hope");
      s.x.v = -900;
      plan(0.2, () => { strike("joy"); });
      plan(0.25, () => { hers = true; open = true; s.armX.x = ARM_X.offer - 60; s.armX.v = -500; s.tag.v = 9; s.tag.x = 0.5; });
      cash.from = soon(0.66);
      cash.back = 1e9;
      return;
    }
    if (mood === "shock") {
      // The stamp comes down 0.42 s after this (home.css, slam).
      const hit = () => { strike("shock"); jolt(1.5); s.x.v = 520; s.y.v = -420; s.squash.v = 4; tagShown = 0; };
      if (beat.skipped) { plans = []; hers = open = true; hit(); cash.back = t - 1; } else { plan(0.42, hit); cash.back = soon(0.78); }
      return;
    }
    if (p) strike(p);
    if (mood === "glare") { plan(0.06, () => { s.handY.x = -84; s.handY.v = -300; }); plan(0.16, () => { s.handY.v = 2600; }); plan(0.2, () => { s.handY.x = 5; s.handY.v = 0; s.squash.v -= 2; jolt(1.25); }); huff = t + 0.24; wave = 0.5; }
    if (mood === "no") wave = 0.34;
    if (mood === "flat") wave = 0.2;
    if (mood === "hope") { wave = 0.3; s.armX.v = -260; s.tag.v = 3; }
  };
  const tap = () => {
    // Everything answers in the first frame after a tap.
    flip = t;
    days = beat.n;
    s.armTurn.v += 1.1;
    s.tag.v -= 4.2;
    wave += 0.24;
    s.squash.v -= 1.2;
    s.leaf.v += 0.9;
  };
  const reset = () => { plans = []; next = null; hers = open = false; tagShown = 1; cash.from = cash.back = -9; s.armX.to = ARM_X.offer; };

  /** Where everything wants to be now. */
  const aim = () => {
    const m = beat.mood, τ = t - moodAt, on = calm.matches ? 0 : 1;
    const you = shown === "worry" || shown === "flat" || shown === "hope" ? 12 : shown === "shock" ? 8 : 0;
    const paper: [number, number] = [shown === "glare" || shown === "no" ? 10 : 17, 4];
    const near = reach(value());
    let [gx, gy, turn, hx, hy, bl, br, lean, x, y, grow, handX, handY] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0];
    if (m === "look") { [gx, gy] = paper; turn = 0.05; hx = 6; hy = 7; }
    if (m === "worry") {
      // She looks at you, at her bill, at the plug, and at you again.
      const c = τ % 5.6;
      if (on && c > 1.7 && c < 3.4) { [gx, gy] = paper; turn = 0.075; hx = 9; hy = 9; bl = br = 5; }
      else if (on && c >= 3.4 && c < 4.5) { turn = -0.05; hx = -9; lean = -0.012; }
      else { gx = you; bl = -9; br = -7; turn = 0.012; }
    }
    if (m === "glare") {
      const k = Math.exp(-τ * 1.5) * on;
      hx = Math.sin(τ * 70) * 5 * k; hy = 6; grow = 1.03 + 0.05 * k; bl = br = 4 + 3 * Math.sin(τ * 9) * on;
      gx = on && τ % 3.4 > 2.5 ? 9 : 0; gy = gx ? 3 : 0;
    }
    if (m === "no") {
      const again = τ % 3.6, k = Math.exp(-again * 1.7) * on;
      hx = Math.sin(again * 13) * 15 * k; turn = -0.03 + Math.sin(again * 13 + 0.6) * 0.045 * k; hy = -5; bl = br = -4;
    }
    if (m === "flat") {
      const c = τ % 3;
      lean = -0.018; x = -2 - 22 * near; gx = on && c > 1.7 ? you : 0; bl = -5 - (on && c > 1.7 && c < 2.3 ? 13 : 0); br = 3; turn = on && c > 1.7 ? 0.03 : -0.03;
      handX = -8 - 44 * near * ease(τ / 2.2); handY = on ? -Math.abs(Math.sin(τ * 7)) * 9 * (c < 1.6 ? 1 : 0) : 0;
    }
    if (m === "hope") {
      lean = -0.03; x = -10 - 28 * near * ease(τ / 2.5); handX = -20 * near * ease(τ / 1.6) + Math.sin(τ * 21) * 5 * on * (τ % 1.5 < 0.7 ? 1 : 0); handY = Math.sin(τ * 6) * 5 * on;
      bl = br = -7 - 5 * Math.sin(τ * 5) * on; gx = on && τ % 2.6 > 2 ? you : 0; hy = Math.sin(τ * 5) * 4 * on;
    }
    if (m === "joy") {
      const k = (0.35 + 0.65 * Math.exp(-τ * 0.6)) * on;
      if (shown === "hope") { x = -66; lean = -0.05; }
      else { y = -Math.abs(Math.sin(τ * 11)) * 13 * k; hy = Math.sin(τ * 22) * 4 * k; turn = -0.03 + Math.sin(τ * 5.5) * 0.035 * k; handY = Math.sin(τ * 11 + 1) * 9 * k; }
    }
    if (m === "shock") {
      if (shown === "shock") { x = 14; hy = -7; bl = br = -9; hx = Math.sin(τ * 47) * 2.4 * Math.exp(-Math.max(0, τ - 0.5)) * on; [gx, gy] = on && τ % 3.2 > 2 ? [you, 0] : [4, 6]; handX = -8; }
    }
    // Asleep she is not: a slow breath under everything.
    y += Math.sin(t * 1.9) * 1.6 * on;
    look.x.to = gx; look.y.to = gy;
    s.headTurn.to = turn; s.headX.to = hx; s.headY.to = hy; s.browL.to = bl; s.browR.to = br; s.lean.to = lean; s.x.to = x; s.y.to = y; s.grow.to = grow; s.handX.to = handX; s.handY.to = handY;
    const p = value(), use = (100 - p) / 100;
    s.bill.to = billLength(p);
    s.wind.to = clamp((use - 0.62) / 1.2);
    const gone = beat.stage === "stamped" && t > cash.back + 0.06;
    s.armX.to = gone ? ARM_X.gone : open ? ARM_X.open + (t > cash.from + 0.34 ? 4 : 0) : m === "hope" ? ARM_X.tease : ARM_X.offer;
    // Before the first tap the plug wants to be sold.
    const w = t % 2.6;
    s.armTurn.to = beat.fresh && on && w > 0.7 && w < 1.7 ? Math.sin((w - 0.7) * 12.6) * 0.055 : Math.sin(t * 1.3) * 0.006 * on;
    s.curtain.to = (Math.sin(t * 2.1) * 0.6 + Math.sin(t * 3.7 + 1) * 0.4 + 0.7) * s.wind.x * on;
    s.leaf.to = Math.sin(t * 2.6) * 0.022 * s.wind.x * on;
  };

  const text = (name: string) => root.querySelector<HTMLElement>(`[data-t="${name}"]`);
  const place = (el: HTMLElement | null, x: number, y: number, rot: number, alpha: number) => {
    if (!el) return;
    el.style.transform = `translate(${((x / WIDE) * 100).toFixed(3)}cqw, ${((y / WIDE) * 100).toFixed(3)}cqw) translate(-50%, -50%) rotate(${rot.toFixed(4)}rad)`;
    el.style.opacity = String(alpha);
  };

  const paint = () => {
    const w = canvas.clientWidth, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const px = Math.round(Math.min(1500, w * dpr) * fine), py = Math.round((px * (HIGH + SPILL)) / WIDE);
    if (!px) return;
    if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
    gl.viewport(0, 0, px, py);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    view = [2 / WIDE, 0, 0, -2 / (HIGH + SPILL), -1, 1];
    const on = calm.matches ? 0 : 1;
    seed = on ? Math.floor(t * 6) % 4 : 0;

    // the room: the curtain and the calendar in the wind, the table under a fist
    const c = s.curtain.x, buzz = s.wind.x > 0.6 && on ? Math.sin(t * 47) * 1.1 * s.wind.x : 0;
    const all1: Box = [0, 0, WIDE, HIGH];
    const roomPins = [
      pin(22, 500, 96, 170, c * 20, 0, 0, 1), pin(52, 200, 92, 170, c * 9, 0), pin(378, 330, 128, 190, 0, 0, s.leaf.x, 1, 374, 202),
      pin(770, 140, 300, 130, 0, buzz), pin(512, 1010, 900, 90, 0, s.thump.x),
    ];
    draw("room", { box: all1, m: [1, 0, 0, 1, 0, 0], pins: roomPins });
    // three days on the calendar, and the leaf that goes when you try others
    const cell = (k: number) => bend(roomPins, 317 + (k % 5) * 29.6, 316 + Math.floor(k / 5) * 31);
    const ring = (n: number, lift: number) => {
      const a = (n * 7 + 3) % 18;
      for (let k = a; k < a + 3; k++) {
        const [x, y] = cell(k), yy = 284 + (y - 284) * lift;
        stroke((u) => [x + Math.cos(u * 6.9 + k) * (11.5 + u), yy + Math.sin(u * 6.9 + k) * (11 - u) * lift], 0, 1, 2.6, [0.76, 0.2, 0.13], 0.85);
      }
    };
    ring(days, 1);
    const f = (t - flip) / 0.3;
    if (on && f >= 0 && f < 1) {
      const lift = 1 - f * f;
      draw("room", { box: all1, m: about(378, 284, 0, 1, lift, f * 10, 0), pins: roomPins, clip: [290, 285, 468, 450] });
      if (days > 0) ring(days - 1, lift);
    }
    // the air conditioner blows as hard as it ran
    if (s.wind.x > 0.02) for (let k = 0; k < 4; k++) {
      const h = on ? (t * (0.32 + 0.3 * s.wind.x) + k * 0.31) % 1.35 : 0.72;
      stroke((u) => [606 + k * 34 - 290 * u - 18 * Math.sin(u * 6 + k * 0.4), 200 + k * 9 + 170 * u ** 1.5 + 13 * Math.sin(u * 8 + k * 0.5)], Math.max(0, h - 0.42), Math.min(1, h), 5.6, [0.3, 0.48, 0.6], (0.2 + 0.62 * s.wind.x) * (1 - ease((h - 0.75) / 0.6)));
    }

    // her
    const p = POSES[shown], a = s.squash.x;
    const her = mul(about(150 + 0.86 * 560, TABLE + 40, s.lean.x, s.grow.x * (1 - a * 0.7), s.grow.x * (1 + a), s.x.x, s.y.x), [HER_AT.k, 0, 0, HER_AT.k, HER_AT.x, HER_AT.y]);
    const breath = on * Math.sin(t * 1.9 - 0.5);
    const pins = [
      pin(p.head.x, p.head.y, p.head.rx, p.head.ry, s.headX.x, s.headY.x, s.headTurn.x, 1, p.head.px, p.head.py),
      pin(560, 1150, 420, 300, 0, breath * -2, 0, 1 + breath * 0.004),
      pin(p.hand.x, p.hand.y, p.hand.r, p.hand.r, s.handX.x, s.handY.x, shown === "no" ? Math.sin((t - moodAt) * 15) * 0.2 * on * Math.exp(-((t - moodAt) % 3.6) * 1.3) : 0, 1, p.hand.px, p.hand.py),
      pin(p.brows[0], p.brows[1], 74, 48, 0, s.browL.x), pin(p.brows[2], p.brows[3], 78, 48, 0, s.browR.x),
    ];
    // blinking: now and then, and when something lands
    const b = t - blink;
    lid = on && p.blinks ? (b < 0 ? 0 : b < 0.07 ? b / 0.07 : b < 0.11 ? 1 : b < 0.22 ? 1 - (b - 0.11) / 0.11 : 0) : 0;
    if (b > 0.22) blink = t + (Math.random() < 0.2 ? 0.12 : 1.3 + Math.random() * 2.8);
    const name = "aunty-" + shown;
    const body: Sheet = { box: HER, m: her, pins, hold: true, boil: 2.6, pose: shown };
    const armM = mul(about(-150, 560, s.armTurn.x, 1, 1, s.armX.x, ARM_Y + s.armY.x), [ARM_K, 0, 0, ARM_K, 0, 0]);
    const fingers = [pin(1060, 420, 330, 260, 0, 0, open && on ? Math.sin(t * 9) * 0.07 * (t < cash.from + 0.3 ? 1 : 0.2) : 0, 1, 800, 440)];
    const arm = () => {
      const o: Sheet = { box: open ? OPEN_HAND : ARM, m: armM, pins: open ? fingers : [], boil: 4.5 };
      draw(open ? "hand" : "arm", { ...o, m: mul([1, 0, 0, 1, 9, 11], armM), shadow: [0.25, 0.14, 0.06], alpha: 0.13 });
      draw(open ? "hand" : "arm", o);
    };
    const behind = shown === "hope";
    if (behind) arm();
    draw(name, { ...body, m: mul([1, 0, 0, 1, 15, 12], her), shadow: [0.25, 0.14, 0.06], alpha: 0.12, clip: [-1e4, -1e4, 1e4, 1366] });
    draw(name, { ...body, clip: [-1e4, -1e4, 1e4, 1392] });
    draw("room", { box: all1, m: [1, 0, 0, 1, 0, 0], pins: roomPins, clip: [0, TABLE - 1, WIDE, HIGH] });
    if (p.front) {
      const clip = [0, 1310, p.front, 1500] as const;
      draw(name, { ...body, m: mul([1, 0, 0, 1, 3, 9], her), shadow: [0.2, 0.08, 0.02], alpha: 0.3, clip: [0, 1372, p.front, 1500] });
      draw(name, { ...body, clip });
    }

    // the glass of tea
    const since = t - ripple, wet = since < 1.2 && on ? Math.exp(-since * 3.2) : 0;
    const mug = about(120, 1034, s.mug.x * -0.0016, 1, 1, 0, Math.min(0, s.mug.x));
    draw("mug", { box: MUG, m: mug, pins: [pin(140, 885, 96, 40, 0, Math.sin(since * 34) * 9 * wet, Math.sin(since * 26) * 0.09 * wet, 1)], boil: 1.2 });
    if (on) for (let k = 0; k < 2; k++) {
      const h = (t * 0.26 + k * 0.5) % 1;
      const f2 = (u: number): [number, number] => [132 + k * 26 + Math.sin(u * 6.5 + t * 1.3 + k * 2) * (8 + 14 * u) + u * 14 * s.wind.x, 836 - 190 * u];
      stroke(f2, Math.max(0, h - 0.3), Math.min(1, h + 0.3), 7, [1, 0.97, 0.9], 0.55 * Math.sin(Math.PI * h));
      stroke((u) => { const q = f2(u); return [q[0] + 7, q[1]]; }, Math.max(0, h - 0.26), Math.min(1, h + 0.26), 1.7, [0.45, 0.3, 0.2], 0.5 * Math.sin(Math.PI * h));
    }

    if (!behind) arm();
    // the tag swings from whichever plug it belongs to
    const armPins = open ? fingers : [];
    const [tx, ty] = hers ? at(her, ...bend(pins, (TAG_HERS[0] - HER_AT.x) / HER_AT.k, (TAG_HERS[1] - HER_AT.y) / HER_AT.k)) : at(armM, ...bend(armPins, (TAG_HIS[0] + 0) / ARM_K, (TAG_HIS[1] - ARM_Y) / ARM_K));
    const turn = s.tag.x + (hers ? -0.05 : 0.02);
    const tagM = mul(about(tx, ty, turn, 1, 1), [1, 0, 0, 1, tx - TAG.ring[0], ty]);
    const tagBox: Box = [0, 0, TAG.w, TAG.h];
    if (tagShown) {
      draw("tag", { box: tagBox, m: mul([1, 0, 0, 1, 7, 9], tagM), shadow: [0.25, 0.14, 0.06], alpha: 0.16 });
      draw("tag", { box: tagBox, m: tagM, boil: 1.4 });
    }
    const [lx, ly] = at(tagM, 80, 122);
    place(text("tag"), lx, ly, turn, tagShown);

    // the bill: exactly as long as the number says once it hangs still
    const L = Math.max(60, s.bill.x), N = 60, ds = L / N, wv = wave, flutter = on * (0.012 + 0.05 * s.wind.x);
    let [x, y] = [BILL_TOP[0] + s.x.x, BILL_TOP[1] + s.y.x - a * 330 + (s.grow.x - 1) * -400];
    const along = [0], pts: [number, number, number, number][] = [];
    for (let i = 0; i <= N; i++) {
      const d = i * ds, g = d / L, wd = billWidth(d);
      const ang = billTurn(d) + wv * 1.3 * g ** 0.8 * Math.sin(d / 62 - t * 15) + flutter * g * Math.sin(d / 90 - t * 5);
      pts.push([x, y, ang, wd]);
      x += Math.cos(ang) * ds; y += Math.sin(ang) * ds;
      along.push(along[i] + (ds * 440) / wd);
    }
    // The picture of the bill is 495 x 1485: a blank head, rows 73.4 apart from 505 on, and a curled end. A longer bill has
    // more rows, not longer ones: the rows run back from the curled end and start again between two rows.
    const T = along[N], ROW = 73.4, GAP = 468.3, END = 1480;
    let start = 392 + ((((GAP - (END - T + 392)) % ROW) + ROW) % ROW);
    if (start > T - 120) start -= ROW;
    const again = Math.max(start, T - (END - GAP));
    let used = 0;
    const edge = (d: number, px2: number, py2: number, ang: number, wd: number, v: number, j: number) => {
      // sideways: square to the paper while it hangs, level once it lies on the table
      const lie = 0.62 * step(420, 600, d);
      let ux = Math.sin(ang) * (1 - lie) + lie, uy = -Math.cos(ang) * (1 - lie) + 0.05 * lie;
      const l = Math.hypot(ux, uy); ux /= l; uy /= l;
      const fold = 1 - 0.13 * Math.exp(-(((d - 520) / 46) ** 2)) * step(500, 560, L) - 0.1 * Math.max(-0.3, Math.sin(ang * 3 - 4.7) * wv);
      band.set([px2 - ux * wd * 0.614 + j, py2 - uy * wd * 0.614, 0, v / 1485, fold, fold, fold, 1, px2 + ux * wd * 0.511 + j, py2 + uy * wd * 0.511, 1, v / 1485, fold, fold, fold, 1], used);
      used += 16;
    };
    const row = (tt: number, after: boolean) => (tt < start || (tt === start && !after) ? 6 + tt : tt < again || (tt === again && !after) ? GAP + tt - start : END - T + tt);
    for (let i = 0; i <= N; i++) {
      const [px2, py2, ang, wd] = pts[i], j = on ? (((i * 37 + seed * 53) % 17) / 17 - 0.5) * 1.6 : 0;
      edge(i * ds, px2, py2, ang, wd, row(along[i], true), j);
      if (i < N) for (const cutAt of again > start ? [start, again] : [start]) if (cutAt > along[i] && cutAt <= along[i + 1]) {
        const g = (cutAt - along[i]) / (along[i + 1] - along[i]), n2 = pts[i + 1];
        for (const after of [false, true]) edge((i + g) * ds, px2 + (n2[0] - px2) * g, py2 + (n2[1] - py2) * g, ang, wd, cutAt === again && !after ? GAP + (again - start) : row(cutAt, after), j);
      }
    }
    const verts = used / 8, save = band.slice(0, used);
    for (let i = 0; i < verts; i++) { band[i * 8] += 9; band[i * 8 + 1] += 8; band.set([0, 0, 0, 0.14], i * 8 + 4); }
    lay(verts, "bill");
    band.set(save);
    lay(verts, "bill");
    const q = pts[Math.min(N, Math.round(92 / ds))];
    place(text("head"), q[0] - q[3] * 0.03, q[1], q[2] - Math.PI / 2, 1);
    draw(name, { ...body, clip: HOLDS.clip });

    // the money: to his open hand, and back when the stamp is down
    const cashEl = text("cash");
    if (hers && t > cash.from) {
      const g = on ? ease((t - cash.from) / 0.36) : 1, r = on ? ease((t - cash.back) / 0.4) : beat.stage === "stamped" ? 1 : 0;
      const palm = at(armM, (PALM[0] - ARM_X.open) / ARM_K, (PALM[1] - ARM_Y) / ARM_K);
      const [sx, sy] = [600, 850];
      const nx = (sx + (palm[0] - sx) * g) * (1 - r) + (sx + 40) * r, ny = (sy + (palm[1] - sy) * g + Math.sin(g * Math.PI) * 120) * (1 - r) + (sy + 60) * r - Math.sin(r * Math.PI) * 60;
      const rot = -0.1 + (1 - g) * 0.5 + r * 0.6;
      const fade = clamp((t - cash.from) / 0.08) * (1 - ease((r - 0.75) / 0.25));
      const box: Box = [-NOTE.w / 2, -NOTE.h / 2, NOTE.w, NOTE.h], cs = Math.cos(rot), sn = Math.sin(rot);
      draw("note", { box, m: [cs, sn, -sn, cs, nx, ny], alpha: on ? fade : 1 - r, boil: 1.6 });
      place(cashEl, nx, ny, rot, on ? fade : 1 - r);
      if (g > 0.96 && r < 0.05) draw("hand", { box: OPEN_HAND, m: armM, pins: fingers, clip: [690, 175, 1000, 318], boil: 4.5 });
    } else place(cashEl, 0, 0, 0, 0);

    // hot air out of her ears
    const e = t - huff;
    if (on && e > 0 && e < 1.1) for (let k = 0; k < 6; k++) {
      const side = k % 2 ? 1 : -1, h = e * 1.25 - Math.floor(k / 2) * 0.17;
      if (h <= 0 || h > 1) continue;
      const [ox, oy] = side < 0 ? [508, 470] : [742, 452];
      const f3 = (u: number): [number, number] => [ox + side * (20 + 96 * u) + Math.sin(u * 9 + k) * 9, oy - 62 * u - Math.floor(k / 2) * 26 * side * side + Math.cos(u * 9 + k) * 10];
      stroke(f3, Math.max(0, h - 0.5), h, 13, [1, 0.98, 0.93], 0.9 * (1 - h));
      stroke(f3, Math.max(0, h - 0.45), h, 2.4, [0.35, 0.2, 0.13], 0.95 * (1 - h));
    }
  };

  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016);
    // A device that cannot keep up gets a coarser picture, and the still ones if even that is too much.
    if (last && !off) slow = now - last > 40 ? slow + (now - last > 150 ? 3 : 1) : Math.max(0, slow - 0.5);
    if (slow > 24) { slow = 0; if (fine > 0.55) fine -= 0.25; else return give(); }
    last = now;
    const sub = Math.max(1, Math.ceil(dt / 0.006));
    for (let i = 0; i < sub; i++) {
      t += dt / sub;
      const due = plans.filter((x) => x.at <= t);
      if (due.length) { plans = plans.filter((x) => x.at > t); for (const d of due) d.go(); }
      aim();
      // a string pulls the tag along with whatever holds it
      const before = hers ? s.x.v : s.armX.v;
      for (const q of all) if (calm.matches) q.end(); else q.step(dt / sub);
      s.tag.v -= ((hers ? s.x.v : s.armX.v) - before) * 0.004;
      s.tag.x = clamp(s.tag.x, -0.9, 0.9);
    }
    wave = calm.matches ? 0 : Math.min(0.75, wave * Math.exp(-dt * 3.2));
    paint();
    if (!live) { live = true; root.dataset.live = ""; }
    if (!off && !calm.matches) raf = requestAnimationFrame(frame);
  };
  const give = () => { shut = true; delete root.dataset.live; root.querySelectorAll<HTMLElement>("[data-t]").forEach((el) => el.style.removeProperty("opacity")); };
  const wake = () => { if (!raf && !shut) { last = 0; raf = requestAnimationFrame(frame); } };
  const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); give(); };
  canvas.addEventListener("webglcontextlost", lost);
  window.addEventListener("resize", wake);
  calm.addEventListener("change", wake);

  (async () => {
    // What is on screen first, then the poses the first tap can need.
    await Promise.all(["room", "aunty-worry", "arm", "tag", "bill", "mug"].map(load));
    if (shut) return;
    wake();
    for (const n of ["aunty-no", "aunty-flat", "aunty-glare", "aunty-hope", "aunty-joy", "hand", "note", "aunty-shock"]) { await load(n); if (calm.matches) wake(); }
  })();

  return {
    set(b) {
      const was = beat;
      beat = b;
      if (b.stage === "pick" && was.stage !== "pick") reset();
      if (b.n > was.n) tap(); else if (b.n < was.n) { days = b.n; flip = t; }
      if (b.mood !== was.mood || (!b.rolling && was.rolling) || (b.skipped && !was.skipped)) newMood(b.mood);
      wake();
    },
    away(yes) { off = yes; if (!yes) wake(); },
    close() {
      shut = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", lost);
      window.removeEventListener("resize", wake);
      calm.removeEventListener("change", wake);
      for (const x of pictures.values()) gl.deleteTexture(x);
      delete root.dataset.live;
    },
  };
}
