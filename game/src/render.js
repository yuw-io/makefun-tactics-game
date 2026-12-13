// Canvas rendering: painterly tiles, terrain props, range overlays, unit
// sprites with idle bob / lunge / hit-flash, projectiles and floating text.
import { TILE, COLS, ROWS } from "./data.js";
import { key } from "./board.js";

export const sprites = {};
export function loadSprites(names) {
  return Promise.all(names.map((name) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { sprites[name] = img; resolve(); };
    img.onerror = () => resolve();
    img.src = `assets/${name}.png`;
  })));
}

// Deterministic per-tile randomness so the board never shimmers.
function tileRand(x, y, salt) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) * 1274126177 >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

const TILE_COLORS = {
  ".": ["#5d7350", "#546b49"], "=": ["#8a7a5c", "#7d6e53"], "F": ["#47624a", "#3f5942"],
  "H": ["#7d8455", "#727a4d"], "~": ["#2e6b7a", "#2a6272"], "B": ["#9a8a6d", "#8d7e62"],
  "T": ["#6d7a72", "#627068"], "#": ["#4c4a48", "#434140"], "S": ["#7a6a4a", "#6e5f42"],
};

function drawTileBase(ctx, ch, x, y) {
  const px = x * TILE, py = y * TILE;
  const [a, b] = TILE_COLORS[ch] || TILE_COLORS["."];
  ctx.fillStyle = (x + y) % 2 ? a : b;
  ctx.fillRect(px, py, TILE, TILE);
  // Painterly speckle.
  for (let i = 0; i < 7; i++) {
    const rx = px + tileRand(x, y, i) * TILE;
    const ry = py + tileRand(x, y, i + 20) * TILE;
    ctx.fillStyle = tileRand(x, y, i + 40) > 0.5 ? "rgba(255,246,220,0.07)" : "rgba(10,20,14,0.10)";
    ctx.beginPath();
    ctx.ellipse(rx, ry, 3 + tileRand(x, y, i + 60) * 7, 2 + tileRand(x, y, i + 80) * 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (ch === "=" || ch === "B") {
    ctx.strokeStyle = "rgba(60,48,30,0.35)";
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(px + 4, py + i * 16);
      ctx.lineTo(px + TILE - 4, py + i * 16 + (tileRand(x, y, i) - 0.5) * 4);
      ctx.stroke();
    }
  }
}

function drawPine(ctx, cx, cy, s, tone) {
  ctx.fillStyle = "#4a3524";
  ctx.fillRect(cx - 2 * s, cy - 4 * s, 4 * s, 7 * s);
  for (let i = 0; i < 3; i++) {
    const w = (17 - i * 4) * s, top = cy - (13 + i * 9) * s;
    ctx.fillStyle = ["#2c4f3a", "#356048", "#3f7355"][i];
    if (tone) ctx.fillStyle = ["#274a38", "#2f5a44", "#39704f"][i];
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, top + 13 * s);
    ctx.lineTo(cx, top);
    ctx.lineTo(cx + w / 2, top + 13 * s);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTerrainProp(ctx, ch, x, y, time) {
  const px = x * TILE, py = y * TILE, cx = px + TILE / 2, cy = py + TILE / 2;
  if (ch === "F") {
    drawPine(ctx, px + 16 + tileRand(x, y, 3) * 7, py + 46, 1.3, false);
    drawPine(ctx, px + 42 + tileRand(x, y, 4) * 7, py + 54, 1.05, true);
    drawPine(ctx, px + 30, py + 36, 0.85, false);
  } else if (ch === "H") {
    ctx.strokeStyle = "rgba(240,230,190,0.5)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy + 16, 10 + i * 9, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(255,240,200,0.75)";
    ctx.beginPath();
    ctx.moveTo(cx - 7, py + 12); ctx.lineTo(cx, py + 4); ctx.lineTo(cx + 7, py + 12);
    ctx.closePath(); ctx.fill();
  } else if (ch === "~") {
    ctx.strokeStyle = "rgba(190,235,240,0.55)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 14 + i * 18 + Math.sin(time / 700 + x + i * 2) * 2;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + 24, wy - 5, px + 40, wy);
      ctx.quadraticCurveTo(px + 50, wy + 4, px + 58, wy);
      ctx.stroke();
    }
  } else if (ch === "T") {
    ctx.fillStyle = "#8b8d84";
    ctx.fillRect(px + 9, py + 20, 42, 36);
    ctx.fillStyle = "#2e6b62";
    ctx.beginPath();
    ctx.moveTo(px + 5, py + 22); ctx.lineTo(cx, py + 6); ctx.lineTo(px + TILE - 5, py + 22);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#76786f";
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 10 + i * 12, py + 20, 7, 6);
    ctx.fillStyle = "#2e8f86";
    ctx.beginPath();
    ctx.moveTo(cx, py + 2); ctx.lineTo(cx + 16, py + 8); ctx.lineTo(cx, py + 14);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#f5c86b";
    ctx.fillRect(cx - 3, py + 32, 6, 9);
    ctx.strokeStyle = "rgba(30,30,26,0.5)";
    ctx.strokeRect(px + 10.5, py + 18.5, 43, 37);
  } else if (ch === "#") {
    ctx.fillStyle = "#5b5854";
    ctx.fillRect(px + 4, py + 14, 56, 42);
    ctx.fillStyle = "#6a6763";
    ctx.fillRect(px + 4, py + 14, 56, 8);
    ctx.fillRect(px + 12, py + 4, 18, 14);
    ctx.strokeStyle = "rgba(20,18,16,0.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + 4, py + 32); ctx.lineTo(px + 60, py + 32);
    ctx.moveTo(px + 24, py + 14); ctx.lineTo(px + 24, py + 32);
    ctx.moveTo(px + 42, py + 32); ctx.lineTo(px + 42, py + 56);
    ctx.stroke();
  } else if (ch === "S") {
    const glow = 0.6 + Math.sin(time / 400) * 0.25;
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
    grad.addColorStop(0, `rgba(255,190,90,${glow})`);
    grad.addColorStop(1, "rgba(255,150,50,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = "#6e5f42";
    ctx.fillRect(cx - 4, cy - 2, 8, 22);
    ctx.fillStyle = "#3a2c18";
    ctx.fillRect(cx - 9, cy - 20, 18, 20);
    ctx.fillStyle = "#ffcf7a";
    ctx.fillRect(cx - 5, cy - 16, 10, 12);
    ctx.fillStyle = "#f07f3c";
    ctx.beginPath(); ctx.arc(cx, cy - 10, 3.4, 0, Math.PI * 2); ctx.fill();
  } else if (ch === "B") {
    ctx.strokeStyle = "rgba(70,54,32,0.7)";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px + 3, py + 6); ctx.lineTo(px + 3, py + TILE - 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + TILE - 3, py + 6); ctx.lineTo(px + TILE - 3, py + TILE - 6); ctx.stroke();
  }
}

