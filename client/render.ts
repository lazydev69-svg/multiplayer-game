// Draws one frame: the map, forts, buildings, soldiers, effects, the build ring and the minimap.
// The renderer reads the game state and never changes it.

import { BUILDINGS, BUILDING_ORDER, RESEARCH, RULES, SPELLS, TOWERS, TOWER_ORDER, UNITS, BuildingType, ResearchId, SpellType, TowerType, UnitType } from '../sim/data';
import { posOf } from '../sim/maps';
import { Building, GameEvent, GameState, PlayerId, Unit, outposts, researchCost, rushCost, sellValue, spawnInterval, suddenDeath, towerReach, towerUpgradeCost, upgradeCost, whyNot } from '../sim/sim';
import { INK, SOLDIER_H, SOLDIER_W, TEAM, drawBridge, drawBuilding, drawGate, drawIcon, drawSoldier, drawTower, paintBackground, rr } from './art';
import { BRIDGES, LANE_COLORS, MAP, PLOT_R, POND, ROADS, WALL_Y, WORLD_H, WORLD_W, gatesOf, holdPosts, plotPos, towerPos } from './map';

type Ctx = CanvasRenderingContext2D;

// A particle is one small moving shape. Almost every effect is a burst of these.
interface Particle { x: number; y: number; vx: number; vy: number; g: number; drag: number; t: number; life: number; size: number; grow: number; color: string; shape: 'dot' | 'spark' | 'plus' | 'flake' | 'chip' | 'ring' | 'star' | 'slash' | 'chevron'; rot: number; spin: number }
// A projectile flies from a to b in an arc and then triggers its impact.
interface Shot { kind: 'arrow' | 'orb' | 'meteor' | 'fire'; x0: number; y0: number; x1: number; y1: number; t: number; life: number; arc: number; r: number; level: number }
// A decal sits on the ground under the soldiers for a while (crater, frost, healing circle).
interface Decal { kind: 'crater' | 'frost' | 'heal' | 'shadow'; x: number; y: number; r: number; t: number; life: number }
interface Corpse { type: UnitType; owner: PlayerId; x: number; y: number; flip: number; t: number }
interface Floater { x: number; y: number; t: number; text: string; color: string; size: number }

export interface RingItem { kind: BuildingType | TowerType | ResearchId | 'upgrade' | 'sell' | 'rush' | 'lane0' | 'lane1'; x: number; y: number; label: string; sub: string; enabled: boolean }
/** The menu that opens on a plot or a tower slot. `range` draws that tower's reach as a circle around `rangeAt`. */
export interface Ring { target: 'plot' | 'tower'; index: number; x: number; y: number; items: RingItem[]; title: string; range?: number; rangeAt?: { x: number; y: number }; wheel?: number }

