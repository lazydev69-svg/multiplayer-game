// Browser entry point: menu, game loop, input. The match itself is run by ../sim.
//
// The loop only ever talks to a "driver": something that takes my commands and hands back the
// state after each step. Today the only driver is LocalDriver, which runs the sim in the browser
// against the computer. Online play adds a second driver that sends commands to the server and
// receives states, and nothing else in this file has to change.

import { BUILDINGS, BuildingType, Kit, RESEARCH, ResearchId, REWARDS, RULES, TOWERS, TowerType, UNLOCKS, UnlockDef, SPELLS, SPELL_ORDER, SpellType } from '../sim/data';
import { MAPS, MAP_ORDER, MapId } from '../sim/maps';
import { Bot, Difficulty, createBot } from '../sim/bot';
import { GameEvent, GameState, Input, PlayerId, createGame, incomeOf, spellCooldown, spellUpCost, step, suddenDeath } from '../sim/sim';
import { buy, kit, mapOpen, owns, profile, resetProfile, settle } from './profile';
import { drawIcon } from './art';
import { holdPosts, MAP, PLOT_R, WALL_Y, WORLD_H, WORLD_W, plotPos, setMap, towerPos } from './map';
import { Renderer, Ring } from './render';

interface Driver {
  readonly me: PlayerId;
  state: GameState;
  send(input: Input): void;
  /** Advance by real time; calls onStep after every simulation step. Returns 0..1 progress into the next step. */
  advance(dt: number, onStep: (events: GameEvent[]) => void): number;
}

