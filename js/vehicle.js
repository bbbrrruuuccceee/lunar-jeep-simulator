import { createSuspensionModel, DOUBLE_WISHBONE_GEOMETRY } from './suspension.js?v=29.2';

export const WHEEL_LAYOUT = Object.freeze([
  { x: 1.50, z: 0.84, index: 0 },
  { x: -1.50, z: 0.84, index: 1 },
  { x: 1.50, z: -0.84, index: 2 },
  { x: -1.50, z: -0.84, index: 3 },
]);

// Rapier interaction groups: membership is the high 16 bits, filter is the
// low 16 bits. Static/embedded rocks keep their own membership so the flat
// chassis tub can ignore them, while the loose cavity stones use membership
// 0x0008 and do collide with the body shell as well as the wheel rays.
export const COLLISION_GROUPS = Object.freeze({
  terrain: 0x0001,
  rock: 0x0002,
  chassis: 0x0004,
  rockGroups: (0x0002 << 16) | 0xFFFF,
  // Body shell: terrain (0x0001), itself (0x0004), and the loose cavity
  // stones (0x0008). Large embedded boulders (0x0002) stay wheel-only so the
  // flat tub underside cannot snag; the wheel rays still see every rock.
  chassisClearanceGroups: (0x0004 << 16) | 0x000D,
});

export const WHEEL_GEOMETRY = Object.freeze({
  tireHalfWidth: 0.16,
  bodyArchRadius: 0.758,
});

// Swing-arm / coilover hardpoints in chassis-local metres. The lower arm
// pivots inboard on the chassis rail and carries the hub on a circular arc;
// the coilover runs from the chassis shock tower down to the hub carrier.
export const SUSPENSION_GEOMETRY = Object.freeze({
  ...DOUBLE_WISHBONE_GEOMETRY,
  // Visual-only slim coil: clears the upper wishbone/ball joint without moving
  // the physical shock hardpoints.
  coilRadius: 0.031,
  coilWireRadius: 0.008,
});

// Collider envelopes shared with the diagnostics so the physical chassis,
// bumpers and skid plate can be checked against the visible mesh.
export const BODY_COLLIDER_LAYOUT = Object.freeze({
  // Straight central chassis rectangle: narrower than the wheel/coilover
  // envelopes so suspension can travel without passing through the body.
  tub: { half: [1.34, 0.26, 0.42], round: 0, at: [-0.03, 0.0, 0] },
  parts: Object.freeze([
    { name: 'hood', half: [0.88, 0.08, 0.89], at: [1.26, 0.12, 0], round: 0.02 },
    { name: 'hoodBulge', half: [0.44, 0.0425, 0.31], at: [1.32, 0.242, 0], round: 0.015 },
    { name: 'grille', half: [0.08, 0.28, 0.89], at: [2.13, -0.02, 0], round: 0.02 },
    { name: 'tailgate', half: [0.06, 0.34, 0.90], at: [-2.18, -0.02, 0], round: 0.02 },
    { name: 'doorLeft', half: [0.495, 0.215, 0.03], at: [-0.10, -0.015, 0.921], round: 0.015 },
    { name: 'doorRight', half: [0.495, 0.215, 0.03], at: [-0.10, -0.015, -0.921], round: 0.015 },
    { name: 'frontBumper', half: [0.06, 0.06, 0.95], at: [2.28, -0.13, 0], round: 0.02 },
    { name: 'rearBumper', half: [0.055, 0.06, 0.94], at: [-2.24, -0.27, 0], round: 0.02 },
    { name: 'skidFloor', half: [1.10, 0.0275, 0.51], at: [-0.18, -0.435, 0], round: 0.02 },
    { name: 'frontSkid', half: [0.19, 0.0325, 0.61], at: [1.94, -0.245, 0], round: 0.02, rotZ: -0.10 },
    { name: 'winch', half: [0.025, 0.05, 0.10], at: [2.36, -0.105, 0], round: 0.01 },
  ]),
});

function material(THREE, color, roughness = 1, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
}

function beam(THREE, parent, from, to, radius, finish) {
  const direction = new THREE.Vector3().subVectors(to, from);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 7), finish);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeTire(THREE, beamFn, group, scale, finish) {
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44 * scale, 0.44 * scale, 0.32 * scale, 28, 1),
    finish.rubber,
  );
  tire.rotation.x = Math.PI / 2;
  group.add(tire);

  for (const side of [-1, 1]) {
    const sidewall = new THREE.Mesh(
      new THREE.TorusGeometry(0.398 * scale, 0.040 * scale, 8, 28), finish.dark,
    );
    sidewall.position.z = side * 0.165 * scale;
    group.add(sidewall);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.325 * scale, 0.024 * scale, 8, 32), finish.rim,
    );
    rim.position.z = side * 0.171 * scale;
    group.add(rim);

    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.296 * scale, 0.296 * scale, 0.022 * scale, 12), finish.rim);
    dish.rotation.x = Math.PI / 2; dish.position.z = side * 0.166 * scale; group.add(dish);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.095 * scale, 0.095 * scale, 0.045 * scale, 12), finish.hub);
    hub.rotation.x = Math.PI / 2; hub.position.z = side * 0.185 * scale; group.add(hub);
    for (let spoke = 0; spoke < 10; spoke++) {
      const angle = spoke * Math.PI / 5;
      beamFn(group,
        new THREE.Vector3(Math.cos(angle) * 0.09 * scale, Math.sin(angle) * 0.09 * scale, side * 0.181 * scale),
        new THREE.Vector3(Math.cos(angle + 0.12) * 0.282 * scale, Math.sin(angle + 0.12) * 0.282 * scale, side * 0.181 * scale),
        0.021 * scale, finish.hub);
      const lug = new THREE.Mesh(new THREE.SphereGeometry(0.018 * scale, 8, 6), finish.bolt);
      lug.position.set(Math.cos(angle) * 0.268 * scale, Math.sin(angle) * 0.268 * scale, side * 0.184 * scale);
      group.add(lug);
    }
    const beadlock = new THREE.Mesh(
      new THREE.TorusGeometry(0.345 * scale, 0.012 * scale, 7, 32), finish.bolt,
    );
    beadlock.position.z = side * 0.174 * scale; group.add(beadlock);
    for (let boltIndex = 0; boltIndex < 16; boltIndex++) {
      const angle = boltIndex * Math.PI * 2 / 16;
      const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.012 * scale, 8, 6), finish.bolt);
      bolt.position.set(Math.cos(angle) * 0.345 * scale, Math.sin(angle) * 0.345 * scale, side * 0.181 * scale);
      group.add(bolt);
    }
  }

  // Broad, staggered tread blocks are visible from both the side and front.
  for (let i = 0; i < 24; i++) {
    const angle = i * Math.PI * 2 / 24;
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.15 * scale, 0.075 * scale, 0.30 * scale), finish.tread);
    block.position.set(Math.cos(angle) * 0.398 * scale, Math.sin(angle) * 0.398 * scale, 0);
    block.rotation.z = angle + Math.PI / 2;
    block.castShadow = true; group.add(block);
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.105 * scale, 0.075 * scale, 0.055 * scale), finish.tread);
      shoulder.position.set(Math.cos(angle) * 0.392 * scale, Math.sin(angle) * 0.392 * scale, side * 0.162 * scale);
      shoulder.rotation.z = angle + Math.PI / 2; group.add(shoulder);
    }
  }
}

function makeArchSidePanel(THREE, centerX, centerY, radius, xStart, xEnd, yBottom, yTop, z, thickness, finish) {
  const dy = yBottom - centerY;
  const dx = Math.sqrt(Math.max(0, radius * radius - dy * dy));
  const left = centerX - dx, right = centerX + dx;
  const angleLeft = Math.atan2(dy, left - centerX);
  let angleRight = Math.atan2(dy, right - centerX);
  // If the front wheel opening would run past the front edge of the side
  // panel, end the arch on the vertical panel edge instead of producing a
  // protruding pointed lip in front of the bodywork.
  let clippedRight = false;
  if (right > xEnd) {
    const edgeDx = xEnd - centerX;
    const edgeY = centerY + Math.sqrt(Math.max(0, radius * radius - edgeDx * edgeDx));
    angleRight = Math.atan2(edgeY - centerY, edgeDx);
    clippedRight = true;
  }
  const shape = new THREE.Shape();
  shape.moveTo(xStart, yBottom);
  shape.lineTo(left, yBottom);
  const segments = 64;
  for (let i = 0; i <= segments; i++) {
    const angle = angleLeft + (angleRight - angleLeft) * i / segments;
    shape.lineTo(centerX + Math.cos(angle) * radius, centerY + Math.sin(angle) * radius);
  }
  if (!clippedRight) shape.lineTo(xEnd, yBottom);
  const topRadius = Math.min(0.07, Math.abs(xEnd - xStart) * 0.08);
  shape.lineTo(xEnd, yTop - topRadius);
  shape.quadraticCurveTo(xEnd, yTop, xEnd - topRadius, yTop);
  shape.lineTo(xStart + topRadius, yTop);
  shape.quadraticCurveTo(xStart, yTop, xStart, yTop - topRadius);
  shape.closePath();
  const bevel = Math.min(0.008, thickness * 0.15);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, thickness - bevel * 2), bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel * 0.75, bevelSegments: 2, steps: 1,
  });
  const mesh = new THREE.Mesh(geometry, finish);
  mesh.position.z = z + bevel;
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

