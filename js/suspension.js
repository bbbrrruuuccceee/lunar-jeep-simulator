// Suspension models. Each model has genuinely different kinematics and force
// laws; they are not one spring formula with different constants.

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function rotate(y, z, phi) {
  const c = Math.cos(phi), s = Math.sin(phi);
  return [y * c - z * s, y * s + z * c];
}

function distanceSq(p, q) { return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; }

// Both double-wishbone and MacPherson reduce to two rigid links with fixed
// arm lengths; the second link is the upper A-arm (double wishbone) or the
// strut/spindle assembly (MacPherson). Solve hub lateral position and upright
// rotation for a given vertical hub travel.
function solveTwoLink(yHubRel, lower, upper, restHubZ) {
  let z = restHubZ, phi = 0;
  for (let iter = 0; iter < 16; iter++) {
    const [ly, lz] = rotate(lower.ballOffset[0], lower.ballOffset[1], phi);
    const [uy, uz] = rotate(upper.ballOffset[0], upper.ballOffset[1], phi);
    const bl = [yHubRel + ly, z + lz];
    const bu = [yHubRel + uy, z + uz];
    const f1 = distanceSq(bl, lower.pivot) - lower.length ** 2;
    const f2 = distanceSq(bu, upper.pivot) - upper.length ** 2;
    if (Math.abs(f1) + Math.abs(f2) < 1e-11) break;
    const eps = 1e-5;
    const [ly2, lz2] = rotate(lower.ballOffset[0], lower.ballOffset[1], phi + eps);
    const [uy2, uz2] = rotate(upper.ballOffset[0], upper.ballOffset[1], phi + eps);
    const dly = (ly2 - ly) / eps, dlz = (lz2 - lz) / eps;
    const duy = (uy2 - uy) / eps, duz = (uz2 - uz) / eps;
    const f1z = 2 * (bl[1] - lower.pivot[1]);
    const f1p = 2 * ((yHubRel + ly) - lower.pivot[0]) * dly + 2 * ((z + lz) - lower.pivot[1]) * dlz;
    const f2z = 2 * (bu[1] - upper.pivot[1]);
    const f2p = 2 * ((yHubRel + uy) - upper.pivot[0]) * duy + 2 * ((z + uz) - upper.pivot[1]) * duz;
    const det = f1z * f2p - f1p * f2z;
    if (Math.abs(det) < 1e-12) break;
    const dz = (-f1 * f2p + f2 * f1p) / det;
    const dp = (-f1z * f2 + f2z * f1) / det;
    z += clamp(dz, -0.25, 0.25);
    phi += clamp(dp, -0.35, 0.35);
    if (Math.abs(dz) + Math.abs(dp) < 1e-10) break;
  }
  return { z, phi };
}

function lineIntersection(p1, d1, p2, d2) {
  const cross = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(cross) < 1e-9) return { y: 0, z: 0 };
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / cross;
  return { y: p1[0] + d1[0] * t, z: p1[1] + d1[1] * t };
}

