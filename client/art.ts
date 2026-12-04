// Every picture in the game is drawn here with canvas shapes. There are no image files.
// Style: flat colours, a dark outline, one highlight and one shadow per shape.

import { BuildingType, UnitType } from '../sim/data';
import { PlayerId } from '../sim/sim';
import { GATE_X, PLOT_R, ROAD, WALL_Y, WORLD_H, WORLD_W, distToRoad, plotPos } from './map';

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

// ---------------------------------------------------------------- background

function tree(c: Ctx, x: number, y: number, r: number, shade: number): void {
  const greens = ['#2F8A3A', '#3B9A40', '#278036'];
  c.fillStyle = 'rgba(30,60,25,0.28)'; ell(c, x + 3, y + r * 0.75, r * 0.95, r * 0.42); c.fill();
  c.fillStyle = '#6B4526'; c.fillRect(x - 3, y + r * 0.2, 6, r * 0.7);
  circle(c, x, y, r); fillStroke(c, greens[shade % 3], 2);
  c.fillStyle = '#56B24C'; circle(c, x - r * 0.25, y - r * 0.3, r * 0.55); c.fill();
  c.fillStyle = '#7CCB5E'; circle(c, x - r * 0.35, y - r * 0.42, r * 0.25); c.fill();
}

function rock(c: Ctx, x: number, y: number, r: number): void {
  c.fillStyle = 'rgba(40,40,30,0.25)'; ell(c, x + 2, y + r * 0.6, r, r * 0.4); c.fill();
  c.beginPath(); c.moveTo(x - r, y + r * 0.5); c.lineTo(x - r * 0.6, y - r * 0.5); c.lineTo(x + r * 0.1, y - r * 0.8); c.lineTo(x + r, y - r * 0.1); c.lineTo(x + r * 0.8, y + r * 0.5); c.closePath();
  fillStroke(c, '#A9A39A', 2);
  c.fillStyle = '#C9C4BA'; c.beginPath(); c.moveTo(x - r * 0.55, y - r * 0.35); c.lineTo(x + r * 0.05, y - r * 0.65); c.lineTo(x + r * 0.2, y - r * 0.1); c.closePath(); c.fill();
}

function shrine(c: Ctx, x: number, y: number): void {
  c.fillStyle = 'rgba(40,40,30,0.25)'; ell(c, x, y + 20, 34, 10); c.fill();
  rr(c, x - 30, y, 60, 18, 3); fillStroke(c, '#D9C3A0');
  rr(c, x - 22, y - 16, 44, 18, 3); fillStroke(c, '#E8D6B6');
  c.beginPath(); c.moveTo(x - 18, y - 16); c.quadraticCurveTo(x - 16, y - 52, x, y - 62); c.quadraticCurveTo(x + 16, y - 52, x + 18, y - 16); c.closePath(); fillStroke(c, '#F2E4C8');
  c.fillStyle = '#E0A22A'; circle(c, x, y - 66, 4); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
  c.fillStyle = '#5B3A22'; rr(c, x - 6, y - 4, 12, 20, 5); c.fill();
}

function roadPath(c: Ctx): void {
  c.beginPath();
  c.moveTo(ROAD.pts[0].x, ROAD.pts[0].y + 120);
  for (const p of ROAD.pts) c.lineTo(p.x, p.y);
  const last = ROAD.pts[ROAD.pts.length - 1];
  c.lineTo(last.x, last.y - 120);
}