function drawOverlayTile(ctx, x, y, fill, stroke) {
  const px = x * TILE, py = y * TILE;
  ctx.fillStyle = fill;
  ctx.fillRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5);
  }
}

export function drawBoard(ctx, state) {
  const { map, units, time } = state;
  ctx.save();
  if (state.shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  }
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) drawTileBase(ctx, map.rows[y][x], x, y);
  }
  // Grid.
  ctx.strokeStyle = "rgba(18,30,26,0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < COLS; x++) { ctx.moveTo(x * TILE + 0.5, 0); ctx.lineTo(x * TILE + 0.5, ROWS * TILE); }
  for (let y = 1; y < ROWS; y++) { ctx.moveTo(0, y * TILE + 0.5); ctx.lineTo(COLS * TILE, y * TILE + 0.5); }
  ctx.stroke();

  // Movement / attack / skill overlays under the props' tops but over ground.
  if (state.moveTiles) {
    for (const k of state.moveTiles) {
      const [x, y] = k.split(",").map(Number);
      drawOverlayTile(ctx, x, y, "rgba(69,160,255,0.26)", "rgba(140,200,255,0.5)");
    }
  }
  if (state.threatTiles && state.showThreat) {
    for (const k of state.threatTiles) {
      const [x, y] = k.split(",").map(Number);
      drawOverlayTile(ctx, x, y, "rgba(224,82,82,0.16)", null);
    }
  }
  if (state.attackTiles) {
    for (const t of state.attackTiles) {
      drawOverlayTile(ctx, t.x, t.y, "rgba(224,82,82,0.30)", "rgba(255,120,110,0.85)");
    }
  }
  if (state.healTiles) {
    for (const t of state.healTiles) {
      drawOverlayTile(ctx, t.x, t.y, "rgba(110,220,140,0.30)", "rgba(160,255,190,0.85)");
    }
  }
  if (state.skillTiles) {
    for (const t of state.skillTiles) {
      drawOverlayTile(ctx, t.x, t.y, "rgba(240,127,60,0.42)", "rgba(255,190,110,0.95)");
    }
  }
  // Path preview with chevrons.
  if (state.pathPreview && state.pathPreview.length > 1) {
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 3.5;
    ctx.setLineDash([2, 7]);
    ctx.lineCap = "round";
    ctx.beginPath();
    state.pathPreview.forEach((p, i) => {
      const cx = p.x * TILE + TILE / 2, cy = p.y * TILE + TILE / 2;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const end = state.pathPreview[state.pathPreview.length - 1];
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(end.x * TILE + TILE / 2, end.y * TILE + TILE / 2, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  if (state.hover && state.hoverInBoard) {
    const { x, y } = state.hover;
    ctx.strokeStyle = "rgba(255,240,200,0.95)";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4);
  }

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) drawTerrainProp(ctx, map.rows[y][x], x, y, time);
  }

  // Units sorted by row so lower units overlap correctly.
  const sorted = [...units].filter((u) => u.alive || u.deathT > 0)
    .sort((a, b) => a.py - b.py);
  for (const unit of sorted) drawUnit(ctx, state, unit);

  drawEffects(ctx, state);
  ctx.restore();

  // Vignette.
  const grad = ctx.createRadialGradient(416, 320, 300, 416, 320, 620);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(6,12,14,0.38)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, COLS * TILE, ROWS * TILE);
}

