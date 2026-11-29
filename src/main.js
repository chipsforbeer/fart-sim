import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import car from './envs/car.js';
import bed from './envs/bed.js';
import elevator from './envs/elevator.js';
import airplane from './envs/airplane.js';
import { Simulation, MAXP, DT, ESCAPE_LIFE } from './sim.js';
import { FLUID, INLET } from './fluid.js';
import * as chem from './chem.js';
import * as audio from './audio.js';
import { SHIRTS } from './people.js';
import { ENV_FLAVOR } from './quips.js';

const ENVS = { car, bed, elevator, airplane };

// ------------------------------------------------------------------ state
const state = {
  envId: 'car',
  people: car.defaultPeople,
  culprit: 0,
  toggles: {},
  diet: 'burrito',
  potency: chem.DIETS.burrito.h2s,
  volume: 90,
  density: +chem.flatusDensity(chem.DIETS.burrito.comp).toFixed(3),
  delivery: 'standard',
  underwear: 'cotton',
  airDir: 'off',
  airSpeed: 0.4,
  gust: 0.15,
};
function defaultToggles(env) {
  const t = {};
  for (const tg of env.toggles) t[tg.id] = tg.default;
  return t;
}
state.toggles = defaultToggles(car);

let sim = null;
let playing = true;
let speed = 1;
let showFlow = true;
let showZones = false;
let showLabels = true;

// ------------------------------------------------------------------ three
const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.style.position = 'absolute';
labelRenderer.domElement.style.inset = '0';
labelRenderer.domElement.style.pointerEvents = 'none';
viewport.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1014);
scene.fog = new THREE.Fog(0x0d1014, 12, 40);
const camera = new THREE.PerspectiveCamera(45, 1, 0.02, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.HemisphereLight(0xdbeafe, 0x2b2118, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(4, 8, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -4;
sun.shadow.camera.right = 4;
sun.shadow.camera.top = 4;
sun.shadow.camera.bottom = -4;
sun.shadow.bias = -0.0005;
scene.add(sun);
scene.add(sun.target);
const fill = new THREE.PointLight(0xfff1d6, 0.6, 8);
scene.add(fill);

const grid = new THREE.GridHelper(30, 60, 0x1e2630, 0x161c24);
grid.position.y = -0.56;
scene.add(grid);

const world = new THREE.Group(); // env + people
scene.add(world);
let envGroup = null;
let envUpdate = null;
const peopleGroup = new THREE.Group();
world.add(peopleGroup);
const labels = [];

// --- gas particles
const gasGeo = new THREE.BufferGeometry();
const gasPos = new Float32Array(MAXP * 3);
const gasConc = new Float32Array(MAXP);
const gasCol = new Float32Array(MAXP * 3);
const gasFade = new Float32Array(MAXP);
gasGeo.setAttribute('position', new THREE.BufferAttribute(gasPos, 3).setUsage(THREE.DynamicDrawUsage));
gasGeo.setAttribute('aConc', new THREE.BufferAttribute(gasConc, 1).setUsage(THREE.DynamicDrawUsage));
gasGeo.setAttribute('aColor', new THREE.BufferAttribute(gasCol, 3).setUsage(THREE.DynamicDrawUsage));
gasGeo.setAttribute('aFade', new THREE.BufferAttribute(gasFade, 1).setUsage(THREE.DynamicDrawUsage));
// each person's farts are tinted with their shirt colour
const OWNER_RGB = SHIRTS.map((c) => new THREE.Color(c).convertSRGBToLinear());
gasGeo.setDrawRange(0, 0);
const gasMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uSize: { value: 0.0425 }, uScale: { value: 800 } },
  vertexShader: /* glsl */ `
    attribute float aConc;
    attribute vec3 aColor;
    attribute float aFade;
    uniform float uSize; uniform float uScale;
    varying float vC;
    varying vec3 vCol;
    varying float vFade;
    void main(){
      vC = aConc;
      vCol = aColor;
      vFade = aFade;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = aConc < 0.0 ? 0.0 : uSize * uScale * (1.35 - 0.6 * aConc) / -mv.z;
    }`,
  fragmentShader: /* glsl */ `
    varying float vC;
    varying vec3 vCol;
    varying float vFade;
    void main(){
      vec2 d = gl_PointCoord - 0.5;
      float r = length(d);
      if (r > 0.5) discard;
      float soft = smoothstep(0.5, 0.0, r);
      // owner's colour: pastel when dilute, deep and saturated when concentrated
      vec3 col = mix(mix(vCol, vec3(1.0), 0.45), vCol * 0.75, vC);
      float a = soft * (0.07 + 0.55 * vC * vC + 0.1 * vC);
      gl_FragColor = vec4(col, min(0.9, a * vFade));
    }`,
});
const gas = new THREE.Points(gasGeo, gasMat);
gas.frustumCulled = false;
gas.renderOrder = 10;
world.add(gas);

