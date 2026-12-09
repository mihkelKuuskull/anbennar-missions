// Loads everything the mission viewer needs from a mod folder and/or the EU4 install folder.
import { PDX, type Block, type KeyNode, type MaybeBlock, type PNode, type Value } from './parser';
import { Images } from './images';
import { Loc } from './loc';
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
  mod: null as AppFS | null, vanilla: null as AppFS | null,
  modName: null as string | null,
  replacePaths: [] as string[],
  missionFiles: [] as MissionFile[],
  sprites: new Map<string, SpriteDef>(),        // spriteType name
  scriptedTriggers: new Map<string, ScriptedDef>(),
  scriptedEffects: new Map<string, ScriptedDef>(),
  modifiers: new Map<string, Block>(),           // event modifier name -> block
  events: new Map<string, GameEvent>(),          // event id
  areas: new Set<string>(), regions: new Set<string>(), superregions: new Set<string>(), provincegroups: new Set<string>(),
  continents: new Set<string>(), tradenodes: new Set<string>(), colonialRegions: new Set<string>(),
  advisorTypes: new Map<string, Block>(),        // advisor type -> its definition
  reforms: new Map<string, Block>(),             // government reform -> its definition
  reformTiers: new Map<string, number>(),        // government reform -> tier (1-based), from the governments' reform_levels
  missionIndex: new Map<string, Mission>(),      // mission name
  imageCache: new Map<string, Promise<HTMLCanvasElement | null>>(),
  loadTime: 0,
  sprite, texture, load, parseMissionFile,
};

const yieldUI = () => new Promise(r => setTimeout(r, 0));

function isReplaced(dir: string) {
  return Data.replacePaths.some(p => dir.toLowerCase().replace(/\/$/, '') === p.toLowerCase().replace(/\/$/, ''));
}

// Layered file listing: mod files override vanilla files with the same relative path.
async function layered(dir: string, ext: string): Promise<LayeredFile[]> {
  const out = new Map<string, LayeredFile>();
  const add = async (fs: AppFS | null, src: Source) => {
    if (!fs) {
      return;
    }
    const files = await fs.list(dir);
    for (const p of files) {
      if (ext && !p.toLowerCase().endsWith(ext)) {
        continue;
      }
      out.set(p.toLowerCase(), { path: p, fs, src });
    }
  };
  if (!(Data.mod && isReplaced(dir))) {
    await add(Data.vanilla, 'vanilla');
  }
  await add(Data.mod, 'mod');
  return [...out.values()].sort((a, b) => a.path.toLowerCase() < b.path.toLowerCase() ? -1 : 1);
}

async function readText(fs: AppFS, path: string): Promise<string> {
  const b = await fs.readBytes(path);
  return b ? PDX.decode(new Uint8Array(b)) : '';
}

async function readModDescriptor() {
  Data.replacePaths = [];
  if (!Data.mod) {
    return;
  }
  const top = await Data.mod.list('', false);
  const desc = top.find(p => p.toLowerCase() === 'descriptor.mod') || top.find(p => p.toLowerCase().endsWith('.mod'));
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
    const files = (await fs.list('localisation')).filter(p => /l_english\.yml$/i.test(p));
    for (const p of files) {
      const replace = /\/replace\//i.test(p);
      jobs.push({ fs, path: p, prio: replace ? 0 : base });
    }
  };
  await collect(Data.mod, 1);
  await collect(Data.vanilla, 2);
  let done = 0;
  // read in parallel batches
  const B = 16;
  for (let i = 0; i < jobs.length; i += B) {
    const batch = jobs.slice(i, i + B);
    const texts = await Promise.all(batch.map(j => j.fs.readBytes(j.path).then(b => b ? new TextDecoder('utf-8').decode(b) : '')));
    texts.forEach((t, k) => Loc.addFile(t, batch[k].prio));
    done += batch.length;
    progress(`Localisation ${done}/${jobs.length}`);
    await yieldUI();
  }
}

