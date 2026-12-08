import { MathUtils, SRGBColorSpace, Texture } from 'three';
import { loadImage } from './appearance.js';

export const speedAvatar = '/ishowspeed-avatar.webp';

export async function loadSpeedAppearance(signal) {
  const image = await loadImage(new URL('../assets/ishowspeed-print.webp', import.meta.url).href, signal);
  const texture = new Texture(image);
  texture.needsUpdate = true;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;

  function project(out, index, bone, region, x, y, z) {
    out[index] = MathUtils.clamp(0.5 + x / 0.285, 0, 1);
    out[index + 1] = 1 - MathUtils.clamp((0.421 - y) / 0.106, 0, 1);
    if (region === 'shirt' && (bone === 'spine' || bone === 'chest')) {
      out[index + 2] = 0.98 * MathUtils.smoothstep(z, 0.032, 0.075);
    }
  }

  return { texture, project };
}
