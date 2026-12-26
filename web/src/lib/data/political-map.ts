// The political map at the game's start, drawn from the map files (default.map, definition.csv, provinces.bmp,
// climate.txt), the province history (who owns what) and the country colours. Countries with missions get their
// own colour; the rest of the land is grey. Read the first time the map is shown, then kept until the next load.

import type { AppFS } from '../fs';
import { PDX, type Block } from '../parser';
import { forEachScriptFile, inBatches, isReplaced, layered, parseOrWarn, readText, yieldUI } from './files';
import { isBeforeStart } from './loaders/history';
import { Data } from './store';
import type { Progress } from './types';

/** What a province's history says about it at the start */
export interface ProvinceStart { owner?: string; culture?: string; religion?: string; trade_goods?: string }

export interface PoliticalMap {
  width: number;
  height: number;
  /** province id under each pixel (0: none), row by row from the top */
  pixels: Uint16Array | Uint32Array;
  /** province id -> the tag that owns it at the start */
  owners: Map<number, string>;
  /** province id -> its history at the start */
  provinces: Map<number, ProvinceStart>;
  /** sea and lake provinces */
  water: Set<number>;
  /** wasteland nobody can own */
  impassable: Set<number>;
  canvas: HTMLCanvasElement;
}

const SEA = [31, 44, 56], UNOWNED = [52, 47, 39], IMPASSABLE = [36, 32, 27], OTHER = [84, 76, 62];

let cached: Promise<PoliticalMap> | null = null;
// the countries drawn in their own colour: those with missions, set once they're known
let coloredTags = new Set<string>();

/** Which countries the map draws in their own colour (the rest of the land is grey) */
export function setMapCountries(tags: Iterable<string>) {
  coloredTags = new Set(tags);
}

/** The map, colouring the countries given to setMapCountries(); read once until clearPoliticalMap() */
export function loadPoliticalMap(progress: Progress = () => {}) {
  cached ??= readMap(coloredTags, progress).catch(error => { cached = null; throw error; });
  return cached;
}

export function clearPoliticalMap() {
  cached = null;
}

/** A file's bytes, the mod's copy over vanilla's (vanilla's not at all when the mod replaces its folder) */
async function readLayered(path: string) {
  const dir = path.slice(0, path.lastIndexOf('/'));
  const order: (AppFS | null)[] = Data.mod && isReplaced(dir) ? [Data.mod] : [Data.mod, Data.vanilla];
  for (const fs of order) {
    const bytes = fs && await fs.readBytes(path);
    if (bytes) {
      return bytes;
    }
  }
  return null;
}

const textOf = (bytes: ArrayBuffer | null) => bytes ? PDX.decode(new Uint8Array(bytes)) : '';
const numbers = (value: unknown) => PDX.bareValues(value as never).map(Number).filter(Number.isFinite);

async function readMap(colored: Set<string>, progress: Progress): Promise<PoliticalMap> {
  progress('Reading the map');
  const defaultMap = parseOrWarn(textOf(await readLayered('map/default.map')), 'map/default.map') ?? [];
  const fileName = (key: string, fallback: string) => 'map/' + String(PDX.get(defaultMap, key) ?? fallback);
  const water = new Set([...numbers(PDX.get(defaultMap, 'sea_starts')), ...numbers(PDX.get(defaultMap, 'lakes'))]);
  const climate = parseOrWarn(textOf(await readLayered('map/climate.txt')), 'map/climate.txt') ?? [];
  const impassable = new Set(numbers(PDX.get(climate, 'impassable')));

  // province colour (0xRRGGBB) -> id
  const colorToId = new Map<number, number>();
  let maxId = 0;
  for (const line of textOf(await readLayered(fileName('definitions', 'definition.csv'))).split(/\r?\n/)) {
    const [id, red, green, blue] = line.split(';').map(Number);
    if (id > 0 && [red, green, blue].every(Number.isFinite)) {
      colorToId.set((red << 16) | (green << 8) | blue, id);
      maxId = Math.max(maxId, id);
    }
  }

  const bmpPath = fileName('provinces', 'provinces.bmp');
  const bmp = await readLayered(bmpPath);
  if (!bmp) {
    throw new Error(`No ${bmpPath}`);
  }
  const { width, height, pixels } = await readProvinceBitmap(new Uint8Array(bmp), colorToId, maxId);

  progress('Province owners');
  const provinces = await readProvinces(progress);
  const owners = new Map([...provinces].flatMap(([id, { owner }]): [number, string][] => owner ? [[id, owner.toUpperCase()]] : []));
  const colors = await readCountryColors(new Set([...owners.values()].filter(tag => colored.has(tag))));

  progress('Drawing the map');
  // Each province's fill and its two border shades, as RGBA packed for a little-endian Uint32Array
  const pack = ([red, green, blue]: number[], shade = 1) => (255 << 24 | (blue * shade) << 16 | (green * shade) << 8 | (red * shade)) >>> 0;
  const fill = new Uint32Array(maxId + 1), inner = new Uint32Array(maxId + 1), outer = new Uint32Array(maxId + 1);
  // what a border is drawn between: -1 water, 0 unowned land, else one number per owner
  const group = new Int32Array(maxId + 1);
  const ownerGroups = new Map<string, number>();
  for (let id = 0; id <= maxId; id++) {
    const tag = owners.get(id);
    const base = water.has(id) || id === 0 ? SEA : tag ? colors.get(tag) ?? OTHER : impassable.has(id) ? IMPASSABLE : UNOWNED;
    fill[id] = pack(base);
    inner[id] = pack(base, tag && colors.has(tag) ? 0.78 : 0.86);
    outer[id] = pack(base, 0.45);
    if (water.has(id) || id === 0) {
      group[id] = -1;
    } else if (tag) {
      group[id] = ownerGroups.get(tag) ?? ownerGroups.set(tag, ownerGroups.size + 1).get(tag)!;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  const out = new Uint32Array(image.data.buffer);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const id = pixels[row + x];
      const right = x + 1 < width ? pixels[row + x + 1] : id;
      const down = y + 1 < height ? pixels[row + width + x] : id;
      if (group[id] >= 0 && (right !== id || down !== id)) {
        const other = right !== id ? right : down;
        out[row + x] = group[other] !== group[id] ? outer[id] : inner[id];
      } else {
        out[row + x] = fill[id];
      }
    }
    if (y % 256 === 255) {
      await yieldUI();
    }
  }
  context.putImageData(image, 0, 0);
  return { width, height, pixels, owners, provinces, water, impassable, canvas };
}

