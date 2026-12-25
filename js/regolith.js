// @ts-check

/**
 * Lunar regolith interaction module.
 *
 * The module keeps its original public class and method names so the
 * application loader and world integration stay compatible, but the internals
 * are now an analytical dust-puff cloud. There are no grain entities, grain
 * instancing, deposition buffers or terrain-deformation textures.
 *
 * Each puff is a soft expanding cloud. Its centre follows a ballistic
 * trajectory, its radius grows with sqrt(age), its opacity falls as
 * 1 / radius^3, and it dies when opacity drops below a threshold or when its
 * centre reaches the static terrain. The visual is five overlapping billboard
 * sprites per puff, drawn from one pooled Points buffer.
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
 *   seed: number,
 *   stuck: boolean,
 *   center: { x: number, y: number, z: number },
 *   velocity: { x: number, y: number, z: number },
 * }} Puff
 */

export class LunarRegolithSystem {
  /**
   * @param {{
   *   THREE: any,
   *   world: any,
   *   scene: any,
   *   heightmap?: (x: number, z: number) => number,
   *   maxGrains?: number,
   * }} options
   */
  constructor({ THREE, world, scene, heightmap, maxGrains = 4000 }) {
    this.THREE = THREE;
    this.world = world;
    this.scene = scene;
    this.heightmap = heightmap ?? ((x, z) => world.heightAt(x, z));
    // The historical constructor argument is retained for API compatibility;
    // the analytical system is hard-capped at 100 puffs.
    this.maxPuffs = Math.max(
      1,
      Math.min(MAX_PUFFS, Number.isFinite(maxGrains) ? Math.floor(maxGrains) : MAX_PUFFS),
    );
    this.spritesPerPuff = SPRITES_PER_PUFF;
    this.viewportHeight = Math.max(
      1,
      (Number(globalThis.innerHeight) || 800)
        * Math.min(Number(globalThis.devicePixelRatio) || 1, 2),
    );
    this.gravity = GRAVITY;
    this.nominalWheelLoad = 1000;

    // Physical/art-direction constants. Initial speed is always
    // slipRatio * wheelSurfaceSpeed * couplingCoefficient.
    this.couplingCoefficient = 1.5;
    this.coneSpreadDegrees = 40; // full apex angle of the ejection cone
    this.ejectionElevationDegrees = 42;
    this.initialRadius = 0.30;
    this.expansionCoefficient = 0.32;
    this.initialOpacity = 0.60;
    this.minimumOpacity = 0.005;
    this.maximumOpacity = 0.60;
    this.emissionRatePerWheel = 60;
    this.emissionSlipFull = 0.03;
    this.minimumSlip = 0.003;
    this.minimumSurfaceSpeed = 0.03;
    this.minimumLoad = 20;
    this.maximumSpawnsPerWheelPerUpdate = 6;
    this.spriteOpacityFactor = 0.28;

    /** @type {WheelSample[]} */
    this.wheelSamples = [];
    /** @type {Float64Array} */
    this.emissionAccumulators = new Float64Array(8);
    /** @type {Puff[]} */
    this.puffs = [];
    this.cursor = 0;

    // Vehicle interaction state. Only the active visual model contributes
    // raycast targets; fender/chassis materials carry the dirt uniform state.
    this.visualVehicle = null;
    /** @type {any[]} */
    this.dustColliders = [];
    /** @type {any[]} */
    this.dirtMaterials = [];
    /** @type {Set<any>} */
    this.dirtMaterialSet = new Set();
    /** @type {any[]} */
    this.fenderMaterials = [];
    this.raycaster = new THREE.Raycaster();
    this.rayDirection = new THREE.Vector3();
    this.rayOrigin = new THREE.Vector3();
    this.vehicleCenter = new THREE.Vector3();
    this.raycastBudget = 24;
    this.raycastsRemaining = 0;
    this.raycastMaxAge = 2.2;
    this.vehicleCollisionRadius = 5.5;
    this.dirtSmoothing = 1.6;

    // Five fixed offsets in puff-radius units turn one cloud into one volume
    // without introducing particle behaviour.
    this.spriteOffsets = [
      [0.00, 0.00, 0.00],
      [0.48, 0.28, 0.23],
      [-0.42, -0.20, 0.32],
      [0.22, -0.38, -0.34],
      [-0.32, 0.34, -0.30],
    ];
    this.spriteScale = [1.18, 1.06, 0.98, 1.02, 0.96];
    this.spriteAlphaScale = [1.00, 0.82, 0.78, 0.80, 0.76];

    this._createPool();
    this._createRenderable();
  }

