// Rapier interaction groups (membership high 16 bits, filter low 16 bits).
// Terrain uses membership 0x0001; embedded rocks use 0x0002 so the vehicle's
// sealed mass tub can ignore them (the tire rays still contact them). Loose
// cavity stones use 0x0008 so the body shell touches them too.
const TERRAIN_COLLISION_GROUPS = (0x0001 << 16) | 0xFFFF;
const ROCK_COLLISION_GROUPS = (0x0002 << 16) | 0xFFFF;
// Loose cavity stones use their own membership bit so the vehicle shell can
// collide with them while the large embedded boulders keep their existing
// wheel-only interaction and cannot snag the flat underside of the tub.
const MOVABLE_ROCK_COLLISION_GROUPS = (0x0008 << 16) | 0xFFFF;

export function hashString(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function randAt(seed, a, b = 0) {
  let h = (seed ^ Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const HUGE_ROCK_CHANCE = 1 / 1000;
// All scattered rock radii are scaled together; the huge-rock chance and the
// relative size ratio stay unchanged. Normal boulders are now 0.17-0.44 m
// base radius, rare giants 1.3-2.3 m.
const ROCK_SIZE_SCALE = 0.60;
export function isHugeRock(seed, cx, cz, i) {
  return randAt(seed, cx * 131 + i, cz * 137 + 9) < HUGE_ROCK_CHANCE;
}
function rockBaseRadius(seed, cx, cz, i, huge) {
  const base = huge
    ? 2.2 + randAt(seed, cx * 59 + i, cz * 97 + 3) * 1.6
    : 0.28 + randAt(seed, cx * 59 + i, cz * 97 + 3) * 0.46;
  return base * ROCK_SIZE_SCALE;
}

function smooth(t) { return t * t * (3 - 2 * t); }
function smoothRange(value, low, high) { return smooth(Math.max(0, Math.min(1, (value - low) / (high - low)))); }
// Fixed suspension test course near the spawn point. It is defined in world
// coordinates and blended onto a flattened pad, so every terrain seed gets
// the same accessible platform and ramp.
function trackReliefAt(x, z) {
  const zWidth = 1 - smoothRange(Math.abs(z), 3.2, 4.0);
  if (zWidth <= 0) return 0;
  const rampUp = smoothRange(x, 4, 9);
  const rampDown = 1 - smoothRange(x, 35, 40);
  const platform = rampUp * rampDown;
  let h = 1.0 * platform;
  const lane = Math.tanh(z / 0.75);
  const insideZ = 1 - smoothRange(Math.abs(z), 2.7, 3.2);
  const washEnv = smoothRange(x, 10, 11) * (1 - smoothRange(x, 15, 16));
  h += Math.sin((x - 10) * Math.PI * 2 / 1.8) * 0.06 * washEnv * insideZ;
  const waveEnv = smoothRange(x, 16, 17) * (1 - smoothRange(x, 21, 22));
  h += Math.sin((x - 16) * Math.PI * 2 / 6.0) * 0.24 * waveEnv * insideZ;
  const splitEnv = smoothRange(x, 22, 23) * (1 - smoothRange(x, 27, 28));
  const leftWave = Math.sin((x - 22) * Math.PI * 2 / 4.0) * 0.20;
  const rightWave = Math.sin((x - 22) * Math.PI * 2 / 4.0 + Math.PI * 0.5) * 0.20;
  h += (0.5 * (1 - lane) * leftWave + 0.5 * (1 + lane) * rightWave) * splitEnv * insideZ;
  const altEnv = smoothRange(x, 28, 28.5) * (1 - smoothRange(x, 33, 33.5));
  const bumpL = Math.exp(-(((x - 29.3) / 0.45) ** 2)) * 0.22;
  const bumpR = Math.exp(-(((x - 31.8) / 0.45) ** 2)) * 0.22;
  h += (0.5 * (1 - lane) * bumpL + 0.5 * (1 + lane) * bumpR) * altEnv * insideZ;
  // Extended course: same platform idea, but a 2.8 m-high, 12 m ramp and
  // larger, fully independent left/right wheel waves.
  const extRamp = smoothRange(x, 44, 56) * (1 - smoothRange(x, 88, 100));
  let ext = 2.8 * extRamp;
  const extSinCosEnv = smoothRange(x, 58, 59) * (1 - smoothRange(x, 67, 68));
  const extLeft1 = Math.sin((x - 58) * Math.PI * 2 / 6.0) * 0.35;
  const extRight1 = Math.cos((x - 58) * Math.PI * 2 / 6.0) * 0.35;
  ext += (0.5 * (1 - lane) * extLeft1 + 0.5 * (1 + lane) * extRight1) * extSinCosEnv * insideZ;
  const extBigEnv = smoothRange(x, 68, 69) * (1 - smoothRange(x, 78, 79));
  const extLeft2 = Math.cos((x - 68) * Math.PI * 2 / 8.0) * 0.55;
  const extRight2 = Math.sin((x - 68) * Math.PI * 2 / 8.0) * 0.55;
  ext += (0.5 * (1 - lane) * extLeft2 + 0.5 * (1 + lane) * extRight2) * extBigEnv * insideZ;
  const extAltEnv = smoothRange(x, 79, 79.5) * (1 - smoothRange(x, 87, 87.5));
  const extBumpL = Math.exp(-(((x - 81.0) / 0.65) ** 2)) * 0.45;
  const extBumpR = Math.exp(-(((x - 84.5) / 0.65) ** 2)) * 0.45;
  ext += (0.5 * (1 - lane) * extBumpL + 0.5 * (1 + lane) * extBumpR) * extAltEnv * insideZ;
  h += ext;
  // Rock-filled cavity at the end of the course, 3.2 m deep: gentle 12 m
  // slopes on BOTH x sides (x=104-116 down, x=124-136 up), flat rock floor
  // x=116-124. Rocks are added by addCavityRocks.
  const cavityX = smoothRange(x, 103.8, 104.2) * (1 - smoothRange(x, 135.8, 136.2));
  const cavityDescent = smoothRange(x, 104.2, 116.0);
  const cavityAscent = 1 - smoothRange(x, 124.0, 136.0);
  const cavityDepthFactor = Math.min(cavityDescent, cavityAscent);
  const cavityZ = 1 - smoothRange(Math.abs(z), 2.25, 2.65);
  h -= 3.2 * cavityX * cavityDepthFactor * cavityZ;
  return h * zWidth;
}


// ---------------------------------------------------------------------------
// Static lunar terrain: domain-warped ridged dunes + power-law craters
//
// The height field is a pure world-space function. It is generated once per
// chunk and never modified at runtime. Two independent low-frequency warp
// fields distort the input to the dune noise; the dune noise itself is a
// ridged field with an asymmetric profile. The asymmetry produces a sharp
// crest with one steep slip face and one gentler face. Three differently
// rotated scales create rough, wind-swept intersecting ridges rather than
// parallel bands. A power-law crater field is then stamped over the dunes.
// ---------------------------------------------------------------------------

const TERRAIN_CELL_SIZE = 18;
const TERRAIN_CRATER_R_MIN = 0.18;
const TERRAIN_CRATER_R_MAX = 11;
const TERRAIN_CRATER_ALPHA = 1.28;
const TERRAIN_CRATERS_PER_CELL = 1;
const TERRAIN_MAX_CRATER_CACHE = 4096;
const TERRAIN_HUGE_CELL_SIZE = 288;
const TERRAIN_HUGE_R_MIN = 30;
const TERRAIN_HUGE_R_MAX = 85;
const TERRAIN_HUGE_ALPHA = 1.15;
const TERRAIN_HUGE_PROBABILITY = 0.30;
const TERRAIN_MAX_HUGE_CACHE = 512;
const TERRAIN_WARP_STRENGTH = 44;
const TERRAIN_WARP_STRENGTH_FINE = 16;

function terrainClamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function terrainSmoothstep(edge0, edge1, x) {
  const t = terrainClamp((x - edge0) / Math.max(1e-12, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function terrainRandAt(seed, x, z, salt = 0) {
  let h = (seed
    ^ Math.imul(x | 0, 0x9e3779b1)
    ^ Math.imul(z | 0, 0x85ebca77)
    ^ Math.imul(salt | 0, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function terrainValueNoise(seed, x, z, salt) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = terrainRandAt(seed, ix + salt * 17, iz + salt * 29) * 2 - 1;
  const b = terrainRandAt(seed, ix + 1 + salt * 17, iz + salt * 29) * 2 - 1;
  const c = terrainRandAt(seed, ix + salt * 17, iz + 1 + salt * 29) * 2 - 1;
  const d = terrainRandAt(seed, ix + 1 + salt * 17, iz + 1 + salt * 29) * 2 - 1;
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function createTerrainState(seed) {
  const duneSystems = [];
  const scaleSets = [
    { long: [90, 130], short: [28, 40], amp: [2.30, 3.20], steep: [2.60, 3.60], gentle: [0.85, 1.15] },
    { long: [45, 65], short: [15, 22], amp: [1.05, 1.50], steep: [2.40, 3.30], gentle: [0.90, 1.20] },
    { long: [20, 30], short: [7, 11], amp: [0.50, 0.78], steep: [2.20, 3.00], gentle: [0.90, 1.20] },
    { long: [9, 14], short: [4, 6.5], amp: [0.26, 0.42], steep: [2.00, 2.80], gentle: [1.00, 1.30] },
    { long: [5, 9], short: [2.5, 4], amp: [0.13, 0.24], steep: [2.40, 3.20], gentle: [0.90, 1.20] },
  ];
  for (let i = 0; i < scaleSets.length; i++) {
    const spec = scaleSets[i];
    const angle = terrainRandAt(seed, i, 130, 17) * Math.PI;
    duneSystems.push({
      cx: Math.cos(angle),
      cz: Math.sin(angle),
      longScale: spec.long[0] + terrainRandAt(seed, i, 131, 19) * (spec.long[1] - spec.long[0]),
      shortScale: spec.short[0] + terrainRandAt(seed, i, 132, 23) * (spec.short[1] - spec.short[0]),
      amplitude: spec.amp[0] + terrainRandAt(seed, i, 133, 29) * (spec.amp[1] - spec.amp[0]),
      steepExponent: spec.steep[0] + terrainRandAt(seed, i, 134, 31) * (spec.steep[1] - spec.steep[0]),
      gentleExponent: spec.gentle[0] + terrainRandAt(seed, i, 135, 37) * (spec.gentle[1] - spec.gentle[0]),
      phaseScale: 0.55 + terrainRandAt(seed, i, 136, 41) * 0.45,
      phaseAmplitude: 0.55 + terrainRandAt(seed, i, 137, 43) * 0.35,
      salt: 500 + i * 71,
    });
  }
  return { seed, duneSystems, craterCache: new Map(), hugeCraterCache: new Map() };
}

function terrainDomainWarp(state, x, z) {
  const seed = state.seed;
  // Two independent warp textures. Each is a low-frequency value-noise field;
  // the fine second warp keeps the large bends from looking like blown-up
  // single-frequency contours.
  const warpX = terrainValueNoise(seed, x / 175, z / 175, 4101) * 0.68
    + terrainValueNoise(seed, x / 67, z / 67, 4103) * 0.32;
  const warpZ = terrainValueNoise(seed, x / 175, z / 175, 4105) * 0.68
    + terrainValueNoise(seed, x / 67, z / 67, 4107) * 0.32;
  const coarseX = x + warpX * TERRAIN_WARP_STRENGTH;
  const coarseZ = z + warpZ * TERRAIN_WARP_STRENGTH;
  const fineX = terrainValueNoise(seed, coarseX / 62, coarseZ / 62, 4111) * 0.62
    + terrainValueNoise(seed, coarseX / 24, coarseZ / 24, 4113) * 0.38;
  const fineZ = terrainValueNoise(seed, coarseX / 62, coarseZ / 62, 4117) * 0.62
    + terrainValueNoise(seed, coarseX / 24, coarseZ / 24, 4119) * 0.38;
  return {
    x: coarseX + fineX * TERRAIN_WARP_STRENGTH_FINE,
    z: coarseZ + fineZ * TERRAIN_WARP_STRENGTH_FINE,
  };
}

function terrainAsymmetricRidge(noise, steepExponent, gentleExponent) {
  const ridge = Math.max(0, 1 - Math.abs(noise));
  return noise >= 0
    ? Math.pow(ridge, steepExponent)
    : Math.pow(ridge, gentleExponent);
}

function terrainDuneSample(state, x, z) {
  const warped = terrainDomainWarp(state, x, z);
  let height = 0;
  let crest = 0;
  for (const system of state.duneSystems) {
    const u = warped.x * system.cx + warped.z * system.cz;
    const v = -warped.x * system.cz + warped.z * system.cx;
    // A phase shift along the ridge direction changes where individual crests
    // merge and split, producing natural bifurcations rather than continuous
    // parallel bands.
    const phase = terrainValueNoise(
      state.seed, u / (system.longScale * system.phaseScale), 0, system.salt + 3,
    ) * system.phaseAmplitude;
    const noise = terrainValueNoise(
      state.seed,
      u / system.longScale,
      v / system.shortScale + phase,
      system.salt,
    );
    const ridge = terrainAsymmetricRidge(
      noise, system.steepExponent, system.gentleExponent,
    );
    height += system.amplitude * ridge;
    crest = Math.max(crest, ridge);
  }
  return { height, crest };
}

function terrainMicroHeight(state, x, z) {
  const octaves = [
    [6.4, 0.048, 1201],
    [2.15, 0.024, 1301],
    [0.77, 0.0115, 1401],
    [0.27, 0.0055, 1501],
    [0.094, 0.0024, 1601],
  ];
  let height = 0;
  for (const [scale, amplitude, salt] of octaves) {
    height += amplitude * terrainValueNoise(state.seed, x / scale, z / scale, salt);
  }
  return height;
}

function terrainCraterCell(state, ix, iz) {
  const key = `${ix},${iz}`;
  const cached = state.craterCache.get(key);
  if (cached) return cached;
  const craters = [];
  const base = Math.pow(TERRAIN_CRATER_R_MIN / TERRAIN_CRATER_R_MAX, TERRAIN_CRATER_ALPHA);
  for (let i = 0; i < TERRAIN_CRATERS_PER_CELL; i++) {
    const u = terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 11, 211);
    const radius = TERRAIN_CRATER_R_MIN * Math.pow(
      1 - u * (1 - base), -1 / TERRAIN_CRATER_ALPHA,
    );
    const centerX = (ix + 0.08 + terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 13, 223) * 0.84) * TERRAIN_CELL_SIZE;
    const centerZ = (iz + 0.08 + terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 17, 227) * 0.84) * TERRAIN_CELL_SIZE;
    const depth = radius * (0.24 + terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 19, 229) * 0.10);
    craters.push({
      x: centerX,
      z: centerZ,
      radius,
      depth,
      floorRatio: 0.56 + terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 23, 233) * 0.12,
      rimHeight: depth * (0.15 + terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 29, 239) * 0.08),
      ejectaHeight: depth * (0.022 + terrainRandAt(state.seed, ix * 2 + i, iz * 2 + 31, 241) * 0.018),
    });
  }
  state.craterCache.set(key, craters);
  if (state.craterCache.size > TERRAIN_MAX_CRATER_CACHE) {
    const oldest = state.craterCache.keys().next().value;
    if (oldest !== undefined) state.craterCache.delete(oldest);
  }
  return craters;
}

function terrainCraterField(state, x, z) {
  const cx = Math.floor(x / TERRAIN_CELL_SIZE);
  const cz = Math.floor(z / TERRAIN_CELL_SIZE);
  let height = 0;
  let rim = 0;
  let floor = 0;
  let ejecta = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const craters = terrainCraterCell(state, cx + dx, cz + dz);
      for (const crater of craters) {
        const distance = Math.hypot(x - crater.x, z - crater.z);
        const u = distance / crater.radius;
        if (u > 2.35) continue;
        let contribution = 0;
        const floorEdge = crater.floorRatio;
        if (u <= floorEdge) {
          contribution = -crater.depth;
          floor = Math.max(floor, 1 - terrainSmoothstep(floorEdge * 0.68, floorEdge, u));
        } else if (u < 1) {
          const t = (u - floorEdge) / (1 - floorEdge);
          contribution = -crater.depth
            + (crater.depth + crater.rimHeight) * t * t * (3 - 2 * t);
          rim = Math.max(rim, terrainSmoothstep(0.80, 1, u));
        } else if (u <= 1.2) {
          contribution = crater.rimHeight * (1 - terrainSmoothstep(1, 1.2, u));
          rim = Math.max(rim, 1 - terrainSmoothstep(1.05, 1.20, u));
        } else {
          const blanket = terrainSmoothstep(1.2, 1.42, u)
            * (1 - terrainSmoothstep(1.75, 2.35, u));
          contribution = crater.ejectaHeight * blanket;
          ejecta = Math.max(ejecta, blanket);
        }
        height += contribution;
      }
    }
  }
  // Compress the deepest crater overlap only, preventing isolated random pits
  // while preserving the normal flat-floor profile of each individual crater.
  if (height < -2.8) height = -2.8 + (height + 2.8) * 0.18;
  return { height, rim, floor, ejecta };
}

function terrainHugeCraterCell(state, ix, iz) {
  const key = `${ix},${iz}`;
  const cached = state.hugeCraterCache.get(key);
  if (cached) return cached;
  const craters = [];
  if (terrainRandAt(state.seed, ix, iz, 911) <= TERRAIN_HUGE_PROBABILITY) {
    const u = terrainRandAt(state.seed, ix, iz, 913);
    const base = Math.pow(TERRAIN_HUGE_R_MIN / TERRAIN_HUGE_R_MAX, TERRAIN_HUGE_ALPHA);
    const radius = TERRAIN_HUGE_R_MIN * Math.pow(
      1 - u * (1 - base), -1 / TERRAIN_HUGE_ALPHA,
    );
    const centerX = (ix + 0.06 + terrainRandAt(state.seed, ix, iz, 917) * 0.88) * TERRAIN_HUGE_CELL_SIZE;
    const centerZ = (iz + 0.06 + terrainRandAt(state.seed, ix, iz, 919) * 0.88) * TERRAIN_HUGE_CELL_SIZE;
    const depth = radius * (0.16 + terrainRandAt(state.seed, ix, iz, 923) * 0.08);
    craters.push({
      x: centerX,
      z: centerZ,
      radius,
      depth,
      floorRatio: 0.60 + terrainRandAt(state.seed, ix, iz, 929) * 0.12,
      rimHeight: depth * (0.14 + terrainRandAt(state.seed, ix, iz, 937) * 0.08),
      ejectaHeight: depth * (0.020 + terrainRandAt(state.seed, ix, iz, 941) * 0.018),
    });
  }
  state.hugeCraterCache.set(key, craters);
  if (state.hugeCraterCache.size > TERRAIN_MAX_HUGE_CACHE) {
    const oldest = state.hugeCraterCache.keys().next().value;
    if (oldest !== undefined) state.hugeCraterCache.delete(oldest);
  }
  return craters;
}

function terrainHugeCraterField(state, x, z) {
  const cx = Math.floor(x / TERRAIN_HUGE_CELL_SIZE);
  const cz = Math.floor(z / TERRAIN_HUGE_CELL_SIZE);
  let height = 0;
  let rim = 0;
  let floor = 0;
  let ejecta = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const craters = terrainHugeCraterCell(state, cx + dx, cz + dz);
      for (const crater of craters) {
        const distance = Math.hypot(x - crater.x, z - crater.z);
        const u = distance / crater.radius;
        if (u > 2.35) continue;
        let contribution = 0;
        const floorEdge = crater.floorRatio;
        if (u <= floorEdge) {
          contribution = -crater.depth;
          floor = Math.max(floor, 1 - terrainSmoothstep(floorEdge * 0.68, floorEdge, u));
        } else if (u < 1) {
          const t = (u - floorEdge) / (1 - floorEdge);
          contribution = -crater.depth
            + (crater.depth + crater.rimHeight) * t * t * (3 - 2 * t);
          rim = Math.max(rim, terrainSmoothstep(0.80, 1, u));
        } else if (u <= 1.2) {
          contribution = crater.rimHeight * (1 - terrainSmoothstep(1, 1.2, u));
          rim = Math.max(rim, 1 - terrainSmoothstep(1.05, 1.20, u));
        } else {
          const blanket = terrainSmoothstep(1.2, 1.42, u)
            * (1 - terrainSmoothstep(1.75, 2.35, u));
          contribution = crater.ejectaHeight * blanket;
          ejecta = Math.max(ejecta, blanket);
        }
        height += contribution;
      }
    }
  }
  return { height, rim, floor, ejecta };
}

