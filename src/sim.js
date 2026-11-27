import { Fluid, FLUID, SOLID, INLET, OUTLET } from './fluid.js';
import { makePerson } from './people.js';
import * as chem from './chem.js';
import { ambientVents } from './envs/common.js';
import * as Q from './quips.js';

export const MAXP = 40000;
const PER_FART = 13800;
export const DT = 1 / 40;
export const ESCAPE_LIFE = 3.5; // s a particle stays visible outside
const ZONE_R = 0.16; // breathing-zone radius (m)
const G = 9.81;

function gauss() {
  return (Math.random() + Math.random() + Math.random() - 1.5) * 2;
}

export class Simulation {
  /**
   * params: { people, culprit, toggles, potency, volume, density, delivery, underwear, airDir, airSpeed, gust }
   * hooks: { log(text, kind), sound(name, opts), onRebuild(), onReport(report) }
   */
  constructor(env, params, hooks) {
    this.env = env;
    this.params = params;
    this.hooks = hooks;
    const h = env.h;
    const nx = Math.round(env.size[0] / h),
      ny = Math.round(env.size[1] / h),
      nz = Math.round(env.size[2] / h);
    this.size = [nx * h, ny * h, nz * h];
    this.fluid = new Fluid(nx, ny, nz, h);
    this.fluid.iterations = nx * ny * nz > 35000 ? 22 : 32;
    this.cellVolMl = h * h * h * 1e6;
    this.pressure = env.pressure || chem.P_SEA;
    this.envState = env.initState ? env.initState() : {};
    this.toggles = { ...params.toggles };
    this.people = env.slots.slice(0, params.people).map((s, i) => makePerson(s, i));
    this.stats = this.people.map(() => ({
      ou: 0, ouRaw: 0, phi: 0, perceived: 0, adapt: 0, peak: 0, peakPerceived: 0,
      firstDetect: null, inhaledMl: 0, h2sMolecules: 0, level: 0, maxLevel: 0, lastQuip: -99, history: [],
    }));

    const N = this.fluid.N;
    this.phiV = new Float32Array(N);
    this.buoy = new Float32Array(N);
    this.odorG = new Float32Array(N);
    this.outletGroup = new Int16Array(N);

    this.px = new Float32Array(MAXP);
    this.py = new Float32Array(MAXP);
    this.pz = new Float32Array(MAXP);
    this.pv = new Float32Array(MAXP); // mL of flatus each particle represents
    this.pod = new Float32Array(MAXP); // odour load (OU·mL)
    this.pdr = new Float32Array(MAXP); // buoyancy load (mL × Δρ/ρ)
    this.page = new Float32Array(MAXP);
    this.alive = new Uint8Array(MAXP);
    this.pown = new Uint8Array(MAXP); // whose fart this particle belongs to
    this.phl = new Float32Array(MAXP); // odour half-life (s)
    // escaped particles (alive === 2) drift outside the domain on their own velocity
    this.pvx = new Float32Array(MAXP);
    this.pvy = new Float32Array(MAXP);
    this.pvz = new Float32Array(MAXP);
    this.pesc = new Float32Array(MAXP);
    this.escapedMl = 0;
    this.decayedMl = 0;
    this.pCount = 0; // high-water mark
    this.freeList = [];

    this.t = 0;
    this.farts = [];
    this.eddies = [];
    this.timedForces = [];
    this.emittedMl = 0;
    this.removedMl = 0;
    this.filteredOu = 0;
    this.lastHist = -1;
    this.reported = false;
    this.quietSince = null;
    this.firstAnyDetect = null;

    this.rebuildEnv(true);
    // let the air settle (vents, body plumes) before anyone does anything
    for (let i = 0; i < 70; i++) this.fluid.step(DT);
  }

  log(text, kind = 'info') {
    this.hooks.log?.(text, kind, this.t);
  }
  sound(name, opts) {
    this.hooks.sound?.(name, opts);
  }

