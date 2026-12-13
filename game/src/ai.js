// Enemy planning: score every reachable tile + target, pick the best plan.
// Also drives the ?bot=1 self-play test for the hero side.
import { moveRange, pathTo, dist, unitAt, weaponRange, lineBlocked, areaTiles, key } from "./board.js";
import { forecast } from "./combat.js";

function targetScore(map, units, unit, foe, fc) {
  let score = fc.dmg * (fc.hit / 100) * 24;
  if (fc.lethal && fc.hit >= 60) score += 260;              // finish them
  if (foe.clsId === "cleric") score += 55;                  // kill the healer
  if (foe.clsId === "mage" || foe.clsId === "archer") score += 30;
  score += (1 - foe.hp / foe.maxHp) * 40;                   // wounded first
  if (fc.counter) score -= fc.counter.dmg * (fc.counter.hit / 100) * 6;
  if (fc.counter && fc.counter.dmg >= unit.hp) score -= 180; // don't suicide
  return score;
}

// Returns {dest, path, action} where action is
// {type:'attack'|'skill'|'heal'|'wait', target?, tile?}
export function planActivation(map, units, unit, rng) {
  const foes = units.filter((u) => u.alive && u.team !== unit.team);
  const allies = units.filter((u) => u.alive && u.team === unit.team);
  const range = moveRange(map, units, unit);
  const [lo, hi] = weaponRange(map, unit);
  let best = null;

  const dangerAt = (node) => {
    // Expected incoming damage if the unit ends its turn on this tile.
    let danger = 0;
    for (const foe of foes) {
      const reach = foe.mov + foe.range[1];
      if (dist(node, foe) <= reach) danger += Math.max(1, foe.atk - unit.def) * 0.55;
    }
    const frail = unit.hp <= unit.maxHp * 0.45 ? 2.2 : 1;
    return danger * frail;
  };
  const consider = (score, dest, action) => {
    score -= dangerAt(dest) * (unit.team === "hero" ? 5 : 1.4);
    score += rng() * 6;
    if (!best || score > best.score) best = { score, dest, action };
  };

  for (const node of range.values()) {
    const ghost = { ...unit, x: node.x, y: node.y };
    const moved = node.cost > 0;
    // Basic attacks / heals from this tile.
    for (const foe of foes) {
      const d = dist(ghost, foe);
      if (d < lo || d > hi) continue;
      if (d > 1 && lineBlocked(map, ghost, foe)) continue;
      const fc = forecast(map, units, ghost, foe);
      consider(targetScore(map, units, unit, foe, fc) - node.cost, node,
        { type: "attack", target: foe });
    }
    if (unit.heal) {
      for (const ally of allies) {
        const d = dist(ghost, ally);
        if (ally === unit || d < 1 || d > 2 || ally.hp >= ally.maxHp) continue;
        consider(150 + (ally.maxHp - ally.hp) * 9 - node.cost, node,
          { type: "heal", target: ally });
      }
    }
    // Skills worth using.
    if (unit.skill && unit.cd <= 0) {
      const id = unit.skill.id;
      if (id === "slam" || id === "ashwave") {
        const tiles = id === "slam"
          ? areaTiles(node.x, node.y, "ring")
          : areaTiles(node.x, node.y, "square");
        const caught = foes.filter((f) => tiles.some((t) => t.x === f.x && t.y === f.y));
        if (caught.length >= 2 || (caught.length === 1 && caught[0].hp <= unit.atk)) {
          consider(caught.length * 95 - node.cost, node, { type: "skill", tile: node });
        }
      } else if (id === "hex") {
        for (const foe of foes) {
          const d = dist(ghost, foe);
          if (d >= 1 && d <= 2 && foe.status.hex <= 0 && foe.def >= 3) {
            consider(120 - node.cost, node, { type: "skill", target: foe });
          }
        }
      } else if (id === "nova" || id === "volley") {
        const shape = id === "nova" ? "square" : "cross";
        const [slo, shi] = id === "nova" ? [1, 3] : [2, 4];
        for (let ty = 0; ty < 10; ty++) for (let tx = 0; tx < 13; tx++) {
          const d = Math.abs(tx - node.x) + Math.abs(ty - node.y);
          if (d < slo || d > shi) continue;
          const tiles = areaTiles(tx, ty, shape);
          const caught = foes.filter((f) => tiles.some((t) => t.x === f.x && t.y === f.y));
          const friends = allies.filter((a) => a !== unit && tiles.some((t) => t.x === a.x && t.y === a.y));
          if ((caught.length >= 2 || (caught.length === 1 && caught[0].hp <= unit.atk)) && friends.length === 0) {
            consider(caught.length * 100 - node.cost, node,
              { type: "skill", tile: { x: tx, y: ty } });
          }
        }
      } else if (id === "shieldwall") {
        const near = allies.filter((a) => dist(ghost, a) <= 1).length;
        const threatened = foes.some((f) => dist(ghost, f) <= 6);
        if (threatened && near >= 2) consider(105 - node.cost, node, { type: "skill" });
      } else if (id === "radiance") {
        const hurt = allies.filter((a) => dist(ghost, a) <= 2 && a.hp < a.maxHp - 4);
        if (hurt.length >= 2) consider(130 - node.cost, node, { type: "skill" });
      } else if (id === "shadowstrike") {
        for (const foe of foes) {
          if (dist(ghost, foe) === 1) {
            const fc = forecast(map, units, ghost, foe, { critBonus: 45, ignoreCounter: true });
            consider(targetScore(map, units, unit, foe, fc) + 40 - node.cost, node,
              { type: "skill", target: foe });
          }
        }
      }
    }
    // Advance toward the nearest foe (or the shrine, for heroes on seize maps).
    if (!moved || true) {
      const nearest = Math.min(...foes.map((f) => dist(node, f)), 99);
      const terrainBonus = { F: 9, H: 8, T: 12, S: 20 }[map.rows[node.y][node.x]] || 0;
      let objectiveBonus = 0;
      if (unit.team === "hero" && map.objectiveType === "seize") {
        // Push for the shrine instead of stalling at the bridges.
        for (let sy = 0; sy < map.rows.length; sy++) {
          const sx = map.rows[sy].indexOf("S");
          if (sx >= 0) objectiveBonus = Math.max(0, 16 - dist(node, { x: sx, y: sy })) * 8;
        }
      }
      consider(54 - nearest * 5 + terrainBonus + objectiveBonus - node.cost * 0.5, node, { type: "wait" });
    }
  }

  if (!best) return { dest: { x: unit.x, y: unit.y }, path: [{ x: unit.x, y: unit.y }], action: { type: "wait" } };
  return {
    dest: { x: best.dest.x, y: best.dest.y },
    path: pathTo(range, best.dest.x, best.dest.y),
    action: best.action,
  };
}
