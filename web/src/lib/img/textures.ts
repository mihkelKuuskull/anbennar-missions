// Textures and sprites as canvases, decoded from the mod or game folder (cached until the next load).

import { Data } from '../data/store';
import { Images } from './images';

const cache = new Map<string, Promise<HTMLCanvasElement | null>>();

export function clearTextures() {
  cache.clear();
}

/** The cached promise for key, made by make() the first time */
function cached(key: string, make: () => Promise<HTMLCanvasElement | null>) {
  let promise = cache.get(key);
  if (!promise) {
    promise = make();
    cache.set(key, promise);
  }
  return promise;
}

/** A canvas for a sprite name (and frame), or null */
export function sprite(name: string, frameIndex = 0) {
  return cached(name + '#' + frameIndex, async () => {
    const definition = Data.sprites.get(name);
    if (!definition) {
      return null;
    }
    const full = await texture(definition.tex);
    return full ? Images.frame(full, frameIndex, definition.frames) : null;
  });
}

/** A canvas for a texture path (any of .dds / .tga / .png), or null */
export function texture(path: string) {
  return cached('tex:' + path.toLowerCase(), async () => {
    const found = await findTexture(path);
    if (!found) {
      return null;
    }
    try {
      return await Images.decode(found.buf, found.path);
    } catch (error) {
      console.warn('image', path, error);
      return null;
    }
  });
}

/** The texture's bytes, trying the other image extensions too; mod first, then vanilla */
async function findTexture(path: string) {
  const base = path.replace(/\.[^./]+$/, '');
  const candidates = [path, ...['.dds', '.tga', '.png'].filter(ext => !path.toLowerCase().endsWith(ext)).map(ext => base + ext)];
  for (const fs of [Data.mod, Data.vanilla]) {
    if (!fs) {
      continue;
    }
    for (const candidate of candidates) {
      const bytes = await fs.readBytes(candidate).catch(() => null);
      if (bytes) {
        return { buf: bytes, path: candidate };
      }
    }
  }
  return null;
}