  /** Legacy hook retained for the world's chunk lifecycle. */
  attachChunk() {}

  /** Legacy hook retained for the world's chunk lifecycle. */
  detachChunk() {}

  /** Legacy terrain query retained for API compatibility. */
  getDirtyTerrainChunks() {
    return [];
  }

  /**
   * Legacy state accessor retained for API compatibility. The terrain is
   * static, so the deformation/deposition buffers are empty.
   */
  getState() {
    return {
      deform: new Float32Array(0),
      deposit: new Float32Array(0),
      dirty: false,
    };
  }

  /** @param {number} x @param {number} z */
  heightAt(x, z) {
    return this.heightmap(x, z);
  }

  /** Legacy deposit query retained for API compatibility. */
  depositAt() {
    return 0;
  }

  /**
   * Register the visual rover whose fenders/lower chassis receive dust.
   * The existing syncVehicle signature stays unchanged.
   * @param {any} model
   */
  setVehicleModel(model) {
    this.visualVehicle = model ?? null;
    this.dustColliders = [];
    this.fenderMaterials = [];
    if (!model?.rover) return;
    const colliders = [];
    model.rover.traverse((object) => {
      if (!object.isMesh) return;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      let blocksDust = false;
      for (const material of materials) {
        const dirt = material?.userData?.dirt;
        if (dirt) {
          blocksDust = true;
          if (!this.dirtMaterialSet.has(material)) {
            this.dirtMaterialSet.add(material);
            this.dirtMaterials.push(material);
          }
          if (dirt.kind === 'fender'
            && !this.fenderMaterials.includes(material)) {
            this.fenderMaterials.push(material);
          }
        }
        if (material?.userData?.dustCollider) blocksDust = true;
      }
      if (blocksDust) colliders.push(object);
    });
    this.dustColliders = colliders;
    model.rover.updateMatrixWorld(true);
  }

  reset() {
    for (const puff of this.puffs) puff.active = false;
    this.cursor = 0;
    this.emissionAccumulators.fill(0);
    this.wheelSamples.length = 0;
    // The uniform eases back to zero; the next render frames visibly clean it.
    for (const material of this.dirtMaterials) {
      const dirt = material.userData?.dirt;
      if (dirt) dirt.target = 0;
    }
    this._uploadSprites();
  }

