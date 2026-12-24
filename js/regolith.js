// Physically motivated lunar regolith interaction layer.
//
// Grains are ballistic: no air drag, lunar gravity only, and they lodge on
// contact. The same module owns the persistent, chunk-local track heightmap
// and the low-resolution deposition buffer used by the terrain shader.
//
// The terrain deformation and deposit buffers are visual. Vehicle contact
// remains on the analytic terrain heightmap, while grains query the combined
// analytic + deformed height through this module.
const LUNAR_GRAVITY = 1.62;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function horizontal(vector, fallbackX = 1, fallbackZ = 0) {
  const length = Math.hypot(vector.x, vector.z);
  if (length < 1e-5) return { x: fallbackX, z: fallbackZ };
  return { x: vector.x / length, z: vector.z / length };
}

export class LunarRegolithSystem {
  constructor({ THREE, world, scene, heightmap, maxGrains = 4000 }) {
    this.THREE = THREE;
    this.world = world;
    this.scene = scene;
    this.heightmap = heightmap ?? ((x, z) => world.heightAt(x, z));
    this.chunkSize = world.chunkSize;
    this.resolution = world.resolution;
    this.vertexResolution = this.resolution + 1;
    this.spacing = this.chunkSize / this.resolution;
    this.depositResolution = Math.max(8, Math.floor(this.resolution / 2) + 1);
    this.maxGrains = maxGrains;
    this.maxLevitators = Math.max(8, Math.floor(maxGrains * 0.045));
    this.cohesionDrag = 0.50;
    this.maxDeposit = 0.30;
    this.baseEmission = 360;
    this.footprintHalfLength = Math.max(0.28, this.spacing * 0.55);
    this.heightSampleLodDistance = 80;
    this.states = new Map();
    this.loaded = new Map();
    this.dirtyTerrainChunks = new Set();
    this.normalDirty = new Set();
    this.wheelCarry = [];
    this.wheelSamples = [];
    this.vehicleForward = new THREE.Vector3(1, 0, 0);
    this.vehicleVelocity = { x: 0, y: 0, z: 0 };
    this.nominalWheelLoad = 1000;
    this.viewPosition = new THREE.Vector3();
    this.time = 0;
    this._createGrainBuffer();
    this._resetGrains();
    this._resetTerrainState();
  }

  _half(value) {
    const dataUtils = this.THREE.DataUtils;
    if (dataUtils?.toHalfFloat) return dataUtils.toHalfFloat(value);
    // Fallback for builds without DataUtils: Float16 conversion. The deposit
    // values are small non-negative numbers, so subnormal handling is enough.
    if (value <= 0) return 0;
    const clamped = clamp(value, 0, 65504);
    const exponent = Math.floor(Math.log2(clamped || 1));
    const mantissa = Math.round((clamped / (2 ** exponent) - 1) * 1024);
    return ((exponent + 15) << 10) | clamp(mantissa, 0, 1023);
  }

