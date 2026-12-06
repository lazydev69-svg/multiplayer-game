// Map geometry. The rules need real positions now: archers and towers hit whatever is inside
// their radius, whichever road it is on, so the sim owns the roads and the client only draws them.
//
// Everything is written from player 0's side (fort at the bottom). Player 1 sees the same map
// turned half a circle: their route r is the mirror image of player 0's route r. That makes the
// two sides exactly equal by construction.

export type MapId = 'rajpath' | 'doraha' | 'sangam' | 'setu';

export const WORLD_W = 900;
export const WORLD_H = 1700;
export const WALL_Y = 1300;                 // player 0's wall; player 1's is the mirror
export const CENTRE: Pt = { x: WORLD_W / 2, y: WORLD_H / 2 };

export interface Pt { x: number; y: number }
export interface Route {
  pts: Pt[];              // fine polyline from my gate to the enemy gate
  len: number[];          // distance along the route at each point
  total: number;
  bridges: [number, number][];   // stretches (by distance) that run over a bridge, above the ground
  gate: number;           // which of my gates it leaves from
}
export interface MapDef {
  name: string;
  blurb: string;
  gates: number[];        // x of each gate in my wall
  routes: Route[];
  towerSlots: Pt[];       // where I can build towers: on the wall and out in the field
  plots: PlotDef[];       // building plots inside my fort, front row first. Every map has its own layout
  pond: Pt | null;
  shrines: Pt[];
}

/** A building plot. Front plots sit by the wall and only take troop buildings; back plots take anything. */
export interface PlotDef { x: number; y: number; front: boolean; route: number }
const FRONT_Y = 1420, BACK_Y = 1560;
/** Lay out a fort: x of each front plot, x of each back plot, and which road each plot feeds by default. */
function fort(front: number[], back: number[], routeOf: (x: number) => number): PlotDef[] {
  return [...front.map(x => ({ x, y: FRONT_Y, front: true, route: routeOf(x) })), ...back.map(x => ({ x, y: BACK_Y, front: false, route: routeOf(x) }))];
}
const oneRoad = () => 0;
const bySide = (x: number) => (x < WORLD_W / 2 ? 0 : 1);

export const mirror = (p: Pt): Pt => ({ x: WORLD_W - p.x, y: WORLD_H - p.y });

type Raw = [number, number][];
const mirrorRaw = (c: Raw): Raw => c.map(([x, y]) => [WORLD_W - x, WORLD_H - y] as [number, number]);
/** A road through the centre that looks the same from both forts: give the near half only. */
const throughCentre = (half: Raw): Raw => [...half, [CENTRE.x, CENTRE.y], ...mirrorRaw(half).reverse()];
/** The same road as seen from the other fort: the partner of a road that is not symmetric by itself. */
const partner = (c: Raw): Raw => mirrorRaw(c).reverse();

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

function build(c: Raw, gate: number, bridgeAtCentre = 0): Route {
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
  const total = len[len.length - 1];
  return { pts, len, total, gate, bridges: bridgeAtCentre ? [[total / 2 - bridgeAtCentre, total / 2 + bridgeAtCentre]] : [] };
}

const leftRoad: Raw = [[300, 1300], [300, 1215], [205, 1105], [160, 950], [160, 750], [205, 595], [300, 485], [300, 400]];
const leftLoop: Raw = [[450, 1300], [450, 1205], [300, 1075], [235, 850], [300, 625], [450, 495], [450, 400]];

