// Sprites as image URLs (decoded once and cached until the next load).
import { Data } from './data.js';
import { Loc } from './loc.js';

const cache = new Map();

export function clearSprites() { cache.clear(); }

/** Promise of a data: URL for a sprite name (and frame), or null if it can't be found */
export function spriteURL(name, frame = 0) {
  const k = name + '#' + frame;
  if (!cache.has(k)) cache.set(k, Data.sprite(name, frame).then(c => c ? c.toDataURL() : null));
  return cache.get(k);
}

/** The sprite name for a mission's `icon`, or null */
export function iconSpriteName(icon) {
  if (!icon) return null;
  if (Data.sprites.has(icon)) return icon;
  if (Data.sprites.has('GFX_' + icon)) return 'GFX_' + icon;
  return null;
}

/** The images every mission cell uses */
export async function loadChrome() {
  const [frame, trig, eff] = await Promise.all([
    spriteURL('GFX_mission_icons_frame'), spriteURL('gfx_mission_trigger'), spriteURL('gfx_mission_effect', 0),
  ]);
  return { frame, trig, eff, placeholder: iconSpriteName('mission_placeholder') };
}

/** Fill in the £icon£ placeholders (<span class="ticon" data-icon>) inside generated text */
export function hydrateIcons(root) {
  if (!root) return;
  for (const el of root.querySelectorAll('.ticon[data-icon]')) {
    const name = el.dataset.icon;
    el.removeAttribute('data-icon');
    const cand = ['GFX_text_' + name, 'GFX_' + name, name].find(n => Data.sprites.has(n));
    if (!cand) { el.textContent = ''; continue; }
    spriteURL(cand).then(u => { if (u) el.innerHTML = `<img src="${u}" alt="${Loc.esc(name)}">`; });
  }
}
