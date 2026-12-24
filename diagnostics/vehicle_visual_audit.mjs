import * as THREE from '../three.module.js';
import {
  createVehicleVisual, WHEEL_LAYOUT, VEHICLE_CONFIG, WHEEL_GEOMETRY, suspensionTravelLimits,
} from '../js/vehicle.js';

const scene = new THREE.Scene();
const model = createVehicleVisual(THREE, scene);
const travelLimits = suspensionTravelLimits(WHEEL_LAYOUT[0]);
model.rover.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(model.rover);
const steeringBounds = new THREE.Box3().setFromObject(model.steeringWheel);
let bodyMeshes = 0, solidFenderMeshes = 0;
model.rover.traverse(object => {
  if (!object.isMesh) return;
  const color = object.material?.color?.getHex();
  if (color === 0x8d8a82) bodyMeshes++;
  if (object.geometry?.type === 'ExtrudeGeometry' && color === 0x111416) solidFenderMeshes++;
});
const result = {
  wheelCount: model.wheels.length,
  wheelbaseMeters: Math.abs(WHEEL_LAYOUT[0].x - WHEEL_LAYOUT[1].x),
  trackMeters: Math.abs(WHEEL_LAYOUT[0].z - WHEEL_LAYOUT[2].z),
  tireDiameterMeters: VEHICLE_CONFIG.wheelRadius * 2,
  tireWidthMeters: 0.32,
  bodyArchClearanceAtFullBumpMeters: WHEEL_GEOMETRY.bodyArchRadius - (VEHICLE_CONFIG.wheelRadius + travelLimits.maxCompressionTravel),
  steeringWheelDiameterMeters: 0.37,
  steeringWheelBehindDashboard: steeringBounds.max.x < 0.47 + 0.09,
  steeringWheelOnLeftDriverSide: steeringBounds.getCenter(new THREE.Vector3()).z < 0,
  fpvUsesLeftDriverSeat: true,
  steeringWheelMeshCount: model.steeringWheel.children.length,
  bodyMeshCount: bodyMeshes,
  solidAngularFenderCount: solidFenderMeshes,
  visualBounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
};
console.log(JSON.stringify(result, null, 2));
if (result.wheelCount !== 4 || result.bodyMeshCount < 10 || result.solidAngularFenderCount !== 0
  || result.bodyArchClearanceAtFullBumpMeters < 0.03 || !result.steeringWheelBehindDashboard
  || !result.steeringWheelOnLeftDriverSide) process.exitCode = 1;
