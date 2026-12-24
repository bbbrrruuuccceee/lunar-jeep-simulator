import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight,
  applyVehicleProfile, VEHICLE_CONFIG, VEHICLE_PROFILES, wheelMotorCurve,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();

function makeWorld(mode, heightAt = () => 0, seed = `motor-${mode}`) {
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

function run(m, seconds, throttle = 0, brake = false, steer = 0) {
  for (let i = 0; i < seconds * 240; i++) {
    stepVehiclePhysics(THREE, RAPIER, m.world, m.chassis, m.vehicle,
      { throttle, brake }, dt, steer);
    m.world.step();
    const p = m.chassis.translation();
    m.terrain.updateAround(p.x, p.z, m.world);
  }
}

const speedKmh = (chassis) => {
  const v = chassis.linvel();
  return Math.hypot(v.x, v.z) * 3.6;
};

// 1. Finite torque plateau, constant power, motor-RPM limit, Apollo design taper.
applyVehicleProfile('scrambler');
const scramblerShare = VEHICLE_CONFIG.frontDriveShare;
const scramblerCurve0 = wheelMotorCurve(0, scramblerShare);
const scramblerCurveBase = wheelMotorCurve(scramblerCurve0.baseWheelSpeed, scramblerShare);
const scramblerCurvePower = wheelMotorCurve(scramblerCurve0.baseWheelSpeed * 2, scramblerShare);
const scramblerCurveMax = wheelMotorCurve(scramblerCurve0.maxWheelSpeed, scramblerShare);
applyVehicleProfile('apollo');
const apolloShare = VEHICLE_CONFIG.frontDriveShare;
const apolloMotorRpm = VEHICLE_CONFIG.motorMaxRpm;
const apolloGearRatio = VEHICLE_CONFIG.gearRatio;
const apolloCurveMax = wheelMotorCurve(
  (VEHICLE_CONFIG.motorMaxRpm / VEHICLE_CONFIG.gearRatio) * Math.PI * 2 / 60,
  apolloShare,
);
const apolloDesignSpeed = (VEHICLE_CONFIG.designSpeedKmh / 3.6) / VEHICLE_CONFIG.wheelRadius;
const apolloDesignCurve = wheelMotorCurve(apolloDesignSpeed, apolloShare);

const motorCurveChecks = {
  finiteLowSpeedTorque: Number.isFinite(scramblerCurve0.peakTorque)
    && scramblerCurve0.peakTorque > 0 && scramblerCurve0.peakTorque < 1e4,
  constantTorqueToBase: Math.abs(scramblerCurveBase.torque - scramblerCurve0.peakTorque) < 1e-6,
  constantPowerAboveBase: Math.abs(
    scramblerCurvePower.torque * scramblerCurvePower.speed
      - scramblerCurve0.mechanicalPowerAtBase,
  ) / scramblerCurve0.mechanicalPowerAtBase < 1e-6,
  zeroTorqueAtMotorRpmLimit: scramblerCurveMax.torque === 0,
  apolloMotorLimitZero: apolloCurveMax.torque === 0,
  apolloDesignSpeedTaper: apolloDesignCurve.torque === 0,
  apolloMotorDataMatches: VEHICLE_CONFIG.motorMaxRpm === 10000
    && VEHICLE_CONFIG.gearRatio === 80,
};

// 2. Apollo flat drive and energy bookkeeping.
const apollo = makeWorld('apollo');
run(apollo, 8, 1, false);
const apolloSpeedAfterDrive = speedKmh(apollo.chassis);
const driveBattery = { ...apollo.vehicle.battery };
const driveEnergy = { ...apollo.vehicle.motorEnergy };
const driveEnergyBalance = driveBattery.energyWh
  - (driveBattery.initialEnergyWh - driveBattery.usedWh + driveBattery.regenWh);

// 3. Regenerative braking and finite battery.
run(apollo, 2.5, 0, true);
const regenBattery = { ...apollo.vehicle.battery };
const regenEnergy = { ...apollo.vehicle.motorEnergy };
const apolloSpeedAfterBrake = speedKmh(apollo.chassis);
const regenChecks = {
  brakesToSlow: apolloSpeedAfterBrake < apolloSpeedAfterDrive,
  regenProduced: regenEnergy.wheelRegenWh > driveEnergy.wheelRegenWh
    && regenEnergy.batteryRegenWh > driveEnergy.batteryRegenWh,
  frictionBrakeUsed: regenEnergy.brakeFrictionWh > 0,
  efficiencyOrder: regenEnergy.motorRegenWh >= regenEnergy.wheelRegenWh
    && regenEnergy.wheelRegenWh >= regenEnergy.controllerRegenWh
    && regenEnergy.controllerRegenWh >= regenEnergy.batteryRegenWh,
  driveLossOrder: regenEnergy.batteryDrawWh >= regenEnergy.motorDriveWh
    && regenEnergy.motorDriveWh >= regenEnergy.wheelDriveWh,
  batteryEnergyConserved: Math.abs(driveEnergyBalance) < 1e-6,
};

// Full battery: regen torque must give way to friction braking.
const full = makeWorld('apollo', () => 0, 'motor-full');
run(full, 5, 1, false);
full.vehicle.battery.energyWh = full.vehicle.battery.capacityWh;
const beforeFullRegen = { ...full.vehicle.motorEnergy };
run(full, 1.5, 0, true);
const fullRegenChecks = {
  fullBatteryNoRegen: full.vehicle.motorEnergy.batteryRegenWh
    === beforeFullRegen.batteryRegenWh,
  fullBatteryFriction: full.vehicle.motorEnergy.brakeFrictionWh
    > beforeFullRegen.brakeFrictionWh,
  batteryNeverOverfills: full.vehicle.battery.energyWh
    <= full.vehicle.battery.capacityWh + 1e-9,
};

// Empty battery: no motor torque.
const empty = makeWorld('apollo', () => 0, 'motor-empty');
empty.vehicle.battery.energyWh = 0;
run(empty, 1.0, 1, false);
const emptyChecks = { emptyBatteryNoDrive: speedKmh(empty.chassis) < 0.05 };

// 4. Uphill climbing on the 30% slope.
const slope = makeWorld('apollo', x => (x > 1 ? (x - 1) * 0.30 : 0), 'motor-slope');
run(slope, 8, 1, false);
const slopeP = slope.chassis.translation();
const slopeChecks = {
  climbsSlope: slopeP.y - slope.startY > 0.5 && speedKmh(slope.chassis) > 3,
};

// 5. Independent vehicle states: drive Apollo, then check a fresh Scrambler.
const scrambler = makeWorld('scrambler', () => 0, 'motor-scrambler');
applyVehicleProfile('scrambler');
run(scrambler, 1, 1, false);
applyVehicleProfile('apollo');
const independenceChecks = {
  apolloHasFiniteBattery: VEHICLE_PROFILES.apollo.batteryEnergyWh
    === 8712 && apollo.vehicle.battery.capacityWh === 8712,
  scramblerHasNoFiniteBattery: VEHICLE_PROFILES.scrambler.batteryEnergyWh === null
    && scrambler.vehicle.battery.capacityWh === null,
  independentMotorEnergy: apollo.vehicle.motorEnergy.wheelDriveWh > 0
    && scrambler.vehicle.motorEnergy.wheelDriveWh > 0,
};

// 6. Four-wheel steering: rear Apollo wheels steer opposite the fronts; the
// Scrambler remains front-steer only.
const apolloSteer = makeWorld('apollo', () => 0, 'motor-apollo-steer');
run(apolloSteer, 1.0, 0, false, 0.5);
const apolloSteerAngles = apolloSteer.vehicle.wheels.map(w => w.steerAngle);
const scramblerSteer = makeWorld('scrambler', () => 0, 'motor-scrambler-steer');
run(scramblerSteer, 1.0, 0, false, 0.5);
const scramblerSteerAngles = scramblerSteer.vehicle.wheels.map(w => w.steerAngle);
const steeringChecks = {
  apolloFourWheelSteer: Math.abs(apolloSteerAngles[0]) > 0.05
    && apolloSteerAngles[1] * apolloSteerAngles[0] < 0
    && apolloSteerAngles[3] * apolloSteerAngles[2] < 0,
  scramblerFrontSteerOnly: Math.abs(scramblerSteerAngles[0]) > 0.05
    && Math.abs(scramblerSteerAngles[1]) < 1e-6,
};

const checks = {
  ...motorCurveChecks,
  ...regenChecks,
  ...fullRegenChecks,
  ...emptyChecks,
  ...slopeChecks,
  ...independenceChecks,
  ...steeringChecks,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  motorCurve: {
    scrambler: {
      peakWheelTorqueNm: +scramblerCurve0.peakTorque.toFixed(2),
      baseWheelSpeedRadS: +scramblerCurve0.baseWheelSpeed.toFixed(3),
      maxWheelSpeedRadS: +scramblerCurve0.maxWheelSpeed.toFixed(3),
      mechanicalPowerAtBaseW: +scramblerCurve0.mechanicalPowerAtBase.toFixed(1),
    },
    apollo: {
      maxMotorRpm: apolloMotorRpm,
      gearRatio: apolloGearRatio,
      baseWheelSpeedRadS: +apolloCurveMax.baseWheelSpeed.toFixed(3),
      maxWheelSpeedRadS: +apolloCurveMax.maxWheelSpeed.toFixed(3),
      designTaperWheelSpeedRadS: +apolloDesignSpeed.toFixed(3),
    },
  },
  apolloDrive: {
    speedKmh: +apolloSpeedAfterDrive.toFixed(2),
    batteryUsedWh: +driveBattery.usedWh.toFixed(4),
    batteryRegenWh: +driveBattery.regenWh.toFixed(4),
    batteryEnergyWh: +driveBattery.energyWh.toFixed(4),
    energyBalanceWh: +driveEnergyBalance.toExponential(2),
    wheelDriveWh: +driveEnergy.wheelDriveWh.toFixed(4),
    motorDriveWh: +driveEnergy.motorDriveWh.toFixed(4),
    batteryDrawWh: +driveEnergy.batteryDrawWh.toFixed(4),
  },
  apolloBraking: {
    speedKmh: +apolloSpeedAfterBrake.toFixed(2),
    batteryUsedWh: +regenBattery.usedWh.toFixed(4),
    batteryRegenWh: +regenBattery.regenWh.toFixed(4),
    batteryEnergyWh: +regenBattery.energyWh.toFixed(4),
    wheelRegenWh: +regenEnergy.wheelRegenWh.toFixed(4),
    motorRegenWh: +regenEnergy.motorRegenWh.toFixed(4),
    controllerRegenWh: +regenEnergy.controllerRegenWh.toFixed(4),
    batteryRegenWh: +regenEnergy.batteryRegenWh.toFixed(4),
    frictionBrakeWh: +regenEnergy.brakeFrictionWh.toFixed(4),
  },
  slopeClimb: {
    heightGainedM: +(slopeP.y - slope.startY).toFixed(2),
    speedKmh: +speedKmh(slope.chassis).toFixed(2),
  },
  steering: {
    apolloFrontRearRad: apolloSteerAngles.map(v => +v.toFixed(3)),
    scramblerFrontRearRad: scramblerSteerAngles.map(v => +v.toFixed(3)),
  },
}, null, 2));
process.exit(pass ? 0 : 1);
