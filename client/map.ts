// Screen-side view of the map being played. The roads themselves live in sim/maps.ts (the rules
// need them); this file adds what only drawing and input care about.

import { MAPS, MapDef, MapId, Pt, Route, WORLD_H, WORLD_W, gatePos, posOf, routePoint, slotPos } from '../sim/maps';
import { HoldPoint, PlayerId, holdPoints } from '../sim/sim';

export { WORLD_W, WORLD_H };
export type { Pt, Route };

/** y of each fort's wall line. Player 0 is at the bottom of the map, player 1 at the top. */
export const WALL_Y: [number, number] = [1300, 400];

export interface BridgeArt { x: number; y: number; angle: number }

// ---- the map currently shown
export let mapId: MapId = 'rajpath';
export let MAP: MapDef = MAPS.rajpath;
export let ROADS: Route[] = MAP.routes;
export let BRIDGES: BridgeArt[] = [];
export let POND: Pt | null = MAP.pond;
export let SHRINES: Pt[] = MAP.shrines;

export function setMap(id: MapId): void {
  mapId = id;
  MAP = MAPS[id];
  ROADS = MAP.routes;
  POND = MAP.pond;
  SHRINES = MAP.shrines;
  BRIDGES = [];
  for (const r of ROADS) for (const [a, b] of r.bridges) {
    const p = routePoint(r, (a + b) / 2);
    BRIDGES.push({ x: p.x, y: p.y, angle: Math.atan2(p.ty, p.tx) });
  }
}

/** x of every gate in a player's wall. */
export function gatesOf(p: PlayerId): number[] { return MAP.gates.map((_, g) => gatePos(MAP, p, g).x); }
export function towerPos(p: PlayerId, slot: number): Pt { return slotPos(MAP, p, slot); }
/** True for tower slots on the wall, false for slots out in the field. */
export function slotOnWall(slot: number): boolean { return MAP.towerSlots[slot].y > 1250; }

/** Distance from a map point to the nearest road. Used to keep scenery off the roads. */
export function distToRoad(x: number, y: number): number {
  let best = Infinity;
  for (const road of ROADS) for (const q of road.pts) {
    best = Math.min(best, Math.hypot(q.x - x, q.y - y), Math.hypot(WORLD_W - q.x - x, WORLD_H - q.y - y));
  }
  return best;
}

const PLOT_XS = [170, 355, 545, 730];
const PLOT_YS = [1420, 1560];
/** Where a player's plot sits on the map. The two forts mirror each other. */
export function plotPos(p: PlayerId, plot: number): Pt {
  const x = PLOT_XS[plot % 4], y = PLOT_YS[Math.floor(plot / 4)];
  return p === 0 ? { x, y } : { x: WORLD_W - x, y: WORLD_H - y };
}
export const PLOT_R = 38;
export const LANE_COLORS = ['#F2C230', '#E66FA8'];

/** A hold post on screen: roads whose posts land on the same spot share one flag. */
export interface HoldPost { x: number; y: number; point: number; kind: HoldPoint['kind']; routes: number[] }
export function holdPosts(p: PlayerId): HoldPost[] {
  const out: HoldPost[] = [];
  MAP.routes.forEach((_, r) => holdPoints(MAP, r).forEach((hp, point) => {
    const at = posOf(MAP, p, r, hp.s);
    const same = out.find(o => o.point === point && Math.hypot(o.x - at.x, o.y - at.y) < 40);
    if (same) same.routes.push(r); else out.push({ x: at.x, y: at.y, point, kind: hp.kind, routes: [r] });
  }));
  return out;
}