  /** Smoothly clean one vehicle's fenders and lower chassis. */
  resetVehicleDirt(model) {
    if (!model?.rover) return;
    for (const puff of this.puffs) puff.active = false;
    this.cursor = 0;
    this.emissionAccumulators.fill(0);
    this._uploadSprites();
    model.rover.traverse((object) => {
      if (!object.isMesh) return;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of materials) {
        const dirt = material?.userData?.dirt;
        if (dirt) dirt.target = 0;
      }
    });
  }

  /**
   * Capture one vehicle's wheel contact state. The dust system only reads
   * these samples and never changes vehicle or terrain physics.
   * @param {any} vehicle
   * @param {any} chassis
   * @param {any} config
   * @param {{ x:number, y:number, z:number }} [viewPosition]
   */
  syncVehicle(vehicle, chassis, config, viewPosition) {
    void viewPosition;
    const THREE = this.THREE;
    this.nominalWheelLoad = Math.max(1, (config.mass * config.gravity) / 4);
    const rotation = chassis.rotation();
    const bodyQ = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
    const bodyForward = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyQ);
    const bodySide = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    this.wheelSamples.length = 0;
    if (this.visualVehicle?.rover) {
      const rover = this.visualVehicle.rover;
      rover.updateMatrixWorld(true);
      this.vehicleCenter.set(rover.position.x, rover.position.y + 0.4, rover.position.z);
    }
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
    this._updateViewportHeight();
    this.raycastsRemaining = this.raycastBudget;
    this._emit(dt);
    this._integrate(dt);
    this._updateDirt(dt);
    this._uploadSprites();
  }

  _updateViewportHeight() {
    const height = Number(globalThis.innerHeight) || 800;
    const pixelRatio = Math.min(Number(globalThis.devicePixelRatio) || 1, 2);
    this.viewportHeight = Math.max(1, height * pixelRatio);
    if (this.material?.uniforms?.uViewportHeight) {
      this.material.uniforms.uViewportHeight.value = this.viewportHeight;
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
      seed: 0,
      stuck: false,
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
    this.seeds = new Float32Array(capacity);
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
    geometry.setAttribute(
      'aSeed',
      new THREE.BufferAttribute(this.seeds, 1).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setDrawRange(0, capacity);
    this.geometry = geometry;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0.68, 0.65, 0.60) },
        uViewportHeight: { value: this.viewportHeight },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute float aSeed;
        uniform float uViewportHeight;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float focal = projectionMatrix[1][1] * uViewportHeight * 0.5;
          gl_PointSize = clamp(aSize * focal / max(0.1, -mv.z), 1.0, 512.0);
          vAlpha = aAlpha;
          vSeed = aSeed;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        varying float vSeed;
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        void main() {
          vec2 p = gl_PointCoord - vec2(0.5);
          float r = length(p);
          float soft = 1.0 - smoothstep(0.04, 0.50, r);
          if (soft <= 0.0 || vAlpha <= 0.0) discard;
          vec2 seedOffset = vec2(vSeed, vSeed * 0.73);
          float cloud = valueNoise(gl_PointCoord * vec2(8.0, 8.0) + seedOffset);
          float grain = valueNoise(gl_PointCoord * vec2(27.0, 27.0) - seedOffset * 0.37);
          float mottled = 0.42 + cloud * 0.28 + grain * 0.34;
          float speckle = smoothstep(0.46, 0.68, grain);
          mottled *= 0.62 + speckle * 0.72;
          gl_FragColor = vec4(uColor, vAlpha * soft * clamp(mottled, 0.0, 1.25));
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
    const random = Math.random;
    const normal = new THREE.Vector3(sample.nx, sample.ny, sample.nz);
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
    puff.stuck = false;
    puff.initialRadius = this.initialRadius * (0.82 + random() * 0.36);
    puff.radius = puff.initialRadius;
    puff.initialOpacity = this.initialOpacity * (0.92 + random() * 0.08);
    puff.opacity = Math.min(this.maximumOpacity, puff.initialOpacity);
    puff.seed = random() * 100;
    puff.center.set(
      sample.x + normal.x * 0.22 + side.x * (random() - 0.5) * sample.tireWidth * 0.5,
      sample.y + normal.y * 0.22 + side.y * (random() - 0.5) * sample.tireWidth * 0.5,
      sample.z + normal.z * 0.22 + side.z * (random() - 0.5) * sample.tireWidth * 0.5,
    );
    puff.velocity.copy(dir).multiplyScalar(initialSpeed);
  }

  /** @param {number} dt */
  _emit(dt) {
    for (const sample of this.wheelSamples) {
      this._emitFromWheel(sample, dt);
    }
  }

  /** @param {number} dt */
  _integrate(dt) {
    for (const puff of this.puffs) {
      if (!puff.active) continue;
      if (!puff.stuck) {
        this._collideWithVehicle(puff, dt);
      }
      puff.age += dt;
      if (!puff.stuck) {
        puff.center.x += puff.velocity.x * dt;
        puff.center.y += puff.velocity.y * dt;
        puff.center.z += puff.velocity.z * dt;
        puff.velocity.y -= this.gravity * dt;
        const ground = this.heightAt(puff.center.x, puff.center.z);
        if (puff.center.y <= ground) {
          puff.active = false;
          continue;
        }
      }
      puff.radius = puff.initialRadius + this.expansionCoefficient * Math.sqrt(puff.age);
      puff.opacity = puff.initialOpacity * Math.pow(puff.initialRadius / puff.radius, 3);
      if (puff.opacity < this.minimumOpacity) puff.active = false;
    }
  }

  /**
   * Swept centre-ray against the active vehicle's fenders/lower chassis.
   * A hit removes the inward normal component, damps the remaining velocity,
   * sticks the cloud to the surface and raises the affected material's dirt
   * target. Raycasts are capped per frame and only run for young puffs near
   * the vehicle.
   * @param {Puff} puff
   * @param {number} dt
   */
  _collideWithVehicle(puff, dt) {
    if (!this.visualVehicle || this.dustColliders.length === 0) return false;
    if (this.raycastsRemaining <= 0 || puff.age > this.raycastMaxAge) return false;
    if (puff.center.distanceToSquared(this.vehicleCenter)
      > this.vehicleCollisionRadius * this.vehicleCollisionRadius) return false;
    const speed = Math.hypot(puff.velocity.x, puff.velocity.y, puff.velocity.z);
    if (speed < 1e-5) return false;

    let bestHit = null;
    let bestDistance = Infinity;
    const cast = (dx, dy, dz, far, verticalOffset = 0) => {
      if (this.raycastsRemaining <= 0) return;
      const length = Math.hypot(dx, dy, dz);
      if (length < 1e-8) return;
      this.rayDirection.set(dx / length, dy / length, dz / length);
      this.raycaster.near = 0;
      this.raycaster.far = Math.max(0.05, far);
      this.rayOrigin.set(puff.center.x, puff.center.y + verticalOffset, puff.center.z);
      this.raycaster.set(this.rayOrigin, this.rayDirection);
      this.raycastsRemaining--;
      const hit = this.raycaster.intersectObjects(this.dustColliders, false)[0];
      if (hit && hit.distance < bestDistance) {
        bestHit = hit;
        bestDistance = hit.distance;
      }
    };

    // 1) Sweep along the actual trajectory.
    cast(
      puff.velocity.x, puff.velocity.y, puff.velocity.z,
      speed * dt + puff.radius * 2.2,
    );
    // 2) A puff beside or under the body can be moving outward/downward while
    // its expanding volume still overlaps the fender. Probe straight out the
    // nearest side so the fender side panels receive dirt as well.
    const side = Math.sign(puff.center.z - this.vehicleCenter.z)
      || Math.sign(puff.velocity.z) || 1;
    cast(0, 0, side, puff.radius * 2.4 + 0.15, puff.radius * 0.55);
    // 3) Underbody rays catch clouds that would otherwise pass up through the
    // bed/floor when their centre is below the chassis.
    if (puff.center.y < this.vehicleCenter.y) {
      const towardX = this.vehicleCenter.x - puff.center.x;
      const towardY = this.vehicleCenter.y - puff.center.y;
      const towardZ = this.vehicleCenter.z - puff.center.z;
      const distance = Math.hypot(towardX, towardY, towardZ);
      if (distance > 1e-3 && distance < this.vehicleCollisionRadius + puff.radius) {
        cast(towardX, towardY, towardZ, distance + puff.radius * 1.2);
      }
    }
    if (!bestHit) return false;

    const hit = bestHit;
    const normal = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      : new this.THREE.Vector3(0, 1, 0);
    if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0);
    const toPuff = new this.THREE.Vector3().subVectors(puff.center, hit.point);
    if (normal.dot(toPuff) < 0) normal.negate();
    normal.normalize();
    const normalSpeed = puff.velocity.dot(normal);
    if (normalSpeed < 0) puff.velocity.addScaledVector(normal, -normalSpeed * 0.85);
    puff.velocity.multiplyScalar(0.22);
    if (puff.velocity.y > 0) puff.velocity.y *= 0.35;
    puff.stuck = true;
    puff.center.copy(hit.point).addScaledVector(normal, 0.015);
    const material = Array.isArray(hit.object.material)
      ? hit.object.material[hit.face?.materialIndex ?? 0]
      : hit.object.material;
    const dirt = material?.userData?.dirt;
    if (dirt) {
      const amount = 0.008 + 0.012 * puff.opacity;
      dirt.target = Math.min(1, dirt.target + amount);
      // A cloud that coats the lower chassis also splashes the fender lips.
      // This keeps the dedicated fender paint dirty even when the ray hits the
      // frame first inside the open wheel arch.
      if (dirt.kind !== 'fender') {
        for (const fenderMaterial of this.fenderMaterials) {
          const fenderDirt = fenderMaterial.userData?.dirt;
          if (fenderDirt) {
            fenderDirt.target = Math.min(1, fenderDirt.target + amount * 0.35);
          }
        }
      }
    }
    return true;
  }

  /** @param {number} dt */
  _updateDirt(dt) {
    const blend = 1 - Math.exp(-dt * this.dirtSmoothing);
    for (const material of this.dirtMaterials) {
      const dirt = material.userData?.dirt;
      if (!dirt) continue;
      dirt.level += (dirt.target - dirt.level) * blend;
      dirt.uniform.value = dirt.level;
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
          this.seeds[cursor] = 0;
          cursor++;
          continue;
        }
        const offset = this.spriteOffsets[spriteIndex];
        this.positions[base] = puff.center.x + offset[0] * puff.radius;
        this.positions[base + 1] = puff.center.y + offset[1] * puff.radius;
        this.positions[base + 2] = puff.center.z + offset[2] * puff.radius;
        this.sizes[cursor] = puff.radius * 2 * this.spriteScale[spriteIndex];
        this.alphas[cursor] = puff.opacity * this.spriteOpacityFactor
          * this.spriteAlphaScale[spriteIndex];
        this.seeds[cursor] = puff.seed + spriteIndex * 7.13;
        cursor++;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aSeed.needsUpdate = true;
  }
}
