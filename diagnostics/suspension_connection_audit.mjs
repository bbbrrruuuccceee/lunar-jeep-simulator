import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, createVehicleVisual, refreshVehicle, vehicleSpawnHeight,
  VEHICLE_CONFIG, WHEEL_LAYOUT, WHEEL_GEOMETRY, suspensionKinematics,
  suspensionTravelLimits,
} from '../js/vehicle.js';

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
world.timestep = 1 / 240;
const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
terrain.heightAt = () => 0;
terrain.addBoulders = () => {};
terrain.createSurface(hashString('connection-audit'), world);
const { chassis, vehicle } = createVehiclePhysics({
  RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
});
world.step();
const model = createVehicleVisual(THREE, new THREE.Scene());
const limits = suspensionTravelLimits(WHEEL_LAYOUT[0]);

const states = [
  { name: 'rest', travel: 0, steer: 0 },
  { name: 'fullCompression', travel: -limits.maxCompressionTravel, steer: 0 },
  { name: 'fullDroop', travel: limits.maxDroopTravel, steer: 0 },
  { name: 'fullLeftLock', travel: 0, steer: VEHICLE_CONFIG.maxSteerAngle },
  { name: 'fullRightLock', travel: 0, steer: -VEHICLE_CONFIG.maxSteerAngle },
];

function beamEnds(THREE, mesh) {
  mesh.updateWorldMatrix(true, false);
  const a = mesh.localToWorld(new THREE.Vector3(0, 0.5, 0));
  const b = mesh.localToWorld(new THREE.Vector3(0, -0.5, 0));
  return [a, b];
}
function pointDistance(a, b) { return a.distanceTo(b); }
function closestPairError(THREE, beam, expectedA, expectedB) {
  const [a, b] = beamEnds(THREE, beam);
  return Math.min(
    Math.max(a.distanceTo(expectedA), b.distanceTo(expectedB)),
    Math.max(a.distanceTo(expectedB), b.distanceTo(expectedA)),
  );
}

let maxJointGap = 0;
let maxWheelHubGap = 0;
let maxSpringGap = 0;
let maxDamperGap = 0;
let maxSteerDeg = 0;
let minBallJointToTireGap = Infinity;
const perState = [];

