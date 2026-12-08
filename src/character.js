// 人物：一整块蒙皮网格（SDF 建模，见 body.js），骨骼世界变换由 Retargeter 逐帧写入
import * as THREE from 'three';
import { loadSpeedAppearance } from './speed-appearance.js';
import { loadSpeedHead } from './speed-head.js';
import { buildBodyGeometry } from './body.js';
import { BONE_NAMES, Retargeter, makeBindPose } from './retarget.js';

export async function buildCharacter(props, signal) {
  const root = new THREE.Group();
  root.name = 'dancer';

  // 绑定姿态下的骨骼变换：与动画帧走同一套重定向，保证蒙皮前后一致
  const bindPose = makeBindPose(props);
  const bindBones = new Retargeter(props).solve(bindPose);
  const nodes = {};
  const bones = [];
  const boneIndex = {};
  BONE_NAMES.forEach((name, i) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(bindBones[name].p);
    b.quaternion.copy(bindBones[name].q);
    root.add(b);
    nodes[name] = b;
    bones.push(b);
    boneIndex[name] = i;
  });
  root.updateMatrixWorld(true);

  const [appearance, head] = await Promise.all([
    loadSpeedAppearance(signal),
    loadSpeedHead(props.shoulderWidth, signal),
  ]);
  signal?.throwIfAborted();
  const geo = buildBodyGeometry(bindPose, boneIndex, appearance);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
  // Blend the photographed features and clothing print into the shaded mesh.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.portraitMap = { value: appearance.texture };
    shader.vertexShader = 'attribute vec3 portrait; varying vec3 vPortrait;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vPortrait = portrait;');
    shader.fragmentShader = 'uniform sampler2D portraitMap; varying vec3 vPortrait;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = mix(outgoingLight, diffuseColor.rgb, 0.32);
      if (vPortrait.z > 0.001) {
        vec4 paint = texture2D(portraitMap, vPortrait.xy);
        outgoingLight = mix(outgoingLight, paint.rgb, paint.a * vPortrait.z);
      }
      #include <opaque_fragment>
    `);
  };
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(bones));

  head.mesh.position.add(bindPose.earMid);
  // Attach in bind space so the whole head follows the same rigid bone.
  nodes.head.attach(head.mesh);

  return { root, nodes, setExpression: head.setExpression };
}
