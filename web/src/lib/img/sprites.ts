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