function makeConnectedTub(THREE, panels, finish) {
  const positions = [];
  const indices = [];
  for (const panel of panels) {
    const geometry = new THREE.BoxGeometry(...panel.size);
    const attribute = geometry.attributes.position;
    const firstVertex = positions.length / 3;
    for (let i = 0; i < attribute.count; i++) {
      positions.push(attribute.getX(i) + panel.at[0], attribute.getY(i) + panel.at[1], attribute.getZ(i) + panel.at[2]);
    }
    const sourceIndices = geometry.index.array;
    for (const index of sourceIndices) indices.push(firstVertex + index);
    geometry.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const tub = new THREE.Mesh(geometry, finish.body);
  tub.castShadow = true;
  tub.receiveShadow = true;
  return tub;
}

export function createVehicleVisual(THREE, scene) {
  const finish = {
    frame: material(THREE, 0x101316, 0.82, 0.08), cage: material(THREE, 0x111416, 0.74, 0.12),
    black: material(THREE, 0x111416, 0.88, 0.04), trim: material(THREE, 0x252a2e, 0.78, 0.08),
    blue: material(THREE, 0x8d8a82, 0.86, 0.02), body: material(THREE, 0x8d8a82, 0.86, 0.02),
    blueEdge: material(THREE, 0x55534e, 0.88, 0.03),
    rubber: material(THREE, 0x171a1d, 0.98), dark: material(THREE, 0x191b1d, 0.98),
    tread: material(THREE, 0x202428, 0.96), liner: material(THREE, 0x151719, 0.98),
    rim: material(THREE, 0x51483b, 0.48, 0.76), hub: material(THREE, 0x655748, 0.46, 0.72),
    bolt: material(THREE, 0x98836a, 0.42, 0.76), spring: material(THREE, 0x8d9699, 0.50, 0.72),
    damper: material(THREE, 0x343d41, 0.55, 0.68), seat: material(THREE, 0x252a2e, 0.96, 0.01),
    seatTrim: material(THREE, 0x3c4247, 0.94), lamp: material(THREE, 0xe4e1d6, 0.40, 0.10),
    red: material(THREE, 0x7a4a3a, 0.78, 0.02),
  };
  // Smooth material for the sculpted hood. The rest of the body keeps its
  // flat-shaded faceted finish, but the hood's crown should read as a curve.
  const hoodMaterial = finish.blue.clone();
  hoodMaterial.flatShading = false;
  hoodMaterial.side = THREE.DoubleSide;
  hoodMaterial.needsUpdate = true;
  // Body shell, bed, cage and lower frame all block dust. Wheel/suspension
  // hardware stays excluded so dust can still rise from the contact patch.
  for (const material of [
    finish.body, finish.blue, hoodMaterial, finish.cage, finish.black, finish.blueEdge,
    finish.frame, finish.liner,
  ]) material.userData.dustCollider = true;
  const rover = new THREE.Group(), wheels = [];
  scene.add(rover);
  const addBeam = (parent, from, to, radius, mat) => beam(THREE, parent, from, to, radius, mat);
  const wheelCenterY = VEHICLE_CONFIG.connectionY - VEHICLE_CONFIG.restLength + staticSuspensionSag();

  // 4.60 m Scrambler body, 3.00 m wheelbase, 1.68 m track, 0.88 m tyres.
  const bodyPanels = [
    { size: [0.14, 0.64, 1.78], at: [0.43, -0.03, 0] },
    { size: [1.76, 0.16, 0.80], at: [1.26, 0.12, 0] },
    { size: [0.16, 0.56, 1.78], at: [2.13, -0.02, 0] },
    { size: [0.14, 0.54, 1.78], at: [-0.66, -0.03, 0] },
    { size: [1.42, 0.13, 0.80], at: [-1.43, -0.23, 0] },
    { size: [0.12, 0.68, 1.80], at: [-2.18, -0.02, 0] },
  ];
  rover.add(makeConnectedTub(THREE, bodyPanels, finish));

  // Tucked matte black ladder chassis and a short skid plate. The plate was
  // shortened from 3.40 m to 2.20 m and raised to sit flush with the body
  // sill; the frame rails and crossmembers are raised with it.
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(4.10, 0.12, 0.10), finish.frame);
    rail.position.set(-0.06, -0.405, side * 0.32); rail.castShadow = true; rover.add(rail);
  }
  const skidFloor = new THREE.Mesh(new THREE.BoxGeometry(2.20, 0.055, 1.02), finish.frame);
  skidFloor.position.set(-0.18, -0.435, 0); skidFloor.castShadow = true; rover.add(skidFloor);
  for (const x of [-1.78, -0.45, 0.88, 1.86]) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 1.06), finish.frame);
    cross.position.set(x, -0.43, 0); rover.add(cross);
  }
  // Thick rear chassis crossmember tying the two rear frame rails together
  // into a closed rectangle.
  const rearCrossmember = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.06), finish.black);
  rearCrossmember.position.set(-2.02, -0.39, 0);
  rearCrossmember.castShadow = true; rearCrossmember.receiveShadow = true; rover.add(rearCrossmember);

  // Body sides with tight wheel openings that clear the full suspension bump envelope.
  for (const side of [-1, 1]) {
    const z = side > 0 ? 0.855 : -0.925;
    rover.add(makeArchSidePanel(THREE, 1.50, wheelCenterY, WHEEL_GEOMETRY.bodyArchRadius, 0.44, 2.13, -0.46, 0.32, z, 0.07, finish.blue));
    rover.add(makeArchSidePanel(THREE, -1.50, wheelCenterY, WHEEL_GEOMETRY.bodyArchRadius, -2.28, -0.66, -0.46, 0.32, z, 0.07, finish.blue));
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.43, 0.055), finish.blue);
    door.position.set(-0.10, -0.015, side * 0.921); door.castShadow = true; rover.add(door);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.43, 0.018), finish.blueEdge);
    seam.position.set(0.395, -0.015, side * 0.953); rover.add(seam);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.025), finish.black);
    handle.position.set(-0.01, 0.16, side * 0.958); rover.add(handle);
    for (const x of [-0.47, 0.31]) {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.035), finish.blueEdge);
      hinge.position.set(x, -0.14, side * 0.959); rover.add(hinge);
    }
    const bedRail = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.075), finish.blueEdge);
    bedRail.position.set(-1.43, 0.34, side * 0.89); rover.add(bedRail);
    // Enclosed inner bedside wall: the bed is a solid tub, not a see-through
    // cutout when viewed through the rear wheel opening.
    const innerBed = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.49, 0.02), finish.blue);
    innerBed.position.set(-1.38, 0.085, side * 0.40);
    innerBed.castShadow = true; innerBed.receiveShadow = true; rover.add(innerBed);
    // Boxy rear wheelhouse top that closes the gap between the narrowed bed
    // and the outer body. It stays above the full-bump tire envelope and
    // replaces the old black liner arcs.
    const wheelhouseTop = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.04, 0.38), finish.liner);
    wheelhouseTop.position.set(-1.42, 0.05, side * 0.72);
    wheelhouseTop.castShadow = true; wheelhouseTop.receiveShadow = true; rover.add(wheelhouseTop);
    const slider = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.10, 0.10), finish.black);
    slider.position.set(-0.34, -0.34, side * 0.91); slider.castShadow = true; rover.add(slider);
    const sideStep = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.045, 0.16), finish.frame);
    sideStep.position.set(-0.30, -0.395, side * 1.00); sideStep.castShadow = true; rover.add(sideStep);
    for (let s = 0; s < 7; s++) {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 0.13), finish.trim);
      tread.position.set(-0.94 + s * 0.21, -0.369, side * 1.00); rover.add(tread);
    }
    for (const x of [-0.85, 0.16]) {
      const support = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 0.12), finish.frame);
      support.position.set(x, -0.26, side * 0.89); rover.add(support);
    }
  }
  for (const wheel of WHEEL_LAYOUT) {
    const side = Math.sign(wheel.z);
    const front = wheel.x > 0;
    if (front) {
      // Vertical inner fender post: carries the front bodywork down to the
      // chassis floor at the middle of the wheel opening without blocking
      // the tire or suspension.
      const fenderPost = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.71, 0.05), finish.damper);
      fenderPost.position.set(wheel.x, -0.115, side * 0.32);
      fenderPost.castShadow = true; fenderPost.receiveShadow = true;
      rover.add(fenderPost);
      // Diagonal braces tying the front fender/bumper area back into the
      // chassis rails, so the front clip no longer appears to float.
      addBeam(rover, new THREE.Vector3(2.02, -0.05, side * 0.86),
        new THREE.Vector3(1.88, -0.42, side * 0.32), 0.034, finish.frame);
      addBeam(rover, new THREE.Vector3(2.22, -0.22, side * 0.78),
        new THREE.Vector3(1.95, -0.43, side * 0.32), 0.028, finish.frame);
      addBeam(rover, new THREE.Vector3(2.02, -0.05, side * 0.86),
        new THREE.Vector3(2.10, -0.28, side * 0.80), 0.026, finish.frame);
      // Slanted body-coloured closeout panel covering the front lower corner
      // between the fender and the front bumper/chassis.
      const frontApron = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.30, 0.05), finish.blue);
      frontApron.position.set(2.16, -0.18, side * 0.895);
      frontApron.rotation.z = -0.35;
      frontApron.castShadow = true; frontApron.receiveShadow = true;
      rover.add(frontApron);
      // Slanted belly panel visible from underneath/front, bridging the front
      // crossmember/floor to the bumper area.
      if (side > 0) {
        const frontBelly = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.045, 1.0), finish.damper);
        frontBelly.position.set(2.01, -0.375, 0);
        frontBelly.rotation.z = 0.39;
        frontBelly.castShadow = true; frontBelly.receiveShadow = true;
        rover.add(frontBelly);
      }
    }
  }

  // Sculpted hood: a crowned, softly rounded shell with a blended centre
  // power dome. It replaces the old slab and rectangular centre bulge while
  // leaving the body tub and its hood collider as the underlying structure.
  const hoodX0 = 0.40, hoodX1 = 2.12, hoodHalfZ = 0.89;
  const hoodHeight = (x, z) => {
    const u = (x - hoodX0) / (hoodX1 - hoodX0);
    const v = z / hoodHalfZ;
    const side = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), 2.2)), 0.7);
    const dome = Math.exp(-Math.pow((x - 1.32) / 0.50, 2))
      * Math.exp(-Math.pow(v / 0.36, 2));
    const frontDrop = smoothstep(0.86, 1, u) * (0.45 + 0.55 * side);
    return 0.203 + 0.035 * side + 0.045 * dome - 0.006 * frontDrop;
  };
  const hoodColumns = 28, hoodRows = 24;
  const hoodPositions = [], hoodIndices = [];
  for (let ix = 0; ix <= hoodColumns; ix++) {
    const u = ix / hoodColumns;
    const x = hoodX0 + (hoodX1 - hoodX0) * u;
    for (let iz = 0; iz <= hoodRows; iz++) {
      const v = iz / hoodRows * 2 - 1;
      const z = v * hoodHalfZ;
      hoodPositions.push(x, hoodHeight(x, z), z);
    }
  }
  for (let ix = 0; ix < hoodColumns; ix++) {
    for (let iz = 0; iz < hoodRows; iz++) {
      const a = ix * (hoodRows + 1) + iz;
      const b = a + 1;
      const c = a + (hoodRows + 1);
      const d = c + 1;
      hoodIndices.push(a, b, c, b, d, c);
    }
  }
  const hoodGeometry = new THREE.BufferGeometry();
  hoodGeometry.setAttribute('position', new THREE.Float32BufferAttribute(hoodPositions, 3));
  hoodGeometry.setIndex(hoodIndices);
  hoodGeometry.computeVertexNormals();
  const hood = new THREE.Mesh(hoodGeometry, hoodMaterial);
  hood.castShadow = true; hood.receiveShadow = true; rover.add(hood);

  // Curved shoulder fairings bridge the raised fender tops down into the hood
  // instead of leaving a vertical slab edge between the two surfaces.
  for (const side of [-1, 1]) {
    const shoulderRows = 8;
    const shoulderPositions = [], shoulderIndices = [];
    for (let ix = 0; ix <= hoodColumns; ix++) {
      const x = 0.44 + (2.13 - 0.44) * ix / hoodColumns;
      for (let it = 0; it <= shoulderRows; it++) {
        const t = it / shoulderRows;
        const blend = smoothstep(0, 1, t);
        const z = side * (0.855 - 0.13 * blend);
        const targetY = hoodHeight(x, z) + 0.001;
        const y = 0.32 - (0.32 - targetY) * blend;
        shoulderPositions.push(x, y, z);
      }
    }
    for (let ix = 0; ix < hoodColumns; ix++) {
      for (let it = 0; it < shoulderRows; it++) {
        const a = ix * (shoulderRows + 1) + it;
        const b = a + 1;
        const c = a + (shoulderRows + 1);
        const d = c + 1;
        shoulderIndices.push(a, b, c, b, d, c);
      }
    }
    const shoulderGeometry = new THREE.BufferGeometry();
    shoulderGeometry.setAttribute('position', new THREE.Float32BufferAttribute(shoulderPositions, 3));
    shoulderGeometry.setIndex(shoulderIndices);
    shoulderGeometry.computeVertexNormals();
    const shoulder = new THREE.Mesh(shoulderGeometry, hoodMaterial);
    shoulder.castShadow = true; shoulder.receiveShadow = true; rover.add(shoulder);
  }

  // Small black hood latches sit at the local surface height; the old
  // rectangular louvre vents were removed.
  for (const side of [-1, 1]) {
    const latchY = hoodHeight(2.00, side * 0.70) + 0.006;
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.12), finish.black);
    latch.position.set(2.00, latchY, side * 0.70); rover.add(latch);
  }

  // Open A-pillar frame and contoured sport bar falling into the bed.
  for (const side of [-1, 1]) {
    const z = side * 0.82;
    addBeam(rover, new THREE.Vector3(0.78, 0.24, z), new THREE.Vector3(0.43, 0.88, z), 0.043, finish.cage);
    addBeam(rover, new THREE.Vector3(-0.63, 0.20, z), new THREE.Vector3(-0.63, 0.72, z), 0.045, finish.cage);
    addBeam(rover, new THREE.Vector3(-0.63, 0.72, z), new THREE.Vector3(-0.52, 0.88, z), 0.045, finish.cage);
    addBeam(rover, new THREE.Vector3(0.43, 0.88, z), new THREE.Vector3(-0.52, 0.88, z), 0.038, finish.cage);
    addBeam(rover, new THREE.Vector3(-0.52, 0.88, z), new THREE.Vector3(-1.03, 0.82, side * 0.80), 0.040, finish.cage);
    addBeam(rover, new THREE.Vector3(-1.03, 0.82, side * 0.80), new THREE.Vector3(-1.62, 0.58, side * 0.77), 0.040, finish.cage);
    addBeam(rover, new THREE.Vector3(-1.62, 0.58, side * 0.77), new THREE.Vector3(-2.07, 0.34, side * 0.75), 0.040, finish.cage);
  }
  addBeam(rover, new THREE.Vector3(0.43, 0.88, -0.82), new THREE.Vector3(0.43, 0.88, 0.82), 0.042, finish.cage);
  addBeam(rover, new THREE.Vector3(-0.63, 0.88, -0.82), new THREE.Vector3(-0.63, 0.88, 0.82), 0.045, finish.cage);
  addBeam(rover, new THREE.Vector3(-2.07, 0.34, -0.75), new THREE.Vector3(-2.07, 0.34, 0.75), 0.038, finish.cage);

  // Seven-slot Jeep grille with round headlights in rectangular black housings.
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.43, 0.72), finish.black);
  grille.position.set(2.235, 0.005, 0); rover.add(grille);
  for (let i = 0; i < 7; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.030), finish.blue);
    bar.position.set(2.265, 0.005, (i - 3) * 0.092); rover.add(bar);
  }
  for (const side of [-1, 1]) {
    const z = side * 0.69;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.40, 0.37), finish.black);
    housing.position.set(2.225, 0.025, z); rover.add(housing);
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.065, 24), finish.trim);
    bezel.rotation.z = -Math.PI / 2; bezel.position.set(2.278, 0.055, z); rover.add(bezel);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.070, 24), finish.lamp);
    lamp.rotation.z = -Math.PI / 2; lamp.position.set(2.320, 0.055, z); rover.add(lamp);
  }

  // Compact steel bumper, bull bar, fog lamps and skid plate.
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.94), finish.black);
  bumper.position.set(2.28, -0.13, 0); bumper.castShadow = true; rover.add(bumper);
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.20, 0.18), finish.frame);
    cap.position.set(2.30, -0.13, side * 0.83); rover.add(cap);
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.07, 16), finish.lamp);
    fog.rotation.z = -Math.PI / 2; fog.position.set(2.36, -0.13, side * 0.83); rover.add(fog);
    addBeam(rover, new THREE.Vector3(2.36, -0.10, side * 0.43), new THREE.Vector3(2.36, 0.06, side * 0.43), 0.022, finish.black);
  }
  addBeam(rover, new THREE.Vector3(2.36, 0.06, -0.43), new THREE.Vector3(2.36, 0.06, 0.43), 0.022, finish.black);
  const skid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.065, 1.22), finish.frame);
  skid.position.set(1.98, -0.175, 0); skid.rotation.z = -0.06; rover.add(skid);
  const winch = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.095, 0.34), finish.trim);
  winch.position.set(2.365, -0.105, 0); rover.add(winch);
  const fairlead = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.05, 0.19), finish.rim);
  fairlead.position.set(2.397, -0.105, 0); rover.add(fairlead);
  for (const side of [-1, 1]) {
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 12, Math.PI * 1.35), finish.red);
    hook.rotation.x = Math.PI / 2; hook.position.set(2.36, -0.225, side * 0.55); rover.add(hook);
  }

  // Open bed, dark ribbed liner and clean tailgate; intentionally no spare tire.
  const liner = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.035, 1.06), finish.trim);
  liner.position.set(-1.42, -0.152, 0); rover.add(liner);
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.015, 0.96), finish.black);
    rib.position.set(-2.02 + i * 0.23, -0.128, 0); rover.add(rib);
  }
  const tailTrim = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.18, 1.18), finish.black);
  tailTrim.position.set(-2.247, 0.02, 0); rover.add(tailTrim);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 1.92), finish.black);
  rearBumper.position.set(-2.24, -0.27, 0); rover.add(rearBumper);
  const hitch = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 0.12), finish.frame);
  hitch.position.set(-2.30, -0.31, 0); rover.add(hitch);
  const hitchBall = new THREE.Mesh(new THREE.SphereGeometry(0.030, 12, 8), finish.rim);
  hitchBall.position.set(-2.35, -0.31, 0); rover.add(hitchBall);

  // Left-hand-drive cabin: left is negative Z when the vehicle faces +X.
  for (const { z } of [{ role: 'driver', z: -0.34 }, { role: 'passenger', z: 0.34 }]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.43), finish.seat);
    base.position.set(-0.23, -0.35, z); base.castShadow = true; rover.add(base);
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.055, 0.39), finish.seatTrim);
    cushion.position.set(-0.20, -0.255, z); rover.add(cushion);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.48, 0.43), finish.seat);
    back.position.set(-0.52, -0.065, z); back.rotation.z = 0.15; back.castShadow = true; rover.add(back);
    const backPad = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.40, 0.37), finish.seatTrim);
    backPad.position.set(-0.42, -0.055, z); backPad.rotation.z = 0.15; rover.add(backPad);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.28), finish.seat);
    headrest.position.set(-0.55, 0.235, z); rover.add(headrest);
  }
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.48), finish.trim);
  dash.position.set(0.47, 0.17, 0); rover.add(dash);
  // Cluster grouped in front of the left-side driver.
  for (const z of [-0.44, -0.23]) {
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.018, 16), finish.black);
    gauge.rotation.z = -Math.PI / 2; gauge.position.set(0.365, 0.19, z); rover.add(gauge);
  }
  const wheelMount = new THREE.Group();
  wheelMount.position.set(0.20, 0.11, -0.34); wheelMount.rotation.y = Math.PI / 2; rover.add(wheelMount);
  const steeringWheel = new THREE.Group(); wheelMount.add(steeringWheel);
  steeringWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.009, 8, 32), finish.black));
  addBeam(steeringWheel, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.16, 0), 0.009, finish.hub);
  addBeam(steeringWheel, new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.14, -0.075, 0), 0.009, finish.hub);
  addBeam(steeringWheel, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.14, -0.075, 0), 0.009, finish.hub);
  steeringWheel.add(new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), finish.hub));
  addBeam(rover, new THREE.Vector3(0.43, 0.18, -0.34), new THREE.Vector3(0.20, 0.11, -0.34), 0.022, finish.rim);

  // Everything built so far is Scrambler bodywork. The wheel/suspension
  // hardware added after this marker is shared by the alternate body shell.
  rover.userData.bodyChildren = rover.children.slice();
  for (const wheel of WHEEL_LAYOUT) {
    const group = new THREE.Group(); group.position.set(wheel.x, wheelCenterY, wheel.z);
    rover.add(group); makeTire(THREE, addBeam, group, 1, finish);
    wheels.push({ group, meta: wheel });
  }

  // Visible coilover, damper, shock mounts, hub carriers and wishbone links.
  // Every link is rebuilt each frame from the kinematic hardpoints below.
  const G = SUSPENSION_GEOMETRY;
  const springPoints = [];
  for (let i = 0; i <= 84; i++) {
    const t = i / 84, angle = t * Math.PI * 2 * 10;
    springPoints.push(new THREE.Vector3(
      Math.cos(angle) * G.coilRadius, t - 0.5, Math.sin(angle) * G.coilRadius,
    ));
  }
  const springGeometry = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(springPoints), 168, G.coilWireRadius, 6, false,
  );
  const unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 8);
  const makeLink = (mat, radius) => {
    const mesh = new THREE.Mesh(unitCylinder, mat);
    mesh.scale.set(radius, 1, radius);
    mesh.castShadow = true; mesh.receiveShadow = true;
    rover.add(mesh);
    return mesh;
  };
  rover.userData.suspension = [];
  for (const wheel of WHEEL_LAYOUT) {
    const side = Math.sign(wheel.z);
    const coil = new THREE.Mesh(springGeometry, finish.spring);
    coil.castShadow = true; coil.receiveShadow = true; rover.add(coil);
    const damperBody = makeLink(finish.damper, 0.030);
    const damperRod = makeLink(finish.rim, 0.012);
    const lowerArmFront = makeLink(finish.damper, 0.022);
    const lowerArmRear = makeLink(finish.damper, 0.022);
    const lowerCrossbar = makeLink(finish.spring, 0.020);
    const lowerInnerCrossbar = makeLink(finish.spring, 0.020);
    const upperArm = makeLink(finish.damper, 0.015);
    const upperArmRear = makeLink(finish.damper, 0.015);
    const upright = makeLink(finish.trim, 0.038);
    const hubSpindle = makeLink(finish.rim, 0.035);
    const lowerBallJoint = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), finish.rim);
    const upperBallJoint = new THREE.Mesh(new THREE.SphereGeometry(0.012, 14, 10), finish.trim);
    const springSeatBottom = makeLink(finish.seat, 0.078);
    const springSeatTop = makeLink(finish.seat, 0.078);
    lowerBallJoint.castShadow = true; upperBallJoint.castShadow = true;
    rover.add(lowerBallJoint, upperBallJoint);
    const lowerShockBracket = makeLink(finish.spring, 0.020);
    const lowerMount = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), finish.rim);
    lowerMount.castShadow = true; rover.add(lowerMount);
    const upperMount = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 0.085), finish.damper);
    upperMount.position.set(
      wheel.x + G.shockXOffset, WHEEL_REST_CENTER_Y + G.shockTop.y, side * G.shockTop.z,
    );
    upperMount.castShadow = true; rover.add(upperMount);
    // Chassis subframe brackets, cross shafts and shock-tower braces physically
    // connect every fixed pivot and coilover mount to the visible body/rails.
    const restKin = suspensionKinematics(wheel, VEHICLE_CONFIG.restLength);
    const lowerMounts = [restKin.lowerInnerFront, restKin.lowerInnerRear];
    const upperMounts = [restKin.upperInnerFront, restKin.upperInnerRear];
    for (const p of lowerMounts) {
      addBeam(rover, new THREE.Vector3(p.x, -0.405, side * 0.32),
        new THREE.Vector3(p.x, p.y, p.z), 0.038, finish.spring);
    }
    for (const p of upperMounts) {
      addBeam(rover, new THREE.Vector3(p.x, -0.43, side * 0.32),
        new THREE.Vector3(p.x, p.y, p.z), 0.032, finish.damper);
    }
    if (wheel.x > 0) {
      // Front suspension subframe: a horizontal beam tucked into the floor
      // with drop brackets to both lower-arm inner bushings, so the front
      // wishbones visibly hang from the chassis.
      if (side > 0) {
        addBeam(rover, new THREE.Vector3(wheel.x - 0.02, -0.535, -0.40),
          new THREE.Vector3(wheel.x - 0.02, -0.535, 0.40), 0.045, finish.damper);
      }
      for (const p of lowerMounts) {
        addBeam(rover, new THREE.Vector3(p.x, -0.535, side * 0.32),
          new THREE.Vector3(p.x, p.y, p.z), 0.032, finish.spring);
      }
    }
    for (const p of [...lowerMounts, ...upperMounts]) {
      const bushing = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 9), finish.rim);
      bushing.position.set(p.x, p.y, p.z);
      bushing.castShadow = true; rover.add(bushing);
    }
    addBeam(rover,
      new THREE.Vector3(wheel.x + G.shockXOffset, -0.15, side * 0.89),
      new THREE.Vector3(restKin.shockTop.x, restKin.shockTop.y, restKin.shockTop.z),
      0.034, finish.frame);
    addBeam(rover,
      new THREE.Vector3(wheel.x + G.shockXOffset, -0.43, side * 0.32),
      new THREE.Vector3(restKin.shockTop.x, restKin.shockTop.y, restKin.shockTop.z),
      0.026, finish.frame);
    rover.userData.suspension.push({
      wheel, coil, damperBody, damperRod, lowerArmFront, lowerArmRear,
      lowerCrossbar, lowerInnerCrossbar, upperArm, upperArmRear,
      upright, hubSpindle, lowerMount, lowerShockBracket,
      lowerBallJoint, upperBallJoint,
      springSeatBottom, springSeatTop,
    });
  }
  rover.traverse(object => {
    if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
  });
  return { rover, wheels, steeringWheel };
}

