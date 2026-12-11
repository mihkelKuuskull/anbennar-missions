// Loads everything the mission viewer needs from a mod folder and/or the EU4 install folder.
import { PDX, type Block, type KeyNode, type MaybeBlock, type PNode, type Value } from './parser';
import { Images } from './img/images';
import { Loc } from './localisation';
import type { AppFS } from './fs';

/** Where a file came from: the mod folder or the EU4 install */
export type Source = 'mod' | 'vanilla';
export type Progress = (message: string) => void;

export interface Mission {
  name: string;
  icon: Value | undefined;
  position: number;
  /** names of the missions that must be completed first */
  required: string[];
  trigger: Value | undefined;
  effect: Value | undefined;
  highlight: Value | undefined;
  aiWeight: Value | undefined;
  completedBy: Value | undefined;
  raw: string;
  series: Series;
}

/** tag -> null (the series always applies) or the tags it must have been formed from */
export type TagOrigins = Map<string, Set<string> | null>;

export interface Series {
  name: string;
  slot: number;
  generic: boolean;
  ai: boolean;
  hasShield: boolean;
  potential: Value | null;
  potentialOnLoad?: Value | null;
  potentialTags: string[];
  tagOrigins: TagOrigins;
  missions: Mission[];
  raw: string;
  file: MissionFile | null;
}

export interface MissionFile { name: string; path: string; src: Source; series: Series[]; error: string | null }
export interface SpriteDef { tex: string; frames: number; src: Source }
/** A scripted trigger / effect; `cache` holds its expansions per argument set */
export interface ScriptedDef { text: string; file: string; block: Block; cache?: Map<string, Block> }
export interface GameEvent { title: string; desc: string | null; file: string }

interface LayeredFile { path: string; fs: AppFS; src: Source }

export const Data = {
  mod: null as AppFS | null,
  vanilla: null as AppFS | null,
  modName: null as string | null,
  replacePaths: [] as string[],
  missionFiles: [] as MissionFile[],
  sprites: new Map<string, SpriteDef>(),        // spriteType name
  scriptedTriggers: new Map<string, ScriptedDef>(),
  scriptedEffects: new Map<string, ScriptedDef>(),
  modifiers: new Map<string, Block>(),           // event modifier name -> block
  events: new Map<string, GameEvent>(),          // event id
  areas: new Set<string>(),
  regions: new Set<string>(),
  superregions: new Set<string>(),
  provincegroups: new Set<string>(),
  continents: new Set<string>(),
  tradenodes: new Set<string>(),
  colonialRegions: new Set<string>(),
  advisorTypes: new Map<string, Block>(),        // advisor type -> its definition
  reforms: new Map<string, Block>(),             // government reform -> its definition
  reformTiers: new Map<string, number>(),        // government reform -> tier (1-based), from the governments' reform_levels
  cultureGroups: new Map<string, string>(),      // culture -> its culture group
  primaryCultures: new Map<string, string>(),    // tag -> primary culture at the game's start, from history/countries
  startFlags: new Map<string, Set<string>>(),    // tag -> flags and modifiers it has at the start ("has_country_flag=x"), from history/countries
  startGlobalFlags: new Set<string>(),           // global flags set at the start ("has_global_flag=x"), from history/countries
  missionIndex: new Map<string, Mission>(),      // mission name
  eventTargets: new Map<string, TagOrigins>(),   // global event target -> the tags that save it (and what they were)
  imageCache: new Map<string, Promise<HTMLCanvasElement | null>>(),
  loadTime: 0,
  sprite,
  texture,
  load,
  parseMissionFile,
};

const yieldUI = () => new Promise(resolve => setTimeout(resolve, 0));

function isReplaced(dir: string) {
  return Data.replacePaths.some(replacePath => dir.toLowerCase().replace(/\/$/, '') === replacePath.toLowerCase().replace(/\/$/, ''));
}

