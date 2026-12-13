// Emberline — a turn-based tactics campaign in three maps.
// Flow: title -> battle (initiative order, move + action per activation)
// -> upgrade draft -> next map. Enemy turns and the ?bot=1 self-play test
// share the planner in ai.js.
import { TILE, COLS, ROWS, CLASSES, HERO_ORDER, MAPS, UPGRADES } from "./data.js";
import { key, dist, unitAt, moveRange, pathTo, weaponRange, tilesInRange, threatTiles, lineBlocked, areaTiles, terrainChar } from "./board.js";
import { forecast, rollAttack } from "./combat.js";
import { planActivation } from "./ai.js";
import { drawBoard, loadSprites } from "./render.js";
import * as hud from "./hud.js";
import { sfx, setMuted, isMuted } from "./audio.js";

const params = new URLSearchParams(location.search);
const SHOT = params.get("shot");
const BOT = params.get("bot") === "1";
let rngState = (parseInt(params.get("seed") || "7", 10) >>> 0) || 7;
function rng() {
  rngState |= 0; rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, BOT ? ms / 16 : ms));

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");

const campaign = { upgrades: [], unlocked: 0, mapIndex: 0, results: [] };
try {
  const saved = JSON.parse(localStorage.getItem("emberline-save") || "null");
  if (saved) { campaign.unlocked = saved.unlocked || 0; campaign.upgrades = saved.upgrades || []; }
} catch { /* fresh start */ }
function saveCampaign() {
  try {
    localStorage.setItem("emberline-save", JSON.stringify({
      unlocked: campaign.unlocked, upgrades: campaign.upgrades,
    }));
  } catch { /* private mode */ }
}

const state = {
  map: MAPS[0], units: [], order: [], active: null, inspect: null,
  round: 1, phase: "title", busy: false, over: false,
  hover: null, hoverInBoard: false, moveTiles: null, attackTiles: null,
  healTiles: null, skillTiles: null, pathPreview: null,
  threatTiles: null, showThreat: false, shake: 0, time: 0,
  effects: { floaters: [], particles: [], projectiles: [], slashes: [] },
  mode: "move", canMove: true, canAct: true, undoPos: null, kills: 0,
  tutorialStep: 0,
};
window.__game = state;

function makeUnit(clsId, x, y) {
  const c = CLASSES[clsId];
  const unit = {
    clsId, name: c.name, cls: c.cls, sprite: c.sprite, team: c.team,
    x, y, px: x * TILE + TILE / 2, py: y * TILE + TILE / 2,
    hp: c.hp, maxHp: c.hp, atk: c.atk, def: c.def, spd: c.spd, mov: c.mov,
    range: c.range, weapon: c.weapon, skill: c.skill, passive: c.passive,
    heal: c.heal || 0, cd: 0, kills: 0, alive: true, acted: false,
    face: c.team === "hero" ? 1 : -1, bobPhase: rng() * 6.28,
    flash: 0, lungeT: 0, lungeDx: 0, lungeDy: 0, deathT: 0,
    status: { burn: 0, hex: 0, shield: 0 },
  };
  if (unit.team === "hero") {
    for (const id of campaign.upgrades) {
      if (id === "vigor") { unit.maxHp += 5; unit.hp += 5; }
      if (id === "edges") unit.atk += 1;
      if (id === "boots") unit.mov += 1;
      if (id === "plate") unit.def += 1;
      if (id === "swift") unit.spd += 2;
    }
  }
  return unit;
}

function skillCd(unit) {
  const base = unit.skill.cd;
  return campaign.upgrades.includes("focus") && unit.team === "hero"
    ? Math.max(2, base - 1) : base;
}

/* ---------------- effects helpers ---------------- */
function floater(unit, text, color = "#fff", size = 21) {
  state.effects.floaters.push({
    x: unit.px, y: unit.py - 52, text, color, size, life: 1,
  });
}
function burst(x, y, color, n = 16, speed = 130) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = speed * (0.35 + rng() * 0.85);
    state.effects.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 55,
      size: 2 + rng() * 3.4, color, life: 0.75 + rng() * 0.45,
    });
  }
}
function projectile(from, to, kind) {
  return new Promise((resolve) => {
    state.effects.projectiles.push({
      x0: from.px, y0: from.py - 44, x1: to.px, y1: to.py - 34,
      t: 0, arc: kind === "arrow" ? 54 : 26, kind, resolve,
    });
  });
}

/* ---------------- battle setup ---------------- */
function startMap(index, { keepUpgrades = true } = {}) {
  state.phase = "battle";
  state.gen = (state.gen || 0) + 1;
  state.busy = false;
  state.active = null;
  state.order = [];
  campaign.mapIndex = index;
  if (!keepUpgrades) campaign.upgrades = [];
  const map = MAPS[index];
  state.map = map;
  state.units = [
    ...HERO_ORDER.map((clsId, i) => makeUnit(clsId, map.heroes[i][0], map.heroes[i][1])),
    ...map.enemies.map(([clsId, x, y]) => makeUnit(clsId, x, y)),
  ];
  state.round = 0;
  state.over = false;
  state.kills = 0;
  state.effects = { floaters: [], particles: [], projectiles: [], slashes: [] };
  state.threatTiles = null;
  state.showThreat = false;
  hud.clearLog();
  hud.setObjective(`${map.name} — ${map.objective}`);
  hud.logLine(`<b>${map.name}</b> · ${map.sub}`, "l-sys");
  hud.logLine(map.intro, "l-sys");
  hideOverlay();
  nextRound();
}

function buildOrder() {
  return state.units.filter((u) => u.alive)
    .map((u) => ({ u, roll: u.spd + rng() * 2.4 }))
    .sort((a, b) => b.roll - a.roll)
    .map((e) => e.u);
}