function fortWalls(c: Ctx, p: PlayerId): void {
  const y = WALL_Y[p];
  const t = TEAM[p];
  const stone = '#DCC7A2', stoneTop = '#EEDDBD', stoneDark = '#B99F78';
  // Side walls enclosing the courtyard.
  const y0 = p === 0 ? y : 0, y1 = p === 0 ? WORLD_H : y;
  for (const x of [28, WORLD_W - 28 - 26]) { c.beginPath(); c.rect(x, y0, 26, y1 - y0); fillStroke(c, stone); c.fillStyle = stoneTop; c.fillRect(x + 3, y0 + 2, 8, y1 - y0 - 4); }
  // Front wall in two halves with a gap for the gate. Top face, then the darker front face.
  for (const [x0, x1] of [[28, GATE_X - 44], [GATE_X + 44, WORLD_W - 28]] as [number, number][]) {
    c.beginPath(); c.rect(x0, y - 30, x1 - x0, 30); fillStroke(c, stoneTop);
    c.beginPath(); c.rect(x0, y, x1 - x0, 30); fillStroke(c, stone);
    c.fillStyle = stoneDark;
    for (let x = x0 + 10; x < x1 - 20; x += 46) { c.fillRect(x, y + 6, 22, 4); c.fillRect(x + 23, y + 18, 22, 4); }
    for (let x = x0 + 4; x < x1 - 14; x += 28) { c.beginPath(); c.rect(x, y - 42, 16, 14); fillStroke(c, stoneTop, 2); }
  }
  // Round towers with domes in the team colour.
  for (const x of [41, 250, GATE_X - 62, GATE_X + 62, WORLD_W - 250, WORLD_W - 41]) {
    const big = Math.abs(x - GATE_X) < 80;
    const r = big ? 32 : 26;
    c.fillStyle = 'rgba(50,35,20,0.25)'; ell(c, x + 3, y + 38, r * 1.05, 10); c.fill();
    rr(c, x - r, y - 34, r * 2, 70, 8); fillStroke(c, stone);
    c.fillStyle = stoneDark; c.fillRect(x - r + 6, y + 8, r * 2 - 12, 4); c.fillRect(x - r + 6, y + 22, r * 2 - 12, 4);
    c.fillStyle = INK; rr(c, x - 4, y - 14, 8, 14, 4); c.fill();
    ell(c, x, y - 34, r + 3, 11); fillStroke(c, stoneTop);
    c.beginPath(); c.moveTo(x - r + 2, y - 36); c.quadraticCurveTo(x - r + 4, y - 36 - r * 1.5, x, y - 44 - r * 1.5); c.quadraticCurveTo(x + r - 4, y - 36 - r * 1.5, x + r - 2, y - 36); c.closePath(); fillStroke(c, t.main);
    c.fillStyle = t.light; c.beginPath(); c.ellipse(x - r * 0.35, y - 40 - r * 0.7, r * 0.18, r * 0.45, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#E0A22A'; circle(c, x, y - 47 - r * 1.5, 4); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
  }
}

/** Paints the whole map once. The result is reused every frame. */
export function paintBackground(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = WORLD_W; cv.height = WORLD_H;
  const c = cv.getContext('2d')!;
  const r = rng(11);

  // Grass.
  const g = c.createLinearGradient(0, 0, 0, WORLD_H);
  g.addColorStop(0, '#8CC152'); g.addColorStop(0.5, '#9BCB58'); g.addColorStop(1, '#8CC152');
  c.fillStyle = g; c.fillRect(0, 0, WORLD_W, WORLD_H);
  for (let i = 0; i < 90; i++) {
    c.fillStyle = i % 2 ? 'rgba(170,215,95,0.5)' : 'rgba(110,170,70,0.35)';
    ell(c, r() * WORLD_W, WALL_Y[1] + r() * (WALL_Y[0] - WALL_Y[1]), 30 + r() * 60, 14 + r() * 26); c.fill();
  }
  for (let i = 0; i < 260; i++) {
    const x = r() * WORLD_W, y = WALL_Y[1] + 40 + r() * (WALL_Y[0] - WALL_Y[1] - 80);
    c.strokeStyle = 'rgba(70,130,50,0.55)'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x - 2, y - 6); c.moveTo(x + 3, y); c.lineTo(x + 4, y - 7); c.stroke();
  }

  // Courtyards: packed earth behind each wall.
  for (const p of [0, 1] as PlayerId[]) {
    const y0 = p === 0 ? WALL_Y[0] - 10 : 0, y1 = p === 0 ? WORLD_H : WALL_Y[1] + 10;
    c.fillStyle = '#C9A46C'; c.fillRect(28, y0, WORLD_W - 56, y1 - y0);
    for (let i = 0; i < 46; i++) { c.fillStyle = i % 2 ? 'rgba(160,120,70,0.35)' : 'rgba(230,200,150,0.35)'; ell(c, 60 + r() * (WORLD_W - 120), y0 + 20 + r() * (y1 - y0 - 40), 20 + r() * 40, 8 + r() * 14); c.fill(); }
  }

  // Pond with lotus, to the right of the road.
  c.fillStyle = 'rgba(40,70,40,0.25)'; ell(c, 713, 1003, 96, 58); c.fill();
  ell(c, 710, 998, 92, 54); fillStroke(c, '#5DB7D8');
  c.fillStyle = '#8FD4EA'; ell(c, 690, 985, 50, 22); c.fill();
  for (const [lx, ly] of [[672, 1010], [735, 990], [712, 1022], [760, 1008]]) {
    c.fillStyle = '#4FA04A'; ell(c, lx, ly, 12, 7); c.fill();
    c.fillStyle = '#F7A8C4'; circle(c, lx + 2, ly - 3, 4.5); c.fill(); c.fillStyle = '#FFE08A'; circle(c, lx + 2, ly - 3, 1.8); c.fill();
  }

  // Road: dark edge, earth, lighter centre, pebbles. It runs on into both courtyards.
  c.lineCap = 'round'; c.lineJoin = 'round';
  roadPath(c); c.strokeStyle = '#7A5630'; c.lineWidth = 84; c.stroke();
  roadPath(c); c.strokeStyle = '#D3A968'; c.lineWidth = 74; c.stroke();
  roadPath(c); c.strokeStyle = '#E2BE82'; c.lineWidth = 44; c.stroke();
  for (let i = 0; i < ROAD.pts.length; i += 2) {
    const p = ROAD.pts[i];
    c.fillStyle = i % 4 ? 'rgba(150,110,60,0.5)' : 'rgba(240,220,170,0.6)';
    ell(c, p.x + (r() - 0.5) * 50, p.y + (r() - 0.5) * 16, 4 + r() * 4, 2.5 + r() * 2); c.fill();
  }

  // Plots: a ring of stones around bare earth.
  for (const p of [0, 1] as PlayerId[]) for (let i = 0; i < 8; i++) {
    const q = plotPos(p, i);
    c.fillStyle = 'rgba(90,60,30,0.25)'; ell(c, q.x, q.y + 4, PLOT_R + 6, PLOT_R * 0.62 + 4); c.fill();
    ell(c, q.x, q.y, PLOT_R, PLOT_R * 0.62); c.fillStyle = '#A9804C'; c.fill(); c.strokeStyle = '#7A5630'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#B98F58'; ell(c, q.x - 6, q.y - 4, PLOT_R * 0.6, PLOT_R * 0.3); c.fill();
  }

  // Props between the forts.
  shrine(c, 610, 880);
  shrine(c, 150, 760);
  for (const [x, y, s] of [[420, 1010, 16], [120, 1150, 20], [770, 620, 18], [300, 640, 14], [560, 1180, 15], [800, 840, 22]]) rock(c, x, y, s);
  for (let i = 0; i < 70; i++) {
    const x = 40 + r() * (WORLD_W - 80), y = WALL_Y[1] + 60 + r() * (WALL_Y[0] - WALL_Y[1] - 120);
    if (distToRoad(x, y) < 60) continue;
    c.fillStyle = ['#F7D154', '#F58CA8', '#FFFFFF'][i % 3]; circle(c, x, y, 3); c.fill();
    c.fillStyle = '#E38A1E'; circle(c, x, y, 1.2); c.fill();
  }

  // Trees: thick along the sides, loose clumps in the middle, never on the road.
  const trees: [number, number, number][] = [];
  for (let i = 0; i < 520; i++) {
    const edge = r() < 0.62;
    const x = edge ? (r() < 0.5 ? r() * 150 : WORLD_W - r() * 150) : r() * WORLD_W;
    const y = WALL_Y[1] + 62 + r() * (WALL_Y[0] - WALL_Y[1] - 150);
    if (distToRoad(x, y) < 78) continue;
    if (Math.hypot((x - 710) / 105, (y - 998) / 66) < 1) continue;
    if (Math.hypot(x - 610, y - 860) < 60 || Math.hypot(x - 150, y - 740) < 60) continue;
    if (!edge && r() < 0.55) continue;
    trees.push([x, y, 15 + r() * 11]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  trees.forEach(([x, y, s], i) => tree(c, x, y, s, i));

  fortWalls(c, 1);
  fortWalls(c, 0);
  return cv;
}

// ---------------------------------------------------------------- gate

export function drawGate(c: Ctx, p: PlayerId, hpFrac: number, shake: number, clock: number): void {
  const y = WALL_Y[p], t = TEAM[p];
  c.save();
  c.translate(GATE_X + shake, y);
  // Arch.
  rr(c, -46, -40, 92, 74, 10); fillStroke(c, '#E6D3B0');
  c.beginPath(); c.moveTo(-30, 34); c.lineTo(-30, -6); c.quadraticCurveTo(0, -44, 30, -6); c.lineTo(30, 34); c.closePath(); fillStroke(c, hpFrac > 0 ? '#7A4E2A' : '#2A1A10');
  if (hpFrac > 0) {
    c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -24); c.lineTo(0, 34); c.stroke();
    c.fillStyle = '#E0A22A'; for (const [bx, by] of [[-16, 0], [-16, 18], [16, 0], [16, 18]]) { circle(c, bx, by, 2.5); c.fill(); }
    c.strokeStyle = 'rgba(30,15,5,0.8)'; c.lineWidth = 2.5;
    if (hpFrac < 0.66) { c.beginPath(); c.moveTo(-22, -8); c.lineTo(-12, 8); c.lineTo(-20, 24); c.stroke(); }
    if (hpFrac < 0.33) { c.beginPath(); c.moveTo(20, -12); c.lineTo(8, 4); c.lineTo(18, 16); c.lineTo(10, 30); c.stroke(); }
  }
  // Banner over the arch.
  rr(c, -24, -58, 48, 20, 4); fillStroke(c, t.main);
  c.fillStyle = t.light;
  if (p === 0) { circle(c, 0, -48, 5); c.fill(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.fillRect(Math.cos(a) * 8 - 1, -48 + Math.sin(a) * 8 - 1, 2, 2); } }
  else { circle(c, 0, -48, 6); c.fill(); c.fillStyle = t.main; circle(c, 3, -50, 5); c.fill(); }
  // Flags on the two gate towers.
  for (const fx of [-62, 62]) {
    c.strokeStyle = INK; c.lineWidth = 2.5; c.beginPath(); c.moveTo(fx, -94); c.lineTo(fx, -126); c.stroke();
    c.beginPath(); c.moveTo(fx, -126); c.lineTo(fx + 20 + Math.sin(clock * 4 + fx) * 3, -120); c.lineTo(fx, -112); c.closePath(); fillStroke(c, t.main, 1.5);
  }
  c.restore();
}

// ---------------------------------------------------------------- icons (used in the build ring and on buildings)

export function drawIcon(c: Ctx, kind: BuildingType | 'upgrade' | 'sell' | 'cancel', x: number, y: number, s: number): void {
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
  } else if (kind === 'gajshala') {
    c.fillStyle = '#B8B3B5'; circle(c, 0, -2, 7.5); c.fill(); ell(c, -8, -3, 4, 6); c.fill(); ell(c, 8, -3, 4, 6); c.fill();
    c.strokeStyle = '#B8B3B5'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 3); c.quadraticCurveTo(0, 10, 4, 10); c.stroke();
    c.strokeStyle = '#FFF8E7'; c.lineWidth = 2; c.beginPath(); c.moveTo(-4, 3); c.lineTo(-6, 8); c.moveTo(4, 3); c.lineTo(7, 6); c.stroke();
  } else if (kind === 'mine') {
    c.fillStyle = '#F2C230'; circle(c, 0, 1, 8); c.fill(); c.strokeStyle = '#B88A12'; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = '#B88A12'; c.font = '700 11px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('₹', 0, 1.5);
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

export function drawBuilding(c: Ctx, type: BuildingType, p: PlayerId, x: number, y: number, level: number, building: number, clock: number): void {
  const t = TEAM[p];
  c.save(); c.translate(x, y);
  if (building > 0) c.globalAlpha = 0.55;
  c.fillStyle = 'rgba(50,30,15,0.28)'; ell(c, 3, 10, 44, 16); c.fill();
  const wall = '#E9D9B8', wallDark = '#C7B08A';
  if (type === 'barracks') {
    rr(c, -34, -26, 68, 40, 4); fillStroke(c, wall);
    c.fillStyle = wallDark; c.fillRect(-30, 2, 60, 4);
    c.beginPath(); c.moveTo(-42, -24); c.lineTo(0, -62); c.lineTo(42, -24); c.closePath(); fillStroke(c, t.main);
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-26, -30); c.lineTo(0, -54); c.lineTo(-6, -30); c.closePath(); c.fill();
    c.fillStyle = INK; rr(c, -8, -10, 16, 24, 7); c.fill();
    circle(c, 0, -34, 11); fillStroke(c, t.dark, 2); drawIcon(c, 'barracks', 0, -34, 0.8);
  } else if (type === 'archery') {
    rr(c, -24, -40, 48, 54, 8); fillStroke(c, wall);
    c.fillStyle = wallDark; c.fillRect(-20, -8, 40, 4); c.fillRect(-20, 4, 40, 4);
    ell(c, 0, -40, 28, 10); fillStroke(c, '#F4E8CE');
    c.beginPath(); c.moveTo(-26, -42); c.lineTo(0, -78); c.lineTo(26, -42); c.closePath(); fillStroke(c, t.main);
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-16, -46); c.lineTo(0, -70); c.lineTo(-3, -46); c.closePath(); c.fill();
    circle(c, 0, -20, 11); fillStroke(c, '#FFFFFF', 2); c.fillStyle = '#D8362B'; circle(c, 0, -20, 7); c.fill(); c.fillStyle = '#FFFFFF'; circle(c, 0, -20, 3.5); c.fill();
    c.fillStyle = INK; rr(c, -6, -2, 12, 16, 6); c.fill();
  } else if (type === 'stable') {
    rr(c, -42, -20, 84, 34, 4); fillStroke(c, wall);
    for (const sx of [-28, 0, 28]) { c.fillStyle = INK; rr(c, sx - 9, -12, 18, 26, 8); c.fill(); }
    c.beginPath(); c.moveTo(-48, -18); c.lineTo(-36, -44); c.lineTo(36, -44); c.lineTo(48, -18); c.closePath(); fillStroke(c, t.main);
    c.fillStyle = t.light; c.fillRect(-32, -40, 64, 5);
    circle(c, 0, -31, 10); fillStroke(c, t.dark, 2); drawIcon(c, 'stable', 0, -31, 0.75);
  } else if (type === 'ashram') {
    rr(c, -34, -8, 68, 22, 4); fillStroke(c, wall);
    rr(c, -26, -24, 52, 18, 4); fillStroke(c, '#F4E8CE');
    c.beginPath(); c.moveTo(-22, -24); c.quadraticCurveTo(-20, -66, 0, -76); c.quadraticCurveTo(20, -66, 22, -24); c.closePath(); fillStroke(c, t.main);
    c.fillStyle = t.light; c.beginPath(); c.ellipse(-9, -48, 4, 14, 0.25, 0, Math.PI * 2); c.fill();
    const glow = 0.5 + 0.5 * Math.sin(clock * 3 + x);
    c.fillStyle = `rgba(255,226,122,${0.35 + glow * 0.35})`; circle(c, 0, -84, 10 + glow * 2); c.fill();
    c.fillStyle = '#FFE27A'; circle(c, 0, -84, 5); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = INK; rr(c, -6, -6, 12, 20, 6); c.fill();
  } else if (type === 'gajshala') {
    rr(c, -40, -34, 80, 48, 6); fillStroke(c, wall);
    c.fillStyle = INK; c.beginPath(); c.moveTo(-20, 14); c.lineTo(-20, -8); c.quadraticCurveTo(0, -32, 20, -8); c.lineTo(20, 14); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(-46, -32); c.quadraticCurveTo(0, -78, 46, -32); c.closePath(); fillStroke(c, t.main);
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-30, -36); c.quadraticCurveTo(-10, -58, 0, -60); c.quadraticCurveTo(-12, -48, -16, -36); c.closePath(); c.fill();
    c.strokeStyle = '#FFF8E7'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-24, -10); c.quadraticCurveTo(-34, 0, -28, 10); c.moveTo(24, -10); c.quadraticCurveTo(34, 0, 28, 10); c.stroke();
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