async function loadSprites(progress: Progress) {
  Data.sprites.clear();
  const files = await layered('interface', '.gfx');
  const texts = await Promise.all(files.map(f => readText(f.fs, f.path)));
  // vanilla first then mod, so mod definitions win
  files.forEach((f, i) => {
    const t = texts[i];
    // fast regex scan of spriteType blocks; full parse is unnecessary
    const re = /(?:spriteType|corneredTileSpriteType|textSpriteType|frameAnimatedSpriteType)\s*=\s*\{([\s\S]*?)\n\s*\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const body = m[1];
      const nm = body.match(/\bname\s*=\s*"?([^"\s}]+)"?/);
      const tx = body.match(/\btexture[Ff]ile\s*=\s*"?([^"\n}]+?)"?\s*(?:\n|$|})/);
      if (!nm || !tx) {
        continue;
      }
      const fr = body.match(/\bnoOfFrames\s*=\s*(\d+)/i);
      const prev = Data.sprites.get(nm[1]);
      if (prev && prev.src === 'mod' && f.src === 'vanilla') {
        continue;
      }
      Data.sprites.set(nm[1], { tex: tx[1].trim().replace(/\/\//g, '/').replace(/\\/g, '/'), frames: fr ? +fr[1] : 1, src: f.src });
    }
    if (/core\.gfx$/i.test(f.path)) {
      const tc = t.match(/textcolors\s*=\s*\{([\s\S]*?)\n\s*\}/);
      if (tc) {
        const cols: Record<string, string> = {};
        const re2 = /\b([A-Za-z0-9])\s*=\s*\{\s*(\d+)\s+(\d+)\s+(\d+)\s*\}/g;
        let c: RegExpExecArray | null;
        while ((c = re2.exec(tc[1]))) {
          cols[c[1]] = `rgb(${c[2]},${c[3]},${c[4]})`;
        }
        // keep readable defaults for colours that are near-invisible on dark backgrounds
        delete cols.B; delete cols.b; delete cols.P;
        Loc.setColors(cols);
      }
    }
  });
  progress(`Sprites: ${Data.sprites.size}`);
}

// Store raw text of each top-level definition so scripted effects can be re-parsed with arguments
async function loadScripted(dir: string, target: Map<string, ScriptedDef>) {
  target.clear();
  for (const f of await layered(dir, '.txt')) {
    const text = await readText(f.fs, f.path);
    let ast;
    try { ast = PDX.parse(text); } catch (e) { console.warn('parse', f.path, e); continue; }
    for (const n of ast) {
      if (Array.isArray(n.v)) {
        target.set(n.k, { text: text.slice(n.s, n.e), file: f.path, block: n.v });
      }
    }
  }
}

