import * as THREE from 'three';
import { mat, glass, boxMesh, textTexture } from './common.js';
import { P_CABIN } from '../chem.js';

const L = [2.7, 2.1, 3.6];
const YC = 0.95, ZC = 1.8, RAD = 1.95;
const ROWS = [
  { x: 0.55, n: 24 },
  { x: 1.35, n: 23 },
  { x: 2.15, n: 22 },
];
const SEATZ = { A: 0.517, B: 0.95, C: 1.383, D: 2.217, E: 2.65, F: 3.083 };
const seat = (row, letter, name) => ({
  name: name || `${ROWS[row].n}${letter}`,
  pose: 'sit',
  pos: [ROWS[row].x - 0.07, 0.45, SEATZ[letter]],
});

export default {
  id: 'airplane',
  label: '✈️ Airplane',
  blurb: 'Economy, row 23. Cabin pressurised to ~8,000 ft — gas expands 35%. This is a real thing (HAFE).',
  size: L,
  h: 0.09,
  pressure: P_CABIN,
  slots: [
    seat(1, 'B', 'You (23B, middle seat)'),
    seat(1, 'A', '23A (window hog)'),
    seat(1, 'C', '23C (aisle, asleep)'),
    seat(2, 'B', '22B (recliner)'),
    seat(0, 'B', '24B (knee-in-back kid)'),
    seat(1, 'D', '23D'),
    seat(1, 'E', '23E'),
    seat(2, 'A', '22A'),
    seat(0, 'C', '24C'),
  ],
  defaultPeople: 3,
  minPeople: 1,
  toggles: [
    { id: 'gasper', label: 'Overhead gasper (23B)', type: 'bool', default: false },
    { id: 'recirc', label: 'Recirculate 50% via HEPA', type: 'bool', default: true },
    { id: 'seatbelt', label: 'Seatbelt sign', type: 'bool', default: true },
  ],
  camera: { pos: [2.9, 4.3, -2.3], target: [1.3, 0.75, 1.5] },

  build(t) {
    const solids = [];
    for (const r of ROWS) {
      for (const [z0, z1] of [[0.3, 1.6], [2.0, 3.3]]) {
        solids.push({ min: [r.x - 0.25, 0.25, z0], max: [r.x + 0.2, 0.45, z1], porous: 0.2 });
        solids.push({ min: [r.x - 0.36, 0.45, z0], max: [r.x - 0.24, 1.15, z1], porous: 0.2 });
        solids.push({ min: [r.x - 0.2, 0, z0 + 0.05], max: [r.x + 0.1, 0.25, z0 + 0.12] });
      }
    }
    const solidFn = (x, y, z) => (y - YC) ** 2 + (z - ZC) ** 2 > RAD * RAD || (y > 1.6 && (z < 0.95 || z > 2.65));
    const vents = [
      { face: '+y', rect: [[0, L[0]], [1.0, 1.25]], kind: 'inlet', vel: [0, -0.16, -0.1], group: 'supply', depth: 2 },
      { face: '+y', rect: [[0, L[0]], [2.35, 2.6]], kind: 'inlet', vel: [0, -0.16, 0.1], group: 'supply', depth: 2 },
      { face: '-y', rect: [[0, L[0]], [0.1, 0.32]], kind: 'outlet', group: 'floorEx', depth: 4, recircTo: t.recirc ? 'supply' : null, recircFrac: 0.5, filter: 0 },
      { face: '-y', rect: [[0, L[0]], [3.28, 3.5]], kind: 'outlet', group: 'floorEx', depth: 4, recircTo: t.recirc ? 'supply' : null, recircFrac: 0.5, filter: 0 },
      { face: '-x', rect: [[0.3, 1.9], [0.4, 3.2]], kind: 'outlet', group: 'aft', depth: 1 },
      { face: '+x', rect: [[0.3, 1.9], [0.4, 3.2]], kind: 'outlet', group: 'fwd', depth: 1 },
    ];
    if (t.gasper) vents.push({ face: '+y', rect: [[1.25, 1.42], [0.88, 1.02]], kind: 'inlet', vel: [0.1, -2.2, 0], group: 'gasper', depth: 12 });
    return { solids, solidFn, vents, forces: [], gustBoost: 0.18 };
  },

  buildScene(t) {
    const g = new THREE.Group();
    const shellM = new THREE.MeshPhysicalMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.13, roughness: 0.4, side: THREE.DoubleSide, depthWrite: false });
    // fuselage shell: arc above the floor
    const theta0 = Math.asin((0 - YC) / RAD);
    const arc = new THREE.CylinderGeometry(RAD, RAD, L[0], 64, 1, true, 0, Math.PI * 2);
    const shell = new THREE.Mesh(arc, shellM);
    shell.rotation.z = Math.PI / 2;
    shell.position.set(L[0] / 2, YC, ZC);
    g.add(shell);
    // ring frames
    const ringM = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.6 });
    for (const x of [0.02, L[0] - 0.02]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(RAD, 0.02, 6, 64), ringM);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(x, YC, ZC);
      g.add(ring);
    }
    void theta0;
    // cargo hold floor beam
    g.add(boxMesh([0, -0.06, ZC - 1.7], [L[0], 0, ZC + 1.7], mat(0x1e3a8a, { roughness: 1 }), { cast: false }));
    g.add(boxMesh([0, 0.001, 1.62], [L[0], 0.003, 1.98], mat(0x334155, { roughness: 1 }), { cast: false }));
    // windows
    const winM = mat(0x0f172a, { emissive: 0x7dd3fc, emissiveIntensity: 0.35 });
    for (const x of [0.4, 0.95, 1.5, 2.05, 2.6]) {
      for (const side of [-1, 1]) {
        const y = 1.15;
        const dz = Math.sqrt(RAD * RAD - (y - YC) ** 2);
        const z = ZC + side * (dz - 0.01);
        const w = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.1, 4, 10), winM);
        w.scale.set(1, 1, 0.15);
        w.position.set(x, y, z);
        w.rotation.y = 0;
        w.rotation.x = side * Math.atan2(y - YC, dz);
        g.add(w);
      }
    }
    // bins + ceiling
    const binM = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.18, depthWrite: false });
    g.add(boxMesh([0, 1.6, 0.25], [L[0], 2.05, 0.95], binM, { radius: 0.05, cast: false }));
    g.add(boxMesh([0, 1.6, 2.65], [L[0], 2.05, 3.35], binM, { radius: 0.05, cast: false }));
    g.add(boxMesh([0, 2.08, 0.95], [L[0], 2.1, 2.65], glass(0xffffff, 0.2), { cast: false }));
    for (const z of [1.1, 2.5]) g.add(boxMesh([0, 2.06, z - 0.04], [L[0], 2.08, z + 0.04], mat(0xffffff, { emissive: 0xdbeafe, emissiveIntensity: 0.8 }), { cast: false }));
    // passenger service units under bins
    const psu = mat(0xcbd5e1);
    for (const r of ROWS) {
      g.add(boxMesh([r.x - 0.2, 1.56, 0.4], [r.x + 0.2, 1.6, 0.95], psu));
      g.add(boxMesh([r.x - 0.2, 1.56, 2.65], [r.x + 0.2, 1.6, 3.2], psu));
    }
    const gasper = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.04, 12), mat(t.gasper ? 0x38bdf8 : 0x64748b, { emissive: t.gasper ? 0x0ea5e9 : 0 }));
    gasper.position.set(1.33, 1.54, 0.95);
    g.add(gasper);
    // seatbelt sign
    const sign = textTexture(t.seatbelt ? '⛓ 🚭' : '   🚭', { w: 256, h: 96, bg: '#1e293b', fg: t.seatbelt ? '#fde68a' : '#475569', font: '56px sans-serif' });
    for (const r of ROWS) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.06), new THREE.MeshBasicMaterial({ map: sign.tex }));
      p.rotation.x = Math.PI / 2;
      p.position.set(r.x + 0.1, 1.555, 0.7);
      g.add(p);
    }
    // seats
    const fabric = mat(0x1e3a8a, { roughness: 0.95 });
    const cover = mat(0xf8fafc, { roughness: 0.9 });
    const plastic = mat(0x94a3b8, { roughness: 0.5 });
    for (const r of ROWS) {
      for (const L3 of [['A', 'B', 'C'], ['D', 'E', 'F']]) {
        for (const s of L3) {
          const zc = SEATZ[s];
          g.add(boxMesh([r.x - 0.25, 0.27, zc - 0.2], [r.x + 0.2, 0.45, zc + 0.2], fabric, { radius: 0.05 }));
          g.add(boxMesh([r.x - 0.36, 0.45, zc - 0.2], [r.x - 0.24, 1.15, zc + 0.2], fabric, { radius: 0.05 }));
          g.add(boxMesh([r.x - 0.37, 0.95, zc - 0.17], [r.x - 0.35, 1.13, zc + 0.17], cover));
          // tray table (on back of seat)
          g.add(boxMesh([r.x - 0.24, 0.72, zc - 0.17], [r.x - 0.22, 1.0, zc + 0.17], plastic));
        }
        const z0 = SEATZ[L3[0]] - 0.217;
        for (let i = 0; i <= 3; i++) {
          const z = z0 + i * 0.433;
          g.add(boxMesh([r.x - 0.3, 0.58, z - 0.025], [r.x + 0.15, 0.63, z + 0.025], plastic));
        }
        g.add(boxMesh([r.x - 0.2, 0, z0 + 0.05], [r.x + 0.1, 0.27, z0 + 0.12], plastic));
        g.add(boxMesh([r.x - 0.2, 0, z0 + 1.2], [r.x + 0.1, 0.27, z0 + 1.27], plastic));
      }
    }
    // clouds outside
    const cloudM = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    const clouds = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Mesh(new THREE.SphereGeometry(0.5 + Math.random() * 0.8, 12, 8), cloudM);
      c.scale.y = 0.4;
      c.position.set(-10 + Math.random() * 25, -2.5 - Math.random() * 1.5, -6 + Math.random() * 15);
      clouds.add(c);
    }
    g.add(clouds);
    return {
      group: g,
      update(dt) {
        clouds.position.x -= dt * 2.5;
        if (clouds.position.x < -12) clouds.position.x += 24;
      },
    };
  },
};