/** The province id under each pixel of a 24-bit provinces.bmp */
async function readProvinceBitmap(bytes: Uint8Array, colorToId: Map<number, number>, maxId: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0x4d42 || view.getUint16(28, true) !== 24) {
    throw new Error('provinces.bmp is not a 24-bit bitmap');
  }
  const offset = view.getUint32(10, true), width = view.getInt32(18, true), rawHeight = view.getInt32(22, true);
  const height = Math.abs(rawHeight), bottomUp = rawHeight > 0;
  const rowSize = Math.ceil(width * 3 / 4) * 4;
  const pixels = maxId > 0xffff ? new Uint32Array(width * height) : new Uint16Array(width * height);
  let lastColor = -1, lastId = 0;
  for (let y = 0; y < height; y++) {
    const start = offset + (bottomUp ? height - 1 - y : y) * rowSize;
    for (let x = 0; x < width; x++) {
      const at = start + x * 3;
      const color = (bytes[at + 2] << 16) | (bytes[at + 1] << 8) | bytes[at];
      if (color !== lastColor) {
        lastColor = color;
        lastId = colorToId.get(color) ?? 0;
      }
      pixels[y * width + x] = lastId;
    }
    if (y % 512 === 511) {
      await yieldUI();
    }
  }
  return { width, height, pixels };
}

/** province id -> its owner, culture … at the start: the file's own, then any dated change up to the start date */
async function readProvinces(progress: Progress) {
  const provinces = new Map<number, ProvinceStart>();
  const files = (await layered('history/provinces', '.txt')).filter(file => /^\d+/.test(file.path.split('/').pop()!));
  await inBatches(files, 64,
    file => readText(file.fs, file.path),
    (text, file) => {
      const ast = parseOrWarn(text, file.path);
      if (!ast) {
        return;
      }
      const province: ProvinceStart = {};
      const read = (block: Block) => {
        for (const key of ['owner', 'culture', 'religion', 'trade_goods'] as const) {
          const value = PDX.get(block, key);
          if (typeof value === 'string') {
            province[key] = value;
          }
        }
      };
      read(ast);
      for (const node of ast) {
        if (Array.isArray(node.value) && isBeforeStart(node.key)) {
          read(node.value);
        }
      }
      provinces.set(parseInt(file.path.split('/').pop()!), province);
    },
    done => progress(`Province owners ${done}/${files.length}`));
  return provinces;
}

/** tag -> its map colour, from its country file (common/countries, named in common/country_tags) */
async function readCountryColors(tags: Set<string>) {
  const files = new Map<string, string>();
  await forEachScriptFile('common/country_tags', ast => {
    for (const node of ast) {
      if (node.op && typeof node.value === 'string') {
        files.set(node.key.toUpperCase(), node.value);
      }
    }
  });
  const colors = new Map<string, number[]>();
  await Promise.all([...tags].map(async tag => {
    const path = files.get(tag);
    const text = path ? textOf(await readLayered('common/' + path.replace(/\\/g, '/'))) : '';
    const match = text.replace(/#[^\n]*/g, '').match(/\bcolor\s*=\s*\{\s*(\d+)\s+(\d+)\s+(\d+)/);
    if (match) {
      colors.set(tag, [+match[1], +match[2], +match[3]].map(value => Math.min(255, value)));
    }
  }));
  return colors;
}