export const MAPS: Record<MapId, MapDef> = {
  // One winding road.
  rajpath: {
    name: 'Rajpath', blurb: 'One winding road', gates: [450],
    routes: [build(throughCentre([[450, 1300], [450, 1215], [340, 1120], [255, 985], [330, 880]]), 0)],
    towerSlots: [{ x: 300, y: 1296 }, { x: 600, y: 1296 }, { x: 440, y: 1085 }, { x: 165, y: 1015 }],
    // A small fort for the first map: two plots by the gate, four behind.
    plots: fort([250, 650], [170, 355, 545, 730], oneRoad),
    pond: { x: 700, y: 1010 }, shrines: [{ x: 620, y: 890 }, { x: 150, y: 760 }],
  },
  // Two gates, two roads that never touch.
  doraha: {
    name: 'Do Raha', blurb: 'Two gates, two separate roads', gates: [300, 600],
    routes: [build(leftRoad, 0), build(partner(leftRoad), 1)],
    towerSlots: [{ x: 450, y: 1296 }, { x: 150, y: 1296 }, { x: 750, y: 1296 }, { x: 300, y: 1040 }, { x: 600, y: 1040 }],
    plots: fort([170, 355, 545, 730], [170, 355, 545, 730], bySide),
    pond: { x: 450, y: 850 }, shrines: [{ x: 450, y: 1090 }, { x: 450, y: 640 }],
  },
  // One gate; the road forks into two branches and joins again.
  sangam: {
    name: 'Sangam', blurb: 'One road forks and rejoins', gates: [450],
    routes: [build(leftLoop, 0), build(partner(leftLoop), 0)],
    towerSlots: [{ x: 300, y: 1296 }, { x: 600, y: 1296 }, { x: 450, y: 1075 }],
    // Four by the wall, three behind: little room for support buildings.
    plots: fort([170, 355, 545, 730], [260, 450, 640], bySide),
    pond: { x: 450, y: 850 }, shrines: [{ x: 120, y: 1050 }, { x: 780, y: 650 }],
  },
  // Two gates; the roads cross in the middle, one on a bridge over the other.
  setu: {
    name: 'Setu', blurb: 'Two roads cross at a bridge', gates: [300, 600],
    routes: [
      build(throughCentre([[300, 1300], [300, 1215], [200, 1110], [185, 985], [300, 895]]), 0, 62),
      build(throughCentre([[600, 1300], [600, 1215], [700, 1110], [715, 985], [600, 895]]), 1),
    ],
    towerSlots: [{ x: 450, y: 1296 }, { x: 150, y: 1296 }, { x: 750, y: 1296 }, { x: 450, y: 985 }],
    // The big fort: four by the wall and six behind.
    plots: fort([170, 355, 545, 730], [90, 234, 378, 522, 666, 810], bySide),
    pond: { x: 450, y: 1120 }, shrines: [{ x: 450, y: 560 }, { x: 110, y: 850 }],
  },
};
export const MAP_ORDER: MapId[] = ['rajpath', 'doraha', 'sangam', 'setu'];

/** Point and heading at distance s along one of player 0's routes. */
export function routePoint(route: Route, s: number): { x: number; y: number; tx: number; ty: number } {
  const d = Math.max(0, Math.min(route.total, s));
  let lo = 0, hi = route.len.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (route.len[mid] <= d) lo = mid; else hi = mid; }
  const a = route.pts[lo], b = route.pts[hi];
  const seg = route.len[hi] - route.len[lo] || 1;
  const t = (d - route.len[lo]) / seg;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / seg, ty: (b.y - a.y) / seg };
}

/** Where a soldier of `owner` stands after walking s along its route r, and which way it faces. */
export function posOf(map: MapDef, owner: 0 | 1, r: number, s: number): { x: number; y: number; tx: number; ty: number } {
  const p = routePoint(map.routes[r], s);
  return owner === 0 ? p : { x: WORLD_W - p.x, y: WORLD_H - p.y, tx: -p.tx, ty: -p.ty };
}

export function onBridge(map: MapDef, r: number, s: number): boolean {
  for (const [a, b] of map.routes[r].bridges) if (s >= a && s <= b) return true;
  return false;
}

/** Where a player's plot sits on the map. */
export function plotAt(map: MapDef, owner: 0 | 1, plot: number): Pt {
  const p = map.plots[plot];
  return owner === 0 ? { x: p.x, y: p.y } : mirror(p);
}
export function slotPos(map: MapDef, owner: 0 | 1, slot: number): Pt {
  return owner === 0 ? map.towerSlots[slot] : mirror(map.towerSlots[slot]);
}
export function gatePos(map: MapDef, owner: 0 | 1, gate: number): Pt {
  const p = { x: map.gates[gate], y: WALL_Y };
  return owner === 0 ? p : mirror(p);
}
