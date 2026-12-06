// Every picture in the game is drawn here with canvas shapes. There are no image files.
// Style: flat colours, a dark outline, one highlight and one shadow per shape.

import { BuildingType, ResearchId, TowerType, UnitType } from '../sim/data';
import { PlayerId } from '../sim/sim';
import { BRIDGES, BridgeArt, LANE_COLORS, MAP, PLOT_R, POND, ROADS, Route, SHRINES, WALL_Y, WORLD_H, WORLD_W, distToRoad, gatesOf, plotPos, slotOnWall, towerPos } from './map';

export const INK = '#3A2616';
export const TEAM = [
  { name: 'Surya',   main: '#EE8A2A', dark: '#B4551A', light: '#FFD79A' },
  { name: 'Chandra', main: '#3A8FB5', dark: '#1F5778', light: '#C4EAF7' },
];
const SKIN = '#F1C59A';

type Ctx = CanvasRenderingContext2D;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function fillStroke(c: Ctx, fill: string, lw = 2.5): void { c.fillStyle = fill; c.fill(); c.lineWidth = lw; c.strokeStyle = INK; c.lineJoin = 'round'; c.stroke(); }
function circle(c: Ctx, x: number, y: number, r: number): void { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); }
function ell(c: Ctx, x: number, y: number, rx: number, ry: number): void { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); }

// ---------------------------------------------------------------- textures

type Tex = 'brick' | 'tile' | 'plank' | 'none';

/**
 * Fills the current path, paints a surface texture and soft shading inside it, then outlines it.
 * (bx,by,bw,bh) is a box that covers the shape; the texture is drawn across it and clipped.
 */
export function tex(c: Ctx, fill: string, kind: Tex, bx = -70, by = -110, bw = 140, bh = 150, lw = 2.2): void {
  c.fillStyle = fill; c.fill();
  // Outline first: drawing the texture replaces the current path, so it cannot be stroked afterwards.
  c.lineWidth = lw + 0.8; c.strokeStyle = INK; c.lineJoin = 'round'; c.stroke();
  c.save(); c.clip();
  if (kind === 'brick') {
    c.strokeStyle = 'rgba(95,65,35,0.30)'; c.lineWidth = 1;
    let row = 0;
    for (let y = by; y < by + bh; y += 7, row++) {
      c.beginPath(); c.moveTo(bx, y); c.lineTo(bx + bw, y); c.stroke();
      for (let x = bx + (row % 2 ? 7 : 0); x < bx + bw; x += 14) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 7); c.stroke(); }
    }
    c.fillStyle = 'rgba(255,255,255,0.10)';
    for (let i = 0; i < 9; i++) { const x = bx + ((i * 53) % bw), y = by + Math.floor(((i * 37) % bh) / 7) * 7; c.fillRect(x - (x % 14), y + 1, 13, 5); }
  } else if (kind === 'tile') {
    c.strokeStyle = 'rgba(70,30,10,0.34)'; c.lineWidth = 1.2;
    let row = 0;
    for (let y = by; y < by + bh; y += 6.5, row++) {
      c.beginPath();
      for (let x = bx - (row % 2 ? 4.5 : 0); x < bx + bw; x += 9) { c.moveTo(x, y); c.arc(x + 4.5, y, 4.5, Math.PI, 0, true); }
      c.stroke();
    }
  } else if (kind === 'plank') {
    c.strokeStyle = 'rgba(40,20,8,0.4)'; c.lineWidth = 1;
    for (let x = bx; x < bx + bw; x += 6) { c.beginPath(); c.moveTo(x, by); c.lineTo(x, by + bh); c.stroke(); }
  }
  // Light from the top left: a pale wash on the left, a shadow down the right side and base.
  const g = c.createLinearGradient(bx, 0, bx + bw, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(40,20,5,0.26)');
  c.fillStyle = g; c.fillRect(bx, by, bw, bh);
  c.restore();
}

// ---------------------------------------------------------------- background

const ART = 0.8;   // forts and gates are drawn at this scale so the map reads as a bigger place

function tree(c: Ctx, x: number, y: number, r: number, i: number, rnd: () => number): void {
  const dark = ['#1F6B32', '#27783A', '#1B6330'][i % 3], mid = ['#3C9A44', '#46A54A', '#34903F'][i % 3], light = ['#6CC257', '#79CC5E', '#62B852'][i % 3];
  c.fillStyle = 'rgba(20,45,20,0.30)'; ell(c, x + r * 0.25, y + r * 0.8, r * 1.05, r * 0.45); c.fill();
  c.fillStyle = '#5E3D22'; c.fillRect(x - 2, y + r * 0.2, 4, r * 0.75);
  // A canopy is a cluster of overlapping lobes: ink outline first, then three tones of green.
  const lobes: [number, number, number][] = [[0, 0, r]];
  for (let k = 0; k < 5; k++) { const a = k * 1.256 + rnd(); lobes.push([Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.45, r * (0.55 + rnd() * 0.2)]); }
  c.fillStyle = INK; for (const [lx, ly, lr] of lobes) { circle(c, x + lx, y + ly, lr + 1.8); c.fill(); }
  c.fillStyle = dark; for (const [lx, ly, lr] of lobes) { circle(c, x + lx, y + ly, lr); c.fill(); }
  c.fillStyle = mid; for (const [lx, ly, lr] of lobes) { circle(c, x + lx - lr * 0.18, y + ly - lr * 0.22, lr * 0.78); c.fill(); }
  c.fillStyle = light; for (const [lx, ly, lr] of lobes.slice(0, 4)) { circle(c, x + lx - lr * 0.32, y + ly - lr * 0.38, lr * 0.42); c.fill(); }
  // Leaf dabs.
  c.strokeStyle = 'rgba(20,70,30,0.55)'; c.lineWidth = 1.1; c.lineCap = 'round';
  for (let k = 0; k < 7; k++) { const a = rnd() * 6.28, d = rnd() * r * 0.9; const lx = x + Math.cos(a) * d, ly = y + Math.sin(a) * d * 0.8; c.beginPath(); c.arc(lx, ly, 2.6, 0.3, 2.4); c.stroke(); }
}

function rock(c: Ctx, x: number, y: number, r: number): void {
  c.fillStyle = 'rgba(30,40,25,0.3)'; ell(c, x + 2, y + r * 0.6, r * 1.1, r * 0.4); c.fill();
  c.beginPath(); c.moveTo(x - r, y + r * 0.5); c.lineTo(x - r * 0.7, y - r * 0.4); c.lineTo(x - r * 0.1, y - r * 0.85); c.lineTo(x + r * 0.6, y - r * 0.5); c.lineTo(x + r, y + r * 0.1); c.lineTo(x + r * 0.8, y + r * 0.5); c.closePath();
  const g = c.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, '#D2CDC2'); g.addColorStop(1, '#7F796F');
  c.fillStyle = g; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
  c.strokeStyle = 'rgba(50,45,40,0.5)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - r * 0.1, y - r * 0.85); c.lineTo(x + r * 0.05, y + r * 0.1); c.lineTo(x + r * 0.8, y + r * 0.5); c.moveTo(x + r * 0.05, y + r * 0.1); c.lineTo(x - r * 0.6, y + r * 0.45); c.stroke();
  c.fillStyle = 'rgba(70,130,60,0.7)'; ell(c, x - r * 0.45, y + r * 0.4, r * 0.4, r * 0.14); c.fill();
}

function shrine(c: Ctx, x: number, y: number): void {
  c.save(); c.translate(x, y); c.scale(0.8, 0.8);
  c.fillStyle = 'rgba(30,40,25,0.3)'; ell(c, 4, 20, 38, 11); c.fill();
  rr(c, -30, 0, 60, 18, 3); tex(c, '#D9C3A0', 'brick', -30, 0, 60, 18);
  rr(c, -22, -16, 44, 18, 3); tex(c, '#E8D6B6', 'brick', -22, -16, 44, 18);
  c.beginPath(); c.moveTo(-18, -16); c.quadraticCurveTo(-16, -52, 0, -62); c.quadraticCurveTo(16, -52, 18, -16); c.closePath(); tex(c, '#F2E4C8', 'none', -18, -62, 36, 46);
  c.strokeStyle = 'rgba(120,90,50,0.45)'; c.lineWidth = 1; for (const k of [-0.5, 0, 0.5]) { c.beginPath(); c.moveTo(k * 26, -18); c.quadraticCurveTo(k * 22, -46, 0, -60); c.stroke(); }
  c.fillStyle = '#E0A22A'; circle(c, 0, -66, 4); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
  c.fillStyle = '#4A2E18'; rr(c, -6, -4, 12, 20, 5); c.fill();
  c.restore();
}

/** Points along the road, offset sideways by `off` map units. */
function roadLine(c: Ctx, road: Route, off = 0, extend = 84): void {
  c.beginPath();
  const pts = road.pts;
  c.moveTo(pts[0].x + off, pts[0].y + extend);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    c.lineTo(pts[i].x - ((b.y - a.y) / len) * off, pts[i].y + ((b.x - a.x) / len) * off);
  }
  c.lineTo(pts[pts.length - 1].x + off, pts[pts.length - 1].y - extend);
}

