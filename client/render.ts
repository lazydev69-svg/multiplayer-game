// Draws one frame: the map, forts, buildings, soldiers, effects, the build ring and the minimap.
// The renderer reads the game state and never changes it.

import { BUILDINGS, BUILDING_ORDER, RULES, SPELLS, BuildingType, SpellType } from '../sim/data';
import { Building, GameEvent, GameState, PlayerId, Unit, dirOf, sellValue, suddenDeath, upgradeCost } from '../sim/sim';
import { INK, SOLDIER_H, SOLDIER_W, TEAM, drawBuilding, drawGate, drawIcon, drawSoldier, paintBackground, rr } from './art';
import { GATE_X, PLOT_R, WALL_Y, WORLD_H, WORLD_W, nearestRoad, plotPos, roadPoint, roadScale } from './map';

type Ctx = CanvasRenderingContext2D;

interface Fx { kind: 'shot' | 'orb' | 'ring' | 'puff' | 'spark' | 'meteor'; x0: number; y0: number; x1: number; y1: number; t: number; life: number; color: string; r?: number }

export interface RingItem { kind: BuildingType | 'upgrade' | 'sell'; x: number; y: number; label: string; sub: string; enabled: boolean }
export interface Ring { plot: number; x: number; y: number; items: RingItem[]; title: string }

const SPELL_COLOR: Record<SpellType, string> = { ulka: '#F2552C', amrit: '#3FB86B', hima: '#6CC8F2' };
const RING_R = 82;
const ITEM_R = 27;
const SHORT: Record<BuildingType, string> = { barracks: 'Soldier', archery: 'Archer', stable: 'Cavalry', ashram: 'Sage', gajshala: 'Elephant', mine: 'Mine' };

export class Renderer {
  private bg: HTMLCanvasElement;
  private fx: Fx[] = [];
  private prevX = new Map<number, number>();
  private curX = new Map<number, number>();
  private attackAt = new Map<number, number>();
  private shake = [0, 0];
  private clock = 0;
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