class LocalDriver implements Driver {
  readonly me: PlayerId = 0;
  state: GameState;
  private pending: Input[] = [];
  private acc = 0;
  private bot: Bot;
  // The computer plays with the same kit as the player, so a new player is never out-teched.
  constructor(difficulty: Difficulty, map: MapId, kit: Kit) { this.state = createGame(map, [kit, kit]); this.bot = createBot(1, difficulty, (Date.now() % 100000) + 1); }
  send(input: Input): void { this.pending.push(input); }
  advance(dt: number, onStep: (events: GameEvent[]) => void): number {
    const stepLen = 1 / RULES.tickRate;
    this.acc += Math.min(dt, 0.5);
    while (this.acc >= stepLen && this.state.winner === null) {
      const events = step(this.state, [this.pending, this.bot.think(this.state)]);
      this.pending = [];
      this.acc -= stepLen;
      onStep(events);
    }
    return this.state.winner === null ? this.acc / stepLen : 1;
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('map');
const ctx = canvas.getContext('2d')!;
const mini = $<HTMLCanvasElement>('mini');
const miniCtx = mini.getContext('2d')!;
const renderer = new Renderer(ctx, canvas);

let driver: Driver | null = null;
let difficulty: Difficulty = 'normal';
let mapChoice: MapId = 'rajpath';
let roadChoice: (number | null)[] = [];   // per plot: a road picked in the build menu, or null for that plot's default
const roadFor = (plot: number) => roadChoice[plot] ?? MAP.plots[plot].route;
let armed: SpellType | null = null;
let ring: Ring | null = null;
let aim = { x: WORLD_W / 2, y: WORLD_H / 2 };
let paused = false;
let speed = 1;
let last = performance.now();
let everBuilt = false;
let resultShown = false;
let endedAt = -1;   // when the match ended, so the camera can show the fallen gate before the result card
const stats = { built: 0, trained: 0, destroyed: 0, lost: 0 };

// ---------- sizing

function resize(): void {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  renderer.dpr = dpr;
  canvas.width = Math.max(2, Math.round(r.width * dpr));
  canvas.height = Math.max(2, Math.round(r.height * dpr));
  renderer.layout();
  $('minibox').hidden = renderer.viewH >= WORLD_H;
}
new ResizeObserver(resize).observe(canvas);

function eventToMap(e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  return renderer.toMap(((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height);
}

// ---------- spells

const spellBtns = new Map<SpellType, { el: HTMLButtonElement; cd: HTMLElement; veil: HTMLElement; lv: HTMLElement; up: HTMLButtonElement; cost: HTMLElement }>();
SPELL_ORDER.forEach((sp, i) => {
  const row = document.createElement('div');
  row.className = 'spellrow';
  row.innerHTML = `<button class="spell ${sp}" title="${SPELLS[sp].name}: ${SPELLS[sp].role} (key ${i + 1})"><span class="glyph"></span><span class="veil"></span><span class="nm">${SPELLS[sp].name}</span><span class="lv"></span><span class="cd"></span></button><button class="up" title="Upgrade ${SPELLS[sp].name}">▲<b></b></button>`;
  const el = row.querySelector('.spell') as HTMLButtonElement, up = row.querySelector('.up') as HTMLButtonElement;
  el.addEventListener('click', () => { armed === sp ? disarm() : arm(sp); });
  up.addEventListener('click', () => { driver?.send({ type: 'spellUp', spell: sp }); });
  $('spells').appendChild(row);
  spellBtns.set(sp, { el, up, cd: el.querySelector('.cd') as HTMLElement, veil: el.querySelector('.veil') as HTMLElement, lv: el.querySelector('.lv') as HTMLElement, cost: up.querySelector('b') as HTMLElement });
});

function arm(sp: SpellType): void {
  const me = driver?.state.players[driver.me];
  if (!me || !me.kit.spells.includes(sp) || me.spellCd[sp] > 0) return;
  armed = sp; ring = null;
  hint(`Tap the map to cast ${SPELLS[sp].name}`);
}
function disarm(): void { armed = null; hint(''); }
function hint(text: string): void { $('hint').textContent = text; $('hint').hidden = !text; }

// ---------- pointer: drag pans the map, a tap acts

let down: { x: number; y: number; cam: number; moved: boolean } | null = null;
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  down = { x: e.clientX, y: e.clientY, cam: renderer.camY, moved: false };
  aim = eventToMap(e);
});
canvas.addEventListener('pointermove', e => {
  aim = eventToMap(e);
  if (!down) return;
  const dy = e.clientY - down.y;
  if (!down.moved && Math.hypot(e.clientX - down.x, dy) > 9) down.moved = true;
  if (down.moved) {
    const r = canvas.getBoundingClientRect();
    renderer.camY = down.cam - (dy / r.height) * renderer.viewH;
    renderer.layout();
  }
});
canvas.addEventListener('pointerup', e => {
  const wasTap = down && !down.moved;
  down = null;
  if (wasTap) tap(eventToMap(e));
});
canvas.addEventListener('pointercancel', () => { down = null; });
canvas.addEventListener('wheel', e => { e.preventDefault(); renderer.pan(e.deltaY * 0.9); }, { passive: false });

function tap(p: { x: number; y: number }): void {
  if (!driver || driver.state.winner !== null) return;
  const s = driver.state, me = driver.me;
  if (armed) {
    driver.send({ type: 'spell', spell: armed, x: p.x, y: p.y });
    disarm();
    return;
  }
  if (ring) {
    const it = renderer.hitRing(ring, p.x, p.y);
    if (it) {
      if (!it.enabled) return;
      const i = ring.index;
      if (it.kind === 'lane0' || it.kind === 'lane1') {
        // Switch road: a finished building re-routes its soldiers; an empty plot remembers it for what gets built there.
        const next = ((it.kind === 'lane0' ? 0 : 1) + 1) % MAP.routes.length;
        if (s.players[me].plots[i]) driver.send({ type: 'route', plot: i, route: next });
        else roadChoice[i] = next;
        return;   // keep the menu open
      }
      if (it.kind === 'rush') { driver.send({ type: 'rush', plot: i }); return; }
      if (it.kind in RESEARCH) { driver.send({ type: 'research', plot: i, id: it.kind as ResearchId }); return; }
      if (ring.target === 'tower') {
        if (it.kind === 'upgrade') driver.send({ type: 'towerUp', slot: i });
        else if (it.kind === 'sell') driver.send({ type: 'towerSell', slot: i });
        else if (it.kind === 'watch' || it.kind === 'agni') { driver.send({ type: 'tower', slot: i, tower: it.kind }); everBuilt = true; stats.built++; }
      } else if (it.kind === 'upgrade') driver.send({ type: 'upgrade', plot: i });
      else if (it.kind === 'sell') driver.send({ type: 'sell', plot: i });
      else if (it.kind in BUILDINGS) { driver.send({ type: 'build', plot: i, building: it.kind as BuildingType, route: roadFor(i) }); everBuilt = true; stats.built++; }
      ring = null;
      return;
    }
    ring = null;
  }
  if (tapPost(p)) return;
  for (let i = 0; i < s.players[me].towers.length; i++) {
    const q = towerPos(me, i);
    if (Math.abs(p.x - q.x) < 30 && p.y > q.y - 110 && p.y < q.y + 30) { ring = renderer.towerRingFor(s, me, i); return; }
  }
  for (let i = 0; i < MAP.plots.length; i++) {
    const q = plotPos(me, i);
    const built = s.players[me].plots[i] !== null;
    const hit = built ? Math.abs(p.x - q.x) < 44 && p.y > q.y - 78 && p.y < q.y + 24 : Math.hypot(p.x - q.x, (p.y - q.y) / 0.7) < PLOT_R + 8;
    if (hit) { ring = renderer.ringFor(s, me, i, roadFor(i)); return; }
  }
}

mini.addEventListener('pointerdown', e => {
  const r = mini.getBoundingClientRect();
  renderer.centreOn(((e.clientY - r.top) / r.height) * WORLD_H);
});

window.addEventListener('keydown', e => {
  if (!driver) return;
  const k = e.key.toLowerCase();
  if (k === 'arrowup' || k === 'w') renderer.pan(-70);
  else if (k === 'arrowdown' || k === 's') renderer.pan(70);
  else if (e.repeat) return;
  else if (k >= '1' && k <= '4') { const sp = SPELL_ORDER[Number(k) - 1]; armed === sp ? disarm() : arm(sp); }
  else if (k === 'h') toggleHold();
  else if (k === 'escape') { disarm(); ring = null; }
  else if (k === 'p') togglePause();
  else if (k === ' ') { e.preventDefault(); renderer.centreOn(renderer.camY + renderer.viewH / 2 > WORLD_H / 2 ? WALL_Y[1] : WALL_Y[0] + 150); }
});

// ---------- screens

function show(id: 'menu' | 'result' | 'shop' | null): void {
  $('menu').hidden = id !== 'menu';
  $('result').hidden = id !== 'result';
  $('shop').hidden = id !== 'shop';
  $('hud').hidden = id === 'menu' || id === 'shop';
}

function start(): void {
  if (!mapOpen(mapChoice)) mapChoice = MAP_ORDER[0];
  const myKit = kit();
  driver = new LocalDriver(difficulty, mapChoice, myKit);
  for (const [sp, b] of spellBtns) (b.el.parentElement as HTMLElement).hidden = !myKit.spells.includes(sp);
  setMap(mapChoice); renderer.repaint();
  roadChoice = [];
  renderer.reset(); resize();
  disarm(); ring = null;
  paused = false; speed = 1; $('speed').textContent = '▶▶'; $('speed').classList.remove('on');
  everBuilt = false; resultShown = false; endedAt = -1;
  holding = false; paintHold();
  stats.built = stats.trained = stats.destroyed = stats.lost = 0;
  hint(MAP.routes.length > 1 ? 'Build on a plot. Each plot has a default road; the flag in its menu changes it' : 'Tap a glowing plot inside your fort to build');
  show(null);
}

let holding = false;
/** The big button: gather every road at the gate, or release every hold (forward posts too). */
function toggleHold(): void {
  if (!driver || driver.state.winner !== null) return;
  holding = !holding;
  driver.send({ type: 'hold', on: holding });
  paintHold();
}
/** Tapping a forward flag on the map holds (or releases) just the roads that pass it. */
function tapPost(p: { x: number; y: number }): boolean {
  const s = driver!.state, me = driver!.me;
  for (const post of holdPosts(me)) {
    if (post.point === 0 || Math.hypot(p.x - post.x, p.y - (post.y - 12)) > 40) continue;
    const on = !post.routes.some(r => s.players[me].hold[r] === post.point);
    for (const r of post.routes) driver!.send({ type: 'hold', on, route: r, point: post.point });
    const left = s.players[me].hold.some((h, r) => h >= 0 && !post.routes.includes(r));
    holding = on || left; paintHold();
    hint(on ? (post.kind === 'bridge' ? 'Holding the bridge. Archers here hit both roads' : 'Holding here. Tap the flag again to release') : 'Released');
    return true;
  }
  return false;
}
function paintHold(): void {
  $('hold').classList.toggle('on', holding);
  $('hold-label').textContent = holding ? 'CHARGE!' : 'HOLD';
  $('hold-sub').textContent = holding ? 'army is gathering' : 'gather the army';
}

function togglePause(): void {
  if (!driver || driver.state.winner !== null) return;
  paused = !paused;
  $('pause').textContent = paused ? '▶' : 'II';
}

const mapBtns = new Map<MapId, HTMLButtonElement>();
MAP_ORDER.forEach(id => {
  const b = document.createElement('button');
  b.addEventListener('click', () => {
    mapChoice = id;
    paintMenu();
    // Show the chosen map behind the menu.
    setMap(id); renderer.repaint(); idle = createGame(id);
  });
  mapBtns.set(id, b);
  $('maps').appendChild(b);
});

/** Menu state that depends on progress: coins, which maps are open, medals. */
function paintMenu(): void {
  $('coins').textContent = String(profile.coins);
  const left = UNLOCKS.filter(u => !owns(u.id));
  $('shop-open').textContent = left.some(u => u.cost <= profile.coins) ? 'Shop  •  new!' : 'Shop';
  for (const [id, b] of mapBtns) {
    const open = mapOpen(id), best = profile.best[id] ?? 0;
    b.className = 'pill map' + (id === mapChoice ? ' on' : '');
    b.disabled = !open;
    b.innerHTML = `${MAPS[id].name}<small>${open ? MAPS[id].blurb : 'Win the map before to open'}</small><span class="medal">${open ? '★'.repeat(best) + '☆'.repeat(3 - best) : '🔒'}</span>`;
  }
}

// ---------- shop

let shopTab: UnlockDef['tab'] = 'units';
const nameOf = (u: UnlockDef) => (u.kind === 'building' ? BUILDINGS[u.id as BuildingType] : u.kind === 'tower' ? TOWERS[u.id as TowerType] : SPELLS[u.id as SpellType]);
function paintShop(): void {
  $('shop-coins').textContent = String(profile.coins);
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach(t => t.classList.toggle('on', t.dataset.tab === shopTab));
  const list = $('shop-list');
  list.innerHTML = '';
  for (const u of UNLOCKS.filter(o => o.tab === shopTab)) {
    const def = nameOf(u), have = owns(u.id);
    const item = document.createElement('div');
    item.className = 'item' + (have ? ' have' : '');
    const icon = u.kind === 'spell' ? `<span class="ic spell ${u.id}"><span class="glyph"></span></span>` : '<canvas class="ic" width="96" height="96"></canvas>';
    item.innerHTML = `${icon}<div class="txt"><b>${def.name}</b><span>${def.role}</span></div><button class="buy"${have || profile.coins < u.cost ? ' disabled' : ''}>${have ? 'Owned' : `<i class="coin">●</i> ${u.cost}`}</button>`;
    const cv = item.querySelector('canvas');
    if (cv) {
      const c = cv.getContext('2d')!;
      c.fillStyle = '#5A5560'; c.beginPath(); c.arc(48, 48, 44, 0, Math.PI * 2); c.fill();
      drawIcon(c, u.id as BuildingType | TowerType, 48, 48, 3);
    }
    (item.querySelector('.buy') as HTMLButtonElement).addEventListener('click', () => { if (buy(u.id)) { paintShop(); paintMenu(); } });
    list.appendChild(item);
  }
}
document.querySelectorAll<HTMLElement>('[data-tab]').forEach(t => t.addEventListener('click', () => { shopTab = t.dataset.tab as UnlockDef['tab']; paintShop(); }));
$('shop-open').addEventListener('click', () => { paintShop(); show('shop'); });
$('shop-close').addEventListener('click', () => { paintMenu(); show('menu'); });
$('shop-reset').addEventListener('click', () => {
  const b = $('shop-reset');
  if (b.dataset.sure) { resetProfile(); delete b.dataset.sure; b.textContent = 'Reset progress'; paintShop(); paintMenu(); }
  else { b.dataset.sure = '1'; b.textContent = 'Tap again to erase coins and unlocks'; }
});

document.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach(b => {
  b.addEventListener('click', () => {
    difficulty = b.dataset.diff as Difficulty;
    document.querySelectorAll('[data-diff]').forEach(o => o.classList.toggle('on', o === b));
  });
});
$('play').addEventListener('click', start);
$('rematch').addEventListener('click', start);
$('tomenu').addEventListener('click', () => { driver = null; paintMenu(); show('menu'); });
$('toshop').addEventListener('click', () => { driver = null; paintMenu(); paintShop(); show('shop'); });
$('nextmap').addEventListener('click', () => { const next = MAP_ORDER[(MAP_ORDER.indexOf(mapChoice) + 1) % MAP_ORDER.length]; if (mapOpen(next)) mapChoice = next; paintMenu(); start(); });
$('quit').addEventListener('click', () => { driver = null; paintMenu(); show('menu'); });
$('pause').addEventListener('click', togglePause);
$('hold').addEventListener('click', toggleHold);
$('speed').addEventListener('click', () => { speed = speed === 1 ? 2 : 1; $('speed').classList.toggle('on', speed === 2); });

function showResult(s: GameState, me: PlayerId): void {
  resultShown = true; ring = null; disarm();
  const won = s.winner === me, draw = s.winner === 'draw';
  $('result-title').textContent = draw ? 'Draw' : won ? 'Vijay!' : 'Parajay';
  $('result-title').className = draw ? '' : won ? 'won' : 'lost';
  const gate = Math.round((s.players[me].gateHp / RULES.gateHp) * 100);
  const stars = won ? (gate >= 75 ? 3 : gate >= 40 ? 2 : 1) : 0;
  $('stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  const m = Math.floor(s.time / 60), sec = Math.floor(s.time % 60);
  $('result-sub').textContent = draw ? 'Both gates fell together.' : won ? 'The enemy gate is broken.' : 'Your gate has fallen.';
  $('st-time').textContent = `${m}:${String(sec).padStart(2, '0')}`;
  $('st-built').textContent = String(stats.built);
  $('st-trained').textContent = String(stats.trained);
  $('st-destroyed').textContent = String(stats.destroyed);
  $('st-gate').textContent = `${gate}%`;
  // Coins and progress.
  // A loss still pays a little, but only if you actually played (no coins for walking away).
  const pay = !won && !draw && stats.built === 0 ? { coins: 0, firstClear: false, opened: null } : settle(mapChoice, difficulty, draw ? 'draw' : won ? 'win' : 'loss', stars);
  $('st-coins').textContent = `+${pay.coins}`;
  $('result-note').textContent = pay.opened ? `New map open: ${MAPS[pay.opened].name}` : pay.firstClear ? `First win here on ${difficulty}: +${REWARDS.firstClear} bonus` : '';
  $('result-note').hidden = !$('result-note').textContent;
  const next = MAP_ORDER[(MAP_ORDER.indexOf(mapChoice) + 1) % MAP_ORDER.length];
  $('nextmap').hidden = !mapOpen(next);
  $('toshop').textContent = UNLOCKS.some(u => !owns(u.id) && u.cost <= profile.coins) ? `Shop  •  ${profile.coins} coins` : 'Shop';
  show('result');
  $('hud').hidden = true;
}

// ---------- loop

function onStep(d: Driver, events: GameEvent[]): void {
  renderer.afterStep(d.state, events);
  for (const e of events) {
    if (e.type === 'spawn' && e.owner === d.me) stats.trained++;
    if (e.type === 'death') { if (e.owner === d.me) stats.lost++; else stats.destroyed++; }
  }
}

function updateHud(s: GameState, me: PlayerId): void {
  const pl = s.players[me], foe = s.players[1 - me];
  $('gold').textContent = String(Math.floor(pl.gold));
  $('income').textContent = `+${incomeOf(s, me).toFixed(1).replace('.0', '')}/s`;
  $('hp-me').style.width = `${Math.max(0, (pl.gateHp / RULES.gateHp) * 100)}%`;
  $('hp-foe').style.width = `${Math.max(0, (foe.gateHp / RULES.gateHp) * 100)}%`;
  const m = Math.floor(s.time / 60), sec = Math.floor(s.time % 60);
  $('clock').textContent = `${m}:${String(sec).padStart(2, '0')}`;
  $('clock').classList.toggle('sd', suddenDeath(s));
  for (const [sp, b] of spellBtns) {
    const cd = pl.spellCd[sp];
    const wasCooling = b.el.disabled;
    b.el.disabled = cd > 0;
    b.cd.textContent = cd > 0 ? String(Math.ceil(cd)) : '';
    // The dark veil drains downward as the spell recharges.
    b.veil.style.height = `${Math.min(100, (cd / spellCooldown(s, me, sp)) * 100)}%`;
    if (wasCooling && cd <= 0) { b.el.classList.remove('ready'); void b.el.offsetWidth; b.el.classList.add('ready'); }
    b.el.classList.toggle('armed', armed === sp);
    b.lv.textContent = '★'.repeat(pl.spellLevel[sp]);
    const cost = spellUpCost(s, me, sp);
    b.up.hidden = cost === null;
    b.up.disabled = cost === null || pl.gold < cost;
    b.cost.textContent = cost === null ? '' : String(cost);
  }
  if (everBuilt && !armed && /^(Tap a glowing|Build on a plot)/.test($('hint').textContent ?? '')) hint('');
  if (suddenDeath(s) && !armed && !$('hint').textContent) hint('Pralay! Both gates are crumbling');
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const d = driver;
  if (d) {
    let alpha = 1;
    if (!paused) alpha = d.advance(dt * speed, ev => onStep(d, ev));
    if (ring) ring = ring.target === 'tower' ? renderer.towerRingFor(d.state, d.me, ring.index) : renderer.ringFor(d.state, d.me, ring.index, roadFor(ring.index));   // keep costs live
    renderer.draw(d.state, alpha, paused ? 0 : dt, d.me, ring, armed ? { spell: armed, x: aim.x, y: aim.y } : null, !everBuilt);
    if (!$('minibox').hidden) renderer.drawMinimap(miniCtx, mini.width, mini.height, d.state);
    updateHud(d.state, d.me);
    if (d.state.winner !== null && !resultShown) {
      // Hold on the falling gate for a moment before the result card.
      if (endedAt < 0) { endedAt = now; ring = null; disarm(); hint(''); }
      const loser = d.state.winner === 'draw' ? d.me : ((1 - (d.state.winner as number)) as PlayerId);
      renderer.glideTo(WALL_Y[loser], dt);
      if (now - endedAt > 1900) showResult(d.state, d.me);
    }
  } else {
    renderer.camY += dt * 18 * idleDir;
    if (renderer.camY <= 0 || renderer.camY >= WORLD_H - renderer.viewH) idleDir = -idleDir;
    renderer.draw(idle, 1, dt, 0, null, null, false);
  }
  requestAnimationFrame(frame);
}

let idleDir = -1;
let idle = createGame();
mini.width = 90; mini.height = 170;
resize();
show('menu');
requestAnimationFrame(frame);

paintMenu();
