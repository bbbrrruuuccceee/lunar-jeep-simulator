import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight,
  VEHICLE_CONFIG, REGOLITH,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();

function makeWorld(mass) {
  VEHICLE_CONFIG.mass = mass;
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString(`contact-grip-${mass}`), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  for (let i = 0; i < 2 * 240; i++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 0, brake: false }, dt, 0);
    world.step();
  }
  const wheels = vehicle.wheels.map(wheel => ({
    normalLoad: wheel.normalLoad,
    patch: { ...wheel.contactPatch },
  }));
  return { world, terrain, chassis, vehicle, wheels };
}

function averagePatch(wheels) {
  const count = wheels.length;
  const patch = {
    normalLoad: wheels.reduce((sum, w) => sum + w.normalLoad, 0) / count,
    area: wheels.reduce((sum, w) => sum + w.patch.area, 0) / count,
    pressure: wheels.reduce((sum, w) => sum + w.patch.pressure, 0) / count,
    longitudinalLimit: wheels.reduce((sum, w) => sum + w.patch.longitudinalLimit, 0) / count,
    lateralLimit: wheels.reduce((sum, w) => sum + w.patch.lateralLimit, 0) / count,
    sinkage: wheels.reduce((sum, w) => sum + w.patch.sinkage, 0) / count,
  };
  return patch;
}

const lowMass = makeWorld(1000);
const low = averagePatch(lowMass.wheels);
const highMass = makeWorld(2000);
const high = averagePatch(highMass.wheels);
VEHICLE_CONFIG.mass = 2000;

const tanPhi = Math.tan(REGOLITH.frictionAngle);
const shearLimit = patch => patch.area * (REGOLITH.cohesion + patch.pressure * tanPhi);
const liveWheelPatches = highMass.vehicle.wheels.every(wheel => {
  const patch = wheel.contactPatch;
  return patch && patch.area > 0 && patch.pressure > 0
    && patch.longitudinalLimit > 0 && patch.lateralLimit > 0
    && patch.fraction >= REGOLITH.minContactFraction && patch.fraction <= 1
    && Number.isFinite(patch.roughness) && Number.isFinite(patch.peakRatio);
});

const checks = {
  noGlobalGripCoefficient: !('tireMu' in VEHICLE_CONFIG)
    && !('tireLongitudinalMu' in VEHICLE_CONFIG)
    && !('GRIP_MODES' in VEHICLE_CONFIG),
  contactPatchIsLive: liveWheelPatches,
  lateralLimitComputedFromPatch: highMass.vehicle.wheels.every(wheel =>
    Math.abs(wheel.contactPatch.lateralLimit
      - shearLimit({ ...wheel.contactPatch, pressure: wheel.contactPatch.pressure }))
      <= Math.max(0.1, wheel.contactPatch.lateralLimit * 0.01)),
  areaGrowsWithNormalLoad: high.area > low.area * 1.1
    && high.longitudinalLimit > low.longitudinalLimit * 1.2
    && high.sinkage > low.sinkage,
  lateralGripComputed: high.lateralLimit > 0
    && Math.abs(high.lateralLimit - high.longitudinalLimit) < Math.max(0.1, high.lateralLimit * 0.01),
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  lowMass: { load: low.normalLoad, ...low },
  highMass: { load: high.normalLoad, ...high },
  sample: highMass.vehicle.wheels.map(wheel => wheel.contactPatch),
  regolith: REGOLITH,
}, null, 2));
process.exit(pass ? 0 : 1);