// Apollo-era lunar roving vehicle body. It deliberately reuses the exact
// Scrambler wheel/suspension hardware and physical vehicle, swapping only the
// visual shell: open tubular frame, wire-mesh wheels, two seats, a T-handle
// controller, gold-foil equipment boxes and the high-gain antenna.
export function createApolloVehicleVisual(THREE, scene) {
  const model = createVehicleVisual(THREE, scene);
  const { rover, wheels } = model;

  // createVehicleVisual records the Scrambler body children immediately
  // before it adds the shared wheel/suspension hardware.
  for (const child of rover.userData.bodyChildren ?? []) rover.remove(child);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const apolloMetal = material(THREE, 0xb9bcb8, 0.58, 0.32);
  const apolloDark = material(THREE, 0x25292c, 0.82, 0.12);
  const apolloWhite = material(THREE, 0xd9d5ca, 0.72, 0.10);
  const apolloGold = material(THREE, 0xb48b47, 0.60, 0.42);
  const apolloSeat = material(THREE, 0x202428, 0.95, 0.02);
  const apolloWheelMetal = material(THREE, 0x999da0, 0.54, 0.38);
  const apolloTread = material(THREE, 0xb09a6a, 0.50, 0.45);
  const apolloSpring = material(THREE, 0xa7aaab, 0.38, 0.50);
  const apolloFender = new THREE.MeshStandardMaterial({
    color: 0x9b7c55, roughness: 0.86, metalness: 0.06, side: THREE.DoubleSide,
  });
  // Apollo body/lower-frame metals and the white equipment box block dust.
  // Wheel mesh materials stay out of the collision list.
  for (const material of [apolloMetal, apolloDark, apolloWhite, apolloSeat, apolloGold, apolloFender]) {
    material.userData.dustCollider = true;
  }
  // The LRV body sits much lower than the Scrambler tub. Keep its frame,
  // deck, seats and equipment in a dropped group while the solver-driven
  // suspension hardware stays at the true hub positions.
  const APOLLO_BODY_DROP = 0.60;
  const apolloBody = new THREE.Group();
  apolloBody.position.y = -APOLLO_BODY_DROP;
  rover.add(apolloBody);
  const tube = (a, b, radius, mat = apolloMetal) => beam(THREE, apolloBody, a, b, radius, mat);
  const supportTube = (a, b, radius, mat = apolloMetal) => beam(THREE, rover, a, b, radius, mat);

  // Keep the shared, physically driven double-wishbone hardware visible:
  // these are the same arm/coilover meshes the suspension solver animates.
  // Only the Scrambler body and its body-specific mounting brackets go away.
  for (const part of rover.userData.suspension ?? []) {
    const materials = {
      coil: apolloSpring,
      damperBody: apolloDark,
      damperRod: apolloMetal,
      lowerArmFront: apolloMetal,
      lowerArmRear: apolloMetal,
      lowerCrossbar: apolloMetal,
      lowerInnerCrossbar: apolloMetal,
      upperArm: apolloMetal,
      upperArmRear: apolloMetal,
      upright: apolloDark,
      hubSpindle: apolloMetal,
      lowerMount: apolloMetal,
      lowerShockBracket: apolloMetal,
      lowerBallJoint: apolloMetal,
      upperBallJoint: apolloDark,
      springSeatBottom: apolloGold,
      springSeatTop: apolloGold,
    };
    for (const [name, mat] of Object.entries(materials)) {
      if (part[name]?.isMesh) part[name].material = mat;
    }
  }
  const wheelGroups = new Set(wheels.map(wheel => wheel.group));
  const suspensionObjects = new Set();
  for (const part of rover.userData.suspension ?? []) {
    for (const value of Object.values(part)) {
      if (value?.isObject3D) suspensionObjects.add(value);
    }
  }
  for (const child of [...rover.children]) {
    if (child === apolloBody || wheelGroups.has(child) || suspensionObjects.has(child)) continue;
    rover.remove(child);
  }

  // Wire-mesh wheels: two wire side hoops, radial wire spokes and crossed
  // tread wires around the outer circumference.
  const buildMeshWheel = (group) => {
    for (const child of [...group.children]) group.remove(child);
    for (const side of [-1, 1]) {
      // Rounded metal shoulders replace the old sharp cylinder edges.
      const shoulder = new THREE.Mesh(
        new THREE.TorusGeometry(0.415, 0.025, 8, 48), apolloWheelMetal,
      );
      shoulder.position.z = side * 0.130; group.add(shoulder);
      for (const radius of [0.16, 0.23, 0.30, 0.37, 0.41]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radius, 0.0036, 5, 36), apolloWheelMetal,
        );
        ring.position.z = side * 0.153; group.add(ring);
      }
      for (let i = 0; i < 36; i++) {
        const angle = i * Math.PI * 2 / 36;
        beam(THREE, group,
          V(Math.cos(angle) * 0.065, Math.sin(angle) * 0.065, side * 0.154),
          V(Math.cos(angle + 0.04) * 0.414, Math.sin(angle + 0.04) * 0.414, side * 0.154),
          0.0034, apolloWheelMetal);
      }
      // The inner titanium bump-stop hoop and its vented spokes support the
      // woven tyre and are visible through the open sidewall mesh.
      const bumpStop = new THREE.Mesh(
        new THREE.TorusGeometry(0.352, 0.012, 7, 44), apolloDark,
      );
      bumpStop.position.z = side * 0.065; group.add(bumpStop);
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI * 2 / 12;
        beam(THREE, group,
          V(Math.cos(angle) * 0.075, Math.sin(angle) * 0.075, side * 0.065),
          V(Math.cos(angle) * 0.352, Math.sin(angle) * 0.352, side * 0.065),
          0.0075, apolloWheelMetal);
      }
      const dustCover = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.060, 20), apolloDark,
      );
      dustCover.rotation.x = Math.PI / 2; dustCover.position.z = side * 0.170;
      group.add(dustCover);
      const centerCap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 0.066, 16), apolloGold,
      );
      centerCap.rotation.x = Math.PI / 2; centerCap.position.z = side * 0.182;
      group.add(centerCap);
    }
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.080, 0.080, 0.17, 16), apolloDark,
    );
    hub.rotation.x = Math.PI / 2; group.add(hub);
    // Crossed tread wires follow a slightly convex barrel instead of a
    // straight cylinder, so the tyre has rounded shoulders.
    for (let i = 0; i < 48; i++) {
      const angle = i * Math.PI * 2 / 48;
      const crossed = angle + (i % 2 ? 0.17 : -0.17);
      const mid = (angle + crossed) * 0.5;
      beam(THREE, group,
        V(Math.cos(angle) * 0.416, Math.sin(angle) * 0.416, -0.150),
        V(Math.cos(mid) * 0.437, Math.sin(mid) * 0.437, 0),
        0.0032, apolloWheelMetal);
      beam(THREE, group,
        V(Math.cos(mid) * 0.437, Math.sin(mid) * 0.437, 0),
        V(Math.cos(crossed) * 0.416, Math.sin(crossed) * 0.416, 0.150),
        0.0032, apolloWheelMetal);
    }
    for (const z of [-0.12, -0.06, 0, 0.06, 0.12]) {
      const radius = 0.437 - 0.024 * Math.pow(Math.abs(z) / 0.154, 2);
      const treadHoop = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.0033, 5, 40), apolloWheelMetal,
      );
      treadHoop.position.z = z; group.add(treadHoop);
    }
    // Chevron tread strips cover about half of the wire-mesh surface, like
    // the riveted titanium treads on the Apollo LRV wheels.
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI * 2 / 20;
      const tip = angle + 0.10;
      beam(THREE, group,
        V(Math.cos(angle) * 0.416, Math.sin(angle) * 0.416, -0.145),
        V(Math.cos(tip) * 0.437, Math.sin(tip) * 0.437, 0),
        0.0072, apolloTread);
      beam(THREE, group,
        V(Math.cos(tip) * 0.437, Math.sin(tip) * 0.437, 0),
        V(Math.cos(angle) * 0.416, Math.sin(angle) * 0.416, 0.145),
        0.0072, apolloTread);
    }
  };
  for (const wheel of wheels) buildMeshWheel(wheel.group);
  const apolloRadiusScale = (APOLLO_LRV_SPECS.wheelDiameterM * 0.5) / 0.44;
  const apolloWidthScale = APOLLO_LRV_SPECS.wheelWidthM / 0.32;
  for (const wheel of wheels) {
    wheel.group.scale.set(
      apolloRadiusScale, apolloRadiusScale, apolloWidthScale,
    );
  }
  // Fiberglass fenders. They follow each wheel's suspension travel without
  // spinning, so they clear the wire wheel and keep the Apollo silhouette.
  const fenderGeometry = new THREE.CylinderGeometry(
    0.49, 0.49, 0.29, 28, 1, true, Math.PI / 2, Math.PI,
  );
  const apolloFenders = [];
  for (const wheel of wheels) {
    const fender = new THREE.Group();
    const shell = new THREE.Mesh(fenderGeometry, apolloFender);
    shell.rotation.x = Math.PI / 2;
    shell.castShadow = true; shell.receiveShadow = true;
    fender.add(shell);
    for (const z of [-0.13, 0.13]) {
      beam(THREE, fender, V(0, 0.06, z), V(0, 0.45, z), 0.011, apolloDark);
    }
    rover.add(fender);
    apolloFenders.push({ group: fender, wheel: wheel.meta });
  }
  model.apolloFenders = apolloFenders;

  // Central rectangular chassis: the Apollo deck is the red-outline
  // rectangle, with four separate rectangular lower-arm mounting tabs at the
  // front/rear corners (the green sketch regions). The lower ladder is gone,
  // so the wishbones and coilovers travel outside it instead of through it.
  for (const side of [-1, 1]) {
    tube(V(-1.34, 0.11, side * 0.24), V(1.34, 0.11, side * 0.24), 0.032);
  }
  tube(V(0, 0.11, -0.24), V(0, 0.11, 0.24), 0.022);
  for (const wheel of WHEEL_LAYOUT) {
    const side = Math.sign(wheel.z);
    const tab = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.070, 0.070), apolloMetal,
    );
    tab.position.set(wheel.x, -0.575, side * 0.22);
    tab.castShadow = true; tab.receiveShadow = true; rover.add(tab);
  }
  // Rear box-section crossmember tying both rear lower-arm mounts and the
  // deck into a closed section, so torsional loads have a direct load path.
  const rearBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.14, 0.44), apolloMetal,
  );
  rearBox.position.set(-1.50, -0.57, 0);
  rearBox.castShadow = true; rearBox.receiveShadow = true; rover.add(rearBox);
  // Body-specific tubular towers and crossmembers for the shared double
  // wishbone. The arms/coilovers themselves are the actual solver-driven
  // meshes; these tubes only attach their inner pivots to the Apollo frame.
  for (const axleX of [1.5, -1.5]) {
    const axleMeta = WHEEL_LAYOUT.find(wheel => wheel.x === axleX && wheel.z > 0);
    const rest = suspensionKinematics(axleMeta, VEHICLE_CONFIG.restLength);
    supportTube(V(axleX, rest.upperInnerFront.y, -0.20),
      V(axleX, rest.upperInnerFront.y, 0.20), 0.026);
    supportTube(V(rest.shockTop.x, rest.shockTop.y, -0.52),
      V(rest.shockTop.x, rest.shockTop.y, 0.52), 0.028);
  }
  for (const wheel of WHEEL_LAYOUT) {
    const side = Math.sign(wheel.z);
    const rest = suspensionKinematics(wheel, VEHICLE_CONFIG.restLength);
    const upperY = rest.upperInnerFront.y;
    // The wishbone inner-pivot spread is wider than the old 0.16 m hanger
    // positions. Use the solved pivot locations directly so the two top
    // hangers meet the upper arm instead of hanging loose between the arms.
    supportTube(V(rest.upperInnerRear.x, upperY, side * 0.20),
      V(rest.upperInnerFront.x, upperY, side * 0.20), 0.025);
    for (const pivot of [rest.upperInnerFront, rest.upperInnerRear]) {
      supportTube(
        V(pivot.x, 0.11 - APOLLO_BODY_DROP, side * 0.24),
        V(pivot.x, pivot.y, pivot.z), 0.022,
      );
    }
    for (const p of [
      rest.lowerInnerFront, rest.lowerInnerRear,
      rest.upperInnerFront, rest.upperInnerRear,
    ]) {
      const bushing = new THREE.Mesh(
        new THREE.SphereGeometry(0.034, 10, 8), apolloMetal,
      );
      bushing.position.set(p.x, p.y, p.z);
      bushing.castShadow = true; rover.add(bushing);
    }
    const coilMount = new THREE.Mesh(
      new THREE.BoxGeometry(0.10, 0.055, 0.090), apolloDark,
    );
    coilMount.position.set(rest.shockTop.x, rest.shockTop.y, rest.shockTop.z);
    coilMount.castShadow = true; rover.add(coilMount);
    supportTube(V(rest.shockTop.x, 0.03 - APOLLO_BODY_DROP, side * 0.32),
      V(rest.shockTop.x, rest.shockTop.y, rest.shockTop.z), 0.024);
  }
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(2.68, 0.045, 0.84), apolloDark,
  );
  deck.position.set(0.0, 0.065, 0);
  deck.castShadow = true; deck.receiveShadow = true; apolloBody.add(deck);

  // Two hammock-style seats.
  for (const z of [-0.33, 0.33]) {
    const seatBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.10, 0.40), apolloSeat,
    );
    seatBase.position.set(-0.25, 0.16, z);
    seatBase.rotation.z = 0.02;
    seatBase.castShadow = true; seatBase.receiveShadow = true; apolloBody.add(seatBase);
    const seatBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.44, 0.40), apolloSeat,
    );
    seatBack.position.set(-0.52, 0.39, z);
    seatBack.rotation.z = 0.15;
    seatBack.castShadow = true; seatBack.receiveShadow = true; apolloBody.add(seatBack);
    tube(V(-0.56, 0.19, z - 0.21), V(-0.56, 0.61, z - 0.21), 0.012);
    tube(V(-0.56, 0.19, z + 0.21), V(-0.56, 0.61, z + 0.21), 0.012);
    tube(V(-0.56, 0.61, z - 0.21), V(-0.56, 0.61, z + 0.21), 0.012);
    const footrest = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.025, 0.30), apolloMetal,
    );
    footrest.position.set(0.12, 0.10, z);
    footrest.castShadow = true; footrest.receiveShadow = true; apolloBody.add(footrest);
  }

  // Centre instrument console and T-handle steering controller.
  const consoleBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.40, 0.12, 0.30), apolloWhite,
  );
  consoleBox.position.set(0.26, 0.145, 0);
  consoleBox.castShadow = true; consoleBox.receiveShadow = true; apolloBody.add(consoleBox);
  tube(V(0.32, 0.205, 0), V(0.32, 0.23, 0), 0.045, apolloDark);
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.32, 0.23, 0);
  apolloBody.add(steeringWheel);
  const pivot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.065, 0.035, 18), apolloDark,
  );
  pivot.position.y = 0.017; pivot.castShadow = true; steeringWheel.add(pivot);
  beam(THREE, steeringWheel, V(0, 0.025, 0), V(0, 0.19, 0), 0.018, apolloDark);
  beam(THREE, steeringWheel, V(0, 0.19, -0.13), V(0, 0.19, 0.13), 0.024, apolloGold);
  for (const z of [-0.13, 0.13]) {
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8), apolloDark);
    grip.position.set(0, 0.19, z); grip.castShadow = true; steeringWheel.add(grip);
  }

  // Gold-foil equipment boxes behind the seats.
  for (const z of [-0.38, 0.38]) {
    const foil = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.22, 0.28), apolloGold,
    );
    foil.position.set(-1.05, 0.17, z);
    foil.castShadow = true; foil.receiveShadow = true; apolloBody.add(foil);
  }

  // High-gain umbrella on the left outboard front frame member and the
  // low-gain whip between the seats, matching the Apollo LRV layout.
  const hgaX = 1.70, hgaZ = -0.50;
  // The high-gain umbrella stays at the LRV's outboard front-left position;
  // a short chassis bracket now carries its base from the central deck.
  tube(V(1.28, 0.06, -0.36), V(hgaX, 0.06, hgaZ), 0.014, apolloMetal);
  tube(V(hgaX, 0.06, hgaZ), V(hgaX, 1.02, hgaZ), 0.016);
  const umbrella = new THREE.Mesh(
    new THREE.ConeGeometry(0.38, 0.16, 28, 1, true), apolloGold,
  );
  umbrella.position.set(hgaX, 0.99, hgaZ);
  umbrella.castShadow = true; umbrella.receiveShadow = true; apolloBody.add(umbrella);
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI * 2 / 12;
    tube(V(hgaX, 1.06, hgaZ),
      V(hgaX + Math.cos(angle) * 0.375, 0.92, hgaZ + Math.sin(angle) * 0.375),
      0.0055, apolloGold);
  }

  tube(V(-0.10, 0.06, 0.0), V(-0.10, 0.82, 0.0), 0.012);
  const whipTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 10, 8), apolloGold,
  );
  whipTip.position.set(-0.10, 0.84, 0.0); apolloBody.add(whipTip);


  model.steeringWheel = steeringWheel;
  model.variant = 'apollo';
  rover.traverse(object => {
    if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
  });
  return model;
}