// --- flow arrows
const FLOW_MAX = 9000;
const flowGeo = new THREE.BufferGeometry();
const flowPos = new Float32Array(FLOW_MAX * 6);
const flowCol = new Float32Array(FLOW_MAX * 6);
flowGeo.setAttribute('position', new THREE.BufferAttribute(flowPos, 3).setUsage(THREE.DynamicDrawUsage));
flowGeo.setAttribute('color', new THREE.BufferAttribute(flowCol, 3).setUsage(THREE.DynamicDrawUsage));
const flowLines = new THREE.LineSegments(flowGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75 }));
flowLines.frustumCulled = false;
world.add(flowLines);

// --- nose zones
const zonesGroup = new THREE.Group();
world.add(zonesGroup);

function resize() {
  const w = viewport.clientWidth,
    h = viewport.clientHeight;
  renderer.setSize(w, h);
  labelRenderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  gasMat.uniforms.uScale.value = (h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
}
window.addEventListener('resize', resize);
new ResizeObserver(() => resize()).observe(viewport);

function resetCamera() {
  const env = ENVS[state.envId];
  controls.target.set(...env.camera.target);
  // presets are framed for a wide window; back off on narrow/portrait screens
  const aspect = viewport.clientWidth / Math.max(1, viewport.clientHeight);
  const back = Math.min(2.2, Math.max(1, 1.35 / aspect));
  camera.position.set(...env.camera.pos).sub(controls.target).multiplyScalar(back).add(controls.target);
  controls.update();
}

// ------------------------------------------------------------------ sim lifecycle
const logEl = document.getElementById('log');
function addLog(text, kind = 'info', t = sim ? sim.t : 0) {
  const d = document.createElement('div');
  d.className = `l ${kind}`;
  d.innerHTML = `<span class="tt">${t.toFixed(1)}s</span>`;
  d.appendChild(document.createTextNode(text));
  logEl.appendChild(d);
  logEl.scrollTop = logEl.scrollHeight;
  while (logEl.children.length > 120) logEl.firstChild.remove();
}

function simParams() {
  return {
    people: state.people,
    culprit: state.culprit,
    toggles: state.toggles,
    potency: state.potency,
    volume: state.volume,
    density: state.density,
    delivery: state.delivery,
    underwear: state.underwear,
    airDir: state.airDir,
    airSpeed: state.airSpeed,
    gust: state.gust,
  };
}

function newSim() {
  const env = ENVS[state.envId];
  logEl.innerHTML = '';
  hideReport();
  sim = new Simulation(env, simParams(), {
    log: (text, kind, t) => addLog(text, kind, t),
    sound: (name, opts) => audio.play(name, opts),
    onRebuild: () => buildEnvScene(),
    onReport: (r) => showReport(r),
  });
  sim.params = simParams(); // live object
  let airM3 = 0;
  for (let c = 0; c < sim.fluid.N; c++) if (sim.fluid.type[c] !== 1) airM3 += sim.cellVolMl / 1e6;
  addLog(`📐 ${env.label}: ${airM3.toFixed(2)} m³ of air, ${sim.fluid.nx}×${sim.fluid.ny}×${sim.fluid.nz} grid (${(env.h * 100).toFixed(1)} cm cells).`, 'event', 0);
  for (const f of ENV_FLAVOR[env.id] || []) addLog(f, 'info', 0);
  buildEnvScene();
  buildPeople();
  buildActions();
  renderReadouts(true);
  accum = 0;
}

function buildEnvScene() {
  const env = ENVS[state.envId];
  if (envGroup) {
    world.remove(envGroup);
    envGroup.traverse((o) => {
      o.geometry?.dispose?.();
    });
  }
  const built = env.buildScene(sim.toggles, sim.envState, sim);
  envGroup = built.group;
  envUpdate = built.update;
  envGroup.traverse((o) => {
    if (o.isMesh && o.material && !o.material.transparent) o.receiveShadow = true;
  });
  world.add(envGroup);
  const L = sim.size;
  fill.position.set(L[0] / 2, L[1] * 0.9, L[2] / 2);
  sun.target.position.set(L[0] / 2, 0, L[2] / 2);
  sun.position.set(L[0] / 2 + 3, 8, L[2] / 2 + 2);
  buildZones();
  buildActions();
}

function buildPeople() {
  for (const l of labels) l.obj.removeFromParent();
  labels.length = 0;
  peopleGroup.clear();
  sim.people.forEach((p, i) => {
    peopleGroup.add(p.mesh);
    const div = document.createElement('div');
    div.className = 'plabel';
    div.innerHTML = `<div class="face">😌</div><div class="nm">${p.name}</div><div class="ou"></div>`;
    const obj = new CSS2DObject(div);
    obj.position.set(...p.top);
    world.add(obj);
    if (i === state.culprit) div.classList.add('culprit');
    labels.push({ obj, div, face: div.querySelector('.face'), ou: div.querySelector('.ou'), i });
  });
  buildZones();
}

function buildZones() {
  zonesGroup.clear();
  if (!sim) return;
  for (const [i, p] of sim.people.entries()) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 10),
      new THREE.MeshBasicMaterial({ color: SHIRTS[i % SHIRTS.length], wireframe: true, transparent: true, opacity: 0.35 }),
    );
    m.position.set(...p.nose);
    zonesGroup.add(m);
  }
  zonesGroup.visible = showZones;
}