async function nextRound() {
  const gen = state.gen;
  if (state.over) return;
  state.round += 1;
  // Start-of-round upkeep.
  for (const unit of state.units) {
    if (!unit.alive) continue;
    unit.acted = false;
    if (unit.cd > 0) unit.cd -= 1;
    if (unit.status.shield > 0) unit.status.shield -= 1;
    if (unit.status.hex > 0) unit.status.hex -= 1;
    const ch = terrainChar(state.map, unit.x, unit.y);
    if (ch === "T" && unit.hp < unit.maxHp) {
      unit.hp = Math.min(unit.maxHp, unit.hp + 4);
      floater(unit, "+4 fort", "#8be06a", 16);
    }
    if (unit.clsId === "warlord" && unit.hp < unit.maxHp) {
      unit.hp = Math.min(unit.maxHp, unit.hp + 3);
      floater(unit, "+3 ember-heart", "#f0a35e", 15);
    }
    if (unit.status.burn > 0) {
      unit.status.burn -= 1;
      await applyDamage(null, unit, 2, { label: "Burning −2", silent: true });
      if (checkEnd()) return;
    }
  }
  const reinf = state.map.reinforcements;
  if (reinf && reinf.round === state.round) {
    for (const [clsId, x, y] of reinf.units) {
      if (!unitAt(state.units, x, y)) {
        const unit = makeUnit(clsId, x, y);
        state.units.push(unit);
        burst(unit.px, unit.py - 30, "#e05252", 14);
      }
    }
    hud.showBanner("REINFORCEMENTS", "ash riders from the east bank", 1600);
    hud.logLine("⚠ Ash reinforcements arrive from the east bank!", "l-bad");
    sfx.enemyTurn();
    await sleep(900);
  }
  if (gen !== state.gen) return;
  state.order = buildOrder();
  hud.setTurn(state.round, "Round begins");
  hud.logLine(`— Round ${state.round} —`, "l-sys");
  await runActivations();
}

async function runActivations() {
  const gen = state.gen;
  for (const unit of state.order) {
    if (state.over || gen !== state.gen) return;
    if (!unit.alive) continue;
    await activate(unit);
    unit.acted = true;
    refreshHud();
    if (checkEnd()) return;
  }
  state.active = null;
  clearOverlays();
  refreshHud();
  await sleep(350);
  if (gen === state.gen) nextRound();
}

async function activate(unit) {
  state.active = unit;
  state.inspect = unit;
  state.canMove = true;
  state.canAct = true;
  state.mode = "move";
  state.undoPos = null;
  hud.setTurn(state.round, unit.team === "hero" ? `${unit.name} to act` : "Enemy acting…");
  refreshHud();
  if (unit.team === "enemy" || BOT) {
    state.busy = true;
    clearOverlays();
    await sleep(unit.team === "enemy" ? 420 : 160);
    const plan = planActivation(state.map, state.units, unit, rng);
    await executePlan(unit, plan);
    state.busy = false;
  } else {
    sfx.turn();
    updateOverlays();
    refreshHud();
    if (state.tutorialStep === 0 && campaign.mapIndex === 0) {
      hud.showToast("Blue tiles = move. Hover a red-ringed enemy to see the damage forecast, then click to strike.", 6000);
      state.tutorialStep = 1;
    }
    await waitForPlayer(unit);
  }
}

let playerResolve = null;
function waitForPlayer(unit) {
  return new Promise((resolve) => { playerResolve = resolve; });
}
function endActivation() {
  clearOverlays();
  hud.renderForecast(null);
  if (playerResolve) { const r = playerResolve; playerResolve = null; r(); }
}

async function executePlan(unit, plan) {
  if (!unit.alive) return;
  if (plan.path && plan.path.length > 1) await animateMove(unit, plan.path);
  if (!unit.alive || state.over) return;
  const action = plan.action;
  if (action.type === "attack" && action.target?.alive) {
    await resolveAttack(unit, action.target);
  } else if (action.type === "heal" && action.target?.alive) {
    await resolveHeal(unit, action.target);
  } else if (action.type === "skill") {
    await resolveSkill(unit, action);
  } else {
    floater(unit, "Wait", "#cfd8c8", 15);
    await sleep(240);
  }
}

/* ---------------- movement & combat ---------------- */
async function animateMove(unit, path) {
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    unit.face = to.x > from.x ? 1 : to.x < from.x ? -1 : unit.face;
    const x0 = unit.px, y0 = unit.py;
    const x1 = to.x * TILE + TILE / 2, y1 = to.y * TILE + TILE / 2;
    const steps = 7;
    for (let s = 1; s <= steps; s++) {
      unit.px = x0 + (x1 - x0) * (s / steps);
      unit.py = y0 + (y1 - y0) * (s / steps) - Math.sin((s / steps) * Math.PI) * 5;
      await sleep(24);
    }
    unit.x = to.x; unit.y = to.y;
    sfx.move();
  }
  unit.px = unit.x * TILE + TILE / 2;
  unit.py = unit.y * TILE + TILE / 2;
}

async function applyDamage(source, target, dmg, { label = null, crit = false, silent = false } = {}) {
  target.hp -= dmg;
  target.flash = 1;
  if (!silent) {
    floater(target, label || `−${dmg}${crit ? " CRIT!" : ""}`,
      crit ? "#ffd23e" : target.team === "hero" ? "#ff9a8a" : "#ffe9b0", crit ? 27 : 22);
    burst(target.px, target.py - 36, crit ? "#ffd23e" : "#e07a5f", crit ? 26 : 15);
    state.shake = Math.max(state.shake, crit ? 7 : 3.5);
  } else if (label) {
    floater(target, label, "#f07f3c", 16);
  }
  if (target.hp <= 0 && target.alive) {
    target.hp = 0;
    target.alive = false;
    target.deathT = 1;
    if (source) source.kills += 1;
    if (target.team === "enemy") state.kills += 1;
    sfx.death();
    burst(target.px, target.py - 30, target.team === "hero" ? "#45c4b5" : "#e05252", 30, 160);
    hud.logLine(`☠ <b>${target.name}</b> falls${source ? ` to ${source.name}` : ""}.`,
      target.team === "hero" ? "l-bad" : "l-good");
    await sleep(420);
  }
}