// Lunar regolith mechanical properties. These are soil properties (not tire
// friction coefficients): traction is derived every step from the live wheel
// load, the live contact patch and Mohr-Coulomb shear strength.
export const REGOLITH = Object.freeze({
  bearingModulus: 8.2e5, // N/m^(n+1), JSC-1A/Apollo-era lunar soil k_phi
  cohesiveModulus: 2800, // N/m^(n+1), JSC-1A/Bekker k_c
  sinkageExponent: 1.0, // Bekker n for the calibrated lunar-soil data
  cohesion: 1600, // Pa, Apollo in-situ shear strength
  frictionAngle: 0.610865, // rad, 35 degrees from LRV track analysis
  bulkDensity: 1600, // kg/m^3, lunar regolith bulk density
  longitudinalShearDeformation: 0.030, // m
  lateralShearDeformation: 0.025, // m
  roughnessScale: 0.055, // m local footprint roughness
  minContactFraction: 0.18,
  // Measured Apollo LRV track depth is about 1.25 cm (2.3% nominal slip);
  // the rigid-wheel contact patch overpredicts it because the real wheel was
  // a flexible wire mesh. Motion resistance is therefore evaluated at a
  // calibrated effective sinkage, not at the rigid-wheel patch depth.
  trackSinkageM: 0.0125,
  // LRV bulldozing example: R_b = b sin(a+phi)/(2 sin a cos phi) *
  // (2 z c Kc + gamma z^2 Kgamma). Kc and Kgamma are calibrated to the
  // published LRV example. The effective sinkage is the measured 1.25 cm
  // Apollo LRV track depth; this is the flexible-wheel calibration point.
  bulldozingCohesionCoefficient: 4.34,
  bulldozingDensityCoefficient: 0.002,
});

export const VEHICLE_CONFIG = {
  mass: 2000, gravity: 1.625, wheelRadius: 0.44, wheelInertia: 1.65,
  maxCompressionRate: 12.0, suspensionFilterHz: 120, normalFilterHz: 10,
  bumpStopTravelFraction: 0.75, bumpRate: 10000, bumpDamping: 80000,
  bumpDampingHighSpeedStart: 3.0, bumpDampingHighSpeedEnd: 3.8,
  maxWheelLoadFactor: 25.0, // wheel/strut structural ceiling (static-load multiples)
  connectionY: -0.06, restLength: 0.65,
  springRate: 5800, springPreload: 400,
  emDamper: {
    motorConstant: 24, // N/A force constant and V/(m/s) back-EMF constant
    gearRatio: 1.0,
    resistance: 0.10, // ohm (higher low-speed damping, less springy rebound)
    maxCurrentCompression: 110, // A compression chopper limit
    maxCurrentRebound: 600, // A rebound chopper limit (energy recovery)
    maxCurrentHighSpeed: 110, // same as low-speed chopper limit
    highSpeedStart: 2.5, highSpeedEnd: 3.8, // m/s shaft speed ramp
    regenEfficiency: 0.65,
  },
  antiRollFront: 6000, antiRollRear: 16000,
  antiRollDampingFront: 800, antiRollDampingRear: 1400,
  angularDamping: 0.35,
  tireWidth: 0.32, tireCurveShape: 1.5,
  lateralRelaxationHz: 65, minSteerFraction: 0.01,
  frontDriveShare: 0.40,
  steeringTaperStart: 14, steeringTaperEnd: 28, steeringTaperAmount: 0.55,
  pneumaticTrail: 0.075, casterTrail: 0.035,
  steeringAssistStiffness: 4000, steeringAssistDamping: 50, steeringInertia: 0.22,
  // Drivetrain rating: 5 kW of motor shaft power. A finite low-speed torque
  // plateau is set by the assumed base-speed ratio; above base speed torque is
  // limited by constant power. The 40/60 split gives 40% of the power to the
  // front axle and 60% to the rear axle. Scrambler motor speed and gear ratio
  // are documented assumptions (see README): 6,000 rpm, 25:1, 0.20 base-speed
  // fraction, 0.90 drivetrain efficiency.
  maxDrivePower: 5000, maxBrakeTorque: 800, maxSteerAngle: 0.68,
  motorMaxRpm: 6000, gearRatio: 25, motorBaseSpeedFraction: 0.20,
  drivetrainEfficiency: 0.90, motorEfficiency: 0.85, controllerEfficiency: 0.95,
  regenTorqueFraction: 0.45, regenEfficiency: 0.65,
  batteryEnergyWh: null, batteryChargeEfficiency: 0.95,
};

// Official Apollo Lunar Roving Vehicle values used by the Apollo profile.
// These are the vehicle's operating values, not arbitrary tire-grip inputs.
export const APOLLO_LRV_SPECS = Object.freeze({
  dryMassKg: 209, operationalMassKg: 725,
  driveMotorCount: 4, motorPowerEachW: 190, totalDrivePowerW: 760,
  motorMaxRpm: 10000, gearRatio: 80,
  designTopSpeedKmh: 13,
  wheelDiameterM: 0.81, wheelWidthM: 0.23,
  springRateNm: 2627, jounceM: 0.1524, reboundM: 0.1016,
  batteryVoltageV: 36, batteryCapacityAh: 121, batteryCount: 2,
  batteryEnergyWh: 8712, rangeKm: 92,
});

// Snapshot of the original Scrambler setup. Profiles are full configs so a
// switch back cannot leave Apollo-only values such as a wheel-speed limit.
const BASE_VEHICLE_CONFIG = Object.freeze({
  ...VEHICLE_CONFIG,
  emDamper: Object.freeze({ ...VEHICLE_CONFIG.emDamper }),
});

// Suspension presets. Earth mode scales spring, damping, bump-stop and
// anti-roll rates for 1 g while keeping the same static ride height. The
// electromagnetic damper resistance is chosen for roughly the same damping
// ratio at the higher wheel rate.
export const SUSPENSION_MODES = {
  moon: {
    springRate: 5800, springPreload: 400,
    bumpRate: 10000, bumpDamping: 80000, bumpDampingHighSpeedStart: 3.0, bumpDampingHighSpeedEnd: 3.8,
    antiRollFront: 6000, antiRollRear: 16000, antiRollDampingFront: 800, antiRollDampingRear: 1400,
    emDamper: {
      motorConstant: 24, gearRatio: 1, resistance: 0.10,
      maxCurrentCompression: 110, maxCurrentRebound: 600, maxCurrentHighSpeed: 110,
      highSpeedStart: 2.5, highSpeedEnd: 3.8, regenEfficiency: 0.65,
    },
  },
  earth: {
    springRate: 35000, springPreload: 2400,
    bumpRate: 60000, bumpDamping: 480000, bumpDampingHighSpeedStart: 3.0, bumpDampingHighSpeedEnd: 3.8,
    antiRollFront: 36000, antiRollRear: 96000, antiRollDampingFront: 4800, antiRollDampingRear: 8400,
    emDamper: {
      motorConstant: 24, gearRatio: 1, resistance: 0.045,
      maxCurrentCompression: 660, maxCurrentRebound: 3600, maxCurrentHighSpeed: 660,
      highSpeedStart: 2.5, highSpeedEnd: 3.8, regenEfficiency: 0.65,
    },
  },
};

const APOLLO_SPRING_SCALE = SUSPENSION_MODES.earth.springRate
  / SUSPENSION_MODES.moon.springRate;
// The 725 kg Apollo cannot use the Scrambler's bump-stop and anti-roll rates
// unchanged: 10 kN/m bump stops gave ~42x static wheel load on a landing.
// Scale force rates by mass and damping by the modal damping scale
// sqrt(mass ratio * spring-rate ratio). The electromagnetic damper stays as
// calibrated because it controls rebound without changing that landing peak.
const APOLLO_MASS_SCALE = APOLLO_LRV_SPECS.operationalMassKg / 2000;
const APOLLO_DAMPING_SCALE = Math.sqrt(
  APOLLO_MASS_SCALE * (APOLLO_LRV_SPECS.springRateNm / SUSPENSION_MODES.moon.springRate),
);
const apolloPreset = (base, springRate) => Object.freeze({
  ...base,
  springRate,
  springPreload: 0,
  bumpRate: base.bumpRate * APOLLO_MASS_SCALE,
  bumpDamping: base.bumpDamping * APOLLO_DAMPING_SCALE,
  antiRollFront: base.antiRollFront * APOLLO_MASS_SCALE,
  antiRollRear: base.antiRollRear * APOLLO_MASS_SCALE,
  antiRollDampingFront: base.antiRollDampingFront * APOLLO_DAMPING_SCALE,
  antiRollDampingRear: base.antiRollDampingRear * APOLLO_DAMPING_SCALE,
});
const APOLLO_SUSPENSION_MODES = Object.freeze({
  moon: apolloPreset(SUSPENSION_MODES.moon, APOLLO_LRV_SPECS.springRateNm),
  earth: apolloPreset(SUSPENSION_MODES.earth, APOLLO_LRV_SPECS.springRateNm * APOLLO_SPRING_SCALE),
});

export const VEHICLE_PROFILES = Object.freeze({
  scrambler: BASE_VEHICLE_CONFIG,
  apollo: Object.freeze({
    ...BASE_VEHICLE_CONFIG,
    emDamper: BASE_VEHICLE_CONFIG.emDamper,
    mass: APOLLO_LRV_SPECS.operationalMassKg,
    maxDrivePower: APOLLO_LRV_SPECS.totalDrivePowerW,
    frontDriveShare: 0.50,
    rearSteerRatio: 1,
    motorMaxRpm: APOLLO_LRV_SPECS.motorMaxRpm,
    gearRatio: APOLLO_LRV_SPECS.gearRatio,
    motorBaseSpeedFraction: 0.28,
    drivetrainEfficiency: 0.85,
    designSpeedKmh: APOLLO_LRV_SPECS.designTopSpeedKmh,
    batteryEnergyWh: APOLLO_LRV_SPECS.batteryEnergyWh,
    wheelRadius: APOLLO_LRV_SPECS.wheelDiameterM * 0.5,
    tireWidth: APOLLO_LRV_SPECS.wheelWidthM,
  }),
});

let activeVehicleProfile = 'scrambler';
let activeSuspensionMode = 'moon';

function suspensionPresetFor(vehicleMode, mode) {
  const presets = vehicleMode === 'apollo' ? APOLLO_SUSPENSION_MODES : SUSPENSION_MODES;
  return presets[mode] ?? presets.moon;
}

export function setSuspensionMode(mode) {
  activeSuspensionMode = mode in SUSPENSION_MODES ? mode : 'moon';
  const preset = suspensionPresetFor(activeVehicleProfile, activeSuspensionMode);
  VEHICLE_CONFIG.springRate = preset.springRate;
  VEHICLE_CONFIG.springPreload = preset.springPreload;
  VEHICLE_CONFIG.bumpRate = preset.bumpRate;
  VEHICLE_CONFIG.bumpDamping = preset.bumpDamping;
  VEHICLE_CONFIG.bumpDampingHighSpeedStart = preset.bumpDampingHighSpeedStart;
  VEHICLE_CONFIG.bumpDampingHighSpeedEnd = preset.bumpDampingHighSpeedEnd;
  VEHICLE_CONFIG.antiRollFront = preset.antiRollFront;
  VEHICLE_CONFIG.antiRollRear = preset.antiRollRear;
  VEHICLE_CONFIG.antiRollDampingFront = preset.antiRollDampingFront;
  VEHICLE_CONFIG.antiRollDampingRear = preset.antiRollDampingRear;
  VEHICLE_CONFIG.emDamper = { ...preset.emDamper };
  return preset;
}

// Apply one rover's full physical profile. Only the active rover is stepped,
// so a single live VEHICLE_CONFIG can be swapped safely when selecting it.
export function applyVehicleProfile(mode) {
  const profile = VEHICLE_PROFILES[mode] ?? VEHICLE_PROFILES.scrambler;
  activeVehicleProfile = mode in VEHICLE_PROFILES ? mode : 'scrambler';
  for (const [key, value] of Object.entries(profile)) {
    VEHICLE_CONFIG[key] = key === 'emDamper' ? { ...value } : value;
  }
  if (!('maxWheelAngularSpeed' in profile)) delete VEHICLE_CONFIG.maxWheelAngularSpeed;
  if (!('rearSteerRatio' in profile)) delete VEHICLE_CONFIG.rearSteerRatio;
  if (!('designSpeedKmh' in profile)) delete VEHICLE_CONFIG.designSpeedKmh;
  setSuspensionMode(activeSuspensionMode);
  return profile;
}

