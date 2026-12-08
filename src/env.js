// 教室场景：蓝色练功房墙面、灰蓝反光地板 —— 对照原视频画面
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8d9aa6';
  g.fillRect(0, 0, 512, 512);
  // 轻微的使用痕迹
  for (let i = 0; i < 240; i++) {
    g.fillStyle = `rgba(70,80,92,${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 26, 1.5);
  }
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(210,220,228,${Math.random() * 0.04})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 18, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function wallTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#5f97cf');
  grad.addColorStop(1, '#4d84bd');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 256);
  // 幕布竖缝
  for (const x of [256, 512, 768]) {
    g.fillStyle = 'rgba(60,80,100,0.35)';
    g.fillRect(x - 1, 0, 2, 256);
    g.fillStyle = 'rgba(200,215,228,0.18)';
    g.fillRect(x + 1, 0, 2, 256);
  }
  // 幕布垂坠明暗
  for (let x = 0; x < 1024; x += 64) {
    const gg = g.createLinearGradient(x, 0, x + 64, 0);
    gg.addColorStop(0, 'rgba(255,255,255,0.03)');
    gg.addColorStop(0.5, 'rgba(30,45,60,0.05)');
    gg.addColorStop(1, 'rgba(255,255,255,0.03)');
    g.fillStyle = gg;
    g.fillRect(x, 0, 64, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildEnvironment(scene, floorY, { reflectionSize = 1024, shadowSize = 2048 } = {}) {
  // 镜面地板 + 半透明面层，做出练功房地板的反光
  const mirror = new Reflector(new THREE.PlaneGeometry(16, 12), {
    clipBias: 0.003,
    textureWidth: reflectionSize,
    textureHeight: reflectionSize,
    color: 0x6f6f6f,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = floorY;
  scene.add(mirror);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 12),
    new THREE.MeshStandardMaterial({
      map: floorTexture(), transparent: true, opacity: 0.62,
      roughness: 0.85, metalness: 0,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY + 0.002;
  floor.receiveShadow = true;
  scene.add(floor);

  // 蓝色后墙（幕布）与踢脚线
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 3.4),
    new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.95 })
  );
  wall.position.set(0, floorY + 1.7, -1.9);
  wall.receiveShadow = false; // 舞台漫射光，墙面不留硬影
  scene.add(wall);
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.09, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x39434e, roughness: 0.8 })
  );
  base.position.set(0, floorY + 0.045, -1.89);
  scene.add(base);

  // 灯光：冷白主光 + 天光补 + 轮廓
  const hemi = new THREE.HemisphereLight(0xf4f6f8, 0x6a7076, 0.55);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xf6f2ea, 2.3);
  key.position.set(1.4, 5.5, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.camera.left = -2; key.shadow.camera.right = 2;
  key.shadow.camera.top = 2.5; key.shadow.camera.bottom = -1;
  key.shadow.camera.near = 1; key.shadow.camera.far = 12;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 0.9);
  rim.position.set(-2.5, 2.2, -3);
  scene.add(rim);
  return { reflectionTarget: mirror.getRenderTarget() };
}
