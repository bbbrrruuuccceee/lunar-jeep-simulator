import * as THREE from '../three.module.js';
import {
  WHEEL_LAYOUT, VEHICLE_CONFIG, WHEEL_GEOMETRY, WHEEL_REST_CENTER_Y,
  suspensionKinematics, suspensionTravelLimits,
} from '../js/vehicle.js';

const R = VEHICLE_CONFIG.wheelRadius;
const halfWidth = WHEEL_GEOMETRY.tireHalfWidth;
const limits = suspensionTravelLimits(WHEEL_LAYOUT[0]);
const steer = VEHICLE_CONFIG.maxSteerAngle;
let maxRadial = 0;
let minTireInnerAbsZ = Infinity;

// Sample the real kinematic tire envelope at full compression and full droop,
// including camber gain and steering lock, around the fixed arch centre.
for (const travel of [-limits.maxCompressionTravel, limits.maxDroopTravel, 0]) {
  const meta = WHEEL_LAYOUT[0];
  const kin = suspensionKinematics(meta, VEHICLE_CONFIG.restLength - travel);
  for (let i = 0; i < 180; i++) {
    const theta = i / 180 * Math.PI * 2;
    for (const z of [-halfWidth, 0, halfWidth]) {
      const p = new THREE.Vector3(Math.cos(theta) * R, Math.sin(theta) * R, z);
      p.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0), kin.camber,
      ));
      for (const s of [-steer, steer]) {
        const q = p.clone().applyQuaternion(new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0), s,
        ));
        const radial = Math.hypot(q.x + kin.hub.x - meta.x, q.y + kin.hub.y - WHEEL_REST_CENTER_Y);
        maxRadial = Math.max(maxRadial, radial);
      }
    }
  }
}

// Rear wheels do not steer; their inner sidewall must stay outboard of the
// narrowed bedside wall / wheelhouse inner face (outer face z = 0.54).
const rearMeta = WHEEL_LAYOUT[1];
for (const travel of [-limits.maxCompressionTravel, limits.maxDroopTravel, 0]) {
  const kin = suspensionKinematics(rearMeta, VEHICLE_CONFIG.restLength - travel);
  for (const z of [-halfWidth, halfWidth]) {
    const p = new THREE.Vector3(0, 0, z)
      .applyQuaternion(new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0), kin.camber,
      ));
    minTireInnerAbsZ = Math.min(minTireInnerAbsZ, Math.abs(p.z + kin.hub.z));
  }
}

const bodyGap = WHEEL_GEOMETRY.bodyArchRadius - maxRadial;
const rearBedInnerZ = 0.54;
const checks = {
  fullBumpSteerEnvelopeRadius: +maxRadial.toFixed(4),
  bodyArchRadius: WHEEL_GEOMETRY.bodyArchRadius,
  bodyArchGap: +bodyGap.toFixed(4),
  fullCompressionTravel: +limits.maxCompressionTravel.toFixed(4),
  fullDroopTravel: +limits.maxDroopTravel.toFixed(4),
  minTireInnerZ: +minTireInnerAbsZ.toFixed(4),
  rearBedInnerZ,
  tireToRearBedInnerGap: +(minTireInnerAbsZ - rearBedInnerZ).toFixed(4),
};
const pass = bodyGap >= 0.03 && minTireInnerAbsZ > rearBedInnerZ + 0.005;
console.log(JSON.stringify({ pass, ...checks }));
process.exit(pass ? 0 : 1);