function fortWalls(c: Ctx, p: PlayerId): void {
  const y = WALL_Y[p];
  const t = TEAM[p];
  const stone = '#D9C39C', stoneTop = '#EBD9B6';
  // Side walls enclosing the courtyard.
  const y0 = p === 0 ? y : 0, y1 = p === 0 ? WORLD_H : y;
  for (const x of [30, WORLD_W - 30 - 20]) { c.beginPath(); c.rect(x, y0, 20, y1 - y0); tex(c, stone, 'brick', x, y0, 20, y1 - y0); }
  c.save(); c.translate(WORLD_W / 2, y); c.scale(ART, ART);
  const half = (WORLD_W / 2 - 30) / ART;
  // Gate positions measured from the middle of the wall, left to right.
  const gs = gatesOf(p).map(g => (g - WORLD_W / 2) / ART).sort((a, b) => a - b);
  const segs: [number, number][] = [];
  let from = -half;
  for (const g of gs) { segs.push([from, g - 44]); from = g + 44; }
  segs.push([from, half]);
  // Front wall in two halves with a gap for the gate: walkway on top, then the darker front face.
  for (const [x0, x1] of segs) {
    c.beginPath(); c.rect(x0, -30, x1 - x0, 30); tex(c, stoneTop, 'plank', x0, -30, x1 - x0, 30);
    c.beginPath(); c.rect(x0, 0, x1 - x0, 34); tex(c, stone, 'brick', x0, 0, x1 - x0, 34);
    for (let x = x0 + 4; x < x1 - 14; x += 26) { c.beginPath(); c.rect(x, -44, 16, 15); tex(c, stoneTop, 'none', x, -44, 16, 15, 1.8); }
    // Moss and a few cracks so the wall does not look freshly printed.
    c.fillStyle = 'rgba(80,130,60,0.55)'; for (let x = x0 + 30; x < x1 - 30; x += 120) { ell(c, x + ((x * 7) % 40), 31, 16, 4); c.fill(); }
    c.strokeStyle = 'rgba(60,40,20,0.55)'; c.lineWidth = 1.2; for (let x = x0 + 70; x < x1 - 40; x += 170) { c.beginPath(); c.moveTo(x, 4); c.lineTo(x + 5, 14); c.lineTo(x - 2, 22); c.lineTo(x + 4, 32); c.stroke(); }
  }
  // Round towers with ribbed domes in the team colour.
  const txs = [-half + 14, half - 14, ...gs.flatMap(g => [g - 62, g + 62])];
  for (const x of txs) {
    const big = gs.some(g => Math.abs(x - g) < 80);
    const r = big ? 32 : 26;
    c.fillStyle = 'rgba(40,30,15,0.3)'; ell(c, x + 5, 40, r * 1.1, 10); c.fill();
    rr(c, x - r, -34, r * 2, 72, 2); tex(c, stone, 'brick', x - r, -34, r * 2, 72);
    c.fillStyle = '#2A1A10'; rr(c, x - 3, -16, 6, 16, 1); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(x - 3, -2, 6, 2);
    // Overhanging parapet with square teeth, then a steep pointed roof.
    c.beginPath(); c.rect(x - r - 5, -46, r * 2 + 10, 14); tex(c, stoneTop, 'brick', x - r - 5, -46, r * 2 + 10, 14);
    for (let k = -1; k <= 1; k++) { c.beginPath(); c.rect(x + k * (r * 0.72) - 5, -55, 10, 10); tex(c, stoneTop, 'none', x + k * (r * 0.72) - 5, -55, 10, 10, 1.6); }
    c.beginPath(); c.moveTo(x - r - 2, -50); c.lineTo(x, -50 - r * 2.3); c.lineTo(x + r + 2, -50); c.closePath();
    tex(c, t.main, 'tile', x - r - 2, -50 - r * 2.3, r * 2 + 4, r * 2.3);
    c.fillStyle = t.dark; c.beginPath(); c.moveTo(x, -50 - r * 2.3); c.lineTo(x + r + 2, -50); c.lineTo(x + r * 0.3, -50); c.closePath(); c.globalAlpha = 0.28; c.fill(); c.globalAlpha = 1;
    c.fillStyle = '#E0A22A'; circle(c, x, -52 - r * 2.3, 3.5); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
  }
  c.restore();
}

/** Paints the whole map once. The result is reused every frame. */
/** The bridge where two lanes cross: a wooden deck with stone ends, carrying the upper lane. */
export function drawBridge(c: Ctx, b: BridgeArt): void {
  const L = 74, W = 33;
  c.save(); c.translate(b.x, b.y); c.rotate(b.angle);
  c.fillStyle = 'rgba(30,20,10,0.38)'; rr(c, -L + 6, -W + 8, L * 2, W * 2, 6); c.fill();
  c.beginPath(); c.rect(-L, -W, L * 2, W * 2); tex(c, '#B98654', 'none', -L, -W, L * 2, W * 2, 2.4);
  c.strokeStyle = 'rgba(70,40,15,0.55)'; c.lineWidth = 1.2;
  for (let x = -L + 9; x < L; x += 9) { c.beginPath(); c.moveTo(x, -W); c.lineTo(x, W); c.stroke(); }
  c.fillStyle = 'rgba(255,235,190,0.18)'; c.fillRect(-L, -8, L * 2, 16);
  for (const side of [-1, 1]) {
    c.beginPath(); c.rect(-L - 4, side * W - 5, L * 2 + 8, 10); tex(c, '#D9C39C', 'brick', -L - 4, side * W - 5, L * 2 + 8, 10, 2);
    for (const ex of [-L - 2, L + 2]) { c.beginPath(); c.rect(ex - 8, side * W - 9, 16, 18); tex(c, '#EBD9B6', 'none', ex - 8, side * W - 9, 16, 18, 2); }
  }
  c.restore();
}

/** An empty tower slot on the wall: a stone platform. */
function towerSlot(c: Ctx, x: number, y: number, onWall: boolean): void {
  if (!onWall) {
    // Out in the field: a low round stone base.
    c.fillStyle = 'rgba(40,30,15,0.3)'; ell(c, x + 3, y + 6, 30, 13); c.fill();
    ell(c, x, y, 27, 15); fillStroke(c, '#CDBE9F', 2.2);
    for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; ell(c, x + Math.cos(a) * 23, y + Math.sin(a) * 12, 5, 3.4); fillStroke(c, k % 2 ? '#BFB6A6' : '#D8D0C0', 1.1); }
    c.fillStyle = 'rgba(60,40,20,0.3)'; ell(c, x, y, 13, 6); c.fill();
    return;
  }
  c.fillStyle = 'rgba(40,30,15,0.3)'; ell(c, x + 3, y + 30, 26, 8); c.fill();
  c.beginPath(); c.rect(x - 22, y - 24, 44, 52); tex(c, '#D9C39C', 'brick', x - 22, y - 24, 44, 52);
  c.beginPath(); c.rect(x - 25, y - 30, 50, 12); tex(c, '#EBD9B6', 'none', x - 25, y - 30, 50, 12, 2);
  c.fillStyle = 'rgba(60,40,20,0.35)'; ell(c, x, y - 24, 14, 4); c.fill();
}

