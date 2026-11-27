import * as THREE from 'three';
import { mat, glass, boxMesh, edges, textTexture } from './common.js';

const L = [3.4, 2.5, 3.2];
const DUVET = [
  { min: [0.53, 0.83, 0.76], max: [2.12, 0.93, 2.44], porous: true },
  { min: [0.53, 0.3, 0.76], max: [2.12, 0.93, 0.8], porous: true },
  { min: [0.53, 0.3, 2.4], max: [2.12, 0.93, 2.44], porous: true },
  { min: [2.07, 0.3, 0.76], max: [2.12, 0.93, 2.44], porous: true },
];

export default {
  id: 'bed',
  label: '🛏️ Bed',
  blurb: 'Queen bed, 3 AM. Home of the Dutch oven.',
  size: L,
  h: 0.095,
  slots: [
    { name: 'You', pose: 'lie', pos: [1.0, 0.55, 1.22], yaw: Math.PI },
    { name: 'Partner', pose: 'lie', pos: [1.0, 0.55, 1.98], yaw: Math.PI },
    { name: 'The Dog', pose: 'dog', pos: [2.6, 0, 1.6], yaw: Math.PI },
  ],
  defaultPeople: 2,
  minPeople: 1,
  toggles: [
    { id: 'duvet', label: 'Duvet', type: 'bool', default: true },
    { id: 'window', label: 'Window open', type: 'bool', default: false },
    { id: 'fan', label: 'Ceiling fan', type: 'bool', default: false },
  ],
  actions: [{ id: 'lift', label: '🫣 Lift the duvet (Dutch oven)', when: (t) => t.duvet }],
  camera: { pos: [4.6, 3.3, -1.2], target: [1.3, 0.7, 1.6] },

  build(t) {
    const solids = [
      { min: [0.06, 0, 0.8], max: [2.06, 0.55, 2.4], porous: 0.03 },
      { min: [0, 0, 0.75], max: [0.08, 1.1, 2.45] },
      { min: [0.1, 0.55, 0.9], max: [0.5, 0.66, 2.3], porous: 0.05 },
      { min: [0.05, 0, 0.25], max: [0.5, 0.55, 0.7] },
      { min: [0.05, 0, 2.5], max: [0.5, 0.55, 2.95] },
      { min: [2.75, 0, 2.6], max: [3.4, 2.1, 3.2] },
    ];
    if (t.duvet) solids.push(...DUVET);
    const vents = [];
    if (t.window) {
      vents.push({ face: '+z', rect: [[1.0, 2.2], [0.9, 1.4]], kind: 'inlet', vel: [0, -0.12, -0.35], group: 'window', depth: 2 });
      vents.push({ face: '+z', rect: [[1.0, 2.2], [1.5, 2.0]], kind: 'outlet', group: 'windowOut', depth: 2, matchFlux: 'window', escape: [0, 0.12, 0.45] });
    }
    const forces = [];
    if (t.fan) forces.push({ cyl: [1.7, 1.6, 0.55], y: [1.5, 2.45], acc: [0, -2.2, 0], swirl: 1.2 });
    return { solids, vents, forces, gustBoost: t.window ? 0.15 : 0 };
  },

  onAction(id, sim) {
    if (id === 'lift') {
      sim.setToggle('duvet', false);
      sim.addTimedForce({ min: [0.5, 0.55, 0.8], max: [2.15, 1.0, 2.4] }, [-4, 1.6, 0], 0.45);
      sim.log('🫣 The duvet is lifted. A warm, dense breeze rolls toward the pillows.', 'event');
    }
  },

  buildScene(t) {
    const g = new THREE.Group();
    const wood = mat(0x8b5a2b, { roughness: 0.6 });
    const floorM = mat(0xb08457, { roughness: 0.7 });
    g.add(boxMesh([0, -0.05, 0], [L[0], 0, L[2]], floorM, { cast: false }));
    // planks
    for (let z = 0.2; z < L[2]; z += 0.2) {
      g.add(boxMesh([0, 0.0005, z], [L[0], 0.001, z + 0.004], mat(0x7a5536), { cast: false }));
    }
    // walls (transparent)
    const wallM = glass(0xf5efe6, 0.07);
    const wall = (a, b) => g.add(boxMesh(a, b, wallM, { cast: false, receive: false }));
    wall([-0.02, 0, 0], [0, L[1], L[2]]);
    wall([0, 0, -0.02], [L[0], L[1], 0]);
    wall([L[0], 0, 0], [L[0] + 0.02, L[1], L[2]]);
    g.add(edges([0, 0, 0], L, 0xffffff, 0.35));

    // rug
    g.add(boxMesh([2.15, 0, 0.9], [3.1, 0.01, 2.3], mat(0x7c3aed, { roughness: 1 }), { cast: false }));
    // bed
    g.add(boxMesh([0.06, 0.1, 0.8], [2.06, 0.33, 2.4], wood, { radius: 0.03 }));
    g.add(boxMesh([0.08, 0.33, 0.82], [2.04, 0.55, 2.38], mat(0xf8fafc, { roughness: 0.9 }), { radius: 0.06 }));
    g.add(boxMesh([0, 0, 0.75], [0.08, 1.1, 2.45], wood, { radius: 0.03 }));
    for (const z of [0.82, 2.38]) for (const x of [0.1, 2.02]) g.add(boxMesh([x - 0.04, 0, z - 0.04], [x + 0.04, 0.12, z + 0.04], wood));
    const pillow = mat(0xe0f2fe, { roughness: 0.95 });
    g.add(boxMesh([0.1, 0.55, 0.92], [0.5, 0.67, 1.55], pillow, { radius: 0.06 }));
    g.add(boxMesh([0.1, 0.55, 1.65], [0.5, 0.67, 2.28], pillow, { radius: 0.06 }));
    if (t.duvet) {
      const duv = new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
      g.add(boxMesh([0.53, 0.83, 0.74], [2.13, 0.92, 2.46], duv, { radius: 0.04, cast: false }));
      g.add(boxMesh([0.53, 0.32, 0.74], [2.13, 0.85, 0.79], duv, { cast: false }));
      g.add(boxMesh([0.53, 0.32, 2.41], [2.13, 0.85, 2.46], duv, { cast: false }));
      g.add(boxMesh([2.08, 0.32, 0.74], [2.13, 0.85, 2.46], duv, { cast: false }));
    } else {
      // crumpled duvet at the foot of the bed
      const duv = mat(0x60a5fa, { roughness: 1 });
      const lump = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 10), duv);
      lump.scale.set(0.6, 0.35, 2.0);
      lump.position.set(2.25, 0.12, 1.6);
      g.add(lump);
    }
    // nightstands + lamps
    for (const z0 of [0.25, 2.5]) {
      g.add(boxMesh([0.05, 0, z0], [0.5, 0.55, z0 + 0.45], wood, { radius: 0.02 }));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.25, 10), mat(0x444444));
      base.position.set(0.25, 0.675, z0 + 0.3);
      g.add(base);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 0.15, 16, 1, true), mat(0xfff1c1, { emissive: 0xffd27a, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
      shade.position.set(0.25, 0.85, z0 + 0.3);
      g.add(shade);
    }
    // clock
    const clk = textTexture('03:12', { w: 256, h: 96, bg: '#050505', fg: '#ff3b3b', font: 'bold 70px monospace' });
    const clock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.14), [
      new THREE.MeshBasicMaterial({ map: clk.tex }), mat(0x111111), mat(0x111111), mat(0x111111), mat(0x111111), mat(0x111111),
    ]);
    clock.position.set(0.35, 0.59, 0.4);
    g.add(clock);
    // wardrobe
    g.add(boxMesh([2.75, 0, 2.6], [3.4, 2.1, 3.2], mat(0xe7d7c1), { radius: 0.02 }));
    g.add(boxMesh([2.74, 0.05, 2.9], [2.75, 2.05, 2.91], mat(0x9a8a74)));

    // window on +z wall
    const frame = mat(0xffffff, { roughness: 0.5 });
    const wz = L[2];
    g.add(boxMesh([0.95, 0.85, wz - 0.03], [2.25, 0.9, wz + 0.03], frame));
    g.add(boxMesh([0.95, 2.0, wz - 0.03], [2.25, 2.05, wz + 0.03], frame));
    g.add(boxMesh([0.95, 0.85, wz - 0.03], [1.0, 2.05, wz + 0.03], frame));
    g.add(boxMesh([2.2, 0.85, wz - 0.03], [2.25, 2.05, wz + 0.03], frame));
    const paneM = glass(0x93c5fd, 0.18);
    const lowerTop = t.window ? 1.45 : 0.9;
    g.add(boxMesh([1.0, lowerTop, wz - 0.01], [2.2, lowerTop + 0.55, wz + 0.01], paneM, { cast: false }));
    g.add(boxMesh([1.0, 1.45, wz + 0.015], [2.2, 2.0, wz + 0.025], paneM, { cast: false }));
    // wall around window
    const w2 = glass(0xf5efe6, 0.07);
    g.add(boxMesh([0, 0, wz], [0.95, L[1], wz + 0.02], w2, { cast: false }));
    g.add(boxMesh([2.25, 0, wz], [L[0], L[1], wz + 0.02], w2, { cast: false }));
    g.add(boxMesh([0.95, 0, wz], [2.25, 0.85, wz + 0.02], w2, { cast: false }));
    g.add(boxMesh([0.95, 2.05, wz], [2.25, L[1], wz + 0.02], w2, { cast: false }));
    // moon outside
    const moon = new THREE.Mesh(new THREE.SphereGeometry(0.25, 20, 14), new THREE.MeshBasicMaterial({ color: 0xfff7d6 }));
    moon.position.set(2.0, 3.2, 7);
    g.add(moon);

    // ceiling fan
    const fan = new THREE.Group();
    fan.position.set(1.7, 2.32, 1.6);
    const metal = mat(0xd4d4d8, { metalness: 0.6, roughness: 0.3 });
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 8), metal);
    rod.position.y = 0.09;
    fan.add(rod);
    fan.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 16), metal));
    const blades = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const b = boxMesh([0.08, -0.01, -0.06], [0.6, 0.0, 0.06], wood);
      const piv = new THREE.Group();
      piv.rotation.y = (i * Math.PI) / 2;
      piv.add(b);
      blades.add(piv);
    }
    fan.add(blades);
    fan.traverse((o) => (o.castShadow = false));
    g.add(fan);

    return {
      group: g,
      update(dt) {
        if (t.fan) blades.rotation.y += dt * 9;
      },
    };
  },
};