function drawUnit(ctx, state, unit) {
  const img = sprites[unit.sprite];
  const isActive = state.active === unit && unit.alive;
  const bob = unit.alive ? Math.sin(state.time / 420 + unit.bobPhase) * 2.2 : 0;
  let ox = 0, oy = 0;
  if (unit.lungeT > 0) {
    const t = Math.sin((1 - unit.lungeT) * Math.PI);
    ox = unit.lungeDx * 26 * t;
    oy = unit.lungeDy * 18 * t;
  }
  const cx = unit.px + ox;
  const groundY = unit.py + 24;
  const alpha = unit.alive ? 1 : Math.max(0, unit.deathT);
  ctx.save();
  ctx.globalAlpha = alpha;

  // Team ring + shadow.
  ctx.fillStyle = "rgba(8,14,12,0.4)";
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 4, 22, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = isActive ? 3.5 : 2.5;
  ctx.strokeStyle = unit.team === "hero" ? "#45c4b5" : "#e05252";
  if (isActive) ctx.strokeStyle = "#f4c95d";
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 4, 24, 8.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (isActive) {
    const pulse = 27 + Math.sin(state.time / 220) * 3;
    ctx.strokeStyle = "rgba(244,201,93,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, groundY + 4, pulse, pulse * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Bouncing marker.
    const my = groundY - 86 + Math.sin(state.time / 260) * 4;
    ctx.fillStyle = "#f4c95d";
    ctx.beginPath();
    ctx.moveTo(cx - 8, my); ctx.lineTo(cx + 8, my); ctx.lineTo(cx, my + 11);
    ctx.closePath(); ctx.fill();
  }

  if (img) {
    const h = unit.clsId === "brute" || unit.clsId === "warlord" ? 80 : 72;
    const w = h * (img.width / img.height);
    ctx.save();
    ctx.translate(cx, groundY + 2 + bob + oy);
    ctx.scale(unit.face, 1);
    if (unit.acted && !isActive && unit.alive) ctx.filter = "grayscale(55%) brightness(0.82)";
    if (unit.flash > 0) ctx.filter = "brightness(2.4) saturate(0.4)";
    ctx.drawImage(img, -w / 2, -h, w, h);
    ctx.restore();
  }

  if (unit.alive) {
    // HP bar.
    const bw = 46, bx = cx - bw / 2, by = groundY + 12;
    ctx.fillStyle = "rgba(8,12,12,0.78)";
    ctx.fillRect(bx - 1, by - 1, bw + 2, 8);
    const frac = Math.max(0, unit.hp / unit.maxHp);
    ctx.fillStyle = frac > 0.5 ? "#7ed957" : frac > 0.25 ? "#f4c95d" : "#e05252";
    ctx.fillRect(bx, by, bw * frac, 6);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText(`${Math.ceil(unit.hp)}`, cx, by + 6);
    // Status pips.
    let pipX = cx - 16;
    const pip = (label, color) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(pipX, groundY - 78, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#141c1e";
      ctx.font = "bold 9px Georgia, serif";
      ctx.fillText(label, pipX, groundY - 75);
      pipX += 16;
    };
    if (unit.status.burn > 0) pip("B", "#f07f3c");
    if (unit.status.hex > 0) pip("H", "#b48ce0");
    if (unit.status.shield > 0) pip("S", "#7ec8e3");
    if (unit.cd <= 0 && unit.skill && unit.team === "hero") pip("✦", "#f4c95d");
  }
  ctx.restore();
}