async function resolveAttack(attacker, defender, opts = {}) {
  if (!attacker.alive || !defender.alive) return;
  attacker.face = defender.x >= attacker.x ? 1 : -1;
  const fc = forecast(state.map, state.units, attacker, defender, opts);
  const d = dist(attacker, defender);
  if (d > 1) {
    const kind = attacker.clsId === "mage" || attacker.clsId === "hexer" ? "fire"
      : attacker.clsId === "cleric" ? "hex" : "arrow";
    if (kind === "arrow") sfx.bow(); else sfx.fire();
    attacker.lungeT = 1; attacker.lungeDx = Math.sign(defender.x - attacker.x); attacker.lungeDy = 0;
    await projectile(attacker, defender, kind);
  } else {
    sfx.slash();
    attacker.lungeT = 1;
    attacker.lungeDx = Math.sign(defender.x - attacker.x);
    attacker.lungeDy = Math.sign(defender.y - attacker.y);
    state.effects.slashes.push({
      x: defender.px, y: defender.py - 36,
      angle: Math.atan2(defender.y - attacker.y, defender.x - attacker.x),
      life: 1, color: attacker.team === "hero" ? "#bfeee6" : "#ffb0a0",
    });
    await sleep(230);
  }
  const roll = rollAttack(fc, rng);
  if (!roll.hit) {
    sfx.miss();
    const why = fc.mods.find((m) => !m.good && m.text.includes("cover"));
    floater(defender, why ? "MISS — cover!" : "MISS", "#cfd8dc", 20);
    hud.logLine(`${attacker.name} misses ${defender.name} (${fc.hit}%${why ? ", " + why.text.toLowerCase() : ""}).`,
      attacker.team === "hero" ? "l-hero" : "l-enemy");
    await sleep(380);
  } else {
    if (roll.crit) sfx.crit(); else sfx.hit();
    hud.logLine(`${attacker.name} hits ${defender.name} for <b>${roll.dmg}</b>${roll.crit ? " (crit!)" : ""}.`,
      attacker.team === "hero" ? "l-hero" : "l-enemy");
    await applyDamage(attacker, defender, roll.dmg, { crit: roll.crit });
    await sleep(300);
  }
  // Counterattack.
  if (defender.alive && fc.counter && !state.over) {
    await sleep(220);
    defender.face = attacker.x >= defender.x ? 1 : -1;
    const cd = dist(defender, attacker);
    if (cd > 1) {
      sfx.bow();
      await projectile(defender, attacker, defender.clsId === "mage" || defender.clsId === "hexer" ? "fire" : "arrow");
    } else {
      sfx.slash();
      defender.lungeT = 1;
      defender.lungeDx = Math.sign(attacker.x - defender.x);
      defender.lungeDy = Math.sign(attacker.y - defender.y);
      await sleep(230);
    }
    if (rng() * 100 < fc.counter.hit) {
      sfx.hit();
      hud.logLine(`↩ ${defender.name} counters for <b>${fc.counter.dmg}</b>.`,
        defender.team === "hero" ? "l-hero" : "l-enemy");
      await applyDamage(defender, attacker, fc.counter.dmg);
    } else {
      sfx.miss();
      floater(attacker, "MISS", "#cfd8dc", 18);
      hud.logLine(`↩ ${defender.name}'s counter misses.`, "l-sys");
    }
    await sleep(300);
  }
}

async function resolveHeal(cleric, target) {
  sfx.heal();
  const amount = Math.min(cleric.heal, target.maxHp - target.hp);
  target.hp += amount;
  floater(target, `+${amount}`, "#8be06a", 23);
  burst(target.px, target.py - 40, "#a8e6a1", 18, 80);
  hud.logLine(`${cleric.name} mends ${target.name} for <b>${amount}</b> HP.`, "l-good");
  await sleep(460);
}

async function resolveSkill(unit, action) {
  const id = unit.skill?.id;
  if (!id) return;
  unit.cd = skillCd(unit);
  const foes = state.units.filter((u) => u.alive && u.team !== unit.team);
  const allies = state.units.filter((u) => u.alive && u.team === unit.team);
  hud.logLine(`✦ <b>${unit.name}</b> uses ${unit.skill.name}!`,
    unit.team === "hero" ? "l-hero" : "l-enemy");

  if (id === "shieldwall") {
    sfx.shield();
    for (const ally of allies) {
      if (dist(unit, ally) <= 1) {
        ally.status.shield = 2;
        floater(ally, "+3 DEF", "#7ec8e3", 17);
        burst(ally.px, ally.py - 40, "#7ec8e3", 10, 70);
      }
    }
    await sleep(520);
  } else if (id === "radiance") {
    sfx.heal();
    for (const ally of allies) {
      if (dist(unit, ally) <= 2) {
        const amount = Math.min(9, ally.maxHp - ally.hp);
        ally.hp += amount;
        ally.status.burn = 0; ally.status.hex = 0;
        floater(ally, `+${amount}`, "#8be06a", 20);
        burst(ally.px, ally.py - 42, "#ffe9a8", 16, 90);
      }
    }
    await sleep(560);
  } else if (id === "volley" || id === "nova" || id === "ashwave" || id === "slam") {
    const shape = id === "volley" ? "cross" : id === "slam" ? "ring" : "square";
    const centre = id === "slam" || id === "ashwave" ? unit : action.tile;
    const tiles = areaTiles(centre.x, centre.y, shape);
    if (id === "volley") {
      sfx.bow();
      await Promise.all(tiles.slice(0, 3).map((t) =>
        projectile(unit, { px: t.x * TILE + 32, py: t.y * TILE + 32 }, "arrow")));
    } else {
      sfx.fire();
      state.shake = Math.max(state.shake, 6);
    }
    for (const t of tiles) burst(t.x * TILE + 32, t.y * TILE + 30,
      id === "volley" ? "#f4c95d" : "#f07f3c", 9, 110);
    const mul = id === "volley" || id === "slam" ? 0.7 : id === "ashwave" ? 0.8 : 1;
    for (const foe of foes) {
      if (!tiles.some((t) => t.x === foe.x && t.y === foe.y)) continue;
      const fc = forecast(state.map, state.units, unit, foe, { dmgMul: mul, noCounter: true });
      const roll = rollAttack(fc, rng);
      if (roll.hit) {
        if (id === "nova") foe.status.burn = 2;
        await applyDamage(unit, foe, roll.dmg, { crit: roll.crit });
      } else {
        floater(foe, "MISS", "#cfd8dc", 17);
      }
    }
    await sleep(420);
  } else if (id === "hex" && action.target?.alive) {
    sfx.hex();
    await projectile(unit, action.target, "hex");
    action.target.status.hex = 2;
    floater(action.target, "HEXED −3 DEF", "#b48ce0", 17);
    burst(action.target.px, action.target.py - 40, "#b48ce0", 16, 80);
    await sleep(440);
  } else if (id === "shadowstrike" && action.target?.alive) {
    await resolveAttack(unit, action.target, { critBonus: 45, ignoreCounter: true });
  }
}