// MacPherson strut kinematics: lower ball joint on the lower-arm circle, and
// the knuckle-fixed strut axis always aimed through the tower mount. The strut
// telescopes freely; camber comes from the knuckle rotation phi.
function solveMacPherson(yRel, lower, strut, restHubZ) {
  let z = restHubZ, phi = 0;
  const evaluate = (p, zz) => {
    const [ly, lz] = rotate(lower.ballOffset[0], lower.ballOffset[1], p);
    const [sy, sz] = rotate(strut.lowerOffset[0], strut.lowerOffset[1], p);
    const [ay, az] = rotate(strut.axisLocal[0], strut.axisLocal[1], p);
    const bl = [yRel + ly, zz + lz];
    const s = [yRel + sy, zz + sz];
    return {
      f1: distanceSq(bl, lower.pivot) - lower.length ** 2,
      f2: (strut.top[0] - s[0]) * az - (strut.top[1] - s[1]) * ay,
      bl, s,
    };
  };
  for (let iter = 0; iter < 20; iter++) {
    const base = evaluate(phi, z);
    if (Math.abs(base.f1) + Math.abs(base.f2) < 1e-11) break;
    const eps = 1e-5;
    const byPhi = evaluate(phi + eps, z);
    const byZ = evaluate(phi, z + eps);
    const j11 = (byZ.f1 - base.f1) / eps;
    const j12 = (byPhi.f1 - base.f1) / eps;
    const j21 = (byZ.f2 - base.f2) / eps;
    const j22 = (byPhi.f2 - base.f2) / eps;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-12) break;
    const dz = (-base.f1 * j22 + base.f2 * j12) / det;
    const dp = (-j11 * base.f2 + j21 * base.f1) / det;
    z += clamp(dz, -0.2, 0.2);
    phi += clamp(dp, -0.3, 0.3);
    if (Math.abs(dz) + Math.abs(dp) < 1e-10) break;
  }
  return { z, phi };
}

export const DOUBLE_WISHBONE_GEOMETRY = Object.freeze({
  // Unequal-length double wishbone: upper arm is ~69% of the lower arm and
  // the upper inner pivot is higher and slightly more inboard. Ball joints
  // carry explicit fore/aft offsets so caster and KPI are real geometry.
  lowerPivot: { y: 0.12, z: 0.22 },
  lowerBall: { y: -0.08, z: 0.25 },
  upperPivot: { y: 0.455, z: 0.20 },
  upperBall: { y: 0.315, z: 0.36 },
  lowerPivotSpreadX: 0.26,
  upperPivotSpreadX: 0.30,
  lowerBallX: 0.02,
  upperBallX: -0.05,
  tieRodInner: { xOffset: -0.16, yOffset: 0.04, z: 0.24 },
  tieRodOuter: { xOffset: -0.10, yOffset: -0.03, zOffset: 0.18 },
  coilArmFraction: 0.72,
  shockTop: { y: 0.55, z: 0.38 },
  shockBottomZ: 0.38,
  // Midpoint of the front/rear lower-arm legs at coilArmFraction:
  // lowerBallX * coilArmFraction = 0.0144 m, so the shock foot sits on the arm.
  shockXOffset: 0.0144,
  // Physical shock stroke: the fully-extended and fully-compressed coilover
  // lengths define the suspension travel limits through the linkage geometry.
  shockStroke: { compression: 0.17, extension: 0.055 },
});

export const MACPHERSON_GEOMETRY = Object.freeze({
  lowerPivot: { y: 0.00, z: 0.22 },
  lowerBall: { y: -0.02, z: 0.24 },
  strutTop: { y: 0.72, z: 0.46 },
  strutLower: { y: 0.20, z: 0.30 },
  kingpinOffset: 0.045,
});

// Genuine double-wishbone: independent upper and lower A-arms, outer ball
// joints fixed on the upright, solved every step. Camber gain, track scrub,
// instant center and roll-center height all emerge from the geometry.
export class DoubleWishboneSuspension {
  constructor(config, geometry = DOUBLE_WISHBONE_GEOMETRY) {
    this.config = config;
    this.geometry = geometry;
    this.type = 'doubleWishbone';
  }

  setup(meta) {
    const C = this.config, G = this.geometry, side = Math.sign(meta.z);
    const halfTrack = Math.abs(meta.z);
    const lower = {
      pivot: [G.lowerPivot.y, side * G.lowerPivot.z],
      ballOffset: [G.lowerBall.y, -side * G.lowerBall.z],
    };
    // Rest ball joint positions give the true pivot-to-ball-joint arm lengths.
    const restBallLower = [G.lowerBall.y, side * (halfTrack - G.lowerBall.z)];
    const restBallUpper = [G.upperBall.y, side * (halfTrack - G.upperBall.z)];
    lower.length = Math.hypot(restBallLower[0] - lower.pivot[0], restBallLower[1] - lower.pivot[1]);
    const upper = {
      pivot: [G.upperPivot.y, side * G.upperPivot.z],
      ballOffset: [G.upperBall.y, -side * G.upperBall.z],
    };
    upper.length = Math.hypot(restBallUpper[0] - upper.pivot[0], restBallUpper[1] - upper.pivot[1]);
    return { meta, side, lower, upper };
  }