// Layered file listing: mod files override vanilla files with the same relative path.
async function layered(dir: string, ext: string) {
  const out = new Map<string, LayeredFile>();
  const add = async (fs: AppFS | null, src: Source) => {
    if (!fs) {
      return;
    }
    const files = await fs.list(dir);
    for (const filePath of files) {
      if (ext && !filePath.toLowerCase().endsWith(ext)) {
        continue;
      }
      out.set(filePath.toLowerCase(), { path: filePath, fs, src });
    }
  };
  if (!(Data.mod && isReplaced(dir))) {
    await add(Data.vanilla, 'vanilla');
  }
  await add(Data.mod, 'mod');
  return [...out.values()].sort((left, right) => left.path.toLowerCase() < right.path.toLowerCase() ? -1 : 1);
}

async function readText(fs: AppFS, path: string) {
  const bytes = await fs.readBytes(path);
  return bytes ? PDX.decode(new Uint8Array(bytes)) : '';
}

async function readModDescriptor() {
  Data.replacePaths = [];
  if (!Data.mod) {
    return;
  }
  const top = await Data.mod.list('', false);
  const desc = top.find(fileName => fileName.toLowerCase() === 'descriptor.mod') || top.find(fileName => fileName.toLowerCase().endsWith('.mod'));
  if (!desc) {
    return;
  }
  const ast = PDX.parse(await readText(Data.mod, desc));
  Data.replacePaths = PDX.getAll(ast, 'replace_path').map(String);
  const name = PDX.get(ast, 'name');
  Data.modName = typeof name === 'string' && name ? name : Data.mod.name;
}

async function loadLocalisation(progress: Progress) {
  Loc.clear();
  const jobs: { fs: AppFS; path: string; prio: number }[] = [];
  const collect = async (fs: AppFS | null, base: number) => {
    if (!fs) {
      return;
    }
    const files = (await fs.list('localisation')).filter(filePath => /l_english\.yml$/i.test(filePath));
    for (const filePath of files) {
      const replace = /\/replace\//i.test(filePath);
      jobs.push({ fs, path: filePath, prio: replace ? 0 : base });
    }
  };
  await collect(Data.mod, 1);
  await collect(Data.vanilla, 2);
  let done = 0;
  // read in parallel batches
  const BATCH_SIZE = 16;
  for (let i = 0; i < jobs.length; i += BATCH_SIZE) {
    const batch = jobs.slice(i, i + BATCH_SIZE);
    const texts = await Promise.all(batch.map(job => job.fs.readBytes(job.path).then(bytes => bytes ? new TextDecoder('utf-8').decode(bytes) : '')));
    texts.forEach((text, index) => Loc.addFile(text, batch[index].prio));
    done += batch.length;
    progress(`Localisation ${done}/${jobs.length}`);
    await yieldUI();
  }
}

async function loadSprites(progress: Progress) {
  Data.sprites.clear();
  const files = await layered('interface', '.gfx');
  const texts = await Promise.all(files.map(file => readText(file.fs, file.path)));
  // vanilla first then mod, so mod definitions win
  files.forEach((file, i) => {
    const text = texts[i];
    // fast regex scan of spriteType blocks; full parse is unnecessary
    const re = /(?:spriteType|corneredTileSpriteType|textSpriteType|frameAnimatedSpriteType)\s*=\s*\{([\s\S]*?)\n\s*\}/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
      const body = match[1];
      const nm = body.match(/\bname\s*=\s*"?([^"\s}]+)"?/);
      const tx = body.match(/\btexture[Ff]ile\s*=\s*"?([^"\n}]+?)"?\s*(?:\n|$|})/);
      if (!nm || !tx) {
        continue;
      }
      const fr = body.match(/\bnoOfFrames\s*=\s*(\d+)/i);
      const prev = Data.sprites.get(nm[1]);
      if (prev && prev.src === 'mod' && file.src === 'vanilla') {
        continue;
      }
      Data.sprites.set(nm[1], { tex: tx[1].trim().replace(/\/\//g, '/').replace(/\\/g, '/'), frames: fr ? +fr[1] : 1, src: file.src });
    }
    if (/core\.gfx$/i.test(file.path)) {
      const tc = text.match(/textcolors\s*=\s*\{([\s\S]*?)\n\s*\}/);
      if (tc) {
        const cols: Record<string, string> = {};
        const re2 = /\b([A-Za-z0-9])\s*=\s*\{\s*(\d+)\s+(\d+)\s+(\d+)\s*\}/g;
        let match: RegExpExecArray | null;
        while ((match = re2.exec(tc[1]))) {
          cols[match[1]] = `rgb(${match[2]},${match[3]},${match[4]})`;
        }
        // keep readable defaults for colours that are near-invisible on dark backgrounds
        delete cols.B; delete cols.b; delete cols.P;
        Loc.setColors(cols);
      }
    }
  });
  progress(`Sprites: ${Data.sprites.size}`);
}