function buildActions() {
  const el = document.getElementById('actions');
  el.innerHTML = '';
  const env = ENVS[state.envId];
  for (const a of env.actions || []) {
    if (a.when && !a.when(sim.toggles)) continue;
    const b = document.createElement('button');
    b.textContent = a.label;
    b.onclick = () => {
      env.onAction(a.id, sim);
      renderSetup();
    };
    el.appendChild(b);
  }
}

// ------------------------------------------------------------------ per-frame visuals
function updateGas() {
  const n = sim.pCount;
  const F = sim.fluid;
  for (let i = 0; i < n; i++) {
    if (!sim.alive[i]) {
      gasConc[i] = -1;
      continue;
    }
    const x = sim.px[i], y = sim.py[i], z = sim.pz[i];
    gasPos[i * 3] = x;
    gasPos[i * 3 + 1] = y;
    gasPos[i * 3 + 2] = z;
    if (sim.alive[i] === 2) {
      // escaped outside: fade out as it disperses into the open air
      const k = 1 - sim.pesc[i] / ESCAPE_LIFE;
      gasConc[i] = 0.3; // pastel = light colour, boosted opacity so the trail reads against the dark
      gasFade[i] = 2.6 * Math.sqrt(Math.max(0, k));
    } else {
      const ou = sim.odorG[F.cellOf(x, y, z)];
      gasConc[i] = Math.min(1, Math.log10(1 + ou) / 4.2);
      // odour decay: particles fade with their remaining odour
      gasFade[i] = 0.25 + 0.75 * Math.pow(2, -sim.page[i] / sim.phl[i]);
    }
    const c = OWNER_RGB[sim.pown[i] % OWNER_RGB.length];
    gasCol[i * 3] = c.r;
    gasCol[i * 3 + 1] = c.g;
    gasCol[i * 3 + 2] = c.b;
  }
  gasGeo.setDrawRange(0, n);
  gasGeo.attributes.position.needsUpdate = true;
  gasGeo.attributes.aConc.needsUpdate = true;
  gasGeo.attributes.aColor.needsUpdate = true;
  gasGeo.attributes.aFade.needsUpdate = true;
}

function updateFlow() {
  flowLines.visible = showFlow;
  if (!showFlow) return;
  const F = sim.fluid;
  const { nx, ny, nz, h } = F;
  let s = 0;
  const step = nx * ny * nz > 30000 ? 3 : 2;
  const col = new THREE.Color();
  for (let k = 1; k < nz; k += step)
    for (let j = 1; j < ny; j += step)
      for (let i = 1; i < nx; i += step) {
        if (s >= FLOW_MAX) break;
        const c = i + nx * (j + ny * k);
        const t = F.type[c];
        if (t !== FLUID && t !== INLET) continue;
        const u = F.u[c], v = F.v[c], w = F.w[c];
        const sp = Math.hypot(u, v, w);
        if (sp < 0.025) continue;
        const x = (i + 0.5) * h, y = (j + 0.5) * h, z = (k + 0.5) * h;
        const L = Math.min(0.18, 0.04 + sp * 0.12) / sp;
        flowPos.set([x, y, z, x + u * L, y + v * L, z + w * L], s * 6);
        col.setHSL(0.58 - Math.min(0.58, sp * 0.35), 0.9, 0.6);
        flowCol.set([col.r * 0.3, col.g * 0.3, col.b * 0.3, col.r, col.g, col.b], s * 6);
        s++;
      }
  flowGeo.setDrawRange(0, s * 2);
  flowGeo.attributes.position.needsUpdate = true;
  flowGeo.attributes.color.needsUpdate = true;
}

