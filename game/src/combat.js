// Combat maths: hit / crit / damage forecasts with every modifier explained.
import { terrainAt, terrainChar, dist, unitAt, weaponRange, lineBlocked } from "./board.js";

export function isFlanking(units, attacker, defender) {
  // An ally of the attacker stands on the opposite side of the defender.
  const dx = Math.sign(attacker.x - defender.x);
  const dy = Math.sign(attacker.y - defender.y);
  if (Math.abs(attacker.x - defender.x) + Math.abs(attacker.y - defender.y) !== 1) return false;
  const beyond = unitAt(units, defender.x - dx, defender.y - dy);
  return !!(beyond && beyond.team === attacker.team && beyond !== attacker);
}

export function guardBonus(units, defender) {
  // Ser Branna's Guard passive: adjacent allies take 2 less damage.
  return units.some((u) => u.alive && u.clsId === "knight" && u !== defender &&
    u.team === defender.team && dist(u, defender) === 1) ? 2 : 0;
}

export function effectiveDef(units, unit) {
  let def = unit.def;
  if (unit.status.hex > 0) def -= 3;
  if (unit.status.shield > 0) def += 3;
  return def;
}

// Full forecast for attacker striking defender. opts: {skillDmgMul, critBonus, ignoreCounter}
export function forecast(map, units, attacker, defender, opts = {}) {
  const mods = [];
  const aTerr = terrainChar(map, attacker.x, attacker.y);
  const dTerr = terrainAt(map, defender.x, defender.y);
  const dChar = terrainChar(map, defender.x, defender.y);

  let hit = 88;
  if (dTerr.evade) {
    hit -= dTerr.evade;
    mods.push({ text: `${dTerr.name} cover −${dTerr.evade} hit`, good: false });
  }
  const flank = isFlanking(units, attacker, defender);
  if (flank) {
    hit += 12;
    mods.push({ text: "Flanking +12 hit", good: true });
  }
  let dmgBonus = 0;
  if (aTerr === "H" && dChar !== "H") {
    hit += 10; dmgBonus += 1;
    mods.push({ text: "High ground +10 hit, +1 dmg", good: true });
  }
  if (defender.status.hex > 0) mods.push({ text: "Hexed: −3 DEF", good: true });
  if (defender.status.shield > 0) mods.push({ text: "Shield Wall: +3 DEF", good: false });

  let crit = 8 + (opts.critBonus || 0);
  if (flank) crit += attacker.clsId === "rogue" ? 30 : 10;
  if (flank && attacker.clsId === "rogue") {
    dmgBonus += 4;
    mods.push({ text: "Backstab +4 dmg", good: true });
  }

  let terrainDef = dTerr.def;
  if (attacker.clsId === "mage" || attacker.clsId === "hexer") {
    terrainDef = Math.floor(terrainDef / 2);
    if (dTerr.def) mods.push({ text: "Magic halves terrain DEF", good: true });
  } else if (dTerr.def) {
    mods.push({ text: `${dTerr.name} +${dTerr.def} DEF`, good: false });
  }
  const guard = guardBonus(units, defender);
  if (guard) mods.push({ text: "Knight's Guard −2 dmg", good: false });

  const raw = attacker.atk + dmgBonus - effectiveDef(units, defender) - terrainDef - guard;
  let dmg = Math.max(1, Math.round(raw * (opts.dmgMul || 1)));

  hit = Math.max(25, Math.min(100, hit));
  crit = Math.min(95, crit);

  // Counterattack: defender alive, attacker inside defender's weapon range.
  let counter = null;
  if (!opts.ignoreCounter && !opts.noCounter) {
    const [lo, hi] = weaponRange(map, defender);
    const d = dist(attacker, defender);
    if (d >= lo && d <= hi && !(d > 1 && lineBlocked(map, defender, attacker))) {
      const cTerr = terrainAt(map, attacker.x, attacker.y);
      const cRaw = defender.atk - effectiveDef(units, attacker) - cTerr.def - guardBonus(units, attacker);
      counter = {
        dmg: Math.max(1, cRaw),
        hit: Math.max(25, Math.min(100, 88 - cTerr.evade)),
      };
    }
  }

  return { hit, crit, dmg, mods, flank, counter, lethal: dmg >= defender.hp };
}

export function rollAttack(fc, rng) {
  const hitRoll = rng() * 100;
  if (hitRoll >= fc.hit) return { hit: false, crit: false, dmg: 0 };
  const crit = rng() * 100 < fc.crit;
  const variance = Math.floor(rng() * 3) - 1; // −1..+1
  let dmg = Math.max(1, fc.dmg + variance);
  if (crit) dmg = Math.round(dmg * 1.6);
  return { hit: true, crit, dmg };
}