/* ---------------- win / lose ---------------- */
function checkEnd() {
  if (state.over) return true;
  const heroes = state.units.filter((u) => u.team === "hero" && u.alive);
  const enemies = state.units.filter((u) => u.team === "enemy" && u.alive);
  const type = state.map.objectiveType;
  let won = null;
  if (heroes.length === 0) won = false;
  else if (type === "rout" && enemies.length === 0) won = true;
  else if (type === "boss" && !enemies.some((u) => u.clsId === "warlord")) won = true;
  else if (type === "seize" && (enemies.length === 0 ||
    heroes.some((u) => terrainChar(state.map, u.x, u.y) === "S"))) won = true;
  if (won === null) return false;
  state.over = true;
  endActivation();
  setTimeout(() => mapFinished(won), 650);
  return true;
}

function mapRating() {
  const heroes = state.units.filter((u) => u.team === "hero");
  const alive = heroes.filter((u) => u.alive).length;
  const hpFrac = heroes.reduce((s, u) => s + Math.max(0, u.hp), 0) /
    heroes.reduce((s, u) => s + u.maxHp, 0);
  let score = 90 - Math.max(0, state.round - state.map.par) * 6
    - (heroes.length - alive) * 15 + hpFrac * 12;
  score = Math.max(5, Math.min(100, Math.round(score)));
  const grade = score >= 96 ? "S" : score >= 82 ? "A" : score >= 64 ? "B" : "C";
  return { score, grade, alive, hpFrac };
}

function mapFinished(won) {
  state.active = null;
  clearOverlays();
  if (!won) {
    sfx.defeat();
    hud.showBanner("THE LINE BREAKS", "the ash takes the road", 2200);
    showOverlay(`<div class="sheet" style="width:620px;text-align:center">
      <h2>Defeat on ${state.map.name}</h2>
      <p>The lanterns go out one by one. But the road remembers — regroup,
      use the forest and forts for cover, flank the brutes, and keep Sister Pell alive.</p>
      <div class="btn-row">
        <button class="big-btn" id="ov-retry">↺ Try this map again</button>
        <button class="ghost-btn" id="ov-title">Title</button>
      </div></div>`);
    document.getElementById("ov-retry").onclick = () => startMap(campaign.mapIndex);
    document.getElementById("ov-title").onclick = showTitle;
    return;
  }
  sfx.victory();
  const rating = mapRating();
  campaign.results[campaign.mapIndex] = rating;
  campaign.unlocked = Math.max(campaign.unlocked, Math.min(2, campaign.mapIndex + 1));
  saveCampaign();
  hud.showBanner("VICTORY", `${state.map.name} held in ${state.round} rounds`, 2000);
  const isFinal = campaign.mapIndex === MAPS.length - 1;
  const roster = state.units.filter((u) => u.team === "hero").map((u) => `
    <div class="roster-card" style="${u.alive ? "" : "opacity:.45;filter:grayscale(1)"}">
      <img src="assets/${u.sprite}.png" alt="">
      <div class="r-name">${u.name}</div>
      <div class="r-class">${u.alive ? `HP ${Math.ceil(u.hp)}/${u.maxHp}` : "fallen"} · ${u.kills} kills</div>
    </div>`).join("");
  const stats = `<div class="result-grid">
      <div class="result-cell"><b>${state.round}</b><span>ROUNDS (PAR ${state.map.par})</span></div>
      <div class="result-cell"><b>${rating.alive}/5</b><span>HEROES STANDING</span></div>
      <div class="result-cell"><b>${state.kills}</b><span>RAIDERS FELLED</span></div>
      <div class="result-cell"><b>${rating.score}</b><span>SCORE</span></div>
    </div>`;
  if (isFinal) {
    const total = campaign.results.reduce((s, r) => s + (r?.score || 0), 0);
    showOverlay(`<div class="sheet" style="text-align:center">
      <img class="hero-img" style="height:130px" src="assets/backdrop-dusk.jpg" alt="">
      <h2>The Emberline Holds</h2>
      <p>Varg's ash banner burns. The shrine lantern is lit, the ford is open,
      and the road belongs to travellers again.</p>
      <div class="rating">${rating.grade}</div>
      ${stats}
      <p>Campaign score <b>${total}</b> across three maps.</p>
      <div class="roster">${roster}</div>
      <div class="btn-row">
        <button class="big-btn" id="ov-again">↺ New campaign</button>
        <button class="ghost-btn" id="ov-title">Title</button>
      </div></div>`);
    document.getElementById("ov-again").onclick = () => { campaign.upgrades = []; campaign.results = []; saveCampaign(); startMap(0); };
    document.getElementById("ov-title").onclick = showTitle;
    return;
  }
  const choices = [...UPGRADES].sort(() => rng() - 0.5).slice(0, 3);
  showOverlay(`<div class="sheet" style="text-align:center">
    <h2>${state.map.name} — Held!</h2>
    <div class="rating">${rating.grade}</div>
    ${stats}
    <div class="roster">${roster}</div>
    <p><b>Choose one boon</b> for the road ahead. The company rests: all heroes fully healed.</p>
    <div class="upgrade-row">
      ${choices.map((u) => `<div class="upgrade-card" data-upgrade="${u.id}">
        <div class="u-icon">${u.icon}</div><div class="u-name">${u.name}</div>
        <div class="u-desc">${u.desc}</div></div>`).join("")}
    </div></div>`);
  document.querySelectorAll("[data-upgrade]").forEach((el) => {
    el.onclick = () => {
      campaign.upgrades.push(el.dataset.upgrade);
      saveCampaign();
      sfx.confirm();
      startMap(campaign.mapIndex + 1);
    };
  });
}

/* ---------------- overlays / title ---------------- */
function showOverlay(html) {
  const overlay = document.getElementById("overlay");
  overlay.innerHTML = html;
  overlay.classList.remove("hidden");
}
function hideOverlay() {
  document.getElementById("overlay").classList.add("hidden");
}