for (const state of states) {
  for (const wheel of vehicle.wheels) {
    wheel.suspensionLength = VEHICLE_CONFIG.restLength - state.travel;
    wheel.steerAngle = (wheel.meta.index === 0 || wheel.meta.index === 2) ? state.steer : 0;
  }
  refreshVehicle(THREE, model, chassis, vehicle, 0, 0);
  model.rover.updateMatrixWorld(true);
  const rover = model.rover;

  for (const part of rover.userData.suspension) {
    const wheel = part.wheel;
    const kin = suspensionKinematics(wheel, VEHICLE_CONFIG.restLength - state.travel);
    const worldPoint = p => rover.localToWorld(new THREE.Vector3(p.x, p.y, p.z));
    const hub = worldPoint(kin.hub);
    const lowerBall = worldPoint(kin.lowerBallJoint);
    const upperBall = worldPoint(kin.upperBallJoint);
    const upperPivot = worldPoint(kin.upperPivot);
    const shockTop = worldPoint(kin.shockTop);
    const shockBottom = worldPoint(kin.shockBottom);
    const lowerFrontPivot = worldPoint(kin.lowerInnerFront);
    const lowerRearPivot = worldPoint(kin.lowerInnerRear);
    const upperFrontPivot = worldPoint(kin.upperInnerFront);
    const upperRearPivot = worldPoint(kin.upperInnerRear);
    maxJointGap = Math.max(maxJointGap,
      closestPairError(THREE, part.lowerArmFront, lowerFrontPivot, lowerBall),
      closestPairError(THREE, part.lowerArmRear, lowerRearPivot, lowerBall),
      closestPairError(THREE, part.upperArm, upperFrontPivot, upperBall),
      closestPairError(THREE, part.upperArmRear, upperRearPivot, upperBall),
      closestPairError(THREE, part.upright, lowerBall, upperBall),
      closestPairError(THREE, part.hubSpindle, lowerBall, hub),
    );
    maxSpringGap = Math.max(maxSpringGap, closestPairError(THREE, part.coil, shockBottom, shockTop));
    // Damper body top is the chassis mount; rod bottom is the hub mount.
    const bodyEnds = beamEnds(THREE, part.damperBody);
    const rodEnds = beamEnds(THREE, part.damperRod);
    maxDamperGap = Math.max(maxDamperGap,
      Math.min(bodyEnds[0].distanceTo(shockTop), bodyEnds[1].distanceTo(shockTop)),
      Math.min(rodEnds[0].distanceTo(shockBottom), rodEnds[1].distanceTo(shockBottom)),
      part.lowerMount.getWorldPosition(new THREE.Vector3()).distanceTo(shockBottom),
    );
    maxJointGap = Math.max(maxJointGap,
      Math.min(bodyEnds[0].distanceTo(shockTop), bodyEnds[1].distanceTo(shockTop)),
      Math.min(rodEnds[0].distanceTo(shockBottom), rodEnds[1].distanceTo(shockBottom)),
      part.lowerMount.getWorldPosition(new THREE.Vector3()).distanceTo(shockBottom),
    );
    // The wheel group origin must be the exact same solved hub centre.
    const wheelWorld = model.wheels.find(item => item.meta.index === wheel.index)
      .group.getWorldPosition(new THREE.Vector3());
    maxWheelHubGap = Math.max(maxWheelHubGap, wheelWorld.distanceTo(hub));
    minBallJointToTireGap = Math.min(
      minBallJointToTireGap,
      Math.abs(wheel.z) - WHEEL_GEOMETRY.tireHalfWidth - Math.abs(kin.lowerBallJoint.z),
      Math.abs(wheel.z) - WHEEL_GEOMETRY.tireHalfWidth - Math.abs(kin.upperBallJoint.z),
    );
  }
  maxSteerDeg = Math.max(maxSteerDeg,
    Math.max(...vehicle.wheels.map(w => Math.abs(w.steerAngle))) * 180 / Math.PI);
  perState.push({ name: state.name, travel: +state.travel.toFixed(4) });
}

const checks = {
  allJointsCoincide: maxJointGap < 1e-4,
  wheelHubMatchesKinematics: maxWheelHubGap < 1e-4,
  springEndpointsMatchKinematics: maxSpringGap < 1e-4,
  damperEndpointsMatchKinematics: maxDamperGap < 1e-4,
  fullSteeringLock: maxSteerDeg >= 38.5,
  ballJointsInboardOfTire: minBallJointToTireGap >= 0,
  physicalDroopDerivedFromShock: limits.maxDroopTravel > 0.04 && limits.maxDroopTravel < 0.09,
  physicalCompressionDerivedFromShock: limits.maxCompressionTravel > 0.15 && limits.maxCompressionTravel < 0.30,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  metrics: {
    maxJointGapMeters: +maxJointGap.toExponential(2),
    maxWheelHubGapMeters: +maxWheelHubGap.toExponential(2),
    maxSpringGapMeters: +maxSpringGap.toExponential(2),
    maxDamperGapMeters: +maxDamperGap.toExponential(2),
    maxSteerLockDeg: +maxSteerDeg.toFixed(2),
    minBallJointToTireGap: +minBallJointToTireGap.toFixed(4),
    fullCompressionTravel: +limits.maxCompressionTravel.toFixed(4),
    fullDroopTravel: +limits.maxDroopTravel.toFixed(4),
    shockMinLength: +limits.shockMinLength.toFixed(4),
    shockMaxLength: +limits.shockMaxLength.toFixed(4),
    states: perState,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
