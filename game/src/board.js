// Board geometry: terrain lookup, Dijkstra movement ranges, paths and attack ranges.
import { COLS, ROWS, TERRAIN } from "./data.js";

export const key = (x, y) => x + "," + y;
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function terrainAt(map, x, y) {
  if (!inBoard(x, y)) return TERRAIN["#"];
  return TERRAIN[map.rows[y][x]] || TERRAIN["."];
}
export function terrainChar(map, x, y) {
  return inBoard(x, y) ? map.rows[y][x] : "#";
}

export function unitAt(units, x, y) {
  return units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

// Dijkstra over terrain costs. Enemies block passage; allies can be passed
// through but not stopped on. Returns Map key -> {x, y, cost, prev}.
export function moveRange(map, units, unit) {
  const start = { x: unit.x, y: unit.y, cost: 0, prev: null };
  const seen = new Map([[key(unit.x, unit.y), start]]);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBoard(nx, ny)) continue;
      const step = terrainAt(map, nx, ny).cost;
      if (step >= 99) continue;
      const occupant = unitAt(units, nx, ny);
      if (occupant && occupant.team !== unit.team) continue;
      const cost = cur.cost + step;
      if (cost > unit.mov) continue;
      const k = key(nx, ny);
      if (seen.has(k) && seen.get(k).cost <= cost) continue;
      const node = { x: nx, y: ny, cost, prev: cur };
      seen.set(k, node);
      queue.push(node);
    }
  }
  // Tiles another unit stands on are not legal destinations.
  for (const [k, node] of [...seen]) {
    const occ = unitAt(units, node.x, node.y);
    if (occ && occ !== unit) seen.delete(k);
  }
  return seen;
}

export function pathTo(range, x, y) {
  let node = range.get(key(x, y));
  if (!node) return null;
  const path = [];
  while (node) { path.unshift({ x: node.x, y: node.y }); node = node.prev; }
  return path;
}

// Effective weapon range, including the archer's hill bonus.
export function weaponRange(map, unit) {
  let [lo, hi] = unit.range;
  if ((unit.clsId === "archer" || unit.clsId === "bowman") && terrainChar(map, unit.x, unit.y) === "H") hi += 1;
  return [lo, hi];
}

export function tilesInRange(unit, lo, hi) {
  const out = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const d = Math.abs(x - unit.x) + Math.abs(y - unit.y);
      if (d >= lo && d <= hi) out.push({ x, y });
    }
  }
  return out;
}

// Every tile the unit could attack after moving (union over its move range).
export function threatTiles(map, units, unit) {
  const [lo, hi] = weaponRange(map, unit);
  const threat = new Set();
  for (const node of moveRange(map, units, unit).values()) {
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const d = Math.abs(x - node.x) + Math.abs(y - node.y);
        if (d >= lo && d <= hi) threat.add(key(x, y));
      }
    }
  }
  return threat;
}

// Walls block ranged lines; sampled along the segment between tile centres.
export function lineBlocked(map, a, b) {
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = Math.round(a.x + (b.x - a.x) * t);
    const y = Math.round(a.y + (b.y - a.y) * t);
    if ((x !== a.x || y !== a.y) && (x !== b.x || y !== b.y) && terrainChar(map, x, y) === "#") {
      return true;
    }
  }
  return false;
}

export function areaTiles(cx, cy, shape) {
  const out = [];
  if (shape === "cross") {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (inBoard(cx + dx, cy + dy)) out.push({ x: cx + dx, y: cy + dy });
    }
  } else if (shape === "square") {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (inBoard(cx + dx, cy + dy)) out.push({ x: cx + dx, y: cy + dy });
      }
    }
  } else if (shape === "ring") {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      if (inBoard(cx + dx, cy + dy)) out.push({ x: cx + dx, y: cy + dy });
    }
  }
  return out;
}
