// Cutest Kitten Picture Showdown — procedural kitten picture generator.
// 100% original: every pixel is drawn by the code below into a 1024x1024
// RGBA buffer (soft shapes with signed-distance anti-aliasing), then encoded
// as a PNG by hand (zlib deflate + CRC32). No network, no assets, no deps.
// Usage: MAKEFUN_OUTPUT_DIR=out node main.ts   (default out dir: /output)

import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const W = 1024;
const H = 1024;
const img = new Uint8Array(W * H * 4);

type RGB = [number, number, number];

// ---------- palette ----------
const BG_TOP: RGB = [255, 233, 196];
const BG_BOTTOM: RGB = [243, 196, 141];
const FLOOR: RGB = [238, 183, 128];
const FUR: RGB = [237, 161, 78];
const FUR_DARK: RGB = [214, 128, 52];
const CREAM: RGB = [255, 241, 214];
const PINK: RGB = [244, 154, 165];
const NOSE: RGB = [229, 107, 122];
const EYE: RGB = [58, 36, 24];
const EYE_RING: RGB = [122, 82, 42];
const WHISKER: RGB = [138, 106, 74];
const YARN: RGB = [217, 85, 85];
const YARN_DARK: RGB = [176, 58, 58];
const SHADOW: RGB = [120, 70, 30];
const BUTTERFLY: RGB = [186, 140, 220];
const BUTTERFLY2: RGB = [244, 154, 165];

// ---------- low-level blending ----------
function blendAt(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || x >= W || y < 0 || y >= H || a <= 0) return;
  if (a > 1) a = 1;
  const i = (y * W + x) * 4;
  const inv = 1 - a;
  img[i] = Math.round(c[0] * a + img[i] * inv);
  img[i + 1] = Math.round(c[1] * a + img[i + 1] * inv);
  img[i + 2] = Math.round(c[2] * a + img[i + 2] * inv);
  img[i + 3] = 255;
}

// Smooth coverage from a signed distance (d <= 0 inside).
function cover(d: number, aa = 1.2): number {
  if (d >= aa) return 0;
  if (d <= -aa) return 1;
  return 0.5 - d / (2 * aa);
}

function distSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

// ---------- shape fills (SDF, anti-aliased) ----------
function fillCircle(cx: number, cy: number, r: number, c: RGB, alpha = 1): void {
  const x0 = Math.max(0, Math.floor(cx - r - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + r + 2));
  const y0 = Math.max(0, Math.floor(cy - r - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + r + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r;
      const cov = cover(d);
      if (cov > 0) blendAt(x, y, c, alpha * cov);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, alpha = 1): void {
  const x0 = Math.max(0, Math.floor(cx - rx - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + 2));
  const y0 = Math.max(0, Math.floor(cy - ry - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + 2));
  const m = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const d = (Math.hypot(nx, ny) - 1) * m;
      const cov = cover(d);
      if (cov > 0) blendAt(x, y, c, alpha * cov);
    }
  }
}

function fillPoly(pts: [number, number][], c: RGB, alpha = 1): void {
  let x0 = W;
  let x1 = 0;
  let y0 = H;
  let y1 = 0;
  for (const [px, py] of pts) {
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    y0 = Math.min(y0, py);
    y1 = Math.max(y1, py);
  }
  x0 = Math.max(0, Math.floor(x0 - 2));
  x1 = Math.min(W - 1, Math.ceil(x1 + 2));
  y0 = Math.max(0, Math.floor(y0 - 2));
  y1 = Math.min(H - 1, Math.ceil(y1 + 2));
  const n = pts.length;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let inside = false;
      let minD = Infinity;
      for (let i = 0; i < n; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % n];
        const d = distSeg(px, py, ax, ay, bx, by);
        if (d < minD) minD = d;
        if (ay > py !== by > py) {
          const ix = ax + ((py - ay) / (by - ay)) * (bx - ax);
          if (px < ix) inside = !inside;
        }
      }
      const sd = inside ? -minD : minD;
      const cov = cover(sd);
      if (cov > 0) blendAt(x, y, c, alpha * cov);
    }
  }
}

// Thick line with round caps.
function strokeLine(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, alpha = 1): void {
  const r = w / 2;
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - r - 2));
  const x1b = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + r + 2));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - r - 2));
  const y1b = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + r + 2));
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      const d = distSeg(x + 0.5, y + 0.5, x1, y1, x2, y2) - r;
      const cov = cover(d);
      if (cov > 0) blendAt(x, y, c, alpha * cov);
    }
  }
}

function strokePolyline(pts: [number, number][], w: number, c: RGB, alpha = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    strokeLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c, alpha);
  }
}