// Recompute the existing vehicle's coilover setup after a mode change without
// rebuilding the terrain or touching any physics equations.
export function refreshSuspensionSetup(vehicle) {
  for (const wheel of vehicle.wheels) {
    const limits = suspensionTravelLimits(wheel.meta);
    const rest = limits.rest;
    const rate = VEHICLE_CONFIG.springRate / (rest.motionRatio * rest.coilAxis.y);
    const preloadCompression = VEHICLE_CONFIG.springPreload / (rate * rest.coilAxis.y);
    wheel.coil.rate = rate;
    wheel.coil.freeLength = rest.coilLength + preloadCompression;
    wheel.coil.preloadCompression = preloadCompression;
    wheel.suspensionLength = VEHICLE_CONFIG.restLength - staticSuspensionSag();
    wheel.bumpLengthLimit = limits.bumpLengthLimit;
    wheel.droopLengthLimit = limits.droopLengthLimit;
    wheel.maxCompressionTravel = limits.maxCompressionTravel;
    wheel.maxDroopTravel = limits.maxDroopTravel;
    wheel.shockMinLength = limits.shockMinLength;
    wheel.shockMaxLength = limits.shockMaxLength;
  }
}

export const WHEEL_REST_CENTER_Y = VEHICLE_CONFIG.connectionY - VEHICLE_CONFIG.restLength;

export function staticSuspensionSag() {
  const staticLoad = VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity / 4;
  return Math.max(0, staticLoad - VEHICLE_CONFIG.springPreload) / VEHICLE_CONFIG.springRate;
}

const activeSuspensionModel = createSuspensionModel('doubleWishbone', VEHICLE_CONFIG);

// The selected suspension model solves its control arms, upright, camber
// curve, motion ratio and coilover geometry for a vertical travel. Returns
// chassis-local coordinates (the same frame as WHEEL_LAYOUT).
export function suspensionKinematics(meta, suspensionLength) {
  let result;
  if (meta.z < 0) {
    const mirrored = activeSuspensionModel.kinematics(
      { ...meta, z: -meta.z }, suspensionLength, WHEEL_REST_CENTER_Y,
    );
    const flip = p => (p ? { ...p, z: -p.z } : p);
    result = {
      ...mirrored,
      camber: -mirrored.camber,
      theta: -mirrored.theta,
      hub: flip(mirrored.hub),
      lowerPivot: flip(mirrored.lowerPivot),
      lowerBallJoint: flip(mirrored.lowerBallJoint),
      upperPivot: flip(mirrored.upperPivot),
      upperBallJoint: flip(mirrored.upperBallJoint),
      lowerInnerFront: flip(mirrored.lowerInnerFront),
      lowerInnerRear: flip(mirrored.lowerInnerRear),
      upperInnerFront: flip(mirrored.upperInnerFront),
      upperInnerRear: flip(mirrored.upperInnerRear),
      tieRodInner: flip(mirrored.tieRodInner),
      tieRodOuter: flip(mirrored.tieRodOuter),
      shockTop: flip(mirrored.shockTop),
      shockBottom: flip(mirrored.shockBottom),
      coilAxis: { ...mirrored.coilAxis, z: -mirrored.coilAxis.z },
      trackChange: -mirrored.trackChange,
      instantCenter: flip(mirrored.instantCenter),
    };
  } else {
    result = activeSuspensionModel.kinematics(meta, suspensionLength, WHEEL_REST_CENTER_Y);
  }
  // Keep every wheel at its chassis track position while compressing: the
  // wider wishbone inner pivots otherwise make the unconstrained rear track
  // scrub large enough to pull the tyre into the bed sidewall. This removes
  // only the lateral arc component, leaving camber and vertical travel intact.
  if (Math.abs(meta.x) > 0) {
    const dz = meta.z - result.hub.z;
    if (Math.abs(dz) > 1e-9) {
      result.hub.z = meta.z;
      result.lowerBallJoint.z += dz;
      result.upperBallJoint.z += dz;
      result.shockBottom.z += dz;
      if (result.tieRodOuter) result.tieRodOuter.z += dz;
      result.trackChange = 0;
      const dx = result.shockTop.x - result.shockBottom.x;
      const dy = result.shockTop.y - result.shockBottom.y;
      const dzAxis = result.shockTop.z - result.shockBottom.z;
      const length = Math.hypot(dx, dy, dzAxis);
      result.coilLength = length;
      result.coilAxis = { x: dx / length, y: dy / length, z: dzAxis / length };
    }
  }
  return result;
}

export function getSuspensionModel(type = 'doubleWishbone') {
  return createSuspensionModel(type, VEHICLE_CONFIG);
}

function suspensionLengthForCoilLength(meta, targetCoilLength) {
  const solveMeta = meta.z < 0 ? { ...meta, z: -meta.z } : meta;
  let low = VEHICLE_CONFIG.restLength - 0.45;
  let high = VEHICLE_CONFIG.restLength + 0.30;
  for (let i = 0; i < 42; i++) {
    const mid = (low + high) * 0.5;
    const coilLength = activeSuspensionModel.kinematics(solveMeta, mid, WHEEL_REST_CENTER_Y).coilLength;
    if (coilLength > targetCoilLength) high = mid; else low = mid;
  }
  return (low + high) * 0.5;
}

// Travel limits come from the physical shock stroke: the coilover can extend
// to its fully-open length and compress to its bump-stop length. Mapping those
// coil lengths back through the wishbone kinematics gives the actual hub travel
// limits; there is no separate hardcoded droop or compression clamp.
export function suspensionTravelLimits(meta) {
  const G = SUSPENSION_GEOMETRY;
  const solveMeta = meta.z < 0 ? { ...meta, z: -meta.z } : meta;
  const rest = activeSuspensionModel.kinematics(solveMeta, VEHICLE_CONFIG.restLength, WHEEL_REST_CENTER_Y);
  const shockMinLength = rest.coilLength - G.shockStroke.compression;
  const shockMaxLength = rest.coilLength + G.shockStroke.extension;
  const bumpLengthLimit = suspensionLengthForCoilLength(meta, shockMinLength);
  const droopLengthLimit = suspensionLengthForCoilLength(meta, shockMaxLength);
  return {
    rest,
    shockMinLength, shockMaxLength,
    bumpLengthLimit, droopLengthLimit,
    maxCompressionTravel: VEHICLE_CONFIG.restLength - bumpLengthLimit,
    maxDroopTravel: droopLengthLimit - VEHICLE_CONFIG.restLength,
  };
}

function restCoilState(meta) {
  return suspensionKinematics(meta, VEHICLE_CONFIG.restLength);
}

export function vehicleSpawnHeight(heightAt, x, z) {
  let high = heightAt(x, z);
  for (const wheel of WHEEL_LAYOUT) high = Math.max(high, heightAt(x + wheel.x, z + wheel.z));
  // Keep the sealed floor clear of crater rims at spawn; the spring height is
  // still set by wheel contact geometry, not by a stability correction.
  let bodyHigh = high;
  for (let dx = -2.0; dx <= 2.01; dx += 0.5) for (let dz = -0.85; dz <= 0.86; dz += 0.35)
    bodyHigh = Math.max(bodyHigh, heightAt(x + dx, z + dz));
  const wheelClearance = high + VEHICLE_CONFIG.restLength + VEHICLE_CONFIG.wheelRadius
    - VEHICLE_CONFIG.connectionY - staticSuspensionSag();
  return Math.max(wheelClearance, bodyHigh + 0.52);
}

export function createVehiclePhysics({ RAPIER, world, startY = 0.915 }) {
  const chassis = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, startY, 0)
      // No aerodynamic drag: the Moon has no atmosphere. Top speed is set
      // only by available power and the physical rolling/tire losses.
      .setLinearDamping(0).setAngularDamping(VEHICLE_CONFIG.angularDamping).setCanSleep(false),
  );
  // The rounded structural tub matches the visible body envelope: its bottom
  // is the body sill/floor, not a hidden box hanging below the skid plate.
  const { tub, parts: bodyParts } = BODY_COLLIDER_LAYOUT;
  const tubHalf = tub.half, tubRound = tub.round;
  const tubShape = tubRound > 0
    ? RAPIER.ColliderDesc.roundCuboid(
      tubHalf[0] - tubRound, tubHalf[1] - tubRound, tubHalf[2] - tubRound, tubRound,
    )
    : RAPIER.ColliderDesc.cuboid(...tubHalf);
  const chassisCollider = world.createCollider(
    tubShape
      .setTranslation(...tub.at)
      .setDensity(1)
      .setFriction(0.12).setRestitution(0)
      .setCollisionGroups(COLLISION_GROUPS.chassisClearanceGroups)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), chassis,
  );
  // Rounded-box volume is smaller than its bounding box. The visible tub
  // carries 24% of the mass; a low internal chassis/drivetrain mass block
  // (non-colliding, collision groups 0) lowers the CG to a realistic height
  // and restores front axle load under acceleration.
  const roundedMassAtUnitDensity = chassisCollider.mass();
  const bodyShellMass = VEHICLE_CONFIG.mass * 0.24;
  if (roundedMassAtUnitDensity > 0) {
    chassisCollider.setDensity(bodyShellMass / roundedMassAtUnitDensity);
  }
  const lowMass = VEHICLE_CONFIG.mass - bodyShellMass;
  const lowHalf = [1.35, 0.07, 0.62];
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(...lowHalf)
      .setTranslation(0.02, -0.55, 0)
      .setDensity(lowMass / (lowHalf[0] * 2 * lowHalf[1] * 2 * lowHalf[2] * 2))
      .setCollisionGroups(0), chassis,
  );
  const contactMaterial = (shape) => shape.setDensity(0).setFriction(0.14).setRestitution(0)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
  // Supplemental zero-density colliders are aligned to the visible panels,
  // bumpers, skid plate and floor. Rounded edges chamfer the lower corners and
  // low friction lets scrapes slide instead of catching.
  for (const part of bodyParts) {
    const core = part.half.map(v => Math.max(0.005, v - part.round));
    const shape = RAPIER.ColliderDesc.roundCuboid(core[0], core[1], core[2], part.round)
      .setTranslation(...part.at);
    if (part.rotZ) {
      shape.setRotation({ x: 0, y: 0, z: Math.sin(part.rotZ * 0.5), w: Math.cos(part.rotZ * 0.5) });
    }
    world.createCollider(contactMaterial(shape), chassis);
  }
  const addCapsuleBetween = (a, b, radius, groups) => {
    const delta = { x: b[0] - a[0], y: b[1] - a[1], z: b[2] - a[2] };
    const length = Math.hypot(delta.x, delta.y, delta.z);
    const vx = delta.z, vz = -delta.x, crossLength = Math.hypot(vx, vz);
    const dot = delta.y / length;
    const q = crossLength > 1e-8
      ? { x: vx / crossLength * Math.sqrt((1 - dot) * 0.5), y: 0,
          z: vz / crossLength * Math.sqrt((1 - dot) * 0.5), w: Math.sqrt((1 + dot) * 0.5) }
      : { x: 0, y: 0, z: 0, w: 1 };
    const shape = RAPIER.ColliderDesc.capsule(Math.max(0.001, length * 0.5 - radius), radius)
      .setTranslation((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5)
      .setRotation(q);
    if (groups !== undefined) shape.setCollisionGroups(groups);
    world.createCollider(contactMaterial(shape), chassis);
  };
  // Fender flares were removed, so no separate flare collision arcs remain.
  // Capsule colliders follow the open roll-cage tubes; these only contact
  // obstacles during a roll or a high body strike.
  const cageBeams = [];
  for (const side of [-1, 1]) {
    const z = side * 0.82;
    cageBeams.push([[0.78, 0.24, z], [0.43, 0.88, z], 0.052]);
    cageBeams.push([[-0.63, 0.20, z], [-0.63, 0.88, z], 0.052]);
    cageBeams.push([[0.43, 0.88, z], [-0.52, 0.88, z], 0.047]);
    cageBeams.push([[-0.52, 0.88, z], [-1.03, 0.82, side * 0.80], 0.048]);
    cageBeams.push([[-1.03, 0.82, side * 0.80], [-1.62, 0.58, side * 0.77], 0.048]);
    cageBeams.push([[-1.62, 0.58, side * 0.77], [-2.07, 0.34, side * 0.75], 0.048]);
  }
  cageBeams.push([[0.43, 0.88, -0.82], [0.43, 0.88, 0.82], 0.050]);
  cageBeams.push([[-0.63, 0.88, -0.82], [-0.63, 0.88, 0.82], 0.052]);
  cageBeams.push([[-2.07, 0.34, -0.75], [-2.07, 0.34, 0.75], 0.046]);
  for (const [a, b, radius] of cageBeams) addCapsuleBetween(a, b, radius);
  const wheels = WHEEL_LAYOUT.map(meta => {
    const limits = suspensionTravelLimits(meta);
    const rest = limits.rest;
    const rate = VEHICLE_CONFIG.springRate / (rest.motionRatio * rest.coilAxis.y);
    // Real coilover preload: the free length is set longer by the preload
    // deflection, lifting the static ride height without changing spring rate.
    const preloadCompression = VEHICLE_CONFIG.springPreload / (rate * rest.coilAxis.y);
    return {
      meta, angularVelocity: 0, rotation: 0, steerAngle: 0, contactPoint: null, contactNormal: null,
      contactForward: null, contactSide: null,
      contactPatch: null,
      suspensionLength: VEHICLE_CONFIG.restLength - staticSuspensionSag(),
      normalLoad: 0, filteredNormal: { x: 0, y: 1, z: 0 },
      initializedContact: false, dustSlip: 0, lateralSlip: 0, slipAngle: 0, slipRatio: 0,
      lateralForce: 0, longitudinalForce: 0, grossLongitudinalForce: 0,
      compactionResistance: 0, bulldozingResistance: 0, prevNormalLoad: 0,
      bumpLengthLimit: limits.bumpLengthLimit, droopLengthLimit: limits.droopLengthLimit,
      maxCompressionTravel: limits.maxCompressionTravel, maxDroopTravel: limits.maxDroopTravel,
      shockMinLength: limits.shockMinLength, shockMaxLength: limits.shockMaxLength,
      coil: { restLength: rest.coilLength, freeLength: rest.coilLength + preloadCompression,
        preloadCompression, motionRatio: rest.motionRatio, rate },
    };
  });
  const batteryCapacity = Number.isFinite(VEHICLE_CONFIG.batteryEnergyWh)
    ? VEHICLE_CONFIG.batteryEnergyWh : null;
  return { chassis, vehicle: {
    chassisCollider, captureTrace: false, lastTrace: [], wheels, antiRollScale: 1,
    emDamperEnergy: { absorbed: 0, regenerated: 0, copperLoss: 0, dissipated: 0 },
    battery: {
      capacityWh: batteryCapacity,
      energyWh: batteryCapacity,
      initialEnergyWh: batteryCapacity,
      usedWh: 0, regenWh: 0,
    },
    motorEnergy: {
      wheelDriveWh: 0, wheelRegenWh: 0,
      motorDriveWh: 0, motorRegenWh: 0,
      batteryDrawWh: 0, batteryRegenWh: 0, controllerRegenWh: 0,
      brakeFrictionWh: 0, batteryChargeLossWh: 0,
    },
    steering: { angle: 0, rate: 0, satTorque: 0, kickback: 0, resistance: 0, targetAngle: 0 },
  } };
}

