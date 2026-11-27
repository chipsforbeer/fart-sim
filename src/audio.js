// Procedural fart synthesis. A buzzing sphincter is, acoustically, a lip-reed:
// a pulse train with a wobbling pitch, low-passed by a lot of soft tissue.
let ctx = null;
export let muted = false;
export function setMuted(m) {
  muted = m;
}
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function play(name, opts = {}) {
  if (muted) return;
  try {
    if (name === 'fart') fart(opts);
    else if (name === 'ding') ding();
  } catch (e) {
    console.warn(e);
  }
}

function fart({ delivery = 'standard', volume = 90, duration = 0.9, pulses = 1 }) {
  const a = ac();
  const now = a.currentTime + 0.02;
  if (delivery === 'sbd') {
    // the faintest hiss. you'll never prove it.
    const len = duration;
    const buf = a.createBuffer(1, a.sampleRate * len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.02 * Math.sin((Math.PI * i) / d.length);
    const s = a.createBufferSource();
    s.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 3000;
    s.connect(f).connect(a.destination);
    s.start(now);
    return;
  }
  const base = delivery === 'trumpet' ? 165 : delivery === 'machinegun' ? 95 : 78;
  const loud = Math.min(0.55, 0.18 + volume / 600);
  const osc = a.createOscillator();
  osc.type = 'sawtooth';
  const pitch = osc.frequency;
  pitch.setValueAtTime(base * 0.9, now);
  // pitch wobble
  const steps = Math.ceil(duration * 30);
  for (let i = 1; i <= steps; i++) {
    const tt = now + (i / steps) * duration;
    const drift = delivery === 'trumpet' ? 1 + 0.35 * Math.sin((i / steps) * Math.PI) : 1 - 0.25 * (i / steps);
    pitch.linearRampToValueAtTime(base * drift * (0.85 + Math.random() * 0.3), tt);
  }
  // flutter (amplitude modulation of the "reed")
  const lfo = a.createOscillator();
  lfo.frequency.value = 18 + Math.random() * 14;
  const lfoGain = a.createGain();
  lfoGain.gain.value = 0.5;
  const amp = a.createGain();
  amp.gain.value = 0.5;
  lfo.connect(lfoGain).connect(amp.gain);

  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = delivery === 'trumpet' ? 1400 : 700;
  lp.Q.value = 6;

  const env = a.createGain();
  env.gain.setValueAtTime(0, now);
  if (pulses > 1) {
    const seg = duration / pulses;
    for (let p = 0; p < pulses; p++) {
      const s = now + p * seg;
      env.gain.setValueAtTime(0, s);
      env.gain.linearRampToValueAtTime(loud, s + 0.02);
      env.gain.linearRampToValueAtTime(loud * 0.6, s + seg * 0.45);
      env.gain.linearRampToValueAtTime(0, s + seg * 0.5);
    }
  } else {
    env.gain.linearRampToValueAtTime(loud, now + 0.04);
    env.gain.setValueAtTime(loud, now + duration * 0.7);
    env.gain.linearRampToValueAtTime(0, now + duration);
  }
  // a little wet noise
  const nb = a.createBuffer(1, a.sampleRate * duration, a.sampleRate);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.25;
  const noise = a.createBufferSource();
  noise.buffer = nb;
  const nf = a.createBiquadFilter();
  nf.type = 'bandpass';
  nf.frequency.value = 400;

  osc.connect(amp).connect(lp).connect(env).connect(a.destination);
  noise.connect(nf).connect(env);
  osc.start(now);
  lfo.start(now);
  noise.start(now);
  osc.stop(now + duration + 0.1);
  lfo.stop(now + duration + 0.1);
}

function ding() {
  const a = ac();
  const now = a.currentTime;
  for (const [f, d] of [[1318.5, 0], [1046.5, 0.35]]) {
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = a.createGain();
    g.gain.setValueAtTime(0, now + d);
    g.gain.linearRampToValueAtTime(0.2, now + d + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + d + 1.2);
    o.connect(g).connect(a.destination);
    o.start(now + d);
    o.stop(now + d + 1.3);
  }
}

/** Call from a user gesture so later (sim-triggered) sounds are allowed to play. */
export function unlock() {
  try {
    ac();
  } catch (e) {
    /* no audio */
  }
}
