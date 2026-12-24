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
export function isHugeRock(seed, cx, cz, i) {
  return randAt(seed, cx * 131 + i, cz * 137 + 9) < HUGE_ROCK_CHANCE;
}
function rockBaseRadius(seed, cx, cz, i, huge) {
  return huge
    ? 2.2 + randAt(seed, cx * 59 + i, cz * 97 + 3) * 1.6
    : 0.28 + randAt(seed, cx * 59 + i, cz * 97 + 3) * 0.46;
}

function smooth(t) { return t * t * (3 - 2 * t); }
function smoothRange(value, low, high) { return smooth(Math.max(0, Math.min(1, (value - low) / (high - low)))); }
function valueNoise(seed, x, z, scale, salt) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const u = smooth(gx - ix), v = smooth(gz - iz);
  const a = randAt(seed, ix + salt * 71, iz + salt * 113) * 2 - 1;
  const b = randAt(seed, ix + 1 + salt * 71, iz + salt * 113) * 2 - 1;
  const c = randAt(seed, ix + salt * 71, iz + 1 + salt * 113) * 2 - 1;
  const d = randAt(seed, ix + 1 + salt * 71, iz + 1 + salt * 113) * 2 - 1;
  return (a * (1-u) + b*u) * (1-v) + (c * (1-u) + d*u) * v;
}

function craterHeight(seed, x, z) {
  const spacing = 38;
  const cx = Math.floor(x / spacing), cz = Math.floor(z / spacing);
  let result = 0;
  for (let iz = cz - 1; iz <= cz + 1; iz++) for (let ix = cx - 1; ix <= cx + 1; ix++) {
    const r0 = randAt(seed, ix + 9301, iz + 7001);
    if (r0 < 0.16) continue;
    const px = (ix + 0.10 + randAt(seed, ix + 1301, iz + 3801) * 0.80) * spacing;
    const pz = (iz + 0.10 + randAt(seed, ix + 2301, iz + 4801) * 0.80) * spacing;
    const radius = 5.5 + randAt(seed, ix + 3301, iz + 5801) * 7.0;
    const depth = 0.45 + radius * (0.055 + randAt(seed, ix + 4301, iz + 6801) * 0.030);
    const u = Math.hypot(x - px, z - pz) / radius;
    if (u > 1.75) continue;
    const bowl = u < 1 ? -depth * Math.pow(Math.max(0, 1 - u * u), 1.5) : 0;
    const rimHeight = 0.14 + radius * 0.015;
    const rim = rimHeight * Math.exp(-((u - 1.035) ** 2) / 0.090);
    const outer = u < 1.28 ? 0 : 0.020 * Math.exp(-((u - 1.48) ** 2) / 0.14);
    result += bowl + rim + outer;
  }
  return result;
}

function largeBasinHeight(seed, x, z) {
  // Sparse deterministic basin field at a broad spacing. Every chunk evaluates
  // this identical global function, including craters that cross chunk edges.
  const spacing = 205;
  const cx = Math.floor(x / spacing), cz = Math.floor(z / spacing);
  let height = 0;
  for (let iz = cz - 1; iz <= cz + 1; iz++) for (let ix = cx - 1; ix <= cx + 1; ix++) {
    if (randAt(seed, ix + 49103, iz + 28031) > 0.23) continue;
    const px = (ix + 0.10 + randAt(seed, ix + 45101, iz + 43801) * 0.80) * spacing;
    const pz = (iz + 0.10 + randAt(seed, ix + 45401, iz + 43901) * 0.80) * spacing;
    const radius = 15 + randAt(seed, ix + 45501, iz + 44001) * 25;
    const depth = Math.min(6 + randAt(seed, ix + 45601, iz + 44101) * 9, radius * 0.40);
    const u = Math.hypot(x - px, z - pz) / radius;
    if (u > 1.65) continue;
    const bowl = -depth * (1 - smoothRange(u, 0.30, 1.0));
    const rimHeight = Math.min(2.0, 0.18 + depth * 0.09);
    const rim = rimHeight * Math.exp(-((u - 1.025) ** 2) / 0.035);
    const ejecta = depth * 0.075 * Math.exp(-((u - 1.19) ** 2) / 0.040);
    const terrace = radius > 28 ? 0.42 * Math.exp(-((u - 0.67) ** 2) / 0.0035) : 0;
    const centralPeak = radius > 29 ? Math.min(2.4, depth * 0.18) * Math.exp(-((u / 0.14) ** 2)) : 0;
    height += bowl + rim + ejecta + terrace + centralPeak;
  }
  return height;
}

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