function v3(v) { return { x: v.x, y: v.y, z: v.z }; }
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
// Dense around zero slip so the low-slip rolling root is never skipped, with
// wider samples covering a fully spinning wheel.
const WHEEL_SLIP_SOLVER_GRID = [
  -2.0, -1.5, -1.0, -0.7, -0.45, -0.3, -0.2, -0.15, -0.12, -0.08, -0.04,
  0, 0.04, 0.08, 0.12, 0.15, 0.2, 0.3, 0.45, 0.7, 1.0, 1.5, 2.0,
];
function smoothstep(lo, hi, x) {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

function contactAngleForLoad(normalLoad, width, radius, bearingModulus) {
  if (!(normalLoad > 1e-6)) return 0;
  const coefficient = width * radius * radius * bearingModulus;
  const capacity = theta => coefficient
    * (Math.sin(theta) - theta * 0.5 - Math.sin(2 * theta) * 0.25);
  if (capacity(Math.PI / 2) <= normalLoad) return Math.PI / 2;
  let lo = 0, hi = Math.PI / 2;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) * 0.5;
    if (capacity(mid) < normalLoad) lo = mid; else hi = mid;
  }
  return (lo + hi) * 0.5;
}

// Rigid-wheel pressure-sinkage contact patch. The normal load and the live
// terrain contact fraction determine sinkage and geometric contact length;
// pressure, Mohr-Coulomb shear strength and both traction limits then follow
// from the actual patch rather than a global friction coefficient.
function contactPatchForLoad(normalLoad, contactFraction) {
  const radius = VEHICLE_CONFIG.wheelRadius;
  const width = VEHICLE_CONFIG.tireWidth;
  const fraction = clamp(contactFraction, REGOLITH.minContactFraction, 1);
  if (!(normalLoad > 1e-6)) {
    return {
      normalLoad: 0, fraction, sinkage: 0, baseLength: 0, area: 0,
      contactLength: 0, pressure: 0, shearStrength: 0,
      longitudinalLimit: 0, lateralLimit: 0, peakRatio: 0.5, peakAngle: 0.7,
      effectiveSinkage: 0, compactionResistance: 0, bulldozingLimit: 0,
    };
  }
  const effectiveBearingModulus = REGOLITH.bearingModulus
    + REGOLITH.cohesiveModulus / Math.max(width, 1e-4);
  const theta = contactAngleForLoad(
    normalLoad / fraction, width, radius, effectiveBearingModulus,
  );
  const sinkage = radius * (1 - Math.cos(theta));
  const baseLength = 2 * radius * Math.sin(theta);
  const area = width * baseLength * fraction;
  const contactLength = area / width;
  const pressure = normalLoad / Math.max(area, 1e-9);
  const tanPhi = Math.tan(REGOLITH.frictionAngle);
  const shearStrength = REGOLITH.cohesion + pressure * tanPhi;
  const longitudinalLimit = area * shearStrength;
  const lateralLimit = area * (REGOLITH.cohesion + pressure * tanPhi);
  const peakRatio = clamp(
    REGOLITH.longitudinalShearDeformation / Math.max(contactLength, 1e-4),
    0.04, 0.5,
  );
  const peakAngle = clamp(
    REGOLITH.lateralShearDeformation / Math.max(contactLength, 1e-4),
    0.035, 0.7,
  );
  // Motion-resistance terms. The contact patch above still supplies the live
  // normal pressure and shear area for traction. The calibrated effective
  // sinkage is used only for compaction/bulldozing, because a rigid-wheel
  // pressure-sinkage patch overpredicts the rut depth of the flexible LRV
  // wire-mesh wheel (Apollo 15 track depth ~1.25 cm at 2.3% slip).
  const effectiveSinkage = Math.min(sinkage, REGOLITH.trackSinkageM);
  const n = REGOLITH.sinkageExponent;
  const compactionResistance = width * effectiveBearingModulus
    * Math.pow(effectiveSinkage, n + 1) / (n + 1);
  const alpha = Math.acos(clamp(1 - effectiveSinkage / radius, -1, 1));
  const phi = REGOLITH.frictionAngle;
  const bulldozingFactor = alpha > 1e-5
    ? Math.sin(alpha + phi) / (2 * Math.sin(alpha) * Math.cos(phi)) : 1;
  const gamma = REGOLITH.bulkDensity * VEHICLE_CONFIG.gravity;
  const bulldozingLimit = width * bulldozingFactor * (
    2 * effectiveSinkage * REGOLITH.cohesion
      * REGOLITH.bulldozingCohesionCoefficient
    + gamma * effectiveSinkage * effectiveSinkage
      * REGOLITH.bulldozingDensityCoefficient
  );
  return {
    normalLoad, fraction, sinkage, baseLength, area, contactLength, pressure,
    shearStrength, longitudinalLimit, lateralLimit, peakRatio, peakAngle,
    effectiveSinkage, compactionResistance, bulldozingLimit,
  };
}

// Electric-drive torque-speed curve at the wheel. The motor has a finite
// low-speed torque plateau set by its base-speed ratio, constant mechanical
// power above base speed, a hard no-load speed from motorMaxRpm / gearRatio,
// and an optional controller continuous-speed taper at the published design
// speed. Drivetrain efficiency is on the wheel side of the rating; battery
// electrical power includes motor and controller efficiency.
// Returns wheel torque (N m) after the drivetrain.
export function wheelMotorCurve(omega, driveShare, includeDesignFade = true) {
  const motorMaxWheelSpeed = (VEHICLE_CONFIG.motorMaxRpm / VEHICLE_CONFIG.gearRatio)
    * Math.PI * 2 / 60;
  const baseWheelSpeed = motorMaxWheelSpeed * VEHICLE_CONFIG.motorBaseSpeedFraction;
  const perWheelMotorPower = VEHICLE_CONFIG.maxDrivePower * driveShare / 2;
  const perWheelWheelPower = perWheelMotorPower * VEHICLE_CONFIG.drivetrainEfficiency;
  const speed = Math.abs(omega);
  const peakTorque = baseWheelSpeed > 0 ? perWheelWheelPower / baseWheelSpeed : 0;
  const powerLimitedTorque = speed <= baseWheelSpeed
    ? peakTorque : perWheelWheelPower / Math.max(speed, 1e-6);
  const motorFadeWindow = Math.max(motorMaxWheelSpeed * 0.12, 1e-4);
  let torque = powerLimitedTorque * clamp(
    (motorMaxWheelSpeed - speed) / motorFadeWindow, 0, 1,
  );
  if (includeDesignFade && VEHICLE_CONFIG.designSpeedKmh) {
    const designSpeed = (VEHICLE_CONFIG.designSpeedKmh / 3.6)
      / VEHICLE_CONFIG.wheelRadius;
    const designFadeWindow = Math.max(designSpeed * 0.12, 1e-4);
    torque *= clamp((designSpeed - speed) / designFadeWindow, 0, 1);
  }
  return {
    maxWheelSpeed: motorMaxWheelSpeed,
    baseWheelSpeed,
    peakTorque,
    torque,
    speed,
    mechanicalPowerAtBase: perWheelWheelPower,
    motorPowerPerWheel: perWheelMotorPower,
  };
}

