export class RoverCamera {
  constructor(THREE, camera) {
    this.THREE = THREE;
    this.camera = camera;
    this.firstPerson = false;
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.yaw = 0.70;
    this.targetYaw = this.yaw;
    this.pitch = 0.40;
    this.targetPitch = this.pitch;
    this.distance = 10;
    this.dragging = false;
    this.lastPointer = { x: 0, y: 0 };
    this.followY = null;
    this.lookYaw = 0; this.targetLookYaw = 0;
    this.lookPitch = 0; this.targetLookPitch = 0;
    this.modeMemory = {};
  }

  toggle() {
    // Remember each mode's own look/orbit state so switching FPV <-> Chase
    // and back does not reset the direction the user was looking.
    this.modeMemory[this.firstPerson ? 'fpv' : 'chase'] = {
      yaw: this.yaw, targetYaw: this.targetYaw,
      pitch: this.pitch, targetPitch: this.targetPitch,
      distance: this.distance,
      lookYaw: this.lookYaw, targetLookYaw: this.targetLookYaw,
      lookPitch: this.lookPitch, targetLookPitch: this.targetLookPitch,
      followY: this.followY,
    };
    this.firstPerson = !this.firstPerson;
    const saved = this.modeMemory[this.firstPerson ? 'fpv' : 'chase'];
    if (saved) Object.assign(this, saved);
    this.dragging = false;
    return this.firstPerson;
  }

  beginOrbit(x, y) {
    this.dragging = true;
    this.lastPointer = { x, y };
    return true;
  }

  moveOrbit(x, y) {
    if (!this.dragging) return;
    const dx = x - this.lastPointer.x;
    const dy = y - this.lastPointer.y;
    this.lastPointer = { x, y };
    if (this.firstPerson) {
      this.targetLookYaw -= dx * 0.006;
      this.targetLookPitch = Math.max(-0.9, Math.min(0.9, this.targetLookPitch - dy * 0.005));
    } else {
      this.targetYaw += dx * 0.006;
      this.targetPitch = Math.max(0.08, Math.min(0.92, this.targetPitch - dy * 0.005));
    }
  }

  endOrbit() {
    this.dragging = false;
  }

  update(deltaTime, rover, groundHeight) {
    const THREE = this.THREE;
    const bodyUp = new THREE.Vector3(0, 1, 0).applyQuaternion(rover.quaternion);

    if (this.firstPerson) {
      // Vehicle forward is +X; the driver's left-hand seat is negative Z.
      // FPV is rigidly attached to the chassis (follows its motion) and mouse
      // drag adds a clamped look offset.
      const blend = 1 - Math.exp(-deltaTime * 10);
      this.lookYaw += (this.targetLookYaw - this.lookYaw) * blend;
      this.lookPitch += (this.targetLookPitch - this.lookPitch) * blend;
      const eyeLocal = new THREE.Vector3(-0.52, 0.56, -0.34);
      const lookLocal = eyeLocal.clone().add(
        new THREE.Vector3(6.5, -1.5, 0)
          .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lookYaw)
          .applyAxisAngle(new THREE.Vector3(0, 0, 1), this.lookPitch),
      );
      const eye = rover.localToWorld(eyeLocal);
      const look = rover.localToWorld(lookLocal);
      this.camera.position.copy(eye);
      this.camera.up.copy(bodyUp);
      this.camera.lookAt(look);
      return;
    }

    const blend = 1 - Math.exp(-deltaTime * 6.5);
    this.yaw += (this.targetYaw - this.yaw) * blend;
    this.pitch += (this.targetPitch - this.pitch) * blend;
    const horizontal = this.distance * Math.cos(this.pitch);
    const vertical = this.distance * Math.sin(this.pitch);
    // Follow the ground height under the rover rather than the bouncing
    // chassis, with heavy smoothing: suspension/rock impacts cannot shake
    // the camera vertically, while hills still raise it gradually.
    const ground = groundHeight ? groundHeight(rover.position.x, rover.position.z) : rover.position.y;
    if (this.followY === null) this.followY = ground;
    this.followY += (ground - this.followY) * (1 - Math.exp(-deltaTime * 1.2));
    // Third-person camera follows position only and stays world-horizontal:
    // body roll/pitch never tilts the view.
    const desired = new THREE.Vector3(
      rover.position.x - Math.cos(this.yaw) * horizontal,
      this.followY + 0.85 + vertical,
      rover.position.z + Math.sin(this.yaw) * horizontal,
    );
    const lookAt = new THREE.Vector3(rover.position.x, this.followY + 0.72, rover.position.z);
    const cameraBlend = 1 - Math.exp(-deltaTime * 3.4);
    this.position.lerp(desired, cameraBlend);
    this.target.lerp(lookAt, cameraBlend);
    this.camera.position.copy(this.position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.target);
  }
}
