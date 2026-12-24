import * as THREE from '../three.module.js';
import {
  getSuspensionModel, suspensionKinematics, VEHICLE_CONFIG, WHEEL_LAYOUT,
  WHEEL_GEOMETRY, WHEEL_REST_CENTER_Y, createVehicleVisual, suspensionTravelLimits,
  staticSuspensionSag, BODY_COLLIDER_LAYOUT,
} from '../js/vehicle.js';

const rest = VEHICLE_CONFIG.restLength;
const sample = (model, travel) => model.kinematics(
  WHEEL_LAYOUT[0], rest - travel, WHEEL_REST_CENTER_Y,
);
const dw = getSuspensionModel('doubleWishbone');
const mp = getSuspensionModel('macPherson');
const leaf = getSuspensionModel('leafSpring');
const limits = suspensionTravelLimits(WHEEL_LAYOUT[0]);

const dwDroop = sample(dw, -limits.maxDroopTravel), dwRest = sample(dw, 0);
const dwBump = sample(dw, limits.maxCompressionTravel);
const dwFullDroop = sample(dw, -limits.maxDroopTravel);
const dwFullBump = sample(dw, limits.maxCompressionTravel);
const mpDroop = sample(mp, -limits.maxDroopTravel), mpRest = sample(mp, 0);
const mpBump = sample(mp, limits.maxCompressionTravel);
const leafRest = sample(leaf, 0), leafBump = sample(leaf, 0.20);

const dwCamberChange = Math.abs(dwBump.camber - dwDroop.camber) * 180 / Math.PI;
const dwRestCamberDeg = dwRest.camber * 180 / Math.PI;
const dwFullBumpCamberDeg = dwFullBump.camber * 180 / Math.PI;
const dwFullDroopCamberDeg = dwFullDroop.camber * 180 / Math.PI;
const armRatio = dwRest.upperArmLength / dwRest.lowerArmLength;
const pivotHeightDiff = dwRest.upperPivot.y - dwRest.lowerPivot.y;
const mpCamberChange = Math.abs(mpBump.camber - mpDroop.camber) * 180 / Math.PI;
const dwMotionRange = Math.max(dwBump.motionRatio, dwRest.motionRatio, dwDroop.motionRatio)
  - Math.min(dwBump.motionRatio, dwRest.motionRatio, dwDroop.motionRatio);
const mpMotionRange = Math.max(mpBump.motionRatio, mpRest.motionRatio, mpDroop.motionRatio)
  - Math.min(mpBump.motionRatio, mpRest.motionRatio, mpDroop.motionRatio);

// Leaf pack hysteresis and asymmetric damping must be real force-law behavior.
const leafForceCompression = leaf.axleForce(0.12, 0.4, 1 / 240);
const leafForceRebound = leaf.axleForce(0.12, -0.4, 1 / 240);
const leafWrap = leaf.axleWrapTorque(200);

// Stance: tire outer face should sit 5-10 cm outside the body side panel.
const tireOuterFace = Math.abs(WHEEL_LAYOUT[0].z) + WHEEL_GEOMETRY.tireHalfWidth;
const bodySideOuter = 0.921 + 0.055 / 2;
const wheelProtrusion = tireOuterFace - bodySideOuter;

// Skid-plate ground clearance uses the current collider envelope.
const skidFloor = BODY_COLLIDER_LAYOUT.parts.find(part => part.name === 'skidFloor');
const skidFloorBottom = skidFloor.at[1] - skidFloor.half[1];
const rideHeight = -(VEHICLE_CONFIG.connectionY - VEHICLE_CONFIG.restLength - VEHICLE_CONFIG.wheelRadius)
  + skidFloorBottom - staticSuspensionSag();

// Visual suspension parts exist for all four corners.
const model = createVehicleVisual(THREE, new THREE.Scene());
const suspensionParts = model.rover.userData.suspension?.length ?? 0;