export function stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle, controls, dt, steerInput) {
  if (!Number.isFinite(dt) || dt <= 0 || dt > 1 / 30) return;
  // Rapier forces are persistent until explicitly cleared. The chassis is
  // reset below; clear every other dynamic body (stones, loose debris) here so
  // a single tire reaction can never accumulate frame after frame.
  world.forEachRigidBody(body => {
    if (body !== chassis && body.isDynamic()) {
      body.resetForces(true);
      body.resetTorques(true);
    }
  });
  // Rapier keeps applied force and torque in separate accumulators. Clear both
  // at every fixed step before assembling this frame's suspension and tyre forces.
  chassis.resetForces(true);
  chassis.resetTorques(true);
  const trace = vehicle.captureTrace ? [] : null;
  const rotation = chassis.rotation();
  const bodyQ = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(bodyQ);
  const down = up.clone().negate();
  const forwardAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyQ);
  const chassisLinear = chassis.linvel();
  const travelSign = Math.sign(forwardAxis.dot(chassisLinear)) || 1;
  const chassisSpeed = Math.hypot(chassisLinear.x, chassisLinear.y, chassisLinear.z);
  // Keep full steering available through normal and medium-high speeds. The
  // only steering-lock taper is a gentle aerodynamic/high-speed stabilizer
  // beginning around 86 km/h and saturating near 105 km/h.
  const steeringScale = 1 - VEHICLE_CONFIG.steeringTaperAmount
    * smoothstep(VEHICLE_CONFIG.steeringTaperStart, VEHICLE_CONFIG.steeringTaperEnd, chassisSpeed);
  if (!vehicle.steering) {
    vehicle.steering = { angle: 0, rate: 0, satTorque: 0, kickback: 0, resistance: 0 };
  }
  const steering = vehicle.steering;
  const targetSteerAngle = steerInput * VEHICLE_CONFIG.maxSteerAngle * steeringScale;
  // Physical self-aligning torque from the front tire lateral forces and the
  // pneumatic + caster trail lever arm, plus small rock/tilt kickback.
  let satTorque = 0, kickSum = 0;
  for (const wheel of vehicle.wheels) {
    const isFront = wheel.meta.index === 0 || wheel.meta.index === 2;
    if (!isFront) continue;
    satTorque += travelSign * -(wheel.lateralForce ?? 0)
      * (VEHICLE_CONFIG.pneumaticTrail + VEHICLE_CONFIG.casterTrail);
    const normal = wheel.contactNormal;
    const slopeKick = (normal?.z ?? 0) * 140;
    const loadKick = clamp(
      (wheel.normalLoad - (wheel.prevNormalLoad ?? wheel.normalLoad)) * 0.03, -18, 18,
    );
    kickSum += slopeKick + loadKick;
    wheel.prevNormalLoad = wheel.normalLoad;
  }
  const kickTorque = clamp(kickSum, -12, 12);
  // Implicit (backward-Euler) steering integrator. The explicit first-order
  // update is conditionally stable around this stiff assist spring/damper and
  // can self-excite at large timesteps (especially with the Apollo's 4WS
  // feedback). The implicit solve preserves the same stiffness, damping and
  // inertia but damps the numerical high-frequency mode.
  const steerInertia = VEHICLE_CONFIG.steeringInertia;
  const steerStiffness = VEHICLE_CONFIG.steeringAssistStiffness;
  const steerDamping = VEHICLE_CONFIG.steeringAssistDamping;
  const steerDenominator = steerInertia + steerDamping * dt
    + steerStiffness * dt * dt;
  const nextSteerRate = (
    steerInertia * steering.rate
    + dt * (
      steerStiffness * (targetSteerAngle - steering.angle)
      + satTorque + kickTorque
    )
  ) / Math.max(1e-9, steerDenominator);
  steering.rate = nextSteerRate;
  steering.angle += nextSteerRate * dt;
  if (steering.angle > VEHICLE_CONFIG.maxSteerAngle) {
    steering.angle = VEHICLE_CONFIG.maxSteerAngle;
    if (steering.rate > 0) steering.rate = 0;
  } else if (steering.angle < -VEHICLE_CONFIG.maxSteerAngle) {
    steering.angle = -VEHICLE_CONFIG.maxSteerAngle;
    if (steering.rate < 0) steering.rate = 0;
  }
  steering.satTorque = satTorque;
  steering.kickback = kickTorque;
  steering.resistance = Math.abs(satTorque);
  steering.targetAngle = targetSteerAngle;
  const staticWheelLoad = VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity / 4;
  const rearSteerRatio = VEHICLE_CONFIG.rearSteerRatio ?? 0;
  const suspensionStates = [];
  for (const wheel of vehicle.wheels) {
    const { x, z, index } = wheel.meta;
    const front = index === 0 || index === 2;
    wheel.steerAngle = front ? steering.angle : -steering.angle * rearSteerRatio;
    const preKinematics = suspensionKinematics(wheel.meta, wheel.suspensionLength);
    const hardpoint = new THREE.Vector3(x, VEHICLE_CONFIG.connectionY, preKinematics.hub.z).applyQuaternion(bodyQ)
      .add(new THREE.Vector3(chassis.translation().x, chassis.translation().y, chassis.translation().z));
    const steerQ = new THREE.Quaternion().setFromAxisAngle(up, wheel.steerAngle);
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyQ).applyQuaternion(steerQ).normalize();
    const side = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ).applyQuaternion(steerQ).normalize();

    // Nine short suspension rays approximate a rounded tyre footprint. Their
    // mean contact height and normal suppress rock-edge spikes and let small
    // stones act like gentle rollers without an invisible support force.
    const offsets = [
      [0, 0], [0, 0.17], [0, -0.17], [0.20, 0], [-0.20, 0],
      [0.09, 0.17], [0.09, -0.17], [-0.09, 0.17], [-0.09, -0.17],
      [0.20, 0.14], [0.20, -0.14], [-0.20, 0.14], [-0.20, -0.14],
    ];
    const hits = [];
    const maxRay = wheel.droopLengthLimit + VEHICLE_CONFIG.wheelRadius + 0.02;
    for (const [along, across] of offsets) {
      const origin = hardpoint.clone().addScaledVector(forward, along).addScaledVector(side, across);
      const ray = new RAPIER.Ray(v3(origin), v3(down));
      // Include loose dynamic stones in wheel contact rays, but explicitly
      // exclude this vehicle's compound body so its own panels cannot self-hit.
      const hit = world.castRayAndGetNormal(ray, maxRay, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, chassis);
      if (!hit || !Number.isFinite(hit.timeOfImpact) || hit.timeOfImpact < 0 || hit.timeOfImpact > maxRay
        || !Number.isFinite(hit.normal.y) || hit.normal.y < 0.18) continue;
      hits.push({ toi: hit.timeOfImpact, point: origin.clone().addScaledVector(down, hit.timeOfImpact),
        normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), body: hit.collider.parent() });
    }
    if (!hits.length) {
      wheel.normalLoad = 0; wheel.dustSlip = 0; wheel.initializedContact = false;
      wheel.lateralForce = 0; wheel.longitudinalForce = 0;
      wheel.grossLongitudinalForce = 0; wheel.compactionResistance = 0; wheel.bulldozingResistance = 0;
      wheel.contactPatch = null;
      wheel.contactPoint = null; wheel.contactNormal = null;
      wheel.contactForward = null; wheel.contactSide = null;
      wheel.suspensionLength = Math.min(
        wheel.droopLengthLimit,
        wheel.suspensionLength + VEHICLE_CONFIG.maxCompressionRate * dt,
      );
      wheel.initializedContact = false; wheel.dustSlip = 0;
      const airborneVelocity = chassis.velocityAtPoint(v3(hardpoint));
      const airborneCompressionVelocity = -new THREE.Vector3(
        airborneVelocity.x, airborneVelocity.y, airborneVelocity.z,
      ).dot(up);
      // No ground contact means no tractive reaction: do not let the wheel
      // free-spin from throttle alone while airborne.
      const motor = 0;
      const brake = controls.brake ? VEHICLE_CONFIG.maxBrakeTorque * 0.75 : 0;
      const nextOmega = wheel.angularVelocity + (motor - Math.sign(wheel.angularVelocity || controls.throttle) * brake) / VEHICLE_CONFIG.wheelInertia * dt;
      wheel.angularVelocity = controls.brake && wheel.angularVelocity * nextOmega < 0 ? 0 : nextOmega;
      wheel.rotation += wheel.angularVelocity * dt;
      suspensionStates[index] = {
        compression: VEHICLE_CONFIG.restLength - wheel.suspensionLength,
        compressionVelocity: airborneCompressionVelocity, hardpoint, contact: false,
      };
      if (trace) trace.push({ index, rays: 0, rayNormals: [], suspensionLength: wheel.suspensionLength, compression: VEHICLE_CONFIG.restLength - wheel.suspensionLength, springForce: 0, damperForce: 0, normalForce: 0, suspensionAxis: v3(up), suspensionForce: { x: 0, y: 0, z: 0 }, tireForce: { x: 0, y: 0, z: 0 }, motorTorque: motor, brakeTorque: brake });
      continue;
    }

    const point = new THREE.Vector3();
    const rawNormal = new THREE.Vector3();
    let distance = 0;
    for (const hit of hits) { point.add(hit.point); rawNormal.add(hit.normal); distance += hit.toi; }
    point.multiplyScalar(1 / hits.length); rawNormal.normalize(); distance /= hits.length;
    // Live footprint surface roughness: residuals from the local contact
    // plane, plus how much of the sampled footprint actually reached terrain.
    let residualSq = 0;
    for (const hit of hits) {
      const residual = (hit.point.x - point.x) * rawNormal.x
        + (hit.point.y - point.y) * rawNormal.y
        + (hit.point.z - point.z) * rawNormal.z;
      residualSq += residual * residual;
    }
    const footprintRoughness = Math.sqrt(residualSq / hits.length);
    const footprintCoverage = hits.length / offsets.length;
    const contactFraction = clamp(
      footprintCoverage * Math.exp(-footprintRoughness / REGOLITH.roughnessScale),
      REGOLITH.minContactFraction, 1,
    );
    // Suspension distance is measured only along the chassis-local vertical ray.
    // Surface normals are filtered separately and only shape tire traction.
    const rawLength = clamp(distance - VEHICLE_CONFIG.wheelRadius,
      wheel.bumpLengthLimit, wheel.droopLengthLimit);
    const previousLength = wheel.suspensionLength;
    // The ray contact solves the suspension length; the rate limiter and
    // short contact filter keep rock-edge ray discontinuities from becoming
    // instantaneous spring impulses.
    const maxCompressionStep = VEHICLE_CONFIG.maxCompressionRate * dt;
    const limitedLength = clamp(rawLength,
      previousLength - maxCompressionStep, previousLength + maxCompressionStep);
    const length = previousLength + (limitedLength - previousLength)
      * (1 - Math.exp(-dt * VEHICLE_CONFIG.suspensionFilterHz));
    const compression = VEHICLE_CONFIG.restLength - length;
    const pointVelocity = chassis.velocityAtPoint(v3(hardpoint));
    // Damping uses the actual rate of the filtered suspension state, so front
    // and rear pitch motion cancels vertically instead of pumping the chassis
    // upward through damper asymmetry.
    const compressionVelocity = (previousLength - length) / dt;
    // Solve the coilover from its actual upper and lower hardpoints: the lower
    // mount is on the hub carrier, so its distance to the chassis shock tower
    // changes with the suspension arc rather than with a fake linear slider.
    const kinematics = suspensionKinematics(wheel.meta, length);
    const coilCompression = wheel.coil.freeLength - kinematics.coilLength;
    const coilForce = wheel.coil.rate * coilCompression;
    const coilVertical = coilForce * kinematics.coilAxis.y;
    // The suspension reacts on the sprung body at its real chassis-side
    // connections, not as a point force at the wheel centre. Apply the
    // coilover/damper reaction at the shock tower, along the actual coil axis.
    const forcePoint = new THREE.Vector3(
      kinematics.shockTop.x, kinematics.shockTop.y, kinematics.shockTop.z,
    ).applyQuaternion(bodyQ).add(new THREE.Vector3(
      chassis.translation().x, chassis.translation().y, chassis.translation().z,
    ));
    const previousNormal = new THREE.Vector3(wheel.filteredNormal.x, wheel.filteredNormal.y, wheel.filteredNormal.z);
    previousNormal.lerp(rawNormal, 1 - Math.exp(-dt * VEHICLE_CONFIG.normalFilterHz));
    if (previousNormal.lengthSq() < 1e-6) previousNormal.copy(rawNormal); else previousNormal.normalize();
    wheel.filteredNormal = v3(previousNormal);
    const normal = previousNormal.clone();
    // The coil's free length was set at assembly from the static corner load,
    // so its preload is real spring compression rather than an extra force.
    const baseSpring = coilVertical;
    const bumpStartTravel = wheel.maxCompressionTravel * VEHICLE_CONFIG.bumpStopTravelFraction;
    const bumpFraction = clamp(
      (compression - bumpStartTravel) / Math.max(1e-6, wheel.maxCompressionTravel - bumpStartTravel), 0, 1,
    );
    const bumpSpring = VEHICLE_CONFIG.bumpRate * bumpFraction * bumpFraction;
    const bumpDampBlend = smoothstep(
      VEHICLE_CONFIG.bumpDampingHighSpeedStart,
      VEHICLE_CONFIG.bumpDampingHighSpeedEnd,
      Math.abs(compressionVelocity),
    );
    const bumpDampRaw = VEHICLE_CONFIG.bumpDamping * bumpDampBlend
      * bumpFraction * compressionVelocity;
    // Elastomer bump-stop hysteresis: rebound damping can cancel at most 92%
    // of the stored bump-spring force, so it dissipates energy without
    // generating an unphysical downward pull on the chassis.
    const bumpDamp = bumpDampRaw >= 0 ? bumpDampRaw : Math.max(bumpDampRaw, -bumpSpring * 0.92);
    const bumpStop = bumpSpring + bumpDamp;
    const loadLimit = staticWheelLoad * VEHICLE_CONFIG.maxWheelLoadFactor;
    const springForce = clamp(baseSpring + bumpStop, -staticWheelLoad * 0.5, loadLimit);
    // Electromagnetic shocker: the shaft drives a generator, back-EMF = k*v,
    // current = EMF/R limited by the electronic chopper/current limit, and the
    // resulting damping force is F = k*I along the real shock axis.
    const em = VEHICLE_CONFIG.emDamper;
    const forceConstant = em.motorConstant * (em.gearRatio ?? 1);
    const backEmf = forceConstant * compressionVelocity;
    const availableCurrent = backEmf / Math.max(1e-6, em.resistance);
    const highSpeedBlend = smoothstep(
      em.highSpeedStart, em.highSpeedEnd, Math.abs(compressionVelocity),
    );
    const compressionLimit = em.maxCurrentCompression
      + (em.maxCurrentHighSpeed - em.maxCurrentCompression) * highSpeedBlend;
    const currentLimit = compressionVelocity >= 0
      ? compressionLimit : em.maxCurrentRebound;
    const emCurrent = clamp(availableCurrent, -currentLimit, currentLimit);
    const emForceAlongAxis = forceConstant * emCurrent; // opposes compression, lifts chassis
    const damperForce = emForceAlongAxis * kinematics.coilAxis.y;
    const shaftSpeed = Math.abs(compressionVelocity);
    const absorbedPower = Math.abs(emForceAlongAxis * compressionVelocity);
    const copperPower = emCurrent * emCurrent * em.resistance;
    const generatedPower = shaftSpeed > 0 ? absorbedPower : 0;
    const regeneratedPower = Math.max(0, generatedPower - copperPower) * em.regenEfficiency;
    vehicle.emDamperEnergy.absorbed += absorbedPower * dt;
    vehicle.emDamperEnergy.copperLoss += copperPower * dt;
    vehicle.emDamperEnergy.regenerated += regeneratedPower * dt;
    vehicle.emDamperEnergy.dissipated += Math.max(0, absorbedPower - regeneratedPower) * dt;
    const signedSuspensionForce = clamp(springForce + damperForce, -loadLimit, loadLimit);
    const normalForce = clamp(signedSuspensionForce, 0, loadLimit);
    const terrainNormalLoad = normalForce * Math.max(0.05, normal.y);
    const contactPatch = contactPatchForLoad(terrainNormalLoad, contactFraction);
    contactPatch.roughness = footprintRoughness;
    contactPatch.coverage = footprintCoverage;
    wheel.contactPatch = contactPatch;
    wheel.suspensionLength = length; wheel.normalLoad = normalForce;
    wheel.contactPoint = v3(point); wheel.contactNormal = v3(normal);
    wheel.contactForward = forward.clone(); wheel.contactSide = side.clone(); wheel.initializedContact = true;
    // Anti-roll bars load the lower wishbones at their inner pivots, not the
    // shock tower. Keep that separate body-load point for the ARB reactions.
    const antiRollPoint = new THREE.Vector3(
      kinematics.lowerPivot.x, kinematics.lowerPivot.y, kinematics.lowerPivot.z,
    ).applyQuaternion(bodyQ).add(new THREE.Vector3(
      chassis.translation().x, chassis.translation().y, chassis.translation().z,
    ));
    suspensionStates[index] = { compression, compressionVelocity, hardpoint: forcePoint,
      antiRollPoint, contact: normalForce > 0 };
    // Apply the spring/damper reaction on the body at the shock tower along
    // the real coil axis. Its vertical component is the same signed vertical
    // wheel support force used for the contact patch; the small horizontal
    // component is carried by the wishbones rather than by an assumed vertical
    // force at the wheel centre.
    const coilAxisWorld = new THREE.Vector3(
      kinematics.coilAxis.x, kinematics.coilAxis.y, kinematics.coilAxis.z,
    ).applyQuaternion(bodyQ).normalize();
    const suspensionForceVector = Math.abs(coilAxisWorld.y) > 0.2
      ? coilAxisWorld.multiplyScalar(signedSuspensionForce / coilAxisWorld.y)
      : new THREE.Vector3(0, signedSuspensionForce, 0);
    if (suspensionForceVector.lengthSq() > 1e-12) {
      chassis.addForceAtPoint(v3(suspensionForceVector), v3(forcePoint), true);
    }

    const velocity = new THREE.Vector3(pointVelocity.x, pointVelocity.y, pointVelocity.z);
    const tractionForward = forward.clone().addScaledVector(normal, -forward.dot(normal)).normalize();
    const tractionSide = normal.clone().cross(tractionForward).normalize();
    const vLong = velocity.dot(tractionForward), vSide = velocity.dot(tractionSide);
    // Balanced AWD split. The motor curve supplies a finite low-speed
    // torque plateau, constant power above base speed, a motor-RPM limit and
    // (on Apollo) a controller continuous-speed taper. Drivetrain efficiency
    // is included in the wheel-side torque; the battery sees motor and
    // controller efficiency.
    const driveShare = front
      ? VEHICLE_CONFIG.frontDriveShare
      : 1 - VEHICLE_CONFIG.frontDriveShare;
    const battery = vehicle.battery;
    const motorCurve = wheelMotorCurve(wheel.angularVelocity, driveShare);
    let torqueDemand = controls.throttle * motorCurve.torque;
    if (battery && battery.capacityWh !== null && battery.energyWh <= 1e-9) torqueDemand = 0;
    const lateralLimit = contactPatch.lateralLimit;
    const longitudinalLimit = contactPatch.longitudinalLimit;
    const radius = VEHICLE_CONFIG.wheelRadius;
    const peakDriveTorque = longitudinalLimit * radius * 1.05;
    const cappedDrive = Math.sign(torqueDemand) * Math.min(Math.abs(torqueDemand), peakDriveTorque);
    let motorTorque = controls.brake ? 0 : cappedDrive;
    let brakeTorque = 0;
    let regenTorque = 0;
    if (controls.brake) {
      const brakeSpeed = Math.abs(vLong);
      const direction = Math.abs(wheel.angularVelocity) > 0.5 ? Math.sign(wheel.angularVelocity) : Math.sign(vLong);
      // Blend regenerative motor torque with the mechanical brake. Regen is
      // limited by the motor torque curve, a controller regen fraction, and a
      // full battery; the friction brake supplies the remainder.
      const peakBrakeTorque = longitudinalLimit * radius * 0.97;
      const brakeDemand = Math.min(VEHICLE_CONFIG.maxBrakeTorque, peakBrakeTorque)
        * clamp(brakeSpeed / 0.05, 0, 1);
      const regenCurve = wheelMotorCurve(wheel.angularVelocity, driveShare, false);
      let regenLimit = regenCurve.torque * VEHICLE_CONFIG.regenTorqueFraction;
      if (battery && battery.capacityWh !== null
        && battery.energyWh >= battery.capacityWh - 1e-6) regenLimit = 0;
      regenTorque = Math.min(brakeDemand, regenLimit);
      motorTorque = -direction * regenTorque;
      brakeTorque = -direction * (brakeDemand - regenTorque);
    }
    const wheelInertia = VEHICLE_CONFIG.wheelInertia;
    const wheelTorque = motorTorque + brakeTorque;
    // Lateral slip-angle relaxation.
    const slipRelax = 1 - Math.exp(-dt * VEHICLE_CONFIG.lateralRelaxationHz);
    wheel.lateralSlip += (vSide - wheel.lateralSlip) * slipRelax;
    const vRef = Math.max(Math.abs(vLong), 1.5);
    const slipAngle = Math.atan2(wheel.lateralSlip, vRef);
    const curveC = VEHICLE_CONFIG.tireCurveShape;
    // Shear-displacement mobilization. In the steady rolling state the shear
    // displacement of a contact patch is j = slip * contactLength; the
    // calibrated shear-deformation lengths K_long and K_lat are the
    // Janosi-Hanamoto/Bekker soil constants. The arctan-sine form is the
    // smooth mobilization curve already calibrated to the combined-slip tire
    // tests; its initial slope is set by j/K.
    const K_long = REGOLITH.longitudinalShearDeformation;
    const K_lat = REGOLITH.lateralShearDeformation;
    const lateralShear = Math.abs(slipAngle) * contactPatch.contactLength;
    const lateralShape = curveC * Math.atan(
      Math.tan(Math.PI / (2 * curveC)) * lateralShear / K_lat,
    );
    const lateralPure = -Math.sign(slipAngle) * lateralLimit * Math.sin(lateralShape);
    // Combined-slip friction-circle tire model: pure longitudinal and lateral
    // curves are evaluated from slip ratio and slip angle, then scaled together
    // so neither force can use the whole circle while the other is demanded.
    const evaluateTire = (omega) => {
      const kappa = clamp((omega * radius - vLong) / vRef, -1.5, 1.5);
      const longitudinalShear = Math.abs(kappa) * contactPatch.contactLength;
      const longitudinalShape = curveC * Math.atan(
        Math.tan(Math.PI / (2 * curveC)) * longitudinalShear / K_long,
      );
      const fxPure = Math.sign(kappa) * longitudinalLimit * Math.sin(longitudinalShape);
      const normalized = Math.hypot(
        fxPure / Math.max(1e-6, longitudinalLimit),
        lateralPure / Math.max(1e-6, lateralLimit),
      );
      const scale = normalized > 1 && normalized > 1e-9 ? 1 / normalized : 1;
      const motionSign = Math.sign(vLong) || Math.sign(omega) || 0;
      const bulldozing = contactPatch.bulldozingLimit * smoothstep(
        0.5 * K_long, 2 * K_long, longitudinalShear,
      );
      const soilResistance = contactPatch.compactionResistance + bulldozing;
      return {
        fx: fxPure * scale - motionSign * soilResistance,
        grossLongitudinalForce: fxPure * scale,
        fy: lateralPure * scale,
        kappa,
        compactionResistance: contactPatch.compactionResistance,
        bulldozingResistance: bulldozing,
      };
    };
    // Solve the wheel speed over the full nonlinear slip curve by scanning
    // and bracketing. A local Newton solve can land on the unstable
    // high-slip branch when the motor torque is reduced; the lowest-|kappa|
    // root is the physical rolling equilibrium, and a sliding root is used
    // only when the torque genuinely exceeds the available tire force.
    const solveWheelSpeed = () => {
      const residualAt = (omega) => wheelInertia * (omega - wheel.angularVelocity) / dt
        - wheelTorque + evaluateTire(omega).fx * radius;
      let previousKappa = -2.0;
      let previousResidual = residualAt((vLong + previousKappa * vRef) / radius);
      let bestKappa = null;
      for (let sample = 1; sample < WHEEL_SLIP_SOLVER_GRID.length; sample++) {
        const kappa = WHEEL_SLIP_SOLVER_GRID[sample];
        const residual = residualAt((vLong + kappa * vRef) / radius);
        if (Math.abs(residual) < 1e-7) {
          if (bestKappa === null || Math.abs(kappa) < Math.abs(bestKappa)) bestKappa = kappa;
        } else if (previousResidual * residual < 0) {
          let lo = previousKappa, hi = kappa;
          let fLo = previousResidual;
          for (let iteration = 0; iteration < 32; iteration++) {
            const mid = (lo + hi) * 0.5;
            const fMid = residualAt((vLong + mid * vRef) / radius);
            if (fLo * fMid <= 0) { hi = mid; } else { lo = mid; fLo = fMid; }
          }
          const root = (lo + hi) * 0.5;
          if (bestKappa === null || Math.abs(root) < Math.abs(bestKappa)) bestKappa = root;
        }
        previousKappa = kappa;
        previousResidual = residual;
      }
      if (bestKappa === null) {
        return wheel.angularVelocity + dt * wheelTorque / wheelInertia;
      }
      return (vLong + bestKappa * vRef) / radius;
    };
    let nextOmega = solveWheelSpeed();
    if (controls.brake && wheel.angularVelocity * nextOmega < 0) nextOmega = 0;
    // Braking must only decelerate a wheel: reject any solver root that spins
    // the wheel faster in either direction, which otherwise causes a slight
    // forward creep just before stopping.
    if (controls.brake && Math.abs(nextOmega) > Math.abs(wheel.angularVelocity) + 1e-6) {
      nextOmega = wheel.angularVelocity;
    }
    const solvedTire = evaluateTire(nextOmega);
    const fx = solvedTire.fx;
    const fy = solvedTire.fy;
    wheel.slipAngle = slipAngle;
    wheel.slipRatio = solvedTire.kappa;
    const slip = nextOmega * radius - vLong;
    wheel.lateralForce = fy;
    wheel.longitudinalForce = fx;
    wheel.grossLongitudinalForce = solvedTire.grossLongitudinalForce;
    wheel.compactionResistance = solvedTire.compactionResistance;
    wheel.bulldozingResistance = solvedTire.bulldozingResistance;
    if (normalForce > 0) {
      const tireForce = tractionForward.clone().multiplyScalar(fx).addScaledVector(tractionSide, fy);
      // Apply tire forces at the filtered contact patch so chassis torque uses the correct lever arm.
      chassis.addForceAtPoint(v3(tireForce), v3(point), true);
      // When part of the contact patch lies on a loose rock, return the
      // matching share of normal and tire force to that rock so the ray-based
      // tire can push and roll it instead of treating it as immovable ground.
      const rockContacts = new Map();
      for (const hit of hits) if (hit.body?.isDynamic()) {
        let contact = rockContacts.get(hit.body);
        if (!contact) { contact = { count: 0, point: new THREE.Vector3() }; rockContacts.set(hit.body, contact); }
        contact.count++; contact.point.add(hit.point);
      }
      for (const [rockBody, contact] of rockContacts) {
        const share = contact.count / hits.length;
        const reaction = up.clone().multiplyScalar(-normalForce * share).addScaledVector(tireForce, -share);
        contact.point.multiplyScalar(1 / contact.count);
        rockBody.addForceAtPoint(v3(reaction), v3(contact.point), true);
      }
      wheel.dustSlip = Math.abs(slip) + Math.abs(wheel.lateralSlip) * 0.45;
      if (trace) wheel._tireForce = v3(tireForce);
    } else if (trace) {
      wheel._tireForce = { x: 0, y: 0, z: 0 };
    }
    // Battery / motor energy bookkeeping. Positive mechanical power is
    // motor-to-wheel drive; negative power is wheel-to-motor regeneration.
    const motorShaftPower = (motorTorque * nextOmega)
      / Math.max(VEHICLE_CONFIG.drivetrainEfficiency, 1e-6);
    const electricalEfficiency = VEHICLE_CONFIG.motorEfficiency
      * VEHICLE_CONFIG.controllerEfficiency;
    const electricalPower = motorShaftPower >= 0
      ? motorShaftPower / electricalEfficiency
      : motorShaftPower * electricalEfficiency * VEHICLE_CONFIG.regenEfficiency;
    const dtHours = dt / 3600;
    if (electricalPower >= 0) {
      const batteryWh = electricalPower * dtHours;
      if (battery) {
        battery.usedWh += batteryWh;
        if (battery.capacityWh !== null) {
          battery.energyWh = Math.max(0, battery.energyWh - batteryWh);
        }
      }
      vehicle.motorEnergy.wheelDriveWh += motorTorque * nextOmega * dtHours;
      vehicle.motorEnergy.motorDriveWh += motorShaftPower * dtHours;
      vehicle.motorEnergy.batteryDrawWh += batteryWh;
    } else {
      const regenAtControllerWh = -electricalPower * dtHours;
      const regenAfterChargeWh = regenAtControllerWh
        * VEHICLE_CONFIG.batteryChargeEfficiency;
      const acceptedWh = battery && battery.capacityWh !== null
        ? Math.min(regenAfterChargeWh, Math.max(0, battery.capacityWh - battery.energyWh))
        : regenAfterChargeWh;
      if (battery) {
        battery.regenWh += acceptedWh;
        if (battery.capacityWh !== null) {
          battery.energyWh = Math.min(
            battery.capacityWh, battery.energyWh + acceptedWh,
          );
        }
      }
      vehicle.motorEnergy.wheelRegenWh += -motorTorque * nextOmega * dtHours;
      vehicle.motorEnergy.motorRegenWh += -motorShaftPower * dtHours;
      vehicle.motorEnergy.controllerRegenWh += regenAtControllerWh;
      vehicle.motorEnergy.batteryRegenWh += acceptedWh;
      vehicle.motorEnergy.batteryChargeLossWh += Math.max(0, regenAtControllerWh - acceptedWh);
    }
    vehicle.motorEnergy.brakeFrictionWh += Math.max(0, -brakeTorque * nextOmega * dtHours);
    wheel.angularVelocity = nextOmega;
    wheel.rotation += wheel.angularVelocity * dt;
    if (trace) trace.push({
      index, rays: hits.length, rayNormals: hits.map(hit => v3(hit.normal)),
      hitDistances: hits.map(hit => hit.toi), suspensionLength: length,
      contactPoint: v3(point), forceApplicationPoint: v3(forcePoint),
      compression, compressionVelocity, coilCompression, coilLength: kinematics.coilLength,
      motionRatio: kinematics.motionRatio, springForce, damperForce, normalForce, suspensionAxis: v3(up),
      suspensionForce: v3(suspensionForceVector),
      tireForce: wheel._tireForce, tireApplicationPoint: v3(point),
      longitudinalForce: fx, grossLongitudinalForce: solvedTire.grossLongitudinalForce,
      compactionResistance: solvedTire.compactionResistance,
      bulldozingResistance: solvedTire.bulldozingResistance,
      lateralForce: fy, slipAngle, slipRatio: wheel.slipRatio,
      steeringScale, motorTorque, regenTorque, brakeTorque,
      contactPatch: wheel.contactPatch,
    });
  }
  // Front and rear anti-roll bars are physical torsional couplings between the
  // left and right suspension arms. Each bar's twist is the difference in
  // suspension travel across the axle; the resulting equal-and-opposite forces
  // are applied at the left and right chassis hardpoints, so their separated
  // lines of action create the real lever-arm roll moment on the rigid body.
  // There is no roll-angle clamp and no artificial roll-axis damping torque.
  const antiRollLog = [];
  for (const [left, right, stiffness, dampingRate] of [
    [0, 2, VEHICLE_CONFIG.antiRollFront, VEHICLE_CONFIG.antiRollDampingFront],
    [1, 3, VEHICLE_CONFIG.antiRollRear, VEHICLE_CONFIG.antiRollDampingRear],
  ]) {
    const a = suspensionStates[left], b = suspensionStates[right];
    if (!a || !b) continue;
    const twist = a.compression - b.compression;
    const twistRate = a.compressionVelocity - b.compressionVelocity;
    const antiRollForce = (stiffness * twist + dampingRate * twistRate) * (vehicle.antiRollScale ?? 1);
    antiRollLog.push({ axle: left === 0 ? 'front' : 'rear', force: antiRollForce, twist, twistRate });
    if (Math.abs(antiRollForce) < 1e-3) continue;
    // More-compressed side: push the chassis up there and down on the opposite
    // hardpoint. Equal and opposite, so the bar adds no net vertical force.
    chassis.addForceAtPoint(v3(up.clone().multiplyScalar(antiRollForce)), v3(a.antiRollPoint ?? a.hardpoint), true);
    chassis.addForceAtPoint(v3(up.clone().multiplyScalar(-antiRollForce)), v3(b.antiRollPoint ?? b.hardpoint), true);
  }
  vehicle.lastAntiRoll = antiRollLog;
  // Static brake hold: once the vehicle has effectively stopped, lock it
  // completely instead of letting tire/suspension integration creep at a few
  // millimetres per second.
  if (controls.brake && Math.abs(controls.throttle) < 0.02) {
    const stoppedLinear = chassis.linvel();
    if (Math.hypot(stoppedLinear.x, stoppedLinear.z) < 0.03) {
      chassis.setLinvel({ x: 0, y: stoppedLinear.y, z: 0 }, true);
      chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
      for (const wheel of vehicle.wheels) wheel.angularVelocity = 0;
    }
  }
  if (trace) vehicle.lastTrace = trace;
}

