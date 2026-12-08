import * as THREE from 'three';
import { bearShakePose, HEAD_PAD, headClearance } from './bear-shake.js';
import { FlashStep } from './flash-step.js';

// Obstacles and collision bounds share the moving gate’s local coordinates.
function box(x1, y1, z1, x2, y2, z2) {
  return new THREE.Box3(new THREE.Vector3(x1, y1, z1), new THREE.Vector3(x2, y2, z2));
}

function panel(bounds, color, opacity) {
  const size = bounds.getSize(new THREE.Vector3());
  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color, roughness: 0.72, transparent: opacity < 1, opacity, depthWrite: opacity === 1,
  }));
  bounds.getCenter(mesh.position);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: opacity < 0.5 ? 0xa3e4ee : 0x783914 })));
  return mesh;
}

export class GatePractice {
  constructor(motion) {
    this.step = new FlashStep(motion);
    const { distance } = this.step;
    const floor = motion.data.floorY;
    this.root = new THREE.Group();
    this.gate = new THREE.Group();
    this.lanes = [-1, 0, 1].map(lane => {
      const x = lane * distance;
      const wall = box(x - distance / 2, floor, -0.03, x + distance / 2, 0.96, 0.03);
      const { width, height, halfHeight, depth } = HEAD_PAD;
      const pad = box(x - width, height - halfHeight, -depth, x + width, height + halfHeight, depth);
      const wallMesh = panel(wall, 0x8dd3df, 0.32);
      const padMesh = panel(pad, 0xff843d, 0.77);
      wallMesh.visible = false;
      this.gate.add(wallMesh, padMesh);
      return { wall, x, wallMesh, padMesh };
    });
    this.root.add(this.gate);
    for (const edge of [-1.5, -0.5, 0.5, 1.5]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.011, 2.45),
        new THREE.MeshBasicMaterial({ color: 0xc9ebec }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(edge * distance, floor + 0.005, 0.25);
      this.root.add(line);
    }
    this.shakePose = {};
    this.sphere = new THREE.Sphere();
    this.reset();
    this.root.visible = false;
  }

  reset() {
    this.direction = 0;
    this.elapsed = 0;
    this.state = 'ready';
    this.shaking = false;
    this.step.reset();
    this.pose = this.step.pose;
    this.gate.position.z = 1.15;
  }

  setOpening(openLane) {
    this.lanes.forEach(({ wallMesh }, index) => {
      wallMesh.visible = openLane !== null && index - 1 !== openLane;
    });
    this.reset();
  }

  setPad(lane, enabled) {
    this.lanes[lane + 1].padMesh.visible = enabled;
    this.reset();
  }

  tryMove(direction, up, completeChord = false) {
    if (this.state === 'moving') {
      // A lateral key pressed just before Up can complete a chord on that step.
      if (!completeChord || direction !== this.direction || this.elapsed >= 0.20) return;
    } else {
      this.reset();
      if (direction) this.step.request(direction);
      this.direction = direction;
    }
    this.shaking = up && this.lanes[direction + 1].padMesh.visible;
    this.state = 'moving';
  }

  touches(point, radius, bounds) {
    this.sphere.center.set(point.x, point.y, point.z - this.gate.position.z);
    this.sphere.radius = radius;
    return bounds.intersectsSphere(this.sphere);
  }

  update(dt) {
    if (this.state !== 'moving') return;
    this.elapsed += dt;
    this.step.update(dt * 0.85);
    this.pose = this.shaking
      ? bearShakePose(this.step.pose, this.elapsed, this.direction || -1, this.shakePose)
      : this.step.pose;
    this.gate.position.z = 1.15 - 1.85 * this.elapsed;
    for (const { wall, x, wallMesh, padMesh } of this.lanes) {
      if (wallMesh.visible && (this.touches(this.pose.hipMid, 0.105, wall) ||
          this.touches(this.pose.anL, 0.06, wall) || this.touches(this.pose.anR, 0.06, wall))) {
        this.state = 'wallHit';
        return;
      }
      if (padMesh.visible && headClearance(this.pose.earMid, x, this.gate.position.z) <= 0) {
        this.state = 'headHit';
        return;
      }
    }
    if (this.gate.position.z < -0.21) this.state = 'clear';
  }
}
