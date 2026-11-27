// Incompressible air flow on a uniform collocated grid (Stam-style "stable fluids"):
// semi-Lagrangian advection + SOR pressure projection, with solid obstacles,
// fixed-velocity inlets and zero-pressure outlets.

export const FLUID = 0;
export const SOLID = 1;
export const INLET = 2;
export const OUTLET = 3;

export class Fluid {
  constructor(nx, ny, nz, h) {
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.h = h;
    const N = nx * ny * nz;
    this.N = N;
    this.u = new Float32Array(N);
    this.v = new Float32Array(N);
    this.w = new Float32Array(N);
    this.u0 = new Float32Array(N);
    this.v0 = new Float32Array(N);
    this.w0 = new Float32Array(N);
    this.p = new Float32Array(N);
    this.div = new Float32Array(N);
    this.type = new Uint8Array(N);
    this.porous = new Float32Array(N); // solid-for-air, leaky-for-gas: pass probability per attempt (foam, duvets)
    this.person = new Int8Array(N).fill(-1);
    this.inU = new Float32Array(N);
    this.inV = new Float32Array(N);
    this.inW = new Float32Array(N);
    // external accelerations (m/s^2)
    this.fx = new Float32Array(N);
    this.fy = new Float32Array(N);
    this.fz = new Float32Array(N);
    // static accelerations (thermal plumes, fans)
    this.sx = new Float32Array(N);
    this.sy = new Float32Array(N);
    this.sz = new Float32Array(N);
    this.iterations = 36;
  }

  idx(i, j, k) {
    return i + this.nx * (j + this.ny * k);
  }

  cellOf(x, y, z) {
    const h = this.h;
    let i = Math.floor(x / h),
      j = Math.floor(y / h),
      k = Math.floor(z / h);
    if (i < 0) i = 0;
    else if (i >= this.nx) i = this.nx - 1;
    if (j < 0) j = 0;
    else if (j >= this.ny) j = this.ny - 1;
    if (k < 0) k = 0;
    else if (k >= this.nz) k = this.nz - 1;
    return i + this.nx * (j + this.ny * k);
  }

  /** Trilinear sample of a cell-centred field at world position. */
  sample(f, x, y, z) {
    const { nx, ny, nz, h } = this;
    let gx = x / h - 0.5,
      gy = y / h - 0.5,
      gz = z / h - 0.5;
    if (gx < 0) gx = 0;
    else if (gx > nx - 1.001) gx = nx - 1.001;
    if (gy < 0) gy = 0;
    else if (gy > ny - 1.001) gy = ny - 1.001;
    if (gz < 0) gz = 0;
    else if (gz > nz - 1.001) gz = nz - 1.001;
    const i = gx | 0,
      j = gy | 0,
      k = gz | 0;
    const tx = gx - i,
      ty = gy - j,
      tz = gz - k;
    const sy = nx,
      sz = nx * ny;
    const c = i + sy * j + sz * k;
    const a = f[c] + (f[c + 1] - f[c]) * tx;
    const b = f[c + sy] + (f[c + sy + 1] - f[c + sy]) * tx;
    const d = f[c + sz] + (f[c + sz + 1] - f[c + sz]) * tx;
    const e = f[c + sz + sy] + (f[c + sz + sy + 1] - f[c + sz + sy]) * tx;
    const ab = a + (b - a) * ty;
    const de = d + (e - d) * ty;
    return ab + (de - ab) * tz;
  }

  step(dt, damping = 0.02) {
    const { N, u, v, w, type } = this;
    // forces
    const fx = this.fx,
      fy = this.fy,
      fz = this.fz;
    for (let c = 0; c < N; c++) {
      if (type[c] !== FLUID && type[c] !== OUTLET) continue;
      u[c] += dt * (fx[c] + this.sx[c]);
      v[c] += dt * (fy[c] + this.sy[c]);
      w[c] += dt * (fz[c] + this.sz[c]);
    }
    this.enforce();
    this.advect(dt);
    const keep = 1 - damping * dt;
    for (let c = 0; c < N; c++) {
      u[c] *= keep;
      v[c] *= keep;
      w[c] *= keep;
    }
    this.enforce();
    this.project();
    this.extrapolateOutlets();
    this.enforce();
  }