export function paintBackground(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = WORLD_W; cv.height = WORLD_H;
  const c = cv.getContext('2d')!;
  const r = rng(11);
  const fieldTop = WALL_Y[1], fieldH = WALL_Y[0] - WALL_Y[1];

  // ---- Grass: base, mottling, then thousands of small blades and specks.
  const g = c.createLinearGradient(0, 0, WORLD_W, WORLD_H);
  g.addColorStop(0, '#86BC4E'); g.addColorStop(0.5, '#94C656'); g.addColorStop(1, '#7FB44A');
  c.fillStyle = g; c.fillRect(0, 0, WORLD_W, WORLD_H);
  for (let i = 0; i < 220; i++) {
    c.fillStyle = ['rgba(175,215,95,0.35)', 'rgba(100,160,65,0.30)', 'rgba(140,190,80,0.35)'][i % 3];
    ell(c, r() * WORLD_W, fieldTop + r() * fieldH, 18 + r() * 55, 8 + r() * 22); c.fill();
  }
  c.lineCap = 'round';
  for (let i = 0; i < 3800; i++) {
    const x = r() * WORLD_W, y = fieldTop + 30 + r() * (fieldH - 60);
    c.strokeStyle = i % 3 ? 'rgba(60,120,45,0.5)' : 'rgba(190,225,110,0.6)'; c.lineWidth = 1.1;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 4); c.stroke();
  }
  for (let i = 0; i < 28; i++) {   // bare earth patches
    c.fillStyle = 'rgba(165,130,80,0.35)'; ell(c, r() * WORLD_W, fieldTop + 60 + r() * (fieldH - 120), 14 + r() * 26, 6 + r() * 10); c.fill();
  }

  // ---- Courtyards: flagstone paving.
  for (const p of [0, 1] as PlayerId[]) {
    const y0 = p === 0 ? WALL_Y[0] - 6 : 0, y1 = p === 0 ? WORLD_H : WALL_Y[1] + 6;
    c.fillStyle = '#8E7550'; c.fillRect(30, y0, WORLD_W - 60, y1 - y0);
    let row = 0;
    for (let y = y0; y < y1; y += 21, row++) {
      let x = 30 - (row % 2 ? 16 : 0) - r() * 8;
      while (x < WORLD_W - 30) {
        const w = 24 + r() * 20;
        const shade = Math.floor(r() * 4);
        c.fillStyle = ['#CDAE78', '#C4A46E', '#D6B883', '#BF9D66'][shade];
        rr(c, x + 1.2, y + 1.2, w - 2.4, 18.6, 4); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.13)'; rr(c, x + 2.5, y + 2.2, w - 8, 5, 2.5); c.fill();
        if (r() < 0.16) { c.strokeStyle = 'rgba(80,55,25,0.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 6, y + 5); c.lineTo(x + w * 0.5, y + 11); c.lineTo(x + w * 0.4, y + 17); c.stroke(); }
        if (r() < 0.07) { c.fillStyle = 'rgba(95,150,70,0.6)'; ell(c, x + w * 0.5, y + 19.5, 6, 2.2); c.fill(); }
        x += w;
      }
    }
    // Worn path from the gate into the yard.
    const gy = p === 0 ? y0 : y1;
    for (const gx of gatesOf(p)) {
      const wear = c.createRadialGradient(gx, gy, 10, gx, gy, 220);
      wear.addColorStop(0, 'rgba(120,90,50,0.45)'); wear.addColorStop(1, 'rgba(120,90,50,0)');
      c.fillStyle = wear; c.fillRect(30, y0, WORLD_W - 60, y1 - y0);
    }
  }

  if (POND) {
  c.save(); c.translate(POND.x - 710, POND.y - 1000);
  // ---- Pond: sandy shore, deep-to-shallow water, ripples, reeds, lotus.
  ell(c, 710, 1000, 84, 50); c.fillStyle = '#C9B37E'; c.fill(); c.lineWidth = 2; c.strokeStyle = 'rgba(90,70,35,0.6)'; c.stroke();
  const wg = c.createRadialGradient(700, 990, 6, 710, 998, 80);
  wg.addColorStop(0, '#9FE0F0'); wg.addColorStop(0.6, '#5DB4D6'); wg.addColorStop(1, '#3E8FB8');
  ell(c, 710, 998, 76, 43); c.fillStyle = wg; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
  c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 1.2;
  for (const [wx, wy, wr] of [[685, 985, 22], [730, 1008, 16], [700, 1016, 12], [742, 986, 10]]) { c.beginPath(); c.ellipse(wx, wy, wr, wr * 0.35, 0, 0.2, 2.6); c.stroke(); }
  for (const [lx, ly] of [[676, 1008], [736, 990], [712, 1022], [758, 1006]]) {
    c.fillStyle = '#3F8F3E'; ell(c, lx, ly, 10, 5.5); c.fill(); c.strokeStyle = 'rgba(20,60,25,0.7)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#F59BBB'; for (let k = 0; k < 5; k++) { const a = k * 1.256; ell(c, lx + 2 + Math.cos(a) * 2.6, ly - 3 + Math.sin(a) * 2, 2.4, 1.6); c.fill(); }
    c.fillStyle = '#FFE08A'; circle(c, lx + 2, ly - 3, 1.4); c.fill();
  }
  c.strokeStyle = '#3E7A34'; c.lineWidth = 1.6;
  for (let i = 0; i < 16; i++) { const a = 2.2 + i * 0.13, rx = 710 + Math.cos(a) * 80, ry = 1000 + Math.sin(a) * 46; c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx + (i % 3) - 1, ry - 10 - (i % 4) * 2); c.stroke(); }

  c.restore();
  }

  // ---- Road: earth bed, lighter crown, cart ruts, cobbles, and grass creeping over the edges.
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const road of ROADS) {
  roadLine(c, road); c.strokeStyle = '#6E4C28'; c.lineWidth = 66; c.stroke();
  roadLine(c, road); c.strokeStyle = '#C79C5E'; c.lineWidth = 58; c.stroke();
  roadLine(c, road); c.strokeStyle = '#D8B377'; c.lineWidth = 36; c.stroke();
  for (const off of [-11, 11]) { roadLine(c, road, off); c.strokeStyle = 'rgba(120,85,45,0.45)'; c.lineWidth = 3.5; c.stroke(); }
  for (let i = 0; i < road.pts.length; i++) {
    const p = road.pts[i];
    for (let k = 0; k < 4; k++) {
      const sx = p.x + (r() - 0.5) * 50, sy = p.y + (r() - 0.5) * 10, sw = 3 + r() * 4.5;
      c.fillStyle = ['#E6CB96', '#B98F56', '#D1AE74', '#A8804A'][Math.floor(r() * 4)];
      ell(c, sx, sy, sw, sw * 0.65); c.fill();
      c.strokeStyle = 'rgba(90,60,30,0.45)'; c.lineWidth = 0.8; c.stroke();
    }
    if (i % 2 === 0) for (const side of [-1, 1]) {
      const a = road.pts[Math.max(0, i - 1)], b = road.pts[Math.min(road.pts.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ex = p.x - ((b.y - a.y) / len) * 31 * side, ey = p.y + ((b.x - a.x) / len) * 31 * side;
      if (ey < WALL_Y[1] + 30 || ey > WALL_Y[0] - 30) continue;
      c.fillStyle = 'rgba(120,180,75,0.9)'; ell(c, ex + (r() - 0.5) * 6, ey + (r() - 0.5) * 6, 6 + r() * 5, 3 + r() * 2); c.fill();
      c.strokeStyle = 'rgba(50,110,40,0.7)'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(ex, ey); c.lineTo(ex - 1.5, ey - 6); c.moveTo(ex + 3, ey); c.lineTo(ex + 4, ey - 5); c.stroke();
    }
  }

  }
  for (const b of BRIDGES) drawBridge(c, b);
  // Lane markers: a coloured pennant where each road leaves each gate, so lanes can be told apart.
  if (ROADS.length > 1) ROADS.forEach((road, l) => {
    for (const i of [14, road.pts.length - 15]) {
      const q = road.pts[i];
      c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(q.x - 38, q.y + 4); c.lineTo(q.x - 38, q.y - 30); c.stroke();
      c.beginPath(); c.moveTo(q.x - 38, q.y - 30); c.lineTo(q.x - 18, q.y - 24); c.lineTo(q.x - 38, q.y - 17); c.closePath(); fillStroke(c, LANE_COLORS[l], 1.6);
    }
  });

  // ---- Plots: a stone kerb around dug earth.
  for (const p of [0, 1] as PlayerId[]) for (let i = 0; i < MAP.plots.length; i++) {
    const q = plotPos(p, i);
    c.fillStyle = 'rgba(60,40,20,0.3)'; ell(c, q.x + 2, q.y + 4, PLOT_R + 5, PLOT_R * 0.62 + 4); c.fill();
    ell(c, q.x, q.y, PLOT_R, PLOT_R * 0.62); c.fillStyle = '#8C6A3E'; c.fill();
    for (let k = 0; k < 22; k++) { c.fillStyle = k % 2 ? 'rgba(60,40,20,0.35)' : 'rgba(190,150,95,0.4)'; ell(c, q.x + (r() - 0.5) * PLOT_R * 1.5, q.y + (r() - 0.5) * PLOT_R * 0.8, 2 + r() * 4, 1.2 + r() * 2); c.fill(); }
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * 6.283, sx = q.x + Math.cos(a) * PLOT_R, sy = q.y + Math.sin(a) * PLOT_R * 0.62;
      ell(c, sx, sy, 6.5, 4.2); c.fillStyle = k % 3 ? '#BFB6A6' : '#D8D0C0'; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
    }
  }

  // ---- Props between the forts.
  for (const sh of SHRINES) shrine(c, sh.x, sh.y);
  for (const [x, y, s] of [[420, 1010, 12], [120, 1150, 15], [770, 620, 14], [300, 640, 11], [560, 1180, 12], [800, 840, 16], [200, 520, 10], [520, 600, 9], [690, 1160, 11]]) {
    if (distToRoad(x, y) > 52 && !(POND && Math.hypot((x - POND.x) / 100, (y - POND.y) / 62) < 1)) rock(c, x, y, s);
  }
  for (let i = 0; i < 150; i++) {
    const x = 40 + r() * (WORLD_W - 80), y = fieldTop + 60 + r() * (fieldH - 120);
    if (distToRoad(x, y) < 44) continue;
    const col = ['#F7D154', '#F58CA8', '#FFFFFF', '#B79BF0'][i % 4];
    for (let k = 0; k < 3; k++) { c.fillStyle = col; circle(c, x + (r() - 0.5) * 12, y + (r() - 0.5) * 8, 1.9); c.fill(); }
  }
  for (let i = 0; i < 60; i++) {   // bushes
    const x = 40 + r() * (WORLD_W - 80), y = fieldTop + 70 + r() * (fieldH - 140);
    if (distToRoad(x, y) < 50 || (POND && Math.hypot((x - POND.x) / 95, (y - POND.y) / 60) < 1)) continue;
    c.fillStyle = INK; circle(c, x, y, 7.5); c.fill(); circle(c, x + 7, y + 1.5, 6); c.fill();
    c.fillStyle = '#3E9A48'; circle(c, x, y, 6); c.fill(); circle(c, x + 7, y + 1.5, 4.6); c.fill();
    c.fillStyle = '#74C45C'; circle(c, x - 1.6, y - 1.8, 2.8); c.fill();
  }

  // ---- Trees: thick along the sides, loose clumps in the middle, never on the road.
  const trees: [number, number, number][] = [];
  for (let i = 0; i < 1100; i++) {
    const edge = r() < 0.66;
    const x = edge ? (r() < 0.5 ? r() * 170 : WORLD_W - r() * 170) : r() * WORLD_W;
    const y = fieldTop + 52 + r() * (fieldH - 120);
    if (distToRoad(x, y) < 62) continue;
    if (POND && Math.hypot((x - POND.x) / 100, (y - POND.y) / 62) < 1) continue;
    if (SHRINES.some(sh => Math.hypot(x - sh.x, y - sh.y + 12) < 46)) continue;
    if (MAP.towerSlots.some(t => Math.hypot(x - t.x, y - t.y + 20) < 44 || Math.hypot(WORLD_W - x - t.x, WORLD_H - y - t.y - 20) < 44)) continue;
    if (!edge && r() < 0.62) continue;
    trees.push([x, y, 9 + r() * 7.5]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  trees.forEach(([x, y, s], i) => tree(c, x, y, s, i, r));

  fortWalls(c, 1);
  fortWalls(c, 0);
  for (const p of [1, 0] as PlayerId[]) MAP.towerSlots.forEach((_, i) => { const q = towerPos(p, i); towerSlot(c, q.x, q.y, slotOnWall(i)); });

  // ---- Finish: film grain over everything and a soft vignette, so no surface is a flat colour.
  const n = document.createElement('canvas'); n.width = n.height = 96;
  const nc = n.getContext('2d')!;
  const img = nc.createImageData(96, 96);
  for (let i = 0; i < img.data.length; i += 4) { const v = r() < 0.5 ? 0 : 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = Math.floor(r() * 26); }
  nc.putImageData(img, 0, 0);
  c.fillStyle = c.createPattern(n, 'repeat')!; c.fillRect(0, 0, WORLD_W, WORLD_H);
  const vg = c.createLinearGradient(0, 0, WORLD_W, 0);
  vg.addColorStop(0, 'rgba(15,40,20,0.30)'); vg.addColorStop(0.14, 'rgba(15,40,20,0)'); vg.addColorStop(0.86, 'rgba(15,40,20,0)'); vg.addColorStop(1, 'rgba(15,40,20,0.30)');
  c.fillStyle = vg; c.fillRect(0, 0, WORLD_W, WORLD_H);
  return cv;
}

// ---------------------------------------------------------------- gate

export function drawGate(c: Ctx, p: PlayerId, gx: number, hpFrac: number, shake: number, clock: number): void {
  const y = WALL_Y[p], t = TEAM[p];
  c.save();
  c.translate(gx + shake, y); c.scale(ART, ART);
  // Arch.
  rr(c, -46, -40, 92, 76, 3); tex(c, '#E6D3B0', 'brick', -46, -40, 92, 76);
  for (let k = -2; k <= 2; k++) { c.beginPath(); c.rect(k * 19 - 6, -50, 12, 11); tex(c, '#EBD9B6', 'none', k * 19 - 6, -50, 12, 11, 1.6); }
  c.beginPath(); c.moveTo(-30, 34); c.lineTo(-30, -6); c.quadraticCurveTo(0, -44, 30, -6); c.lineTo(30, 34); c.closePath(); tex(c, hpFrac > 0 ? '#7A4E2A' : '#2A1A10', hpFrac > 0 ? 'plank' : 'none', -30, -44, 60, 80);
  if (hpFrac > 0) {
    c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -24); c.lineTo(0, 34); c.stroke();
    c.fillStyle = '#E0A22A'; for (const [bx, by] of [[-16, 0], [-16, 18], [16, 0], [16, 18]]) { circle(c, bx, by, 2.5); c.fill(); }
    c.strokeStyle = 'rgba(30,15,5,0.8)'; c.lineWidth = 2.5;
    if (hpFrac < 0.66) { c.beginPath(); c.moveTo(-22, -8); c.lineTo(-12, 8); c.lineTo(-20, 24); c.stroke(); }
    if (hpFrac < 0.33) { c.beginPath(); c.moveTo(20, -12); c.lineTo(8, 4); c.lineTo(18, 16); c.lineTo(10, 30); c.stroke(); }
  }
  // Banner over the arch.
  rr(c, -24, -34, 48, 18, 2); fillStroke(c, t.main);
  c.fillStyle = t.light;
  if (p === 0) { circle(c, 0, -25, 4.5); c.fill(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.fillRect(Math.cos(a) * 7.5 - 1, -25 + Math.sin(a) * 7.5 - 1, 2, 2); } }
  else { circle(c, 0, -25, 5.5); c.fill(); c.fillStyle = t.main; circle(c, 3, -27, 4.6); c.fill(); }
  // Flags on the two gate towers.
  for (const fx of [-62, 62]) {
    c.strokeStyle = INK; c.lineWidth = 2.5; c.beginPath(); c.moveTo(fx, -124); c.lineTo(fx, -152); c.stroke();
    c.beginPath(); c.moveTo(fx, -152); c.quadraticCurveTo(fx + 12, -150 + Math.sin(clock * 5 + fx) * 3, fx + 22, -145 + Math.sin(clock * 5 + fx + 1) * 3); c.lineTo(fx, -138); c.closePath(); fillStroke(c, t.main, 1.5);
  }
  c.restore();
}

// ---------------------------------------------------------------- icons (used in the build ring and on buildings)

export function drawIcon(c: Ctx, kind: BuildingType | TowerType | ResearchId | 'lane0' | 'lane1' | 'rush' | 'upgrade' | 'sell' | 'cancel', x: number, y: number, s: number): void {
  c.save(); c.translate(x, y); c.scale(s, s); c.lineCap = 'round'; c.lineJoin = 'round';
  if (kind === 'barracks') {
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(-7, 8); c.lineTo(7, -8); c.moveTo(7, 8); c.lineTo(-7, -8); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(-9, 4); c.lineTo(-4, 9); c.moveTo(9, 4); c.lineTo(4, 9); c.stroke();
  } else if (kind === 'archery') {
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 3; c.beginPath(); c.arc(-3, 0, 10, -1.25, 1.25); c.stroke();
    c.strokeStyle = '#F5EFE0'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(0.2, -9.5); c.lineTo(0.2, 9.5); c.stroke();
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 2; c.beginPath(); c.moveTo(-8, 0); c.lineTo(10, 0); c.moveTo(10, 0); c.lineTo(6, -3); c.moveTo(10, 0); c.lineTo(6, 3); c.stroke();
  } else if (kind === 'stable') {
    c.strokeStyle = '#D8D2C4'; c.lineWidth = 4.2; c.beginPath(); c.arc(0, -1, 7.5, Math.PI * 0.85, Math.PI * 0.15); c.stroke();
    c.beginPath(); c.moveTo(-6.6, 2); c.lineTo(-6.6, 8); c.moveTo(6.6, 2); c.lineTo(6.6, 8); c.stroke();
  } else if (kind === 'ashram') {
    c.fillStyle = '#FFE27A'; c.beginPath(); c.moveTo(0, -10); c.quadraticCurveTo(8, -1, 5, 6); c.quadraticCurveTo(0, 11, -5, 6); c.quadraticCurveTo(-8, -1, 0, -10); c.fill();
    c.fillStyle = '#F2852C'; c.beginPath(); c.moveTo(0, -3); c.quadraticCurveTo(4, 2, 2.5, 6); c.quadraticCurveTo(0, 8.5, -2.5, 6); c.quadraticCurveTo(-4, 2, 0, -3); c.fill();
  } else if (kind === 'yantrashala') {
    // A ballista: bow arms across a stock, on a wheel.
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 2.6; c.beginPath(); c.arc(-2, -2, 10, -1.2, 1.2); c.stroke();
    c.strokeStyle = '#C9A46A'; c.lineWidth = 3; c.beginPath(); c.moveTo(-9, -2); c.lineTo(10, -2); c.stroke();
    c.fillStyle = '#E9E4D8'; c.beginPath(); c.moveTo(13, -2); c.lineTo(8, -5); c.lineTo(8, 1); c.closePath(); c.fill();
    c.strokeStyle = '#C9A46A'; c.lineWidth = 2; circle(c, -3, 7, 3.6); c.stroke();
  } else if (kind === 'garudshala') {
    // Spread wings.
    c.fillStyle = '#F2C230'; c.beginPath(); c.moveTo(0, 2); c.quadraticCurveTo(-7, -10, -13, -5); c.quadraticCurveTo(-9, -3, -8, 2); c.quadraticCurveTo(-4, 0, 0, 6); c.quadraticCurveTo(4, 0, 8, 2); c.quadraticCurveTo(9, -3, 13, -5); c.quadraticCurveTo(7, -10, 0, 2); c.closePath(); c.fill();
    c.fillStyle = '#FFFFFF'; circle(c, 0, -3, 3); c.fill(); c.fillStyle = '#E5533C'; c.beginPath(); c.moveTo(0, -1); c.lineTo(-2, 3); c.lineTo(2, 3); c.closePath(); c.fill();
  } else if (kind === 'gajshala') {
    c.fillStyle = '#B8B3B5'; circle(c, 0, -2, 7.5); c.fill(); ell(c, -8, -3, 4, 6); c.fill(); ell(c, 8, -3, 4, 6); c.fill();
    c.strokeStyle = '#B8B3B5'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 3); c.quadraticCurveTo(0, 10, 4, 10); c.stroke();
    c.strokeStyle = '#FFF8E7'; c.lineWidth = 2; c.beginPath(); c.moveTo(-4, 3); c.lineTo(-6, 8); c.moveTo(4, 3); c.lineTo(7, 6); c.stroke();
  } else if (kind === 'mine') {
    c.fillStyle = '#F2C230'; circle(c, 0, 1, 8); c.fill(); c.strokeStyle = '#B88A12'; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = '#B88A12'; c.font = '700 11px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('₹', 0, 1.5);
  } else if (kind === 'watch') {
    c.fillStyle = '#E9D9B8'; c.fillRect(-6, -4, 12, 13); c.fillRect(-8, -9, 4, 6); c.fillRect(-2, -9, 4, 6); c.fillRect(4, -9, 4, 6);
    c.fillStyle = '#3A2616'; c.fillRect(-1.5, 1, 3, 6);
  } else if (kind === 'agni') {
    c.fillStyle = '#E9D9B8'; c.fillRect(-6, 1, 12, 8);
    c.fillStyle = '#F2552C'; c.beginPath(); c.moveTo(0, -11); c.quadraticCurveTo(8, -3, 5, 2); c.lineTo(-5, 2); c.quadraticCurveTo(-8, -3, 0, -11); c.fill();
    c.fillStyle = '#FFD23F'; c.beginPath(); c.moveTo(0, -5); c.quadraticCurveTo(4, -1, 2.5, 2); c.lineTo(-2.5, 2); c.quadraticCurveTo(-4, -1, 0, -5); c.fill();
  } else if (kind === 'lane0' || kind === 'lane1') {
    c.strokeStyle = '#3A2616'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-6, 9); c.lineTo(-6, -10); c.stroke();
    c.fillStyle = LANE_COLORS[kind === 'lane0' ? 0 : 1]; c.beginPath(); c.moveTo(-6, -10); c.lineTo(9, -5); c.lineTo(-6, 0); c.closePath(); c.fill(); c.strokeStyle = '#3A2616'; c.lineWidth = 1.2; c.stroke();
  } else if (kind === 'lohar' || kind === 'blade') {
    // Anvil and hammer (blacksmith), or a blade.
    if (kind === 'lohar') {
      c.fillStyle = '#5A5560'; c.beginPath(); c.moveTo(-9, 1); c.lineTo(9, 1); c.lineTo(5, 5); c.lineTo(5, 9); c.lineTo(-5, 9); c.lineTo(-5, 5); c.closePath(); c.fill();
      c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(-6, -10); c.lineTo(3, -2); c.stroke();
      c.fillStyle = '#C9C2B4'; c.fillRect(-1, -6, 8, 5);
    } else {
      c.strokeStyle = '#E9E4D8'; c.lineWidth = 4; c.beginPath(); c.moveTo(-6, 7); c.lineTo(7, -9); c.stroke();
      c.strokeStyle = '#E0A22A'; c.lineWidth = 3; c.beginPath(); c.moveTo(-9, 2); c.lineTo(-3, 8); c.stroke();
    }
  } else if (kind === 'arrow') {
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 2.4;
    for (const o of [-5, 0, 5]) { c.beginPath(); c.moveTo(-8 + o * 0.3, 8 + o); c.lineTo(6 + o * 0.3, -6 + o); c.stroke(); c.beginPath(); c.moveTo(6 + o * 0.3, -6 + o); c.lineTo(1 + o * 0.3, -6 + o); c.moveTo(6 + o * 0.3, -6 + o); c.lineTo(6 + o * 0.3, -1 + o); c.stroke(); }
  } else if (kind === 'armour') {
    c.fillStyle = '#C9C2B4'; c.beginPath(); c.moveTo(-8, -8); c.lineTo(8, -8); c.lineTo(8, 1); c.quadraticCurveTo(6, 8, 0, 10); c.quadraticCurveTo(-6, 8, -8, 1); c.closePath(); c.fill();
    c.fillStyle = '#E0A22A'; c.fillRect(-1.2, -6, 2.4, 13); c.fillRect(-6, -2, 12, 2.4);
  } else if (kind === 'health') {
    c.fillStyle = '#E5533C'; c.beginPath(); c.moveTo(0, 9); c.bezierCurveTo(-13, 0, -8, -11, 0, -4); c.bezierCurveTo(8, -11, 13, 0, 0, 9); c.fill();
  } else if (kind === 'yagya' || kind === 'spellPower') {
    c.fillStyle = '#B79BF0'; c.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 4.5 : 10; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); c.fill();
    c.fillStyle = '#FFFFFF'; circle(c, 0, 0, 2.6); c.fill();
  } else if (kind === 'spellHaste') {
    c.fillStyle = '#DCEBFF'; c.beginPath(); c.moveTo(-7, -9); c.lineTo(7, -9); c.lineTo(0, 0); c.closePath(); c.fill(); c.beginPath(); c.moveTo(-7, 9); c.lineTo(7, 9); c.lineTo(0, 0); c.closePath(); c.fill();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2; c.beginPath(); c.moveTo(-8, -9); c.lineTo(8, -9); c.moveTo(-8, 9); c.lineTo(8, 9); c.stroke();
  } else if (kind === 'sagePower') {
    c.fillStyle = '#FFE27A'; circle(c, 0, -3, 6); c.fill();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(0, 3); c.lineTo(0, 11); c.stroke();
    c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.6; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; c.beginPath(); c.moveTo(Math.cos(a) * 8, -3 + Math.sin(a) * 8); c.lineTo(Math.cos(a) * 11, -3 + Math.sin(a) * 11); c.stroke(); }
  } else if (kind === 'sabha' || kind === 'turrets') {
    if (kind === 'sabha') {
      c.fillStyle = '#E9D9B8'; c.fillRect(-9, -1, 18, 10); c.fillStyle = '#EE8A2A'; c.beginPath(); c.moveTo(-11, -1); c.lineTo(0, -10); c.lineTo(11, -1); c.closePath(); c.fill();
      c.fillStyle = '#3A2616'; c.fillRect(-2, 3, 4, 6);
    } else {
      c.fillStyle = '#E9D9B8'; c.fillRect(-6, -3, 12, 12); c.fillRect(-8, -8, 4, 6); c.fillRect(-2, -8, 4, 6); c.fillRect(4, -8, 4, 6);
      c.fillStyle = '#7CE08A'; c.beginPath(); c.moveTo(0, -1); c.lineTo(4, 4); c.lineTo(1.5, 4); c.lineTo(1.5, 8); c.lineTo(-1.5, 8); c.lineTo(-1.5, 4); c.lineTo(-4, 4); c.closePath(); c.fill();
    }
  } else if (kind === 'tax') {
    for (const [cx, cy] of [[-3, 4], [3, 4], [0, -2]]) { c.fillStyle = '#F2C230'; circle(c, cx, cy, 5); c.fill(); c.strokeStyle = '#B88A12'; c.lineWidth = 1.2; c.stroke(); }
  } else if (kind === 'muster') {
    c.fillStyle = '#C96A3A'; c.beginPath(); c.moveTo(-8, -5); c.lineTo(8, -5); c.lineTo(6, 8); c.lineTo(-6, 8); c.closePath(); c.fill();
    c.fillStyle = '#F2E4C8'; ell(c, 0, -5, 8, 3); c.fill();
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 2; c.beginPath(); c.moveTo(-10, -11); c.lineTo(-3, -6); c.moveTo(10, -11); c.lineTo(3, -6); c.stroke();
  } else if (kind === 'rush') {
    c.fillStyle = '#F1C59A'; circle(c, -2, -6, 4); c.fill();
    c.fillStyle = '#E9E4D8'; rr(c, -6, -2, 8, 10, 2); c.fill();
    c.fillStyle = '#FFD23F'; circle(c, 6, 4, 5); c.fill(); c.strokeStyle = '#B88A12'; c.lineWidth = 1.2; c.stroke();
    c.fillStyle = '#B88A12'; c.fillRect(5.3, 1.5, 1.4, 5); c.fillRect(3.5, 3.3, 5, 1.4);
  } else if (kind === 'upgrade') {
    c.fillStyle = '#7CE08A'; c.beginPath(); c.moveTo(0, -10); c.lineTo(9, 0); c.lineTo(4, 0); c.lineTo(4, 9); c.lineTo(-4, 9); c.lineTo(-4, 0); c.lineTo(-9, 0); c.closePath(); c.fill();
  } else if (kind === 'sell') {
    c.fillStyle = '#B5651D'; c.beginPath(); c.moveTo(-7, -2); c.quadraticCurveTo(-10, 9, 0, 9); c.quadraticCurveTo(10, 9, 7, -2); c.lineTo(3, -7); c.lineTo(-3, -7); c.closePath(); c.fill();
    c.fillStyle = '#F2C230'; circle(c, 0, 2, 3.5); c.fill();
  } else {
    c.strokeStyle = '#FFFFFF'; c.lineWidth = 4; c.beginPath(); c.moveTo(-6, -6); c.lineTo(6, 6); c.moveTo(6, -6); c.lineTo(-6, 6); c.stroke();
  }
  c.restore();
}