const SPELL_COLOR: Record<SpellType, string> = { ulka: '#F2552C', amrit: '#3FB86B', hima: '#6CC8F2', vega: '#FFC93C' };
const RING_R = 82;
const ITEM_R = 27;
const SHORT: Record<BuildingType, string> = { barracks: 'Soldier', archery: 'Archer', stable: 'Cavalry', ashram: 'Sage', gajshala: 'Elephant', yantrashala: 'Siege', garudshala: 'Flyer', mine: 'Mine', lohar: 'Smith', yagya: 'Magic', sabha: 'Council' };
const UNIT_K = 0.5;          // soldiers are drawn at half their design size
const ATTACK_ANIM = 0.42;   // seconds a strike animation lasts
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Renderer {
  private bg: HTMLCanvasElement;
  private parts: Particle[] = [];
  private shots: Shot[] = [];
  private decals: Decal[] = [];
  private corpses: Corpse[] = [];
  private floaters: Floater[] = [];
  private prevX = new Map<number, number>();
  private curX = new Map<number, number>();
  private attackAt = new Map<number, number>();
  private hurtAt = new Map<number, number>();
  private plotPop = new Map<string, number>();     // "owner:plot" -> time of last spawn/upgrade
  private towerFired = new Map<string, number>();  // "owner:slot" -> time of last shot
  private gateShake = [0, 0];
  private gateFell: [number, number] = [-1, -1];   // clock time each gate collapsed
  private quake = 0;
  private flash = 0;
  private clock = 0;
  private dt = 0;
  private lastState: GameState | null = null;
  private postTaken = new Map<number, number>();
  private canFilter = typeof (document.createElement('canvas').getContext('2d') as any).filter === 'string';
  me: PlayerId = 0;
  camY = WORLD_H;         // top of the view in map units; clamped every frame
  scale = 1;              // canvas pixels per map unit
  viewH = 600;            // map units visible vertically
  offY = 0;               // extra offset when the whole map fits on screen
  dpr = 1;                // set by the caller: canvas pixels per CSS pixel
  /** The build ring grows on small screens so its buttons stay finger-sized. */
  get ringK(): number { return Math.max(1, Math.min(2, 21 / (ITEM_R * (this.scale / this.dpr)))); }

  constructor(private ctx: Ctx, private canvas: HTMLCanvasElement) {
    this.bg = paintBackground();
  }

  /** Call after map.setMap(): repaints the background for the new map. */
  repaint(): void { this.bg = paintBackground(); }

  reset(): void {
    this.parts = []; this.shots = []; this.decals = []; this.corpses = []; this.floaters = [];
    this.prevX.clear(); this.curX.clear(); this.attackAt.clear(); this.hurtAt.clear(); this.plotPop.clear(); this.towerFired.clear(); this.postTaken.clear();
    this.gateShake = [0, 0]; this.gateFell = [-1, -1]; this.quake = 0; this.flash = 0;
    this.camY = WORLD_H;
  }

  // ---------- camera

  layout(): void {
    this.scale = this.canvas.width / WORLD_W;
    this.viewH = this.canvas.height / this.scale;
    if (this.viewH >= WORLD_H) { this.camY = 0; this.offY = (this.viewH - WORLD_H) / 2; }
    else { this.offY = 0; this.camY = Math.max(0, Math.min(WORLD_H - this.viewH, this.camY)); }
  }
  pan(dyMap: number): void { this.camY += dyMap; this.layout(); }
  centreOn(yMap: number): void { this.camY = yMap - this.viewH / 2; this.layout(); }
  /** Glide the camera toward a map y; call every frame. */
  glideTo(yMap: number, dt: number): void { const want = yMap - this.viewH / 2; this.camY += (want - this.camY) * Math.min(1, dt * 4); this.layout(); }
  toMap(px: number, py: number): { x: number; y: number } { return { x: px / this.scale, y: py / this.scale + this.camY - this.offY }; }

  // ---------- particles

  private emit(n: number, make: (i: number) => Partial<Particle> & { x: number; y: number }): void {
    for (let i = 0; i < n && this.parts.length < 900; i++) {
      this.parts.push({ vx: 0, vy: 0, g: 0, drag: 0, t: 0, life: 0.5, size: 4, grow: 0, color: '#FFF', shape: 'dot', rot: rand(0, 6.28), spin: 0, ...make(i) });
    }
  }
  private dust(x: number, y: number, n: number, color = 'rgba(214,190,150,0.9)', spread = 40): void {
    this.emit(n, () => ({ x: x + rand(-8, 8), y: y + rand(-4, 4), vx: rand(-spread, spread), vy: rand(-spread * 0.8, -6), drag: 2.5, life: rand(0.35, 0.7), size: rand(4, 8), grow: 10, color }));
  }
  private sparks(x: number, y: number, n: number, color: string, speed = 120): void {
    this.emit(n, () => { const a = rand(0, 6.28), v = rand(speed * 0.4, speed); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 3, life: rand(0.15, 0.3), size: rand(5, 9), color, shape: 'spark' as const, rot: a }; });
  }

  // ---------- sim events -> effects

  /** Where to draw a soldier that has walked `at` along its route: on the road, nudged sideways so a group spreads out. */
  private unitPos(u: { id: number; owner: PlayerId; route: number }, at: number): { x: number; y: number; flip: number } {
    const p = posOf(MAP, u.owner, u.route, at);
    const side = ((u.id * 37) % 5 - 2) * 6;
    return { x: p.x - p.ty * side, y: p.y + p.tx * side, flip: Math.abs(p.tx) > 0.25 ? Math.sign(p.tx) : (u.owner === 0 ? 1 : -1) };
  }

  afterStep(s: GameState, events: GameEvent[]): void {
    this.prevX = this.curX;
    this.curX = new Map();
    for (const u of s.units) this.curX.set(u.id, u.s);
    const find = (id: number) => s.units.find(v => v.id === id);
    const at = (id: number): { x: number; y: number; u: Unit } | null => { const u = find(id); if (!u) return null; const q = this.unitPos(u, u.s); return { x: q.x, y: q.y, u }; };

    for (const e of events) {
      if (e.type === 'attack') {
        this.attackAt.set(e.from, this.clock);
        const a = at(e.from), b = at(e.to);
        if (!a || !b) continue;
        if (e.ranged) {
          const orb = a.u.type === 'tapasvi';
          const bolt = a.u.type === 'yantra';
          // The shot leaves when the strike part of the animation plays, not at the wind-up.
          this.shots.push({ kind: orb ? 'orb' : 'arrow', x0: a.x + (b.x > a.x ? 8 : -8), y0: a.y - (orb ? 36 : 18), x1: b.x, y1: b.y - 14, t: -ATTACK_ANIM * 0.35, life: orb ? 0.34 : bolt ? 0.3 : 0.24, arc: orb ? 14 : bolt ? 10 : 26, r: UNITS[a.u.type].splash, level: a.u.level });
        } else {
          const mx = (a.x * 0.3 + b.x * 0.7), my = (a.y * 0.3 + b.y * 0.7) - 16;
          this.sparks(mx, my, a.u.type === 'gaja' ? 7 : 4, '#FFFFFF', a.u.type === 'gaja' ? 170 : 110);
          const big = a.u.type === 'gaja' || a.u.type === 'ashva';
          this.emit(1, () => ({ x: b.x, y: b.y - 14, life: 0.22, size: big ? 26 : 17, color: '#FFFFFF', shape: 'slash' as const, rot: Math.atan2(b.y - a.y, b.x - a.x) + rand(-0.5, 0.5), t: -ATTACK_ANIM * 0.3 }));
          this.emit(big ? 3 : 1, () => ({ x: b.x + rand(-6, 6), y: b.y - rand(8, 22), vx: rand(-90, 90), vy: rand(-150, -60), g: 500, life: rand(0.3, 0.5), size: rand(3, 5), color: '#FFE9B0', shape: 'star' as const, spin: 10, t: -ATTACK_ANIM * 0.3 }));
          if (a.u.type === 'gaja') { this.dust(b.x, b.y, 5); this.quake = Math.max(this.quake, 0.08); }
        }
      } else if (e.type === 'hurt') {
        this.hurtAt.set(e.id, this.clock);
        const a = at(e.id);
        if (a && (e.bySpell || e.amount >= 30)) this.floaters.push({ x: a.x + rand(-8, 8), y: a.y - SOLDIER_H[a.u.type] * UNIT_K - 6, t: 0, text: String(Math.round(e.amount)), color: e.bySpell ? '#FFB05A' : '#FFFFFF', size: e.bySpell ? 15 : 12 });
      } else if (e.type === 'gateHit') {
        this.attackAt.set(e.from, this.clock);
        const victim = (1 - e.owner) as PlayerId;
        this.gateShake[victim] = 0.25;
        const hitter = at(e.from);
        const gx = (hitter ? hitter.x : gatesOf(victim)[0]) + rand(-24, 24), gy = WALL_Y[victim] + rand(-6, 22);
        this.sparks(gx, gy, 5, '#FFE9B0', 130);
        this.emit(4, () => ({ x: gx, y: gy, vx: rand(-70, 70), vy: rand(-140, -50), g: 420, life: rand(0.4, 0.7), size: rand(3, 6), color: '#8A5A2B', shape: 'chip' as const, spin: rand(-12, 12) }));
      } else if (e.type === 'gateShot') {
        const b = at(e.to);
        const gxs = gatesOf(e.owner);
        const gate = b ? gxs.reduce((best, g) => (Math.abs(g - b.x) < Math.abs(best - b.x) ? g : best), gxs[0]) : gxs[0];
        if (b) this.shots.push({ kind: 'arrow', x0: gate + (e.to % 2 ? 50 : -50), y0: WALL_Y[e.owner] - 44, x1: b.x, y1: b.y - 14, t: 0, life: 0.26, arc: 30, r: 0, level: 1 });
      } else if (e.type === 'towerShot') {
        this.towerFired.set(`${e.owner}:${e.slot}`, this.clock);
        const b = at(e.to), o = towerPos(e.owner, e.slot);
        if (b) this.shots.push(e.tower === 'agni'
          ? { kind: 'fire', x0: o.x, y0: o.y - 96, x1: b.x, y1: b.y - 8, t: 0, life: 0.36, arc: 46, r: TOWERS.agni.splash, level: 1 }
          : { kind: 'arrow', x0: o.x, y0: o.y - 80, x1: b.x, y1: b.y - 14, t: 0, life: 0.24, arc: 30, r: 0, level: 1 });
      } else if (e.type === 'towerBuilt' || e.type === 'towerUpgraded') {
        const o = towerPos(e.owner, e.slot);
        this.dust(o.x, o.y, 12, 'rgba(240,225,190,0.95)', 80);
        this.emit(10, i => { const a = (i / 10) * 6.28; return { x: o.x, y: o.y - 50, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80 - 30, drag: 2, life: 0.7, size: rand(5, 8), color: '#FFD23F', shape: 'star' as const, spin: 8 }; });
      } else if (e.type === 'death') {
        const q = this.unitPos(e, e.s);
        this.corpses.push({ type: e.unit, owner: e.owner, x: q.x, y: q.y, flip: q.flip, t: 0 });
        this.dust(q.x, q.y - 4, e.unit === 'gaja' ? 12 : 6);
        if (e.unit === 'gaja') this.quake = Math.max(this.quake, 0.15);
        if (e.owner !== this.me) {
          const gain = Math.round(UNITS[e.unit].value * RULES.bounty);
          this.floaters.push({ x: q.x, y: q.y - 34, t: 0, text: `+${gain}`, color: '#FFD23F', size: 13 });
          this.emit(1, () => ({ x: q.x, y: q.y - 26, vx: rand(-20, 20), vy: -120, g: 300, life: 0.6, size: 6, color: '#FFD23F', shape: 'star' as const, spin: 8 }));
        }
      } else if (e.type === 'spawn') {
        this.plotPop.set(`${e.owner}:${e.plot}`, this.clock);
        const born = at(e.id);
        const g = born ?? { x: gatesOf(e.owner)[0], y: WALL_Y[e.owner] };
        this.dust(g.x, g.y, e.rushed ? 12 : 4, 'rgba(230,210,170,0.8)', 30);
      } else if (e.type === 'built') {
        const q = plotPos(e.owner, e.plot);
        this.plotPop.set(`${e.owner}:${e.plot}`, this.clock);
        this.dust(q.x, q.y, 16, 'rgba(240,225,190,0.95)', 90);
        this.emit(8, () => ({ x: q.x + rand(-30, 30), y: q.y - rand(10, 60), vy: -40, life: 0.7, size: rand(5, 8), color: '#FFD23F', shape: 'star' as const, spin: 6 }));
      } else if (e.type === 'post') {
        const at = outposts(MAP)[e.post];
        this.postTaken.set(e.post, this.clock);
        this.emit(2, i => ({ x: at.x, y: at.y, life: 0.5 + i * 0.15, size: 10, grow: 200 - i * 50, color: i ? '#FFFFFF' : TEAM[e.owner].light, shape: 'ring' as const }));
        const share = RULES.postIncome / s.posts.length;
        this.floaters.push({ x: at.x, y: at.y - 60, t: 0, text: e.owner === this.me ? `Outpost taken  +${share}/s` : 'Enemy took the outpost', color: e.owner === this.me ? '#FFE27A' : '#FFB4A8', size: 15 });
      } else if (e.type === 'researched') {
        const q = plotPos(e.owner, e.plot);
        this.plotPop.set(`${e.owner}:${e.plot}`, this.clock);
        this.emit(2, i => ({ x: q.x, y: q.y - 30, life: 0.5 + i * 0.15, size: 10, grow: 190 - i * 50, color: i ? '#FFFFFF' : '#B79BF0', shape: 'ring' as const }));
        this.emit(16, i => { const a = (i / 16) * 6.28; return { x: q.x, y: q.y - 34, vx: Math.cos(a) * 100, vy: Math.sin(a) * 100 - 30, drag: 2, life: 0.8, size: rand(5, 9), color: i % 2 ? '#B79BF0' : '#FFD23F', shape: 'star' as const, spin: 8 }; });
        if (e.owner === this.me) this.floaters.push({ x: q.x, y: q.y - 70, t: 0, text: `${RESEARCH[e.id].name} ready`, color: '#E6DCFF', size: 14 });
      } else if (e.type === 'upgraded') {
        const q = plotPos(e.owner, e.plot);
        this.plotPop.set(`${e.owner}:${e.plot}`, this.clock);
        this.emit(1, () => ({ x: q.x, y: q.y - 30, life: 0.5, size: 10, grow: 160, color: '#FFD23F', shape: 'ring' as const }));
        this.emit(14, i => { const a = (i / 14) * 6.28; return { x: q.x, y: q.y - 34, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 30, drag: 2, life: 0.7, size: rand(5, 9), color: '#FFD23F', shape: 'star' as const, spin: 8 }; });
      } else if (e.type === 'spell') {
        const p = { x: e.x, y: e.y };
        const r = SPELLS[e.spell].radius;
        if (e.spell === 'ulka') {
          this.decals.push({ kind: 'shadow', x: p.x, y: p.y, r, t: 0, life: 0.45 });
          this.shots.push({ kind: 'meteor', x0: p.x + 240, y0: p.y - 520, x1: p.x, y1: p.y, t: 0, life: 0.45, arc: 0, r, level: e.level });
        } else if (e.spell === 'amrit') {
          this.decals.push({ kind: 'heal', x: p.x, y: p.y, r, t: 0, life: 1.4 });
          this.emit(26 + e.level * 8, () => ({ x: p.x + rand(-r, r) * 0.85, y: p.y + rand(-r, r) * 0.5, vy: rand(-90, -40), life: rand(0.7, 1.3), size: rand(6, 11), color: Math.random() < 0.3 ? '#EFFFF2' : '#5FE08A', shape: 'plus' as const, t: -rand(0, 0.4) }));
          this.emit(1, () => ({ x: p.x, y: p.y, life: 0.6, size: 12, grow: r * 3.2, color: '#5FE08A', shape: 'ring' as const }));
        } else if (e.spell === 'vega') {
          this.emit(2, i => ({ x: p.x, y: p.y, life: 0.5 + i * 0.15, size: 12, grow: r * (3.6 - i), color: i ? '#FFFFFF' : '#FFC93C', shape: 'ring' as const }));
          this.emit(30 + e.level * 8, () => ({ x: p.x + rand(-r, r) * 0.9, y: p.y + rand(-r, r) * 0.5, vy: rand(-170, -90), life: rand(0.5, 0.9), size: rand(8, 13), color: Math.random() < 0.4 ? '#FFFFFF' : '#FFC93C', shape: 'chevron' as const, rot: 0, t: -rand(0, 0.3) }));
          this.sparks(p.x, p.y, 16, '#FFE27A', 260);
        } else {
          this.decals.push({ kind: 'frost', x: p.x, y: p.y, r, t: 0, life: SPELLS.hima.slowFor * RULES.spellPower[e.level - 1] });
          this.emit(1, () => ({ x: p.x, y: p.y, life: 0.5, size: 12, grow: r * 4, color: '#DFF5FF', shape: 'ring' as const }));
          this.emit(34 + e.level * 8, () => { const a = rand(0, 6.28), v = rand(40, 200); return { x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - 20, drag: 2.2, life: rand(0.6, 1.2), size: rand(6, 11), color: Math.random() < 0.5 ? '#FFFFFF' : '#A9E2FA', shape: 'flake' as const, spin: rand(-5, 5) }; });
        }
      }
    }

    // A gate that just fell: one big collapse.
    for (const p of [0, 1] as PlayerId[]) {
      if (s.players[p].gateHp <= 0 && this.gateFell[p] < 0) {
        this.gateFell[p] = this.clock;
        this.quake = 0.9; this.flash = 0.5;
        const y = WALL_Y[p];
        for (const GX of gatesOf(p)) {
        this.dust(GX, y + 10, 50, 'rgba(225,205,170,0.95)', 220);
        this.emit(40, () => ({ x: GX + rand(-40, 40), y: y + rand(-30, 20), vx: rand(-260, 260), vy: rand(-420, -120), g: 700, life: rand(0.8, 1.5), size: rand(5, 11), color: Math.random() < 0.5 ? '#8A5A2B' : '#DCC7A2', shape: 'chip' as const, spin: rand(-14, 14) }));
        this.sparks(GX, y, 30, '#FFD23F', 380);
        }
      }
    }
  }

  private impact(sh: Shot): void {
    if (sh.kind === 'orb') {
      this.sparks(sh.x1, sh.y1, 8, '#FFE27A', 150);
      this.emit(1, () => ({ x: sh.x1, y: sh.y1 + 10, life: 0.3, size: 8, grow: Math.max(60, sh.r * 6), color: '#FFE27A', shape: 'ring' as const }));
    } else if (sh.kind === 'arrow') {
      this.sparks(sh.x1, sh.y1, 2, '#FFFFFF', 70);
    } else if (sh.kind === 'fire') {
      const { x1: x, y1: y } = sh;
      this.emit(1, () => ({ x, y, life: 0.35, size: 10, grow: Math.max(70, sh.r * 6), color: '#FFB05A', shape: 'ring' as const }));
      this.emit(16, () => { const a = rand(0, 6.28), v = rand(40, 170); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - rand(30, 120), g: 420, life: rand(0.3, 0.6), size: rand(4, 9), grow: -6, color: ['#FFD23F', '#F2852C', '#F2552C'][Math.floor(rand(0, 3))] }; });
      this.decals.push({ kind: 'crater', x, y, r: Math.max(16, sh.r * 0.7), t: 4.5, life: 7 });
    } else {
      const { x1: x, y1: y, r } = sh;
      this.quake = Math.max(this.quake, 0.45); this.flash = Math.max(this.flash, 0.28);
      this.decals.push({ kind: 'crater', x, y, r: r * 0.8, t: 0, life: 7 });
      this.emit(2, i => ({ x, y, life: 0.45 + i * 0.12, size: 16, grow: r * (4.4 - i), color: i ? '#FFD23F' : '#FFFFFF', shape: 'ring' as const }));
      this.emit(46 + sh.level * 12, () => { const a = rand(0, 6.28), v = rand(60, 330); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.65 - rand(40, 220), g: 520, drag: 0.8, life: rand(0.5, 1.1), size: rand(5, 13), grow: -6, color: ['#FFD23F', '#F2852C', '#F2552C', '#FFF3B0'][Math.floor(rand(0, 4))] }; });
      this.emit(14, () => ({ x: x + rand(-r, r) * 0.6, y: y + rand(-r, r) * 0.35, vx: rand(-25, 25), vy: rand(-110, -50), drag: 1.2, life: rand(0.9, 1.7), size: rand(12, 20), grow: 22, color: 'rgba(70,60,55,0.55)' }));
      this.emit(12, () => ({ x, y, vx: rand(-200, 200), vy: rand(-380, -160), g: 760, life: rand(0.7, 1.2), size: rand(4, 8), color: '#6B5038', shape: 'chip' as const, spin: rand(-14, 14) }));
    }
  }

  // ---------- build ring

  private ringCentre(q: { x: number; y: number }, radius = RING_R): { cx: number; cy: number; f: number } {
    const f = this.ringK;
    const reach = (radius + ITEM_R) * f;
    return { f, cx: Math.max(reach + 6, Math.min(WORLD_W - reach - 6, q.x)), cy: Math.max(this.camY - this.offY + reach + 60 * f, Math.min(this.camY - this.offY + this.viewH - reach - 96 * f, WORLD_H - reach - 22 * f, q.y - 14)) };
  }

  /** Menu for one of my plots. `buildRoute` is the road a new building here will send soldiers down. */
  ringFor(s: GameState, me: PlayerId, plot: number, buildRoute: number): Ring {
    const b = s.players[me].plots[plot];
    const gold = s.players[me].gold;
    const { cx, cy, f } = this.ringCentre(plotPos(me, plot));
    const multi = MAP.routes.length > 1;
    const items: RingItem[] = [];
    if (!b) {
      // Front row: troop buildings only. Back row: those plus the mine and the research buildings.
      const kinds = s.players[me].kit.buildings.filter(k => !MAP.plots[plot].front || !BUILDINGS[k].support);
      const wide = kinds.length > 9 ? 132 : kinds.length > 6 ? 108 : RING_R;
      const rad = wide * f;
      const c2 = wide > RING_R ? this.ringCentre(plotPos(me, plot), wide) : { cx, cy };
      kinds.forEach((kind, i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / kinds.length;
        const cost = BUILDINGS[kind].cost;
        items.push({ kind, x: c2.cx + Math.cos(a) * rad, y: c2.cy + Math.sin(a) * rad, label: String(cost), sub: SHORT[kind], enabled: gold >= cost });
      });
      if (multi) items.push({ kind: buildRoute ? 'lane1' : 'lane0', x: c2.cx, y: c2.cy, label: `Road ${buildRoute + 1}`, sub: 'tap to switch', enabled: true });
      return { target: 'plot', index: plot, x: c2.cx, y: c2.cy, items, title: 'Build', wheel: wide > RING_R ? wide : undefined };
    }
    // A built building: its options fan out in an arc above it.
    const opts: Omit<RingItem, 'x' | 'y'>[] = [];
    const def = BUILDINGS[b.type];
    const pl = s.players[me];
    let title = `${def.name}  Lv ${b.level}`;
    if (def.researches.length) {
      // A research building: one item per research, showing the next step and its price.
      title = b.research ? `${def.name}: researching ${RESEARCH[b.research.id].name}` : def.name;
      for (const id of def.researches) {
        const level = pl.research[id], cost = researchCost(pl, id);
        const busy = b.research?.id === id;
        opts.push({ kind: id, label: busy ? `${Math.ceil(b.research!.left)}s` : cost === null ? 'MAX' : String(cost), sub: cost === null ? RESEARCH[id].steps[2] : RESEARCH[id].steps[level], enabled: whyNot(s, me, { type: 'research', plot, id }) === null });
      }
    } else if (def.unit) {
      const tiers = UNITS[def.unit].tiers;
      title = `${def.name}  Lv ${b.level}: trains ${tiers[b.level - 1]}`;
    }
    const up = upgradeCost(b);
    if (def.upgradeCosts.length) opts.push({ kind: 'upgrade', label: up === null ? 'MAX' : String(up), sub: up === null || !def.unit ? 'Upgrade' : `to ${UNITS[def.unit].tiers[b.level]}`, enabled: up !== null && gold >= up && b.buildLeft <= 0 });
    const rush = rushCost(b);
    if (rush !== null) opts.push({ kind: 'rush', label: String(rush), sub: 'Extra unit', enabled: whyNot(s, me, { type: 'rush', plot }) === null });
    if (multi && BUILDINGS[b.type].unit) opts.push({ kind: b.route ? 'lane1' : 'lane0', label: `Road ${b.route + 1}`, sub: 'switch road', enabled: true });
    opts.push({ kind: 'sell', label: '+' + sellValue(b), sub: 'Sell', enabled: true });
    const spread = opts.length > 4 ? 3.2 : opts.length > 3 ? 2.6 : opts.length > 2 ? 1.9 : 1.2;
    opts.forEach((o, i) => {
      const a = -Math.PI / 2 + (opts.length === 1 ? 0 : (i / (opts.length - 1) - 0.5) * spread);
      const rad = opts.length > 4 ? 124 : 104;
      items.push({ ...o, x: cx + Math.cos(a) * rad * f, y: cy + Math.sin(a) * rad * f + 40 * f });
    });
    return { target: 'plot', index: plot, x: cx, y: cy, items, title };
  }

  /** Menu for one of my tower slots. It also shows the circle that tower can reach. */
  towerRingFor(s: GameState, me: PlayerId, slot: number): Ring {
    const t = s.players[me].towers[slot];
    const gold = s.players[me].gold;
    const q = towerPos(me, slot);
    const { cx, cy, f } = this.ringCentre({ x: q.x, y: q.y - 40 });
    const items: RingItem[] = [];
    if (!t) {
      const kinds = TOWER_ORDER.filter(k => s.players[me].kit.towers.includes(k));
      kinds.forEach((kind, i) => {
        const cost = TOWERS[kind].cost;
        items.push({ kind, x: cx + (kinds.length === 1 ? 0 : i ? 50 : -50) * f, y: cy - 52 * f, label: String(cost), sub: kind === 'watch' ? 'Archers' : 'Fire', enabled: gold >= cost });
      });
      return { target: 'tower', index: slot, x: cx, y: cy, items, title: 'Build a tower', range: TOWERS.watch.range, rangeAt: q };
    }
    const up = towerUpgradeCost(t);
    items.push({ kind: 'upgrade', x: cx - 50 * f, y: cy - 52 * f, label: up === null ? 'MAX' : String(up), sub: 'Upgrade', enabled: up !== null && gold >= up && t.buildLeft <= 0 });
    items.push({ kind: 'sell', x: cx + 50 * f, y: cy - 52 * f, label: '+' + sellValue(t), sub: 'Sell', enabled: true });
    return { target: 'tower', index: slot, x: cx, y: cy, items, title: `${TOWERS[t.type].name}  Lv ${t.level}`, range: towerReach(s.players[me], t), rangeAt: q };
  }

  hitRing(ring: Ring, x: number, y: number): RingItem | null {
    for (const it of ring.items) if (Math.hypot(it.x - x, it.y - y) <= (ITEM_R + 6) * this.ringK) return it;
    return null;
  }

  private drawRing(c: Ctx, ring: Ring): void {
    const f = this.ringK;
    c.save();
    const wheel = ring.wheel !== undefined;
    if (wheel) {
      c.strokeStyle = 'rgba(58,38,22,0.75)'; c.lineWidth = 7 * f; c.setLineDash([3 * f, 9 * f]); c.lineCap = 'round';
      c.beginPath(); c.arc(ring.x, ring.y, (ring.wheel ?? RING_R) * f, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const it of ring.items) {
      c.save(); c.translate(it.x, it.y); c.scale(f, f);
      c.globalAlpha = it.enabled ? 1 : 0.6;
      c.fillStyle = 'rgba(30,20,10,0.35)'; c.beginPath(); c.arc(2, 3, ITEM_R, 0, Math.PI * 2); c.fill();
      const laneItem = it.kind === 'lane0' || it.kind === 'lane1';
      c.beginPath(); c.arc(0, 0, ITEM_R, 0, Math.PI * 2); c.fillStyle = laneItem ? '#8A5A2B' : it.enabled ? '#6E6A70' : '#55525A'; c.fill(); c.lineWidth = 3; c.strokeStyle = INK; c.stroke();
      c.beginPath(); c.arc(0, 0, ITEM_R - 5, 0, Math.PI * 2); c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 2; c.stroke();
      drawIcon(c, it.kind, 0, -5, 1.25);
      c.globalAlpha = 1;
      c.font = '800 13px system-ui, sans-serif';
      c.lineWidth = 3.5; c.strokeStyle = INK; c.strokeText(it.label, 0, 17);
      c.fillStyle = it.enabled ? '#FFD23F' : '#FF8A7A'; c.fillText(it.label, 0, 17);
      c.font = '700 11px system-ui, sans-serif';
      c.strokeStyle = 'rgba(58,38,22,0.9)'; c.lineWidth = 3; c.strokeText(it.sub, 0, ITEM_R + 9);
      c.fillStyle = '#FFFFFF'; c.fillText(it.sub, 0, ITEM_R + 9);
      c.restore();
    }
    if (!wheel) {
      const ty = ring.y - (ring.items.length > 4 ? 124 : 104) * f;
      c.font = `800 ${14 * f}px system-ui, sans-serif`;
      c.strokeStyle = INK; c.lineWidth = 4 * f; c.strokeText(ring.title, ring.x, ty);
      c.fillStyle = '#FFFFFF'; c.fillText(ring.title, ring.x, ty);
    }
    c.restore();
  }

  // ---------- frame

  draw(s: GameState, alpha: number, dt: number, me: PlayerId, ring: Ring | null, aim: { spell: SpellType; x: number; y: number } | null, hintPlots: boolean): void {
    const c = this.ctx;
    this.me = me;
    this.clock += dt;
    this.dt = dt;
    this.lastState = s;
    this.layout();
    this.quake = Math.max(0, this.quake - dt);
    this.flash = Math.max(0, this.flash - dt);
    const q = this.quake > 0 ? Math.min(1, this.quake * 3) * 7 : 0;
    const sx = q ? rand(-q, q) : 0, sy = q ? rand(-q, q) : 0;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#2E5E2A'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(this.scale, 0, 0, this.scale, sx * this.scale, (this.offY - this.camY + sy) * this.scale);

    const viewTop = this.camY - this.offY;
    const top = Math.max(0, Math.floor(this.camY)), h = Math.min(WORLD_H - top, Math.ceil(this.viewH) + 2);
    c.drawImage(this.bg, 0, top, WORLD_W, h, 0, top, WORLD_W, h);

    this.drawAmbient(c);
    this.drawDecals(c, dt);

    // Enemy fort first (it is further away), then mine.
    for (const p of [1, 0] as PlayerId[]) {
      this.gateShake[p] = Math.max(0, this.gateShake[p] - dt);
      const pl = s.players[p];
      pl.plots.forEach((b, i) => { if (b) this.drawPlot(c, b, p, i, dt); });
      for (const gx of gatesOf(p)) drawGate(c, p, gx, pl.gateHp / RULES.gateHp, this.gateShake[p] > 0 ? Math.sin(this.clock * 90) * 3 : 0, this.clock);
      // A badly damaged gate smokes.
      const frac = pl.gateHp / RULES.gateHp;
      if (frac < 0.5 && dt > 0 && Math.random() < (0.5 - frac) * 0.9) this.emit(1, () => ({ x: gatesOf(p)[Math.floor(rand(0, gatesOf(p).length))] + rand(-30, 30), y: WALL_Y[p] - 20, vx: rand(-10, 10), vy: rand(-60, -30), life: rand(0.8, 1.4), size: rand(7, 12), grow: 14, color: frac < 0.2 ? 'rgba(40,35,35,0.6)' : 'rgba(110,100,95,0.45)' }));
    }

    // A tower menu shows that tower's reach: a circle around it. Anything inside gets shot.
    if (ring && ring.range && ring.rangeAt) {
      const { x: rx, y: ry } = ring.rangeAt;
      c.save();
      c.fillStyle = 'rgba(255,150,40,0.16)'; c.beginPath(); c.arc(rx, ry, ring.range, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(255,170,50,0.95)'; c.lineWidth = 5; c.beginPath(); c.arc(rx, ry, ring.range, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 2; c.setLineDash([10, 9]); c.lineDashOffset = -this.clock * 30;
      c.beginPath(); c.arc(rx, ry, ring.range - 5, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      c.restore();
    }

    if (hintPlots) {
      const k = 0.5 + 0.5 * Math.sin(this.clock * 4);
      s.players[me].plots.forEach((b, i) => {
        if (b) return;
        const o = plotPos(me, i);
        c.strokeStyle = `rgba(255,210,63,${0.5 + k * 0.5})`; c.lineWidth = 4;
        c.beginPath(); c.ellipse(o.x, o.y, PLOT_R + 2 + k * 4, (PLOT_R + 2 + k * 4) * 0.62, 0, 0, Math.PI * 2); c.stroke();
        c.fillStyle = `rgba(255,210,63,${0.75 + k * 0.25})`; c.fillRect(o.x - 9, o.y - 2.5, 18, 5); c.fillRect(o.x - 2.5, o.y - 9, 5, 18);
      });
    }

    if (aim) {
      const r = SPELLS[aim.spell].radius;
      const pulse = 1 + Math.sin(this.clock * 8) * 0.03;
      c.fillStyle = SPELL_COLOR[aim.spell]; c.globalAlpha = 0.26; c.beginPath(); c.arc(aim.x, aim.y, r * pulse, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 0.95; c.strokeStyle = SPELL_COLOR[aim.spell]; c.lineWidth = 3; c.setLineDash([10, 8]); c.lineDashOffset = -this.clock * 40;
      c.beginPath(); c.arc(aim.x, aim.y, r * pulse, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    }


    // Fallen soldiers, then the living, furthest from the camera first.
    this.drawCorpses(c, dt);
    const list = s.units.map(u => {
      const prev = this.prevX.get(u.id) ?? u.s;
      const at = prev + (u.s - prev) * alpha;
      return { u, q: this.unitPos(u, at), moving: Math.abs(u.s - prev) > 0.01 };
    }).sort((a, b) => a.q.y - b.q.y);
    // Where lanes cross, soldiers on the lower road pass under the bridge deck: draw them first,
    // then the deck, then everyone else.
    const under = (e: { u: Unit; q: { x: number; y: number } }) => !e.u.up && BRIDGES.some(b => Math.hypot(e.q.x - b.x, e.q.y - b.y) < 80);
    for (const pass of [0, 1]) {
      for (const e of list) {
        if (under(e) !== (pass === 0)) continue;
        if (e.q.y < viewTop - 80 || e.q.y > viewTop + this.viewH + 110) continue;
        this.drawUnit(c, e.u, e.q.x, e.q.y, e.q.flip, e.moving);
      }
      if (pass === 0) { for (const b of BRIDGES) drawBridge(c, b); this.drawPosts(c, s); this.drawRally(c, s, me); }
    }

    // Defence towers stand on the wall, in front of anything on the road behind them.
    for (const p of [1, 0] as PlayerId[]) {
      s.players[p].towers.forEach((t, i) => {
        if (!t) return;
        const o = towerPos(p, i);
        drawTower(c, t.type, p, o.x, o.y, t.level, t.buildLeft, this.clock, this.clock - (this.towerFired.get(`${p}:${i}`) ?? -9));
      });
    }
    if (hintPlots) {
      const kk = 0.5 + 0.5 * Math.sin(this.clock * 4 + 1.5);
      s.players[me].towers.forEach((t, i) => {
        if (t) return;
        const o = towerPos(me, i);
        c.fillStyle = `rgba(255,210,63,${0.7 + kk * 0.3})`; c.fillRect(o.x - 8, o.y - 28, 16, 4.5); c.fillRect(o.x - 2.25, o.y - 34, 4.5, 16);
      });
    }

    this.drawShots(c, dt);
    this.drawParticles(c, dt);
    this.drawFloaters(c, dt);
    if (ring) this.drawRing(c, ring);

    // Full-screen tints: sudden death, and the white flash of a big hit.
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (suddenDeath(s)) {
      const g = c.createRadialGradient(this.canvas.width / 2, this.canvas.height / 2, this.canvas.height * 0.3, this.canvas.width / 2, this.canvas.height / 2, this.canvas.height * 0.75);
      g.addColorStop(0, 'rgba(160,30,20,0)'); g.addColorStop(1, `rgba(160,30,20,${0.32 + Math.sin(this.clock * 3) * 0.08})`);
      c.fillStyle = g; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    if (this.flash > 0) { c.fillStyle = `rgba(255,245,220,${Math.min(0.6, this.flash * 1.6)})`; c.fillRect(0, 0, this.canvas.width, this.canvas.height); }
  }

  /** Outposts: a stone marker in the middle of the road flying the colours of whoever holds it. */
  private drawPosts(c: Ctx, s: GameState): void {
    outposts(MAP).forEach((at, i) => {
      const owner = s.posts[i];
      const since = this.clock - (this.postTaken.get(i) ?? -9);
      const pop = since < 0.5 ? 1 + Math.sin((since / 0.5) * Math.PI) * 0.35 : 1;
      c.save(); c.translate(at.x - 46, at.y - 6);
      const k = 0.5 + 0.5 * Math.sin(this.clock * 3 + i);
      c.strokeStyle = owner === null ? 'rgba(255,255,255,0.5)' : TEAM[owner].light; c.globalAlpha = 0.55 + k * 0.3; c.lineWidth = 3; c.setLineDash([4, 7]);
      c.beginPath(); c.ellipse(46, 6, RULES.postReach, RULES.postReach * 0.55, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
      c.scale(pop, pop);
      c.fillStyle = 'rgba(50,30,15,0.28)'; c.beginPath(); c.ellipse(0, 4, 16, 6, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#CFC6B4'; c.strokeStyle = INK; c.lineWidth = 2;
      c.beginPath(); c.moveTo(-12, 4); c.lineTo(-9, -14); c.lineTo(9, -14); c.lineTo(12, 4); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#F2C230'; c.beginPath(); c.arc(0, -5, 4.5, 0, Math.PI * 2); c.fill(); c.lineWidth = 1.2; c.stroke();
      c.strokeStyle = INK; c.lineWidth = 4; c.beginPath(); c.moveTo(0, -14); c.lineTo(0, -52); c.stroke();
      c.strokeStyle = '#8A5A2B'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -14); c.lineTo(0, -52); c.stroke();
      const w = Math.sin(this.clock * 5 + i) * 3;
      c.beginPath(); c.moveTo(0, -52); c.quadraticCurveTo(12, -54 + w, 24, -48 + w); c.lineTo(24, -34 + w); c.quadraticCurveTo(12, -38 + w, 0, -34); c.closePath();
      c.fillStyle = owner === null ? '#E9E2D0' : TEAM[owner].main; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
      c.restore();
    });
  }

  /**
   * Hold posts. The forward post on each road is always shown as a small flag you can tap;
   * a post in use (and the gate rally while holding) gets a raised banner and a pulsing ring.
   */
  private drawRally(c: Ctx, s: GameState, me: PlayerId): void {
    for (const post of holdPosts(me)) {
      const active = post.routes.some(r => s.players[me].hold[r] === post.point);
      if (post.point === 0 && !active) continue;
      const k = 0.5 + 0.5 * Math.sin(this.clock * 5);
      c.save(); c.translate(post.x + 34, post.y);
      if (active) {
        c.strokeStyle = `rgba(255,201,60,${0.5 + k * 0.4})`; c.lineWidth = 3; c.setLineDash([8, 6]); c.lineDashOffset = -this.clock * 30;
        c.beginPath(); c.ellipse(-34, 0, 46 + k * 3, 26 + k * 2, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      } else {
        c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 2; c.setLineDash([5, 6]);
        c.beginPath(); c.ellipse(-34, 0, 40, 22, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
        c.globalAlpha = 0.85;
      }
      const h = active ? 46 : 34;
      c.strokeStyle = INK; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 4); c.lineTo(0, -h); c.stroke();
      c.strokeStyle = '#8A5A2B'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 4); c.lineTo(0, -h); c.stroke();
      const w = active ? Math.sin(this.clock * 6) * 3 : 0;
      c.beginPath(); c.moveTo(0, -h); c.quadraticCurveTo(14, -h - 2 + w, 26, -h + 4 + w); c.lineTo(18, -h + 10 + w * 0.5); c.lineTo(26, -h + 16 - w * 0.3); c.quadraticCurveTo(12, -h + 16, 0, -h + 18); c.closePath();
      c.fillStyle = active ? TEAM[me].main : '#E9E2D0'; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
      c.restore();
    }
  }

  private drawAmbient(c: Ctx): void {
    // Slow cloud shadows drifting over the field, and a shimmer on the pond.
    c.fillStyle = 'rgba(20,50,30,0.10)';
    for (let i = 0; i < 4; i++) {
      const x = ((this.clock * (9 + i * 2) + i * 310) % (WORLD_W + 500)) - 250, y = 520 + i * 190;
      c.beginPath(); c.ellipse(x, y, 150 + i * 20, 60 + i * 8, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(x + 90, y + 24, 100, 46, 0, 0, Math.PI * 2); c.fill();
    }
    c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 2; c.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const ph = (this.clock * 0.5 + i * 0.27) % 1;
      if (!POND) break;
      const x = POND.x - 50 + i * 26 + ph * 14, y = POND.y - 22 + (i % 2) * 22;
      c.globalAlpha = Math.sin(ph * Math.PI);
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 14, y); c.stroke();
    }
    c.globalAlpha = 1;
  }

  private drawDecals(c: Ctx, dt: number): void {
    for (const d of this.decals) {
      d.t += dt;
      const k = Math.min(1, d.t / d.life);
      c.save(); c.translate(d.x, d.y);
      if (d.kind === 'shadow') {
        c.fillStyle = `rgba(20,10,5,${0.15 + k * 0.4})`; c.beginPath(); c.ellipse(0, 0, d.r * (1.3 - k * 0.6), d.r * 0.62 * (1.3 - k * 0.6), 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = `rgba(242,85,44,${0.5 + k * 0.5})`; c.lineWidth = 3; c.beginPath(); c.ellipse(0, 0, d.r, d.r * 0.62, 0, 0, Math.PI * 2); c.stroke();
      } else if (d.kind === 'crater') {
        const a = Math.min(1, (1 - k) * 3);
        c.globalAlpha = a;
        c.fillStyle = 'rgba(45,30,20,0.75)'; c.beginPath(); c.ellipse(0, 0, d.r, d.r * 0.6, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(20,12,8,0.7)'; c.beginPath(); c.ellipse(0, 3, d.r * 0.65, d.r * 0.36, 0, 0, Math.PI * 2); c.fill();
        if (d.t < 2.5) { c.fillStyle = `rgba(255,120,40,${(1 - d.t / 2.5) * 0.7})`; c.beginPath(); c.ellipse(0, 3, d.r * 0.45, d.r * 0.24, 0, 0, Math.PI * 2); c.fill(); }
        c.strokeStyle = 'rgba(30,18,10,0.7)'; c.lineWidth = 2;
        for (let i = 0; i < 6; i++) { const an = i * 1.05 + 0.3; c.beginPath(); c.moveTo(Math.cos(an) * d.r * 0.7, Math.sin(an) * d.r * 0.42); c.lineTo(Math.cos(an + 0.15) * d.r * 1.25, Math.sin(an + 0.15) * d.r * 0.75); c.stroke(); }
        if (d.t < 4 && dt > 0 && Math.random() < 0.25) this.emit(1, () => ({ x: d.x + rand(-d.r, d.r) * 0.4, y: d.y, vx: rand(-8, 8), vy: rand(-55, -30), life: rand(0.8, 1.5), size: rand(6, 10), grow: 14, color: 'rgba(80,70,65,0.4)' }));
      } else if (d.kind === 'frost') {
        const a = Math.min(1, d.t * 4) * Math.min(1, (1 - k) * 4);
        c.globalAlpha = a * 0.75;
        const g = c.createRadialGradient(0, 0, 0, 0, 0, d.r);
        g.addColorStop(0, 'rgba(225,245,255,0.85)'); g.addColorStop(0.7, 'rgba(160,220,250,0.6)'); g.addColorStop(1, 'rgba(160,220,250,0)');
        c.scale(1, 0.62); c.fillStyle = g; c.beginPath(); c.arc(0, 0, d.r, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2.5;
        for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + 0.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(an) * d.r * 0.85, Math.sin(an) * d.r * 0.85); c.stroke(); const mx = Math.cos(an) * d.r * 0.5, my = Math.sin(an) * d.r * 0.5; c.beginPath(); c.moveTo(mx, my); c.lineTo(mx + Math.cos(an + 0.9) * 14, my + Math.sin(an + 0.9) * 14); c.moveTo(mx, my); c.lineTo(mx + Math.cos(an - 0.9) * 14, my + Math.sin(an - 0.9) * 14); c.stroke(); }
      } else {
        const a = Math.min(1, d.t * 5) * (1 - k);
        c.scale(1, 0.62);
        c.globalAlpha = a * 0.55; c.fillStyle = '#5FE08A'; c.beginPath(); c.arc(0, 0, d.r, 0, Math.PI * 2); c.fill();
        c.globalAlpha = a; c.strokeStyle = '#EFFFF2'; c.lineWidth = 3; c.setLineDash([14, 10]); c.lineDashOffset = this.clock * 60;
        c.beginPath(); c.arc(0, 0, d.r * 0.92, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
        c.beginPath(); c.arc(0, 0, d.r * 0.55, 0, Math.PI * 2); c.stroke();
      }
      c.restore();
    }
    this.decals = this.decals.filter(d => d.t < d.life);
  }

  private drawPlot(c: Ctx, b: Building, p: PlayerId, i: number, dt: number): void {
    const o = plotPos(p, i);
    const def = BUILDINGS[b.type];
    // Squash and stretch for a moment whenever the building sends out a soldier or levels up.
    const since = this.clock - (this.plotPop.get(`${p}:${i}`) ?? -9);
    const pop = since < 0.35 ? Math.sin((since / 0.35) * Math.PI) * (1 - since / 0.35) : 0;
    const rise = b.buildLeft > 0 ? 1 - b.buildLeft / def.buildTime : 1;
    c.save();
    c.translate(o.x, o.y + 14); c.scale(1 + pop * 0.12, (1 - pop * 0.14) * (0.35 + 0.65 * rise)); c.translate(-o.x, -(o.y + 14));
    drawBuilding(c, b.type, p, o.x, o.y, b.level, b.buildLeft, this.clock);
    c.restore();
    if (b.buildLeft > 0 && dt > 0 && Math.random() < 0.5) this.dust(o.x + rand(-34, 34), o.y + 8, 1, 'rgba(225,205,170,0.8)', 25);
    if (b.buildLeft <= 0 && b.type === 'mine' && dt > 0 && Math.random() < 0.04) this.emit(1, () => ({ x: o.x + 32, y: o.y + 2, vx: rand(-15, 15), vy: -90, g: 220, life: 0.7, size: 6, color: '#FFD23F', shape: 'star' as const, spin: 8 }));
    if (ROADS.length > 1 && def.unit) {
      c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(o.x + 30, o.y + 14); c.lineTo(o.x + 30, o.y - 12); c.stroke();
      c.beginPath(); c.moveTo(o.x + 30, o.y - 12); c.lineTo(o.x + 44, o.y - 7); c.lineTo(o.x + 30, o.y - 2); c.closePath(); c.fillStyle = LANE_COLORS[b.route] ?? LANE_COLORS[0]; c.fill(); c.lineWidth = 1.3; c.stroke();
    }
    let frac = -1, color = '#FFD23F';
    if (b.buildLeft > 0) frac = rise;
    else if (b.research) { frac = 1 - b.research.left / RESEARCH[b.research.id].time; color = '#B79BF0'; }
    else if (def.unit) { frac = 1 - b.spawnLeft / spawnInterval(this.lastState!.players[p], b); color = TEAM[p].light; }
    if (frac >= 0) {
      c.fillStyle = 'rgba(40,25,12,0.7)'; rr(c, o.x - 20, o.y + 17, 40, 6, 3); c.fill();
      c.fillStyle = color; rr(c, o.x - 19, o.y + 18, Math.max(3, 38 * Math.max(0, Math.min(1, frac))), 4, 2); c.fill();
    }
  }

  private drawUnit(c: Ctx, u: Unit, x: number, y: number, flip: number, moving: boolean): void {
    const sinceAtk = this.clock - (this.attackAt.get(u.id) ?? -9);
    const atk = sinceAtk < ATTACK_ANIM ? sinceAtk / ATTACK_ANIM : -1;
    const sinceHurt = this.clock - (this.hurtAt.get(u.id) ?? -9);
    const hurt = sinceHurt < 0.12;
    const recoil = sinceHurt < 0.16 ? (1 - sinceHurt / 0.16) * 3 : 0;
    const bob = moving ? Math.abs(Math.sin(this.clock * 12 + u.id)) * 2 : 0;
    const breathe = moving ? 1 : 1 + Math.sin(this.clock * 3 + u.id) * 0.015;
    const k = UNIT_K * (1 + (u.level - 1) * 0.07);
    const w = SOLDIER_W[u.type];
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(50,30,15,0.28)'; c.beginPath(); c.ellipse(0, 1, w * 0.42, 3.6, 0, 0, Math.PI * 2); c.fill();
    // Higher-level soldiers stand on a small glowing ring.
    if (u.level > 1) { c.strokeStyle = u.level === 3 ? 'rgba(255,210,63,0.9)' : 'rgba(255,255,255,0.7)'; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 1, w * 0.5, 4.8, 0, 0, Math.PI * 2); c.stroke(); }
    if (u.hasteLeft > 0) {
      // Hasted: golden glow underfoot and speed streaks trailing behind.
      c.fillStyle = 'rgba(255,201,60,0.5)'; c.beginPath(); c.ellipse(0, 1, w * 0.62, 6, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(255,225,130,0.85)'; c.lineWidth = 2; c.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const yy = -8 - i * 9, len = 10 + ((this.clock * 60 + i * 7 + u.id * 3) % 12); c.beginPath(); c.moveTo(-flip * (w * 0.4), yy); c.lineTo(-flip * (w * 0.4 + len), yy); c.stroke(); }
      if (this.dt > 0 && Math.random() < 0.12) this.emit(1, () => ({ x: x + rand(-6, 6), y: y - rand(4, 26), vy: -50, life: 0.4, size: 5, color: '#FFE27A', shape: 'star' as const, spin: 8 }));
    }
    if (moving && this.dt > 0 && (u.type === 'ashva' || u.type === 'gaja') && Math.random() < (u.type === 'ashva' ? 0.35 : 0.15)) this.dust(x - flip * 10, y, 1, 'rgba(214,190,150,0.75)', 22);
    c.save();
    c.scale(flip * k, k * breathe);
    c.translate(-recoil, -bob);
    if (hurt && this.canFilter) c.filter = 'brightness(2.4) saturate(0.4)';
    drawSoldier(c, u.type, u.owner, moving ? this.clock : 0, u.id, atk, u.level);
    c.filter = 'none';
    c.restore();
    if (u.slowLeft > 0) {
      // Frozen: icy shards around the feet and a blue tint.
      c.fillStyle = 'rgba(150,215,250,0.45)'; c.beginPath(); c.ellipse(0, -SOLDIER_H[u.type] * k * 0.45, w * 0.55, SOLDIER_H[u.type] * k * 0.5, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#E4F6FF'; c.strokeStyle = '#6CC8F2'; c.lineWidth = 1.2;
      for (const sx of [-w * 0.45, 0, w * 0.45]) { c.beginPath(); c.moveTo(sx - 4, 2); c.lineTo(sx, -9 - Math.abs(sx) * 0.2); c.lineTo(sx + 4, 2); c.closePath(); c.fill(); c.stroke(); }
    }
    if (u.hp < u.maxHp) {
      const bw = w * 0.9, top = -SOLDIER_H[u.type] * k - 8;
      c.fillStyle = 'rgba(40,20,10,0.75)'; rr(c, -bw / 2 - 1.5, top - 1.5, bw + 3, 6.5, 3); c.fill();
      c.fillStyle = u.hp / u.maxHp > 0.4 ? '#58C46A' : '#E5533C'; rr(c, -bw / 2, top, Math.max(2, bw * Math.max(0, u.hp / u.maxHp)), 3.5, 1.7); c.fill();
    }
    c.restore();
  }

  private drawCorpses(c: Ctx, dt: number): void {
    for (const d of this.corpses) {
      d.t += dt;
      const fall = Math.min(1, d.t / 0.28), fade = d.t < 0.6 ? 1 : Math.max(0, 1 - (d.t - 0.6) / 0.5);
      c.save();
      c.translate(d.x, d.y); c.globalAlpha = fade;
      c.scale(d.flip * UNIT_K, UNIT_K);
      c.rotate(-fall * 1.45); c.translate(0, -fall * 4);
      drawSoldier(c, d.type, d.owner, 0, 0, -1);
      c.restore();
    }
    this.corpses = this.corpses.filter(d => d.t < 1.1);
  }

  private drawShots(c: Ctx, dt: number): void {
    for (const sh of this.shots) {
      sh.t += dt;
      if (sh.t < 0) continue;
      const k = Math.min(1, sh.t / sh.life);
      const x = sh.x0 + (sh.x1 - sh.x0) * k, y = sh.y0 + (sh.y1 - sh.y0) * k - Math.sin(k * Math.PI) * sh.arc;
      c.save();
      if (sh.kind === 'arrow') {
        const k2 = Math.min(1, k + 0.04);
        const x2 = sh.x0 + (sh.x1 - sh.x0) * k2, y2 = sh.y0 + (sh.y1 - sh.y0) * k2 - Math.sin(k2 * Math.PI) * sh.arc;
        const a = Math.atan2(y2 - y, x2 - x);
        c.translate(x, y); c.rotate(a); c.lineCap = 'round';
        c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-26, 0); c.lineTo(-10, 0); c.stroke();
        c.strokeStyle = INK; c.lineWidth = 2.6; c.beginPath(); c.moveTo(-12, 0); c.lineTo(4, 0); c.stroke();
        c.fillStyle = '#E9E4D8'; c.beginPath(); c.moveTo(8, 0); c.lineTo(2, -3); c.lineTo(2, 3); c.closePath(); c.fill();
        c.strokeStyle = '#D8362B'; c.lineWidth = 2; c.beginPath(); c.moveTo(-12, 0); c.lineTo(-15, -3); c.moveTo(-12, 0); c.lineTo(-15, 3); c.stroke();
      } else if (sh.kind === 'fire') {
        if (dt > 0) this.emit(2, () => ({ x: x + rand(-3, 3), y: y + rand(-3, 3), life: 0.3, size: rand(5, 9), grow: -14, color: Math.random() < 0.5 ? '#F2852C' : '#FFD23F' }));
        c.fillStyle = '#F2552C'; c.beginPath(); c.arc(x, y, 8, 0, Math.PI * 2); c.fill(); c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke();
        c.fillStyle = '#FFD23F'; c.beginPath(); c.arc(x - 1, y + 1, 4, 0, Math.PI * 2); c.fill();
      } else if (sh.kind === 'orb') {
        if (dt > 0) this.emit(2, () => ({ x: x + rand(-3, 3), y: y + rand(-3, 3), life: 0.25, size: rand(4, 7), grow: -14, color: Math.random() < 0.5 ? '#FFE27A' : '#FFFFFF' }));
        c.fillStyle = 'rgba(255,226,122,0.45)'; c.beginPath(); c.arc(x, y, 11 + sh.level * 1.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#FFE27A'; c.beginPath(); c.arc(x, y, 6 + sh.level, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#FFF'; c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill();
      } else {
        const size = 20 + sh.level * 4;
        if (dt > 0) this.emit(5, () => ({ x: x + rand(-8, 8), y: y + rand(-8, 8), vx: rand(20, 90), vy: rand(-140, -50), life: rand(0.25, 0.5), size: rand(8, 16), grow: -18, color: ['#FFD23F', '#F2852C', '#F2552C'][Math.floor(rand(0, 3))] }));
        const g = c.createLinearGradient(x, y, x + 110, y - 240);
        g.addColorStop(0, 'rgba(255,190,70,0.85)'); g.addColorStop(1, 'rgba(255,120,40,0)');
        c.strokeStyle = g; c.lineWidth = size * 1.3; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 110, y - 240); c.stroke();
        c.fillStyle = '#5A3A2A'; c.beginPath(); c.arc(x, y, size, 0, Math.PI * 2); c.fill(); c.lineWidth = 3; c.strokeStyle = INK; c.stroke();
        c.fillStyle = '#F2552C'; c.beginPath(); c.arc(x - 3, y + 3, size * 0.8, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#FFD23F'; c.beginPath(); c.arc(x - 6, y + 6, size * 0.45, 0, Math.PI * 2); c.fill();
      }
      c.restore();
      if (k >= 1) this.impact(sh);
    }
    this.shots = this.shots.filter(sh => sh.t < sh.life);
  }

  private drawParticles(c: Ctx, dt: number): void {
    for (const p of this.parts) {
      p.t += dt;
      if (p.t < 0) continue;
      p.vy += p.g * dt;
      if (p.drag) { const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
      const k = Math.min(1, p.t / p.life);
      const size = Math.max(0.5, p.size + p.grow * p.t);
      c.save();
      c.globalAlpha = p.shape === 'ring' ? 1 - k : Math.min(1, (1 - k) * 2.2);
      c.translate(p.x, p.y);
      if (p.shape === 'dot') { c.fillStyle = p.color; c.beginPath(); c.arc(0, 0, size, 0, Math.PI * 2); c.fill(); }
      else if (p.shape === 'ring') { c.scale(1, 0.62); c.strokeStyle = p.color; c.lineWidth = 5 * (1 - k) + 1; c.beginPath(); c.arc(0, 0, size / 2, 0, Math.PI * 2); c.stroke(); }
      else if (p.shape === 'spark') { c.rotate(p.rot); c.strokeStyle = p.color; c.lineWidth = 2.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, 0); c.lineTo(size * (1 - k * 0.5), 0); c.stroke(); }
      else if (p.shape === 'slash') { c.rotate(p.rot); c.strokeStyle = p.color; c.lineWidth = 4.5 * (1 - k) + 1; c.lineCap = 'round'; c.beginPath(); c.arc(-size * 0.6, 0, size, -0.9 + k * 0.5, 0.9 + k * 0.5); c.stroke(); }
      else if (p.shape === 'chevron') { c.strokeStyle = p.color; c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(-size / 2, size / 3); c.lineTo(0, -size / 3); c.lineTo(size / 2, size / 3); c.stroke(); }
      else if (p.shape === 'plus') { c.fillStyle = p.color; c.fillRect(-size / 2, -size / 6, size, size / 3); c.fillRect(-size / 6, -size / 2, size / 3, size); }
      else if (p.shape === 'chip') { c.rotate(p.rot); c.fillStyle = p.color; c.fillRect(-size / 2, -size / 3, size, size * 0.66); c.strokeStyle = INK; c.lineWidth = 1; c.strokeRect(-size / 2, -size / 3, size, size * 0.66); }
      else if (p.shape === 'flake') { c.rotate(p.rot); c.strokeStyle = p.color; c.lineWidth = 1.8; c.lineCap = 'round'; for (let i = 0; i < 3; i++) { c.rotate(Math.PI / 3); c.beginPath(); c.moveTo(-size / 2, 0); c.lineTo(size / 2, 0); c.stroke(); } }
      else { c.rotate(p.rot); c.fillStyle = p.color; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? size * 0.42 : size; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1; c.stroke(); }
      c.restore();
    }
    this.parts = this.parts.filter(p => p.t < p.life);
  }

  private drawFloaters(c: Ctx, dt: number): void {
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const f of this.floaters) {
      f.t += dt;
      const k = Math.min(1, f.t / 0.9);
      const pop = f.t < 0.12 ? 0.6 + (f.t / 0.12) * 0.6 : 1.2 - Math.min(0.2, (f.t - 0.12) * 2);
      c.save(); c.globalAlpha = Math.min(1, (1 - k) * 2.5);
      c.font = `800 ${f.size * pop}px system-ui, sans-serif`;
      c.lineWidth = 3.5; c.strokeStyle = INK; c.strokeText(f.text, f.x, f.y - k * 34);
      c.fillStyle = f.color; c.fillText(f.text, f.x, f.y - k * 34);
      c.restore();
    }
    this.floaters = this.floaters.filter(f => f.t < 0.9);
  }

  // ---------- minimap (its own small canvas)

  drawMinimap(mc: Ctx, w: number, h: number, s: GameState): void {
    mc.clearRect(0, 0, w, h);
    mc.drawImage(this.bg, 0, 0, w, h);
    const k = h / WORLD_H;
    for (const u of s.units) {
      const p = u;
      mc.fillStyle = TEAM[u.owner].main; mc.strokeStyle = '#FFFFFF'; mc.lineWidth = 0.8;
      mc.beginPath(); mc.arc(p.x * k, p.y * k, 2.6, 0, Math.PI * 2); mc.fill(); mc.stroke();
    }
    if (this.viewH < WORLD_H) {
      mc.strokeStyle = '#FFFFFF'; mc.lineWidth = 2;
      mc.strokeRect(1, this.camY * k + 1, w - 2, Math.max(8, this.viewH * k - 2));
    }
  }
}
