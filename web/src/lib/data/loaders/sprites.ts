// Sprite definitions from interface/*.gfx (icons, mission pictures), and the text colours in core.gfx.

import { Loc } from '../../localisation';
import { layered, readText } from '../files';
import { Data } from '../store';
import type { Progress } from '../types';

const SPRITE_RE = /(?:spriteType|corneredTileSpriteType|textSpriteType|frameAnimatedSpriteType)\s*=\s*\{([\s\S]*?)\n\s*\}/g;

export async function loadSprites(progress: Progress) {
  Data.sprites.clear();
  const files = await layered('interface', '.gfx');
  const texts = await Promise.all(files.map(file => readText(file.fs, file.path)));
  // vanilla first then mod, so mod definitions win
  files.forEach((file, i) => {
    const text = texts[i];
    // a regex scan of the spriteType blocks: a full parse isn't needed
    for (const match of text.matchAll(SPRITE_RE)) {
      const body = match[1];
      const name = body.match(/\bname\s*=\s*"?([^"\s}]+)"?/);
      const textureFile = body.match(/\btexture[Ff]ile\s*=\s*"?([^"\n}]+?)"?\s*(?:\n|$|})/);
      if (!name || !textureFile) {
        continue;
      }
      const frames = body.match(/\bnoOfFrames\s*=\s*(\d+)/i);
      const previous = Data.sprites.get(name[1]);
      if (previous && previous.src === 'mod' && file.src === 'vanilla') {
        continue;
      }
      Data.sprites.set(name[1], { tex: textureFile[1].trim().replace(/\/\//g, '/').replace(/\\/g, '/'), frames: frames ? +frames[1] : 1, src: file.src });
    }
    if (/core\.gfx$/i.test(file.path)) {
      readTextColors(text);
    }
  });
  progress(`Sprites: ${Data.sprites.size}`);
}

/** The colours of the §X text codes */
function readTextColors(text: string) {
  const block = text.match(/textcolors\s*=\s*\{([\s\S]*?)\n\s*\}/);
  if (!block) {
    return;
  }
  const colors: Record<string, string> = {};
  for (const match of block[1].matchAll(/\b([A-Za-z0-9])\s*=\s*\{\s*(\d+)\s+(\d+)\s+(\d+)\s*\}/g)) {
    colors[match[1]] = `rgb(${match[2]},${match[3]},${match[4]})`;
  }
  // keep readable defaults for colours that are near-invisible on dark backgrounds
  delete colors.B;
  delete colors.b;
  delete colors.P;
  Loc.setColors(colors);
}
