// The battlefield's geometry: where the road runs and where the forts and plots sit on screen.
// The sim only knows "distance along the road"; this file turns that into x,y.
// A new map is a new set of numbers here, nothing else.

import { RULES } from '../sim/data';
import { PlayerId } from '../sim/sim';

export const WORLD_W = 900;
export const WORLD_H = 1700;

/** y of each fort's wall line. Player 0 is at the bottom of the map, player 1 at the top. */
export const WALL_Y: [number, number] = [1300, 400];
export const GATE_X = 450;

// Road control points, from player 0's gate up to player 1's gate.
const CONTROL: [number, number][] = [
  [450, 1300], [450, 1215], [340, 1120], [255, 985], [330, 850],
  [520, 790], [645, 690], [600, 565], [480, 490], [450, 400],
];

export interface Pt { x: number; y: number }

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

function buildRoad(): { pts: Pt[]; len: number[]; total: number } {
  const pts: Pt[] = [];
  const c = CONTROL;
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(c.length - 1, i + 2)];
    for (let k = 0; k < 16; k++) {
      const t = k / 16;
      pts.push({ x: catmull(p0[0], p1[0], p2[0], p3[0], t), y: catmull(p0[1], p1[1], p2[1], p3[1], t) });
    }
  }
  pts.push({ x: c[c.length - 1][0], y: c[c.length - 1][1] });
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, len, total: len[len.length - 1] };
}

export const ROAD = buildRoad();

/** Screen point and travel direction for a road position (0..RULES.roadLength). */
export function roadPoint(s: number): { x: number; y: number; tx: number; ty: number } {
  const d = Math.max(0, Math.min(1, s / RULES.roadLength)) * ROAD.total;
  let lo = 0, hi = ROAD.len.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ROAD.len[mid] <= d) lo = mid; else hi = mid; }
  const a = ROAD.pts[lo], b = ROAD.pts[hi];
  const seg = ROAD.len[hi] - ROAD.len[lo] || 1;
  const t = (d - ROAD.len[lo]) / seg;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / seg, ty: (b.y - a.y) / seg };
}

/** The road position closest to a point on the map, and how far away the road is. */
export function nearestRoad(x: number, y: number): { s: number; dist: number } {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < ROAD.pts.length; i++) {
    const d = Math.hypot(ROAD.pts[i].x - x, ROAD.pts[i].y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return { s: (ROAD.len[best] / ROAD.total) * RULES.roadLength, dist: bestD };
}

export function distToRoad(x: number, y: number): number { return nearestRoad(x, y).dist; }

/** Road length on screen for a length in road units. */
export function roadScale(len: number): number { return (len / RULES.roadLength) * ROAD.total; }

const PLOT_XS = [170, 355, 545, 730];
const PLOT_YS = [1420, 1560];

/** Where a player's plot sits on the map. The two forts mirror each other. */
export function plotPos(p: PlayerId, plot: number): Pt {
  const x = PLOT_XS[plot % 4], y = PLOT_YS[Math.floor(plot / 4)];
  return p === 0 ? { x, y } : { x: WORLD_W - x, y: WORLD_H - y };
}

export const PLOT_R = 46;