// ---------------------------------------------------------------- buildings

export const BUILDING_K = 0.8;

export function drawBuilding(c: Ctx, type: BuildingType, p: PlayerId, x: number, y: number, level: number, building: number, clock: number): void {
  const t = TEAM[p];
  c.save(); c.translate(x, y); c.scale(BUILDING_K, BUILDING_K);
  if (building > 0) c.globalAlpha = 0.6;
  c.fillStyle = 'rgba(50,30,15,0.28)'; ell(c, 3, 10, 44, 16); c.fill();
  const wall = '#E9D9B8', wallDark = '#C7B08A';
  if (type === 'barracks') {
    rr(c, -34, -26, 68, 40, 4); tex(c, wall, 'brick');
    c.fillStyle = wallDark; c.fillRect(-30, 2, 60, 4);
    c.beginPath(); c.moveTo(-42, -24); c.lineTo(0, -62); c.lineTo(42, -24); c.closePath(); tex(c, t.main, 'tile');
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-26, -30); c.lineTo(0, -54); c.lineTo(-6, -30); c.closePath(); c.fill();
    rr(c, -8, -10, 16, 24, 7); tex(c, '#5B3A1E', 'plank', -8, -10, 16, 24, 1.6);
    for (const wx of [-24, 18]) { rr(c, wx, -16, 7, 9, 2); tex(c, '#FFE9A8', 'none', wx, -16, 7, 9, 1.4); }
    circle(c, 0, -34, 11); fillStroke(c, t.dark, 2); drawIcon(c, 'barracks', 0, -34, 0.8);
  } else if (type === 'archery') {
    rr(c, -24, -40, 48, 54, 8); tex(c, wall, 'brick');
    c.fillStyle = wallDark; c.fillRect(-20, -8, 40, 4); c.fillRect(-20, 4, 40, 4);
    ell(c, 0, -40, 28, 10); tex(c, '#F4E8CE', 'brick');
    c.beginPath(); c.moveTo(-26, -42); c.lineTo(0, -78); c.lineTo(26, -42); c.closePath(); tex(c, t.main, 'tile');
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-16, -46); c.lineTo(0, -70); c.lineTo(-3, -46); c.closePath(); c.fill();
    circle(c, 0, -20, 11); fillStroke(c, '#FFFFFF', 2); c.fillStyle = '#D8362B'; circle(c, 0, -20, 7); c.fill(); c.fillStyle = '#FFFFFF'; circle(c, 0, -20, 3.5); c.fill();
    rr(c, -6, -2, 12, 16, 6); tex(c, '#5B3A1E', 'plank', -6, -2, 12, 16, 1.6);
    rr(c, -3.5, -34, 7, 9, 3); tex(c, '#2A1A10', 'none', -3.5, -34, 7, 9, 1.2);
  } else if (type === 'stable') {
    rr(c, -42, -20, 84, 34, 4); tex(c, wall, 'brick');
    for (const sx of [-28, 0, 28]) { c.fillStyle = INK; rr(c, sx - 9, -12, 18, 26, 8); c.fill(); }
    c.beginPath(); c.moveTo(-48, -18); c.lineTo(-36, -44); c.lineTo(36, -44); c.lineTo(48, -18); c.closePath(); tex(c, t.main, 'tile');
    c.fillStyle = t.light; c.fillRect(-32, -40, 64, 5);
    circle(c, 0, -31, 10); fillStroke(c, t.dark, 2); drawIcon(c, 'stable', 0, -31, 0.75);
  } else if (type === 'ashram') {
    rr(c, -34, -8, 68, 22, 4); tex(c, wall, 'brick');
    rr(c, -26, -24, 52, 18, 4); tex(c, '#F4E8CE', 'brick');
    c.beginPath(); c.moveTo(-22, -24); c.quadraticCurveTo(-20, -66, 0, -76); c.quadraticCurveTo(20, -66, 22, -24); c.closePath(); tex(c, t.main, 'tile');
    c.fillStyle = t.light; c.beginPath(); c.ellipse(-9, -48, 4, 14, 0.25, 0, Math.PI * 2); c.fill();
    const glow = 0.5 + 0.5 * Math.sin(clock * 3 + x);
    c.fillStyle = `rgba(255,226,122,${0.35 + glow * 0.35})`; circle(c, 0, -84, 10 + glow * 2); c.fill();
    c.fillStyle = '#FFE27A'; circle(c, 0, -84, 5); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
    rr(c, -6, -6, 12, 20, 6); tex(c, '#5B3A1E', 'plank', -6, -6, 12, 20, 1.6);
  } else if (type === 'gajshala') {
    rr(c, -40, -34, 80, 48, 6); tex(c, wall, 'brick');
    c.fillStyle = INK; c.beginPath(); c.moveTo(-20, 14); c.lineTo(-20, -8); c.quadraticCurveTo(0, -32, 20, -8); c.lineTo(20, 14); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(-46, -32); c.quadraticCurveTo(0, -78, 46, -32); c.closePath(); tex(c, t.main, 'tile');
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-30, -36); c.quadraticCurveTo(-10, -58, 0, -60); c.quadraticCurveTo(-12, -48, -16, -36); c.closePath(); c.fill();
    c.strokeStyle = '#FFF8E7'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-24, -10); c.quadraticCurveTo(-34, 0, -28, 10); c.moveTo(24, -10); c.quadraticCurveTo(34, 0, 28, 10); c.stroke();
  } else if (type === 'yantrashala') {
    // Siege workshop: open timber shed with a half-built ballista and stacked bolts.
    rr(c, -40, -8, 80, 22, 3); tex(c, '#B89A6A', 'plank');
    for (const px of [-36, 32]) { c.beginPath(); c.rect(px, -44, 6, 40); tex(c, '#8A5A2B', 'plank', px, -44, 6, 40, 1.6); }
    c.beginPath(); c.moveTo(-48, -40); c.lineTo(-30, -62); c.lineTo(30, -62); c.lineTo(48, -40); c.closePath(); tex(c, t.main, 'tile');
    c.strokeStyle = INK; c.lineWidth = 5; c.beginPath(); c.arc(-4, -18, 18, -1.25, 1.25); c.stroke();
    c.strokeStyle = '#C9A46A'; c.lineWidth = 3; c.beginPath(); c.arc(-4, -18, 18, -1.25, 1.25); c.stroke();
    c.strokeStyle = INK; c.lineWidth = 6; c.beginPath(); c.moveTo(-20, -18); c.lineTo(20, -18); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(-20, -18); c.lineTo(20, -18); c.stroke();
    circle(c, -8, 2, 8); fillStroke(c, '#6B4A2B', 2); c.fillStyle = INK; circle(c, -8, 2, 2); c.fill();
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 2; for (const o of [0, 4, 8]) { c.beginPath(); c.moveTo(18, 8 - o); c.lineTo(38, 8 - o); c.stroke(); }
  } else if (type === 'garudshala') {
    // Eyrie: a tall stone perch with a nest and a golden bird on top.
    c.beginPath(); c.moveTo(-22, 14); c.lineTo(-16, -52); c.lineTo(16, -52); c.lineTo(22, 14); c.closePath(); tex(c, '#CFC6B4', 'brick');
    c.fillStyle = INK; rr(c, -6, -8, 12, 22, 6); c.fill();
    rr(c, -26, -60, 52, 10, 4); tex(c, '#8A5A2B', 'plank');
    c.fillStyle = '#C9A46A'; ell(c, 0, -62, 20, 7); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke();
    const flap = Math.sin(clock * 4 + x) * 5;
    c.beginPath(); c.moveTo(0, -66); c.quadraticCurveTo(-14, -90 - flap, -30, -76 - flap); c.quadraticCurveTo(-16, -74, -6, -64); c.closePath(); fillStroke(c, '#F2C230', 1.5);
    c.beginPath(); c.moveTo(0, -66); c.quadraticCurveTo(14, -90 - flap, 30, -76 - flap); c.quadraticCurveTo(16, -74, 6, -64); c.closePath(); fillStroke(c, '#F2C230', 1.5);
    circle(c, 0, -74, 6); fillStroke(c, '#FFFFFF', 1.5); c.fillStyle = '#E5533C'; c.beginPath(); c.moveTo(4, -75); c.lineTo(11, -72); c.lineTo(4, -70); c.closePath(); c.fill();
    rr(c, -8, -44, 16, 10, 2); fillStroke(c, t.main, 1.6);
  } else if (type === 'lohar') {
    // Blacksmith: stone forge, tiled roof, glowing hearth, chimney, anvil outside.
    rr(c, -36, -28, 60, 42, 4); tex(c, '#CDBE9F', 'brick');
    c.beginPath(); c.moveTo(-42, -26); c.lineTo(-30, -50); c.lineTo(18, -50); c.lineTo(30, -26); c.closePath(); tex(c, '#7A6A5A', 'tile');
    c.beginPath(); c.rect(8, -70, 12, 24); tex(c, '#B8A888', 'brick');
    const glow = 0.6 + 0.4 * Math.sin(clock * 7 + x);
    c.beginPath(); c.moveTo(-22, 14); c.lineTo(-22, -6); c.quadraticCurveTo(-10, -20, 2, -6); c.lineTo(2, 14); c.closePath(); c.fillStyle = '#2A1A10'; c.fill();
    c.fillStyle = `rgba(255,140,40,${0.6 + glow * 0.4})`; ell(c, -10, 8, 9, 5 + glow * 2); c.fill();
    c.fillStyle = '#FFD23F'; ell(c, -10, 9, 4, 2.5); c.fill();
    c.fillStyle = '#4A4650'; c.beginPath(); c.moveTo(26, 4); c.lineTo(44, 4); c.lineTo(40, 9); c.lineTo(40, 14); c.lineTo(30, 14); c.lineTo(30, 9); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke();
    rr(c, -34, -44, 16, 10, 2); fillStroke(c, t.main, 1.6);
  } else if (type === 'yagya') {
    // Magic hall: round pavilion with a blue dome and a sacred fire.
    rr(c, -30, -22, 60, 36, 6); tex(c, '#E6DCF5', 'brick');
    for (const px of [-22, -8, 8, 22]) { c.fillStyle = INK; rr(c, px - 4, -14, 8, 24, 4); c.fill(); }
    c.beginPath(); c.moveTo(-36, -20); c.quadraticCurveTo(-30, -62, 0, -66); c.quadraticCurveTo(30, -62, 36, -20); c.closePath(); tex(c, '#5B6FD6', 'none');
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1.4; for (const k of [-0.6, 0, 0.6]) { c.beginPath(); c.moveTo(k * 32, -22); c.quadraticCurveTo(k * 26, -54, 0, -65); c.stroke(); }
    const f = 1 + Math.sin(clock * 8 + x) * 0.15;
    c.fillStyle = 'rgba(183,155,240,0.45)'; circle(c, 0, -78, 12 * f); c.fill();
    c.beginPath(); c.moveTo(0, -66 - 22 * f); c.quadraticCurveTo(9 * f, -74, 5, -66); c.lineTo(-5, -66); c.quadraticCurveTo(-9 * f, -74, 0, -66 - 22 * f); c.closePath(); fillStroke(c, '#B79BF0', 1.5);
    rr(c, -8, -32, 16, 8, 2); fillStroke(c, t.main, 1.6);
  } else if (type === 'sabha') {
    // Council hall: wide hall with columns, a pitched roof and a tall banner.
    rr(c, -40, -24, 80, 38, 4); tex(c, wall, 'brick');
    for (const px of [-28, -10, 10, 28]) { c.beginPath(); c.rect(px - 4, -22, 8, 34); tex(c, '#F4E8CE', 'none', px - 4, -22, 8, 34, 1.6); }
    c.beginPath(); c.moveTo(-46, -22); c.lineTo(0, -56); c.lineTo(46, -22); c.closePath(); tex(c, t.main, 'tile');
    c.fillStyle = '#E0A22A'; circle(c, 0, -34, 6); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
    c.strokeStyle = INK; c.lineWidth = 2.5; c.beginPath(); c.moveTo(0, -56); c.lineTo(0, -86); c.stroke();
    const w = Math.sin(clock * 5 + x) * 3;
    c.beginPath(); c.moveTo(0, -86); c.quadraticCurveTo(12, -86 + w, 22, -80 + w); c.lineTo(0, -72); c.closePath(); fillStroke(c, t.light, 1.5);
  } else {
    c.fillStyle = '#3A2616'; ell(c, 0, 2, 30, 13); c.fill();
    c.strokeStyle = INK; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(-28, 6); c.lineTo(-22, -40); c.moveTo(28, 6); c.lineTo(22, -40); c.moveTo(-26, -38); c.lineTo(26, -38); c.stroke();
    c.strokeStyle = '#9A6A3A'; c.lineWidth = 4; c.beginPath(); c.moveTo(-28, 6); c.lineTo(-22, -40); c.moveTo(28, 6); c.lineTo(22, -40); c.moveTo(-26, -38); c.lineTo(26, -38); c.stroke();
    const sway = Math.sin(clock * 2 + x) * 2;
    c.strokeStyle = INK; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, -38); c.lineTo(sway, -14); c.stroke();
    rr(c, -8 + sway, -16, 16, 12, 2); fillStroke(c, '#8A5A2B', 2);
    for (const [gx, gy, gr] of [[30, 8, 9], [40, 12, 7], [24, 14, 6]]) { c.beginPath(); c.arc(gx, gy, gr, Math.PI, 0); c.closePath(); fillStroke(c, '#F2C230', 2); }
    rr(c, -44, 0, 18, 12, 3); fillStroke(c, t.main, 2);
  }
  c.globalAlpha = 1;
  // Level pips.
  for (let i = 0; i < level; i++) {
    const px = (i - (level - 1) / 2) * 13, py = -94;
    c.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rad = k % 2 ? 2.6 : 6; c.lineTo(px + Math.cos(a) * rad, py + Math.sin(a) * rad); }
    c.closePath(); fillStroke(c, '#FFD23F', 1.5);
  }
  c.restore();
}