  _createGrainBuffer() {
    const THREE = this.THREE;
    const positions = new Float32Array(this.maxGrains * 3);
    const colors = new Float32Array(this.maxGrains * 3);
    const sizes = new Float32Array(this.maxGrains);
    const alpha = new Float32Array(this.maxGrains);
    this.grainPositions = positions;
    this.grainColors = colors;
    this.grainSizes = sizes;
    this.grainAlpha = alpha;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, this.maxGrains);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: { uPixelRatio: { value: Math.min(globalThis.devicePixelRatio || 1, 1.7) } },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 aColor;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uPixelRatio, 1.0, 3.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord - vec2(0.5);
          float r = length(p);
          float soft = 1.0 - smoothstep(0.18, 0.5, r);
          gl_FragColor = vec4(vColor, vAlpha * soft);
        }
      `,
    });
    this.grainGeometry = geometry;
    this.grainMaterial = material;
    this.grainPoints = new THREE.Points(geometry, material);
    this.grainPoints.frustumCulled = false;
    this.grainPoints.renderOrder = 3;
    this.scene.add(this.grainPoints);
  }

  _resetGrains() {
    this.particles = Array.from({ length: this.maxGrains }, () => ({
      state: 0, age: 0, life: 1, x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0, baseX: 0, baseY: 0, baseZ: 0,
      phase: 0, period: 6, amplitude: 0.02, driftX: 0, driftZ: 0,
      levitate: false, seed: 0,
    }));
    this.grainAlpha.fill(0);
    this.grainPositions.fill(0);
    this.grainSizes.fill(0);
    this.grainColors.fill(0);
    this.grainCursor = 0;
    this.airborneCount = 0;
    this.levitatorCount = 0;
    this.wheelCarry = [];
  }

  _resetTerrainState() {
    for (const state of this.states.values()) {
      state.material?.dispose();
      state.deformTexture?.dispose();
      state.depositTexture?.dispose();
    }
    this.states.clear();
    this.loaded.clear();
    this.dirtyTerrainChunks.clear();
    this.normalDirty.clear();
  }

  reset() {
    this._resetTerrainState();
    this._resetGrains();
    this.time = 0;
    this.wheelSamples = [];
    this.wheelCarry = [];
  }

  _stateKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _createState(cx, cz) {
    const THREE = this.THREE;
    const n = this.vertexResolution;
    const d = this.depositResolution;
    const state = {
      key: this._stateKey(cx, cz), cx, cz,
      deform: new Float32Array(n * n),
      baseY: null,
      heights: new Float32Array(n * n),
      deposit: new Float32Array(d * d),
      depositHalf: new Uint16Array(d * d),
      deformTexture: null,
      depositTexture: null,
      material: null,
      chunk: null,
      mesh: null,
      geometry: null,
      hasDeform: false,
    };
    const deformTexture = new THREE.DataTexture(
      state.deform, n, n, THREE.RedFormat, THREE.FloatType,
    );
    deformTexture.minFilter = THREE.NearestFilter;
    deformTexture.magFilter = THREE.NearestFilter;
    deformTexture.wrapS = THREE.ClampToEdgeWrapping;
    deformTexture.wrapT = THREE.ClampToEdgeWrapping;
    deformTexture.generateMipmaps = false;
    deformTexture.flipY = false;
    deformTexture.colorSpace = THREE.NoColorSpace;
    deformTexture.needsUpdate = true;
    const depositTexture = new THREE.DataTexture(
      state.depositHalf, d, d, THREE.RedFormat, THREE.HalfFloatType,
    );
    depositTexture.minFilter = THREE.LinearFilter;
    depositTexture.magFilter = THREE.LinearFilter;
    depositTexture.wrapS = THREE.ClampToEdgeWrapping;
    depositTexture.wrapT = THREE.ClampToEdgeWrapping;
    depositTexture.generateMipmaps = false;
    depositTexture.flipY = false;
    depositTexture.colorSpace = THREE.NoColorSpace;
    depositTexture.needsUpdate = true;
    state.deformTexture = deformTexture;
    state.depositTexture = depositTexture;
    this.states.set(state.key, state);
    return state;
  }

  _stateAt(cx, cz) {
    const key = this._stateKey(cx, cz);
    return this.states.get(key) ?? this._createState(cx, cz);
  }

  _stateAtWorld(x, z) {
    return this._stateAt(
      Math.floor(x / this.chunkSize), Math.floor(z / this.chunkSize),
    );
  }

  _terrainMaterial(state) {
    const THREE = this.THREE;
    const material = this.world.sharedMaterial.clone();
    material.name = 'LunarRegolithTerrain';
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uRegolithDeform = { value: state.deformTexture };
      shader.uniforms.uRegolithDeposit = { value: state.depositTexture };
      shader.uniforms.uRegolithChunkSize = { value: this.chunkSize };
      shader.uniforms.uRegolithDeformResolution = { value: this.resolution };
      shader.uniforms.uRegolithDepositResolution = { value: this.depositResolution };
      shader.vertexShader = `
        uniform sampler2D uRegolithDeform;
        uniform float uRegolithChunkSize;
        uniform float uRegolithDeformResolution;
        varying vec2 vRegolithUv;
        varying vec2 vRegolithDeformUv;
      ` + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRegolithUv = position.xz / uRegolithChunkSize;
        vRegolithDeformUv = (vRegolithUv * uRegolithDeformResolution + 0.5)
          / (uRegolithDeformResolution + 1.0);
        transformed.y -= texture2D(uRegolithDeform, vRegolithDeformUv).r;`,
      );
      shader.fragmentShader = `
        uniform sampler2D uRegolithDeposit;
        uniform float uRegolithDepositResolution;
        varying vec2 vRegolithUv;
        varying vec2 vRegolithDeformUv;
      ` + shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 regolithDepositUv = (vRegolithUv * (uRegolithDepositResolution - 1.0) + 0.5)
          / uRegolithDepositResolution;
        float regolithDust = texture2D(uRegolithDeposit, regolithDepositUv).r;
        diffuseColor.rgb = min(diffuseColor.rgb + vec3(regolithDust * 0.90), vec3(1.0));`,
      );
    };
    material.customProgramCacheKey = () => 'lunar-regolith-terrain-v1';
    material.needsUpdate = true;
    state.material = material;
    return material;
  }

  attachChunk(chunk) {
    const state = this._stateAt(chunk.cx, chunk.cz);
    const position = chunk.geometry.attributes.position;
    if (!state.baseY) {
      state.baseY = new Float32Array(this.vertexResolution * this.vertexResolution);
      for (let i = 0; i < state.baseY.length; i++) state.baseY[i] = position.getY(i);
    }
    state.chunk = chunk;
    state.mesh = chunk.mesh;
    state.geometry = chunk.geometry;
    if (!state.material) this._terrainMaterial(state);
    chunk.mesh.material = state.material;
    this.loaded.set(state.key, state);
    if (state.hasDeform) this._recomputeNormals(state);
    state.deformTexture.needsUpdate = true;
    state.depositTexture.needsUpdate = true;
  }

  detachChunk(chunk) {
    const state = this.loaded.get(this._stateKey(chunk.cx, chunk.cz));
    if (!state) return;
    state.material?.dispose();
    state.material = null;
    state.chunk = null;
    state.mesh = null;
    state.geometry = null;
    this.loaded.delete(state.key);
    this.normalDirty.delete(state);
  }

  getState(cx, cz) {
    return this._stateAt(cx, cz);
  }

  getDirtyTerrainChunks() {
    return [...this.dirtyTerrainChunks];
  }

  _sampleGrid(array, resolution, localX, localZ) {
    const u = clamp(localX / this.chunkSize, 0, 1) * (resolution - 1);
    const v = clamp(localZ / this.chunkSize, 0, 1) * (resolution - 1);
    const x0 = Math.floor(u), z0 = Math.floor(v);
    const x1 = Math.min(resolution - 1, x0 + 1), z1 = Math.min(resolution - 1, z0 + 1);
    const fx = u - x0, fz = v - z0;
    const i00 = z0 * resolution + x0;
    const i10 = z0 * resolution + x1;
    const i01 = z1 * resolution + x0;
    const i11 = z1 * resolution + x1;
    return (array[i00] * (1 - fx) + array[i10] * fx) * (1 - fz)
      + (array[i01] * (1 - fx) + array[i11] * fx) * fz;
  }

  _deformAtLocal(state, localX, localZ) {
    return this._sampleGrid(state.deform, this.vertexResolution, localX, localZ);
  }

  heightAt(x, z) {
    const state = this.states.get(this._stateKey(
      Math.floor(x / this.chunkSize), Math.floor(z / this.chunkSize),
    ));
    const localX = x - Math.floor(x / this.chunkSize) * this.chunkSize;
    const localZ = z - Math.floor(z / this.chunkSize) * this.chunkSize;
    let base;
    if (state?.baseY) {
      base = this._sampleGrid(
        state.baseY, this.vertexResolution, localX, localZ,
      );
    } else {
      base = this.heightmap(x, z);
    }
    if (!state) return base;
    return base - this._deformAtLocal(state, localX, localZ);
  }

  depositAt(x, z) {
    const cx = Math.floor(x / this.chunkSize), cz = Math.floor(z / this.chunkSize);
    const state = this.states.get(this._stateKey(cx, cz));
    if (!state) return 0;
    return this._sampleGrid(
      state.deposit, this.depositResolution,
      x - cx * this.chunkSize, z - cz * this.chunkSize,
    );
  }

  _markTerrainDirty(state) {
    this.dirtyTerrainChunks.add(state);
    this.normalDirty.add(state);
  }

  _recomputeNormals(state) {
    if (!state.geometry || !state.baseY) return;
    const n = this.vertexResolution;
    const heights = state.heights;
    const deform = state.deform;
    for (let i = 0; i < heights.length; i++) heights[i] = state.baseY[i] - deform[i];
    const normals = state.geometry.attributes.normal;
    const array = normals.array;
    for (let iz = 0; iz < n; iz++) {
      const z0 = Math.max(0, iz - 1), z1 = Math.min(n - 1, iz + 1);
      for (let ix = 0; ix < n; ix++) {
        const x0 = Math.max(0, ix - 1), x1 = Math.min(n - 1, ix + 1);
        const i = iz * n + ix;
        const hx = (heights[iz * n + x1] - heights[iz * n + x0])
          / (2 * this.spacing);
        const hz = (heights[z1 * n + ix] - heights[z0 * n + ix])
          / (2 * this.spacing);
        const length = Math.hypot(hx, 1, hz);
        array[i * 3] = -hx / length;
        array[i * 3 + 1] = 1 / length;
        array[i * 3 + 2] = -hz / length;
      }
    }
    normals.needsUpdate = true;
  }

  _applyNormalUpdates() {
    for (const state of this.normalDirty) this._recomputeNormals(state);
    this.normalDirty.clear();
  }

  _deformUnderWheel(sample) {
    if (!sample.position || sample.load <= 10) return;
    const state = this._stateAtWorld(sample.position.x, sample.position.z);
    const originX = state.cx * this.chunkSize, originZ = state.cz * this.chunkSize;
    const f = horizontal(sample.forward);
    const s = horizontal(sample.side, 0, 1);
    const tireWidth = Math.max(0.18, sample.tireWidth ?? 0.32);
    const slip = clamp(Math.abs(sample.slipRatio ?? 0), 0, 1);
    const loadFactor = clamp(sample.load / this.nominalWheelLoad, 0.25, 1.5);
    const depth = clamp(
      0.005 + 0.015 * loadFactor * (0.15 + 0.85 * slip), 0.005, 0.02,
    );
    const trackHalf = Math.max(tireWidth * 0.5, this.spacing * 0.55);
    const bermCenter = Math.max(tireWidth, this.spacing * 0.90);
    const bermHalf = Math.max(tireWidth * 0.5, this.spacing * 0.45);
    const n = this.vertexResolution;
    const centerIx = Math.round((sample.position.x - originX) / this.spacing);
    const centerIz = Math.round((sample.position.z - originZ) / this.spacing);
    let changed = false;
    for (let iz = Math.max(0, centerIz - 2); iz <= Math.min(n - 1, centerIz + 2); iz++) {
      const wz = originZ + iz * this.spacing;
      for (let ix = Math.max(0, centerIx - 2); ix <= Math.min(n - 1, centerIx + 2); ix++) {
        const wx = originX + ix * this.spacing;
        const dx = wx - sample.position.x, dz = wz - sample.position.z;
        const longitudinal = dx * f.x + dz * f.z;
        const lateral = dx * s.x + dz * s.z;
        const inLength = Math.abs(longitudinal) <= this.footprintHalfLength;
        if (!inLength) continue;
        const lateralAbs = Math.abs(lateral);
        const i = iz * n + ix;
        if (lateralAbs <= trackHalf) {
          const weight = 1 - 0.20 * (lateralAbs / Math.max(trackHalf, 1e-4));
          const target = depth * weight;
          if (state.deform[i] < target) {
            state.deform[i] = target;
            changed = true;
          }
        } else if (lateralAbs <= bermCenter + bermHalf) {
          const target = depth * 0.30;
          if (state.deform[i] > -target) {
            state.deform[i] = -target;
            changed = true;
          }
        }
      }
    }
    if (!changed) return;
    state.hasDeform = true;
    state.deformTexture.needsUpdate = true;
    this._markTerrainDirty(state);
  }

  _emitFromWheel(sample, dt) {
    if (!sample.position || sample.load <= 20) {
      this.wheelCarry[sample.index ?? 0] = 0;
      return;
    }
    const slip = clamp(Math.abs(sample.slipRatio ?? 0), 0, 1);
    const spin = sample.angularVelocity ?? 0;
    if (slip < 0.02) {
      this.wheelCarry[sample.index ?? 0] = 0;
      return;
    }
    const loadFactor = clamp(sample.load / this.nominalWheelLoad, 0.2, 1.6);
    const active = this.airborneCount + this.levitatorCount;
    const capacityPressure = active > this.maxGrains * 0.85 ? 0.35 : 1;
    const dx = sample.position.x - this.viewPosition.x;
    const dz = sample.position.z - this.viewPosition.z;
    const distance = Math.hypot(dx, dz);
    const distanceLod = distance > 80 ? 0.15 : distance > 55 ? 0.45 : 1;
    const rate = this.baseEmission * loadFactor * Math.pow(slip, 1.35)
      * capacityPressure * distanceLod;
    const index = sample.index ?? 0;
    this.wheelCarry[index] = (this.wheelCarry[index] ?? 0) + rate * dt;
    const available = Math.max(0, this.maxGrains - active - 20);
    let count = Math.min(8, Math.floor(this.wheelCarry[index]), available);
    this.wheelCarry[index] -= Math.floor(this.wheelCarry[index]);
    if (count <= 0) return;
    const forwardSpeed = Math.abs(
      this.vehicleForward.x * this.vehicleVelocity.x
      + this.vehicleForward.z * this.vehicleVelocity.z,
    );
    const surfaceSpeed = Math.max(
      Math.abs(spin * sample.wheelRadius),
      forwardSpeed,
    );
    const ejectSpeed = surfaceSpeed * slip * this.cohesionDrag;
    if (ejectSpeed <= 0) return;
    const spinSign = Math.sign(spin) || Math.sign(sample.slipRatio ?? 0)
      || Math.sign(forwardSpeed) || 1;
    for (let i = 0; i < count; i++) {
      this._spawnGrain(sample, ejectSpeed, spinSign);
    }
  }

  _spawnGrain(sample, ejectSpeed, spinSign) {
    const f = horizontal(sample.forward);
    const s = horizontal(sample.side, 0, 1);
    const normal = sample.normal;
    const up = normal && normal.y > 0.45
      ? { x: normal.x, y: normal.y, z: normal.z }
      : { x: 0, y: 1, z: 0 };
    const ejectSign = -spinSign;
    // Mostly an opposing-side fan, with a smaller low-energy trailing lobe.
    const longFan = Math.random() < 0.82;
    const azimuth = longFan
      ? (Math.random() * 2 - 1) * 1.0
      : Math.PI + (Math.random() * 2 - 1) * 0.55;
    const angle = (
      longFan ? 30 + Math.random() * 30 : 32 + Math.random() * 18
    ) * Math.PI / 180;
    const speed = ejectSpeed * (
      longFan ? 0.75 + Math.random() * 0.55 : 0.25 + Math.random() * 0.35
    );
    let hx = Math.cos(azimuth) * ejectSign * f.x + Math.sin(azimuth) * s.x;
    let hz = Math.cos(azimuth) * ejectSign * f.z + Math.sin(azimuth) * s.z;
    const hLength = Math.hypot(hx, hz) || 1;
    hx /= hLength; hz /= hLength;
    const horizontalSpeed = speed * Math.sin(angle);
    const verticalSpeed = speed * Math.cos(angle);
    const vx = hx * horizontalSpeed + up.x * verticalSpeed;
    const vz = hz * horizontalSpeed + up.z * verticalSpeed;
    const vy = up.y * verticalSpeed;

    const particle = this.particles[this.grainCursor];
    if (particle.state === 1) this.airborneCount--;
    else if (particle.state === 2) this.levitatorCount--;
    const i = this.grainCursor;
    this.grainCursor = (this.grainCursor + 1) % this.maxGrains;
    const along = ejectSign * (longFan ? Math.random() * 0.10 : -Math.random() * 0.04);
    const lateral = (Math.random() - 0.5) * (sample.tireWidth ?? 0.32) * 0.9;
    const x = sample.position.x + f.x * along + s.x * lateral + up.x * 0.03;
    const z = sample.position.z + f.z * along + s.z * lateral + up.z * 0.03;
    const y = sample.position.y + up.y * 0.03;
    particle.state = 1;
    particle.age = 0;
    particle.life = 2.0 + Math.random() * 2.5;
    particle.x = x; particle.y = y; particle.z = z;
    particle.vx = vx; particle.vy = vy; particle.vz = vz;
    particle.levitate = Math.random() < 0.04;
    particle.baseX = x; particle.baseY = y; particle.baseZ = z;
    particle.phase = Math.random() * Math.PI * 2;
    particle.period = 4 + Math.random() * 4;
    particle.amplitude = 0.01 + Math.random() * 0.02;
    particle.driftX = (Math.random() - 0.5) * 0.015;
    particle.driftZ = (Math.random() - 0.5) * 0.015;
    particle.seed = Math.random();
    this.airborneCount++;
    this.grainPositions[i * 3] = x;
    this.grainPositions[i * 3 + 1] = y;
    this.grainPositions[i * 3 + 2] = z;
    const tint = 0.58 + Math.random() * 0.10;
    this.grainColors[i * 3] = tint;
    this.grainColors[i * 3 + 1] = tint * 0.98;
    this.grainColors[i * 3 + 2] = tint * 0.92;
    this.grainSizes[i] = 1.2 + Math.random() * 1.4;
    this.grainAlpha[i] = 0.70;
  }

  _addDeposit(x, z, amount) {
    const state = this._stateAtWorld(x, z);
    const originX = state.cx * this.chunkSize, originZ = state.cz * this.chunkSize;
    const d = this.depositResolution;
    const u = clamp((x - originX) / this.chunkSize, 0, 1) * (d - 1);
    const v = clamp((z - originZ) / this.chunkSize, 0, 1) * (d - 1);
    const x0 = Math.floor(u), z0 = Math.floor(v);
    const x1 = Math.min(d - 1, x0 + 1), z1 = Math.min(d - 1, z0 + 1);
    const fx = u - x0, fz = v - z0;
    const weights = [
      [z0 * d + x0, (1 - fx) * (1 - fz)],
      [z0 * d + x1, fx * (1 - fz)],
      [z1 * d + x0, (1 - fx) * fz],
      [z1 * d + x1, fx * fz],
    ];
    let changed = false;
    for (const [i, weight] of weights) {
      const next = Math.min(this.maxDeposit, state.deposit[i] + amount * weight);
      if (next === state.deposit[i]) continue;
      state.deposit[i] = next;
      state.depositHalf[i] = this._half(next);
      changed = true;
    }
    if (!changed) return;
    state.depositTexture.needsUpdate = true;
    this.dirtyTerrainChunks.add(state);
  }

  _landGrain(particle, i) {
    const ground = this.heightAt(particle.x, particle.z);
    particle.y = ground + 0.006;
    this._addDeposit(particle.x, particle.z, 0.022);
    if (particle.levitate && this.levitatorCount < this.maxLevitators) {
      particle.state = 2;
      particle.age = 0;
      particle.baseX = particle.x;
      particle.baseY = particle.y + 0.008;
      particle.baseZ = particle.z;
      particle.phase = Math.random() * Math.PI * 2;
      particle.period = 4 + Math.random() * 4;
      particle.amplitude = 0.01 + Math.random() * 0.02;
      particle.driftX = (Math.random() - 0.5) * 0.015;
      particle.driftZ = (Math.random() - 0.5) * 0.015;
      this.airborneCount--;
      this.levitatorCount++;
      this.grainPositions[i * 3 + 1] = particle.baseY;
      this.grainAlpha[i] = 0.34;
      return;
    }
    particle.state = 0;
    this.airborneCount--;
    this.grainAlpha[i] = 0;
  }

  _integrateGrains(dt) {
    const positions = this.grainPositions;
    const alpha = this.grainAlpha;
    for (let i = 0; i < this.maxGrains; i++) {
      const particle = this.particles[i];
      if (particle.state === 0) continue;
      if (particle.state === 1) {
        particle.age += dt;
        particle.vy -= LUNAR_GRAVITY * dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.z += particle.vz * dt;
        const ground = this.heightAt(particle.x, particle.z);
        if (particle.y <= ground + 0.006) {
          this._landGrain(particle, i);
          positions[i * 3] = particle.x;
          positions[i * 3 + 1] = particle.y;
          positions[i * 3 + 2] = particle.z;
          continue;
        }
        positions[i * 3] = particle.x;
        positions[i * 3 + 1] = particle.y;
        positions[i * 3 + 2] = particle.z;
        alpha[i] = Math.max(
          0.30, 0.70 - 0.40 * Math.min(1, particle.age / particle.life),
        );
      } else {
        particle.age += dt;
        const t = particle.age;
        particle.x = particle.baseX + particle.driftX * t;
        particle.z = particle.baseZ + particle.driftZ * t;
        particle.y = particle.baseY
          + Math.sin(t * Math.PI * 2 / particle.period + particle.phase) * particle.amplitude;
        positions[i * 3] = particle.x;
        positions[i * 3 + 1] = particle.y;
        positions[i * 3 + 2] = particle.z;
        alpha[i] = 0.34;
      }
    }
  }

  _uploadGrains() {
    const geometry = this.grainGeometry;
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aColor.needsUpdate = true;
    geometry.attributes.aSize.needsUpdate = true;
    geometry.attributes.aAlpha.needsUpdate = true;
  }

  syncVehicle(vehicle, chassis, config, viewPosition) {
    const THREE = this.THREE;
    const rotation = chassis.rotation();
    const bodyQ = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyQ);
    const side = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    const velocity = chassis.linvel();
    this.vehicleForward.copy(forward);
    this.vehicleVelocity = { x: velocity.x, y: velocity.y, z: velocity.z };
    this.nominalWheelLoad = config.mass * config.gravity / 4;
    if (viewPosition) this.viewPosition.copy(viewPosition);
    this.wheelSamples = [];
    for (const wheel of vehicle.wheels) {
      if (!wheel.contactPoint || !wheel.contactNormal || wheel.normalLoad <= 0) continue;
      this.wheelSamples.push({
        index: wheel.meta.index,
        position: wheel.contactPoint,
        normal: wheel.contactNormal,
        forward: wheel.contactForward ?? forward,
        side: wheel.contactSide ?? side,
        angularVelocity: wheel.angularVelocity,
        slipRatio: wheel.slipRatio,
        load: wheel.normalLoad,
        tireWidth: config.tireWidth ?? 0.32,
        wheelRadius: config.wheelRadius ?? 0.44,
      });
    }
  }

  update(dt) {
    if (!(dt > 0)) return;
    this.time += dt;
    for (const sample of this.wheelSamples) {
      this._deformUnderWheel(sample);
      this._emitFromWheel(sample, dt);
    }
    this._integrateGrains(dt);
    this._applyNormalUpdates();
    this._uploadGrains();
  }
}
