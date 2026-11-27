import * as THREE from 'three';
import { mat, glass, boxMesh, quad, line } from './common.js';

const L = [2.6, 1.25, 1.5];
const wsX = (y) => 2.6 - (y - 0.75) * (0.85 / 0.5); // windshield line
const rwX = (y) => (y - 0.8) * 1.0; // rear window line

const FOAM = 0.2; // seat foam is open-cell: gas seeps through
const SPEEDS = { parked: 0, city: 50, highway: 110 };

export default {
  id: 'car',
  label: '🚗 Car',
  blurb: 'Compact sedan. 2.4 m³ of cabin air and nowhere to hide.',
  size: L,
  h: 0.06,
  slots: [
    { name: 'Driver', pose: 'sit', pos: [1.42, 0.35, 0.4] },
    { name: 'Shotgun', pose: 'sit', pos: [1.42, 0.35, 1.1] },
    { name: 'Rear left', pose: 'sit', pos: [0.62, 0.4, 0.33] },
    { name: 'Rear right', pose: 'sit', pos: [0.62, 0.4, 1.17] },
    { name: 'Rear middle (hump)', pose: 'sit', pos: [0.62, 0.4, 0.75] },
  ],
  defaultPeople: 2,
  minPeople: 1,
  toggles: [
    { id: 'speed', label: 'Car speed', type: 'select', options: [['parked', 'Parked'], ['city', 'City 50 km/h'], ['highway', 'Highway 110 km/h']], default: 'city' },
    { id: 'recirc', label: 'Recirculate air', type: 'bool', default: false },
    { id: 'fan', label: 'HVAC fan', type: 'select', options: [['off', 'Off'], ['low', 'Low (fresh air in your face)'], ['high', 'Max']], default: 'off' },
    { id: 'window', label: 'Driver window', type: 'select', options: [['closed', 'Closed'], ['cracked', 'Cracked'], ['down', 'All the way down']], default: 'closed' },
    { id: 'filter', label: 'Cabin filter', type: 'select', options: [['std', 'Standard (particles only)'], ['carbon', 'Activated carbon']], default: 'std' },
  ],
  camera: { pos: [4.3, 2.9, 3.9], target: [1.4, 0.55, 0.75] },

  build(t) {
    const solids = [
      { min: [2.15, 0, 0], max: [2.6, 0.75, 1.5] }, // dash
      { min: [0, 0, 0], max: [0.3, 0.8, 1.5] }, // trunk bulkhead
      { min: [0.8, 0, 0.62], max: [2.15, 0.17, 0.88] }, // tunnel
      { min: [1.3, 0.17, 0.66], max: [2.15, 0.45, 0.84] }, // console
      { min: [0.45, 0.1, 0.08], max: [0.95, 0.4, 1.42], porous: FOAM }, // rear cushion
      { min: [0.28, 0.4, 0.08], max: [0.46, 0.85, 1.42], porous: FOAM }, // rear back
      { min: [0.5, 0.38, 0], max: [2.1, 0.48, 0.06] }, // armrests
      { min: [0.5, 0.38, 1.44], max: [2.1, 0.48, 1.5] },
    ];
    for (const zc of [0.4, 1.1]) {
      solids.push({ min: [1.25, 0.1, zc - 0.25], max: [1.75, 0.35, zc + 0.25], porous: FOAM });
      solids.push({ min: [1.12, 0.35, zc - 0.25], max: [1.27, 1.0, zc + 0.25], porous: FOAM });
      solids.push({ min: [1.13, 1.02, zc - 0.13], max: [1.24, 1.18, zc + 0.13], porous: FOAM });
    }
    const solidFn = (x, y) => (y > 0.75 && x > wsX(y)) || (y > 0.8 && x < rwX(y));

    const kmh = SPEEDS[t.speed];
    const vents = [];
    // flow-rate matched: low ≈ 2.5 m³/min, max ≈ 7 m³/min through the dash vents
    const fanV = { off: 0, low: 0.45, high: 1.3 }[t.fan];
    const ram = !t.recirc && t.fan === 'off' ? Math.min(0.2, kmh / 500) : 0; // ram air with fan off
    const supply = Math.max(fanV, ram);
    if (supply > 0) {
      for (const z of [[0.12, 0.5], [0.66, 0.84], [1.0, 1.38]]) {
        vents.push({ face: '+x', rect: [[0.58, 0.7], z], kind: 'inlet', vel: [-supply, 0.1 * supply, 0], group: 'dash', depth: 14 });
      }
      if (t.recirc) {
        vents.push({
          face: '+x', rect: [[0.05, 0.25], [1.0, 1.4]], kind: 'outlet', group: 'recirc', depth: 14,
          recircTo: 'dash', recircFrac: 0.9, filter: t.filter === 'carbon' ? 0.6 : 0.0, // ~10% leaks out of the body seals
        });
      } else {
        // body pressure-relief vents behind the rear seat
        vents.push({ face: '-x', rect: [[0.82, 0.95], [0.15, 1.35]], kind: 'outlet', group: 'exhaust', depth: 6 });
      }
    }
    if (t.window !== 'closed') {
      const down = t.window === 'down';
      const yr = down ? [0.75, 1.13] : [1.06, 1.13];
      const out = { face: '-z', kind: 'outlet', group: 'windowOut', depth: 3 };
      if (kmh > 0) {
        // Moving car: the slipstream pumps air in at the back of the opening and sucks it out at
        // the front. An open window at speed changes the cabin air every few seconds.
        const v = (kmh / 110) * (down ? 4.0 : 2.6);
        vents.push({ face: '-z', rect: [[1.3, 1.5], yr], kind: 'inlet', vel: [0.3 * v, -0.15 * v, v], group: 'window', depth: 3 });
        // escaped gas gets swept backwards by the slipstream (heavily slowed so you can watch it go)
        vents.push({ ...out, rect: [[1.5, 1.95], yr], matchFlux: 'window', escape: [-(kmh / 110) * 2.2, 0.12, -0.7] });
      } else if (down) {
        // Parked: buoyancy-driven exchange — cool outside air sinks in low, warm cabin air leaves high
        vents.push({ face: '-z', rect: [[1.3, 1.95], [0.75, 0.92]], kind: 'inlet', vel: [0, -0.05, 0.18], group: 'window', depth: 3 });
        vents.push({ ...out, rect: [[1.3, 1.95], [0.95, 1.13]], matchFlux: 'window', escape: [0, 0.1, -0.35] });
      } else {
        vents.push({ ...out, rect: [[1.3, 1.95], yr], escape: [0, 0.1, -0.35] });
      }
    }
    // window buffeting = big turbulent eddies that mix the cabin
    const gustBoost = t.window === 'down' ? (kmh / 110) * 1.2 : t.window === 'cracked' ? (kmh / 110) * 0.4 : 0;
    return { solids, solidFn, vents, forces: [], gustBoost };
  },

  buildScene(t) {
    const g = new THREE.Group();
    const paint = new THREE.MeshPhysicalMaterial({
      color: 0xc0392b, transparent: true, opacity: 0.22, roughness: 0.3, metalness: 0.2,
      clearcoat: 1, side: THREE.DoubleSide, depthWrite: false,
    });
    const interior = mat(0x2b2f36);
    const fabric = mat(0x4a4f5a, { roughness: 0.95 });
    const dark = mat(0x16181c);
    const glassM = glass(0xa8d8ff, 0.1);

    // floor pan / chassis
    g.add(boxMesh([0, -0.06, 0], [2.6, 0, 1.5], interior));
    // body shell (see-through paint)
    const shell = [
      [[2.6, -0.35, 0], [3.55, 0.72, 1.5]], // hood/engine
      [[-0.85, -0.35, 0], [0.3, 0.8, 1.5]], // trunk
      [[0.3, -0.35, -0.04], [2.6, 0.72, 0]], // left doors
      [[0.3, -0.35, 1.5], [2.6, 0.72, 1.54]], // right doors
    ];
    for (const [a, b] of shell) g.add(boxMesh(a, b, paint, { cast: false, receive: false }));
    g.add(boxMesh([0.3, -0.35, 0], [2.6, -0.06, 1.5], paint, { cast: false }));

    // glass
    g.add(quad([2.6, 0.75, 0], [2.6, 0.75, 1.5], [1.75, 1.25, 1.5], [1.75, 1.25, 0], glassM));
    g.add(quad([0, 0.8, 0], [0.45, 1.25, 0], [0.45, 1.25, 1.5], [0, 0.8, 1.5], glassM));
    g.add(quad([0.45, 1.25, 0], [1.75, 1.25, 0], [1.75, 1.25, 1.5], [0.45, 1.25, 1.5], paint));
    // side windows (right always closed)
    g.add(quad([0.3, 0.72, 1.5], [2.6, 0.72, 1.5], [1.75, 1.25, 1.5], [0.45, 1.25, 1.5], glassM));
    // left rear
    g.add(quad([0.3, 0.72, 0], [1.25, 0.72, 0], [1.25, 1.25, 0], [0.45, 1.25, 0], glassM));
    // driver window (drops down)
    const top = t.window === 'down' ? 0.74 : t.window === 'cracked' ? 1.06 : 1.25;
    if (top > 0.74) g.add(quad([1.25, 0.72, 0], [2.6, 0.72, 0], [Math.max(1.25, wsX(top)), top, 0], [1.25, top, 0], glassM));

    // pillars
    const pillar = mat(0x7a1d14, { roughness: 0.4 });
    const pil = (a, b) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, A.distanceTo(B), 8), pillar);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      g.add(m);
    };
    for (const z of [0, 1.5]) {
      pil([2.6, 0.73, z], [1.75, 1.25, z]);
      pil([1.25, 0.72, z], [1.25, 1.25, z]);
      pil([0.3, 0.72, z], [0.45, 1.25, z]);
      pil([0.45, 1.25, z], [1.75, 1.25, z]);
      pil([0.3, 0.72, z], [2.6, 0.72, z]);
    }

    // dash, console, tunnel
    g.add(boxMesh([2.15, 0.35, 0.02], [2.6, 0.75, 1.48], interior, { radius: 0.05 }));
    g.add(boxMesh([2.3, 0.0, 0.02], [2.6, 0.35, 1.48], dark));
    g.add(boxMesh([0.8, 0, 0.62], [2.15, 0.17, 0.88], interior));
    g.add(boxMesh([1.3, 0.17, 0.66], [2.15, 0.45, 0.84], interior, { radius: 0.03 }));
    // screen
    g.add(boxMesh([2.13, 0.55, 0.62], [2.16, 0.72, 0.88], mat(0x0b1e33, { emissive: 0x1d4ed8, emissiveIntensity: 0.5 })));
    // vents
    for (const z of [[0.15, 0.3], [0.32, 0.48], [0.66, 0.84], [1.02, 1.18], [1.2, 1.36]]) {
      g.add(boxMesh([2.14, 0.6, z[0]], [2.16, 0.68, z[1]], dark));
    }
    // steering wheel
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 10, 32), dark);
    wheel.position.set(1.98, 0.82, 0.4);
    wheel.rotation.y = Math.PI / 2;
    wheel.rotation.x = -0.35;
    g.add(wheel);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.3, 8), dark);
    col.position.set(2.1, 0.75, 0.4);
    col.rotation.z = Math.PI / 2 - 0.4;
    g.add(col);
    // little tree air freshener (doing nothing)
    const tree = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4), mat(0x22c55e));
    tree.position.set(1.95, 1.05, 0.75);
    g.add(tree);
    g.add(line([[1.95, 1.1, 0.75], [1.9, 1.24, 0.75]], 0xffffff, 0.8));
    g.add(boxMesh([1.88, 1.2, 0.68], [1.92, 1.24, 0.82], dark)); // mirror

    // seats
    for (const zc of [0.4, 1.1]) {
      g.add(boxMesh([1.25, 0.1, zc - 0.25], [1.75, 0.35, zc + 0.25], fabric, { radius: 0.06 }));
      const back = boxMesh([1.12, 0.33, zc - 0.25], [1.27, 1.0, zc + 0.25], fabric, { radius: 0.06 });
      g.add(back);
      g.add(boxMesh([1.13, 1.02, zc - 0.13], [1.24, 1.18, zc + 0.13], fabric, { radius: 0.04 }));
    }
    g.add(boxMesh([0.45, 0.1, 0.08], [0.95, 0.4, 1.42], fabric, { radius: 0.06 }));
    g.add(boxMesh([0.28, 0.38, 0.08], [0.46, 0.85, 1.42], fabric, { radius: 0.06 }));
    g.add(boxMesh([0.5, 0.38, 0], [2.1, 0.48, 0.06], interior));
    g.add(boxMesh([0.5, 0.38, 1.44], [2.1, 0.48, 1.5], interior));

    // wheels
    const tire = mat(0x111111, { roughness: 0.9 });
    const rim = mat(0xbfc5cc, { metalness: 0.8, roughness: 0.3 });
    const wheels = [];
    for (const x of [0.0, 2.95]) {
      for (const z of [-0.06, 1.56]) {
        const w = new THREE.Group();
        const tm = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 24), tire);
        tm.rotation.x = Math.PI / 2;
        const rm = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.23, 6), rim);
        rm.rotation.x = Math.PI / 2;
        w.add(tm, rm);
        w.position.set(x, -0.22, z);
        g.add(w);
        wheels.push(w);
      }
    }
    // lights
    g.add(boxMesh([3.53, 0.35, 0.1], [3.57, 0.5, 0.4], mat(0xffffff, { emissive: 0xfff4c2, emissiveIntensity: 1 })));
    g.add(boxMesh([3.53, 0.35, 1.1], [3.57, 0.5, 1.4], mat(0xffffff, { emissive: 0xfff4c2, emissiveIntensity: 1 })));
    g.add(boxMesh([-0.88, 0.5, 0.05], [-0.84, 0.65, 0.35], mat(0xff0000, { emissive: 0xff0000, emissiveIntensity: 0.8 })));
    g.add(boxMesh([-0.88, 0.5, 1.15], [-0.84, 0.65, 1.45], mat(0xff0000, { emissive: 0xff0000, emissiveIntensity: 0.8 })));

    // road
    const road = new THREE.Mesh(new THREE.PlaneGeometry(40, 8), mat(0x2a2a2e, { roughness: 1 }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(1.3, -0.551, 0.75);
    road.receiveShadow = true;
    g.add(road);
    const dashes = new THREE.Group();
    for (let i = -20; i < 20; i++) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.1), mat(0xf5f5f5, { emissive: 0x333333 }));
      d.rotation.x = -Math.PI / 2;
      d.position.set(i * 2.4, -0.548, -0.9);
      dashes.add(d);
    }
    g.add(dashes);

    const kmh = SPEEDS[t.speed];
    return {
      group: g,
      update(dt) {
        const v = kmh / 3.6;
        dashes.position.x -= v * dt * 0.25; // visually slowed so you can still watch
        if (dashes.position.x < -2.4) dashes.position.x += 2.4;
        for (const w of wheels) w.rotation.z -= (v * dt * 0.25) / 0.33;
      },
    };
  },
};
