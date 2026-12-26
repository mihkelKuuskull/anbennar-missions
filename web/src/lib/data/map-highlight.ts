// Places on the map: what a data-place link names, its provinces, and the layer that lights them up over the political map.

import type { PoliticalMap } from './political-map';
import { Data } from './store';

/** A set of provinces drawn in one colour, with its name in the map's legend */
export interface HighlightGroup {
  label: string;
  color: [number, number, number];
  ids: number[];
  /** how strongly the provinces are tinted, 0 (only the outline) to 1; default 0.45 */
  tint?: number;
  /** how bright the map's own colours stay under the tint, 0 to 1 (the default) */
  base?: number;
}

/** The highlight layer: a canvas covering only the box around the lit provinces, placed at (x, y) on the map */
export interface Highlight { canvas: HTMLCanvasElement; x: number; y: number; width: number; height: number }

/** The province ids of a data-place value ("province:123", "area:deranne_area" …), [] when it names nothing known */
export function placeProvinces(ref: string): number[] {
  const [kind, key] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
  const ids = kind === 'province' ? [key] : Data.placeProvinces.get(ref) ?? [];
  return ids.map(Number).filter(id => Number.isInteger(id) && id > 0);
}

const boundsCache = new WeakMap<PoliticalMap, Int32Array>();

/** Each province's box on the map: [minX, minY, maxX, maxY] at id * 4 (minX > maxX: not on the map); worked out once per map */
export function provinceBounds(map: PoliticalMap) {
  let bounds = boundsCache.get(map);
  if (bounds) {
    return bounds;
  }
  let maxId = 0;
  for (const id of map.pixels) {
    maxId = Math.max(maxId, id);
  }
  bounds = new Int32Array((maxId + 1) * 4);
  for (let id = 0; id <= maxId; id++) {
    bounds.set([map.width, map.height, -1, -1], id * 4);
  }
  for (let y = 0; y < map.height; y++) {
    const row = y * map.width;
    for (let x = 0; x < map.width; x++) {
      const at = map.pixels[row + x] * 4;
      if (x < bounds[at]) {
        bounds[at] = x;
      }
      if (y < bounds[at + 1]) {
        bounds[at + 1] = y;
      }
      if (x > bounds[at + 2]) {
        bounds[at + 2] = x;
      }
      if (y > bounds[at + 3]) {
        bounds[at + 3] = y;
      }
    }
  }
  boundsCache.set(map, bounds);
  return bounds;
}

/** The box around some provinces, or null when none of them is on the map */
export function boxOf(map: PoliticalMap, ids: Iterable<number>) {
  const bounds = provinceBounds(map);
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (const id of ids) {
    const at = id * 4;
    if (at >= bounds.length || bounds[at] > bounds[at + 2]) {
      continue;
    }
    x0 = Math.min(x0, bounds[at]);
    y0 = Math.min(y0, bounds[at + 1]);
    x1 = Math.max(x1, bounds[at + 2]);
    y1 = Math.max(y1, bounds[at + 3]);
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * The provinces of each group in its colour: the map's own colours tinted towards it, with an outline in it
 * where the group ends. A province in more than one group is drawn in the last. Null when none is on the map.
 */
export function drawHighlight(map: PoliticalMap, groups: HighlightGroup[]): Highlight | null {
  const box = boxOf(map, groups.flatMap(group => group.ids));
  if (!box) {
    return null;
  }
  const groupOf = new Map<number, number>();
  groups.forEach((group, index) => group.ids.forEach(id => groupOf.set(id, index)));
  const width = box.x1 - box.x0 + 1, height = box.y1 - box.y0 + 1;
  const base = map.canvas.getContext('2d')!.getImageData(box.x0, box.y0, width, height).data;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  const out = image.data;
  const groupAt = (x: number, y: number) => x < 0 || y < 0 || x >= map.width || y >= map.height ? -1 : groupOf.get(map.pixels[y * map.width + x]) ?? -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mapX = box.x0 + x, mapY = box.y0 + y;
      const group = groupAt(mapX, mapY);
      if (group < 0) {
        continue;
      }
      const [red, green, blue] = groups[group].color;
      const at = (y * width + x) * 4;
      const edge = groupAt(mapX - 1, mapY) !== group || groupAt(mapX + 1, mapY) !== group || groupAt(mapX, mapY - 1) !== group || groupAt(mapX, mapY + 1) !== group;
      const mix = edge ? 1 : groups[group].tint ?? 0.45, bright = groups[group].base ?? 1;
      out[at] = base[at] * bright * (1 - mix) + red * mix;
      out[at + 1] = base[at + 1] * bright * (1 - mix) + green * mix;
      out[at + 2] = base[at + 2] * bright * (1 - mix) + blue * mix;
      out[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return { canvas, x: box.x0, y: box.y0, width, height };
}
