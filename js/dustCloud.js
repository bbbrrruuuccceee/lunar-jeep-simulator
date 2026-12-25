// @ts-check

/**
 * Analytical lunar dust-puff system.
 *
 * There are no simulated grains. Each active entity is a soft, expanding
 * cloud whose centre follows a ballistic trajectory. Its radius grows with
 * sqrt(age), its opacity falls as 1 / radius^3, and it dies when that opacity
 * drops below a threshold or when its centre reaches the static terrain.
 *
 * The visual consists of five overlapping billboard sprites per puff. All
 * buffers and puff objects are preallocated and recycled from a fixed pool.
 */

const TAU = Math.PI * 2;
const DEG_TO_RAD = Math.PI / 180;
const MAX_PUFFS = 100;
const SPRITES_PER_PUFF = 5;
const GRAVITY = 1.62;

/** @param {number} value @param {number} low @param {number} high */
function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/** @param {{ x:number, y:number, z:number }} v */
function horizontal(v) {
  const length = Math.hypot(v.x, v.z);
  if (length < 1e-6) return { x: 1, z: 0 };
  return { x: v.x / length, z: v.z / length };
}

/**
 * @typedef {{
 *   x: number, y: number, z: number,
 *   nx: number, ny: number, nz: number,
 *   fx: number, fy: number, fz: number,
 *   sx: number, sy: number, sz: number,
 *   angularVelocity: number,
 *   slipRatio: number,
 *   load: number,
 *   wheelRadius: number,
 *   tireWidth: number,
 *   index: number,
 * }} WheelSample
 *
 * @typedef {{
 *   active: boolean,
 *   age: number,
 *   initialRadius: number,
 *   radius: number,
 *   initialOpacity: number,
 *   opacity: number,
 *   center: { x: number, y: number, z: number },
 *   velocity: { x: number, y: number, z: number },
 * }} Puff
 */

export class DustCloudSystem {
  /**
   * @param {{
   *   THREE: any,
   *   scene: any,
   *   heightAt: (x: number, z: number) => number,
   *   maxPuffs?: number,
   *   viewportHeight?: number,
   * }} options
   */
  constructor({
    THREE, scene, heightAt, maxPuffs = MAX_PUFFS, viewportHeight = 800,
  }) {
    this.THREE = THREE;
    this.scene = scene;
    this.heightAt = heightAt;
    this.maxPuffs = clamp(Math.floor(maxPuffs), 1, MAX_PUFFS);
    this.spritesPerPuff = SPRITES_PER_PUFF;
    this.viewportHeight = Math.max(1, viewportHeight);
    this.gravity = GRAVITY;
    this.nominalWheelLoad = 1000;

    // Physical/art-direction constants. The initial speed itself is always
    // slipRatio * wheelSurfaceSpeed * couplingCoefficient.
    this.couplingCoefficient = 1.0;
    this.coneSpreadDegrees = 40; // full apex angle of the ejection cone
    this.ejectionElevationDegrees = 34;
    this.initialRadius = 0.18;
    this.expansionCoefficient = 0.28;
    this.initialOpacity = 0.22;
    this.minimumOpacity = 0.004;
    this.maximumOpacity = 0.22;
    this.emissionRatePerWheel = 24;
    this.emissionSlipFull = 0.08;
    this.minimumSlip = 0.008;
    this.minimumSurfaceSpeed = 0.05;
    this.minimumLoad = 20;
    this.maximumSpawnsPerWheelPerUpdate = 3;
    this.spriteOpacityFactor = 0.22;

    /** @type {WheelSample[]} */
    this.wheelSamples = [];
    /** @type {Float64Array} */
    this.emissionAccumulators = new Float64Array(8);
    /** @type {Puff[]} */
    this.puffs = [];
    this.cursor = 0;

    // The five offsets are expressed in puff-radius units. They are fixed so
    // each puff reads as one volume rather than as five independent grains.
    this.spriteOffsets = [
      [0.00, 0.00, 0.00],
      [0.42, 0.23, 0.20],
      [-0.36, -0.18, 0.28],
      [0.20, -0.34, -0.30],
      [-0.28, 0.30, -0.26],
    ];
    this.spriteScale = [1.00, 0.92, 0.88, 0.90, 0.86];
    this.spriteAlphaScale = [1.00, 0.82, 0.78, 0.80, 0.76];

    this._createPool();
    this._createRenderable();
  }

  /** @returns {number} */
  get activePuffCount() {
    let count = 0;
    for (const puff of this.puffs) if (puff.active) count++;
    return count;
  }

  /** @param {number} heightInPixels */
  setViewportHeight(heightInPixels) {
    this.viewportHeight = Math.max(1, heightInPixels);
    if (this.material?.uniforms?.uViewportHeight) {
      this.material.uniforms.uViewportHeight.value = this.viewportHeight;
    }
  }

