import * as THREE from 'three';
import { loadImage } from './appearance.js';
import { speedAvatar } from './speed-appearance.js';

const expressionsUrl = new URL('../assets/ishowspeed-expressions.webp', import.meta.url).href;
// Tile order after the top row, which holds the neutral and dodge textures.
const reactionTiles = ['crash', 'perfect', 'streak', 'sideEye', 'puff', 'panic', 'frustration', 'roar', 'laugh'];

export async function loadSpeedHead(shoulderWidth, signal) {
  const [portrait, expressionSheet] = await Promise.all([
    loadImage(speedAvatar, signal),
    loadImage(expressionsUrl, signal).catch(() => null),
  ]);
  signal?.throwIfAborted();
  const map = new THREE.Texture(portrait);
  map.needsUpdate = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  // The 316 px hair silhouette uses a uniform scale relative to the
  // shoulder joints. Use one scale for both axes.
  const hairWidthPx = 316;
  const hairTopPx = 9;
  const scale = shoulderWidth * 0.63 / hairWidthPx;
  const width = map.image.width * scale;
  const height = map.image.height * scale;
  const geometry = new THREE.PlaneGeometry(width, height, 16, 18);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) / (width / 2);
    const y = positions.getY(i) / (height / 2);
    // A shallow curve gives the portrait depth while keeping its original UVs.
    positions.setZ(i, -0.060 * x * x - 0.016 * y * y);
  }
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    map,
    alphaTest: 0.48,
    alphaToCoverage: true,
    roughness: 0.95,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.38,
  });
  const head = new THREE.Mesh(geometry, material);
  let setExpression = () => {};
  if (expressionSheet) {
    const expressions = new THREE.Texture(expressionSheet);
    expressions.needsUpdate = true;
    expressions.colorSpace = THREE.SRGBColorSpace;
    expressions.anisotropy = map.anisotropy;
    const blend = new THREE.Vector2();
    const reaction = new THREE.Vector2();
    setExpression = (progress, kind, intensity) => {
      const smooth = THREE.MathUtils.smoothstep;
      blend.set(
        smooth(progress, 0, 0.16) * (1 - smooth(progress, 0.30, 0.55)),
        smooth(progress, 0.40, 0.66) * (1 - smooth(progress, 0.86, 1)),
      );
      reaction.set(reactionTiles.indexOf(kind), intensity);
    };
    material.onBeforeCompile = shader => {
      shader.uniforms.expressionMap = { value: expressions };
      shader.uniforms.expressionBlend = { value: blend };
      shader.uniforms.expressionReaction = { value: reaction };
      shader.fragmentShader = `
        uniform sampler2D expressionMap;
        uniform vec2 expressionBlend;
        uniform vec2 expressionReaction;
        ${shader.fragmentShader}
      `.replace('#include <map_fragment>', `
        vec4 portrait = texture2D(map, vMapUv);
        vec3 face = portrait.rgb;
        // The atlas has three columns and four rows.
        vec2 pixel = vec2(vMapUv.x, 1.0 - vMapUv.y) * vec2(350.0, 402.0);
        vec2 p = (pixel - vec2(60.0, 114.0)) / vec2(220.0, 255.0);
        vec2 edge = min(p, 1.0 - p);
        float mask = smoothstep(0.0, 0.10, min(edge.x, edge.y));
        if (mask > 0.0) {
          vec2 uv = vec2(p.x / 3.0, 1.0 - 0.25 * p.y);
          vec3 ready = texture2D(expressionMap, uv).rgb;
          vec3 expression = ready;
          if (expressionBlend.x > 0.001) {
            vec3 focus = texture2D(expressionMap, uv + vec2(1.0 / 3.0, 0.0)).rgb;
            expression += expressionBlend.x * (focus - ready);
          }
          if (expressionBlend.y > 0.001) {
            vec3 smile = texture2D(expressionMap, uv + vec2(2.0 / 3.0, 0.0)).rgb;
            expression += expressionBlend.y * (smile - ready);
          }
          if (expressionReaction.y > 0.001) {
            float tile = expressionReaction.x;
            vec2 reactionUv = uv + vec2(mod(tile, 3.0) / 3.0, -(floor(tile / 3.0) + 1.0) / 4.0);
            expression = mix(expression, texture2D(expressionMap, reactionUv).rgb, expressionReaction.y);
          }
          face = mix(face, expression, mask);
        }
        diffuseColor *= vec4(face, portrait.a);
      `).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= face;');
    };
  }
  head.name = 'iShowSpeed portrait';
  head.position.set(0, 0.114 - (0.5 - hairTopPx / map.image.height) * height, 0.066);
  head.castShadow = true;
  head.customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map,
    alphaTest: material.alphaTest,
  });
  return { mesh: head, setExpression };
}