/** A defence tower standing on its wall slot. */
export function drawTower(c: Ctx, type: TowerType, p: PlayerId, x: number, y: number, level: number, building: number, clock: number, fired: number): void {
  const t = TEAM[p];
  c.save(); c.translate(x, y - 26); c.scale(0.86, 0.86);
  if (building > 0) c.globalAlpha = 0.6;
  const kick = fired < 0.18 ? Math.sin((fired / 0.18) * Math.PI) * 3 : 0;
  c.beginPath(); c.rect(-17, -46, 34, 50); tex(c, '#E6D3B0', 'brick', -17, -46, 34, 50);
  c.fillStyle = '#2A1A10'; rr(c, -3, -30, 6, 14, 1); c.fill();
  c.beginPath(); c.rect(-22, -56, 44, 13); tex(c, '#EBD9B6', 'brick', -22, -56, 44, 13);
  for (const k of [-1, 0, 1]) { c.beginPath(); c.rect(k * 15 - 5, -65, 10, 10); tex(c, '#EBD9B6', 'none', k * 15 - 5, -65, 10, 10, 1.6); }
  if (type === 'watch') {
    // An archer behind the parapet under a small pointed roof.
    circle(c, 0, -66 + kick * 0.3, 6); c.fillStyle = SKIN; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
    c.beginPath(); c.arc(0, -68, 6, Math.PI, 0); c.closePath(); c.fillStyle = t.dark; c.fill(); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.5; c.beginPath(); c.arc(8 - kick, -60, 11, -1.2, 1.2); c.stroke();
    c.strokeStyle = INK; c.lineWidth = 2.5; for (const sx of [-19, 19]) { c.beginPath(); c.moveTo(sx, -56); c.lineTo(sx, -82); c.stroke(); }
    c.beginPath(); c.moveTo(-26, -80); c.lineTo(0, -108); c.lineTo(26, -80); c.closePath(); tex(c, t.main, 'tile', -26, -108, 52, 28);
  } else {
    // A brazier whose flame flares when it fires.
    c.beginPath(); c.moveTo(-13, -62); c.lineTo(13, -62); c.lineTo(9, -72); c.lineTo(-9, -72); c.closePath(); fillStroke(c, '#5A5560', 2);
    const f = 1 + Math.sin(clock * 9 + x) * 0.12 + kick * 0.25;
    c.fillStyle = 'rgba(255,170,60,0.35)'; circle(c, 0, -84, 17 * f); c.fill();
    c.beginPath(); c.moveTo(0, -72 - 30 * f); c.quadraticCurveTo(15 * f, -84, 9, -72); c.lineTo(-9, -72); c.quadraticCurveTo(-15 * f, -84, 0, -72 - 30 * f); c.closePath(); fillStroke(c, '#F2552C', 1.6);
    c.fillStyle = '#FFD23F'; c.beginPath(); c.moveTo(0, -72 - 17 * f); c.quadraticCurveTo(8 * f, -80, 5, -72); c.lineTo(-5, -72); c.quadraticCurveTo(-8 * f, -80, 0, -72 - 17 * f); c.fill();
    rr(c, -15, -40, 30, 7, 2); fillStroke(c, t.main, 1.5);
  }
  c.globalAlpha = 1;
  for (let i = 0; i < level; i++) {
    const px = (i - (level - 1) / 2) * 12, py = type === 'watch' ? -118 : -112;
    c.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rad = k % 2 ? 2.4 : 5.5; c.lineTo(px + Math.cos(a) * rad, py + Math.sin(a) * rad); }
    c.closePath(); fillStroke(c, '#FFD23F', 1.4);
  }
  c.restore();
}