function fmtVol(ml) {
  if (ml >= 0.1) return `${ml.toFixed(2)} mL`;
  if (ml >= 1e-4) return `${(ml * 1000).toFixed(1)} µL`;
  return `${(ml * 1e6).toFixed(1)} nL`;
}

function hex(c) {
  return '#' + c.toString(16).padStart(6, '0');
}

const readoutsEl = document.getElementById('readouts');
let readoutRows = [];
function renderReadouts(rebuild = false) {
  if (!sim) return;
  if (rebuild || readoutRows.length !== sim.people.length) {
    readoutsEl.innerHTML = '';
    readoutRows = sim.people.map((p, i) => {
      const row = document.createElement('div');
      row.className = 'ro';
      row.innerHTML = `<span class="dot" style="background:${hex(SHIRTS[i % SHIRTS.length])}"></span>
        <span class="nm">${p.name}</span><span class="v"></span>
        <div class="bar"><i style="width:0%"></i></div><div class="sub"></div>`;
      readoutsEl.appendChild(row);
      return { v: row.querySelector('.v'), bar: row.querySelector('.bar i'), sub: row.querySelector('.sub') };
    });
  }
  sim.people.forEach((p, i) => {
    const s = sim.stats[i];
    const r = readoutRows[i];
    const lvl = chem.LEVELS[s.level];
    r.v.innerHTML = `${s.ou < 10 ? s.ou.toFixed(2) : s.ou.toFixed(0)} OU<span class="face">${lvl.face}</span>`;
    r.bar.style.width = `${Math.min(100, (Math.log10(1 + s.ou) / 3.5) * 100)}%`;
    const nb = s.adapt > 0.05 ? ` · nose-blind ${(s.adapt * 100).toFixed(0)}%` : '';
    r.sub.textContent = `${lvl.name} · inhaled ${fmtVol(s.inhaledMl)}${nb}`;
  });
  for (const l of labels) {
    l.obj.visible = showLabels;
    const s = sim.stats[l.i];
    l.face.textContent = chem.LEVELS[s.level].face;
    l.ou.textContent = s.ou >= 0.05 ? `${s.ou.toFixed(s.ou < 10 ? 1 : 0)} OU` : '';
  }
}

const chart = document.getElementById('chart');
const cx = chart.getContext('2d');
function renderChart() {
  const W = chart.width, H = chart.height;
  cx.clearRect(0, 0, W, H);
  const span = Math.max(30, sim.t);
  const t0 = Math.max(0, sim.t - 90);
  const t1 = Math.max(t0 + 30, sim.t);
  const yOf = (ou) => H - 18 - ((Math.log10(Math.max(0.1, ou)) + 1) / 5) * (H - 28);
  const xOf = (t) => 34 + ((t - t0) / (t1 - t0)) * (W - 42);
  cx.font = '18px system-ui';
  cx.fillStyle = '#6b7684';
  cx.strokeStyle = '#26303b';
  cx.lineWidth = 1;
  for (let e = -1; e <= 4; e++) {
    const y = yOf(10 ** e);
    cx.beginPath();
    cx.moveTo(34, y);
    cx.lineTo(W, y);
    cx.stroke();
    cx.fillText(e < 0 ? '0.1' : `${10 ** e >= 1000 ? 10 ** e / 1000 + 'k' : 10 ** e}`, 0, y + 6);
  }
  // detection threshold
  cx.setLineDash([8, 6]);
  cx.strokeStyle = '#f59e0b';
  cx.beginPath();
  cx.moveTo(34, yOf(1));
  cx.lineTo(W, yOf(1));
  cx.stroke();
  cx.setLineDash([]);
  cx.fillStyle = '#f59e0b';
  cx.fillText('detectable', W - 100, yOf(1) - 6);
  void span;
  sim.stats.forEach((s, i) => {
    const hst = s.history;
    cx.strokeStyle = hex(SHIRTS[i % SHIRTS.length]);
    cx.lineWidth = 2.5;
    cx.beginPath();
    let first = true;
    for (let k = 0; k < hst.length; k += 2) {
      if (hst[k] < t0) continue;
      const x = xOf(hst[k]), y = yOf(hst[k + 1]);
      if (first) cx.moveTo(x, y), (first = false);
      else cx.lineTo(x, y);
    }
    cx.stroke();
  });
  cx.fillStyle = '#6b7684';
  cx.fillText(`${t0.toFixed(0)}s`, 34, H - 1);
  cx.fillText(`${t1.toFixed(0)}s`, W - 50, H - 1);
}