  /** Zero-gradient outflow: an open cell carries on whatever the air next to it is doing. */
  extrapolateOutlets() {
    const { nx, ny, nz, u, v, w, type } = this;
    const sy = nx,
      sz = nx * ny;
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const c = i + sy * j + sz * k;
          if (type[c] !== OUTLET) continue;
          let su = 0, sv = 0, sw = 0, n = 0;
          const add = (d) => {
            if (type[d] !== FLUID) return;
            su += u[d];
            sv += v[d];
            sw += w[d];
            n++;
          };
          if (i > 0) add(c - 1);
          if (i < nx - 1) add(c + 1);
          if (j > 0) add(c - sy);
          if (j < ny - 1) add(c + sy);
          if (k > 0) add(c - sz);
          if (k < nz - 1) add(c + sz);
          if (n) {
            u[c] = su / n;
            v[c] = sv / n;
            w[c] = sw / n;
          }
        }
  }

  enforce() {
    const { N, u, v, w, type } = this;
    for (let c = 0; c < N; c++) {
      const t = type[c];
      if (t === SOLID) {
        u[c] = v[c] = w[c] = 0;
      } else if (t === INLET) {
        u[c] = this.inU[c];
        v[c] = this.inV[c];
        w[c] = this.inW[c];
      }
    }
  }

  advect(dt) {
    const { nx, ny, nz, h, u, v, w, u0, v0, w0, type } = this;
    u0.set(u);
    v0.set(v);
    w0.set(w);
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const c = i + nx * (j + ny * k);
          const t = type[c];
          if (t === SOLID || t === INLET) continue;
          const x = (i + 0.5) * h - dt * u0[c];
          const y = (j + 0.5) * h - dt * v0[c];
          const z = (k + 0.5) * h - dt * w0[c];
          u[c] = this.sample(u0, x, y, z);
          v[c] = this.sample(v0, x, y, z);
          w[c] = this.sample(w0, x, y, z);
        }
      }
    }
  }

  project() {
    const { nx, ny, nz, h, u, v, w, p, div, type } = this;
    const sy = nx,
      sz = nx * ny;
    // divergence
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const c = i + sy * j + sz * k;
          if (type[c] !== FLUID) {
            div[c] = 0;
            if (type[c] !== FLUID) p[c] = 0;
            continue;
          }
          const uR = i < nx - 1 ? u[c + 1] : 0;
          const uL = i > 0 ? u[c - 1] : 0;
          const vU = j < ny - 1 ? v[c + sy] : 0;
          const vD = j > 0 ? v[c - sy] : 0;
          const wF = k < nz - 1 ? w[c + sz] : 0;
          const wB = k > 0 ? w[c - sz] : 0;
          div[c] = -0.5 * h * (uR - uL + vU - vD + wF - wB);
        }
      }
    }
    // SOR Gauss-Seidel. Neumann at walls/solids/inlets, Dirichlet p=0 at outlets.
    const omega = 1.75;
    for (let it = 0; it < this.iterations; it++) {
      for (let k = 0; k < nz; k++) {
        for (let j = 0; j < ny; j++) {
          for (let i = 0; i < nx; i++) {
            const c = i + sy * j + sz * k;
            if (type[c] !== FLUID) continue;
            let s = 0,
              n = 0,
              t;
            if (i > 0) {
              t = type[c - 1];
              if (t === FLUID) (s += p[c - 1]), n++;
              else if (t === OUTLET) n++;
            }
            if (i < nx - 1) {
              t = type[c + 1];
              if (t === FLUID) (s += p[c + 1]), n++;
              else if (t === OUTLET) n++;
            }
            if (j > 0) {
              t = type[c - sy];
              if (t === FLUID) (s += p[c - sy]), n++;
              else if (t === OUTLET) n++;
            }
            if (j < ny - 1) {
              t = type[c + sy];
              if (t === FLUID) (s += p[c + sy]), n++;
              else if (t === OUTLET) n++;
            }
            if (k > 0) {
              t = type[c - sz];
              if (t === FLUID) (s += p[c - sz]), n++;
              else if (t === OUTLET) n++;
            }
            if (k < nz - 1) {
              t = type[c + sz];
              if (t === FLUID) (s += p[c + sz]), n++;
              else if (t === OUTLET) n++;
            }
            if (n === 0) continue;
            const pn = (div[c] + s) / n;
            p[c] += omega * (pn - p[c]);
          }
        }
      }
    }
    // subtract gradient
    const inv = 0.5 / h;
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const c = i + sy * j + sz * k;
          const tc = type[c];
          if (tc !== FLUID && tc !== OUTLET) continue;
          const pc = p[c];
          const pR = i < nx - 1 ? this._pn(c + 1, pc) : pc;
          const pL = i > 0 ? this._pn(c - 1, pc) : pc;
          const pU = j < ny - 1 ? this._pn(c + sy, pc) : pc;
          const pD = j > 0 ? this._pn(c - sy, pc) : pc;
          const pF = k < nz - 1 ? this._pn(c + sz, pc) : pc;
          const pB = k > 0 ? this._pn(c - sz, pc) : pc;
          u[c] -= inv * (pR - pL);
          v[c] -= inv * (pU - pD);
          w[c] -= inv * (pF - pB);
        }
      }
    }
  }

  _pn(c, pc) {
    const t = this.type[c];
    if (t === FLUID) return this.p[c];
    if (t === OUTLET) return 0;
    return pc;
  }

  maxSpeed() {
    let m = 0;
    for (let c = 0; c < this.N; c++) {
      const s = this.u[c] ** 2 + this.v[c] ** 2 + this.w[c] ** 2;
      if (s > m) m = s;
    }
    return Math.sqrt(m);
  }
}