  reset(): void {
    this.fx = []; this.prevX.clear(); this.curX.clear(); this.attackAt.clear(); this.shake = [0, 0];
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
  /** Canvas pixel -> map point. */
  toMap(px: number, py: number): { x: number; y: number } { return { x: px / this.scale, y: py / this.scale + this.camY - this.offY }; }

  // ---------- sim events -> effects

  private unitPos(u: Unit, x = u.x): { x: number; y: number; flip: number } {
    const p = roadPoint(x);
    const side = ((u.id * 37) % 5 - 2) * 7;
    const dir = dirOf(u.owner);
    const fx = p.tx * dir;
    return { x: p.x - p.ty * side, y: p.y + p.tx * side, flip: Math.abs(fx) > 0.25 ? Math.sign(fx) : (u.owner === 0 ? 1 : -1) };
  }

  afterStep(s: GameState, events: GameEvent[]): void {
    this.prevX = this.curX;
    this.curX = new Map();
    for (const u of s.units) this.curX.set(u.id, u.x);
    const pos = (id: number): [number, number] | null => {
      const u = s.units.find(v => v.id === id);
      if (!u) return null;
      const q = this.unitPos(u);
      return [q.x, q.y - 16];
    };
    for (const e of events) {
      if (e.type === 'attack') {
        this.attackAt.set(e.from, this.clock);
        const a = pos(e.from), b = pos(e.to);
        if (a && b && e.ranged) {
          const orb = s.units.find(v => v.id === e.from)!.type === 'tapasvi';
          this.fx.push({ kind: orb ? 'orb' : 'shot', x0: a[0], y0: a[1], x1: b[0], y1: b[1], t: 0, life: orb ? 0.3 : 0.2, color: orb ? '#FFE27A' : INK });
        } else if (b) this.fx.push({ kind: 'spark', x0: b[0], y0: b[1], x1: 0, y1: 0, t: 0, life: 0.15, color: '#FFFFFF' });
      } else if (e.type === 'gateHit') {
        this.attackAt.set(e.from, this.clock);
        const victim = (1 - e.owner) as PlayerId;
        this.shake[victim] = 0.25;
        this.fx.push({ kind: 'spark', x0: GATE_X + (Math.random() - 0.5) * 40, y0: WALL_Y[victim] + 4, x1: 0, y1: 0, t: 0, life: 0.2, color: '#FFE9B0' });
      } else if (e.type === 'gateShot') {
        const b = pos(e.to);
        if (b) this.fx.push({ kind: 'shot', x0: GATE_X + (e.to % 2 ? 62 : -62), y0: WALL_Y[e.owner] - 40, x1: b[0], y1: b[1], t: 0, life: 0.22, color: INK });
      } else if (e.type === 'death') {
        const p = roadPoint(e.x);
        this.fx.push({ kind: 'puff', x0: p.x, y0: p.y - 10, x1: 0, y1: 0, t: 0, life: 0.45, color: TEAM[e.owner].light });
      } else if (e.type === 'spawn') {
        const q = plotPos(e.owner, e.plot);
        this.fx.push({ kind: 'spark', x0: q.x, y0: q.y - 30, x1: 0, y1: 0, t: 0, life: 0.25, color: TEAM[e.owner].light });
      } else if (e.type === 'built') {
        const q = plotPos(e.owner, e.plot);
        this.fx.push({ kind: 'puff', x0: q.x, y0: q.y - 10, x1: 0, y1: 0, t: 0, life: 0.5, color: '#FFFFFF' });
      } else if (e.type === 'spell') {
        const p = roadPoint(e.x);
        const r = roadScale(SPELLS[e.spell].radius);
        if (e.spell === 'ulka') this.fx.push({ kind: 'meteor', x0: p.x + 160, y0: p.y - 320, x1: p.x, y1: p.y, t: 0, life: 0.35, color: SPELL_COLOR.ulka, r });
        this.fx.push({ kind: 'ring', x0: p.x, y0: p.y, x1: 0, y1: 0, t: e.spell === 'ulka' ? -0.3 : 0, life: 0.7, color: SPELL_COLOR[e.spell], r });
      }
    }
  }

  // ---------- build ring

  ringFor(s: GameState, me: PlayerId, plot: number): Ring {
    const q = plotPos(me, plot);
    const b = s.players[me].plots[plot];
    const gold = s.players[me].gold;
    const f = this.ringK;
    const reach = (RING_R + ITEM_R) * f;
    const cx = Math.max(reach + 6, Math.min(WORLD_W - reach - 6, q.x));
    const cy = Math.max(this.camY - this.offY + reach + 60 * f, Math.min(WORLD_H - reach - 22 * f, q.y - 14));
    const items: RingItem[] = [];
    if (!b) {
      BUILDING_ORDER.forEach((kind, i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / BUILDING_ORDER.length;
        const cost = BUILDINGS[kind].cost;
        items.push({ kind, x: cx + Math.cos(a) * RING_R * f, y: cy + Math.sin(a) * RING_R * f, label: String(cost), sub: SHORT[kind], enabled: gold >= cost });
      });
      return { plot, x: cx, y: cy, items, title: 'Build' };
    }
    const up = upgradeCost(b);
    items.push({ kind: 'upgrade', x: cx - 50 * f, y: cy - 52 * f, label: up === null ? 'MAX' : String(up), sub: 'Upgrade', enabled: up !== null && gold >= up && b.buildLeft <= 0 });
    items.push({ kind: 'sell', x: cx + 50 * f, y: cy - 52 * f, label: '+' + sellValue(b), sub: 'Sell', enabled: true });
    return { plot, x: cx, y: cy, items, title: `${BUILDINGS[b.type].name}  Lv ${b.level}` };
  }

  hitRing(ring: Ring, x: number, y: number): RingItem | null {
    for (const it of ring.items) if (Math.hypot(it.x - x, it.y - y) <= (ITEM_R + 6) * this.ringK) return it;
    return null;
  }

  private drawRing(c: Ctx, ring: Ring): void {
    const f = this.ringK;
    c.save();
    if (ring.items.length > 2) {
      c.strokeStyle = 'rgba(58,38,22,0.75)'; c.lineWidth = 7 * f; c.setLineDash([3 * f, 9 * f]); c.lineCap = 'round';
      c.beginPath(); c.arc(ring.x, ring.y, RING_R * f, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const it of ring.items) {
      c.save(); c.translate(it.x, it.y); c.scale(f, f);
      c.globalAlpha = it.enabled ? 1 : 0.6;
      c.fillStyle = 'rgba(30,20,10,0.35)'; c.beginPath(); c.arc(2, 3, ITEM_R, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(0, 0, ITEM_R, 0, Math.PI * 2); c.fillStyle = it.enabled ? '#6E6A70' : '#55525A'; c.fill(); c.lineWidth = 3; c.strokeStyle = INK; c.stroke();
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
    if (ring.items.length <= 2) {
      c.font = `800 ${14 * f}px system-ui, sans-serif`;
      c.strokeStyle = INK; c.lineWidth = 4 * f; c.strokeText(ring.title, ring.x, ring.y - 96 * f);
      c.fillStyle = '#FFFFFF'; c.fillText(ring.title, ring.x, ring.y - 96 * f);
    }
    c.restore();
  }

  // ---------- frame

  draw(s: GameState, alpha: number, dt: number, me: PlayerId, ring: Ring | null, aim: { spell: SpellType; x: number; y: number } | null, hintPlots: boolean): void {
    const c = this.ctx;
    this.clock += dt;
    this.layout();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#2E5E2A'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(this.scale, 0, 0, this.scale, 0, (this.offY - this.camY) * this.scale);

    // Only the visible slice of the pre-painted map is copied.
    const top = Math.max(0, Math.floor(this.camY)), h = Math.min(WORLD_H - top, Math.ceil(this.viewH) + 2);
    c.drawImage(this.bg, 0, top, WORLD_W, h, 0, top, WORLD_W, h);
    if (suddenDeath(s)) { c.fillStyle = 'rgba(150,30,20,0.16)'; c.fillRect(0, top, WORLD_W, h); }

    // Enemy fort first (it is further away), then mine.
    for (const p of [1, 0] as PlayerId[]) {
      this.shake[p] = Math.max(0, this.shake[p] - dt);
      const pl = s.players[p];
      pl.plots.forEach((b, i) => { if (b) this.drawPlot(c, b, p, i); });
      drawGate(c, p, pl.gateHp / RULES.gateHp, this.shake[p] > 0 ? Math.sin(this.clock * 90) * 3 : 0, this.clock);
    }

    // Empty plots of mine pulse until the player has built something.
    if (hintPlots) {
      const k = 0.5 + 0.5 * Math.sin(this.clock * 4);
      s.players[me].plots.forEach((b, i) => {
        if (b) return;
        const q = plotPos(me, i);
        c.strokeStyle = `rgba(255,210,63,${0.5 + k * 0.5})`; c.lineWidth = 4;
        c.beginPath(); c.ellipse(q.x, q.y, PLOT_R + 2 + k * 4, (PLOT_R + 2 + k * 4) * 0.62, 0, 0, Math.PI * 2); c.stroke();
        c.fillStyle = `rgba(255,210,63,${0.75 + k * 0.25})`;
        c.beginPath(); c.moveTo(q.x - 9, q.y - 2); c.lineTo(q.x - 2.5, q.y - 2); c.lineTo(q.x - 2.5, q.y - 9); c.lineTo(q.x + 2.5, q.y - 9); c.lineTo(q.x + 2.5, q.y - 2); c.lineTo(q.x + 9, q.y - 2); c.lineTo(q.x + 9, q.y + 3); c.lineTo(q.x + 2.5, q.y + 3); c.lineTo(q.x + 2.5, q.y + 10); c.lineTo(q.x - 2.5, q.y + 10); c.lineTo(q.x - 2.5, q.y + 3); c.lineTo(q.x - 9, q.y + 3); c.closePath(); c.fill();
      });
    }

    if (aim) {
      const near = nearestRoad(aim.x, aim.y);
      const p = roadPoint(near.s);
      const r = roadScale(SPELLS[aim.spell].radius);
      c.fillStyle = SPELL_COLOR[aim.spell]; c.globalAlpha = 0.28; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 0.95; c.strokeStyle = SPELL_COLOR[aim.spell]; c.lineWidth = 3; c.setLineDash([10, 8]); c.lineDashOffset = -this.clock * 30;
      c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    }

    // Soldiers, furthest from the camera first.
    const list = s.units.map(u => {
      const prev = this.prevX.get(u.id) ?? u.x;
      const x = prev + (u.x - prev) * alpha;
      return { u, q: this.unitPos(u, x), moving: Math.abs(u.x - prev) > 0.01 };
    }).sort((a, b) => a.q.y - b.q.y);
    for (const { u, q, moving } of list) {
      if (q.y < this.camY - this.offY - 80 || q.y > this.camY - this.offY + this.viewH + 110) continue;
      this.drawUnit(c, u, q.x, q.y, q.flip, moving);
    }

    this.drawFx(c, dt);
    if (ring) this.drawRing(c, ring);
  }

  private drawPlot(c: Ctx, b: Building, p: PlayerId, i: number): void {
    const q = plotPos(p, i);
    drawBuilding(c, b.type, p, q.x, q.y, b.level, b.buildLeft, this.clock);
    const def = BUILDINGS[b.type];
    let frac = -1, color = '#FFD23F';
    if (b.buildLeft > 0) frac = 1 - b.buildLeft / def.buildTime;
    else if (def.unit) { frac = 1 - b.spawnLeft / (def.spawnEvery * RULES.levelSpawnFactor[b.level - 1]); color = TEAM[p].light; }
    if (frac >= 0) {
      c.fillStyle = 'rgba(40,25,12,0.7)'; rr(c, q.x - 24, q.y + 20, 48, 7, 3.5); c.fill();
      c.fillStyle = color; rr(c, q.x - 23, q.y + 21, Math.max(3, 46 * Math.max(0, Math.min(1, frac))), 5, 2.5); c.fill();
    }
  }

  private drawUnit(c: Ctx, u: Unit, x: number, y: number, flip: number, moving: boolean): void {
    const since = this.clock - (this.attackAt.get(u.id) ?? -9);
    const lunge = since < 0.18 ? Math.sin((since / 0.18) * Math.PI) * 7 : 0;
    const bob = moving ? Math.abs(Math.sin(this.clock * 12 + u.id)) * 2 : 0;
    const k = 0.62 * (1 + (u.level - 1) * 0.06);
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(50,30,15,0.28)'; c.beginPath(); c.ellipse(0, 1, SOLDIER_W[u.type] * 0.5, 4.5, 0, 0, Math.PI * 2); c.fill();
    if (u.slowLeft > 0) { c.fillStyle = 'rgba(108,200,242,0.6)'; c.beginPath(); c.ellipse(0, 0, SOLDIER_W[u.type] * 0.6, 6, 0, 0, Math.PI * 2); c.fill(); }
    c.save();
    c.scale(flip * k, k);
    c.translate(lunge, -bob);
    drawSoldier(c, u.type, u.owner, moving ? this.clock : 0, u.id);
    c.restore();
    if (u.hp < u.maxHp) {
      const w = SOLDIER_W[u.type] * 0.9, top = -SOLDIER_H[u.type] * k - 8;
      c.fillStyle = 'rgba(40,20,10,0.7)'; c.fillRect(-w / 2 - 1, top - 1, w + 2, 5.5);
      c.fillStyle = u.hp / u.maxHp > 0.4 ? '#58C46A' : '#E5533C'; c.fillRect(-w / 2, top, w * Math.max(0, u.hp / u.maxHp), 3.5);
    }
    c.restore();
  }

  private drawFx(c: Ctx, dt: number): void {
    for (const f of this.fx) {
      f.t += dt;
      if (f.t < 0) continue;
      const k = Math.min(1, f.t / f.life);
      c.save();
      if (f.kind === 'shot' || f.kind === 'orb') {
        const x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 22;
        if (f.kind === 'orb') { c.fillStyle = f.color; c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill(); c.fillStyle = '#FFF'; c.beginPath(); c.arc(x, y, 2.5, 0, Math.PI * 2); c.fill(); }
        else { const a = Math.atan2(f.y1 - f.y0, f.x1 - f.x0); c.strokeStyle = f.color; c.lineWidth = 2.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.cos(a) * 12, y - Math.sin(a) * 12); c.stroke(); }
      } else if (f.kind === 'meteor') {
        const x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k;
        c.strokeStyle = 'rgba(255,170,60,0.7)'; c.lineWidth = 16; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 50, y - 100); c.stroke();
        c.fillStyle = '#F2552C'; c.beginPath(); c.arc(x, y, 18, 0, Math.PI * 2); c.fill(); c.lineWidth = 2.5; c.strokeStyle = INK; c.stroke();
        c.fillStyle = '#FFD23F'; c.beginPath(); c.arc(x - 3, y + 3, 9, 0, Math.PI * 2); c.fill();
      } else if (f.kind === 'ring') {
        c.globalAlpha = (1 - k) * 0.75; c.fillStyle = f.color; c.beginPath(); c.arc(f.x0, f.y0, f.r! * (0.35 + 0.65 * k), 0, Math.PI * 2); c.fill();
        c.globalAlpha = 1 - k; c.strokeStyle = '#FFFFFF'; c.lineWidth = 4; c.beginPath(); c.arc(f.x0, f.y0, f.r! * (0.35 + 0.65 * k), 0, Math.PI * 2); c.stroke();
      } else if (f.kind === 'puff') {
        c.globalAlpha = 1 - k; c.fillStyle = f.color;
        for (let i = 0; i < 5; i++) { const a = i * 1.3; c.beginPath(); c.arc(f.x0 + Math.cos(a) * 20 * k, f.y0 - Math.sin(a) * 14 * k - 16 * k, 7 * (1 - k * 0.5), 0, Math.PI * 2); c.fill(); }
      } else if (f.kind === 'spark') {
        c.globalAlpha = 1 - k; c.strokeStyle = f.color; c.lineWidth = 2.5; c.lineCap = 'round';
        for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.6; c.beginPath(); c.moveTo(f.x0 + Math.cos(a) * 4, f.y0 + Math.sin(a) * 4); c.lineTo(f.x0 + Math.cos(a) * (7 + 9 * k), f.y0 + Math.sin(a) * (7 + 9 * k)); c.stroke(); }
      }
      c.restore();
    }
    this.fx = this.fx.filter(f => f.t < f.life);
  }

  // ---------- minimap (its own small canvas)

  drawMinimap(mc: Ctx, w: number, h: number, s: GameState): void {
    mc.clearRect(0, 0, w, h);
    mc.drawImage(this.bg, 0, 0, w, h);
    const k = h / WORLD_H;
    for (const u of s.units) {
      const p = roadPoint(u.x);
      mc.fillStyle = TEAM[u.owner].main; mc.strokeStyle = '#FFFFFF'; mc.lineWidth = 0.8;
      mc.beginPath(); mc.arc(p.x * k, p.y * k, 2.6, 0, Math.PI * 2); mc.fill(); mc.stroke();
    }
    if (this.viewH < WORLD_H) {
      mc.strokeStyle = '#FFFFFF'; mc.lineWidth = 2;
      mc.strokeRect(1, this.camY * k + 1, w - 2, Math.max(8, this.viewH * k - 2));
    }
  }
}
