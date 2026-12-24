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

function makeWorld(heightAt = () => 0, seed = 'drivetrain-test') {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = heightAt;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString(seed), world);
  const startY = vehicleSpawnHeight((x, z) => terrain.heightAt(x, z), 0, 0);
  const { chassis, vehicle } = createVehiclePhysics({ RAPIER, world, startY });
  world.step();
  return { world, terrain, chassis, vehicle, startY };
}

// 1. Flat 0 -> 30 km/h acceleration from the 5 kW power-only drivetrain.
//    Torque is P / omega; there is no wheel-torque, wheel-speed or traction-control cap.
const accel = makeWorld();
accel.vehicle.captureTrace = true;
let t30 = null;
const accelStats = { steps: 0, rearSlip: 0, maxRearSlip: 0, rearN: 0, frontN: 0, driveForce: 0, rearLateral: 0, maxUtil: 0, maxWheelPower: 0 };
for (let i = 0; i < 20 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, accel.world, accel.chassis, accel.vehicle,
    { throttle: 1, brake: false }, dt, 0);
  let stepWheelPower = 0;
  for (const wheel of accel.vehicle.wheels) {
    const entry = accel.vehicle.lastTrace?.find(item => item.index === wheel.meta.index);
    if (entry) stepWheelPower += entry.motorTorque * wheel.angularVelocity;
  }
  accelStats.maxWheelPower = Math.max(accelStats.maxWheelPower, stepWheelPower);
  accel.world.step();
  const p = accel.chassis.translation();
  accel.terrain.updateAround(p.x, p.z, accel.world);
  const v = accel.chassis.linvel();
  if (t30 === null && Math.hypot(v.x, v.z) >= 30 / 3.6) t30 = i / 240;
  if (i > 60) {
    const rear = accel.vehicle.wheels.filter(w => w.meta.index === 1 || w.meta.index === 3);
    const front = accel.vehicle.wheels.filter(w => w.meta.index === 0 || w.meta.index === 2);
    const rearSlip = Math.max(...rear.map(w => Math.abs(w.slipRatio)));
    accelStats.maxRearSlip = Math.max(accelStats.maxRearSlip, rearSlip);
    accelStats.rearSlip += rearSlip;
    accelStats.rearN += rear.reduce((s, w) => s + w.normalLoad, 0);
    accelStats.frontN += front.reduce((s, w) => s + w.normalLoad, 0);
    accelStats.driveForce += accel.vehicle.wheels.reduce((s, w) => s + w.longitudinalForce, 0);
    for (const w of accel.vehicle.wheels) {
      const limit = VEHICLE_CONFIG.tireMu * w.normalLoad;
      if (limit > 0) {
        accelStats.maxUtil = Math.max(accelStats.maxUtil,
          Math.hypot(w.longitudinalForce, w.lateralForce) / limit);
      }
    }
    accelStats.steps++;
  }
}
const accelResult = {
  timeTo30Kmh: t30 === null ? null : +t30.toFixed(2),
  averageRearSlipRatio: +(accelStats.rearSlip / accelStats.steps).toFixed(3),
  maxRearSlipRatio: +accelStats.maxRearSlip.toFixed(3),
  frontNormalLoadN: Math.round(accelStats.frontN / accelStats.steps),
  rearNormalLoadN: Math.round(accelStats.rearN / accelStats.steps),
  driveForceN: Math.round(accelStats.driveForce / accelStats.steps),
  maxWheelPowerW: Math.round(accelStats.maxWheelPower),
  maxFrictionUtilization: +accelStats.maxUtil.toFixed(2),
};

// 2. Full-throttle 30% slope climb (crater-rim equivalent).
const slope = makeWorld((x) => (x > 1 ? (x - 1) * 0.30 : 0), 'rim-climb');
const climbStats = { steps: 0, rearSlip: 0, maxRearSlip: 0, rearN: 0, driveForce: 0, maxUtil: 0 };
for (let i = 0; i < 5 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, slope.world, slope.chassis, slope.vehicle,
    { throttle: 1, brake: false }, dt, 0);
  slope.world.step();
  const p = slope.chassis.translation();
  slope.terrain.updateAround(p.x, p.z, slope.world);
  if (i > 120) {
    const rear = slope.vehicle.wheels.filter(w => w.meta.index === 1 || w.meta.index === 3);
    const slip = Math.max(...rear.map(w => Math.abs(w.slipRatio)));
    climbStats.maxRearSlip = Math.max(climbStats.maxRearSlip, slip);
    climbStats.rearSlip += slip;
    climbStats.rearN += rear.reduce((s, w) => s + w.normalLoad, 0);
    climbStats.driveForce += slope.vehicle.wheels.reduce((s, w) => s + w.longitudinalForce, 0);
    for (const w of slope.vehicle.wheels) {
      const limit = VEHICLE_CONFIG.tireMu * w.normalLoad;
      if (limit > 0) {
        climbStats.maxUtil = Math.max(climbStats.maxUtil,
          Math.hypot(w.longitudinalForce, w.lateralForce) / limit);
      }
    }
    climbStats.steps++;
  }
}
const sp = slope.chassis.translation(), sv = slope.chassis.linvel();
const climbResult = {
  finalX: +sp.x.toFixed(1),
  heightGained: +(sp.y - slope.startY).toFixed(2),
  speedKmh: +(Math.hypot(sv.x, sv.z) * 3.6).toFixed(1),
  averageRearSlipRatio: +(climbStats.rearSlip / climbStats.steps).toFixed(3),
  maxRearSlipRatio: +climbStats.maxRearSlip.toFixed(3),
  rearNormalLoadN: Math.round(climbStats.rearN / climbStats.steps),
  driveForceN: Math.round(climbStats.driveForce / climbStats.steps),
  maxFrictionUtilization: +climbStats.maxUtil.toFixed(2),
};

