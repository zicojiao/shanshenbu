import * as THREE from 'three';
import { OBSTACLES } from './arcade-run.js';

const solid = color => new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
const coat = solid(0x85513a);
const muzzle = solid(0xe6be87);
const ink = solid(0x202629);
const cover = solid(0xc44936);
const paper = solid(0xfff0cb);
const clip = solid(0x91a1a6);
const unitBox = new THREE.BoxGeometry();
const unitSphere = new THREE.SphereGeometry(1, 16, 12);

function part(group, geometry, material, position, scale) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

// Truncate the twenty triangular panels of an icosahedron into black pentagons and white hexagons.
function footballGeometry() {
  const base = new THREE.IcosahedronGeometry(1, 0);
  const corners = base.getAttribute('position');
  const positions = [], colors = [];
  const black = new THREE.Color(0x192636);
  const white = new THREE.Color(0xfff6df);
  function triangle(a, b, c, color) {
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z);
      colors.push(color.r, color.g, color.b);
    }
  }
  for (let i = 0; i < corners.count; i += 3) {
    const vertices = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(corners, i + j));
    const center = vertices[0].clone().add(vertices[1]).add(vertices[2]).normalize();
    const hex = [];
    for (let j = 0; j < 3; j++) {
      const a = vertices[j];
      const next = a.clone().lerp(vertices[(j + 1) % 3], 1 / 3).normalize();
      const previous = a.clone().lerp(vertices[(j + 2) % 3], 1 / 3).normalize();
      triangle(a, next, previous, black);
      hex.push(previous, next);
    }
    for (let j = 0; j < 6; j++) triangle(center, hex[j], hex[(j + 1) % 6], white);
  }
  base.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
const stitchedBall = footballGeometry();
const leather = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });

export function buildObstacle(kind) {
  const group = new THREE.Group();
  const { width, depth } = OBSTACLES[kind];
  if (kind === 'headPad') {
    part(group, unitBox, solid(0xff843d), [0, 0, 0], [width * 2, OBSTACLES.headPad.halfHeight * 2, depth * 2]);
    for (const side of [-1, 1]) {
      part(group, unitBox, paper, [side * width * 0.72, 0, depth], [0.013, 0.15, 0.002]);
    }
  } else if (kind === 'football') {
    part(group, stitchedBall, leather, [0, 0, 0], [width, width, depth]);
  } else if (kind === 'folder') {
    part(group, unitBox, cover, [0, 0, 0], [width * 2, 0.34, 0.052]);
    part(group, unitBox, paper, [0, -0.003, 0.03], [0.25, 0.29, 0.024]);
    part(group, unitBox, clip, [0, 0.14, 0.05], [0.12, 0.042, 0.018]);
    for (const y of [0.075, 0.04, 0.005]) {
      part(group, unitBox, clip, [-0.015, y, 0.046], [0.16, 0.009, 0.004]);
    }
    // Red urgent stamp on the bottom sheet.
    const stamp = part(group, unitBox, cover, [0.032, -0.073, 0.047], [0.13, 0.065, 0.006]);
    stamp.rotation.z = 0.12;
    part(stamp, unitBox, paper, [0, 0.1, 0.6], [0.09, 0.48, 0.2]);
    part(stamp, unitBox, paper, [0, -0.27, 0.6], [0.09, 0.12, 0.2]);
    group.rotation.x = -0.14;
  } else {
    part(group, unitSphere, coat, [0, -0.065, 0], [0.097, 0.115, 0.071]);
    part(group, unitSphere, coat, [0, 0.072, 0], [0.098, 0.087, 0.077]);
    part(group, unitSphere, muzzle, [0, 0.054, 0.067], [0.05, 0.034, 0.025]);
    part(group, unitSphere, ink, [0, 0.069, 0.09], [0.019, 0.012, 0.009]);
    for (const side of [-1, 1]) {
      part(group, unitSphere, coat, [side * 0.072, 0.142, 0], [0.036, 0.036, 0.025]);
      part(group, unitSphere, muzzle, [side * 0.072, 0.145, 0.019], [0.019, 0.02, 0.008]);
      part(group, unitSphere, ink, [side * 0.038, 0.093, 0.067], [0.009, 0.011, 0.008]);
      part(group, unitSphere, coat, [side * 0.093, -0.04, 0], [0.033, 0.068, 0.037]).rotation.z = side * 0.46;
      part(group, unitSphere, muzzle, [side * 0.06, -0.163, 0.024], [0.048, 0.044, 0.053]);
    }
  }
  return group;
}
