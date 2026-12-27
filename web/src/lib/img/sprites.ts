// Sprites as image URLs (decoded once and cached until the next load).
import { Data } from '../data';
import { sprite, texture } from './textures';
import { Loc } from '../localisation';

const cache = new Map<string, Promise<string | null>>();

export function clearSprites() {
  cache.clear();
}

/** Promise of a data: URL for a sprite name (and frame), or null if it can't be found */
export function spriteURL(name: string, frame = 0) {
  const key = name + '#' + frame;
  if (!cache.has(key)) {
    cache.set(key, sprite(name, frame).then(canvas => canvas ? canvas.toDataURL() : null));
  }
  return cache.get(key)!;
}

/** The 0-based frame of GFX_ruler_race_icon (the diplomacy view's strip, one 20px frame per race) for a race key */
const RACE_FRAMES: Record<string, number> = {
  halfling: 1, dwarven: 2, gnomish: 3, orcish: 4, kobold: 5, half_orcish: 6, human: 7, gnollish: 8, ruinborn: 9,
  goblin: 10, harpy: 11, troll: 12, half_elven: 13, harimari: 14, hobgoblin: 15, centaur: 16, ogre: 17,
  lizardfolk: 18, elven: 19, mechanim: 20,
};
export const RACE_ICON = 'GFX_ruler_race_icon';

/** The strip frame for a race key, or undefined when the strip has none for it */
export function raceFrame(key: string): number | undefined {
  return RACE_FRAMES[key];
}

/** The sprite name for a mission's `icon`, or null */
export function iconSpriteName(icon: unknown) {
  if (!icon || typeof icon !== 'string') {
    return null;
  }
  if (Data.sprites.has(icon)) {
    return icon;
  }
  if (Data.sprites.has('GFX_' + icon)) {
    return 'GFX_' + icon;
  }
  return null;
}

/** The images every mission cell uses */
export interface Chrome {
  frame: string | null;
  trig: string | null;
  eff: string | null;
  placeholder: string | null;
}
export async function loadChrome(): Promise<Chrome> {
  const [frame, trig, eff] = await Promise.all([
    spriteURL('GFX_mission_icons_frame'), spriteURL('gfx_mission_trigger'), spriteURL('gfx_mission_effect', 0),
  ]);
  return { frame, trig, eff, placeholder: iconSpriteName('mission_placeholder') };
}

/** Fill in the £icon£ placeholders (<span class="ticon" data-icon>) inside generated text */
export function hydrateIcons(root: HTMLElement | null | undefined) {
  if (!root) {
    return;
  }
  for (const el of root.querySelectorAll<HTMLElement>('.ticon[data-icon]')) {
    const name = el.dataset.icon ?? '';
    el.removeAttribute('data-icon');
    const cand = ['GFX_text_' + name, 'GFX_' + name, name].find(candidate => Data.sprites.has(candidate));
    if (!cand) {
      el.textContent = '';
      continue;
    }
    void spriteURL(cand).then(url => { if (url) {
      el.innerHTML = `<img src="${url}" alt="${Loc.escape(name)}">`;
    } });
  }
  // "@Z97" country flags
  for (const el of root.querySelectorAll<HTMLElement>('.ticon[data-flag]')) {
    const tag = el.dataset.flag ?? '';
    el.removeAttribute('data-flag');
    void flagURL(tag).then(url => { if (url) {
      el.innerHTML = `<img src="${url}" alt="${Loc.escape(tag)}">`;
    } });
  }
}

/** Promise of a data: URL for a country's flag, or null */
export function flagURL(tag: string) {
  const key = '@flag#' + tag;
  if (!cache.has(key)) {
    cache.set(key, texture(`gfx/flags/${tag}.tga`).then(canvas => canvas ? canvas.toDataURL() : null));
  }
  return cache.get(key)!;
}