// 3. Combined slip cornering under power: rear must keep lateral grip while driving.
const corner = makeWorld();
{
  const v0 = 30 / 3.6;
  corner.chassis.setLinvel({ x: v0, y: 0, z: 0 }, true);
  for (const wheel of corner.vehicle.wheels) wheel.angularVelocity = v0 / VEHICLE_CONFIG.wheelRadius;
}
const cornerStats = { steps: 0, lateral: 0, longitudinal: 0, normal: 0, maxSlip: 0, maxUtil: 0 };
for (let i = 0; i < 2 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, corner.world, corner.chassis, corner.vehicle,
    { throttle: 1, brake: false }, dt, 0.25);
  corner.world.step();
  const p = corner.chassis.translation();
  corner.terrain.updateAround(p.x, p.z, corner.world);
  if (i >= 240) {
    const rear = corner.vehicle.wheels.filter(w => w.meta.index === 1 || w.meta.index === 3);
    cornerStats.lateral += rear.reduce((s, w) => s + Math.abs(w.lateralForce), 0);
    cornerStats.longitudinal += rear.reduce((s, w) => s + Math.abs(w.longitudinalForce), 0);
    cornerStats.normal += rear.reduce((s, w) => s + w.normalLoad, 0);
    cornerStats.maxSlip = Math.max(cornerStats.maxSlip, ...rear.map(w => Math.abs(w.slipRatio)));
    for (const w of rear) {
      const limit = VEHICLE_CONFIG.tireMu * w.normalLoad;
      if (limit > 0) cornerStats.maxUtil = Math.max(cornerStats.maxUtil,
        Math.hypot(w.lateralForce, w.longitudinalForce) / limit);
    }
    cornerStats.steps++;
  }
}
const cornerResult = {
  rearLateralForceN: Math.round(cornerStats.lateral / cornerStats.steps),
  rearLongitudinalForceN: Math.round(cornerStats.longitudinal / cornerStats.steps),
  rearNormalLoadN: Math.round(cornerStats.normal / cornerStats.steps),
  maxRearSlipRatio: +cornerStats.maxSlip.toFixed(3),
  maxFrictionUtilization: +cornerStats.maxUtil.toFixed(2),
};

const checks = {
  acceleratesTo30Realistically: t30 !== null && t30 > 8 && t30 < 18,
  rearStaysPlantedUnderPower: accelResult.rearNormalLoadN > 1150 && accelResult.rearNormalLoadN > accelResult.frontNormalLoadN,
  rearSlipRespondsToGripMode: getGripMode() === 'realistic'
    ? accelResult.maxRearSlipRatio > 0.3
    : accelResult.averageRearSlipRatio >= 0
      && accelResult.averageRearSlipRatio < 0.12 && accelResult.maxRearSlipRatio < 0.35,
  powerOnlyDrivetrain: !['maxTotalWheelTorque', 'maxWheelAngularSpeed', 'maxSpeed',
    'tractionControlThreshold'].some(key => key in VEHICLE_CONFIG),
  noRockReactionCap: !('rockReactionCap' in VEHICLE_CONFIG),
  wheelPowerRespectsRating: accelResult.maxWheelPowerW > VEHICLE_CONFIG.maxDrivePower * 0.5
    && accelResult.maxWheelPowerW <= VEHICLE_CONFIG.maxDrivePower * 1.03,
  frictionCircleRespected: accelResult.maxFrictionUtilization <= 1.02
    && climbResult.maxFrictionUtilization <= 1.02,
  climbsSlopeSteadily: climbResult.heightGained > 1.0 && climbResult.speedKmh > 5,
  slopeRearPlanted: climbResult.rearNormalLoadN > 1000,
  rearKeepsLateralGripUnderPower: cornerResult.rearLateralForceN > 300
    && cornerResult.rearLongitudinalForceN > 200 && cornerResult.maxFrictionUtilization <= 1.02,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  acceleration0to30: accelResult,
  slopeClimb30Percent: climbResult,
  corneringUnderPower30Kmh: cornerResult,
  drivetrain: {
    gripMode: getGripMode(),
    tireMu: VEHICLE_CONFIG.tireMu,
    tireLongitudinalMu: VEHICLE_CONFIG.tireLongitudinalMu,
    frontDriveShare: VEHICLE_CONFIG.frontDriveShare,
    rearDriveShare: 1 - VEHICLE_CONFIG.frontDriveShare,
    maxDrivePower: VEHICLE_CONFIG.maxDrivePower,
    nominalHorsepower: +(VEHICLE_CONFIG.maxDrivePower / 745.7).toFixed(1),
    powerPerWheelW: +(VEHICLE_CONFIG.maxDrivePower / 4).toFixed(0),
    maxWheelTorqueCap: VEHICLE_CONFIG.maxTotalWheelTorque ?? null,
    maxWheelSpeedCap: VEHICLE_CONFIG.maxWheelAngularSpeed ?? null,
    tractionControl: 'none',
    tirePeakSlipRatio: VEHICLE_CONFIG.tirePeakSlipRatio,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