function showTitle() {
  state.phase = "title";
  const roster = HERO_ORDER.map((id) => {
    const c = CLASSES[id];
    return `<div class="roster-card"><img src="assets/${c.sprite}.png" alt="">
      <div class="r-name">${c.name}</div><div class="r-class">${c.cls}</div>
      <div class="r-desc">${c.blurb}</div></div>`;
  }).join("");
  const maps = MAPS.map((m, i) => {
    const locked = i > campaign.unlocked;
    const result = campaign.results[i];
    return `<div class="map-card ${locked ? "locked" : ""}" data-map="${i}">
      <div class="m-num">MAP ${["I", "II", "III"][i]}${result ? ` · GRADE ${result.grade}` : ""}</div>
      <div class="m-name">${locked ? "🔒 " : ""}${m.name}</div>
      <div class="m-desc">${m.intro}</div>
      <div class="m-obj">⚑ ${m.objective}</div></div>`;
  }).join("");
  showOverlay(`<div class="sheet">
    <img class="hero-img" src="assets/backdrop-dusk.jpg" alt="">
    <h1><span class="ember">EMBER</span>LINE</h1>
    <div class="tagline">Five lanterns against the ash — a turn-based tactics campaign in three maps</div>
    <p>Command a company of five across a grid of pine forest, river fords and ruined walls.
    Every round the <b>turn order</b> runs fastest-first: move, then strike, heal or unleash a skill.
    Read the <b>damage forecast</b> before you commit — cover, flanking and high ground all change the maths,
    and the log always tells you why a shot missed.</p>
    <div class="roster">${roster}</div>
    <div class="map-row">${maps}</div>
    <div class="btn-row">
      <button class="big-btn" id="ov-start">⚔ Begin the campaign</button>
      <button class="ghost-btn" id="ov-help">How to play</button>
    </div>
    ${campaign.upgrades.length ? `<p style="text-align:center;margin-top:10px;color:var(--dim)">Boons carried: ${campaign.upgrades.map((id) => UPGRADES.find((u) => u.id === id)?.name).join(" · ")}</p>` : ""}
  </div>`);
  document.getElementById("ov-start").onclick = () => {
    campaign.upgrades = []; campaign.results = [];
    saveCampaign();
    sfx.confirm();
    startMap(0);
  };
  document.getElementById("ov-help").onclick = showHelp;
  document.querySelectorAll("[data-map]").forEach((el) => {
    el.onclick = () => {
      const i = Number(el.dataset.map);
      if (i <= campaign.unlocked) { sfx.confirm(); startMap(i); }
    };
  });
}

function showHelp() {
  showOverlay(`<div class="sheet" style="width:760px">
    <h2>How to play</h2>
    <div class="help-cols">
      <p><b>Turn order.</b> Each round every unit acts once, fastest (SPD) first. The ribbon on top shows who is next; gold is acting now.</p>
      <p><b>Move + act.</b> On a hero's turn: click a blue tile to move, then attack, heal, use a skill — or act first and move after. Esc undoes a move.</p>
      <p><b>Forecast.</b> Hover any enemy in red range: damage, hit %, crit % and every modifier are shown before you click. Counters are warned too.</p>
      <p><b>Cover.</b> Forest: +1 DEF, −20 enemy hit. Forts: +2 DEF, −15 hit, heal 4/round. Hills: +10 hit, +1 dmg, bows reach further.</p>
      <p><b>Flanking.</b> Attack with an ally on the far side of the target: +12 hit, +10 crit. Kestrel's backstab adds +4 damage.</p>
      <p><b>Skills</b> recharge over rounds (✦ = ready): Shield Wall, Ember Volley, Ember Nova, Radiance, Shadowstrike.</p>
      <p><b>Threat.</b> Toggle “Enemy threat” to paint every tile the raiders can reach and strike next round.</p>
      <p><b>Objectives</b> change per map: rout, seize the shrine, or bring down Varg. Finish under par with everyone standing for an S.</p>
    </div>
    <div class="btn-row"><button class="big-btn" id="ov-close">Back</button></div>
  </div>`);
  document.getElementById("ov-close").onclick = () => {
    if (state.phase === "title") showTitle(); else hideOverlay();
  };
}

/* ---------------- player input ---------------- */
function clearOverlays() {
  state.moveTiles = null; state.attackTiles = null; state.healTiles = null;
  state.skillTiles = null; state.pathPreview = null; state.skillPreview = null;
}

function attackableFrom(unit) {
  const [lo, hi] = weaponRange(state.map, unit);
  return state.units.filter((u) => u.alive && u.team !== unit.team &&
    dist(unit, u) >= lo && dist(unit, u) <= hi &&
    !(dist(unit, u) > 1 && lineBlocked(state.map, unit, u)));
}
function healableFrom(unit) {
  if (!unit.heal) return [];
  return state.units.filter((u) => u.alive && u.team === unit.team && u !== unit &&
    dist(unit, u) >= 1 && dist(unit, u) <= 2 && u.hp < u.maxHp);
}

function updateOverlays() {
  const unit = state.active;
  clearOverlays();
  if (!unit || unit.team !== "hero" || state.busy || state.over) return;
  if (state.mode === "skill") {
    state.skillTiles = skillTargetTiles(unit);
    return;
  }
  if (state.canMove) {
    state.moveTiles = new Set(moveRange(state.map, state.units, unit).keys());
  }
  if (state.canAct) {
    state.attackTiles = attackableFrom(unit).map((u) => ({ x: u.x, y: u.y }));
    state.healTiles = healableFrom(unit).map((u) => ({ x: u.x, y: u.y }));
  }
}

function skillTargetTiles(unit) {
  const id = unit.skill?.id;
  if (id === "volley") return tilesInRange(unit, 2, 4);
  if (id === "nova") return tilesInRange(unit, 1, 3);
  if (id === "shadowstrike") return attackableFrom(unit).map((u) => ({ x: u.x, y: u.y }));
  return [];
}