const checks = {
  doubleWishboneUnequalArms: armRatio >= 0.60 && armRatio <= 0.75,
  doubleWishbonePivotGeometry: pivotHeightDiff >= 0.25
    && dwRest.upperPivot.z < dwRest.lowerPivot.z,
  doubleWishboneCamberAtFullBump: dwFullBumpCamberDeg <= -2 && dwFullBumpCamberDeg >= -5.0,
  doubleWishboneCamberAtFullDroop: dwFullDroopCamberDeg >= -2.5 && dwFullDroopCamberDeg <= 0.5,
  doubleWishboneCasterAndKpi: Number.isFinite(dwRest.caster) && Number.isFinite(dwRest.kpi)
    && dwRest.caster * 180 / Math.PI > 5 && dwRest.kpi * 180 / Math.PI > 5,
  doubleWishboneMotionRatioChanges: dwMotionRange > 0.005,
  doubleWishboneTrackScrub: Math.abs(dwBump.trackChange) > 0.003,
  doubleWishboneHasInstantCenter: Number.isFinite(dwRest.instantCenter?.y) && Number.isFinite(dwRest.rollCenterHeight),
  macPhersonDiffersFromDoubleWishbone: Math.abs(dwCamberChange - mpCamberChange) > 0.3
    && Math.abs(dwRest.motionRatio - mpRest.motionRatio) > 0.002,
  leafSpringIsAxleType: Math.abs(leafBump.camber) < 1e-9 && Math.abs(leafRest.motionRatio - 1) < 1e-9,
  leafSpringHysteresisAndAsymmetry: Math.abs(leafForceCompression - leafForceRebound) > 200,
  leafSpringAxleWrap: Number.isFinite(leafWrap) && Math.abs(leafWrap) > 0,
  rideHeightTarget: rideHeight >= 0.55 && rideHeight <= 0.65,
  targetStanceProtrusion: wheelProtrusion >= 0.045 && wheelProtrusion <= 0.10,
  visibleSuspensionOnAllWheels: suspensionParts === 4,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  metrics: {
    dwCamberDeg: +(dwRest.camber * 180 / Math.PI).toFixed(2),
    dwCamberFullBumpDeg: +dwFullBumpCamberDeg.toFixed(2),
    dwCamberFullDroopDeg: +dwFullDroopCamberDeg.toFixed(2),
    dwCamberFullStrokesDeg: +dwCamberChange.toFixed(2),
    dwArmLengths: [+dwRest.lowerArmLength.toFixed(3), +dwRest.upperArmLength.toFixed(3)],
    dwUpperToLowerArmRatio: +armRatio.toFixed(3),
    dwPivotHeightDifference: +pivotHeightDiff.toFixed(3),
    dwCasterDeg: +(dwRest.caster * 180 / Math.PI).toFixed(2),
    dwKpiDeg: +(dwRest.kpi * 180 / Math.PI).toFixed(2),
    dwMotionRatio: [+dwDroop.motionRatio.toFixed(3), +dwRest.motionRatio.toFixed(3), +dwBump.motionRatio.toFixed(3)],
    dwTrackChange: +dwBump.trackChange.toFixed(4),
    dwRollCenterHeight: +dwRest.rollCenterHeight.toFixed(3),
    mpCamberFullStrokesDeg: +mpCamberChange.toFixed(2),
    mpMotionRatio: [+mpDroop.motionRatio.toFixed(3), +mpRest.motionRatio.toFixed(3), +mpBump.motionRatio.toFixed(3)],
    leafForceCompression: Math.round(leafForceCompression),
    leafForceRebound: Math.round(leafForceRebound),
    leafWrapTorque: +leafWrap.toFixed(2),
    tireOuterFace: +tireOuterFace.toFixed(3),
    bodySideOuter: +bodySideOuter.toFixed(3),
    wheelProtrusion: +wheelProtrusion.toFixed(3),
    rideHeight: +rideHeight.toFixed(3),
    suspensionParts,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