function terrainSample(state, x, z) {
  const micro = terrainMicroHeight(state, x, z);
  const dune = terrainDuneSample(state, x, z);
  const crater = terrainCraterField(state, x, z);
  const huge = terrainHugeCraterField(state, x, z);
  return {
    height: dune.height + crater.height + huge.height + micro,
    micro,
    ridge: dune.crest,
    rim: Math.max(crater.rim, huge.rim),
    floor: Math.max(crater.floor, huge.floor),
    ejecta: Math.max(crater.ejecta, huge.ejecta),
  };
}

function terrainColorAt(state, x, z, height) {
  const sample = terrainSample(state, x, z);
  const patch = terrainValueNoise(state.seed, x / 46, z / 46, 1701) * 0.018
    + terrainValueNoise(state.seed, x / 17, z / 17, 1707) * 0.007;
  let shade = 0.165 + patch + sample.micro * 0.055 + sample.ridge * 0.030;
  shade += sample.rim * 0.050 + sample.ejecta * 0.022;
  shade -= sample.floor * 0.028;
  shade += terrainClamp(height * 0.008, -0.012, 0.020);
  shade = terrainClamp(shade, 0.090, 0.360);
  return [shade * 1.025, shade, shade * 0.935];
}

export class FlatLunarWorld {
  constructor({ THREE, RAPIER, scene }) {
    this.THREE = THREE; this.RAPIER = RAPIER; this.scene = scene;
    this.testTrack = false;
    this.terrainState = createTerrainState(1);
    this.regolith = null;
    this.seed = 1; this.chunks = new Map(); this.center = null;
    this.chunkSize = 24; this.resolution = 40; this.radius = 2;
    this.sharedMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0, vertexColors: true });
    this.rockMaterial = new THREE.MeshStandardMaterial({ color: 0x777d81, roughness: 0.96, flatShading: true });
    this.rockHullPoints = null;
    this.cavityItems = null;
    this.cavityCacheSeed = null;
    this.loadedCavityEntries = [];
    this.rockPileBounds = null;
    this.rockPileActive = null;
    this.rockPileDirty = false;
    this.rockPileNeedsSync = false;
    this.rockPileWakeTick = 0;
    this.rockPileDeactivateDistance = 110;
    this.rockPileActivateDistance = 80;
    this.rockPileNearRadius = 8;
    this.rockPileWakeInterval = 8;
    this._rockMatrix = new THREE.Matrix4();
    this._rockPosition = new THREE.Vector3();
    this._rockQuaternion = new THREE.Quaternion();
    this._rockScale = new THREE.Vector3();
    this._rockYAxis = new THREE.Vector3(0, 1, 0);
  }

  baseHeightAt(x, z) {
    return terrainSample(this.terrainState, x, z).height;
  }

  heightAt(x, z) {
    const natural = this.baseHeightAt(x, z);
    if (this.trackBaseY === undefined) return natural;
    const padX = smoothRange(x, -10, -4) * (1 - smoothRange(x, 140, 148));
    const padZ = 1 - smoothRange(Math.abs(z), 7, 11);
    const padWeight = padX * padZ;
    if (padWeight <= 0) return natural;
    const trackY = this.trackBaseY + trackReliefAt(x, z);
    return natural + (trackY - natural) * padWeight;
  }

  setRockModel(geometry, material) {
    if (geometry) geometry.userData.shared = true;
    this.rockModelGeometry = geometry;
    this.rockModelMaterial = material;
    this.rockHullPoints = null;
  }

  setGroundTexture(texture, normalMap) {
    if (!texture) return;
    this.sharedMaterial.dispose();
    this.sharedMaterial = new this.THREE.MeshStandardMaterial({
      map: texture, normalMap: normalMap || null, normalScale: new this.THREE.Vector2(0.45, 0.45),
      roughness: 0.96, metalness: 0, vertexColors: false,
    });
  }

  createSurface(seed, physicsWorld) {
    this.clear(physicsWorld); this.seed = seed >>> 0; this.center = null;
    this.terrainState = createTerrainState(this.seed);
    this.trackBaseY = this.testTrack ? this.baseHeightAt(0, 0) : undefined;
    this.updateAround(0, 0, physicsWorld);
    return { chunks: this.chunks.size };
  }

  updateAround(x, z, physicsWorld) {
    const cx = Math.floor(x / this.chunkSize), cz = Math.floor(z / this.chunkSize);
    if (this.center && this.center.x === cx && this.center.z === cz) {
      this.syncLooseRocks();
      return;
    }
    this.center = { x: cx, z: cz };
    const needed = new Set();
    for (let dz = -this.radius; dz <= this.radius; dz++) for (let dx = -this.radius; dx <= this.radius; dx++) {
      const key = `${cx + dx},${cz + dz}`; needed.add(key);
      if (!this.chunks.has(key)) this.chunks.set(key, this.createChunk(cx + dx, cz + dz, physicsWorld));
    }
    for (const [key, chunk] of this.chunks) if (!needed.has(key)) {
      this.disposeChunk(chunk, physicsWorld);
      this.chunks.delete(key);
    }
    this.syncLooseRocks();
  }

  syncLooseRocks() {
    const { THREE } = this;
    let anyCavityAwake = false;
    for (const chunk of this.chunks.values()) {
      for (const rock of chunk.looseRocks ?? []) {
        const p = rock.body.translation(), q = rock.body.rotation();
        const rotation = new THREE.Quaternion(q.x, q.y, q.z, q.w);
        // Keep detached stones from accumulating collision energy in repeated
        // compound contacts. Low terminal speeds are plausible for loose regolith.
        const velocity = rock.body.linvel();
        const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
        if (speed > 2.8) rock.body.setLinvel({ x: velocity.x * 2.8 / speed, y: velocity.y * 2.8 / speed, z: velocity.z * 2.8 / speed }, true);
        const angular = rock.body.angvel();
        const spin = Math.hypot(angular.x, angular.y, angular.z);
        if (spin > 4.5) rock.body.setAngvel({ x: angular.x * 4.5 / spin, y: angular.y * 4.5 / spin, z: angular.z * 4.5 / spin }, true);
        rock.mesh.position.set(p.x, p.y, p.z);
        rock.mesh.quaternion.copy(rotation);
      }
      const cavity = chunk.cavityRocks;
      if (!cavity || this.rockPileActive === false || !this.rockPileNeedsSync) continue;
      let changed = false;
      for (const entry of cavity.entries) {
        const body = entry.body;
        if (!body.isEnabled() || !body.isDynamic()) continue;
        // Stones that have settled are asleep; their instance transform is
        // still current from the last awake step, so skip the wasm round-trip.
        // Apply one final transform on the step where a body falls asleep.
        const sleeping = body.isSleeping();
        if (!sleeping) anyCavityAwake = true;
        if (sleeping && !entry.wasAwake) continue;
        const p = body.translation(), q = body.rotation();
        this._rockPosition.set(p.x, p.y, p.z);
        this._rockQuaternion.set(q.x, q.y, q.z, q.w);
        this._rockScale.set(entry.sx, entry.sy, entry.sz);
        this._rockMatrix.compose(this._rockPosition, this._rockQuaternion, this._rockScale);
        cavity.mesh.setMatrixAt(entry.index, this._rockMatrix);
        entry.wasAwake = !sleeping;
        changed = true;
      }
      if (changed) cavity.mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.rockPileNeedsSync && this.rockPileActive) {
      // If every cavity body is asleep, stop doing wasm round-trips until
      // something wakes again.
      this.rockPileNeedsSync = anyCavityAwake;
    }
  }

  rockPileDistanceTo(x, z) {
    const bounds = this.rockPileBounds;
    if (!bounds) return Infinity;
    const dx = Math.max(bounds.minX - x, 0, x - bounds.maxX);
    const dz = Math.max(bounds.minZ - z, 0, z - bounds.maxZ);
    return Math.hypot(dx, dz);
  }

  disableLoadedRockPile() {
    for (const entry of this.loadedCavityEntries) {
      const body = entry.body;
      body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      body.resetForces(false);
      body.resetTorques(false);
      body.sleep();
      body.setEnabled(false);
      entry.wasAwake = false;
      entry.activationArmed = false;
    }
    this.rockPileNeedsSync = false;
  }

  enableLoadedRockPile() {
    for (const entry of this.loadedCavityEntries) {
      const body = entry.body;
      body.setEnabled(true);
      // Keep the pile structural while far from the rover, but take the
      // bodies out of the dynamic set. Only stones inside the near radius are
      // converted back to dynamic and woken.
      body.setBodyType(this.RAPIER.RigidBodyType.Fixed, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      body.resetForces(false);
      body.resetTorques(false);
      body.sleep();
      entry.wasAwake = false;
      entry.activationArmed = true;
    }
    this.rockPileNeedsSync = false;
  }

  wakeNearRockPile(x, z) {
    const nearSq = this.rockPileNearRadius * this.rockPileNearRadius;
    for (const entry of this.loadedCavityEntries) {
      if (!entry.activationArmed) continue;
      const p = entry.body.translation();
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz > nearSq) continue;
      const body = entry.body;
      if (!body.isEnabled()) body.setEnabled(true);
      if (!body.isDynamic()) body.setBodyType(this.RAPIER.RigidBodyType.Dynamic, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      body.resetForces(false);
      body.resetTorques(false);
      body.wakeUp();
      entry.wasAwake = true;
      entry.activationArmed = false;
      this.rockPileNeedsSync = true;
    }
  }

  updateRockPile(x, z) {
    const entries = this.loadedCavityEntries;
    if (!entries.length) {
      this.rockPileActive = null;
      this.rockPileDirty = false;
      this.rockPileNeedsSync = false;
      this.rockPileWakeTick = 0;
      return;
    }
    const distance = this.rockPileDistanceTo(x, z);
    if (this.rockPileActive === null) {
      this.rockPileActive = distance <= this.rockPileActivateDistance;
      if (this.rockPileActive) {
        this.enableLoadedRockPile();
        this.rockPileDirty = false;
        this.wakeNearRockPile(x, z);
      } else {
        this.disableLoadedRockPile();
        this.rockPileDirty = false;
      }
      this.rockPileWakeTick = 0;
      return;
    }
    if (this.rockPileDirty) {
      if (this.rockPileActive) {
        this.enableLoadedRockPile();
        this.wakeNearRockPile(x, z);
      } else {
        this.disableLoadedRockPile();
      }
      this.rockPileDirty = false;
    }
    if (this.rockPileActive) {
      if (distance > this.rockPileDeactivateDistance) {
        this.disableLoadedRockPile();
        this.rockPileActive = false;
        this.rockPileWakeTick = 0;
        return;
      }
      if (distance <= this.rockPileNearRadius) {
        this.rockPileNeedsSync = true;
        this.rockPileWakeTick++;
        if (this.rockPileWakeTick >= this.rockPileWakeInterval) {
          this.rockPileWakeTick = 0;
          this.wakeNearRockPile(x, z);
        }
      } else {
        this.rockPileWakeTick = 0;
      }
    } else if (distance <= this.rockPileActivateDistance) {
      this.enableLoadedRockPile();
      this.rockPileActive = true;
      this.rockPileWakeTick = 0;
      this.wakeNearRockPile(x, z);
    }
  }

  getRockPileStatus() {
    const entries = this.loadedCavityEntries;
    return {
      loaded: entries.length,
      active: this.rockPileActive,
      enabled: entries.filter(entry => entry.body.isEnabled()).length,
      awake: entries.filter(entry => !entry.body.isSleeping()).length,
      bounds: this.rockPileBounds ? { ...this.rockPileBounds } : null,
    };
  }

  disposeChunk(chunk, physicsWorld) {
    this.regolith?.detachChunk(chunk);
    this.scene.remove(chunk.group);
    chunk.group.traverse(o => {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    });
    for (const rock of chunk.looseRocks ?? []) {
      this.scene.remove(rock.mesh);
      if (!rock.mesh.geometry.userData?.shared) rock.mesh.geometry.dispose();
      physicsWorld.removeRigidBody(rock.body);
    }
    const cavity = chunk.cavityRocks;
    if (cavity) {
      const removed = new Set(cavity.entries);
      this.loadedCavityEntries = this.loadedCavityEntries.filter(entry => !removed.has(entry));
      this.rockPileDirty = true;
      this.scene.remove(cavity.mesh);
      for (const entry of cavity.entries) physicsWorld.removeRigidBody(entry.body);
    }
    physicsWorld.removeRigidBody(chunk.body);
  }

  createChunk(cx, cz, physicsWorld) {
    const { THREE, RAPIER } = this, size = this.chunkSize, n = this.resolution;
    const originX = cx * size, originZ = cz * size;
    const vertices = [], indices = [], colors = [], normals = [], uvs = [];
    for (let iz = 0; iz <= n; iz++) for (let ix = 0; ix <= n; ix++) {
      const x = ix / n * size, z = iz / n * size;
      const h = this.heightAt(originX + x, originZ + z);
      vertices.push(x, h, z);
      uvs.push((originX + x) / 18, (originZ + z) / 18);
      const delta = 0.25;
      const dx = (this.heightAt(originX + x + delta, originZ + z) - this.heightAt(originX + x - delta, originZ + z)) / (2 * delta);
      const dz = (this.heightAt(originX + x, originZ + z + delta) - this.heightAt(originX + x, originZ + z - delta)) / (2 * delta);
      const normal = new THREE.Vector3(-dx, 1, -dz).normalize();
      normals.push(normal.x, normal.y, normal.z);
      colors.push(...terrainColorAt(this.terrainState, originX + x, originZ + z, h));
    }
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const a = iz * (n + 1) + ix, b = a + 1, c = a + n + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
    const position = new Float32Array(vertices), index = new Uint32Array(indices);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const group = new THREE.Group(); group.position.set(originX, 0, originZ);
    const mesh = new THREE.Mesh(geometry, this.sharedMaterial); mesh.receiveShadow = true; mesh.castShadow = true; group.add(mesh);
    const body = physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(originX, 0, originZ));
    physicsWorld.createCollider(RAPIER.ColliderDesc.trimesh(position, index).setFriction(0.95).setRestitution(0)
      .setCollisionGroups(TERRAIN_COLLISION_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
    const looseRocks = this.addBoulders(group, body, cx, cz, physicsWorld) ?? [];
    let cavityRocks = null;
    if ((cx === 4 || cx === 5) && (cz === -1 || cz === 0)) {
      cavityRocks = this.addCavityRocks(group, body, physicsWorld, cx, cz);
    }
    this.scene.add(group);
    const chunk = {
      group, body, looseRocks, cavityRocks, cx, cz, mesh, geometry,
      originX, originZ,
    };
    this.regolith?.attachChunk(chunk);
    return chunk;
  }

  addBoulders(group, body, cx, cz, physicsWorld) {
    const { THREE, RAPIER } = this, spacing = 24, looseRocks = [];
    const count = 5;
    for (let i = 0; i < count; i++) {
      const x = 1.5 + randAt(this.seed, cx * 37 + i, cz * 79 + 1) * 21;
      const z = 1.5 + randAt(this.seed, cx * 47 + i, cz * 83 + 2) * 21;
      const wx = cx * spacing + x, wz = cz * spacing + z;
      const huge = isHugeRock(this.seed, cx, cz, i);
      // Keep a small clear spawn pad while preserving seeded rocks everywhere else.
      if (Math.hypot(wx, wz) < (huge ? 10 : 4.5)) continue;
      // Keep the fixed suspension test course clear of boulders.
      if (wx > -10 && wx < 148 && Math.abs(wz) < 6) continue;
      const radius = rockBaseRadius(this.seed, cx, cz, i, huge);
      // Reject colliding seeded placements using the same global candidate
      // field in adjacent chunks, so seam crossings cannot duplicate stones.
      let overlapsEarlier = false;
      for (let oz = cz - 1; oz <= cz + 1 && !overlapsEarlier; oz++) for (let ox = cx - 1; ox <= cx + 1 && !overlapsEarlier; ox++) for (let j = 0; j < count; j++) {
        if (oz > cz || (oz === cz && ox > cx) || (oz === cz && ox === cx && j >= i)) continue;
        const otherX = ox * spacing + 1.5 + randAt(this.seed, ox * 37 + j, oz * 79 + 1) * 21;
        const otherZ = oz * spacing + 1.5 + randAt(this.seed, ox * 47 + j, oz * 83 + 2) * 21;
        const otherHuge = isHugeRock(this.seed, ox, oz, j);
        const otherRadius = rockBaseRadius(this.seed, ox, oz, j, otherHuge);
        // Use the largest possible elongated footprint so two lumpy stones
        // can never interpenetrate on spawn.
        const separation = radius * 1.55 + otherRadius * 1.55 + 0.18;
        if ((wx - otherX) ** 2 + (wz - otherZ) ** 2 < separation ** 2) overlapsEarlier = true;
      }
      if (overlapsEarlier) continue;
      const aspectX = 0.78 + randAt(this.seed, cx * 61 + i, cz * 101 + 4) * 0.55;
      const aspectY = 0.56 + randAt(this.seed, cx * 67 + i, cz * 103 + 5) * 0.34;
      const aspectZ = 0.78 + randAt(this.seed, cx * 71 + i, cz * 107 + 6) * 0.48;
      const g = new THREE.IcosahedronGeometry(1, 2);
      const p = g.attributes.position;
      const phaseA = randAt(this.seed, cx * 211 + i, cz * 223 + 5) * Math.PI * 2;
      const phaseB = randAt(this.seed, cx * 227 + i, cz * 239 + 6) * Math.PI * 2;
      const phaseC = randAt(this.seed, cx * 241 + i, cz * 251 + 7) * Math.PI * 2;
      for (let j = 0; j < p.count; j++) {
        const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
        // Low-frequency directional noise gives each boulder one coherent,
        // lumpy outline instead of the same spherical silhouette for each rock.
        const noise = (Math.sin(x * 3.1 + phaseA) * Math.cos(z * 3.4 + phaseB)
          + Math.sin(y * 3.7 + phaseC) * Math.cos(x * 2.8 + phaseB)
          + Math.cos(z * 2.2 + phaseC) * Math.sin(y * 2.6 + phaseA)) / 3;
        const variation = Math.max(0.84, Math.min(1.14, 1 + 0.13 * noise));
        p.setXYZ(j, x * radius * aspectX * variation,
          y * radius * aspectY * variation, z * radius * aspectZ * variation);
      }
      g.computeVertexNormals();
      const useModel = Boolean(this.rockModelGeometry);
      const mesh = new THREE.Mesh(
        useModel ? this.rockModelGeometry : g,
        useModel ? this.rockModelMaterial : this.rockMaterial,
      );
      if (useModel) mesh.scale.set(radius * aspectX, radius * aspectY, radius * aspectZ);
      mesh.rotation.y = randAt(this.seed, cx * 257 + i, cz * 263 + 8) * Math.PI * 2;
      mesh.userData.huge = huge;
      mesh.castShadow = true; mesh.receiveShadow = true;
      const verts = Array.from(g.attributes.position.array);
      const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(verts));
      if (!desc) { g.dispose(); continue; }
      // Find a support height using the actual generated hull footprint and
      // the same global terrain function used by the visual/collision mesh.
      const pos = g.attributes.position;
      let supportY = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let j = 0; j < pos.count; j++) {
        const vx = pos.getX(j), vy = pos.getY(j), vz = pos.getZ(j);
        supportY = Math.max(supportY, this.heightAt(wx + vx, wz + vz) - vy);
        minY = Math.min(minY, vy); maxY = Math.max(maxY, vy);
      }
      const large = radius >= 0.56 * ROCK_SIZE_SCALE;
      if (useModel) g.dispose();
      if (large) {
        // Fixed large boulders are embedded with their convex hull on the
        // streamed chunk's static body, so their collider follows the visible
        // rock shape and the wheel raycasts contact them normally.
        const centerY = supportY + 0.02 - (huge ? radius * aspectY * 0.5 : 0);
        mesh.position.set(x, centerY, z); group.add(mesh);
        desc.setTranslation(x, centerY, z).setFriction(1.0).setRestitution(0)
          .setCollisionGroups(ROCK_COLLISION_GROUPS)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
        physicsWorld.createCollider(desc, body);
      } else {
        // Loose stones use a surface-supported convex hull with zero bounce.
        // The render mesh is sunk into the regolith while the matching hull
        // rests just above it, avoiding startup penetration impulses.
        const rockBody = physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(wx, supportY + 0.02, wz)
          .setLinearDamping(2.6).setAngularDamping(3.6).setCanSleep(true));
        desc.setFriction(0.98).setRestitution(0).setDensity(350)
          .setCollisionGroups(ROCK_COLLISION_GROUPS)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
        physicsWorld.createCollider(desc, rockBody);
        rockBody.sleep();
        mesh.position.set(wx, supportY + 0.02, wz);
        this.scene.add(mesh);
        looseRocks.push({ mesh, body: rockBody });
      }
    }
    return looseRocks;
  }

  // Build one low-vertex convex hull template from the shared visual rock
  // model. Every loose stone then gets its own scaled hull collider, so
  // stones interlock, tumble and wedge instead of rolling like perfect balls.
  ensureRockHullTemplate(physicsWorld) {
    if (this.rockHullPoints) return this.rockHullPoints;
    const geometry = this.rockModelGeometry;
    if (!geometry?.attributes?.position) return null;
    const position = geometry.attributes.position;
    const stride = Math.max(1, Math.floor(position.count / 140));
    const points = [];
    for (let i = 0; i < position.count; i += stride) {
      points.push(position.getX(i), position.getY(i), position.getZ(i));
    }
    let temporaryBody = null;
    try {
      const desc = this.RAPIER.ColliderDesc.convexHull(new Float32Array(points));
      if (!desc) return null;
      temporaryBody = physicsWorld.createRigidBody(this.RAPIER.RigidBodyDesc.fixed());
      const collider = physicsWorld.createCollider(desc, temporaryBody);
      const vertices = collider.vertices();
      if (!vertices?.length) return null;
      this.rockHullPoints = vertices.slice();
    } catch (error) {
      console.warn('Rock hull template unavailable, using spheres.', error);
      return null;
    } finally {
      if (temporaryBody) physicsWorld.removeRigidBody(temporaryBody);
    }
    return this.rockHullPoints;
  }

  // Five stacked layers of genuinely dynamic stones. Placements are computed
  // once in world space (before chunk filtering) and stacked against every
  // earlier stone, so the initial pile cannot spawn deeply interpenetrating
  // and explode on the first physics step.
  buildCavityItems() {
    if (this.cavityItems && this.cavityCacheSeed === this.seed) return this.cavityItems;
    // A common cell size with alternating half-cell brick offsets keeps each
    // layer sitting on the contacts of the layer below instead of dropping
    // through holes in a sparse grid. Every stone is then raised to the
    // actual ellipsoid support surface of all earlier stones.
    const spacingX = 0.48, spacingZ = 0.404, centerX = 120.0, centerZ = 0.0;
    const layers = [
      { cols: 16, rows: 10, offset: 0.0, minR: 0.15, maxR: 0.21 },
      { cols: 14, rows: 9, offset: 0.5, minR: 0.14, maxR: 0.20 },
      { cols: 12, rows: 8, offset: 0.0, minR: 0.13, maxR: 0.18 },
      { cols: 9, rows: 5, offset: 0.5, minR: 0.12, maxR: 0.17 },
      { cols: 6, rows: 3, offset: 0.0, minR: 0.12, maxR: 0.17 },
    ];
    const items = [];
    layers.forEach((layer, li) => {
      const xStart = centerX - (layer.cols - 1) * spacingX * 0.5 + layer.offset * spacingX;
      const zStart = centerZ - (layer.rows - 1) * spacingZ * 0.5 + layer.offset * spacingZ;
      for (let r = 0; r < layer.rows; r++) for (let c = 0; c < layer.cols; c++) {
        const base = li * 10000 + c * 131 + r * 977;
        const jx = (randAt(this.seed, base, 1901 + li) - 0.5) * spacingX * 0.18;
        const jz = (randAt(this.seed, base, 1902 + li) - 0.5) * spacingZ * 0.18;
        const wx = xStart + c * spacingX + jx;
        const wz = zStart + r * spacingZ + jz;
        let radius = layer.minR + randAt(this.seed, base, 1903 + li) * (layer.maxR - layer.minR);
        if ((r * layer.cols + c + li * 7) % 29 === 0) radius *= 1.12;
        const ax = 0.82 + randAt(this.seed, base, 1904 + li) * 0.36;
        const ay = 0.62 + randAt(this.seed, base, 1905 + li) * 0.30;
        const az = 0.82 + randAt(this.seed, base, 1906 + li) * 0.34;
        const sx = radius * ax, sy = radius * ay, sz = radius * az;
        const angle = randAt(this.seed, base, 1907 + li) * Math.PI * 2;
        let centerY = this.heightAt(wx, wz) + sy;
        // Ellipsoid support against earlier stones. The small overlap factor
        // leaves a hair of sink-in; Rapier settles it in a few frames.
        for (const other of items) {
          const dx = wx - other.wx, dz = wz - other.wz;
          const sumH = (sx + sz + other.sx + other.sz) * 0.5;
          const distance = Math.hypot(dx, dz);
          if (distance >= sumH) continue;
          const q = distance / sumH;
          const vertical = (sy + other.sy) * Math.sqrt(Math.max(0, 1 - q * q)) * 1.02;
          const required = other.centerY + vertical + 0.005;
          if (required > centerY) centerY = required;
        }
        items.push({ wx, wz, sx, sy, sz, angle, centerY });
      }
    });
    if (items.length) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const item of items) {
        minX = Math.min(minX, item.wx - item.sx);
        maxX = Math.max(maxX, item.wx + item.sx);
        minZ = Math.min(minZ, item.wz - item.sz);
        maxZ = Math.max(maxZ, item.wz + item.sz);
      }
      this.rockPileBounds = { minX, maxX, minZ, maxZ };
    } else {
      this.rockPileBounds = null;
    }
    this.cavityItems = items;
    this.cavityCacheSeed = this.seed;
    return items;
  }

  addCavityRocks(group, body, physicsWorld, chunkX, chunkZ) {
    if (!this.rockModelGeometry || !this.rockModelMaterial) return null;
    const { THREE, RAPIER } = this;
    const originX = chunkX * this.chunkSize, originZ = chunkZ * this.chunkSize;
    const items = this.buildCavityItems().filter(item =>
      item.wx >= originX && item.wx < originX + this.chunkSize
      && item.wz >= originZ && item.wz < originZ + this.chunkSize);
    if (!items.length) return null;
    const hullPoints = this.ensureRockHullTemplate(physicsWorld);
    const instanced = new THREE.InstancedMesh(
      this.rockModelGeometry, this.rockModelMaterial, items.length,
    );
    instanced.frustumCulled = false;
    instanced.castShadow = true; instanced.receiveShadow = true;
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const entries = [];
    const scaledHull = hullPoints ? new Float32Array(hullPoints.length) : null;
    items.forEach((item, index) => {
      const { wx, wz, sx, sy, sz, angle, centerY } = item;
      this._rockQuaternion.setFromAxisAngle(this._rockYAxis, angle);
      this._rockPosition.set(wx, centerY, wz);
      this._rockScale.set(sx, sy, sz);
      this._rockMatrix.compose(this._rockPosition, this._rockQuaternion, this._rockScale);
      instanced.setMatrixAt(index, this._rockMatrix);
      const rockBody = physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(wx, centerY, wz)
        .setRotation({
          x: this._rockQuaternion.x, y: this._rockQuaternion.y,
          z: this._rockQuaternion.z, w: this._rockQuaternion.w,
        })
        .setLinearDamping(0.20).setAngularDamping(0.55).setCanSleep(true)
        .setCcdEnabled(true)
        .setAdditionalSolverIterations(2));
      let desc = null;
      if (hullPoints) {
        for (let i = 0; i < hullPoints.length; i += 3) {
          scaledHull[i] = hullPoints[i] * sx;
          scaledHull[i + 1] = hullPoints[i + 1] * sy;
          scaledHull[i + 2] = hullPoints[i + 2] * sz;
        }
        desc = RAPIER.ColliderDesc.convexHull(scaledHull);
      }
      if (!desc) {
        desc = RAPIER.ColliderDesc.ball(Math.max(0.05, Math.min(sx, sz) * 0.75));
      }
      desc.setDensity(2200).setFriction(1.0).setRestitution(0.02)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setCollisionGroups(MOVABLE_ROCK_COLLISION_GROUPS)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      physicsWorld.createCollider(desc, rockBody);
      // The pile is assembled in a supported, non-overlapping stack. Start it
      // asleep so the five layers stay readable until the rover or a wheel
      // actually touches them; Rapier wakes the contacted stones (and their
      // neighbours through the contact graph) at that point.
      rockBody.sleep();
      entries.push({
        body: rockBody, index, sx, sy, sz, wasAwake: false,
        activationArmed: true,
      });
    });
    instanced.instanceMatrix.needsUpdate = true;
    this.scene.add(instanced);
    this.loadedCavityEntries.push(...entries);
    this.rockPileDirty = true;
    return { mesh: instanced, entries };
  }

  clear(physicsWorld) {
    if (!physicsWorld) { this.chunks.clear(); return; }
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk, physicsWorld);
    }
    this.chunks.clear();
    this.cavityItems = null;
    this.cavityCacheSeed = null;
    this.loadedCavityEntries = [];
    this.rockPileBounds = null;
    this.rockPileActive = null;
    this.rockPileDirty = false;
    this.rockPileNeedsSync = false;
    this.rockPileWakeTick = 0;
  }
}