// ---------------------------------------------------------------- soldiers

/**
 * Draws a soldier with feet at (0,0), facing right. The caller flips and scales.
 * walk: a running clock while moving, 0 while standing.
 * atk:  0..1 through the current attack swing, or -1 when not attacking.
 */
/** Soldier colours by tier: tier 2 wears gold trim, tier 3 dark armour with gold. */
function tierPalette(p: PlayerId, tier: number): { main: string; dark: string; light: string } {
  const t = TEAM[p];
  if (tier <= 1) return t;
  if (tier === 2) return { main: t.main, dark: t.dark, light: '#FFD86B' };
  return { main: t.dark, dark: p === 0 ? '#6B2D0C' : '#0E2F45', light: '#FFE9A0' };
}

export function drawSoldier(c: Ctx, type: UnitType, p: PlayerId, walk: number, id: number, atk: number, tier = 1): void {
  const t = tierPalette(p, tier);
  const leg = walk ? Math.sin(walk * 12 + id) * 4 : 0;
  const sway = walk ? Math.sin(walk * 12 + id) * 0.06 : Math.sin(walk + id) * 0;
  // Wind-up (0..0.35), strike (0.35..0.55), recover. `hit` peaks at the strike.
  const wind = atk >= 0 && atk < 0.35 ? atk / 0.35 : 0;
  const hit = atk >= 0.35 ? Math.max(0, 1 - (atk - 0.35) / 0.65) : 0;
  c.lineCap = 'round'; c.lineJoin = 'round';
  const body = (fill: string, x: number, y: number, w: number, h: number, r: number) => { rr(c, x, y, w, h, r); c.fillStyle = fill; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke(); };
  const head = (hx: number, hy: number, hr: number, cap: string) => {
    circle(c, hx, hy, hr); c.fillStyle = SKIN; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke();
    c.beginPath(); c.arc(hx, hy - 1.5, hr, Math.PI, 0); c.closePath(); c.fillStyle = cap; c.fill(); c.stroke();
    c.fillStyle = INK; circle(c, hx + hr * 0.45, hy + 0.5, 1); c.fill();
  };
  const stick = (x0: number, y0: number, x1: number, y1: number, col: string, w: number) => {
    c.strokeStyle = INK; c.lineWidth = w + 2; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  };
  const legs = (x0: number, x1: number, top: number) => {
    c.strokeStyle = INK; c.lineWidth = 5.5; c.beginPath(); c.moveTo(x0, top); c.lineTo(x0 - leg, 0); c.moveTo(x1, top); c.lineTo(x1 + leg, 0); c.stroke();
  };

  if (type === 'sainik') {
    legs(-3, 3, -14);
    c.save(); c.translate(0, -14); c.rotate(sway + hit * 0.25 - wind * 0.15); c.translate(0, 14);
    body(t.main, -9, -34, 18, 22, 6);
    c.fillStyle = t.dark; c.fillRect(-8, -21, 16, 3); c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(-7, -32, 4, 16);
    head(0, -40, 7, t.dark);
    c.fillStyle = '#D8362B'; c.beginPath(); c.moveTo(-1, -48); c.quadraticCurveTo(-8, -55, -10, -47); c.lineTo(-3, -46); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.1; c.stroke();
    // Spear: pulled back on the wind-up, thrust forward on the strike.
    c.save(); c.translate(-wind * 9 + hit * 16, wind * 2 - hit * 4); c.rotate(hit * 0.55 - wind * 0.1);
    stick(4, -4, 20, -46, '#8A5A2B', 2.5);
    c.beginPath(); c.moveTo(22, -52); c.lineTo(16, -41); c.lineTo(25, -42); c.closePath(); fillStroke(c, '#E9E4D8', 1.5);
    c.restore();
    circle(c, 9, -24, 9); fillStroke(c, t.light, 1.6); c.fillStyle = t.dark; circle(c, 9, -24, 3); c.fill();
    c.restore();
  } else if (type === 'dhanvi') {
    legs(-3, 3, -14);
    c.save(); c.translate(0, -14); c.rotate(sway - wind * 0.12); c.translate(0, 14);
    rr(c, -13, -36, 6, 18, 2); fillStroke(c, '#8A5A2B', 1.4);
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-11.5, -36); c.lineTo(-12.5, -41); c.moveTo(-9, -36); c.lineTo(-8.5, -41.5); c.stroke();
    body(t.light, -8, -34, 16, 22, 6); c.fillStyle = t.main; c.fillRect(-7, -23, 14, 5);
    c.strokeStyle = t.dark; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-7, -33); c.lineTo(7, -18); c.stroke();
    head(0, -40, 7, t.main);
    // Bow: the string is drawn back on the wind-up and snaps forward on release.
    const pull = wind * 9 - hit * 2;
    c.strokeStyle = INK; c.lineWidth = 4.5; c.beginPath(); c.arc(8, -26, 17, -1.3, 1.3); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.5; c.beginPath(); c.arc(8, -26, 17, -1.3, 1.3); c.stroke();
    c.strokeStyle = '#F5EFE0'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(12.5, -42.4); c.lineTo(12.5 - pull, -26); c.lineTo(12.5, -9.6); c.stroke();
    if (wind > 0) { stick(12.5 - pull, -26, 30 - pull, -26, '#6B4A2B', 1.4); c.fillStyle = '#E9E4D8'; c.beginPath(); c.moveTo(34 - pull, -26); c.lineTo(29 - pull, -29); c.lineTo(29 - pull, -23); c.closePath(); c.fill(); }
    c.restore();
  } else if (type === 'ashva') {
    // Gallop: the horse rocks, stretches and gathers; legs swing as thigh + shin in two pairs.
    const ph = walk ? walk * 15 + id : 0;
    const run = walk ? 1 : 0;
    const rock = Math.sin(ph) * 0.09 * run;
    const lift = Math.abs(Math.sin(ph)) * 4 * run;
    const horse = '#A8693A', horseD = '#7C4A26', mane = '#3F2513';
    c.save(); c.translate(0, -lift); c.rotate(rock - hit * 0.08);
    const leg = (hx: number, hy: number, phase: number, far: boolean) => {
      const sw = run ? Math.sin(phase) : 0.08;
      const thigh = sw * 0.85, fold = run ? Math.max(0, -Math.cos(phase)) * 1.1 : 0;
      const kx = hx + Math.sin(thigh) * 12, ky = hy + Math.cos(thigh) * 12;
      const fx = kx + Math.sin(thigh - fold) * 13, fy = ky + Math.cos(thigh - fold) * 13;
      c.strokeStyle = INK; c.lineWidth = 6.5; c.beginPath(); c.moveTo(hx, hy); c.lineTo(kx, ky); c.lineTo(fx, fy); c.stroke();
      c.strokeStyle = far ? horseD : horse; c.lineWidth = 4; c.beginPath(); c.moveTo(hx, hy); c.lineTo(kx, ky); c.lineTo(fx, fy); c.stroke();
      c.strokeStyle = INK; c.lineWidth = 5; c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx + 2.5, fy + 0.5); c.stroke();
    };
    // Far-side legs first, then the body, then the near-side legs.
    leg(-15, -26, ph + 0.9, true); leg(15, -26, ph + 3.6, true);
    // Tail streams out behind at speed.
    c.strokeStyle = INK; c.lineWidth = 7; c.beginPath(); c.moveTo(-22, -32); c.quadraticCurveTo(-34 - run * 8, -34 + Math.sin(ph * 1.3) * 4 * run, -38 - run * 10, -20 - run * 6 + Math.sin(ph) * 3 * run); c.stroke();
    c.strokeStyle = mane; c.lineWidth = 4.5; c.beginPath(); c.moveTo(-22, -32); c.quadraticCurveTo(-34 - run * 8, -34 + Math.sin(ph * 1.3) * 4 * run, -38 - run * 10, -20 - run * 6 + Math.sin(ph) * 3 * run); c.stroke();
    // Barrel, chest and haunch.
    c.beginPath(); c.moveTo(-23, -34); c.quadraticCurveTo(-26, -20, -16, -18); c.lineTo(12, -17); c.quadraticCurveTo(24, -20, 22, -34); c.quadraticCurveTo(10, -42, -8, -40); c.quadraticCurveTo(-18, -41, -23, -34); c.closePath(); fillStroke(c, horse, 1.6);
    c.fillStyle = 'rgba(255,255,255,0.16)'; ell(c, -4, -35, 14, 3); c.fill();
    c.fillStyle = 'rgba(60,30,10,0.22)'; ell(c, 0, -21, 16, 3); c.fill();
    // Neck and head, reaching forward when galloping.
    c.save(); c.translate(17, -34); c.rotate(-0.1 + run * 0.28 + Math.sin(ph) * 0.06 * run);
    c.beginPath(); c.moveTo(-4, 4); c.lineTo(6, -22); c.lineTo(15, -23); c.quadraticCurveTo(24, -19, 25, -11); c.lineTo(21, -9); c.lineTo(13, -12); c.lineTo(9, 8); c.closePath(); fillStroke(c, horse, 1.6);
    c.beginPath(); c.moveTo(7, -22); c.lineTo(9, -29); c.lineTo(12, -22); c.closePath(); fillStroke(c, horse, 1.4);
    c.fillStyle = INK; circle(c, 16, -17, 1.3); c.fill(); circle(c, 23.5, -11.5, 0.8); c.fill();
    c.strokeStyle = t.dark; c.lineWidth = 1.6; c.beginPath(); c.moveTo(13, -21); c.lineTo(20, -9.5); c.moveTo(20, -9.5); c.lineTo(2, -2); c.stroke();
    c.strokeStyle = mane; c.lineWidth = 4; for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(3 - k * 1.6, -18 + k * 5.5); c.lineTo(-3 - k * 1.2 - run * 3, -15 + k * 5.5 + Math.sin(ph + k) * 2 * run); c.stroke(); }
    c.restore();
    // Saddle cloth with trim.
    rr(c, -12, -42, 20, 15, 3); fillStroke(c, t.main, 1.6);
    c.fillStyle = t.light; c.fillRect(-11, -30.5, 18, 2.5);
    c.fillStyle = '#E0A22A'; circle(c, -2, -35, 2); c.fill();
    leg(-14, -24, ph, false); leg(14, -24, ph + 2.7, false);
    // Rider: leans into the charge, cape flying.
    c.save(); c.translate(-2, -42); c.rotate(run * 0.22 - wind * 0.2 + hit * 0.25);
    c.beginPath(); c.moveTo(-5, -15); c.quadraticCurveTo(-16 - run * 8, -12 + Math.sin(ph * 1.2) * 3 * run, -18 - run * 10, -2 + Math.sin(ph) * 3 * run); c.lineTo(-6, -3); c.closePath(); fillStroke(c, t.dark, 1.4);
    body(t.main, -6, -18, 13, 19, 4);
    c.fillStyle = t.light; c.fillRect(-5, -8, 11, 2.5);
    head(1, -23, 6, t.dark);
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-1, -30); c.quadraticCurveTo(-8 - run * 4, -34, -9 - run * 5, -28); c.lineTo(-2, -27); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
    // Sword: raised on the wind-up, slashed down and forward on the strike.
    c.save(); c.translate(6, -10); c.rotate(-0.9 - wind * 1.0 + hit * 2.2);
    stick(0, 0, 25, 0, '#E9E4D8', 2.5); stick(3, -4, 3, 4, '#E0A22A', 2);
    if (hit > 0.25) { c.strokeStyle = `rgba(255,255,255,${hit * 0.85})`; c.lineWidth = 3.5; c.beginPath(); c.arc(0, 0, 27, -1.5, 0.1); c.stroke(); }
    c.restore();
    c.restore();
    c.restore();
  } else if (type === 'yantra') {
    // Ballista on a cart, one crewman behind. The arms bend on the wind-up and snap on release.
    const roll = walk ? walk * 6 + id : 0;
    legs(-17, -12, -12);
    body(t.main, -21, -30, 13, 19, 5); head(-14, -35, 6, t.dark);
    c.strokeStyle = INK; c.lineWidth = 6.5; c.beginPath(); c.moveTo(-10, -14); c.lineTo(20, -22); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 4; c.beginPath(); c.moveTo(-10, -14); c.lineTo(20, -22); c.stroke();
    const bend = wind * 5 - hit * 2;
    c.strokeStyle = INK; c.lineWidth = 5; c.beginPath(); c.moveTo(14 - bend, -40); c.quadraticCurveTo(24, -22, 10 - bend, -4); c.stroke();
    c.strokeStyle = t.light; c.lineWidth = 3; c.beginPath(); c.moveTo(14 - bend, -40); c.quadraticCurveTo(24, -22, 10 - bend, -4); c.stroke();
    c.strokeStyle = '#F5EFE0'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(14 - bend, -40); c.lineTo(6 - wind * 12, -19); c.lineTo(10 - bend, -4); c.stroke();
    if (wind > 0 || atk < 0) { stick(6 - wind * 12, -19, 30 - wind * 12, -25, '#6B4A2B', 1.8); }
    for (const wx of [-4, 12]) {
      circle(c, wx, -6, 6.5); fillStroke(c, '#6B4A2B', 1.8);
      c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.moveTo(wx + Math.cos(roll) * 6, -6 + Math.sin(roll) * 6); c.lineTo(wx - Math.cos(roll) * 6, -6 - Math.sin(roll) * 6); c.moveTo(wx - Math.sin(roll) * 6, -6 + Math.cos(roll) * 6); c.lineTo(wx + Math.sin(roll) * 6, -6 - Math.cos(roll) * 6); c.stroke();
    }
  } else if (type === 'garuda') {
    // A rider on a great golden bird, well off the ground. Wings beat all the time; it dives on the strike.
    const beat = Math.sin((walk || 0) * 14 + id + atk * 0) ;
    const flap = Math.sin(performance.now() / 90 + id) * 0.9;
    c.save(); c.translate(hit * 8, -40 + Math.sin(performance.now() / 300 + id) * 3 + hit * 14 - wind * 5 + beat * 0); c.rotate(hit * 0.35 - wind * 0.2);
    // far wing
    c.beginPath(); c.moveTo(-2, -4); c.quadraticCurveTo(-10, -18 - flap * 14, -26, -10 - flap * 18); c.quadraticCurveTo(-12, -4, -8, 2); c.closePath(); fillStroke(c, '#C99A1E', 1.5);
    // body, tail, head
    c.beginPath(); c.moveTo(-22, 2); c.lineTo(-10, -3); c.lineTo(-10, 5); c.closePath(); fillStroke(c, '#E5533C', 1.4);
    ell(c, 0, 0, 13, 7); fillStroke(c, '#F2C230', 1.6);
    circle(c, 13, -5, 5.5); fillStroke(c, '#FFFFFF', 1.5);
    c.beginPath(); c.moveTo(17, -6); c.lineTo(25, -3); c.lineTo(17, -1); c.closePath(); fillStroke(c, '#E5533C', 1.2);
    c.fillStyle = INK; circle(c, 14.5, -6, 1); c.fill();
    // rider
    body(t.main, -6, -18, 11, 14, 4); head(0, -22, 5.5, t.dark);
    stick(3, -12, 16 + hit * 6, -20 + hit * 10, '#8A5A2B', 2);
    c.beginPath(); c.moveTo(19 + hit * 6, -23 + hit * 10); c.lineTo(14 + hit * 6, -17 + hit * 10); c.lineTo(20 + hit * 6, -16 + hit * 10); c.closePath(); fillStroke(c, '#E9E4D8', 1.2);
    // near wing
    c.beginPath(); c.moveTo(2, -2); c.quadraticCurveTo(-4, -16 - flap * 16, -22, -6 - flap * 22); c.quadraticCurveTo(-8, 0, -4, 5); c.closePath(); fillStroke(c, t.light, 1.5);
    // talons
    c.strokeStyle = INK; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-2, 6); c.lineTo(-3, 11); c.moveTo(4, 6); c.lineTo(5, 11); c.stroke();
    c.restore();
  } else if (type === 'tapasvi') {
    const cast = wind + hit;
    c.fillStyle = `rgba(255,226,122,${0.35 + cast * 0.4})`; circle(c, 0, -46, 14 + cast * 5); c.fill();
    c.save(); c.translate(0, walk ? Math.sin(walk * 6 + id) * 1.5 : 0);
    c.beginPath(); c.moveTo(-12 - leg * 0.4, 0); c.lineTo(-7, -36); c.lineTo(7, -36); c.lineTo(12 + leg * 0.4, 0); c.closePath(); fillStroke(c, t.main, 1.6);
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-6, -35); c.lineTo(6, -35); c.lineTo(-4, -12); c.closePath(); c.fill();
    circle(c, 0, -42, 7); c.fillStyle = SKIN; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = INK; circle(c, 3.2, -42.5, 1); c.fill();
    c.fillStyle = '#F4F4F4'; c.beginPath(); c.moveTo(-5.5, -40); c.lineTo(5.5, -40); c.lineTo(0, -26); c.closePath(); c.fill(); c.stroke();
    circle(c, 0, -50, 4); fillStroke(c, '#5B4636', 1.4);
    // Staff: lifted and thrust forward as the spell goes off.
    c.save(); c.translate(wind * 2 + hit * 7, -wind * 8); c.rotate(hit * 0.35);
    stick(14, 0, 14, -52, '#8A5A2B', 2.5);
    c.fillStyle = `rgba(255,226,122,${cast * 0.6})`; circle(c, 14, -57, 6 + cast * 9); c.fill();
    circle(c, 14, -57, 5.5 + cast * 2.5); fillStroke(c, cast > 0.5 ? '#FFFFFF' : '#FFE27A', 1.5);
    c.restore();
    c.restore();
  } else {
    const lift = walk ? Math.sin(walk * 7 + id) : 0;
    for (const [lx, sw] of [[-26, -1], [-8, 1], [10, -1]] as [number, number][]) { rr(c, lx + lift * sw * 2, -24, 11, 24, 3); fillStroke(c, '#8F8A8C', 1.6); }
    c.save(); c.translate(0, Math.abs(lift) * -1.5);
    rr(c, -34, -60, 62, 42, 18); fillStroke(c, '#ACA7A9', 1.6);
    c.strokeStyle = INK; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-33, -46); c.quadraticCurveTo(-42, -40, -38 + lift * 3, -30); c.stroke();
    body(t.main, -24, -63, 40, 22, 4); c.fillStyle = t.light; c.fillRect(-23, -45, 38, 3.5);
    c.fillStyle = '#E0A22A'; for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(-18 + k * 10, -57); c.lineTo(-14 + k * 10, -53); c.lineTo(-18 + k * 10, -49); c.lineTo(-22 + k * 10, -53); c.closePath(); c.fill(); }
    c.fillStyle = 'rgba(255,255,255,0.14)'; rr(c, -30, -58, 40, 8, 4); c.fill();
    body(t.dark, -16, -79, 24, 18, 4);
    c.beginPath(); c.moveTo(-18, -79); c.lineTo(-4, -91); c.lineTo(10, -79); c.closePath(); fillStroke(c, t.light, 1.6);
    // Head: rears back on the wind-up, rams forward with the tusks on the strike.
    c.save(); c.translate(-wind * 6 + hit * 12, -wind * 5 + hit * 3); c.rotate(-wind * 0.2 + hit * 0.15);
    circle(c, 30, -48, 18); fillStroke(c, '#ACA7A9', 1.6);
    c.beginPath(); c.moveTo(24, -64); c.lineTo(38, -62); c.lineTo(34, -50); c.closePath(); fillStroke(c, t.main, 1.3); c.fillStyle = '#E0A22A'; circle(c, 32, -59, 2.2); c.fill();
    const tr = wind * 16 - hit * 4;
    c.strokeStyle = INK; c.lineWidth = 12; c.beginPath(); c.moveTo(42, -42); c.quadraticCurveTo(54, -26 - tr, 46 + tr * 0.4, -10 - tr * 1.6); c.stroke();
    c.strokeStyle = '#ACA7A9'; c.lineWidth = 9; c.beginPath(); c.moveTo(42, -42); c.quadraticCurveTo(54, -26 - tr, 46 + tr * 0.4, -10 - tr * 1.6); c.stroke();
    c.strokeStyle = INK; c.lineWidth = 6; c.beginPath(); c.moveTo(38, -36); c.quadraticCurveTo(50, -32, 58, -41); c.stroke();
    c.strokeStyle = '#FFF8E7'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(38, -36); c.quadraticCurveTo(50, -32, 58, -41); c.stroke();
    c.beginPath(); c.ellipse(20, -52, 9, 13, 0.3 + (walk ? Math.sin(walk * 5) * 0.15 : 0), 0, Math.PI * 2); fillStroke(c, '#8F8A8C', 1.6);
    c.fillStyle = INK; circle(c, 36, -52, 2.2); c.fill();
    c.restore();
    c.restore();
  }
}

export const SOLDIER_H: Record<UnitType, number> = { sainik: 52, dhanvi: 50, ashva: 78, tapasvi: 62, gaja: 92, yantra: 56, garuda: 96 };
export const SOLDIER_W: Record<UnitType, number> = { sainik: 22, dhanvi: 22, ashva: 36, tapasvi: 22, gaja: 46, yantra: 44, garuda: 40 };