function refreshHud() {
  hud.renderRibbon(state.order.length ? state.order : state.units.filter((u) => u.alive),
    state.active, (unit) => { state.inspect = unit; refreshHud(); });
  hud.renderUnitCard(state.inspect || state.active);
  const unit = state.active;
  const mine = unit && unit.team === "hero" && !state.busy && !state.over && !BOT;
  const actions = [];
  if (mine) {
    const skillReady = unit.skill && unit.cd <= 0 && state.canAct;
    actions.push({
      label: `✦ ${unit.skill.name}`, key: "Q",
      sub: unit.cd > 0 ? `ready in ${unit.cd} round${unit.cd > 1 ? "s" : ""}` : unit.skill.desc,
      disabled: !skillReady, armed: state.mode === "skill",
      onClick: () => armSkill(),
    });
    if (unit.heal) {
      actions.push({
        label: "✚ Mend", key: "E",
        sub: `Heal an ally for ${unit.heal} (range 1–2)`,
        disabled: !state.canAct || healableFrom(unit).length === 0,
        onClick: () => hud.showToast("Click a green-ringed ally to mend them."),
      });
    }
    actions.push({
      label: "◉ Enemy threat", key: "T",
      sub: state.showThreat ? "Showing raider reach — click to hide" : "Paint every tile raiders can strike",
      armed: state.showThreat,
      onClick: () => toggleThreat(),
    });
    actions.push({
      label: "↩ Undo move", key: "Esc",
      sub: state.undoPos ? "Step back to where you started" : "No move to undo",
      disabled: !state.undoPos,
      onClick: () => undoMove(),
    });
    actions.push({
      label: "➤ Wait", key: "Space",
      sub: state.canAct ? "End this hero's turn" : "Done — end turn",
      onClick: () => { if (!state.busy) endActivation(); },
    });
  } else {
    actions.push({
      label: "◉ Enemy threat", key: "T",
      sub: state.showThreat ? "Showing raider reach — click to hide" : "Paint every tile raiders can strike",
      armed: state.showThreat, onClick: () => toggleThreat(),
    });
    actions.push({
      label: "? How to play", key: "H", sub: "Cover, flanking, forecasts, skills",
      onClick: showHelp,
    });
  }
  hud.renderActions(actions);
}

function toggleThreat() {
  state.showThreat = !state.showThreat;
  if (state.showThreat) {
    state.threatTiles = new Set();
    for (const enemy of state.units.filter((u) => u.alive && u.team === "enemy")) {
      for (const k of threatTiles(state.map, state.units, enemy)) state.threatTiles.add(k);
    }
    hud.showToast("Red wash = tiles the raiders can move to and strike next round.");
  }
  refreshHud();
}

function armSkill() {
  const unit = state.active;
  if (!unit?.skill || unit.cd > 0 || !state.canAct || state.busy) return;
  const id = unit.skill.id;
  if (id === "radiance") {
    const needy = state.units.some((u) => u.alive && u.team === "hero" &&
      dist(unit, u) <= 2 && (u.hp < u.maxHp || u.status.burn > 0 || u.status.hex > 0));
    if (!needy) { hud.showToast("Radiance: no ally in range needs healing or cleansing."); return; }
    playerSkill({ type: "skill" });
    return;
  }
  if (id === "shieldwall") {
    playerSkill({ type: "skill" });
    return;
  }
  state.mode = state.mode === "skill" ? "move" : "skill";
  sfx.select();
  if (state.mode === "skill") {
    hud.showToast(id === "shadowstrike"
      ? "Shadowstrike: click an adjacent enemy — +45 crit, no counter."
      : `${unit.skill.name}: click a highlighted tile to aim.`);
  }
  updateOverlays();
  refreshHud();
}

async function playerSkill(action) {
  const unit = state.active;
  state.busy = true;
  state.canAct = false;
  state.mode = "move";
  clearOverlays();
  hud.renderForecast(null);
  await resolveSkill(unit, action);
  state.busy = false;
  if (checkEnd()) return;
  afterAction();
}

function afterAction() {
  const unit = state.active;
  if (!unit?.alive) { endActivation(); return; }
  if (!state.canMove) { endActivation(); return; }
  hud.showToast(`${unit.name} can still move — click a blue tile, or press Space to wait.`);
  updateOverlays();
  refreshHud();
}

function undoMove() {
  const unit = state.active;
  if (!unit || !state.undoPos || state.busy) return;
  unit.x = state.undoPos.x; unit.y = state.undoPos.y;
  unit.px = unit.x * TILE + TILE / 2;
  unit.py = unit.y * TILE + TILE / 2;
  state.undoPos = null;
  state.canMove = true;
  sfx.select();
  updateOverlays();
  refreshHud();
}

function tileFromEvent(event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width, scaleY = canvas.height / rect.height;
  const x = Math.floor((event.clientX - rect.left) * scaleX / TILE);
  const y = Math.floor((event.clientY - rect.top) * scaleY / TILE);
  return { x, y, inside: x >= 0 && y >= 0 && x < COLS && y < ROWS };
}

canvas.addEventListener("mousemove", (event) => {
  const t = tileFromEvent(event);
  state.hover = t;
  state.hoverInBoard = t.inside;
  if (!t.inside) return;
  hud.renderTerrain(state.map, t.x, t.y);
  const unit = state.active;
  const hovered = unitAt(state.units, t.x, t.y);
  state.pathPreview = null;
  state.skillPreview = null;
  if (unit && unit.team === "hero" && !state.busy && !state.over) {
    if (state.mode === "skill") {
      const id = unit.skill.id;
      if ((id === "volley" || id === "nova") &&
          state.skillTiles?.some((s) => s.x === t.x && s.y === t.y)) {
        state.skillTiles = skillTargetTiles(unit);
        state.skillPreview = areaTiles(t.x, t.y, id === "volley" ? "cross" : "square");
        const caught = state.units.filter((u) => u.alive && u.team === "enemy" &&
          state.skillPreview.some((s) => s.x === u.x && s.y === u.y));
        if (caught.length) {
          const fc = forecast(state.map, state.units, unit, caught[0],
            { dmgMul: id === "volley" ? 0.7 : 1, noCounter: true });
          hud.renderForecast(unit, caught[0], fc,
            `${unit.skill.name.toUpperCase()} — ${caught.length} CAUGHT`);
        } else hud.renderForecast(null);
      } else if (id === "shadowstrike" && hovered?.team === "enemy" &&
                 dist(unit, hovered) === 1) {
        hud.renderForecast(unit, hovered,
          forecast(state.map, state.units, unit, hovered, { critBonus: 45, ignoreCounter: true }),
          "SHADOWSTRIKE FORECAST");
      }
      return;
    }
    if (state.canMove && state.moveTiles?.has(key(t.x, t.y)) && !hovered) {
      const range = moveRange(state.map, state.units, unit);
      state.pathPreview = pathTo(range, t.x, t.y);
    }
    if (state.canAct && hovered?.team === "enemy" &&
        attackableFrom(unit).includes(hovered)) {
      hud.renderForecast(unit, hovered, forecast(state.map, state.units, unit, hovered));
      state.inspect = hovered;
      hud.renderUnitCard(hovered);
      return;
    }
    if (hovered && hovered !== state.inspect) {
      state.inspect = hovered;
      hud.renderUnitCard(hovered);
    }
    if (!hovered || hovered.team !== "enemy") hud.renderForecast(null);
  } else if (hovered) {
    state.inspect = hovered;
    hud.renderUnitCard(hovered);
  }
});
canvas.addEventListener("mouseleave", () => { state.hoverInBoard = false; });