  /**
   * Capture one vehicle's wheel contact state. The dust system remains
   * independent of the physics model: it only reads these samples.
   * @param {any} vehicle
   * @param {any} chassis
   * @param {any} config
   */
  syncVehicle(vehicle, chassis, config) {
    const THREE = this.THREE;
    this.nominalWheelLoad = Math.max(1, (config.mass * config.gravity) / 4);
    const rotation = chassis.rotation();
    const bodyQ = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
    const bodyForward = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyQ);
    const bodySide = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    this.wheelSamples.length = 0;
    for (const wheel of vehicle.wheels) {
      if (!wheel.contactPoint || !wheel.contactNormal || wheel.normalLoad <= 0) continue;
      const forward = wheel.contactForward ?? bodyForward;
      const side = wheel.contactSide ?? bodySide;
      this.wheelSamples.push({
        index: wheel.meta?.index ?? 0,
        x: wheel.contactPoint.x,
        y: wheel.contactPoint.y,
        z: wheel.contactPoint.z,
        nx: wheel.contactNormal.x,
        ny: wheel.contactNormal.y,
        nz: wheel.contactNormal.z,
        fx: forward.x,
        fy: forward.y,
        fz: forward.z,
        sx: side.x,
        sy: side.y,
        sz: side.z,
        angularVelocity: wheel.angularVelocity ?? 0,
        slipRatio: wheel.slipRatio ?? 0,
        load: wheel.normalLoad,
        wheelRadius: config.wheelRadius ?? 0.44,
        tireWidth: config.tireWidth ?? 0.32,
      });
    }
  }

  /**
   * Integrate puffs and emit new clouds from the current wheel samples.
   * @param {number} dt
   */
  update(dt) {
    if (!(dt > 0)) return;
    this._emit(dt);
    this._integrate(dt);
    this._uploadSprites();
  }

  reset() {
    for (const puff of this.puffs) puff.active = false;
    this.cursor = 0;
    this.emissionAccumulators.fill(0);
    this.wheelSamples.length = 0;
    this._uploadSprites();
  }

  dispose() {
    if (this.points) {
      this.scene.remove(this.points);
      this.points.geometry.dispose();
      this.points.material.dispose();
      this.points = null;
    }
  }

  _createPool() {
    const THREE = this.THREE;
    this.puffs = Array.from({ length: this.maxPuffs }, () => ({
      active: false,
      age: 0,
      initialRadius: this.initialRadius,
      radius: this.initialRadius,
      initialOpacity: this.initialOpacity,
      opacity: 0,
      center: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
    }));
  }

  _createRenderable() {
    const THREE = this.THREE;
    const capacity = this.maxPuffs * this.spritesPerPuff;
    this.spriteCapacity = capacity;
    this.positions = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setDrawRange(0, capacity);
    this.geometry = geometry;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0.63, 0.61, 0.57) },
        uViewportHeight: { value: this.viewportHeight },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        uniform float uViewportHeight;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float focal = projectionMatrix[1][1] * uViewportHeight * 0.5;
          gl_PointSize = clamp(aSize * focal / max(0.1, -mv.z), 1.0, 512.0);
          vAlpha = aAlpha;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord - vec2(0.5);
          float r = length(p);
          float soft = 1.0 - smoothstep(0.08, 0.50, r);
          if (soft <= 0.0 || vAlpha <= 0.0) discard;
          gl_FragColor = vec4(uColor, vAlpha * soft);
        }
      `,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.scene.add(this.points);
  }

  /** @param {WheelSample} sample */
  _emitFromWheel(sample, dt) {
    const slip = clamp(Math.abs(sample.slipRatio), 0, 1);
    const surfaceSpeed = Math.abs(sample.angularVelocity * sample.wheelRadius);
    const load = Math.max(0, sample.load);
    if (slip < this.minimumSlip || surfaceSpeed < this.minimumSurfaceSpeed || load < this.minimumLoad) {
      return;
    }
    const loadFactor = clamp(load / this.nominalWheelLoad, 0.20, 1.60);
    const slipFactor = clamp(slip / this.emissionSlipFull, 0, 1);
    const rate = this.emissionRatePerWheel * loadFactor * slipFactor;
    const index = clamp(sample.index, 0, this.emissionAccumulators.length - 1);
    this.emissionAccumulators[index] += rate * dt;
    const spawnCount = Math.min(
      this.maximumSpawnsPerWheelPerUpdate,
      Math.floor(this.emissionAccumulators[index]),
    );
    if (spawnCount <= 0) return;
    this.emissionAccumulators[index] -= spawnCount;
    const initialSpeed = slip * surfaceSpeed * this.couplingCoefficient;
    if (initialSpeed <= 0) return;
    for (let i = 0; i < spawnCount; i++) {
      this._spawnPuff(sample, initialSpeed);
    }
  }

  /** @param {WheelSample} sample @param {number} initialSpeed */
  _spawnPuff(sample, initialSpeed) {
    const THREE = this.THREE;
    const puff = this.puffs[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxPuffs;

    // Contact-surface speed is used only when the wheel is actually moving.
    const random = Math.random;
    const nx = sample.nx, ny = sample.ny, nz = sample.nz;
    const normal = new THREE.Vector3(nx, ny, nz);
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    normal.normalize();

    const horizontalForward = horizontal({ x: sample.fx, y: sample.fy, z: sample.fz });
    const forward = new THREE.Vector3(horizontalForward.x, 0, horizontalForward.z);
    if (forward.lengthSq() < 1e-6) forward.set(1, 0, 0);
    forward.normalize();
    const spinSign = Math.sign(sample.angularVelocity) || Math.sign(sample.slipRatio) || 1;
    const opposite = forward.clone().multiplyScalar(-spinSign);
    const elevation = this.ejectionElevationDegrees * DEG_TO_RAD;
    const baseDirection = new THREE.Vector3(
      opposite.x * Math.cos(elevation) + normal.x * Math.sin(elevation),
      opposite.y * Math.cos(elevation) + normal.y * Math.sin(elevation),
      opposite.z * Math.cos(elevation) + normal.z * Math.sin(elevation),
    );
    if (baseDirection.lengthSq() < 1e-6) baseDirection.copy(normal);
    baseDirection.normalize();

    const right = new THREE.Vector3().crossVectors(baseDirection, normal);
    if (right.lengthSq() < 1e-6) right.set(0, 0, 1);
    right.normalize();
    const bitangent = new THREE.Vector3().crossVectors(baseDirection, right).normalize();
    const halfCone = (this.coneSpreadDegrees * DEG_TO_RAD) * 0.5;
    const cosHalf = Math.cos(halfCone);
    const cosTheta = 1 - random() * (1 - cosHalf);
    const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
    const azimuth = random() * TAU;
    const dir = new THREE.Vector3(
      baseDirection.x * cosTheta
        + (right.x * Math.cos(azimuth) + bitangent.x * Math.sin(azimuth)) * sinTheta,
      baseDirection.y * cosTheta
        + (right.y * Math.cos(azimuth) + bitangent.y * Math.sin(azimuth)) * sinTheta,
      baseDirection.z * cosTheta
        + (right.z * Math.cos(azimuth) + bitangent.z * Math.sin(azimuth)) * sinTheta,
    );
    if (dir.lengthSq() < 1e-8) dir.copy(baseDirection);
    dir.normalize();

    const side = new THREE.Vector3(sample.sx, sample.sy, sample.sz);
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
    side.normalize();
    puff.active = true;
    puff.age = 0;
    puff.initialRadius = this.initialRadius * (0.82 + random() * 0.36);
    puff.radius = puff.initialRadius;
    puff.initialOpacity = this.initialOpacity * (0.82 + random() * 0.18);
    puff.opacity = Math.min(this.maximumOpacity, puff.initialOpacity);
    puff.center.set(
      sample.x + normal.x * 0.08 + side.x * (random() - 0.5) * sample.tireWidth * 0.5,
      sample.y + normal.y * 0.08 + side.y * (random() - 0.5) * sample.tireWidth * 0.5,
      sample.z + normal.z * 0.08 + side.z * (random() - 0.5) * sample.tireWidth * 0.5,
    );
    puff.velocity.copy(dir).multiplyScalar(initialSpeed);
  }

  /** @param {number} dt */
  _emit(dt) {
    const activeSamples = this.wheelSamples;
    for (const sample of activeSamples) {
      this._emitFromWheel(sample, dt);
    }
  }

  /** @param {number} dt */
  _integrate(dt) {
    for (const puff of this.puffs) {
      if (!puff.active) continue;
      puff.age += dt;
      puff.center.x += puff.velocity.x * dt;
      puff.center.y += puff.velocity.y * dt;
      puff.center.z += puff.velocity.z * dt;
      puff.velocity.y -= this.gravity * dt;
      puff.radius = puff.initialRadius + this.expansionCoefficient * Math.sqrt(puff.age);
      puff.opacity = puff.initialOpacity * Math.pow(puff.initialRadius / puff.radius, 3);
      const ground = this.heightAt(puff.center.x, puff.center.z);
      if (puff.center.y <= ground || puff.opacity < this.minimumOpacity) {
        puff.active = false;
      }
    }
  }

  _uploadSprites() {
    let cursor = 0;
    for (const puff of this.puffs) {
      for (let spriteIndex = 0; spriteIndex < this.spritesPerPuff; spriteIndex++) {
        const base = cursor * 3;
        if (!puff.active) {
          this.positions[base] = 0;
          this.positions[base + 1] = -1000;
          this.positions[base + 2] = 0;
          this.sizes[cursor] = 0;
          this.alphas[cursor] = 0;
          cursor++;
          continue;
        }
        const offset = this.spriteOffsets[spriteIndex];
        this.positions[base] = puff.center.x + offset[0] * puff.radius;
        this.positions[base + 1] = puff.center.y + offset[1] * puff.radius;
        this.positions[base + 2] = puff.center.z + offset[2] * puff.radius;
        this.sizes[cursor] = puff.radius * 2 * this.spriteScale[spriteIndex];
        // The five soft sprites overlap; the per-sprite factor keeps the
        // additive visual coverage near the requested 0.15-0.25 peak.
        this.alphas[cursor] = puff.opacity * this.spriteOpacityFactor
          * this.spriteAlphaScale[spriteIndex];
        cursor++;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}
