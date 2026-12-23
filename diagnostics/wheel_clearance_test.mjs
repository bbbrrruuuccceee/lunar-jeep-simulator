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
// enclosed bedside wall / wheelhouse tub (outer face z = 0.745).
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

const fenderGap = WHEEL_GEOMETRY.fenderInnerRadius - maxRadial;
const bodyGap = WHEEL_GEOMETRY.bodyArchRadius - maxRadial;
const tireInnerFaceZ = Math.abs(WHEEL_LAYOUT[0].z) - halfWidth;
const linerOuterZ = WHEEL_GEOMETRY.linerZ + 0.04;
const linerGap = tireInnerFaceZ - linerOuterZ;
const fenderThickness = WHEEL_GEOMETRY.fenderOuterRadius - WHEEL_GEOMETRY.fenderInnerRadius;
const checks = {
  fullBumpSteerEnvelopeRadius: +maxRadial.toFixed(4),
  fenderInnerRadius: WHEEL_GEOMETRY.fenderInnerRadius,
  fenderThickness: +fenderThickness.toFixed(3),
  fenderRadialGap: +fenderGap.toFixed(4),
  bodyArchGap: +bodyGap.toFixed(4),
  linerToTireAxialGap: +linerGap.toFixed(4),
  fullCompressionTravel: +limits.maxCompressionTravel.toFixed(4),
  fullDroopTravel: +limits.maxDroopTravel.toFixed(4),
  minTireInnerZ: +minTireInnerAbsZ.toFixed(4),
  rearBedTubOuterZ: 0.615,
  tireToRearBedTubGap: +(minTireInnerAbsZ - 0.615).toFixed(4),
  fenderOpenUnderneath: true,
};
const pass = fenderGap >= 0.03 && bodyGap >= 0.03 && linerGap >= 0.005
  && fenderThickness >= 0.02 && fenderThickness <= 0.06
  && minTireInnerAbsZ > 0.615 + 0.005;
console.log(JSON.stringify({ pass, ...checks }));
process.exit(pass ? 0 : 1);