  setToggle(id, value) {
    this.toggles[id] = value;
    this.rebuildEnv();
  }

  addTimedForce(box, acc, duration) {
    this.timedForces.push({ box, acc, until: this.t + duration });
  }

  // ---------------------------------------------------------------- geometry
  idxRange(min, max, n) {
    const h = this.fluid.h;
    let i0 = Math.ceil(min / h - 0.5),
      i1 = Math.floor(max / h - 0.5);
    if (i1 < i0) i0 = i1 = Math.round((min + max) / 2 / h - 0.5);
    return [Math.max(0, i0), Math.min(n - 1, i1)];
  }

  rebuildEnv(initial = false) {
    const F = this.fluid;
    const { nx, ny, nz, h, N, type } = F;
    const cfg = this.env.build(this.toggles, this.envState);
    const P = this.params;
    const vents = [...(cfg.vents || []), ...ambientVents(this.size, P.airDir, P.airSpeed)];
    this.gustBoost = cfg.gustBoost || 0;

    type.fill(FLUID);
    F.porous.fill(0);
    F.person.fill(-1);
    F.sx.fill(0);
    F.sy.fill(0);
    F.sz.fill(0);
    this.outletGroup.fill(-1);

    const fillBox = (b, fn) => {
      const [i0, i1] = this.idxRange(b.min[0], b.max[0], nx);
      const [j0, j1] = this.idxRange(b.min[1], b.max[1], ny);
      const [k0, k1] = this.idxRange(b.min[2], b.max[2], nz);
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(i + nx * (j + ny * k));
    };
    for (const s of cfg.solids || []) {
      fillBox(s, (c) => {
        type[c] = SOLID;
        F.porous[c] = s.porous === true ? 0.02 : s.porous || 0;
      });
    }
    if (cfg.solidFn) {
      for (let k = 0; k < nz; k++)
        for (let j = 0; j < ny; j++)
          for (let i = 0; i < nx; i++) {
            if (cfg.solidFn((i + 0.5) * h, (j + 0.5) * h, (k + 0.5) * h)) type[i + nx * (j + ny * k)] = SOLID;
          }
    }
    this.people.forEach((p, pi) => {
      for (const b of p.boxes)
        fillBox(b, (c) => {
          type[c] = SOLID;
          F.porous[c] = 0;
          F.person[c] = pi;
        });
    });

    // vents
    this.groups = [];
    const groupIdx = {};
    const dims = [nx, ny, nz];
    for (const v of vents) {
      if (!(v.group in groupIdx)) {
        groupIdx[v.group] = this.groups.length;
        this.groups.push({ name: v.group, kind: v.kind, cells: [], recircTo: v.recircTo, recircFrac: v.recircFrac ?? 1, filter: v.filter || 0, escape: v.escape });
      }
      const gi = groupIdx[v.group];
      const ax = { x: 0, y: 1, z: 2 }[v.face[1]];
      const sign = v.face[0] === '+' ? 1 : -1;
      const others = [0, 1, 2].filter((a) => a !== ax);
      const ra = this.idxRange(v.rect[0][0], v.rect[0][1], dims[others[0]]);
      const rb = this.idxRange(v.rect[1][0], v.rect[1][1], dims[others[1]]);
      const co = [0, 0, 0];
      for (let a = ra[0]; a <= ra[1]; a++) {
        for (let b = rb[0]; b <= rb[1]; b++) {
          for (let d = 0; d < (v.depth || 10); d++) {
            co[ax] = sign > 0 ? dims[ax] - 1 - d : d;
            co[others[0]] = a;
            co[others[1]] = b;
            if (co[ax] < 0 || co[ax] >= dims[ax]) break;
            const c = co[0] + nx * (co[1] + ny * co[2]);
            const t = type[c];
            if (t === SOLID) continue;
            if (t !== FLUID && !(v.override && (t === OUTLET || t === INLET))) break;
            if (v.kind === 'inlet' || v.matchFlux) {
              type[c] = INLET;
              const vel = v.vel || [0, 0, 0]; // matched exhausts get their speed below
              F.inU[c] = vel[0];
              F.inV[c] = vel[1];
              F.inW[c] = vel[2];
              if (v.kind === 'outlet') this.outletGroup[c] = gi; // forced exhaust: still a gas sink
            } else {
              type[c] = OUTLET;
              this.outletGroup[c] = gi;
            }
            this.groups[gi].cells.push(c);
            break;
          }
        }
      }
    }
    for (const g of this.groups) if (g.recircTo) g.target = this.groups[groupIdx[g.recircTo]];
    // Mass-balanced exhausts: push out exactly what the paired inlet pushes in
    for (const v of vents) {
      if (!v.matchFlux) continue;
      const src = this.groups[groupIdx[v.matchFlux]];
      const dst = this.groups[groupIdx[v.group]];
      if (!src || !dst || !dst.cells.length) continue;
      const ax = { x: 0, y: 1, z: 2 }[v.face[1]];
      const out = v.face[0] === '+' ? 1 : -1;
      let q = 0;
      for (const c of src.cells) q += Math.abs([F.inU[c], F.inV[c], F.inW[c]][ax]);
      const sp = (q / dst.cells.length) * out;
      for (const c of dst.cells) {
        F.inU[c] = ax === 0 ? sp : 0;
        F.inV[c] = ax === 1 ? sp : 0;
        F.inW[c] = ax === 2 ? sp : 0;
      }
    }

    // human thermal plumes: bodies are ~100 W heaters; air next to them rises at ~0.1–0.25 m/s
    const sy = nx,
      sz = nx * ny;
    for (let c = 0; c < N; c++) {
      if (F.person[c] < 0 || this.people[F.person[c]].isDog) continue;
      for (const o of [1, -1, sy, -sy, sz, -sz]) {
        const n = c + o;
        if (n >= 0 && n < N && type[n] === FLUID) F.sy[n] += 0.045;
      }
    }
    // fans etc
    for (const f of cfg.forces || []) {
      const [cx, cz, r] = f.cyl;
      for (let k = 0; k < nz; k++)
        for (let j = 0; j < ny; j++)
          for (let i = 0; i < nx; i++) {
            const x = (i + 0.5) * h, y = (j + 0.5) * h, z = (k + 0.5) * h;
            const dx = x - cx, dz = z - cz;
            const d = Math.hypot(dx, dz);
            if (d > r || y < f.y[0] || y > f.y[1]) continue;
            const c = i + nx * (j + ny * k);
            F.sx[c] += f.acc[0] + (f.swirl ? (-dz / (d + 1e-3)) * f.swirl : 0);
            F.sy[c] += f.acc[1];
            F.sz[c] += f.acc[2] + (f.swirl ? (dx / (d + 1e-3)) * f.swirl : 0);
          }
    }
    F.enforce();
    this.computeZones();
    if (!initial) this.hooks.onRebuild?.();
  }