// ------------------------------------------------------------------ report
const reportEl = document.getElementById('report');
function hideReport() {
  reportEl.classList.add('hidden');
}
function showReport(r) {
  const fmtT = (t) => (t === null ? '—' : `${t.toFixed(1)} s`);
  const rows = r.people
    .map(
      (p) => `<tr>
        <td>${p.name}${p.isCulprit ? ' 💨' : ''}</td>
        <td>${fmtT(p.firstDetect)}</td>
        <td>${p.peak.toFixed(p.peak < 10 ? 1 : 0)} OU ${chem.LEVELS[chem.levelOf(p.peakPerceived)].face}</td>
        <td>${fmtVol(p.inhaledMl)}</td>
        <td>${chem.fmtSci(p.h2sMolecules)}</td>
        <td style="width:90px"><div class="blamebar"><i style="width:${(p.blame * 100).toFixed(0)}%"></i></div>${(p.blame * 100).toFixed(0)}%</td>
      </tr>`,
    )
    .join('');
  const worst = r.people.reduce((a, b) => (b.inhaledMl > a.inhaledMl ? b : a), r.people[0]);
  const blamed = r.people.reduce((a, b) => (b.blame > a.blame ? b : a), r.people[0]);
  const h2sPeakPpb = (r.peak / chem.pureOdorUnits(state.potency)) * state.potency * 1000;
  reportEl.innerHTML = `<div class="sheet">
    <div class="stamp">${r.reason === 'cleared' ? 'CLEARED' : 'LINGERING'}</div>
    <h2>INCIDENT REPORT</h2>
    <div>Environment: ${ENVS[state.envId].label} · Duration: ${r.t.toFixed(1)} s · Released: ${r.emittedMl.toFixed(0)} mL</div>
    <div class="verdict">Verdict: ${r.verdict}</div>
    <table>
      <tr><th>Occupant</th><th>First whiff</th><th>Peak</th><th>Inhaled</th><th>H₂S molecules inhaled</th><th>Blamed</th></tr>
      ${rows}
    </table>
    <div>🏆 Most fart inhaled: <b>${worst.name}</b> — ${fmtVol(worst.inhaledMl)} of gas that was, until recently, inside someone else.</div>
    <div>🕵️ Most likely to be blamed: <b>${blamed.name}</b>${blamed.isCulprit ? ' (correctly)' : ' (wrongly — justice is dead)'}</div>
    <div>🎭 Culprit's plausible deniability: <b>${(r.deniability * 100).toFixed(0)}%</b></div>
    <div>⚖️ Peak H₂S: ${h2sPeakPpb.toFixed(2)} ppb. OSHA ceiling: 20,000 ppb. Legally safe. Socially lethal.</div>
    <div>🪟 Escaped outside: ${((sim.escapedMl / Math.max(1, r.emittedMl)) * 100).toFixed(0)}% · faded (odour decayed): ${((sim.decayedMl / Math.max(1, r.emittedMl)) * 100).toFixed(0)}%</div>
    <div>🌬️ Gas removed by ventilation: ${(r.removedPct * 100).toFixed(0)}%${sim.filteredOu > 0 ? ' · carbon filter absorbed some odour' : ''}</div>
    <div class="foot">Methodology: incompressible Navier–Stokes (stable fluids) on a ${sim.fluid.nx}×${sim.fluid.ny}×${sim.fluid.nz} grid; Lagrangian gas markers with turbulent diffusion; buoyancy from composition & 36.5 °C exit temperature; human thermal plumes; breathing zone r = 16 cm; odour units from H₂S/CH₃SH/DMS thresholds; olfactory adaptation; self-odour bias. Blame model: "whoever smelt it dealt it" + suspicious calm + dogs.</div>
    <div class="btns"><button id="rep-close">Keep watching</button><button id="rep-again">💨 Again</button><button id="rep-reset">↺ Reset</button></div>
  </div>`;
  reportEl.classList.remove('hidden');
  document.getElementById('rep-close').onclick = hideReport;
  document.getElementById('rep-again').onclick = () => {
    hideReport();
    release();
  };
  document.getElementById('rep-reset').onclick = () => newSim();
}