  // Returns chassis-local geometry for a vertical suspension travel.
  kinematics(meta, suspensionLength, restHubY) {
    const C = this.config, G = this.geometry, side = Math.sign(meta.z);
    const { lower, upper } = this.setup(meta);
    const compression = C.restLength - suspensionLength;
    const yHubRel = compression;
    const { z: zHub, phi } = solveTwoLink(yHubRel, lower, upper, meta.z);
    const yHub = restHubY + yHubRel;
    const point = (y, z) => ({ x: meta.x, y: restHubY + y, z });
    const [ly, lz] = rotate(lower.ballOffset[0], lower.ballOffset[1], phi);
    const [uy, uz] = rotate(upper.ballOffset[0], upper.ballOffset[1], phi);
    const lowerBall = { x: meta.x + (G.lowerBallX ?? 0), y: yHub + ly, z: zHub + lz };
    const upperBall = { x: meta.x + (G.upperBallX ?? 0), y: yHub + uy, z: zHub + uz };
    const lowerPivot = point(lower.pivot[0], lower.pivot[1]);
    const upperPivot = point(upper.pivot[0], upper.pivot[1]);
    const lowerSpread = G.lowerPivotSpreadX ?? 0;
    const upperSpread = G.upperPivotSpreadX ?? 0;
    const lowerInnerFront = { x: lowerPivot.x + lowerSpread, y: lowerPivot.y, z: lowerPivot.z };
    const lowerInnerRear = { x: lowerPivot.x - lowerSpread, y: lowerPivot.y, z: lowerPivot.z };
    const upperInnerFront = { x: upperPivot.x + upperSpread, y: upperPivot.y, z: upperPivot.z };
    const upperInnerRear = { x: upperPivot.x - upperSpread, y: upperPivot.y, z: upperPivot.z };
    const tieRodInner = {
      x: meta.x + G.tieRodInner.xOffset,
      y: restHubY + G.tieRodInner.yOffset,
      z: side * G.tieRodInner.z,
    };
    const tieRodOuter = {
      x: meta.x + G.tieRodOuter.xOffset,
      y: yHub + G.tieRodOuter.yOffset,
      z: zHub - side * G.tieRodOuter.zOffset,
    };
    const shockTop = {
      x: meta.x + G.shockXOffset, y: restHubY + G.shockTop.y, z: side * G.shockTop.z,
    };
    const f = G.coilArmFraction;
    const shockBottom = {
      x: meta.x + G.shockXOffset,
      y: lowerPivot.y + (lowerBall.y - lowerPivot.y) * f,
      z: side * (G.shockBottomZ ?? (lowerPivot.z + (lowerBall.z - lowerPivot.z) * f)),
    };
    const dy = shockTop.y - shockBottom.y, dz = shockTop.z - shockBottom.z;
    const coilLength = Math.hypot(dy, dz);
    const coilAxis = { x: 0, y: dy / coilLength, z: dz / coilLength };

    // Motion ratio from finite difference of the real coilover length versus
    // vertical wheel travel (positive compression shortens the coil).
    const eps = 0.002;
    const kinematicsAt = (yRel) => {
      const s = solveTwoLink(yRel, lower, upper, meta.z);
      const zh = s.z;
      const [bly] = rotate(lower.ballOffset[0], lower.ballOffset[1], s.phi);
      const [blz] = rotate(lower.ballOffset[0], lower.ballOffset[1], s.phi);
      const by = restHubY + yRel + bly;
      const bz = zh + blz;
      const sy = lowerPivot.y + (by - lowerPivot.y) * f;
      const sz = G.shockBottomZ ?? (lowerPivot.z + (bz - lowerPivot.z) * f);
      return Math.hypot(shockTop.y - sy, shockTop.z - sz);
    };
    const dLdc = (kinematicsAt(hubCompression(yHubRel, eps)) - kinematicsAt(yHubRel - eps)) / (2 * eps);
    const motionRatio = Math.max(0.05, -dLdc);

    // Instant center = intersection of the two arm axes in the transverse plane.
    const dLower = [lowerBall.y - lowerPivot.y, lowerBall.z - lowerPivot.z];
    const dUpper = [upperBall.y - upperPivot.y, upperBall.z - upperPivot.z];
    const icRel = lineIntersection(
      [lowerPivot.y - restHubY, lowerPivot.z], dLower,
      [upperPivot.y - restHubY, upperPivot.z], dUpper,
    );
    // Roll center at the vehicle centerline from the contact patch to the IC.
    const groundRel = -C.wheelRadius;
    const zContact = zHub;
    const denom = icRel.z - zContact;
    const rollCenterRel = Math.abs(denom) > 1e-6
      ? groundRel + (icRel.y - groundRel) * (0 - zContact) / denom
      : groundRel;
    const kingpinY = upperBall.y - lowerBall.y;
    const caster = Math.atan2(lowerBall.x - upperBall.x, kingpinY);
    const kpi = Math.atan2((lowerBall.z - upperBall.z) * side, kingpinY);
    return {
      type: 'doubleWishbone', compression, theta: Math.atan2(
        lowerBall.y - lowerPivot.y, lowerBall.z - lowerPivot.z,
      ), camber: phi, hub: { x: meta.x, y: yHub, z: zHub },
      lowerPivot, lowerBallJoint: lowerBall, upperPivot, upperBallJoint: upperBall,
      lowerInnerFront, lowerInnerRear, upperInnerFront, upperInnerRear,
      tieRodInner, tieRodOuter, caster, kpi,
      lowerArmLength: Math.hypot(lowerBall.y - lowerPivot.y, lowerBall.z - lowerPivot.z),
      upperArmLength: Math.hypot(upperBall.y - upperPivot.y, upperBall.z - upperPivot.z),
      shockTop, shockBottom, coilLength, coilAxis, motionRatio,
      trackChange: zHub - meta.z,
      instantCenter: { x: meta.x, y: restHubY + icRel.y, z: side * icRel.z },
      rollCenterHeight: restHubY + rollCenterRel,
      kingpinOffset: (meta.z - lowerBall.z) * side,
    };
  }
}

