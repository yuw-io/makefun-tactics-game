// Tiny WebAudio synth: every sound is generated, nothing is loaded.
let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensure() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = "sine", gain = 0.12, slide = 0, delay = 0 } = {}) {
  if (muted) return;
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, { gain = 0.1, freq = 1200, delay = 0 } = {}) {
  if (muted) return;
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  const amp = ac.createGain();
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  select() { tone(660, 0.07, { type: "triangle", gain: 0.06 }); },
  move() { noise(0.09, { gain: 0.035, freq: 500 }); },
  confirm() { tone(523, 0.09, { type: "triangle", gain: 0.08 }); tone(784, 0.12, { type: "triangle", gain: 0.08, delay: 0.07 }); },
  bow() { noise(0.16, { gain: 0.09, freq: 2400 }); tone(320, 0.14, { slide: -180, gain: 0.05 }); },
  slash() { noise(0.13, { gain: 0.12, freq: 3200 }); },
  fire() { noise(0.4, { gain: 0.13, freq: 700 }); tone(180, 0.35, { type: "sawtooth", slide: 160, gain: 0.04 }); },
  hit() { tone(150, 0.16, { type: "square", slide: -70, gain: 0.1 }); noise(0.1, { gain: 0.08, freq: 900 }); },
  crit() { tone(880, 0.2, { type: "square", slide: -420, gain: 0.09 }); noise(0.22, { gain: 0.14, freq: 1800 }); },
  miss() { noise(0.18, { gain: 0.06, freq: 3800 }); },
  heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, { type: "sine", gain: 0.07, delay: i * 0.09 })); },
  shield() { tone(392, 0.25, { type: "triangle", gain: 0.09 }); tone(587, 0.3, { type: "triangle", gain: 0.07, delay: 0.08 }); },
  hex() { tone(233, 0.4, { type: "sawtooth", slide: -60, gain: 0.05 }); tone(247, 0.4, { type: "sawtooth", slide: -50, gain: 0.04, delay: 0.05 }); },
  death() { tone(220, 0.5, { type: "triangle", slide: -150, gain: 0.1 }); noise(0.35, { gain: 0.05, freq: 400 }); },
  turn() { tone(440, 0.1, { type: "triangle", gain: 0.06 }); },
  enemyTurn() { tone(196, 0.22, { type: "triangle", gain: 0.08 }); tone(185, 0.26, { type: "triangle", gain: 0.08, delay: 0.14 }); },
  victory() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.34, { type: "triangle", gain: 0.1, delay: i * 0.14 })); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, { type: "triangle", gain: 0.09, delay: i * 0.18 })); },
};
