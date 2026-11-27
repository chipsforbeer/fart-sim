import * as THREE from 'three';

// Local frame: +x = forward (the way the face points), +y up, origin = hip point
// (seated / lying) or floor under the body (standing / dog).
const POSES = {
  sit: {
    boxes: [
      [[-0.08, 0, -0.18], [0.4, 0.15, 0.18]],
      [[0.32, -0.38, -0.17], [0.47, 0.1, 0.17]],
      [[-0.15, 0.1, -0.2], [0.08, 0.6, 0.2]],
      [[-0.13, 0.62, -0.09], [0.07, 0.84, 0.09]],
    ],
    nose: [0.13, 0.73, 0],
    // seated: the jet hits the cushion and squirts out sideways past the hip
    butt: [-0.04, 0.04, 0.22],
    dir: [-0.2, -0.25, 1],
    top: [0, 0.95, 0],
  },
  stand: {
    boxes: [
      [[-0.09, 0, -0.15], [0.09, 0.85, 0.15]],
      [[-0.11, 0.85, -0.2], [0.11, 1.45, 0.2]],
      [[-0.1, 1.5, -0.09], [0.1, 1.74, 0.09]],
    ],
    nose: [0.15, 1.62, 0],
    butt: [-0.15, 0.86, 0],
    dir: [-1, -0.3, 0],
    top: [0, 1.88, 0],
  },
  lie: {
    boxes: [
      [[-0.95, 0, -0.2], [0.42, 0.2, 0.2]],
      [[0.46, 0.08, -0.1], [0.7, 0.28, 0.1]],
    ],
    nose: [0.6, 0.36, 0],
    butt: [-0.02, 0.05, 0.25],
    dir: [0, -0.3, 1],
    top: [0.55, 0.55, 0],
  },
  dog: {
    boxes: [
      [[-0.35, 0, -0.13], [0.25, 0.26, 0.13]],
      [[0.22, 0.12, -0.08], [0.45, 0.34, 0.08]],
    ],
    nose: [0.52, 0.22, 0],
    butt: [-0.4, 0.15, 0],
    dir: [-1, -0.1, 0],
    top: [0, 0.55, 0],
  },
};

export const SHIRTS = [0x3b82f6, 0xef4444, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899, 0x14b8a6, 0x64748b, 0xf97316];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xd9a066];
const PANTS = [0x1e3a5f, 0x2d2d2d, 0x5b4636, 0x3f3f46, 0x1f2937];

function rot(v, yaw) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function std(color, rough = 0.75) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function limb(a, b, r, mat) {
  const A = new THREE.Vector3(...a),
    B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 6, 12);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  m.castShadow = true;
  return m;
}
function ball(p, r, mat) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), mat);
  m.position.set(...p);
  m.castShadow = true;
  return m;
}

function face(g, head, r, fwd, up, skin) {
  // head, nose, eyes. fwd/up are local unit axes for the face
  const [hx, hy, hz] = head;
  g.add(ball(head, r, skin));
  const nose = [hx + fwd[0] * r, hy + fwd[1] * r - up[1] * 0.01, hz];
  g.add(ball(nose, r * 0.2, skin));
  const eye = std(0x111111, 0.3);
  for (const s of [-1, 1]) {
    g.add(
      ball(
        [hx + fwd[0] * r * 0.85 + up[0] * r * 0.3, hy + fwd[1] * r * 0.85 + up[1] * r * 0.3, hz + s * r * 0.36],
        r * 0.11,
        eye,
      ),
    );
  }
  // hair
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(r * 1.04, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
    std(0x2a1b10, 0.9),
  );
  hair.position.set(hx - fwd[0] * r * 0.15, hy - fwd[1] * r * 0.15, hz);
  hair.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...up).sub(new THREE.Vector3(...fwd).multiplyScalar(0.35)).normalize());
  g.add(hair);
}

