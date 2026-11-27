import * as THREE from 'three';
import { mat, glass, boxMesh, edges, textTexture } from './common.js';

const L = [1.4, 2.3, 1.6];
const STOPS = [
  { t: 22, floor: 8, dur: 7, quip: '🛎️ Ding! Floor 8. The person waiting outside inhales, freezes, and says "I\'ll get the next one."' },
  { t: 58, floor: 19, dur: 7, quip: '🛎️ Ding! Floor 19. Nobody gets off. Nobody makes eye contact.' },
];
const SEC_PER_FLOOR = 2.6;

export default {
  id: 'elevator',
  label: '🛗 Elevator',
  blurb: '1.4 × 1.6 m steel box, 3.5 m³. The ventilation fan is broken (it always is).',
  size: L,
  h: 0.07,
  slots: [
    { name: 'You', pose: 'stand', pos: [0.75, 0, 0.8] },
    { name: 'The CEO', pose: 'stand', pos: [0.3, 0, 0.8] },
    { name: 'Intern', pose: 'stand', pos: [0.3, 0, 0.35] },
    { name: 'Grandma', pose: 'stand', pos: [0.3, 0, 1.25] },
    { name: 'Gym bro', pose: 'stand', pos: [0.75, 0, 0.35] },
    { name: 'Guy on speakerphone', pose: 'stand', pos: [0.75, 0, 1.25] },
    { name: 'Delivery driver', pose: 'stand', pos: [1.15, 0, 0.5] },
    { name: 'Your ex', pose: 'stand', pos: [1.15, 0, 1.1] },
  ],
  defaultPeople: 4,
  minPeople: 1,
  toggles: [],
  noTogglesText: 'There are no toggles. There is no escape. The fan has been broken since 2011.',
  camera: { pos: [3.4, 2.6, 3.2], target: [0.7, 1.1, 0.8] },

  initState() {
    return { doorsOpen: false, floor: 1, stop: -1 };
  },

  build(t, s) {
    const vents = [];
    if (s && s.doorsOpen) {
      vents.push({ face: '+x', rect: [[1.05, 2.05], [0.4, 1.2]], kind: 'outlet', group: 'door', depth: 1, matchFlux: 'hall', escape: [0.5, 0.05, 0] });
      vents.push({ face: '+x', rect: [[0.0, 0.95], [0.4, 1.2]], kind: 'inlet', vel: [-0.22, 0, 0], group: 'hall', depth: 1 });
    }
    return { solids: [], vents, forces: [], gustBoost: s && s.doorsOpen ? 0.2 : 0 };
  },

  events(sim, t) {
    const s = sim.envState;
    // floor progress (pauses while stopped)
    let floor = 1;
    let moving = t;
    let paused = 0;
    let open = false;
    let stopIdx = -1;
    for (let i = 0; i < STOPS.length; i++) {
      const st = STOPS[i];
      if (t >= st.t && t < st.t + st.dur) {
        open = true;
        stopIdx = i;
        paused += t - st.t;
      } else if (t >= st.t + st.dur) paused += st.dur;
    }
    moving = t - paused;
    floor = Math.min(42, 1 + Math.floor(moving / SEC_PER_FLOOR));
    if (open) floor = STOPS[stopIdx].floor;
    s.floor = floor;
    if (open !== s.doorsOpen) {
      s.doorsOpen = open;
      if (open) {
        sim.log(STOPS[stopIdx].quip, 'event');
        sim.sound('ding');
      } else sim.log('🚪 Doors close. The ascent continues.', 'event');
      sim.rebuildEnv();
    }
  },

  buildScene(t, s, sim) {
    const g = new THREE.Group();
    const [Lx, Ly, Lz] = L;
    // floor
    g.add(boxMesh([0, -0.04, 0], [Lx, 0, Lz], mat(0x3f3f46, { roughness: 0.6 }), { cast: false }));
    for (let x = 0.2; x < Lx; x += 0.2) g.add(boxMesh([x, 0.0005, 0], [x + 0.006, 0.001, Lz], mat(0x27272a), { cast: false }));
    // glass walls
    const gw = glass(0xbfe3ff, 0.07);
    g.add(boxMesh([-0.02, 0, 0], [0, Ly, Lz], gw, { cast: false, receive: false }));
    g.add(boxMesh([0, 0, -0.02], [Lx, Ly, 0], gw, { cast: false, receive: false }));
    g.add(boxMesh([0, 0, Lz], [Lx, Ly, Lz + 0.02], gw, { cast: false, receive: false }));
    g.add(boxMesh([Lx, 0, 0], [Lx + 0.02, Ly, 0.4], gw, { cast: false, receive: false }));
    g.add(boxMesh([Lx, 0, 1.2], [Lx + 0.02, Ly, Lz], gw, { cast: false, receive: false }));
    g.add(boxMesh([Lx, 2.1, 0.4], [Lx + 0.02, Ly, 1.2], gw, { cast: false, receive: false }));
    g.add(edges([0, 0, 0], L, 0xe0f2fe, 0.8));
    // ceiling light panel
    g.add(boxMesh([0.2, Ly - 0.02, 0.2], [Lx - 0.2, Ly, Lz - 0.2], mat(0xffffff, { emissive: 0xfff8e1, emissiveIntensity: 0.9, transparent: true, opacity: 0.5 }), { cast: false }));
    // broken fan grille
    const grille = boxMesh([0.55, Ly - 0.03, 0.65], [0.85, Ly - 0.01, 0.95], mat(0x52525b));
    g.add(grille);
    // handrails
    const steel = mat(0xd4d4d8, { metalness: 0.9, roughness: 0.25 });
    const rail = (a, b) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, A.distanceTo(B), 10), steel);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      g.add(m);
    };
    rail([0.05, 0.9, 0.1], [0.05, 0.9, Lz - 0.1]);
    rail([0.1, 0.9, 0.05], [Lx - 0.1, 0.9, 0.05]);
    rail([0.1, 0.9, Lz - 0.05], [Lx - 0.1, 0.9, Lz - 0.05]);
    // doors
    const doorM = new THREE.MeshStandardMaterial({ color: 0xc0c4cc, metalness: 0.8, roughness: 0.3, transparent: true, opacity: 0.35, depthWrite: false });
    const dl = boxMesh([Lx, 0, 0.4], [Lx + 0.03, 2.1, 0.8], doorM, { cast: false });
    const dr = boxMesh([Lx, 0, 0.8], [Lx + 0.03, 2.1, 1.2], doorM, { cast: false });
    g.add(dl, dr);
    // button panel
    g.add(boxMesh([Lx - 0.02, 0.9, 1.3], [Lx, 1.5, 1.5], steel));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 12), mat(0xfef3c7, { emissive: i === 3 && j === 1 ? 0xffaa00 : 0x000000 }));
      b.rotation.z = Math.PI / 2;
      b.position.set(Lx - 0.025, 1.0 + i * 0.08, 1.36 + j * 0.08);
      g.add(b);
    }
    // floor display
    const disp = textTexture('1 ▲', { w: 256, h: 96, bg: '#0a0a0a', fg: '#ff4040', font: 'bold 64px monospace' });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.11), new THREE.MeshBasicMaterial({ map: disp.tex }));
    screen.position.set(Lx - 0.005, 2.2, 0.8);
    screen.rotation.y = -Math.PI / 2;
    g.add(screen);
    const screen2 = screen.clone();
    screen2.rotation.y = Math.PI / 2;
    screen2.position.x = Lx + 0.03;
    g.add(screen2);
    // cables
    const cableM = new THREE.LineBasicMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.6 });
    for (const z of [0.7, 0.8, 0.9]) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.7, Ly, z), new THREE.Vector3(0.7, Ly + 8, z)]);
      g.add(new THREE.Line(geo, cableM));
    }
    g.add(boxMesh([0.5, Ly, 0.6], [0.9, Ly + 0.12, 1.0], mat(0x3f3f46)));

    let lastText = '';
    let doorPos = 0;
    return {
      group: g,
      update(dt) {
        const st = sim.envState;
        const txt = `${st.floor} ${st.doorsOpen ? '■' : '▲'}`;
        if (txt !== lastText) {
          disp.draw(txt);
          lastText = txt;
        }
        const target = st.doorsOpen ? 1 : 0;
        doorPos += Math.sign(target - doorPos) * Math.min(Math.abs(target - doorPos), dt * 1.5);
        dl.position.z = 0.6 - doorPos * 0.38;
        dr.position.z = 1.0 + doorPos * 0.38;
      },
    };
  },
};