// Arc stroke: angles in radians, measured from +x axis, y down.
function strokeArc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB, alpha = 1): void {
  const hw = w / 2;
  const x0 = Math.max(0, Math.floor(cx - r - hw - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + r + hw + 2));
  const y0 = Math.max(0, Math.floor(cy - r - hw - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + r + hw + 2));
  const TAU = Math.PI * 2;
  const norm = (a: number) => ((a % TAU) + TAU) % TAU;
  const span = norm(a1 - a0);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const ang = norm(Math.atan2(py, px) - a0);
      let d: number;
      if (ang <= span) {
        d = Math.abs(Math.hypot(px, py) - r) - hw;
      } else {
        const ex = cx + r * Math.cos(a0);
        const ey = cy + r * Math.sin(a0);
        const fx = cx + r * Math.cos(a1);
        const fy = cy + r * Math.sin(a1);
        d = Math.min(Math.hypot(px + cx - ex, py + cy - ey), Math.hypot(px + cx - fx, py + cy - fy)) - hw;
      }
      const cov = cover(d);
      if (cov > 0) blendAt(x, y, c, alpha * cov);
    }
  }
}

// ---------- background ----------
function paintBackground(): void {
  // Vertical warm gradient + soft sun glow from the top-left.
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let r = BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t;
      let g = BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t;
      let b = BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t;
      const gd = Math.hypot(x - 300, y - 180) / 900;
      const glow = Math.max(0, 1 - gd) * 26;
      img[i] = Math.min(255, Math.round(r + glow));
      img[i + 1] = Math.min(255, Math.round(g + glow * 0.9));
      img[i + 2] = Math.min(255, Math.round(b + glow * 0.7));
      img[i + 3] = 255;
    }
  }
  // Sunbeams from the top-left corner.
  fillPoly([[0, 0], [330, 0], [120, 1024], [0, 1024]], [255, 255, 255], 0.10);
  fillPoly([[120, 0], [430, 0], [330, 1024], [180, 1024]], [255, 255, 255], 0.07);
  // Soft bokeh dots.
  const bokeh: [number, number, number, number][] = [
    [150, 220, 26, 0.16], [880, 180, 34, 0.13], [920, 420, 20, 0.15],
    [110, 520, 18, 0.14], [860, 640, 24, 0.12], [200, 760, 16, 0.12],
  ];
  for (const [x, y, r, a] of bokeh) fillCircle(x, y, r, [255, 255, 255], a);
  // Floor band.
  for (let y = 905; y < H; y++) {
    const t = (y - 905) / (H - 905);
    const a = 0.35 + 0.45 * t;
    for (let x = 0; x < W; x++) blendAt(x, y, FLOOR, a * 0.55);
  }
}