canvas.addEventListener("click", async (event) => {
  const t = tileFromEvent(event);
  if (!t.inside || state.busy || state.over) return;
  const unit = state.active;
  const clicked = unitAt(state.units, t.x, t.y);
  if (!unit || unit.team !== "hero" || BOT) {
    if (clicked) { state.inspect = clicked; refreshHud(); }
    return;
  }
  // Skill targeting.
  if (state.mode === "skill") {
    const id = unit.skill.id;
    if (id === "shadowstrike" && clicked?.team === "enemy" && dist(unit, clicked) === 1) {
      await playerSkill({ type: "skill", target: clicked });
    } else if ((id === "volley" || id === "nova") &&
               skillTargetTiles(unit).some((s) => s.x === t.x && s.y === t.y)) {
      await playerSkill({ type: "skill", tile: t });
    } else {
      state.mode = "move";
      updateOverlays(); refreshHud();
    }
    return;
  }
  // Attack.
  if (state.canAct && clicked?.team === "enemy" && attackableFrom(unit).includes(clicked)) {
    state.busy = true;
    state.canAct = false;
    state.undoPos = null;
    clearOverlays();
    hud.renderForecast(null);
    await resolveAttack(unit, clicked);
    state.busy = false;
    if (checkEnd()) return;
    afterAction();
    return;
  }
  // Heal.
  if (state.canAct && clicked?.team === "hero" && healableFrom(unit).includes(clicked)) {
    state.busy = true;
    state.canAct = false;
    state.undoPos = null;
    clearOverlays();
    await resolveHeal(unit, clicked);
    state.busy = false;
    afterAction();
    return;
  }
  // Move.
  if (state.canMove && state.moveTiles?.has(key(t.x, t.y)) && !clicked) {
    const range = moveRange(state.map, state.units, unit);
    const path = pathTo(range, t.x, t.y);
    if (path && path.length > 1) {
      state.busy = true;
      state.undoPos = { x: unit.x, y: unit.y };
      state.canMove = false;
      clearOverlays();
      await animateMove(unit, path);
      state.busy = false;
      sfx.confirm();
      if (checkEnd()) return;
      if (!state.canAct) { endActivation(); return; }
      if (state.tutorialStep === 1) {
        hud.showToast("Now strike a red-ringed enemy, use a skill (Q), or press Space to wait. Esc undoes the move.");
        state.tutorialStep = 2;
      }
      updateOverlays();
      refreshHud();
    }
    return;
  }
  if (clicked) { state.inspect = clicked; refreshHud(); }
});

window.addEventListener("keydown", (event) => {
  const overlayOpen = !document.getElementById("overlay").classList.contains("hidden");
  if (overlayOpen && event.key.toLowerCase() !== "h") return;
  if (event.key === "Escape") {
    if (state.mode === "skill") { state.mode = "move"; updateOverlays(); refreshHud(); }
    else undoMove();
  } else if (event.key === " " && state.active?.team === "hero" && !state.busy) {
    event.preventDefault();
    endActivation();
  } else if (event.key.toLowerCase() === "q") armSkill();
  else if (event.key.toLowerCase() === "t") toggleThreat();
  else if (event.key.toLowerCase() === "h") showHelp();
  else if (event.key === "Tab") {
    event.preventDefault();
    const heroes = state.units.filter((u) => u.alive && u.team === "hero");
    const idx = heroes.indexOf(state.inspect);
    state.inspect = heroes[(idx + 1) % heroes.length];
    refreshHud();
  }
});

document.getElementById("btn-help").onclick = showHelp;
document.getElementById("btn-sound").onclick = (e) => {
  setMuted(!isMuted());
  e.target.textContent = isMuted() ? "♪ Muted" : "♪ Sound";
};
document.getElementById("btn-restart").onclick = () => {
  if (state.phase !== "title") startMap(campaign.mapIndex);
};

/* ---------------- render loop ---------------- */
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  state.time = now;
  const fx = state.effects;
  fx.floaters = fx.floaters.filter((f) => (f.life -= dt * 0.75) > 0);
  fx.particles = fx.particles.filter((p) => {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt;
    return p.life > 0;
  });
  fx.slashes = fx.slashes.filter((s) => (s.life -= dt * 3.2) > 0);
  for (const proj of fx.projectiles) {
    proj.t += dt * 2.6;
    if (proj.t >= 1 && proj.resolve) { const r = proj.resolve; proj.resolve = null; r(); }
  }
  fx.projectiles = fx.projectiles.filter((p) => p.t < 1.05);
  state.shake *= Math.pow(0.001, dt);
  if (state.shake < 0.05) state.shake = 0;
  for (const unit of state.units) {
    if (unit.flash > 0) unit.flash = Math.max(0, unit.flash - dt * 5);
    if (unit.lungeT > 0) unit.lungeT = Math.max(0, unit.lungeT - dt * 3.4);
    if (!unit.alive && unit.deathT > 0) unit.deathT = Math.max(0, unit.deathT - dt * 0.8);
  }
  // Skill area preview replaces the targeting wash while aiming.
  const savedSkillTiles = state.skillTiles;
  if (state.skillPreview) state.skillTiles = state.skillPreview;
  drawBoard(ctx, state);
  state.skillTiles = savedSkillTiles;
  requestAnimationFrame(frame);
}