// ---- global event targets ----
// A mission potential can ask for `tag = event_target:X` where X is a global event target some
// script saves. Find who saves it: the `tag` / `was_tag` in the limits around each
// save_global_event_target_as, or, after a `change_tag = Y` earlier in the same effect, Y formed
// from those tags. A save with no such condition around it (a debug event, say) tells us nothing.
function mergeOrigins(into: TagOrigins, tag: string, origins: Set<string> | null) {
  if (into.get(tag) === null) {
    return;
  }
  if (!origins) {
    into.set(tag, null);
    return;
  }
  const set = into.get(tag) || new Set();
  origins.forEach(origin => set.add(origin));
  into.set(tag, set);
}

function noteTargetSaves(text: string, path: string) {
  if (!text.includes('save_global_event_target_as')) {
    return;
  }
  let ast: Block;
  try { ast = PDX.parse(text); } catch (error) { console.warn('parse', path, error); return; }
  // the tag / was_tag a limit asks for, inside AND and OR but not NOT / NOR
  const limitTags = (block: Block, out: Set<string>) => {
    for (const node of block) {
      if ((node.key === 'tag' || node.key === 'was_tag') && typeof node.value === 'string') {
        out.add(node.value);
      }
      else if ((node.key === 'OR' || node.key === 'AND') && Array.isArray(node.value)) {
        limitTags(node.value, out);
      }
    }
  };
  const walk = (block: Block, stack: { block: Block; index: number }[]) => {
    block.forEach((node, index) => {
      const path = [...stack, { block, index }];
      if (node.key === 'save_global_event_target_as' && typeof node.value === 'string') {
        const tags = new Set<string>();
        let changedTo: string | null = null;
        for (const { block: around, index: at } of [...path].reverse()) {
          for (const sibling of around) {
            if (sibling.key === 'limit' && Array.isArray(sibling.value)) {
              limitTags(sibling.value, tags);
            }
          }
          if (changedTo == null) {
            const change = around.slice(0, at).reverse().find(sibling => sibling.key === 'change_tag' && typeof sibling.value === 'string');
            changedTo = change ? change.value as string : null;
          }
        }
        if (!tags.size && !changedTo) {
          return;
        }
        const out = Data.eventTargets.get(node.value) ?? Data.eventTargets.set(node.value, new Map()).get(node.value)!;
        if (changedTo) {
          mergeOrigins(out, changedTo, tags.size ? tags : null);
        }
        else {
          tags.forEach(tag => mergeOrigins(out, tag, null));
        }
      }
      else if (Array.isArray(node.value)) {
        walk(node.value, path);
      }
    });
  };
  walk(ast, []);
}

// Store raw text of each top-level definition so scripted effects can be re-parsed with arguments
async function loadScripted(dir: string, target: Map<string, ScriptedDef>) {
  target.clear();
  for (const file of await layered(dir, '.txt')) {
    const text = await readText(file.fs, file.path);
    noteTargetSaves(text, file.path);
    let ast;
    try { ast = PDX.parse(text); } catch (error) { console.warn('parse', file.path, error); continue; }
    for (const node of ast) {
      if (Array.isArray(node.value)) {
        target.set(node.key, { text: text.slice(node.start, node.end), file: file.path, block: node.value });
      }
    }
  }
}

async function loadModifiers() {
  Data.modifiers.clear();
  for (const dir of ['common/event_modifiers', 'common/province_triggered_modifiers', 'common/triggered_modifiers']) {
    for (const file of await layered(dir, '.txt')) {
      const text = await readText(file.fs, file.path);
      noteTargetSaves(text, file.path);
      const ast = PDX.parse(text);
      for (const node of ast) {
        if (Array.isArray(node.value)) {
          Data.modifiers.set(node.key, node.value);
        }
      }
    }
  }
}

