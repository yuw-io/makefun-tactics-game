// DOM side panel: unit card, damage forecast, action buttons, terrain card,
// battle log and the turn-order ribbon.
import { TERRAIN } from "./data.js";

const $ = (id) => document.getElementById(id);

export function renderRibbon(order, active, onPick) {
  const ribbon = $("ribbon");
  ribbon.innerHTML = "";
  for (const unit of order) {
    if (!unit.alive) continue;
    const slot = document.createElement("div");
    slot.className = `ribbon-slot ${unit.team}` +
      (unit === active ? " active" : "") + (unit.acted ? " done" : "");
    slot.title = `${unit.name} — ${unit.cls} · SPD ${unit.spd} · HP ${Math.ceil(unit.hp)}/${unit.maxHp}`;
    slot.innerHTML = `<img src="assets/${unit.sprite}.png" alt="">
      <span class="spd">${unit.spd}</span>
      <div class="hp-pip" style="width:${Math.max(0, unit.hp / unit.maxHp) * 100}%"></div>`;
    slot.addEventListener("click", () => onPick(unit));
    ribbon.appendChild(slot);
  }
}

export function renderUnitCard(unit) {
  const card = $("unit-card");
  if (!unit) { card.innerHTML = `<div class="card">Select a unit.</div>`; return; }
  const frac = Math.max(0, unit.hp / unit.maxHp);
  const chips = [];
  if (unit.status.burn > 0) chips.push(`<span class="status-chip bad">Burning ${unit.status.burn}</span>`);
  if (unit.status.hex > 0) chips.push(`<span class="status-chip bad">Hexed −3 DEF</span>`);
  if (unit.status.shield > 0) chips.push(`<span class="status-chip">Shield Wall +3 DEF</span>`);
  const skill = unit.skill
    ? `<div class="skill-line">✦ <b>${unit.skill.name}</b>${unit.cd > 0 ? ` (ready in ${unit.cd})` : " — ready (Q)"}</div>`
    : "";
  card.innerHTML = `<div class="card">
    <div class="unit-head">
      <img class="unit-portrait ${unit.team}" src="assets/${unit.sprite}.png" alt="">
      <div>
        <div class="unit-team ${unit.team}">${unit.team === "hero" ? "YOUR COMPANY" : "ASH RAIDERS"}</div>
        <div class="unit-name">${unit.name}</div>
        <div class="unit-class">${unit.cls} · ${unit.weapon} · range ${unit.range[0]}–${unit.range[1]}</div>
      </div>
    </div>
    <div class="hp-row"><span>HP</span>
      <div class="hp-bar"><div class="hp-fill ${frac <= 0.3 ? "low" : ""}" style="width:${frac * 100}%"></div></div>
      <b>${Math.ceil(unit.hp)} / ${unit.maxHp}</b>
    </div>
    <div class="stat-grid">
      <div class="stat"><b>${unit.atk}</b><span>ATK</span></div>
      <div class="stat"><b>${unit.def}</b><span>DEF</span></div>
      <div class="stat"><b>${unit.spd}</b><span>SPD</span></div>
      <div class="stat"><b>${unit.mov}</b><span>MOV</span></div>
      <div class="stat"><b>${unit.range[0]}–${unit.range[1]}</b><span>RANGE</span></div>
      <div class="stat"><b>${unit.kills}</b><span>KILLS</span></div>
    </div>
    ${skill}
    <div class="skill-line">${unit.passive}</div>
    ${chips.join("")}
  </div>`;
}

export function renderForecast(attacker, defender, fc, title = "DAMAGE FORECAST") {
  const box = $("forecast");
  if (!fc) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  const mods = fc.mods.map((m) =>
    `<div class="${m.good ? "good" : "bad"}">${m.good ? "▲" : "▼"} ${m.text}</div>`).join("");
  const counter = fc.counter
    ? `<div class="fc-counter">↩ Counter: ${defender.name} strikes back — ${fc.counter.dmg} dmg at ${fc.counter.hit}% hit</div>`
    : `<div class="fc-counter">No counterattack possible.</div>`;
  box.innerHTML = `<div class="card" style="border:none;padding:0;background:none">
    <h3>${title}</h3>
    <div class="fc-row">
      <div class="fc-side ${attacker.team}"><img src="assets/${attacker.sprite}.png" alt="">
        <div class="fc-name">${attacker.name}</div></div>
      <div class="fc-vs">⚔</div>
      <div class="fc-side ${defender.team}"><img src="assets/${defender.sprite}.png" alt="">
        <div class="fc-name">${defender.name}</div>
        <div style="font-size:11.5px;color:var(--dim)">HP ${Math.ceil(defender.hp)}/${defender.maxHp}</div></div>
    </div>
    <div class="fc-nums">
      <div><b>${fc.dmg}${fc.lethal ? " ☠" : ""}</b><span>DAMAGE</span></div>
      <div><b>${fc.hit}%</b><span>HIT</span></div>
      <div><b>${fc.crit}%</b><span>CRIT ×1.6</span></div>
    </div>
    ${mods ? `<div class="fc-mods">${mods}</div>` : ""}
    ${counter}
  </div>`;
  box.className = "card";
}

export function renderActions(actions) {
  const wrap = $("actions");
  wrap.innerHTML = "";
  for (const action of actions) {
    const btn = document.createElement("button");
    btn.className = "act-btn" + (action.armed ? " armed" : "");
    btn.disabled = !!action.disabled;
    btn.innerHTML = `${action.key ? `<span class="key">${action.key}</span>` : ""}${action.label}<small>${action.sub || ""}</small>`;
    btn.addEventListener("click", action.onClick);
    wrap.appendChild(btn);
  }
}

export function renderTerrain(map, x, y) {
  const card = $("terrain-card");
  if (x == null) {
    card.innerHTML = `<div class="card"><b>Terrain</b><br>Hover a tile — forest, hills and forts change the maths.</div>`;
    return;
  }
  const ch = map.rows[y][x];
  const t = TERRAIN[ch];
  const eff = [];
  if (t.def) eff.push(`+${t.def} DEF`);
  if (t.evade) eff.push(`−${t.evade} enemy hit`);
  if (t.heal) eff.push(`heals ${t.heal}/round`);
  if (t.cost >= 99) eff.push("impassable");
  else if (t.cost > 1) eff.push(`move cost ${t.cost}`);
  card.innerHTML = `<div class="card"><b>${t.name}</b> <span class="t-eff">${eff.join(" · ")}</span><br>${t.note}</div>`;
}

export function logLine(html, cls = "") {
  const log = $("log");
  const div = document.createElement("div");
  if (cls) div.className = cls;
  div.innerHTML = html;
  log.appendChild(div);
  while (log.children.length > 60) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}

export function clearLog() { $("log").innerHTML = ""; }

export function setObjective(text) { $("objective-text").textContent = text; }
export function setTurn(round, phase) {
  $("turn-label").textContent = `ROUND ${round}`;
  $("phase-label").textContent = phase;
}

let bannerTimer = null;
export function showBanner(main, sub = "", ms = 1500) {
  const banner = $("banner");
  banner.innerHTML = `${main}${sub ? `<small>${sub}</small>` : ""}`;
  banner.classList.remove("hidden");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => banner.classList.add("hidden"), ms);
}

let toastTimer = null;
export function showToast(text, ms = 4200) {
  const toast = $("toast");
  toast.textContent = text;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), ms);
}