// ------------------------------------------------------------------ setup panel
const setupBody = document.getElementById('setup-body');
const potencyToSlider = (ppm) => (Math.log10(ppm) / Math.log10(500)) * 100;
const sliderToPotency = (v) => Math.max(1, 10 ** ((v / 100) * Math.log10(500)));

function renderSetup() {
  const env = ENVS[state.envId];
  const maxP = env.slots.length;
  const rhoAir = chem.airDensity(env.pressure || chem.P_SEA);
  const rel = state.density / chem.airDensity();
  const buoy = rel < 0.97 ? ['rises', 'buoy-rise', '⬆️'] : rel > 1.03 ? ['sinks', 'buoy-sink', '⬇️'] : ['hangs neutral', 'buoy-neutral', '↔️'];
  const del = chem.DELIVERIES[state.delivery];
  const vol = state.volume * (chem.P_SEA / (env.pressure || chem.P_SEA));
  const vExit = (vol * 1e-6) / (del.pulses > 1 ? del.duration / 2 : del.duration) / (del.area * 1e-4) * chem.UNDERWEAR[state.underwear].velocity;
  const ouPure = chem.pureOdorUnits(state.potency) * chem.UNDERWEAR[state.underwear].odor;
  const live = sim && sim.env === env ? sim.toggles : state.toggles;

  setupBody.innerHTML = `
  <div class="section">
    <h2>1 · Environment</h2>
    <div class="envs">${Object.values(ENVS).map((e) => `<button class="env-btn ${e.id === state.envId ? 'on' : ''}" data-env="${e.id}">${e.label}</button>`).join('')}</div>
    <div class="blurb">${env.blurb}</div>
  </div>
  <div class="section">
    <h2>2 · Occupants</h2>
    <div class="field"><label>Number of occupants <span class="val">${state.people}</span></label>
      <input type="range" id="f-people" min="${env.minPeople || 1}" max="${maxP}" step="1" value="${state.people}"></div>
    <div class="field"><label>Who dealt it</label>
      <select id="f-culprit">${env.slots.slice(0, state.people).map((s, i) => `<option value="${i}" ${i === state.culprit ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>
  </div>
  <div class="section">
    <h2>3 · ${env.label} settings</h2>
    ${env.toggles.length === 0 ? `<div class="notoggle">${env.noTogglesText}</div>` : ''}
    ${env.toggles
      .map((tg) =>
        tg.type === 'bool'
          ? `<label class="toggle">${tg.label}<input type="checkbox" data-toggle="${tg.id}" ${live[tg.id] ? 'checked' : ''}></label>`
          : `<div class="field"><label>${tg.label}</label><select data-toggle="${tg.id}">${tg.options.map(([v, l]) => `<option value="${v}" ${live[tg.id] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`,
      )
      .join('')}
    ${env.toggles.length ? '<div class="field"><div class="note">These work live, mid-incident.</div></div>' : ''}
  </div>
  <div class="section">
    <h2>4 · The specimen</h2>
    <div class="field"><label>Diet</label>
      <select id="f-diet">${Object.entries(chem.DIETS).map(([k, d]) => `<option value="${k}" ${k === state.diet ? 'selected' : ''}>${d.label}</option>`).join('')}${state.diet === 'custom' ? '<option value="custom" selected>🧪 Custom</option>' : ''}</select>
      <div class="note">Sets sulfur content & gas mix (N₂/H₂/CO₂/CH₄).</div></div>
    <div class="field"><label>Potency (H₂S in flatus) <span class="val">${state.potency.toFixed(state.potency < 10 ? 1 : 0)} ppm</span></label>
      <input type="range" id="f-potency" min="0" max="100" step="0.5" value="${potencyToSlider(state.potency)}">
      <div class="note">Human avg ≈ 26 ppm. Pure flatus ≈ ${chem.fmtSci(ouPure)} odour units.<br>Odour half-life ≈ <b>${chem.odorHalfLife(state.potency).toFixed(0)} s</b> (sulfur gases stick to fabric & oxidise; richer diets linger).</div></div>
    <div class="field"><label>Volume <span class="val">${state.volume} mL${env.pressure ? ` → ${vol.toFixed(0)} mL at altitude` : ''}</span></label>
      <input type="range" id="f-volume" min="15" max="500" step="5" value="${state.volume}">
      <div class="note">Typical: 33–125 mL. ~14 per day.</div></div>
    <div class="field"><label>Gas density <span class="val">${state.density.toFixed(3)} kg/m³</span></label>
      <input type="range" id="f-density" min="0.80" max="1.45" step="0.005" value="${state.density}">
      <div class="note">Air: ${rhoAir.toFixed(3)} kg/m³ → this one <b class="${buoy[1]}">${buoy[2]} ${buoy[0]}</b> (${((rel - 1) * 100).toFixed(1)}%). Warm & H₂-rich rises; CO₂-rich sinks.</div></div>
    <div class="field"><label>Delivery</label>
      <select id="f-delivery">${Object.entries(chem.DELIVERIES).map(([k, d]) => `<option value="${k}" ${k === state.delivery ? 'selected' : ''}>${d.label}</option>`).join('')}</select>
      <div class="note">Exit velocity ≈ ${vExit.toFixed(2)} m/s over ${del.duration}s.</div></div>
    <div class="field"><label>Underwear</label>
      <select id="f-underwear">${Object.entries(chem.UNDERWEAR).map(([k, d]) => `<option value="${k}" ${k === state.underwear ? 'selected' : ''}>${d.label}</option>`).join('')}</select>
      ${state.underwear === 'charcoal' ? '<div class="note">Real product. Clinically tested. Removes ~90% of sulfur gases.</div>' : '<div class="note">Fabric slows the jet but does not filter gas.</div>'}</div>
  </div>
  <div class="section">
    <h2>5 · Air flow</h2>
    <div class="field"><label>Draft direction</label>
      <select id="f-airdir">${[['off', 'None (still air)'], ['front', 'From the front'], ['back', 'From the back'], ['left', 'From the left'], ['right', 'From the right'], ['above', 'From above (ceiling)'], ['below', 'From below (floor)']].map(([v, l]) => `<option value="${v}" ${v === state.airDir ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label>Draft speed <span class="val">${state.airSpeed.toFixed(2)} m/s</span></label>
      <input type="range" id="f-airspeed" min="0" max="3" step="0.05" value="${state.airSpeed}"></div>
    <div class="field"><label>Force / gustiness <span class="val">${Math.round(state.gust * 100)}%</span></label>
      <input type="range" id="f-gust" min="0" max="1" step="0.01" value="${state.gust}">
      <div class="note">Turbulent eddies. More force = faster mixing = lower peaks, wider spread.</div></div>
    <button class="primary big-release" id="f-release">💨 RELEASE THE GAS</button>
  </div>
  <div class="section"><div class="note muted" style="font-size:11px">All numbers are real-ish: flatus sulfur levels from Suarez et al. (1998), odour thresholds from Nagata (2003), resting breathing 7.5 L/min. Please do not cite this in a thesis.</div></div>
  `;

  setupBody.querySelectorAll('[data-env]').forEach((b) =>
    b.addEventListener('click', () => {
      const e = ENVS[b.dataset.env];
      state.envId = e.id;
      state.people = e.defaultPeople;
      state.culprit = 0;
      state.toggles = defaultToggles(e);
      newSim();
      renderSetup();
      resetCamera();
    }),
  );
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
  on('f-people', 'input', (e) => {
    state.people = +e.target.value;
    if (state.culprit >= state.people) state.culprit = 0;
    state.toggles = { ...sim.toggles };
    newSim();
    renderSetup();
  });
  on('f-culprit', 'change', (e) => {
    state.culprit = +e.target.value;
    sim.params.culprit = state.culprit;
    for (const l of labels) l.div.classList.toggle('culprit', l.i === state.culprit);
  });
  setupBody.querySelectorAll('[data-toggle]').forEach((el) =>
    el.addEventListener('change', () => {
      const v = el.type === 'checkbox' ? el.checked : el.value;
      state.toggles[el.dataset.toggle] = v;
      sim.setToggle(el.dataset.toggle, v);
      const tg = env.toggles.find((x) => x.id === el.dataset.toggle);
      addLog(`🔧 ${tg.label}: ${el.type === 'checkbox' ? (v ? 'on' : 'off') : el.selectedOptions[0].text}`, 'event');
    }),
  );
  on('f-diet', 'change', (e) => {
    const d = chem.DIETS[e.target.value];
    if (!d) return;
    state.diet = e.target.value;
    state.potency = d.h2s;
    state.density = +chem.flatusDensity(d.comp).toFixed(3);
    syncParams();
    renderSetup();
  });
  const live2 = (id, key, conv = (x) => +x) =>
    on(id, 'input', (e) => {
      state[key] = conv(e.target.value);
      if (key === 'potency' || key === 'density') state.diet = 'custom';
      syncParams(key.startsWith('air') || key === 'gust');
      renderSetupDebounced();
    });
  live2('f-potency', 'potency', sliderToPotency);
  live2('f-volume', 'volume');
  live2('f-density', 'density');
  live2('f-airspeed', 'airSpeed');
  live2('f-gust', 'gust');
  on('f-delivery', 'change', (e) => {
    state.delivery = e.target.value;
    syncParams();
    renderSetup();
  });
  on('f-underwear', 'change', (e) => {
    state.underwear = e.target.value;
    syncParams();
    renderSetup();
  });
  on('f-airdir', 'change', (e) => {
    state.airDir = e.target.value;
    syncParams(true);
    renderSetup();
  });
  on('f-release', 'click', release);
}

let setupTimer = null;
function renderSetupDebounced() {
  // re-render labels only after the user stops dragging (keeps the slider grabbed)
  clearTimeout(setupTimer);
  setupTimer = setTimeout(() => {
    const active = document.activeElement?.id;
    renderSetup();
    if (active) document.getElementById(active)?.focus();
  }, 350);
}

function syncParams(rebuildAir = false) {
  if (!sim) return;
  Object.assign(sim.params, simParams(), { toggles: sim.toggles });
  if (rebuildAir) sim.rebuildEnv();
}

function release() {
  if (!sim) return;
  hideReport();
  sim.fart(state.culprit, 0.4);
  if (mobileQuery.matches && document.body.dataset.tab === 'setup') setTab('read');
  playing = true;
  updatePlayBtn();
  audio.unlock();
}

// ------------------------------------------------------------------ mobile tabs
const mobileQuery = matchMedia('(max-width: 760px)');
function setTab(t) {
  document.body.dataset.tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
}
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
setTab('setup');
if (matchMedia('(pointer: coarse)').matches)
  document.getElementById('hint').textContent = '👆 drag to orbit · two fingers to pan & zoom';

// ------------------------------------------------------------------ top bar
const playBtn = document.getElementById('btn-play');
function updatePlayBtn() {
  playBtn.textContent = playing ? '⏸' : '▶';
}
playBtn.onclick = () => {
  playing = !playing;
  updatePlayBtn();
};
document.getElementById('btn-release').onclick = release;
document.getElementById('btn-reset').onclick = () => newSim();
document.getElementById('btn-view').onclick = resetCamera;
const speedEl = document.getElementById('speed');
for (const s of [0.25, 0.5, 1, 2, 4]) {
  const b = document.createElement('button');
  b.textContent = `${s}×`;
  if (s === speed) b.classList.add('on');
  b.onclick = () => {
    speed = s;
    speedEl.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  };
  speedEl.appendChild(b);
}
document.getElementById('opt-flow').onchange = (e) => (showFlow = e.target.checked);
document.getElementById('opt-zones').onchange = (e) => {
  showZones = e.target.checked;
  zonesGroup.visible = showZones;
};
document.getElementById('opt-labels').onchange = (e) => (showLabels = e.target.checked);
document.getElementById('opt-sound').onchange = (e) => audio.setMuted(!e.target.checked);
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') {
    playing = !playing;
    updatePlayBtn();
    e.preventDefault();
  } else if (e.key === 'f') release();
});

// ------------------------------------------------------------------ loop
const clockEl = document.getElementById('clock');
let accum = 0;
let last = performance.now();
let frame = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  frame++;
  if (sim && playing) {
    accum += real * speed;
    let steps = 0;
    const t0 = performance.now();
    while (accum >= DT && steps < 8) {
      sim.step();
      accum -= DT;
      steps++;
      if (performance.now() - t0 > 40) break;
    }
    if (accum > DT * 4) accum = DT * 4; // can't keep up → slow motion, not a death spiral
    envUpdate?.(real * speed);
    const tail = peopleGroup.getObjectByName('tail');
    if (tail) tail.rotation.x = Math.sin(now / 150) * 0.4;
  }
  if (sim) {
    updateGas();
    if (frame % 6 === 0) updateFlow();
    if (frame % 5 === 0) {
      renderReadouts();
      renderChart();
      clockEl.textContent = `t = ${sim.t.toFixed(1)} s`;
    }
  }
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

renderSetup();
resize();
newSim();
resetCamera();
requestAnimationFrame(loop);

// debugging handle
window.__flatulab = { get sim() { return sim; }, state, renderer, scene, camera, controls, labels, world, chem, labelRenderer, updateGas, updateFlow, newSim, ENVS, renderSetup, defaultToggles };