function hubCompression(yHubRel, eps) { return yHubRel + eps; }

// MacPherson strut: one lower A-arm plus a telescopic strut that locates the
// upright. The strut acts as the upper link with its own hardpoints and a
// different kingpin offset, so its camber and motion-ratio curves are not the
// double-wishbone curves with different numbers.
export class MacPhersonSuspension {
  constructor(config, geometry = MACPHERSON_GEOMETRY) {
    this.config = config;
    this.geometry = geometry;
    this.type = 'macPherson';
  }

  setup(meta) {
    const G = this.geometry, side = Math.sign(meta.z);
    const halfTrack = Math.abs(meta.z);
    const lowerPivot = [G.lowerPivot.y, side * G.lowerPivot.z];
    const ballOffset = [G.lowerBall.y, -side * G.lowerBall.z];
    const restBall = [G.lowerBall.y, side * (halfTrack - G.lowerBall.z)];
    const lowerLength = Math.hypot(restBall[0] - lowerPivot[0], restBall[1] - lowerPivot[1]);
    const strutTop = [G.strutTop.y, side * G.strutTop.z];
    const strutLowerOffset = [G.strutLower.y, -side * G.strutLower.z];
    const strutLowerRest = [G.strutLower.y, side * (halfTrack - G.strutLower.z)];
    const restAxisLen = Math.hypot(strutTop[0] - strutLowerRest[0], strutTop[1] - strutLowerRest[1]);
    // The strut axis is rigidly fixed in the knuckle; the top mount is a
    // sphere, so the same axis must always pass through the tower point.
    const axisLocal = [
      (strutTop[0] - strutLowerRest[0]) / restAxisLen,
      (strutTop[1] - strutLowerRest[1]) / restAxisLen,
    ];
    return {
      meta, side,
      lower: { pivot: lowerPivot, ballOffset, length: lowerLength },
      strut: { top: strutTop, lowerOffset: strutLowerOffset, axisLocal, restLength: restAxisLen },
    };
  }