function drawEffects(ctx, state) {
  const fx = state.effects;
  for (const p of fx.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const proj of fx.projectiles) {
    const t = proj.t;
    const x = proj.x0 + (proj.x1 - proj.x0) * t;
    const y = proj.y0 + (proj.y1 - proj.y0) * t - Math.sin(t * Math.PI) * proj.arc;
    ctx.save();
    if (proj.kind === "arrow") {
      const ang = Math.atan2(proj.y1 - proj.y0 - Math.cos(t * Math.PI) * proj.arc * 2, proj.x1 - proj.x0);
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.strokeStyle = "#e8dcc0";
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(9, 0); ctx.stroke();
      ctx.fillStyle = "#f07f3c";
      ctx.beginPath();
      ctx.moveTo(-13, 0); ctx.lineTo(-19, -4); ctx.lineTo(-19, 4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#cfd8dc";
      ctx.beginPath();
      ctx.moveTo(9, 0); ctx.lineTo(15, -3); ctx.lineTo(15, 3);
      ctx.closePath(); ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(x, y, 1, x, y, 15);
      grad.addColorStop(0, "rgba(255,230,170,0.95)");
      grad.addColorStop(0.45, proj.kind === "hex" ? "rgba(150,220,140,0.8)" : "rgba(240,127,60,0.85)");
      grad.addColorStop(1, "rgba(240,80,40,0)");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  for (const s of fx.slashes) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, s.life);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(s.x, s.y, 30, s.angle - 1.1 + (1 - s.life) * 1.6, s.angle + 0.4 + (1 - s.life) * 1.6);
    ctx.stroke();
    ctx.restore();
  }
  for (const f of fx.floaters) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, f.life * 1.6);
    ctx.font = `bold ${f.size}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(10,14,14,0.85)";
    const y = f.y - (1 - f.life) * 46;
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, y);
    ctx.restore();
  }
}