function buildMesh(pose, idx) {
  const g = new THREE.Group();
  const shirt = std(SHIRTS[idx % SHIRTS.length]);
  const skin = std(SKIN[(idx * 7) % SKIN.length], 0.6);
  const pants = std(PANTS[idx % PANTS.length]);
  if (pose === 'sit') {
    const t = limb([-0.04, 0.2, 0], [-0.04, 0.47, 0], 0.15, shirt);
    t.scale.set(1, 1, 1.3);
    g.add(t);
    for (const s of [-1, 1]) {
      g.add(limb([-0.02, 0.08, s * 0.09], [0.37, 0.08, s * 0.09], 0.075, pants));
      g.add(limb([0.4, 0.06, s * 0.09], [0.43, -0.3, s * 0.09], 0.06, pants));
      g.add(limb([-0.03, 0.52, s * 0.21], [0.1, 0.3, s * 0.22], 0.048, shirt));
      g.add(limb([0.1, 0.3, s * 0.22], [0.32, 0.3, s * 0.16], 0.042, skin));
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.1), std(0x222222));
      shoe.position.set(0.5, -0.35, s * 0.09);
      g.add(shoe);
    }
    g.add(limb([-0.04, 0.58, 0], [-0.04, 0.64, 0], 0.045, skin));
    face(g, [-0.03, 0.74, 0], 0.1, [1, 0, 0], [0, 1, 0], skin);
  } else if (pose === 'stand') {
    const t = limb([0, 0.98, 0], [0, 1.36, 0], 0.15, shirt);
    t.scale.set(1, 1, 1.3);
    g.add(t);
    for (const s of [-1, 1]) {
      g.add(limb([0, 0.88, s * 0.09], [0, 0.07, s * 0.09], 0.07, pants));
      g.add(limb([0, 1.4, s * 0.22], [0.02, 0.9, s * 0.25], 0.048, shirt));
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.1), std(0x222222));
      shoe.position.set(0.04, 0.035, s * 0.09);
      g.add(shoe);
    }
    g.add(limb([0, 1.47, 0], [0, 1.53, 0], 0.045, skin));
    face(g, [0, 1.62, 0], 0.1, [1, 0, 0], [0, 1, 0], skin);
  } else if (pose === 'lie') {
    const t = limb([-0.02, 0.11, 0], [0.33, 0.11, 0], 0.13, shirt);
    t.scale.set(1, 0.8, 1.35);
    g.add(t);
    for (const s of [-1, 1]) {
      g.add(limb([-0.08, 0.08, s * 0.09], [-0.88, 0.07, s * 0.1], 0.07, pants));
      g.add(limb([0.33, 0.1, s * 0.22], [-0.1, 0.07, s * 0.24], 0.046, shirt));
    }
    face(g, [0.57, 0.17, 0], 0.1, [0, 1, 0], [1, 0, 0], skin);
  } else if (pose === 'dog') {
    const fur = std(0xb8834a, 0.95);
    const dark = std(0x5a3a1c, 0.9);
    const b = limb([-0.28, 0.14, 0], [0.18, 0.14, 0], 0.11, fur);
    b.scale.set(1, 1, 1.05);
    g.add(b);
    g.add(ball([0.32, 0.22, 0], 0.09, fur));
    g.add(limb([0.36, 0.2, 0], [0.47, 0.19, 0], 0.045, fur));
    g.add(ball([0.51, 0.2, 0], 0.022, std(0x111111, 0.2)));
    for (const s of [-1, 1]) {
      const ear = limb([0.3, 0.29, s * 0.06], [0.27, 0.2, s * 0.1], 0.025, dark);
      g.add(ear);
      g.add(ball([0.39, 0.26, s * 0.035], 0.012, std(0x111111, 0.2)));
      g.add(limb([0.12, 0.04, s * 0.07], [0.34, 0.03, s * 0.07], 0.035, fur));
      g.add(limb([-0.25, 0.04, s * 0.07], [-0.05, 0.03, s * 0.08], 0.035, fur));
    }
    const tail = limb([-0.38, 0.17, 0], [-0.55, 0.26, 0.03], 0.025, fur);
    tail.name = 'tail';
    g.add(tail);
  }
  return g;
}

/**
 * @param {object} slot {name, pose, pos:[x,y,z], yaw}
 */
export function makePerson(slot, idx) {
  const P = POSES[slot.pose];
  const yaw = slot.yaw || 0;
  const o = slot.pos;
  const tr = (v) => {
    const r = rot(v, yaw);
    return [r[0] + o[0], r[1] + o[1], r[2] + o[2]];
  };
  const boxes = P.boxes.map(([a, b]) => {
    const A = tr(a),
      B = tr(b);
    return {
      min: [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.min(A[2], B[2])],
      max: [Math.max(A[0], B[0]), Math.max(A[1], B[1]), Math.max(A[2], B[2])],
    };
  });
  const dirL = P.dir;
  const d = rot(dirL, yaw);
  const dl = Math.hypot(...d);
  const buttLocal = slot.butt || P.butt;
  const mesh = buildMesh(slot.pose, idx);
  mesh.position.set(...o);
  mesh.rotation.y = yaw;
  return {
    name: slot.name,
    pose: slot.pose,
    isDog: slot.pose === 'dog',
    boxes,
    nose: tr(P.nose),
    butt: tr(buttLocal),
    dir: (slot.dir ? rot(slot.dir, yaw) : d).map((x) => x / (slot.dir ? Math.hypot(...rot(slot.dir, yaw)) : dl)),
    top: tr(P.top),
    mesh,
  };
}