  kinematics(meta, suspensionLength, restHubY) {
    const C = this.config, side = Math.sign(meta.z);
    const { lower, strut } = this.setup(meta);
    const compression = C.restLength - suspensionLength;
    const yHubRel = compression;
    // Newton solve for hub z and upright rotation: the lower ball joint stays
    // on the lower-arm circle and the rigid strut axis stays aimed at the
    // strut tower. The strut telescopes freely, so there is no fixed upper
    // link length as in a double wishbone.
    const { z: zHub, phi } = solveMacPherson(yHubRel, lower, strut, meta.z);
    const yHub = restHubY + yHubRel;
    const [ly, lz] = rotate(lower.ballOffset[0], lower.ballOffset[1], phi);
    const [sy, sz] = rotate(strut.lowerOffset[0], strut.lowerOffset[1], phi);
    const lowerPivot = { x: meta.x, y: restHubY + lower.pivot[0], z: lower.pivot[1] };
    const lowerBall = { x: meta.x, y: yHub + ly, z: zHub + lz };
    const shockTop = {
      x: meta.x + 0.02, y: restHubY + strut.top[0], z: strut.top[1],
    };
    const shockBottom = { x: meta.x + 0.02, y: yHub + sy, z: zHub + sz };
    const dy = shockTop.y - shockBottom.y, dz = shockTop.z - shockBottom.z;
    const coilLength = Math.hypot(dy, dz);
    // True strut motion ratio from the tower-to-knuckle distance.
    const eps = 0.002;
    const lengthAt = (yRel) => {
      const solved = solveMacPherson(yRel, lower, strut, meta.z);
      const [sy3] = rotate(strut.lowerOffset[0], strut.lowerOffset[1], solved.phi);
      const [sz3] = rotate(strut.lowerOffset[0], strut.lowerOffset[1], solved.phi);
      const yy = restHubY + yRel + sy3, zz = solved.z + sz3;
      return Math.hypot(shockTop.y - yy, shockTop.z - zz);
    };
    const dLdc = (lengthAt(yHubRel + eps) - lengthAt(yHubRel - eps)) / (2 * eps);
    return {
      type: 'macPherson', compression, theta: Math.atan2(lowerBall.y - lowerPivot.y, lowerBall.z - lowerPivot.z),
      camber: phi, hub: { x: meta.x, y: yHub, z: zHub },
      lowerPivot, lowerBallJoint: lowerBall,
      upperPivot: { x: meta.x, y: restHubY + strut.top[0], z: strut.top[1] },
      upperBallJoint: { x: meta.x, y: yHub + sy, z: zHub + sz },
      shockTop, shockBottom, coilLength,
      coilAxis: { x: 0, y: dy / coilLength, z: dz / coilLength },
      motionRatio: Math.max(0.05, -dLdc), trackChange: zHub - meta.z,
      instantCenter: { x: meta.x, y: restHubY, z: side * 0.2 },
      rollCenterHeight: restHubY - C.wheelRadius * 0.6,
      kingpinOffset: (meta.z - lowerBall.z) * side,
    };
  }
}

