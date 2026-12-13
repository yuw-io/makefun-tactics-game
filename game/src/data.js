// Emberline data: unit classes, terrain rules, skills and the three campaign maps.

export const TILE = 60;
export const COLS = 13;
export const ROWS = 10;

export const TERRAIN = {
  ".": { name: "Ashen field", cost: 1, def: 0, evade: 0, note: "Open ground. No cover." },
  "=": { name: "Old road", cost: 1, def: 0, evade: 0, note: "Worn cobbles. Fast, exposed." },
  "F": { name: "Pine forest", cost: 2, def: 1, evade: 20, note: "Cover: +1 DEF, attackers −20 hit." },
  "H": { name: "Hill", cost: 2, def: 1, evade: 10, note: "High ground: +1 DEF, +10 hit & +1 dmg striking down; bows +1 range." },
  "~": { name: "River", cost: 99, def: 0, evade: 0, note: "Impassable. Cross at a bridge." },
  "B": { name: "Stone bridge", cost: 1, def: 0, evade: 0, note: "A choke point. Hold it or rush it." },
  "T": { name: "Watch fort", cost: 2, def: 2, evade: 15, heal: 4, note: "Strong cover: +2 DEF, −15 hit, heals 4 HP each round." },
  "#": { name: "Ruined wall", cost: 99, def: 0, evade: 0, note: "Blocks movement and arrows." },
  "S": { name: "Ember shrine", cost: 1, def: 1, evade: 10, note: "Seize this tile to win the map." },
};

export const CLASSES = {
  knight: {
    name: "Ser Branna", cls: "Lantern Knight", sprite: "hero-knight", team: "hero",
    hp: 36, atk: 10, def: 6, spd: 5, mov: 4, range: [1, 1], weapon: "Broad sword",
    skill: { id: "shieldwall", name: "Shield Wall", cd: 3, desc: "Self & adjacent allies +3 DEF until next round." },
    passive: "Guard: adjacent allies take −2 damage.",
    blurb: "A wall with a lantern. Holds bridges alone.",
  },
  archer: {
    name: "Wren", cls: "Road Archer", sprite: "hero-archer", team: "hero",
    hp: 24, atk: 9, def: 3, spd: 8, mov: 5, range: [2, 3], weapon: "Longbow",
    skill: { id: "volley", name: "Ember Volley", cd: 3, desc: "Rain arrows on a cross at range 2–4: 70% damage to enemies caught." },
    passive: "High ground extends bow range by 1.",
    blurb: "Kills from the hill before they see the string.",
  },
  mage: {
    name: "Odric", cls: "Ember Mage", sprite: "hero-mage", team: "hero",
    hp: 22, atk: 12, def: 2, spd: 6, mov: 4, range: [1, 2], weapon: "Ember staff",
    skill: { id: "nova", name: "Ember Nova", cd: 3, desc: "3×3 blast at range 1–3: full damage to enemies caught + Burning." },
    passive: "Magic ignores half of terrain DEF.",
    blurb: "The ash road fears his weather.",
  },
  cleric: {
    name: "Sister Pell", cls: "Lantern Cleric", sprite: "hero-cleric", team: "hero",
    hp: 26, atk: 6, def: 3, spd: 7, mov: 5, range: [1, 2], weapon: "Lantern staff",
    heal: 13,
    skill: { id: "radiance", name: "Radiance", cd: 4, desc: "Heal all allies within 2 tiles for 9 and cleanse Burning/Hex." },
    passive: "Mend: heal an ally for 13 at range 1–2 instead of attacking.",
    blurb: "Keeps the line lit and breathing.",
  },
  rogue: {
    name: "Kestrel", cls: "Ash Rogue", sprite: "hero-rogue", team: "hero",
    hp: 26, atk: 9, def: 3, spd: 10, mov: 6, range: [1, 1], weapon: "Twin daggers",
    skill: { id: "shadowstrike", name: "Shadowstrike", cd: 3, desc: "Strike with +45 crit; the target cannot counter." },
    passive: "Backstab: flanking hits deal +4 damage.",
    blurb: "First in the order, last thing they see.",
  },
  raider: {
    name: "Ash Raider", cls: "Raider", sprite: "enemy-raider", team: "enemy",
    hp: 24, atk: 8, def: 4, spd: 6, mov: 5, range: [1, 1], weapon: "Notched axe",
    skill: null, passive: "—", blurb: "",
  },
  bowman: {
    name: "Ash Bowman", cls: "Bowman", sprite: "enemy-bowman", team: "enemy",
    hp: 19, atk: 7, def: 2, spd: 7, mov: 5, range: [2, 3], weapon: "Recurve bow",
    skill: null, passive: "—", blurb: "",
  },
  hexer: {
    name: "Ash Hexer", cls: "Hexer", sprite: "enemy-hexer", team: "enemy",
    hp: 18, atk: 9, def: 2, spd: 6, mov: 4, range: [1, 2], weapon: "Hex censer",
    skill: { id: "hex", name: "Withering Hex", cd: 3, desc: "Target −3 DEF for 2 rounds." },
    passive: "—", blurb: "",
  },
  brute: {
    name: "Ash Brute", cls: "Brute", sprite: "enemy-brute", team: "enemy",
    hp: 40, atk: 11, def: 5, spd: 4, mov: 4, range: [1, 1], weapon: "Spiked maul",
    skill: { id: "slam", name: "Maul Slam", cd: 3, desc: "Hits every foe around him for 70% damage." },
    passive: "—", blurb: "",
  },
  warlord: {
    name: "Varg the Ashen", cls: "Ash Warlord", sprite: "enemy-boss", team: "enemy",
    hp: 52, atk: 13, def: 7, spd: 7, mov: 5, range: [1, 1], weapon: "Ashen greatsword",
    skill: { id: "ashwave", name: "Ashen Wave", cd: 3, desc: "Wave of ash around him: 80% damage to foes caught." },
    passive: "Ember-heart: regains 3 HP each round.",
    blurb: "",
  },
};

