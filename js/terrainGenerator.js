// @ts-check

/**
 * Deterministic world-space lunar mare terrain generator.
 *
 * The generator is a pure height/colour function: it never mutates a mesh,
 * heightmap or collider. Every feature is evaluated in world coordinates, so
 * streamed chunks agree exactly along their shared edges.
 *
 * Structure:
 *   1. flat mare datum (no rolling hills)
 *   2. long, low, asymmetric wrinkle ridges from stretched directional noise
 *   3. a power-law crater field with flat floors, steep walls, raised rims
 *      and subtle radial ejecta
 *   4. five octaves of cm-to-metre fractal micro-roughness
 */

const CELL_SIZE = 12; // metres
const CRATER_R_MIN = 0.16;
const CRATER_R_MAX = 7.5;
const CRATER_ALPHA = 1.45;
const CRATERS_PER_CELL = 2;
const MAX_CRATER_CACHE = 4096;

/** @param {number} value @param {number} low @param {number} high */
function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/** @param {number} edge0 @param {number} edge1 @param {number} x */
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-12, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** @param {number} seed @param {number} x @param {number} z @param {number} salt */
function randAt(seed, x, z, salt = 0) {
  let h = (seed
    ^ Math.imul(x | 0, 0x9e3779b1)
    ^ Math.imul(z | 0, 0x85ebca77)
    ^ Math.imul(salt | 0, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth lattice value noise in [-1, 1]. */
function valueNoise(seed, x, z, salt) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = randAt(seed, ix + salt * 17, iz + salt * 29) * 2 - 1;
  const b = randAt(seed, ix + 1 + salt * 17, iz + salt * 29) * 2 - 1;
  const c = randAt(seed, ix + salt * 17, iz + 1 + salt * 29) * 2 - 1;
  const d = randAt(seed, ix + 1 + salt * 17, iz + 1 + salt * 29) * 2 - 1;
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/**
 * @typedef {{
 *   x: number,
 *   z: number,
 *   radius: number,
 *   depth: number,
 *   floorRatio: number,
 *   rimHeight: number,
 *   ejectaHeight: number,
 * }} Crater
 *
 * @typedef {{
 *   cx: number,
 *   cz: number,
 *   longScale: number,
 *   shortScale: number,
 *   warpScale: number,
 *   warpAmplitude: number,
 *   threshold: number,
 *   highWidth: number,
 *   lowWidth: number,
 *   amplitude: number,
 *   salt: number,
 * }} RidgeSystem
 *
 * @typedef {{
 *   height: number,
 *   micro: number,
 *   ridge: number,
 *   rim: number,
 *   floor: number,
 *   ejecta: number,
 * }} TerrainSample
 */

export class TerrainGenerator {
  /** @param {{ seed?: number }} [options] */
  constructor({ seed = 1 } = {}) {
    this.seed = (seed >>> 0) || 1;
    /** @type {RidgeSystem[]} */
    this.ridgeSystems = this._buildRidgeSystems();
    /** @type {Map<string, Crater[]>} */
    this.craterCache = new Map();
  }

  /**
   * Re-seed the generator for a new deterministic terrain.
   * @param {number} seed
   */
  setSeed(seed) {
    this.seed = (seed >>> 0) || 1;
    this.ridgeSystems = this._buildRidgeSystems();
    this.craterCache.clear();
  }

  /** @returns {RidgeSystem[]} */
  _buildRidgeSystems() {
    const systems = [];
    for (let i = 0; i < 2; i++) {
      const angle = randAt(this.seed, i, 101, 17) * Math.PI;
      const longScale = 230 + randAt(this.seed, i, 102, 19) * 180;
      const shortScale = 34 + randAt(this.seed, i, 103, 23) * 29;
      const amplitude = 0.42 + randAt(this.seed, i, 104, 29) * 0.38;
      systems.push({
        cx: Math.cos(angle),
        cz: Math.sin(angle),
        longScale,
        shortScale,
        warpScale: longScale * (0.45 + randAt(this.seed, i, 105, 31) * 0.30),
        warpAmplitude: shortScale * (0.35 + randAt(this.seed, i, 106, 37) * 0.25),
        threshold: 0.055 + randAt(this.seed, i, 107, 41) * 0.075,
        highWidth: 0.075 + randAt(this.seed, i, 108, 43) * 0.035,
        lowWidth: 0.030 + randAt(this.seed, i, 109, 47) * 0.018,
        amplitude,
        salt: 300 + i * 67,
      });
    }
    return systems;
  }

  /** @param {RidgeSystem} system @param {number} x @param {number} z */
  _ridgeSample(system, x, z) {
    const u = x * system.cx + z * system.cz;
    const v = -x * system.cz + z * system.cx;
    const warp = system.warpAmplitude * valueNoise(
      this.seed, u / system.warpScale, 0, system.salt + 3,
    );
    const n = valueNoise(
      this.seed,
      u / system.longScale,
      (v + warp) / system.shortScale,
      system.salt,
    );
    const d = n - system.threshold;
    const width = d >= 0 ? system.highWidth : system.lowWidth;
    const crest = Math.exp(-Math.abs(d) / Math.max(1e-5, width));
    return { height: system.amplitude * crest, crest };
  }

  /** @param {number} x @param {number} z */
  _microHeight(x, z) {
    // Five octaves spanning ~6.5 m down to ~10 cm; amplitudes fall by ~half
    // per octave so the mare stays flat at the vehicle scale.
    const octaves = [
      [6.4, 0.048, 1201],
      [2.15, 0.024, 1301],
      [0.77, 0.0115, 1401],
      [0.27, 0.0055, 1501],
      [0.094, 0.0024, 1601],
    ];
    let height = 0;
    for (const [scale, amplitude, salt] of octaves) {
      height += amplitude * valueNoise(this.seed, x / scale, z / scale, salt);
    }
    return height;
  }

  /** @param {number} ix @param {number} iz */
  _craterCell(ix, iz) {
    const key = `${ix},${iz}`;
    const cached = this.craterCache.get(key);
    if (cached) return cached;
    /** @type {Crater[]} */
    const craters = [];
    const base = Math.pow(CRATER_R_MIN / CRATER_R_MAX, CRATER_ALPHA);
    for (let i = 0; i < CRATERS_PER_CELL; i++) {
      const u = randAt(this.seed, ix * 2 + i, iz * 2 + 11, 211);
      const radius = CRATER_R_MIN * Math.pow(
        1 - u * (1 - base), -1 / CRATER_ALPHA,
      );
      const centerX = (ix + 0.10 + randAt(this.seed, ix * 2 + i, iz * 2 + 13, 223) * 0.80) * CELL_SIZE;
      const centerZ = (iz + 0.10 + randAt(this.seed, ix * 2 + i, iz * 2 + 17, 227) * 0.80) * CELL_SIZE;
      const depth = radius * (0.22 + randAt(this.seed, ix * 2 + i, iz * 2 + 19, 229) * 0.14);
      craters.push({
        x: centerX,
        z: centerZ,
        radius,
        depth,
        floorRatio: 0.58 + randAt(this.seed, ix * 2 + i, iz * 2 + 23, 233) * 0.10,
        rimHeight: depth * (0.14 + randAt(this.seed, ix * 2 + i, iz * 2 + 29, 239) * 0.08),
        ejectaHeight: depth * (0.025 + randAt(this.seed, ix * 2 + i, iz * 2 + 31, 241) * 0.020),
      });
    }
    this.craterCache.set(key, craters);
    if (this.craterCache.size > MAX_CRATER_CACHE) {
      // Map preserves insertion order; drop the oldest cells instead of
      // allowing an unbounded session cache.
      const oldest = this.craterCache.keys().next().value;
      if (oldest !== undefined) this.craterCache.delete(oldest);
    }
    return craters;
  }

  /** @param {number} x @param {number} z */
  _craterField(x, z) {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    let height = 0;
    let rim = 0;
    let floor = 0;
    let ejecta = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const craters = this._craterCell(cx + dx, cz + dz);
        for (const crater of craters) {
          const distance = Math.hypot(x - crater.x, z - crater.z);
          const u = distance / crater.radius;
          if (u > 2.35) continue;
          let contribution = 0;
          const floorEdge = crater.floorRatio;
          if (u <= floorEdge) {
            contribution = -crater.depth;
            floor = Math.max(floor, 1 - smoothstep(floorEdge * 0.68, floorEdge, u));
          } else if (u < 1) {
            const t = (u - floorEdge) / (1 - floorEdge);
            contribution = -crater.depth
              + (crater.depth + crater.rimHeight) * t * t * (3 - 2 * t);
            rim = Math.max(rim, smoothstep(0.80, 1, u));
          } else if (u <= 1.2) {
            contribution = crater.rimHeight * (1 - smoothstep(1, 1.2, u));
            rim = Math.max(rim, 1 - smoothstep(1.05, 1.20, u));
          } else {
            const blanket = smoothstep(1.2, 1.42, u) * (1 - smoothstep(1.75, 2.35, u));
            contribution = crater.ejectaHeight * blanket;
            ejecta = Math.max(ejecta, blanket);
          }
          height += contribution;
        }
      }
    }
    return { height, rim, floor, ejecta };
  }

  /**
   * Full deterministic terrain sample.
   * @param {number} x
   * @param {number} z
   * @returns {TerrainSample}
   */
  sample(x, z) {
    const micro = this._microHeight(x, z);
    let ridgeHeight = 0;
    let ridgeCrest = 0;
    for (const system of this.ridgeSystems) {
      const ridge = this._ridgeSample(system, x, z);
      ridgeHeight += ridge.height;
      ridgeCrest = Math.max(ridgeCrest, ridge.crest);
    }
    const crater = this._craterField(x, z);
    return {
      height: micro + ridgeHeight + crater.height,
      micro,
      ridge: ridgeCrest,
      rim: crater.rim,
      floor: crater.floor,
      ejecta: crater.ejecta,
    };
  }

  /** @param {number} x @param {number} z */
  heightAt(x, z) {
    return this.sample(x, z).height;
  }

  /**
   * Linear-light mare albedo. Fresh crater rims/ejecta are lighter; flat
   * crater floors are darker than the surrounding mare.
   * @param {number} x
   * @param {number} z
   * @param {number} [height]
   * @returns {[number, number, number]}
   */
  colorAt(x, z, height = this.heightAt(x, z)) {
    const sample = this.sample(x, z);
    const patch = valueNoise(this.seed, x / 46, z / 46, 1701) * 0.018
      + valueNoise(this.seed, x / 17, z / 17, 1707) * 0.007;
    let shade = 0.165 + patch + sample.micro * 0.055 + sample.ridge * 0.024;
    shade += sample.rim * 0.050 + sample.ejecta * 0.022;
    shade -= sample.floor * 0.028;
    shade += clamp(height * 0.008, -0.012, 0.020);
    shade = clamp(shade, 0.090, 0.360);
    return [shade * 1.025, shade, shade * 0.935];
  }
}