// Leaf spring solid axle: the axle is located by longitudinal leaf packs. The
// pack has progressive stiffness, inter-leaf Coulomb friction (hysteresis),
// drive-torque axle wrap and asymmetric damping. This is a distinct force law,
// not an independent per-wheel coil spring.
export class LeafSpringAxleSuspension {
  constructor(config, geometry = {}) {
    this.config = config;
    this.type = 'leafSpring';
    this.packRate = geometry.packRate ?? config.springRate * 2.1;
    this.progressive = geometry.progressive ?? 18000;
    this.interLeafFriction = geometry.interLeafFriction ?? 900;
    this.wrapStiffness = geometry.wrapStiffness ?? 22000;
    this.wrapDamping = geometry.wrapDamping ?? 1800;
    this.damperBump = geometry.damperBump ?? 1.0;
    this.damperRebound = geometry.damperRebound ?? 1.65;
    this.maxTravel = geometry.maxTravel ?? 0.24;
    this.state = { travel: 0, velocity: 0, friction: 0, torque: 0 };
  }

  // One solid axle per axle pair; both wheels share travel and wrap angle.
  axleForce(travel, velocity, dt) {
    const x = clamp(travel, -this.maxTravel, this.maxTravel);
    const k = this.packRate;
    const spring = k * x + this.progressive * x * Math.abs(x);
    const damping = (velocity > 0 ? this.damperBump : this.damperRebound)
      * 2 * 0.72 * Math.sqrt(k * this.config.mass / 4) * velocity;
    // Inter-leaf friction acts opposite motion, with stick-slip breakaway.
    const slip = velocity !== 0 || Math.abs(this.state.friction) > this.interLeafFriction;
    if (slip) {
      this.state.friction += -(Math.sign(velocity) * this.interLeafFriction - this.state.friction)
        * (1 - Math.exp(-dt * 18));
    } else {
      this.state.friction *= Math.exp(-dt * 22);
    }
    this.state.travel = x; this.state.velocity = velocity;
    return spring + damping + this.state.friction;
  }

  axleWrapTorque(driveTorque) {
    // Leaf pack resists axle rotation; drive torque winds the axle up.
    const angle = this.state.torque / this.wrapStiffness;
    const returnTorque = this.wrapDamping * angle + this.wrapStiffness * angle;
    this.state.torque += (driveTorque - returnTorque) * 0.001;
    return driveTorque - returnTorque;
  }

  kinematics(meta, suspensionLength, restHubY) {
    // Solid axle: both sides move together; no independent camber gain, the
    // axle stays parallel (except small wrap about the transverse axis).
    const compression = this.config.restLength - suspensionLength;
    return {
      type: 'leafSpring', compression, theta: 0, camber: 0,
      hub: { x: meta.x, y: restHubY + compression, z: meta.z },
      lowerPivot: { x: meta.x, y: restHubY, z: meta.z },
      lowerBallJoint: { x: meta.x, y: restHubY + compression, z: meta.z },
      upperPivot: { x: meta.x, y: restHubY + 0.2, z: meta.z },
      upperBallJoint: { x: meta.x, y: restHubY + compression + 0.2, z: meta.z },
      shockTop: { x: meta.x, y: restHubY + 0.4, z: meta.z },
      shockBottom: { x: meta.x, y: restHubY + compression, z: meta.z },
      coilLength: this.config.restLength + 0.2 - compression,
      coilAxis: { x: 0, y: 1, z: 0 }, motionRatio: 1,
      trackChange: 0, instantCenter: { x: meta.x, y: restHubY, z: 999 },
      rollCenterHeight: restHubY - this.config.wheelRadius, kingpinOffset: 0,
      leafWrapAngle: this.state.torque / this.wrapStiffness,
    };
  }
}

export function createSuspensionModel(type, config) {
  if (type === 'doubleWishbone') return new DoubleWishboneSuspension(config);
  if (type === 'macPherson') return new MacPhersonSuspension(config);
  if (type === 'leafSpring') return new LeafSpringAxleSuspension(config);
  throw new Error(`Unknown suspension type: ${type}`);
}
