import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight,
  applyVehicleProfile, VEHICLE_CONFIG, REGOLITH,
} from '../js/vehicle.js';
import { LunarRegolithSystem } from '../js/regolith.js';

const dt = 1 / 240;
await RAPIER.init();

function makeWorld(mode = 'apollo', heightAt = () => 0, seed = 'soil-test') {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = heightAt;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString(seed), world);
  applyVehicleProfile(mode);
  const startY = vehicleSpawnHeight((x, z) => terrain.heightAt(x, z), 0, 0);
  const { chassis, vehicle } = createVehiclePhysics({ RAPIER, world, startY });
  world.step();
  return { world, terrain, chassis, vehicle, startY };
}

function settle(m, seconds) {
  for (let i = 0; i < seconds * 240; i++) {
    stepVehiclePhysics(THREE, RAPIER, m.world, m.chassis, m.vehicle,
      { throttle: 0, brake: false }, dt, 0);
    m.world.step();
  }
}

const flat = makeWorld('apollo');
settle(flat, 1.0);
const patch = flat.vehicle.wheels[0].contactPatch;
const expectedBearing = REGOLITH.bearingModulus
  + REGOLITH.cohesiveModulus / VEHICLE_CONFIG.tireWidth;
const expectedSinkage = Math.min(patch.sinkage, REGOLITH.trackSinkageM);
const expectedCompaction = VEHICLE_CONFIG.tireWidth * expectedBearing
  * Math.pow(expectedSinkage, REGOLITH.sinkageExponent + 1)
  / (REGOLITH.sinkageExponent + 1);
const phi = REGOLITH.frictionAngle;
const alpha = Math.acos(Math.max(-1, Math.min(1, 1 - expectedSinkage / VEHICLE_CONFIG.wheelRadius)));
const bulldozingFactor = Math.sin(alpha + phi) / (2 * Math.sin(alpha) * Math.cos(phi));
const expectedBulldozing = VEHICLE_CONFIG.tireWidth * bulldozingFactor * (
  2 * expectedSinkage * REGOLITH.cohesion * REGOLITH.bulldozingCohesionCoefficient
  + REGOLITH.bulkDensity * VEHICLE_CONFIG.gravity
    * expectedSinkage * expectedSinkage * REGOLITH.bulldozingDensityCoefficient
);
const staticSpeed = Math.hypot(flat.chassis.linvel().x, flat.chassis.linvel().z);

const patchChecks = {
  calibratedCohesiveModulusUsed: Number.isFinite(patch.compactionResistance)
    && patch.compactionResistance > 0,
  compactionMatchesBekker: Math.abs(patch.compactionResistance - expectedCompaction) < 1e-6,
  bulldozingMatchesModel: Math.abs(patch.bulldozingLimit - expectedBulldozing) < 1e-6,
  effectiveSinkageCalibrated: Math.abs(patch.effectiveSinkage - expectedSinkage) < 1e-9
    && patch.effectiveSinkage <= REGOLITH.trackSinkageM,
  shearDeformationPeakRatio: Math.abs(
    patch.peakRatio - REGOLITH.longitudinalShearDeformation / patch.contactLength,
  ) < 1e-6,
  staticNoCreep: staticSpeed < 0.01,
};

// Drive to generate a live slip and ensure gross traction minus soil
// resistance equals the net force applied to the chassis.
flat.vehicle.captureTrace = true;
for (let i = 0; i < 3 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, flat.world, flat.chassis, flat.vehicle,
    { throttle: 1, brake: false }, dt, 0);
  flat.world.step();
}
const trace = flat.vehicle.lastTrace?.find(entry => entry.index === 0);
const appliedResistance = trace
  ? trace.grossLongitudinalForce - trace.longitudinalForce : null;
const resistanceTraceChecks = {
  moving: Math.hypot(flat.chassis.linvel().x, flat.chassis.linvel().z) > 0.05,
  resistanceApplied: trace && trace.compactionResistance > 0
    && appliedResistance > 0
    && Math.abs(appliedResistance
      - (trace.compactionResistance + trace.bulldozingResistance)) < 1e-6,
  liveSlipMeasured: trace && Math.abs(trace.slipRatio) > 1e-5,
};

// Repeated-pass / deposit cap audit for the visual regolith layer. This is
// deterministic and does not require a renderer or WebGL context.
const scene = new THREE.Scene();
const fakeWorld = {
  chunkSize: 24, resolution: 40, heightAt: () => 0,
  sharedMaterial: new THREE.MeshStandardMaterial(),
};
const regolith = new LunarRegolithSystem({
  THREE, world: fakeWorld, scene, heightmap: () => 0,
});
regolith.nominalWheelLoad = 300;
const wheelSample = {
  index: 0,
  position: { x: 0, y: 0, z: 0 },
  normal: { x: 0, y: 1, z: 0 },
  forward: { x: 1, y: 0, z: 0 },
  side: { x: 0, y: 0, z: 1 },
  load: 300, slipRatio: 0.4, tireWidth: 0.23, wheelRadius: 0.405,
  angularVelocity: 10,
};
regolith._deformUnderWheel(wheelSample);
regolith._deformUnderWheel(wheelSample);
const state = regolith.getState(0, 0);
let maxCompaction = 0;
for (const v of state.deform) if (v > maxCompaction) maxCompaction = v;
for (let i = 0; i < 30; i++) regolith._addDeposit(1, 1, 0.10);
let maxDeposit = 0;
for (const v of state.deposit) if (v > maxDeposit) maxDeposit = v;
const regolithChecks = {
  repeatedPassPermanent: maxCompaction >= 0.0049 && maxCompaction <= 0.0201,
  depositCapEnforced: maxDeposit <= 0.3000001,
  depositRecorded: maxDeposit > 0.25,
  dirtyChunkExposed: regolith.getDirtyTerrainChunks().length > 0,
};

const checks = { ...patchChecks, ...resistanceTraceChecks, ...regolithChecks };
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  staticPatch: {
    loadN: +patch.normalLoad.toFixed(2),
    rigidSinkageM: +patch.sinkage.toFixed(5),
    effectiveSinkageM: +patch.effectiveSinkage.toFixed(5),
    compactionResistanceN: +patch.compactionResistance.toFixed(3),
    bulldozingLimitN: +patch.bulldozingLimit.toFixed(3),
    contactAreaM2: +patch.area.toFixed(5),
    shearPeakRatio: +patch.peakRatio.toFixed(4),
  },
  appliedTrace: trace ? {
    grossLongitudinalN: +trace.grossLongitudinalForce.toFixed(2),
    netLongitudinalN: +trace.longitudinalForce.toFixed(2),
    compactionN: +trace.compactionResistance.toFixed(2),
    bulldozingN: +trace.bulldozingResistance.toFixed(2),
    slipRatio: +trace.slipRatio.toFixed(4),
  } : null,
  repeatedPassRegolith: {
    maxCompactionM: +maxCompaction.toFixed(5),
    maxDeposit: +maxDeposit.toFixed(4),
    dirtyChunks: regolith.getDirtyTerrainChunks().length,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