async function loadMapKeys() {
  const keysOf = async (path: string, set: Set<string>) => {
    set.clear();
    for (const fs of [Data.vanilla, Data.mod]) {
      if (!fs) {
        continue;
      }
      const text = await readText(fs, path).catch(() => '');
      if (!text) {
        continue;
      }
      // mod map files replace vanilla ones
      if (fs === Data.mod) {
        set.clear();
      }
      for (const node of PDX.parse(text)) {
        if (node.op) {
          set.add(node.key);
        }
      }
    }
  };
  await keysOf('map/area.txt', Data.areas);
  await keysOf('map/region.txt', Data.regions);
  await keysOf('map/superregion.txt', Data.superregions);
  await keysOf('map/provincegroup.txt', Data.provincegroups);
  await keysOf('map/continent.txt', Data.continents);
  Data.tradenodes.clear();
  for (const file of await layered('common/tradenodes', '.txt')) {
    for (const node of PDX.parse(await readText(file.fs, file.path))) {
      if (node.op) {
        Data.tradenodes.add(node.key);
      }
    }
  }
  Data.advisorTypes.clear();
  for (const file of await layered('common/advisortypes', '.txt')) {
    for (const node of PDX.parse(await readText(file.fs, file.path))) {
      if (node.op && Array.isArray(node.value)) {
        Data.advisorTypes.set(node.key, node.value);
      }
    }
  }
  Data.reforms.clear();
  for (const file of await layered('common/government_reforms', '.txt')) {
    for (const node of PDX.parse(await readText(file.fs, file.path))) {
      if (node.op && Array.isArray(node.value)) {
        Data.reforms.set(node.key, node.value);
      }
    }
  }
  Data.reformTiers.clear();
  for (const file of await layered('common/governments', '.txt')) {
    for (const gov of PDX.parse(await readText(file.fs, file.path))) {
      const levels = Array.isArray(gov.value) ? PDX.get(gov.value, 'reform_levels') : undefined;
      if (!Array.isArray(levels)) {
        continue;
      }
      levels.filter(levelNode => Array.isArray(levelNode.value)).forEach((level, i) => {
        const reforms = PDX.get(level.value, 'reforms');
        if (Array.isArray(reforms)) {
          for (const reform of reforms) {
            if (!Data.reformTiers.has(reform.key)) {
              Data.reformTiers.set(reform.key, i + 1);
            }
          }
        }
      });
    }
  }
  Data.colonialRegions.clear();
  for (const file of await layered('common/colonial_regions', '.txt')) {
    for (const node of PDX.parse(await readText(file.fs, file.path))) {
      if (node.op) {
        Data.colonialRegions.add(node.key);
      }
    }
  }
}

// history effects that set or clear a flag, and the condition that then holds ("has_country_flag=x")
const FLAG_SETTERS: Record<string, string> = { set_country_flag: 'has_country_flag', set_global_flag: 'has_global_flag', set_ruler_flag: 'has_ruler_flag' };
const FLAG_CLEARERS: Record<string, string> = { clr_country_flag: 'has_country_flag', clr_ruler_flag: 'has_ruler_flag' };

// Keys inside a culture group that are not cultures
const GROUP_KEYS = new Set(['graphical_culture', 'second_graphical_culture', 'male_names', 'female_names', 'dynasty_names']);
// The game's start date: history entries dated up to it already apply
const START_DATE = [1444, 11, 11];
const DATE_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const isBeforeStart = (key: string) => {
  const match = key.match(DATE_RE);
  if (!match) {
    return false;
  }
  const date = [+match[1], +match[2], +match[3]];
  const diff = date.findIndex((part, i) => part !== START_DATE[i]);
  return diff < 0 || date[diff] < START_DATE[diff];
};

