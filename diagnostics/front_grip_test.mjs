import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight, VEHICLE_CONFIG,
  getGripMode, setGripMode,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();
setGripMode(process.env.GRIP_MODE || 'simulation');

function makeWorld() {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('front-grip-test'), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  return { world, terrain, chassis, vehicle };
}

function measureFront(vehicle) {
  const front = [vehicle.wheels[0], vehicle.wheels[2]];
  const rear = [vehicle.wheels[1], vehicle.wheels[3]];
  const frontN = front.reduce((s, w) => s + w.normalLoad, 0);
  const rearN = rear.reduce((s, w) => s + w.normalLoad, 0);
  const lateral = front.reduce((s, w) => s + Math.abs(w.lateralForce), 0);
  const longitudinal = front.reduce((s, w) => s + Math.abs(w.longitudinalForce), 0);
  const slip = Math.max(...front.map(w => Math.abs(w.slipAngle)));
  const utilization = Math.max(...front.map(w => {
    const limit = VEHICLE_CONFIG.tireMu * w.normalLoad;
    return limit > 0 ? Math.hypot(w.longitudinalForce, w.lateralForce) / limit : 0;
  }));
  const contact = front.every(w => w.normalLoad > 10) ? 1 : 0;
  return { frontN, rearN, lateral, longitudinal, slip, utilization, contact };
}

// Static front/rear balance.
const rest = makeWorld();
for (let i = 0; i < 2 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, rest.world, rest.chassis, rest.vehicle,
    { throttle: 0, brake: false }, dt, 0);
  rest.world.step();
}
const restMeasure = measureFront(rest.vehicle);

function runSpeed(kmh, steer) {
  const { world, terrain, chassis, vehicle } = makeWorld();
  const v0 = kmh / 3.6;
  chassis.setLinvel({ x: v0, y: 0, z: 0 }, true);
  for (const wheel of vehicle.wheels) wheel.angularVelocity = v0 / VEHICLE_CONFIG.wheelRadius;
  const sums = { frontN: 0, rearN: 0, lateral: 0, longitudinal: 0, slip: 0, utilization: 0, contact: 0 };
  let steps = 0;
  for (let i = 0; i < 2 * 240; i++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, steer);
    world.step();
    const p = chassis.translation();
    terrain.updateAround(p.x, p.z, world);
    if (i >= 240) {
      const m = measureFront(vehicle);
      sums.frontN += m.frontN; sums.rearN += m.rearN;
      sums.lateral += m.lateral; sums.longitudinal += m.longitudinal;
      sums.slip = Math.max(sums.slip, m.slip);
      sums.utilization = Math.max(sums.utilization, m.utilization);
      sums.contact += m.contact;
      steps++;
    }
  }
  return {
    kmh,
    steer,
    frontNormalLoadN: +(sums.frontN / steps).toFixed(0),
    rearNormalLoadN: +(sums.rearN / steps).toFixed(0),
    frontLateralForceN: +(sums.lateral / steps).toFixed(0),
    frontLongitudinalForceN: +(sums.longitudinal / steps).toFixed(0),
    maxFrontSlipAngleRad: +sums.slip.toFixed(3),
    maxFrictionUtilization: +sums.utilization.toFixed(2),
    frontContactFraction: +(sums.contact / steps).toFixed(2),
  };
}

const dynamic = [20, 30, 40, 50].map(kmh => runSpeed(kmh, 0.25));
const totalWeight = VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity;
const checks = {
  staticFrontBalance: restMeasure.frontN > restMeasure.rearN * 0.75
    && restMeasure.frontN > totalWeight * 0.40 && restMeasure.frontN < totalWeight * 0.60,
  frontLoadDoesNotCollapse: dynamic.every(r => r.frontNormalLoadN > totalWeight * 0.23
    && r.frontNormalLoadN < totalWeight * 0.55),
  frontLateralForceAvailable: dynamic.every(r => r.frontLateralForceN > totalWeight * 0.20),
  frictionCircleRespected: dynamic.every(r => r.maxFrictionUtilization <= 1.02),
  frontTiresStayInContact: dynamic.every(r => r.frontContactFraction >= 0.95),
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  static: {
    frontNormalLoadN: +restMeasure.frontN.toFixed(0),
    rearNormalLoadN: +restMeasure.rearN.toFixed(0),
    frontShare: +(restMeasure.frontN / (restMeasure.frontN + restMeasure.rearN)).toFixed(3),
  },
  dynamic,
  config: {
    gripMode: getGripMode(),
    tireMu: VEHICLE_CONFIG.tireMu,
    tireLongitudinalMu: VEHICLE_CONFIG.tireLongitudinalMu,
    lateralStiffness: VEHICLE_CONFIG.lateralStiffness,
    longitudinalStiffness: VEHICLE_CONFIG.longitudinalStiffness,
    lateralRelaxationHz: VEHICLE_CONFIG.lateralRelaxationHz,
    frontDriveShare: VEHICLE_CONFIG.frontDriveShare,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