async function loadModifiers() {
  Data.modifiers.clear();
  for (const dir of ['common/event_modifiers', 'common/province_triggered_modifiers', 'common/triggered_modifiers']) {
    for (const f of await layered(dir, '.txt')) {
      const ast = PDX.parse(await readText(f.fs, f.path));
      for (const n of ast) {
        if (Array.isArray(n.v)) {
          Data.modifiers.set(n.k, n.v);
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
      const t = await readText(fs, path).catch(() => '');
      if (!t) {
        continue;
      }
      // mod map files replace vanilla ones
      if (fs === Data.mod) {
        set.clear();
      }
      for (const n of PDX.parse(t)) {
        if (n.op) {
          set.add(n.k);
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
  for (const f of await layered('common/tradenodes', '.txt')) {
    for (const n of PDX.parse(await readText(f.fs, f.path))) {
      if (n.op) {
        Data.tradenodes.add(n.k);
      }
    }
  }
  Data.advisorTypes.clear();
  for (const f of await layered('common/advisortypes', '.txt')) {
    for (const n of PDX.parse(await readText(f.fs, f.path))) {
      if (n.op && Array.isArray(n.v)) {
        Data.advisorTypes.set(n.k, n.v);
      }
    }
  }
  Data.reforms.clear();
  for (const f of await layered('common/government_reforms', '.txt')) {
    for (const n of PDX.parse(await readText(f.fs, f.path))) {
      if (n.op && Array.isArray(n.v)) {
        Data.reforms.set(n.k, n.v);
      }
    }
  }
  Data.reformTiers.clear();
  for (const f of await layered('common/governments', '.txt')) {
    for (const gov of PDX.parse(await readText(f.fs, f.path))) {
      const levels = Array.isArray(gov.v) ? PDX.get(gov.v, 'reform_levels') : undefined;
      if (!Array.isArray(levels)) {
        continue;
      }
      levels.filter(l => Array.isArray(l.v)).forEach((level, i) => {
        const reforms = PDX.get(level.v, 'reforms');
        if (Array.isArray(reforms)) {
          for (const r of reforms) {
            if (!Data.reformTiers.has(r.k)) {
              Data.reformTiers.set(r.k, i + 1);
            }
          }
        }
      });
    }
  }
  Data.colonialRegions.clear();
  for (const f of await layered('common/colonial_regions', '.txt')) {
    for (const n of PDX.parse(await readText(f.fs, f.path))) {
      if (n.op) {
        Data.colonialRegions.add(n.k);
      }
    }
  }
}

async function loadEvents(progress: Progress) {
  Data.events.clear();
  const files = await layered('events', '.txt');
  let done = 0;
  const B = 24;
  for (let i = 0; i < files.length; i += B) {
    const batch = files.slice(i, i + B);
    const texts = await Promise.all(batch.map(f => readText(f.fs, f.path)));
    texts.forEach((t, k) => {
      // light scan: id = X ... title = Y (title normally follows id within a few lines)
      const re = /\bid\s*=\s*"?([\w.-]+)"?/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(t))) {
        const after = t.slice(m.index, m.index + 600);
        const tt = after.match(/\btitle\s*=\s*"?([\w.-]+)"?/);
        const dd = after.match(/\bdesc\s*=\s*"?([\w.-]+)"?/);
        if (tt && !Data.events.has(m[1])) {
          Data.events.set(m[1], { title: tt[1], desc: dd ? dd[1] : null, file: batch[k].path });
        }
      }
    });
    done += batch.length;
    progress(`Events ${done}/${files.length}`);
    await yieldUI();
  }
}

// ---- missions ----
function parseMissionFile(text: string): Series[] {
  const ast = PDX.parse(text);
  const series: Series[] = [];
  for (const n of ast) {
    if (!Array.isArray(n.v)) {
      continue;
    }
    const s: Series = {
      name: n.k, slot: 1, generic: false, ai: true, hasShield: false,
      potential: null, potentialTags: [], tagOrigins: new Map(), missions: [], raw: text.slice(n.s, n.e), file: null,
    };
    let lastPos = 0;
    for (const c of n.v) {
      if (c.k === 'slot') {
        s.slot = parseInt(String(c.v)) || 1;
      }
      else if (c.k === 'generic') {
        s.generic = c.v === 'yes';
      }
      else if (c.k === 'ai') {
        s.ai = c.v !== 'no';
      }
      else if (c.k === 'has_country_shield') {
        s.hasShield = c.v === 'yes';
      }
      else if (c.k === 'potential') {
        s.potential = c.v;
      }
      else if (c.k === 'potential_on_load') {
        s.potentialOnLoad = c.v;
      }
      else if (Array.isArray(c.v)) {
        const m: Mission = {
          name: c.k, icon: PDX.get(c.v, 'icon'), position: 0,
          required: [], trigger: PDX.get(c.v, 'trigger'), effect: PDX.get(c.v, 'effect'),
          highlight: PDX.get(c.v, 'provinces_to_highlight'), aiWeight: PDX.get(c.v, 'ai_weight'),
          completedBy: PDX.get(c.v, 'completed_by'),
          raw: text.slice(c.s, c.e), series: s,
        };
        const pos = PDX.get(c.v, 'position');
        m.position = pos != null && /^\d+$/.test(String(pos)) ? parseInt(String(pos)) : lastPos + 1;
        lastPos = m.position;
        const req = PDX.get(c.v, 'required_missions');
        if (Array.isArray(req)) {
          m.required = PDX.bareValues(req);
        }
        s.missions.push(m);
      }
    }
    s.tagOrigins = extractTagOrigins(s.potential);
    s.potentialTags = [...s.tagOrigins.keys()];
    series.push(s);
  }
  return series;
}

// Which countries a potential lets in: tag -> null (always) or a Set of origin tags.
// `tag = F78` next to `was_tag = U13` in the same AND (or the potential's own top level)
// means "F78, but only if it was U13", i.e. a branch a formed nation keeps from its origin.
// Elsewhere tag / was_tag / is_or_was_tag count as plain tags. Negated blocks are skipped.
type StrNode = KeyNode & { v: string };
function extractTagOrigins(block: MaybeBlock): TagOrigins {
  const out: TagOrigins = new Map();
  const always = (t: string) => out.set(t, null);
  const fromOrigin = (t: string, origins: string[]) => {
    if (out.has(t) && out.get(t) === null) {
      return;
    }
    const set = out.get(t) || new Set();
    for (const o of origins) {
      set.add(o);
    }
    out.set(t, set);
  };
  const str = (n: PNode): n is StrNode => typeof n.v === 'string';
  function walk(b: Block, isAnd: boolean) {
    const tags = isAnd ? b.filter((n): n is StrNode => n.k === 'tag' && str(n)).map(n => n.v) : [];
    // was_tag = X directly, or OR = { was_tag = X was_tag = Y } holding nothing else
    const origins: string[] = [];
    if (tags.length) {
      for (const n of b) {
        if (n.k === 'was_tag' && str(n)) {
          origins.push(n.v);
        }
        else if (n.k === 'OR' && Array.isArray(n.v) && n.v.length && n.v.every(c => c.k === 'was_tag' && str(c))) {
          origins.push(...n.v.map(c => c.v as string));
        }
      }
    }
    for (const n of b) {
      if (str(n) && (n.k === 'tag' || n.k === 'was_tag' || n.k === 'is_or_was_tag')) {
        if (origins.length && n.k === 'tag') {
          fromOrigin(n.v, origins);
        }
        else if (!(origins.length && n.k === 'was_tag')) {
          always(n.v);
        }
      } else if (Array.isArray(n.v) && n.k !== 'NOT' && n.k !== 'NOR') {
        // already read as origins
        if (origins.length && n.k === 'OR' && n.v.every(c => c.k === 'was_tag')) {
          continue;
        }
        walk(n.v, n.k === 'AND');
      }
    }
  }
  if (Array.isArray(block)) {
    walk(block, true);
  }
  return out;
}

async function loadMissions(progress: Progress) {
  Data.missionFiles = [];
  Data.missionIndex.clear();
  const files = await layered('missions', '.txt');
  let done = 0;
  for (const f of files) {
    const text = await readText(f.fs, f.path);
    let series: Series[] = [];
    let error: string | null = null;
    try { series = parseMissionFile(text); } catch (e) { error = String(e); }
    const mf: MissionFile = { name: f.path.replace(/^missions\//i, '').replace(/\.txt$/i, ''), path: f.path, src: f.src, series, error };
    Data.missionFiles.push(mf);
    for (const s of series) {
      s.file = mf;
      for (const m of s.missions) {
        if (!Data.missionIndex.has(m.name)) {
          Data.missionIndex.set(m.name, m);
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
async function resolveTexture(tex: string): Promise<{ buf: ArrayBuffer; path: string } | null> {
  for (const fs of [Data.mod, Data.vanilla]) {
    if (!fs) {
      continue;
    }
    const tryPaths = [tex];
    const base = tex.replace(/\.[^./]+$/, '');
    for (const e of ['.dds', '.tga', '.png']) {
      if (!tex.toLowerCase().endsWith(e)) {
        tryPaths.push(base + e);
      }
    }
    for (const p of tryPaths) {
      const b = await fs.readBytes(p).catch(() => null);
      if (b) {
        return { buf: b, path: p };
      }
    }
  }
  return null;
}

// Returns a canvas for a sprite name (optionally a frame index), or null
function sprite(name: string, frameIndex = 0): Promise<HTMLCanvasElement | null> {
  const key = name + '#' + frameIndex;
  const hit = Data.imageCache.get(key);
  if (hit) {
    return hit;
  }
  const p = (async () => {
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
  Data.imageCache.set(key, p);
  return p;
}
/** A canvas for a texture path (any of .dds / .tga / .png), or null */
function texture(tex: string): Promise<HTMLCanvasElement | null> {
  const key = 'tex:' + tex.toLowerCase();
  const hit = Data.imageCache.get(key);
  if (hit) {
    return hit;
  }
  const p = (async () => {
    const r = await resolveTexture(tex);
    if (!r) {
      return null;
    }
    try { return await Images.decode(r.buf, r.path); } catch (e) { console.warn('image', tex, e); return null; }
  })();
  Data.imageCache.set(key, p);
  return p;
}

async function load(modFS: AppFS | null, vanillaFS: AppFS | null, progress: Progress = () => {}) {
  Data.mod = modFS; Data.vanilla = vanillaFS;
  Data.imageCache.clear();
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
  await loadLocalisation(progress);
  await loadEvents(progress);
  Data.loadTime = Math.round(performance.now() - t0);
  progress(`Loaded in ${(Data.loadTime / 1000).toFixed(1)}s`);
}