export function resetWheelStates(vehicle) {
  if (vehicle.steering) {
    vehicle.steering.angle = 0; vehicle.steering.rate = 0;
    vehicle.steering.satTorque = 0; vehicle.steering.kickback = 0;
    vehicle.steering.resistance = 0; vehicle.steering.targetAngle = 0;
  }
  for (const wheel of vehicle.wheels) {
    wheel.angularVelocity = 0; wheel.rotation = 0; wheel.steerAngle = 0;
    wheel.contactPatch = null;
    wheel.suspensionLength = VEHICLE_CONFIG.restLength - staticSuspensionSag();
    wheel.normalLoad = 0; wheel.initializedContact = false; wheel.filteredNormal = { x: 0, y: 1, z: 0 }; wheel.dustSlip = 0;
    wheel.lateralSlip = 0; wheel.slipAngle = 0; wheel.slipRatio = 0;
    wheel.lateralForce = 0; wheel.longitudinalForce = 0;
    wheel.grossLongitudinalForce = 0; wheel.compactionResistance = 0; wheel.bulldozingResistance = 0;
    wheel.prevNormalLoad = 0;
    wheel.contactPoint = null; wheel.contactNormal = null;
    wheel.contactForward = null; wheel.contactSide = null;
  }
}

function setBeamBetween(THREE, mesh, from, to) {
  const direction = new THREE.Vector3().subVectors(to, from);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.scale.y = direction.length();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
}

export function refreshVehicle(
  THREE, model, chassis, vehicle, steerAngle, steeringWheelAngle, handlePitch = 0,
) {
  const pose = chassis.translation(), rotation = chassis.rotation();
  const bodyQ = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
  model.rover.position.set(pose.x, pose.y, pose.z);
  model.rover.quaternion.copy(bodyQ);
  for (const wheel of model.wheels) {
    const state = vehicle.wheels[wheel.meta.index];
    // Wheel centre, camber and track change are solved from the lower-arm arc
    // and double-wishbone geometry, never a linear slider.
    const kin = suspensionKinematics(wheel.meta, state.suspensionLength);
    wheel.group.position.set(kin.hub.x, kin.hub.y, kin.hub.z);
    const steeringRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), state.steerAngle);
    const camberRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), kin.camber);
    const spinRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -state.rotation);
    wheel.group.quaternion.copy(steeringRotation).multiply(camberRotation).multiply(spinRotation);
  }
  for (const fender of model.apolloFenders ?? []) {
    const state = vehicle.wheels[fender.wheel.index];
    const kin = suspensionKinematics(fender.wheel, state.suspensionLength);
    fender.group.position.set(kin.hub.x, kin.hub.y, kin.hub.z);
  }
  if (model.variant === 'apollo') {
    // The Apollo uses a centre T-handle: a limited left/right tilt, not the
    // Scrambler's continuously rotating steering wheel.
    model.steeringWheel.rotation.set(
      clamp(steeringWheelAngle / (Math.PI * 2), -1, 1) * 0.42,
      0,
      -clamp(handlePitch, -1, 1) * 0.30,
    );
  } else {
    model.steeringWheel.rotation.z = steeringWheelAngle;
  }
  const vec = p => new THREE.Vector3(p.x, p.y, p.z);
  for (const part of model.rover.userData.suspension) {
    const state = vehicle.wheels[part.wheel.index];
    const kin = suspensionKinematics(part.wheel, state.suspensionLength);
    const top = vec(kin.shockTop), bottom = vec(kin.shockBottom);
    setBeamBetween(THREE, part.coil, bottom, top);
    const axis = top.clone().sub(bottom).normalize();
    const bodyLength = clamp(kin.coilLength * 0.56, 0.12, 0.28);
    const bodyEnd = top.clone().addScaledVector(axis, -bodyLength);
    setBeamBetween(THREE, part.damperBody, top, bodyEnd);
    setBeamBetween(THREE, part.damperRod, bottom, bodyEnd);
    const lowerBall = vec(kin.lowerBallJoint);
    const upperBall = vec(kin.upperBallJoint);
    setBeamBetween(THREE, part.lowerArmFront,
      vec(kin.lowerInnerFront), lowerBall);
    setBeamBetween(THREE, part.lowerArmRear,
      vec(kin.lowerInnerRear), lowerBall);
    const armFraction = SUSPENSION_GEOMETRY.coilArmFraction;
    const frontAtShock = vec(kin.lowerInnerFront).lerp(lowerBall, armFraction);
    const rearAtShock = vec(kin.lowerInnerRear).lerp(lowerBall, armFraction);
    setBeamBetween(THREE, part.lowerCrossbar, frontAtShock, rearAtShock);
    setBeamBetween(THREE, part.lowerInnerCrossbar,
      vec(kin.lowerInnerFront), vec(kin.lowerInnerRear));
    setBeamBetween(THREE, part.lowerShockBracket,
      frontAtShock.clone().add(rearAtShock).multiplyScalar(0.5), bottom);
    setBeamBetween(THREE, part.upperArm, vec(kin.upperInnerFront), vec(kin.upperBallJoint));
    setBeamBetween(THREE, part.upperArmRear, vec(kin.upperInnerRear), vec(kin.upperBallJoint));
    setBeamBetween(THREE, part.upright, lowerBall, upperBall);
    setBeamBetween(THREE, part.hubSpindle, lowerBall, vec(kin.hub));
    part.lowerBallJoint.position.copy(lowerBall);
    part.upperBallJoint.position.copy(upperBall);
    const seatQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    for (const [seat, point] of [
      [part.springSeatBottom, bottom],
      [part.springSeatTop, top],
    ]) {
      seat.position.copy(point).addScaledVector(axis, seat === part.springSeatBottom ? 0.012 : -0.012);
      seat.quaternion.copy(seatQuat);
      seat.scale.set(0.082, 0.022, 0.082);
    }
    part.lowerMount.position.set(kin.shockBottom.x, kin.shockBottom.y, kin.shockBottom.z);
  }
}

function uprightRotation(THREE, chassis, surfaceUp) {
  const rotation = chassis.rotation();
  let forward = new THREE.Vector3(1, 0, 0).applyQuaternion(
    new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w),
  );
  forward.addScaledVector(surfaceUp, -forward.dot(surfaceUp));
  if (forward.lengthSq() < 1e-7) forward = new THREE.Vector3(0, 0, 1).cross(surfaceUp);
  forward.normalize();
  const right = forward.clone().cross(surfaceUp).normalize();
  forward = surfaceUp.clone().cross(right).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(forward, surfaceUp, right),
  );
}

export function resetVehicleOnPlane(THREE, chassis, x, z, groundHeight = 0) {
  const position = new THREE.Vector3(x, groundHeight, z);
  const rotation = uprightRotation(THREE, chassis, new THREE.Vector3(0, 1, 0));
  chassis.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
  chassis.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }, true);
  chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
  chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

export class RolloverRecovery {
  constructor({ THREE, indicator }) {
    this.THREE = THREE;
    this.indicator = indicator;
    this.heightAt = () => 0;
    this.elapsed = 0;
    this.lastPosition = { x: 0, z: 0, y: 0 };
  }

  reset() {
    this.elapsed = 0;
    this.lastPosition = { x: 0, z: 0, y: 0 };
    this.indicator.style.display = 'none';
  }

  update(deltaTime, chassis) {
    const position = chassis.translation();
    this.lastPosition = { x: position.x, y: position.y, z: position.z };
    const normal = new this.THREE.Vector3(0, 1, 0);
    const rotation = chassis.rotation();
    const bodyUp = new this.THREE.Vector3(0, 1, 0).applyQuaternion(
      new this.THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w),
    );
    const linear = chassis.linvel(), angular = chassis.angvel();
    const nearlyStill = Math.hypot(linear.x, linear.y, linear.z) < 0.22
      && Math.hypot(angular.x, angular.y, angular.z) < 0.22;

    if (bodyUp.dot(normal) >= 0.38 || !nearlyStill) {
      this.reset();
      return false;
    }

    this.elapsed += deltaTime;
    this.indicator.style.display = 'block';
    this.indicator.textContent = `RECOVERING · ${Math.max(0, 5 - this.elapsed).toFixed(1)} s`;
    if (this.elapsed < 4.999) return false;

    resetVehicleOnPlane(this.THREE, chassis, this.lastPosition.x, this.lastPosition.z,
      vehicleSpawnHeight(this.heightAt, this.lastPosition.x, this.lastPosition.z));
    this.reset();
    return true;
  }
}