// ---------- the kitten ----------
function paintKitten(): void {
  // Ground shadow.
  fillEllipse(512, 936, 270, 42, SHADOW, 0.20);

  // Tail curling along the ground on the right side (behind the body).
  strokePolyline([[668, 856], [748, 898], [824, 894], [866, 842]], 36, FUR, 1);
  strokeLine(762, 878, 744, 912, 38, FUR_DARK, 0.5);
  strokeLine(828, 872, 812, 906, 38, FUR_DARK, 0.5);

  // Body (sitting) + cream chest.
  fillEllipse(512, 700, 212, 232, FUR, 1);
  fillEllipse(512, 724, 138, 172, CREAM, 1);
  // Body stripes.
  strokeArc(512, 700, 196, Math.PI * 0.62, Math.PI * 0.86, 12, FUR_DARK, 0.5);
  strokeArc(512, 700, 196, Math.PI * 1.14, Math.PI * 1.38, 12, FUR_DARK, 0.5);
  strokeArc(512, 700, 170, Math.PI * 0.70, Math.PI * 0.80, 10, FUR_DARK, 0.4);

  // Hind feet peeking out at the sides.
  fillEllipse(368, 902, 78, 44, FUR, 1);
  fillEllipse(656, 902, 78, 44, FUR, 1);
  fillEllipse(368, 898, 52, 28, CREAM, 1);
  fillEllipse(656, 898, 52, 28, CREAM, 1);

  // Ears (outer), drawn before the head so the head overlaps their bases.
  fillPoly([[352, 318], [398, 168], [492, 292]], FUR, 1);
  fillPoly([[672, 318], [626, 168], [532, 292]], FUR, 1);

  // Head.
  fillCircle(512, 430, 185, FUR, 1);

  // Pink inner ears.
  fillPoly([[382, 300], [408, 212], [458, 288]], PINK, 1);
  fillPoly([[642, 300], [616, 212], [566, 288]], PINK, 1);

  // Forehead + cheek tabby stripes.
  strokeLine(470, 268, 462, 312, 11, FUR_DARK, 0.55);
  strokeLine(512, 258, 512, 306, 11, FUR_DARK, 0.55);
  strokeLine(554, 268, 562, 312, 11, FUR_DARK, 0.55);
  strokeLine(352, 470, 392, 486, 9, FUR_DARK, 0.45);
  strokeLine(672, 470, 632, 486, 9, FUR_DARK, 0.45);

  // Cream muzzle.
  fillEllipse(512, 522, 96, 62, CREAM, 1);

  // Big round eyes with highlights.
  for (const ex of [448, 576]) {
    fillCircle(ex, 432, 42, EYE_RING, 1);
    fillCircle(ex, 432, 34, EYE, 1);
    fillCircle(ex - 13, 418, 13, [255, 255, 255], 0.95);
    fillCircle(ex + 11, 444, 5, [255, 255, 255], 0.9);
  }

  // Tiny pink nose + mouth.
  fillPoly([[492, 486], [532, 486], [512, 510]], NOSE, 1);
  strokeArc(497, 512, 15, Math.PI * 0.15, Math.PI * 0.85, 4, [120, 70, 50], 0.8);
  strokeArc(527, 512, 15, Math.PI * 0.15, Math.PI * 0.85, 4, [120, 70, 50], 0.8);

  // Blush.
  fillEllipse(398, 522, 26, 15, PINK, 0.45);
  fillEllipse(626, 522, 26, 15, PINK, 0.45);

  // Soft warm light catching the top of the head and the chin.
  fillEllipse(452, 300, 62, 34, [255, 255, 255], 0.10);
  fillEllipse(512, 566, 40, 14, [255, 255, 255], 0.12);

  // Whiskers.
  for (const s of [1, -1]) {
    strokeLine(512 + s * 88, 500, 512 + s * 208, 478, 3, WHISKER, 0.7);
    strokeLine(512 + s * 90, 522, 512 + s * 212, 524, 3, WHISKER, 0.7);
    strokeLine(512 + s * 88, 544, 512 + s * 206, 568, 3, WHISKER, 0.7);
  }

  // Yarn string + ball at the paws.
  strokePolyline([[648, 812], [586, 796], [548, 826], [528, 856]], 5, YARN, 1);
  fillCircle(656, 878, 68, YARN, 1);
  strokeArc(656, 878, 52, Math.PI * 0.1, Math.PI * 0.9, 6, YARN_DARK, 0.8);
  strokeArc(656, 878, 52, Math.PI * 1.1, Math.PI * 1.9, 6, YARN_DARK, 0.8);
  strokeArc(656, 878, 30, Math.PI * 0.4, Math.PI * 1.4, 5, YARN_DARK, 0.7);
  strokeArc(656, 878, 30, Math.PI * 1.6, Math.PI * 2.4, 5, YARN_DARK, 0.7);
  fillEllipse(632, 852, 22, 13, [255, 255, 255], 0.28);

  // Front paws resting near the yarn.
  fillEllipse(448, 872, 58, 42, CREAM, 1);
  fillEllipse(576, 872, 58, 42, CREAM, 1);
  strokeLine(448, 852, 448, 884, 3, FUR_DARK, 0.4);
  strokeLine(576, 852, 576, 884, 3, FUR_DARK, 0.4);
}

// ---------- butterfly (the fresh moment: the kitten is watching it) ----------
function paintButterfly(): void {
  const bx = 716;
  const by = 292;
  fillEllipse(bx - 24, by - 14, 26, 20, BUTTERFLY, 0.95);
  fillEllipse(bx + 24, by - 14, 26, 20, BUTTERFLY, 0.95);
  fillEllipse(bx - 18, by + 16, 17, 13, BUTTERFLY2, 0.95);
  fillEllipse(bx + 18, by + 16, 17, 13, BUTTERFLY2, 0.95);
  fillEllipse(bx, by, 6, 16, [70, 50, 70], 1);
  strokeLine(bx - 3, by - 14, bx - 14, by - 34, 2, [70, 50, 70], 0.9);
  strokeLine(bx + 3, by - 14, bx + 14, by - 34, 2, [70, 50, 70], 0.9);
}

// ---------- gentle vignette ----------
function paintVignette(): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot((x - 512) / 512, (y - 512) / 512);
      const f = d > 0.85 ? 1 - 0.07 * ((d - 0.85) / 0.55) : 1;
      if (f < 1) {
        const i = (y * W + x) * 4;
        img[i] = Math.round(img[i] * f);
        img[i + 1] = Math.round(img[i + 1] * f);
        img[i + 2] = Math.round(img[i + 2] * f);
      }
    }
  }
}

// ---------- minimal PNG encoder (node built-ins only) ----------
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    Buffer.from(img.buffer, img.byteOffset + y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- main ----------
function main(): void {
  paintBackground();
  paintKitten();
  paintButterfly();
  paintVignette();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "entry.png");
  const png = encodePng();
  fs.writeFileSync(outPath, png);
  console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${H})`);
}

main();