/* ---------------- screenshot scenes ---------------- */
function place(unit, x, y, hp = null) {
  unit.x = x; unit.y = y;
  unit.px = x * TILE + TILE / 2; unit.py = y * TILE + TILE / 2;
  if (hp != null) unit.hp = hp;
}
function shotScene(name) {
  campaign.upgrades = [];
  hideOverlay();
  state.phase = "battle";
  if (name === "cover" || name === "volley") {
    startMapSilent(0);
    const [knight, archer, mage, cleric, rogue] = state.units;
    const enemies = state.units.slice(5);
    place(knight, 5, 5); place(archer, 4, 3); place(mage, 3, 6);
    place(cleric, 4, 5); place(rogue, 6, 6);
    place(enemies[0], 6, 3, 19); place(enemies[1], 8, 6, 26);
    place(enemies[2], 9, 2, 20); place(enemies[3], 7, 7, 14);
    place(enemies[4], 10, 7, 19); place(enemies[5], 7, 4, 12);
    state.round = 3;
    state.order = buildOrder();
    hud.setTurn(3, name === "cover" ? "Wren to act" : "Odric to act");
    hud.logLine("— Round 3 —", "l-sys");
    hud.logLine("Kestrel hits Ash Raider for <b>11</b> (backstab).", "l-hero");
    hud.logLine("Ash Bowman misses Ser Branna (68%, pine forest cover).", "l-enemy");
    hud.logLine("Sister Pell mends Ser Branna for <b>13</b> HP.", "l-good");
    if (name === "cover") {
      state.active = archer; state.inspect = archer;
      state.canMove = true; state.canAct = true;
      updateOverlays();
      state.pathPreview = [{ x: 4, y: 3 }, { x: 4, y: 2 }, { x: 5, y: 2 }];
      hud.renderForecast(archer, enemies[0], forecast(state.map, state.units, archer, enemies[0]));
      hud.showToast("Hilltop bow range +1 — forecast shows cover, flanking and the counter before you commit.", 999999);
    } else {
      state.active = mage; state.inspect = mage;
      state.canMove = false; state.canAct = true; state.mode = "skill";
      place(mage, 6, 6); place(enemies[0], 7, 5, 19); place(enemies[1], 8, 6, 21);
      place(enemies[3], 7, 7, 14); place(knight, 5, 4); place(rogue, 6, 4);
      state.skillTiles = areaTiles(7, 6, "square");
      const fc = forecast(state.map, state.units, mage, enemies[1], { noCounter: true });
      hud.renderForecast(mage, enemies[1], fc, "EMBER NOVA — 3 CAUGHT");
      floater(enemies[0], "Burning", "#f07f3c", 17);
      burst(7 * TILE + 32, 6 * TILE + 30, "#f07f3c", 22, 120);
      burst(8 * TILE + 32, 6 * TILE + 30, "#ffd23e", 16, 110);
      hud.showToast("Ember Nova: 3×3 blast + Burning. Skills recharge over rounds.", 999999);
    }
  } else if (name === "ford") {
    startMapSilent(1);
    const [knight, archer, mage, cleric, rogue] = state.units;
    const enemies = state.units.slice(5);
    place(knight, 6, 2); place(archer, 4, 3); place(mage, 4, 6);
    place(cleric, 5, 4); place(rogue, 6, 6);
    knight.status.shield = 2; rogue.status.shield = 2;
    knight.hp = 27;
    place(enemies[0], 7, 2, 17); place(enemies[1], 7, 6, 26);
    place(enemies[2], 9, 1, 20); place(enemies[3], 9, 5, 19);
    place(enemies[4], 8, 4, 35); place(enemies[5], 10, 7, 20);
    place(enemies[6], 10, 8, 26);
    state.round = 4;
    state.order = buildOrder();
    state.active = knight; state.inspect = knight;
    state.canMove = true; state.canAct = true;
    hud.setTurn(4, "Ser Branna to act");
    updateOverlays();
    hud.renderForecast(knight, enemies[0], forecast(state.map, state.units, knight, enemies[0]));
    hud.logLine("⚠ Ash reinforcements arrive from the east bank!", "l-bad");
    hud.logLine("✦ <b>Ser Branna</b> uses Shield Wall!", "l-hero");
    hud.logLine("Ash Brute hits Kestrel for <b>6</b> (Shield Wall + Guard).", "l-enemy");
    hud.showToast("Hold both bridges. Seize the ember shrine (east) — or rout them all.", 999999);
  } else if (name === "victory") {
    startMapSilent(2);
    state.round = 8;
    state.kills = 8;
    const heroes = state.units.filter((u) => u.team === "hero");
    heroes.forEach((u, i) => { u.hp = [26, 18, 15, 20, 19][i]; u.kills = [2, 2, 2, 0, 2][i]; });
    for (const e of state.units.filter((u) => u.team === "enemy")) { e.alive = false; e.hp = 0; }
    campaign.results = [{ score: 98, grade: "S" }, { score: 91, grade: "A" }];
    state.over = true;
    mapFinished(true);
  }
  refreshHud();
  hud.renderTerrain(state.map, state.active?.x ?? 0, state.active?.y ?? 0);
}

function startMapSilent(index) {
  campaign.mapIndex = index;
  const map = MAPS[index];
  state.map = map;
  state.units = [
    ...HERO_ORDER.map((clsId, i) => makeUnit(clsId, map.heroes[i][0], map.heroes[i][1])),
    ...map.enemies.map(([clsId, x, y]) => makeUnit(clsId, x, y)),
  ];
  state.over = false;
  state.busy = false;
  hud.clearLog();
  hud.setObjective(`${map.name} — ${map.objective}`);
}

/* ---------------- boot ---------------- */
loadSprites([...Object.values(CLASSES).map((c) => c.sprite)]).then(() => {
  requestAnimationFrame(frame);
  if (SHOT) {
    shotScene(SHOT);
  } else if (BOT) {
    state.phase = "battle";
    startMap(Math.min(2, parseInt(params.get("botmap") || "0", 10) || 0));
  } else {
    // A living board behind the title sheet.
    startMapSilent(0);
    state.round = 1;
    state.order = buildOrder();
    state.inspect = state.units[0];
    hud.setTurn(1, "The ash road awaits");
    refreshHud();
    hud.renderTerrain(state.map, 1, 4);
    showTitle();
  }
});
