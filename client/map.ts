// The battlefield's geometry: where each lane runs and where the forts, plots and tower slots sit
// on screen. The sim only knows "lane and distance along it"; this file turns that into x,y.
// A new map is a new entry in MAP_ART (and its lane lengths in sim/data.ts), nothing else.

import { MapId } from '../sim/data';
import { PlayerId } from '../sim/sim';

export const WORLD_W = 900;
export const WORLD_H = 1700;

/** y of each fort's wall line. Player 0 is at the bottom of the map, player 1 at the top. */
export const WALL_Y: [number, number] = [1300, 400];
export const GATE_X = 450;

export interface Pt { x: number; y: number }
export interface Road { pts: Pt[]; len: number[]; total: number }
export interface Bridge { x: number; y: number; angle: number; over: number; under: number }

interface MapArt { lanes: [number, number][][]; pond: [number, number] | null; shrines: [number, number][] }

// Control points for every lane, from player 0's gate (bottom) up to player 1's gate (top).
const MAP_ART: Record<MapId, MapArt> = {
  rajpath: {
    lanes: [[[450, 1300], [450, 1215], [340, 1120], [255, 985], [330, 850], [520, 790], [645, 690], [600, 565], [480, 490], [450, 400]]],
    pond: [710, 1000], shrines: [[610, 880], [150, 760]],
  },
  doraha: {
    lanes: [
      [[450, 1300], [405, 1215], [250, 1130], [175, 990], [190, 850], [270, 710], [380, 570], [440, 480], [450, 400]],
      [[450, 1300], [495, 1215], [650, 1130], [725, 990], [710, 850], [630, 710], [520, 570], [460, 480], [450, 400]],
    ],
    pond: [450, 870], shrines: [[450, 1060], [450, 665]],
  },
  setu: {
    lanes: [
      [[450, 1300], [410, 1215], [250, 1125], [195, 985], [320, 885], [580, 815], [705, 705], [690, 575], [525, 480], [450, 400]],
      [[450, 1300], [490, 1215], [650, 1125], [705, 985], [580, 885], [320, 815], [195, 705], [210, 575], [375, 480], [450, 400]],
    ],
    pond: [450, 1050], shrines: [[450, 650], [140, 860]],
  },
};

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

function buildRoad(c: [number, number][]): Road {
  const pts: Pt[] = [];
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

/** Where two lanes cross away from the gates: one goes over on a bridge, the other passes under. */
function findBridge(roads: Road[]): Bridge | null {
  if (roads.length < 2) return null;
  const a = roads[1], b = roads[0];
  let best: Bridge | null = null, bestD = 14;
  for (let i = 8; i < a.pts.length - 8; i++) {
    if (a.pts[i].y > WALL_Y[0] - 180 || a.pts[i].y < WALL_Y[1] + 180) continue;
    for (let j = 8; j < b.pts.length - 8; j++) {
      const d = Math.hypot(a.pts[i].x - b.pts[j].x, a.pts[i].y - b.pts[j].y);
      if (d < bestD) { bestD = d; best = { x: a.pts[i].x, y: a.pts[i].y, angle: Math.atan2(a.pts[i + 1].y - a.pts[i - 1].y, a.pts[i + 1].x - a.pts[i - 1].x), over: 1, under: 0 }; }
    }
  }
  return best;
}

// ---- the map currently being played

export let mapId: MapId = 'rajpath';
export let ROADS: Road[] = MAP_ART.rajpath.lanes.map(buildRoad);
export let LANE_LEN: number[] = [1000];
export let BRIDGE: Bridge | null = null;
export let POND: [number, number] | null = MAP_ART.rajpath.pond;
export let SHRINES: [number, number][] = MAP_ART.rajpath.shrines;

/** Switch the geometry to another map. `laneLengths` are the sim's lane lengths for that map. */
export function setMap(id: MapId, laneLengths: number[]): void {
  mapId = id;
  ROADS = MAP_ART[id].lanes.map(buildRoad);
  LANE_LEN = laneLengths;
  BRIDGE = findBridge(ROADS);
  POND = MAP_ART[id].pond;
  SHRINES = MAP_ART[id].shrines;
}

/** Screen point and travel direction for a position on a lane. */
export function roadPoint(lane: number, s: number): { x: number; y: number; tx: number; ty: number } {
  const road = ROADS[lane] ?? ROADS[0];
  const d = Math.max(0, Math.min(1, s / (LANE_LEN[lane] ?? LANE_LEN[0]))) * road.total;
  let lo = 0, hi = road.len.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (road.len[mid] <= d) lo = mid; else hi = mid; }
  const a = road.pts[lo], b = road.pts[hi];
  const seg = road.len[hi] - road.len[lo] || 1;
  const t = (d - road.len[lo]) / seg;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / seg, ty: (b.y - a.y) / seg };
}

/** The lane and position closest to a point on the map, and how far away that road is. */
export function nearestRoad(x: number, y: number): { lane: number; s: number; dist: number } {
  let lane = 0, best = 0, bestD = Infinity;
  ROADS.forEach((road, l) => {
    for (let i = 0; i < road.pts.length; i++) {
      const d = Math.hypot(road.pts[i].x - x, road.pts[i].y - y);
      if (d < bestD) { bestD = d; best = i; lane = l; }
    }
  });
  return { lane, s: (ROADS[lane].len[best] / ROADS[lane].total) * LANE_LEN[lane], dist: bestD };
}

export function distToRoad(x: number, y: number): number { return nearestRoad(x, y).dist; }

/** On-screen length of a distance measured in a lane's own units. */
export function roadScale(len: number, lane = 0): number { return (len / LANE_LEN[lane]) * ROADS[lane].total; }

const PLOT_XS = [170, 355, 545, 730];
const PLOT_YS = [1420, 1560];

/** Where a player's plot sits on the map. The two forts mirror each other. */
export function plotPos(p: PlayerId, plot: number): Pt {
  const x = PLOT_XS[plot % 4], y = PLOT_YS[Math.floor(plot / 4)];
  return p === 0 ? { x, y } : { x: WORLD_W - x, y: WORLD_H - y };
}
export const PLOT_R = 38;

const TOWER_XS = [135, 300, 600, 765];
/** Where a player's defence tower slot sits: on the wall, two each side of the gate. */
export function towerPos(p: PlayerId, slot: number): Pt {
  return p === 0 ? { x: TOWER_XS[slot], y: WALL_Y[0] - 4 } : { x: WORLD_W - TOWER_XS[slot], y: WALL_Y[1] - 4 };
}
export const LANE_COLORS = ['#F2C230', '#E66FA8'];
