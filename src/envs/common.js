import * as THREE from 'three';

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...opts });
}
export function glass(color = 0x9fd3ff, opacity = 0.12) {
  return new THREE.MeshPhysicalMaterial({
    color,
    transparent: true,
    opacity,
    roughness: 0.05,
    metalness: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Box mesh from min/max corners. */
export function boxMesh(min, max, material, { cast = true, receive = true, radius = 0 } = {}) {
  const sx = max[0] - min[0],
    sy = max[1] - min[1],
    sz = max[2] - min[2];
  let geo;
  if (radius > 0) geo = roundedBox(sx, sy, sz, Math.min(radius, sx / 2, sy / 2, sz / 2));
  else geo = new THREE.BoxGeometry(sx, sy, sz);
  const m = new THREE.Mesh(geo, material);
  m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

function roundedBox(w, h, d, r) {
  // cheap rounded box: extruded rounded rect along z, bevelled
  const shape = new THREE.Shape();
  const x = -w / 2 + r,
    y = -h / 2 + r,
    W = w - 2 * r,
    H = h - 2 * r;
  const rr = r * 0.5;
  shape.moveTo(x - rr, y);
  shape.lineTo(x - rr, y + H);
  shape.quadraticCurveTo(x - rr, y + H + rr, x, y + H + rr);
  shape.lineTo(x + W, y + H + rr);
  shape.quadraticCurveTo(x + W + rr, y + H + rr, x + W + rr, y + H);
  shape.lineTo(x + W + rr, y);
  shape.quadraticCurveTo(x + W + rr, y - rr, x + W, y - rr);
  shape.lineTo(x, y - rr);
  shape.quadraticCurveTo(x - rr, y - rr, x - rr, y);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, d - 2 * rr),
    bevelEnabled: true,
    bevelThickness: rr,
    bevelSize: rr * 0.98,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.translate(0, 0, -(d - 2 * rr) / 2);
  return geo;
}

export function edges(min, max, color = 0xffffff, opacity = 0.5) {
  const g = new THREE.BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const e = new THREE.LineSegments(
    new THREE.EdgesGeometry(g),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
  );
  e.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  return e;
}

/** Flat quad (glass pane) through 4 corner points. */
export function quad(a, b, c, d, material) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, material);
  return m;
}

export function line(points, color = 0xffffff, opacity = 0.6) {
  const geo = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

/** Simple canvas texture label (for signs and displays). */
export function textTexture(text, { w = 256, h = 128, bg = '#000', fg = '#f33', font = 'bold 72px monospace' } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = (t) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, w / 2, h / 2);
    tex.needsUpdate = true;
  };
  draw(text);
  return { tex, draw };
}

/** Ambient airflow from the user's global "air flow" settings → vent patches. */
export function ambientVents(size, dir, speed) {
  if (!dir || dir === 'off' || speed <= 0) return [];
  const [Lx, Ly, Lz] = size;
  const map = {
    front: { face: '+x', v: [-speed, 0, 0], out: '-x' },
    back: { face: '-x', v: [speed, 0, 0], out: '+x' },
    left: { face: '-z', v: [0, 0, speed], out: '+z' },
    right: { face: '+z', v: [0, 0, -speed], out: '-z' },
    above: { face: '+y', v: [0, -speed, 0], out: '-y' },
    below: { face: '-y', v: [0, speed, 0], out: '+y' },
  }[dir];
  if (!map) return [];
  const ax = map.face[1] === 'x' ? 0 : map.face[1] === 'y' ? 1 : 2;
  const others = [0, 1, 2].filter((a) => a !== ax);
  const rect = others.map((a) => [size[a] * 0.3, size[a] * 0.7]);
  return [
    { face: map.face, rect, kind: 'inlet', vel: map.v, group: 'ambient', depth: 30, override: true },
    { face: map.out, rect, kind: 'outlet', group: 'ambientOut', depth: 30, override: true, matchFlux: 'ambient' },
  ];
}