async function loadCultures(progress: Progress) {
  Data.cultureGroups.clear();
  for (const file of await layered('common/cultures', '.txt')) {
    for (const group of PDX.parse(await readText(file.fs, file.path))) {
      if (!Array.isArray(group.value)) {
        continue;
      }
      for (const culture of group.value) {
        if (Array.isArray(culture.value) && !GROUP_KEYS.has(culture.key)) {
          Data.cultureGroups.set(culture.key, group.key);
        }
      }
    }
  }
  Data.primaryCultures.clear();
  Data.startFlags.clear();
  Data.startGlobalFlags.clear();
  const files = await layered('history/countries', '.txt');
  const BATCH_SIZE = 32;
  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const batch = files.slice(i, i + BATCH_SIZE);
    const texts = await Promise.all(batch.map(file => readText(file.fs, file.path)));
    texts.forEach((text, index) => {
      const tag = batch[index].path.split('/').pop()!.slice(0, 3).toUpperCase();
      let ast;
      try { ast = PDX.parse(text); } catch (error) { console.warn('parse', batch[index].path, error); return; }
      // the start value, then any dated change up to the start date, in file order
      let culture = PDX.get(ast, 'primary_culture');
      const flags = new Set<string>();
      const readFlags = (block: Block) => {
        for (const node of block) {
          if (typeof node.value === 'string' && FLAG_SETTERS[node.key]) {
            const literal = FLAG_SETTERS[node.key] + '=' + node.value;
            const global = node.key === 'set_global_flag';
            (global ? Data.startGlobalFlags : flags).add(literal);
          }
          else if (typeof node.value === 'string' && FLAG_CLEARERS[node.key]) {
            flags.delete(FLAG_CLEARERS[node.key] + '=' + node.value);
          }
          else if (node.key === 'add_country_modifier' && Array.isArray(node.value)) {
            const name = PDX.get(node.value, 'name');
            if (typeof name === 'string') {
              flags.add('has_country_modifier=' + name);
            }
          }
        }
      };
      readFlags(ast);
      for (const node of ast) {
        if (Array.isArray(node.value) && isBeforeStart(node.key)) {
          culture = PDX.get(node.value, 'primary_culture') ?? culture;
          readFlags(node.value);
        }
      }
      if (typeof culture === 'string') {
        Data.primaryCultures.set(tag, culture);
      }
      if (flags.size) {
        Data.startFlags.set(tag, flags);
      }
    });
    progress(`Country history ${Math.min(i + BATCH_SIZE, files.length)}/${files.length}`);
    await yieldUI();
  }
}

async function loadEvents(progress: Progress) {
  Data.events.clear();
  const files = await layered('events', '.txt');
  let done = 0;
  const BATCH_SIZE = 24;
  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const batch = files.slice(i, i + BATCH_SIZE);
    const texts = await Promise.all(batch.map(file => readText(file.fs, file.path)));
    texts.forEach((text, index) => {
      noteTargetSaves(text, batch[index].path);
      // light scan: id = X ... title = Y (title normally follows id within a few lines)
      const re = /\bid\s*=\s*"?([\w.-]+)"?/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(text))) {
        const after = text.slice(match.index, match.index + 600);
        const tt = after.match(/\btitle\s*=\s*"?([\w.-]+)"?/);
        const dd = after.match(/\bdesc\s*=\s*"?([\w.-]+)"?/);
        if (tt && !Data.events.has(match[1])) {
          Data.events.set(match[1], { title: tt[1], desc: dd ? dd[1] : null, file: batch[index].path });
        }
      }
    });
    done += batch.length;
    progress(`Events ${done}/${files.length}`);
    await yieldUI();
  }
}