// Material-only crater mask. This mirrors the seeded crater layout used by
// craterHeight, but deliberately does not feed back into terrain elevation or
// the Rapier mesh. Global coordinates keep color continuous at chunk seams.
function craterAlbedo(seed, x, z) {
  const spacing = 38;
  const cx = Math.floor(x / spacing), cz = Math.floor(z / spacing);
  let rim = 0, floor = 0, ejecta = 0;
  for (let iz = cz - 1; iz <= cz + 1; iz++) for (let ix = cx - 1; ix <= cx + 1; ix++) {
    if (randAt(seed, ix + 9301, iz + 7001) < 0.16) continue;
    const px = (ix + 0.10 + randAt(seed, ix + 1301, iz + 3801) * 0.80) * spacing;
    const pz = (iz + 0.10 + randAt(seed, ix + 2301, iz + 4801) * 0.80) * spacing;
    const radius = 5.5 + randAt(seed, ix + 3301, iz + 5801) * 7.0;
    const u = Math.hypot(x - px, z - pz) / radius;
    floor = Math.max(floor, 1 - smoothRange(u, 0.52, 0.95));
    rim = Math.max(rim, Math.exp(-((u - 1.04) ** 2) / 0.018));
    ejecta = Math.max(ejecta, Math.exp(-((u - 1.30) ** 2) / 0.12));
  }
  const basinSpacing = 205;
  const bx = Math.floor(x / basinSpacing), bz = Math.floor(z / basinSpacing);
  for (let iz = bz - 1; iz <= bz + 1; iz++) for (let ix = bx - 1; ix <= bx + 1; ix++) {
    if (randAt(seed, ix + 49103, iz + 28031) > 0.23) continue;
    const px = (ix + 0.10 + randAt(seed, ix + 45101, iz + 43801) * 0.80) * basinSpacing;
    const pz = (iz + 0.10 + randAt(seed, ix + 45401, iz + 43901) * 0.80) * basinSpacing;
    const radius = 15 + randAt(seed, ix + 45501, iz + 44001) * 25;
    const u = Math.hypot(x - px, z - pz) / radius;
    floor = Math.max(floor, 0.9 * (1 - smoothRange(u, 0.35, 0.98)));
    rim = Math.max(rim, 1.15 * Math.exp(-((u - 1.025) ** 2) / 0.008));
    ejecta = Math.max(ejecta, 0.75 * Math.exp(-((u - 1.20) ** 2) / 0.050));
  }
  return { rim, floor, ejecta };
}

function terrainAlbedo(seed, x, z, height) {
  const province = valueNoise(seed, x, z, 420, 23) * 0.72
    + valueNoise(seed, x, z, 220, 27) * 0.28;
  const highland = smoothRange(province, 0.20, 0.44);
  const patch = valueNoise(seed, x, z, 92, 67) * 0.030
    + valueNoise(seed, x, z, 31, 71) * 0.012;
  const broad = valueNoise(seed, x, z, 205, 73) * 0.020;
  const craters = craterAlbedo(seed, x, z);
  // Linear vertex colors: slate/taupe mare basalts, lighter highlands,
  // highlighted ejecta/rims and subdued crater floors.
  let shade = 0.175 + highland * 0.115 + patch + broad;
  shade += craters.rim * 0.055 + craters.ejecta * 0.018;
  shade -= craters.floor * 0.050;
  shade += Math.max(-0.012, Math.min(0.025, height * 0.00065));
  shade = Math.max(0.095, Math.min(0.37, shade));
  const taupe = valueNoise(seed, x, z, 57, 79) * 0.012;
  return [shade + taupe, shade + taupe * 0.55, shade + 0.004 - taupe * 0.35];
}

export class FlatLunarWorld {
  constructor({ THREE, RAPIER, scene }) {
    this.THREE = THREE; this.RAPIER = RAPIER; this.scene = scene;
    this.seed = 1; this.chunks = new Map(); this.center = null;
    this.chunkSize = 24; this.resolution = 40; this.radius = 2;
    this.sharedMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0, vertexColors: true });
    this.rockMaterial = new THREE.MeshStandardMaterial({ color: 0x777d81, roughness: 0.96, flatShading: true });
    this.regolith = null;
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
    const seed = this.seed;
    // A broad regional mask separates flatter mare basins from rougher
    // highland terrain. Every term is global-coordinate noise, so adjacent
    // streamed chunks evaluate exactly the same elevation at shared edges.
    const province = valueNoise(seed, x, z, 420, 23) * 0.72
      + valueNoise(seed, x, z, 220, 27) * 0.28;
    const highland = smoothRange(province, 0.20, 0.44);

    // Ridged noise builds long mountain chains. The softened absolute value
    // avoids a crease at the ridge center; broad and medium octaves make
    // valleys, shoulders and rolling plateaus between the main ridges.
    const ridgeNoise = valueNoise(seed, x, z, 285, 31);
    const ridge = 1 - Math.sqrt(ridgeNoise * ridgeNoise + 0.018);
    const mountain = 22 * smoothRange(ridge, 0.30, 0.82);
    const highlandRelief = 3.0 + mountain
      + 5.0 * valueNoise(seed, x, z, 235, 33)
      + 2.0 * valueNoise(seed, x, z, 96, 35)
      + 0.50 * valueNoise(seed, x, z, 42, 37);
    const mareRelief = 1.25 * valueNoise(seed, x, z, 118, 39)
      + 0.38 * valueNoise(seed, x, z, 42, 41);

    return highland * highlandRelief + (1 - highland) * mareRelief
      + craterHeight(seed, x, z) + largeBasinHeight(seed, x, z);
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
    this.trackBaseY = this.baseHeightAt(0, 0);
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
      colors.push(...terrainAlbedo(this.seed, originX + x, originZ + z, h));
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
      const large = radius >= 0.56;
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