// ---------------------------------------------------------------- soldiers

/** Draws a soldier with feet at (0,0), facing right. The caller flips and scales. */
export function drawSoldier(c: Ctx, type: UnitType, p: PlayerId, walk: number, id: number): void {
  const t = TEAM[p];
  const leg = walk ? Math.sin(walk * 12 + id) * 4 : 0;
  c.lineCap = 'round'; c.lineJoin = 'round';
  const body = (fill: string, x: number, y: number, w: number, h: number, r: number) => { rr(c, x, y, w, h, r); c.fillStyle = fill; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke(); };
  const head = (hx: number, hy: number, hr: number, cap: string) => {
    circle(c, hx, hy, hr); c.fillStyle = SKIN; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke();
    c.beginPath(); c.arc(hx, hy - 1.5, hr, Math.PI, 0); c.closePath(); c.fillStyle = cap; c.fill(); c.stroke();
  };
  if (type === 'sainik') {
    c.strokeStyle = INK; c.lineWidth = 5.5; c.beginPath(); c.moveTo(-3, -14); c.lineTo(-3 - leg, 0); c.moveTo(3, -14); c.lineTo(3 + leg, 0); c.stroke();
    body(t.main, -9, -34, 18, 22, 6); head(0, -40, 7, t.dark);
    c.strokeStyle = INK; c.lineWidth = 4.5; c.beginPath(); c.moveTo(8, -6); c.lineTo(22, -48); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(8, -6); c.lineTo(22, -48); c.stroke();
    c.beginPath(); c.moveTo(23, -52); c.lineTo(18, -41); c.lineTo(27, -43); c.closePath(); fillStroke(c, '#E9E4D8', 1.5);
    circle(c, 9, -24, 9); fillStroke(c, t.light, 1.6); c.fillStyle = t.dark; circle(c, 9, -24, 3); c.fill();
  } else if (type === 'dhanvi') {
    c.strokeStyle = INK; c.lineWidth = 5.5; c.beginPath(); c.moveTo(-3, -14); c.lineTo(-3 - leg, 0); c.moveTo(3, -14); c.lineTo(3 + leg, 0); c.stroke();
    body(t.light, -8, -34, 16, 22, 6); c.fillStyle = t.main; c.fillRect(-7, -23, 14, 5);
    head(0, -40, 7, t.main);
    c.strokeStyle = INK; c.lineWidth = 4.5; c.beginPath(); c.arc(8, -26, 17, -1.3, 1.3); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.5; c.beginPath(); c.arc(8, -26, 17, -1.3, 1.3); c.stroke();
    c.strokeStyle = '#F5EFE0'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(12.5, -42.4); c.lineTo(12.5, -9.6); c.stroke();
  } else if (type === 'ashva') {
    c.strokeStyle = INK; c.lineWidth = 6; c.beginPath(); c.moveTo(-14, -22); c.lineTo(-18 - leg * 1.5, 0); c.moveTo(-6, -22); c.lineTo(-4 + leg * 1.5, 0); c.moveTo(10, -22); c.lineTo(8 - leg * 1.5, 0); c.moveTo(16, -22); c.lineTo(22 + leg * 1.5, 0); c.stroke();
    c.strokeStyle = '#8A5632'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(-14, -22); c.lineTo(-18 - leg * 1.5, 0); c.moveTo(-6, -22); c.lineTo(-4 + leg * 1.5, 0); c.moveTo(10, -22); c.lineTo(8 - leg * 1.5, 0); c.moveTo(16, -22); c.lineTo(22 + leg * 1.5, 0); c.stroke();
    ell(c, 0, -28, 24, 12); fillStroke(c, '#A66B3E', 1.6);
    c.beginPath(); c.moveTo(14, -34); c.lineTo(28, -56); c.lineTo(38, -50); c.lineTo(34, -42); c.lineTo(22, -24); c.closePath(); fillStroke(c, '#A66B3E', 1.6);
    c.strokeStyle = '#4A2C16'; c.lineWidth = 4; c.beginPath(); c.moveTo(16, -40); c.lineTo(26, -56); c.moveTo(-23, -30); c.quadraticCurveTo(-34, -26, -32, -12); c.stroke();
    body(t.main, -11, -41, 18, 12, 3); body(t.main, -8, -59, 14, 21, 5); head(-1, -64, 6, t.dark);
    c.strokeStyle = INK; c.lineWidth = 4.5; c.beginPath(); c.moveTo(6, -50); c.quadraticCurveTo(22, -62, 24, -74); c.stroke();
    c.strokeStyle = '#E9E4D8'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(6, -50); c.quadraticCurveTo(22, -62, 24, -74); c.stroke();
  } else if (type === 'tapasvi') {
    c.fillStyle = 'rgba(255,226,122,0.4)'; circle(c, 0, -46, 14); c.fill();
    c.beginPath(); c.moveTo(-12, 0); c.lineTo(-7, -36); c.lineTo(7, -36); c.lineTo(12, 0); c.closePath(); fillStroke(c, t.main, 1.6);
    c.fillStyle = t.light; c.beginPath(); c.moveTo(-6, -35); c.lineTo(6, -35); c.lineTo(-4, -12); c.closePath(); c.fill();
    circle(c, 0, -42, 7); c.fillStyle = SKIN; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = '#F4F4F4'; c.beginPath(); c.moveTo(-5.5, -40); c.lineTo(5.5, -40); c.lineTo(0, -26); c.closePath(); c.fill(); c.stroke();
    circle(c, 0, -50, 4); fillStroke(c, '#5B4636', 1.4);
    c.strokeStyle = INK; c.lineWidth = 4.5; c.beginPath(); c.moveTo(14, 0); c.lineTo(14, -52); c.stroke();
    c.strokeStyle = '#8A5A2B'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(14, 0); c.lineTo(14, -52); c.stroke();
    circle(c, 14, -57, 5.5); fillStroke(c, '#FFE27A', 1.5);
  } else {
    for (const [lx, sw] of [[-26, -0.5], [-8, 0.5], [10, -0.5]] as [number, number][]) { rr(c, lx, -24, 11, 24 + leg * sw, 3); fillStroke(c, '#8F8A8C', 1.6); }
    rr(c, -34, -60, 62, 42, 18); fillStroke(c, '#ACA7A9', 1.6);
    circle(c, 30, -48, 18); fillStroke(c, '#ACA7A9', 1.6);
    c.strokeStyle = INK; c.lineWidth = 12; c.beginPath(); c.moveTo(42, -42); c.quadraticCurveTo(52, -24, 44, -10); c.stroke();
    c.strokeStyle = '#ACA7A9'; c.lineWidth = 9; c.beginPath(); c.moveTo(42, -42); c.quadraticCurveTo(52, -24, 44, -10); c.stroke();
    c.strokeStyle = INK; c.lineWidth = 6; c.beginPath(); c.moveTo(38, -36); c.quadraticCurveTo(50, -32, 56, -40); c.stroke();
    c.strokeStyle = '#FFF8E7'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(38, -36); c.quadraticCurveTo(50, -32, 56, -40); c.stroke();
    c.beginPath(); c.ellipse(20, -52, 9, 13, 0.3, 0, Math.PI * 2); fillStroke(c, '#8F8A8C', 1.6);
    c.fillStyle = INK; circle(c, 36, -52, 2.2); c.fill();
    body(t.main, -24, -63, 40, 22, 4); c.fillStyle = t.light; c.fillRect(-23, -45, 38, 3.5);
    body(t.dark, -16, -79, 24, 18, 4);
    c.beginPath(); c.moveTo(-18, -79); c.lineTo(-4, -91); c.lineTo(10, -79); c.closePath(); fillStroke(c, t.light, 1.6);
  }
}

export const SOLDIER_H: Record<UnitType, number> = { sainik: 52, dhanvi: 50, ashva: 78, tapasvi: 62, gaja: 92 };
export const SOLDIER_W: Record<UnitType, number> = { sainik: 22, dhanvi: 22, ashva: 36, tapasvi: 22, gaja: 46 };