// ---- missions ----
function parseMissionFile(text: string) {
  const ast = PDX.parse(text);
  const series: Series[] = [];
  for (const node of ast) {
    if (!Array.isArray(node.value)) {
      continue;
    }
    const seriesItem: Series = {
      name: node.key,
      slot: 1,
      generic: false,
      ai: true,
      hasShield: false,
      potential: null,
      potentialTags: [],
      tagOrigins: new Map(),
      missions: [],
      raw: text.slice(node.start, node.end),
      file: null,
    };
    let lastPos = 0;
    for (const child of node.value) {
      if (child.key === 'slot') {
        seriesItem.slot = parseInt(String(child.value)) || 1;
      }
      else if (child.key === 'generic') {
        seriesItem.generic = child.value === 'yes';
      }
      else if (child.key === 'ai') {
        seriesItem.ai = child.value !== 'no';
      }
      else if (child.key === 'has_country_shield') {
        seriesItem.hasShield = child.value === 'yes';
      }
      else if (child.key === 'potential') {
        seriesItem.potential = child.value;
      }
      else if (child.key === 'potential_on_load') {
        seriesItem.potentialOnLoad = child.value;
      }
      else if (Array.isArray(child.value)) {
        const mission: Mission = {
          name: child.key,
          icon: PDX.get(child.value, 'icon'),
          position: 0,
          required: [],
          trigger: PDX.get(child.value, 'trigger'),
          effect: PDX.get(child.value, 'effect'),
          highlight: PDX.get(child.value, 'provinces_to_highlight'),
          aiWeight: PDX.get(child.value, 'ai_weight'),
          completedBy: PDX.get(child.value, 'completed_by'),
          raw: text.slice(child.start, child.end),
          series: seriesItem,
        };
        const pos = PDX.get(child.value, 'position');
        mission.position = pos != null && /^\d+$/.test(String(pos)) ? parseInt(String(pos)) : lastPos + 1;
        lastPos = mission.position;
        const req = PDX.get(child.value, 'required_missions');
        if (Array.isArray(req)) {
          mission.required = PDX.bareValues(req);
        }
        seriesItem.missions.push(mission);
      }
    }
    seriesItem.tagOrigins = extractTagOrigins(seriesItem.potential);
    seriesItem.potentialTags = [...seriesItem.tagOrigins.keys()];
    series.push(seriesItem);
  }
  return series;
}

// Which countries a potential lets in: tag -> null (always) or a Set of origin tags.
// `tag = F78` next to `was_tag = U13` in the same AND (or the potential's own top level)
// means "F78, but only if it was U13", i.e. a branch a formed nation keeps from its origin.
// Elsewhere tag / was_tag / is_or_was_tag count as plain tags. Negated blocks are skipped.
type StrNode = KeyNode & { value: string };
function extractTagOrigins(block: MaybeBlock) {
  const out: TagOrigins = new Map();
  // `tag = event_target:X` means whoever saves X (see noteTargetSaves); kept as is when nobody does
  const resolve = (tag: string): TagOrigins => (tag.startsWith('event_target:') && Data.eventTargets.get(tag.slice(13))) || new Map([[tag, null]]);
  const always = (tag: string) => resolve(tag).forEach((origins, each) => mergeOrigins(out, each, origins));
  const fromOrigin = (tag: string, origins: string[]) => resolve(tag).forEach((_, each) => mergeOrigins(out, each, new Set(origins)));
  const str = (node: PNode): node is StrNode => typeof node.value === 'string';
  function walk(block: Block, isAnd: boolean) {
    const tags = isAnd ? block.filter((node): node is StrNode => node.key === 'tag' && str(node)).map(node => node.value) : [];
    // was_tag = X directly, or OR = { was_tag = X was_tag = Y } holding nothing else
    const origins: string[] = [];
    if (tags.length) {
      for (const node of block) {
        if (node.key === 'was_tag' && str(node)) {
          origins.push(node.value);
        }
        else if (node.key === 'OR' && Array.isArray(node.value) && node.value.length && node.value.every(child => child.key === 'was_tag' && str(child))) {
          origins.push(...node.value.map(child => child.value as string));
        }
      }
    }
    for (const node of block) {
      if (str(node) && (node.key === 'tag' || node.key === 'was_tag' || node.key === 'is_or_was_tag')) {
        if (origins.length && node.key === 'tag') {
          fromOrigin(node.value, origins);
        }
        else if (!(origins.length && node.key === 'was_tag')) {
          always(node.value);
        }
      } else if (Array.isArray(node.value) && node.key !== 'NOT' && node.key !== 'NOR') {
        // already read as origins
        if (origins.length && node.key === 'OR' && node.value.every(child => child.key === 'was_tag')) {
          continue;
        }
        walk(node.value, node.key === 'AND');
      }
    }
  }
  if (Array.isArray(block)) {
    walk(block, true);
  }
  return out;
}

// The other places that save global event targets, which nothing else reads
async function loadTargetSaves() {
  for (const dir of ['decisions', 'common/on_actions']) {
    for (const file of await layered(dir, '.txt')) {
      noteTargetSaves(await readText(file.fs, file.path), file.path);
    }
  }
}