  computeZones() {
    const F = this.fluid;
    const V = (4 / 3) * Math.PI * ZONE_R ** 3 * 1e6;
    this.zoneVol = this.people.map((p) => {
      const n = this.noseCenter(p);
      let tot = 0, ok = 0;
      for (let a = -4; a <= 4; a++)
        for (let b = -4; b <= 4; b++)
          for (let c = -4; c <= 4; c++) {
            const x = (a / 4) * ZONE_R, y = (b / 4) * ZONE_R, z = (c / 4) * ZONE_R;
            if (x * x + y * y + z * z > ZONE_R * ZONE_R) continue;
            tot++;
            const X = n[0] + x, Y = n[1] + y, Z = n[2] + z;
            if (X < 0 || Y < 0 || Z < 0 || X > this.size[0] || Y > this.size[1] || Z > this.size[2]) continue;
            if (F.type[F.cellOf(X, Y, Z)] !== SOLID) ok++;
          }
      return V * Math.max(0.25, ok / tot);
    });
  }

  noseCenter(p) {
    return p.nose;
  }

  findFluidNear(pos) {
    const F = this.fluid;
    const c0 = F.cellOf(...pos);
    if (F.type[c0] === FLUID) return pos;
    const h = F.h;
    let best = null, bd = Infinity;
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++)
        for (let c = -3; c <= 3; c++) {
          const p = [pos[0] + a * h, pos[1] + b * h, pos[2] + c * h];
          if (p.some((v, i) => v < 0 || v > this.size[i])) continue;
          const cc = F.cellOf(...p);
          if (F.type[cc] !== FLUID) continue;
          const d = a * a + b * b + c * c;
          if (d < bd) (bd = d), (best = p);
        }
    return best || pos;
  }

  // ---------------------------------------------------------------- farts
  fart(culpritIdx = this.params.culprit, delay = 1.0) {
    const P = this.params;
    const p = this.people[culpritIdx];
    if (!p) return;
    const del = chem.DELIVERIES[P.delivery];
    const uw = chem.UNDERWEAR[P.underwear];
    const volMl = P.volume * (chem.P_SEA / this.pressure) * (p.isDog ? 0.6 : 1);
    const onTime = del.pulses > 1 ? del.duration * 0.5 : del.duration;
    const Q = (volMl * 1e-6) / onTime; // m3/s
    const vExit = (Q / (del.area * 1e-4)) * uw.velocity;
    const h = this.fluid.h;
    const vEff = Math.min(3, Math.sqrt((Q * vExit) / (h * h)) * 1.4);
    const rhoAir = chem.airDensity();
    const drel = (rhoAir - P.density) / rhoAir;
    const ouPure = chem.pureOdorUnits(P.potency) * uw.odor * (p.isDog ? 1.6 : 1);
    const src = this.findFluidNear(p.butt);
    const f = {
      t0: this.t + delay, duration: del.duration, pulses: del.pulses, onTime,
      volMl, n: PER_FART, emitted: 0, acc: 0,
      src, dir: p.dir, vEff, vExit, spread: uw.spread, ouPure, drel,
      culprit: culpritIdx, started: false, h2s: P.potency, halfLife: chem.odorHalfLife(P.potency),
    };
    this.farts.push(f);
    this.reported = false;
    this.quietSince = null;
    return f;
  }

  emitting(f, t) {
    if (t < f.t0 || t > f.t0 + f.duration) return false;
    if (f.pulses <= 1) return true;
    return Math.floor(((t - f.t0) / f.duration) * f.pulses * 2) % 2 === 0;
  }

  spawn(f, count) {
    const pvEach = f.volMl / f.n;
    for (let n = 0; n < count; n++) {
      let i;
      if (this.freeList.length) i = this.freeList.pop();
      else if (this.pCount < MAXP) i = this.pCount++;
      else return;
      const r = 0.012 + f.spread;
      let ox, oy, oz;
      do {
        ox = Math.random() * 2 - 1;
        oy = Math.random() * 2 - 1;
        oz = Math.random() * 2 - 1;
      } while (ox * ox + oy * oy + oz * oz > 1);
      const along = Math.random() * 0.03;
      this.px[i] = f.src[0] + f.dir[0] * along + ox * r;
      this.py[i] = f.src[1] + f.dir[1] * along + oy * r;
      this.pz[i] = f.src[2] + f.dir[2] * along + oz * r;
      this.pv[i] = pvEach;
      this.pod[i] = pvEach * f.ouPure;
      this.pdr[i] = pvEach * f.drel;
      this.page[i] = 0;
      this.alive[i] = 1;
      this.pown[i] = f.culprit;
      this.phl[i] = f.halfLife;
    }
    this.emittedMl += pvEach * count;
  }

  // ---------------------------------------------------------------- step
  step() {
    const dt = DT;
    const F = this.fluid;
    const { N, h, type, nx, ny, nz } = F;
    this.t += dt;
    const t = this.t;
    this.env.events?.(this, t);

    // --- deposit particles onto grid (buoyancy + odour fields)
    this.phiV.fill(0);
    this.buoy.fill(0);
    this.odorG.fill(0);
    const { px, py, pz, alive } = this;
    for (let i = 0; i < this.pCount; i++) {
      if (alive[i] !== 1) continue;
      const c = F.cellOf(px[i], py[i], pz[i]);
      this.phiV[c] += this.pv[i];
      this.buoy[c] += this.pdr[i];
      this.odorG[c] += this.pod[i];
    }
    const inv = 1 / this.cellVolMl;
    F.fx.fill(0);
    F.fz.fill(0);
    for (let c = 0; c < N; c++) {
      let a = G * this.buoy[c] * inv;
      if (a > 4) a = 4;
      else if (a < -4) a = -4;
      F.fy[c] = a;
      this.odorG[c] *= inv;
    }

    // --- fart jets
    for (const f of this.farts) {
      if (!this.emitting(f, t)) continue;
      if (!f.started) {
        f.started = true;
        const p = this.people[f.culprit];
        this.log(`💨 ${p.name} releases ${f.volMl.toFixed(0)} mL at ${f.vExit.toFixed(1)} m/s.`, 'fart');
        this.log(Q.release(p.name, p.isDog), 'quip');
        this.sound('fart', { delivery: this.params.delivery, volume: f.volMl, duration: f.duration, pulses: f.pulses });
      }
      for (let s = 0; s < 3; s++) {
        const x = f.src[0] + f.dir[0] * h * s * 0.7;
        const y = f.src[1] + f.dir[1] * h * s * 0.7;
        const z = f.src[2] + f.dir[2] * h * s * 0.7;
        const c = F.cellOf(x, y, z);
        if (type[c] !== FLUID) continue;
        const k = 0.5 / (1 + s);
        F.u[c] += (f.dir[0] * f.vEff - F.u[c]) * k;
        F.v[c] += (f.dir[1] * f.vEff - F.v[c]) * k;
        F.w[c] += (f.dir[2] * f.vEff - F.w[c]) * k;
      }
    }

    // --- gusts: random eddies
    const gust = this.params.gust + this.gustBoost;
    if (gust > 0) {
      const rate = gust * 14;
      let n = rate * dt;
      while (n > 0) {
        if (Math.random() < Math.min(1, n)) {
          const amp = (0.6 + this.params.airSpeed * 0.8) * gust * 3;
          const d = [gauss(), gauss() * 0.6, gauss()];
          this.eddies.push({
            i: (Math.random() * nx) | 0, j: (Math.random() * ny) | 0, k: (Math.random() * nz) | 0,
            a: d.map((x) => x * amp), until: t + 0.3 + Math.random() * 0.6,
          });
        }
        n -= 1;
      }
    }
    this.eddies = this.eddies.filter((e) => e.until > t);
    for (const e of this.eddies) {
      for (let dk = -2; dk <= 2; dk++)
        for (let dj = -2; dj <= 2; dj++)
          for (let di = -2; di <= 2; di++) {
            const i = e.i + di, j = e.j + dj, k = e.k + dk;
            if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
            const c = i + nx * (j + ny * k);
            const w = 1 / (1 + di * di + dj * dj + dk * dk);
            F.fx[c] += e.a[0] * w;
            F.fy[c] += e.a[1] * w;
            F.fz[c] += e.a[2] * w;
          }
    }
    this.timedForces = this.timedForces.filter((f) => f.until > t);
    for (const tf of this.timedForces) {
      const [i0, i1] = this.idxRange(tf.box.min[0], tf.box.max[0], nx);
      const [j0, j1] = this.idxRange(tf.box.min[1], tf.box.max[1], ny);
      const [k0, k1] = this.idxRange(tf.box.min[2], tf.box.max[2], nz);
      for (let k = k0; k <= k1; k++)
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const c = i + nx * (j + ny * k);
            F.fx[c] += tf.acc[0];
            F.fy[c] += tf.acc[1];
            F.fz[c] += tf.acc[2];
          }
    }

    // --- air
    F.step(dt);

    // --- emit
    for (const f of this.farts) {
      if (!this.emitting(f, t)) continue;
      f.acc += (f.n * dt) / f.onTime;
      const k = Math.min(Math.floor(f.acc), f.n - f.emitted);
      if (k > 0) {
        this.spawn(f, k);
        f.emitted += k;
        f.acc -= k;
      }
    }

    // --- move gas
    this.advectParticles(dt, gust);

    // --- noses
    this.sense(dt);
  }

  advectParticles(dt, gust) {
    const F = this.fluid;
    const { h, type, porous, u, v, w } = F;
    const { px, py, pz, alive, page } = this;
    const Lx = this.size[0] - 1e-4, Ly = this.size[1] - 1e-4, Lz = this.size[2] - 1e-4;
    // molecular (1.7e-5) + room-scale turbulent diffusivity
    const Dbase = 1.7e-5 + 1.2e-3 + gust * 0.006;
    const hard = (c) => type[c] === SOLID && porous[c] === 0;
    const blocked = (c) => type[c] === SOLID && !(porous[c] > 0 && Math.random() < porous[c]);
    for (let i = 0; i < this.pCount; i++) {
      if (!alive[i]) continue;
      if (alive[i] === 2) {
        // outside: carried off by the wind, fading as it dilutes into the atmosphere
        this.pesc[i] += dt;
        const s2 = Math.sqrt(2 * 0.01 * dt);
        px[i] += this.pvx[i] * dt + s2 * gauss();
        py[i] += this.pvy[i] * dt + s2 * gauss();
        pz[i] += this.pvz[i] * dt + s2 * gauss();
        if (this.pesc[i] > ESCAPE_LIFE) this.kill(i);
        continue;
      }
      page[i] += dt;
      // odour decay: sulfur compounds adsorb onto fabric/skin and oxidise
      this.pod[i] *= Math.exp((-Math.LN2 * dt) / this.phl[i]);
      if (page[i] > this.phl[i] * 6) {
        this.decayedMl += this.pv[i];
        this.kill(i);
        continue;
      }
      let x = px[i], y = py[i], z = pz[i];
      const u0 = F.sample(u, x, y, z), v0 = F.sample(v, x, y, z), w0 = F.sample(w, x, y, z);
      const sp = Math.sqrt(u0 * u0 + v0 * v0 + w0 * w0);
      const sub = Math.min(6, 1 + Math.floor((sp * dt) / (0.45 * h)));
      const sdt = dt / sub;
      const D = Dbase + 0.12 * h * sp;
      const sig = Math.sqrt(2 * D * sdt);
      for (let s = 0; s < sub; s++) {
        const a = F.sample(u, x, y, z), b = F.sample(v, x, y, z), c = F.sample(w, x, y, z);
        const mx = x + 0.5 * sdt * a, my = y + 0.5 * sdt * b, mz = z + 0.5 * sdt * c;
        let nxp = x + sdt * F.sample(u, mx, my, mz) + sig * gauss();
        let nyp = y + sdt * F.sample(v, mx, my, mz) + sig * gauss();
        let nzp = z + sdt * F.sample(w, mx, my, mz) + sig * gauss();
        if (nxp < 1e-4) nxp = 1e-4; else if (nxp > Lx) nxp = Lx;
        if (nyp < 1e-4) nyp = 1e-4; else if (nyp > Ly) nyp = Ly;
        if (nzp < 1e-4) nzp = 1e-4; else if (nzp > Lz) nzp = Lz;
        const cur = F.cellOf(x, y, z);
        const inSolid = type[cur] === SOLID;
        // inside porous foam: wander freely through foam/air, but not into people or walls
        const bl = inSolid && porous[cur] > 0 ? hard : blocked;
        if (inSolid && porous[cur] === 0) {
          x = nxp; y = nyp; z = nzp; // stranded by a geometry change: let it escape
        } else {
          if (!bl(F.cellOf(nxp, y, z))) x = nxp;
          if (!bl(F.cellOf(x, nyp, z))) y = nyp;
          if (!bl(F.cellOf(x, y, nzp))) z = nzp;
        }
      }
      px[i] = x; py[i] = y; pz[i] = z;
      const c = F.cellOf(x, y, z);
      if (this.outletGroup[c] >= 0) {
        const g = this.groups[this.outletGroup[c]];
        if (g && g.target && g.target.cells.length && Math.random() < g.recircFrac) {
          // sucked into the HVAC and blown back out of the vents
          const tc = g.target.cells[(Math.random() * g.target.cells.length) | 0];
          const ti = tc % F.nx, tj = ((tc / F.nx) | 0) % F.ny, tk = (tc / (F.nx * F.ny)) | 0;
          px[i] = (ti + Math.random()) * h;
          py[i] = (tj + Math.random()) * h;
          pz[i] = (tk + Math.random()) * h;
          if (g.filter > 0) {
            this.filteredOu += this.pod[i] * g.filter;
            this.pod[i] *= 1 - g.filter;
          }
        } else if (g && g.escape) {
          // out through the window / door: it keeps going outside
          alive[i] = 2;
          this.pesc[i] = 0;
          const e = g.escape;
          this.pvx[i] = e[0] * (0.7 + Math.random() * 0.6);
          this.pvy[i] = e[1] + (Math.random() - 0.5) * 0.2;
          this.pvz[i] = e[2] * (0.7 + Math.random() * 0.6);
          this.removedMl += this.pv[i];
          this.escapedMl += this.pv[i];
        } else {
          this.removedMl += this.pv[i];
          this.kill(i);
        }
      }
    }
  }

  kill(i) {
    this.alive[i] = 0;
    this.freeList.push(i);
    this.py[i] = -1000;
  }

  sense(dt) {
    const P = this.people;
    const np = P.length;
    const sumOd = new Float64Array(np), sumV = new Float64Array(np);
    const R2 = ZONE_R * ZONE_R;
    const nose = P.map((p) => this.noseCenter(p));
    const { px, py, pz, alive } = this;
    for (let i = 0; i < this.pCount; i++) {
      if (alive[i] !== 1) continue;
      const x = px[i], y = py[i], z = pz[i];
      for (let k = 0; k < np; k++) {
        const n = nose[k];
        const dx = x - n[0], dy = y - n[1], dz = z - n[2];
        if (dx * dx + dy * dy + dz * dz < R2) {
          sumOd[k] += this.pod[i];
          sumV[k] += this.pv[i];
        }
      }
    }
    const t = this.t;
    const recordHist = t - this.lastHist >= 0.2;
    if (recordHist) this.lastHist = t;
    let anyAbove = false;
    for (let k = 0; k < np; k++) {
      const s = this.stats[k];
      const ouRaw = sumOd[k] / this.zoneVol[k];
      const phi = sumV[k] / this.zoneVol[k];
      const a = 1 - Math.exp(-dt / 0.5);
      s.ouRaw = ouRaw;
      s.ou += (ouRaw - s.ou) * a;
      s.phi += (phi - s.phi) * a;
      // olfactory fatigue ("nose blindness")
      const target = Math.min(0.85, 0.22 * Math.log10(1 + s.ou));
      s.adapt += ((target - s.adapt) * dt) / (target > s.adapt ? 40 : 90);
      s.perceived = s.ou * (1 - s.adapt);
      s.peak = Math.max(s.peak, s.ou);
      s.peakPerceived = Math.max(s.peakPerceived, s.perceived);
      s.inhaledMl += s.phi * chem.BREATH_ML_PER_S * dt * (P[k].isDog ? 0.6 : 1);
      s.h2sMolecules = chem.h2sMolecules(s.inhaledMl, this.params.potency);
      if (s.ou > 0.7) anyAbove = true;
      if (recordHist) {
        s.history.push(t, s.ou);
      }
      const isCulprit = this.farts.some((f) => f.culprit === k);
      // the dealer finds it less disgusting (self-odour bias)
      const felt = isCulprit ? s.perceived * 0.5 : s.perceived;
      const lvl = chem.levelOf(felt);
      if (lvl >= 1 && s.firstDetect === null) {
        s.firstDetect = t;
        if (this.firstAnyDetect === null) this.firstAnyDetect = t;
        this.log(`👃 ${P[k].name} detects it at ${s.ou.toFixed(1)} OU.`, 'detect');
      }
      if (lvl > s.maxLevel) {
        s.maxLevel = lvl;
        if (t - s.lastQuip > 2.5) {
          s.lastQuip = t;
          this.log(Q.reaction(lvl, P[k].name, { isCulprit, isDog: P[k].isDog }), 'quip');
        }
      }
      s.level = chem.levelOf(s.perceived);
    }

    // --- end of incident?
    const lastEnd = this.farts.reduce((m, f) => Math.max(m, f.t0 + f.duration), 0);
    if (this.farts.length && t > lastEnd + 3 && !this.reported) {
      if (!anyAbove) {
        if (this.quietSince === null) this.quietSince = t;
        // if nobody has noticed yet, give it a full minute before calling it a perfect crime
        const patience = this.firstAnyDetect === null ? Math.max(8, lastEnd + 60 - t) : 8;
        if (t - this.quietSince > patience) this.finish('cleared');
      } else this.quietSince = null;
      if (t > lastEnd + 120) this.finish('timeout');
    }
  }

  gasRemainingMl() {
    let s = 0;
    for (let i = 0; i < this.pCount; i++) if (this.alive[i] === 1) s += this.pv[i];
    return s;
  }

  finish(reason) {
    this.reported = true;
    const P = this.people;
    const culprits = new Set(this.farts.map((f) => f.culprit));
    // Blame model: earliest to notice + suspicious calm + being a dog
    const t0 = this.firstAnyDetect ?? 0;
    const scores = P.map((p, k) => {
      const s = this.stats[k];
      let sc = 0.6;
      if (s.firstDetect !== null) sc += 2.2 * Math.exp(-(s.firstDetect - t0) / 3); // smelt it → dealt it
      const avgLvl = this.stats.reduce((a, b) => a + b.maxLevel, 0) / P.length;
      if (s.maxLevel < avgLvl) sc += 0.9; // suspiciously calm
      if (p.isDog) sc += 2.5; // the classic scapegoat
      if (p.name.startsWith('You')) sc += 0.3;
      return sc;
    });
    const tot = scores.reduce((a, b) => a + b, 0);
    const blame = scores.map((s) => s / tot);
    let culpritBlame = 0;
    culprits.forEach((c) => (culpritBlame += blame[c]));
    const peak = Math.max(...this.stats.map((s) => s.peak));
    this.hooks.onReport?.({
      reason,
      t: this.t,
      people: P.map((p, k) => ({ name: p.name, isCulprit: culprits.has(k), ...this.stats[k], blame: blame[k] })),
      deniability: 1 - culpritBlame,
      peak,
      verdict: Q.verdict(peak),
      removedPct: this.emittedMl ? this.removedMl / this.emittedMl : 0,
      emittedMl: this.emittedMl,
    });
  }
}