export const HERO_ORDER = ["knight", "archer", "mage", "cleric", "rogue"];

// Maps are 13 wide x 10 tall. Heroes deploy left, enemies right.
export const MAPS = [
  {
    id: "ash-road",
    name: "The Ash Road",
    sub: "Map I — an ambush in the pines",
    objective: "Rout the ash raiders",
    objectiveType: "rout",
    par: 7,
    intro: "Raiders burned the toll-house and wait in the pines. Drive them off the road — use the forest before they do.",
    rows: [
      "....F....F...",
      "..F....==....",
      ".....F.==..F.",
      ".H..H.F==....",
      "..F...==..H..",
      "....F.==.F...",
      ".F....==.....",
      "....H.==..F..",
      "..F...==.....",
      ".....F==..F..",
    ],
    heroes: [[1, 4], [1, 3], [0, 5], [1, 6], [2, 5]],
    enemies: [
      ["raider", 9, 3], ["raider", 10, 6], ["bowman", 11, 2],
      ["raider", 8, 7], ["hexer", 11, 7], ["bowman", 10, 4],
    ],
  },
  {
    id: "river-ford",
    name: "The River Ford",
    sub: "Map II — two bridges, one shrine",
    objective: "Seize the ember shrine — or rout them all",
    objectiveType: "seize",
    par: 9,
    intro: "The shrine lantern must be relit. Cross by either bridge, hold the choke points, and put a hero on the shrine. Expect riders from the east bank.",
    rows: [
      "....F~~..F...",
      ".H...~~......",
      "..F..BB..F.H.",
      ".....~~......",
      ".F.T.~~..T...",
      ".....~~......",
      "..H..BB...F..",
      "....F~~......",
      ".F...~~.F..S.",
      ".....~~......",
    ],
    heroes: [[1, 4], [1, 2], [0, 5], [1, 6], [2, 5]],
    enemies: [
      ["raider", 8, 2], ["raider", 8, 6], ["bowman", 10, 1],
      ["hexer", 10, 5], ["brute", 9, 4], ["bowman", 11, 7], ["raider", 11, 8],
    ],
    reinforcements: { round: 4, units: [["raider", 12, 0], ["bowman", 12, 9]] },
  },
  {
    id: "ember-keep",
    name: "Ember Keep",
    sub: "Map III — Varg the Ashen",
    objective: "Defeat Varg the Ashen",
    objectiveType: "boss",
    par: 10,
    intro: "Varg holds the keep gate and his ember-heart mends him every round. Break his guard with hexes and flanks — then finish him before the ash does.",
    rows: [
      "..F..#...#...",
      ".....#..T....",
      ".H...#.......",
      "....F..F..H..",
      "..F......F...",
      ".....TT......",
      ".H...TT...F..",
      "....F....#...",
      "..F..#...#...",
      ".....#..F....",
    ],
    heroes: [[1, 4], [1, 3], [0, 5], [1, 6], [2, 5]],
    enemies: [
      ["raider", 8, 3], ["raider", 8, 6], ["bowman", 10, 2],
      ["hexer", 10, 7], ["brute", 9, 5], ["bowman", 11, 4],
      ["raider", 8, 8], ["warlord", 11, 5],
    ],
  },
];

export const UPGRADES = [
  { id: "vigor", icon: "♥", name: "Hardened Company", desc: "Every hero +5 max HP and fully healed." },
  { id: "edges", icon: "⚔", name: "Keen Edges", desc: "Every hero +1 ATK for the rest of the campaign." },
  { id: "boots", icon: "➤", name: "Road Boots", desc: "Every hero +1 MOV. Positioning wins wars." },
  { id: "plate", icon: "⛨", name: "Lantern Plate", desc: "Every hero +1 DEF for the rest of the campaign." },
  { id: "swift", icon: "≋", name: "Swift Orders", desc: "Every hero +2 SPD — act earlier every round." },
  { id: "focus", icon: "◎", name: "Ember Focus", desc: "Skills recharge 1 round faster (min 2)." },
];