// Read the potentials again now that the event targets are known
function resolveTargetTags() {
  for (const file of Data.missionFiles) {
    for (const seriesItem of file.series) {
      seriesItem.tagOrigins = extractTagOrigins(seriesItem.potential);
      seriesItem.potentialTags = [...seriesItem.tagOrigins.keys()];
    }
  }
}

async function loadMissions(progress: Progress) {
  Data.missionFiles = [];
  Data.missionIndex.clear();
  const files = await layered('missions', '.txt');
  let done = 0;
  for (const file of files) {
    const text = await readText(file.fs, file.path);
    noteTargetSaves(text, file.path);
    let series: Series[] = [];
    let error: string | null = null;
    try { series = parseMissionFile(text); } catch (err) { error = String(err); }
    const mf: MissionFile = { name: file.path.replace(/^missions\//i, '').replace(/\.txt$/i, ''), path: file.path, src: file.src, series, error };
    Data.missionFiles.push(mf);
    for (const seriesItem of series) {
      seriesItem.file = mf;
      for (const mission of seriesItem.missions) {
        if (!Data.missionIndex.has(mission.name)) {
          Data.missionIndex.set(mission.name, mission);
        }
      }
    }
    if (++done % 20 === 0) {
      progress(`Missions ${done}/${files.length}`);
      await yieldUI();
    }
  }
}

// ---- images ----
async function resolveTexture(tex: string) {
  for (const fs of [Data.mod, Data.vanilla]) {
    if (!fs) {
      continue;
    }
    const tryPaths = [tex];
    const base = tex.replace(/\.[^./]+$/, '');
    for (const ext of ['.dds', '.tga', '.png']) {
      if (!tex.toLowerCase().endsWith(ext)) {
        tryPaths.push(base + ext);
      }
    }
    for (const path of tryPaths) {
      const bytes = await fs.readBytes(path).catch(() => null);
      if (bytes) {
        return { buf: bytes, path: path };
      }
    }
  }
  return null;
}

// Returns a canvas for a sprite name (optionally a frame index), or null
function sprite(name: string, frameIndex = 0) {
  const key = name + '#' + frameIndex;
  const hit = Data.imageCache.get(key);
  if (hit) {
    return hit;
  }
  const promise = (async () => {
    const sp = Data.sprites.get(name);
    if (!sp) {
      return null;
    }
    const full = await texture(sp.tex);
    if (!full) {
      return null;
    }
    return Images.frame(full, frameIndex, sp.frames);
  })();
  Data.imageCache.set(key, promise);
  return promise;
}

/** A canvas for a texture path (any of .dds / .tga / .png), or null */
function texture(tex: string) {
  const key = 'tex:' + tex.toLowerCase();
  const hit = Data.imageCache.get(key);
  if (hit) {
    return hit;
  }
  const promise = (async () => {
    const resolved = await resolveTexture(tex);
    if (!resolved) {
      return null;
    }
    try { return await Images.decode(resolved.buf, resolved.path); } catch (error) { console.warn('image', tex, error); return null; }
  })();
  Data.imageCache.set(key, promise);
  return promise;
}

async function load(modFS: AppFS | null, vanillaFS: AppFS | null, progress: Progress = () => {}) {
  Data.mod = modFS; Data.vanilla = vanillaFS;
  Data.imageCache.clear();
  Data.eventTargets.clear();
  const t0 = performance.now();
  progress('Reading mod descriptor');
  await readModDescriptor();
  progress('Missions');
  await loadMissions(progress);
  progress('Interface sprites');
  await loadSprites(progress);
  progress('Scripted triggers');
  await loadScripted('common/scripted_triggers', Data.scriptedTriggers);
  progress('Scripted effects');
  await loadScripted('common/scripted_effects', Data.scriptedEffects);
  progress('Modifiers');
  await loadModifiers();
  progress('Map data');
  await loadMapKeys();
  progress('Cultures');
  await loadCultures(progress);
  await loadLocalisation(progress);
  await loadEvents(progress);
  progress('Event targets');
  await loadTargetSaves();
  resolveTargetTags();
  Data.loadTime = Math.round(performance.now() - t0);
  progress(`Loaded in ${(Data.loadTime / 1000).toFixed(1)}s`);
}
