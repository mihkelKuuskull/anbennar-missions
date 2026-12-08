// Loads everything the mission viewer needs from a mod folder and/or the EU4 install folder.
import { PDX } from './parser.js';
import { Images } from './images.js';
import { Loc } from './loc.js';

export const Data = {
  mod: null, vanilla: null,
  replacePaths: [],
  missionFiles: [],          // { name, path, src, text, series: [...] }
  sprites: new Map(),        // spriteType name -> { tex, frames, src }
  scriptedTriggers: new Map(), // name -> { text }
  scriptedEffects: new Map(),
  modifiers: new Map(),      // event modifier name -> block
  events: new Map(),         // event id -> { title, desc, file }
  areas: new Set(), regions: new Set(), superregions: new Set(), provincegroups: new Set(),
  continents: new Set(), tradenodes: new Set(), colonialRegions: new Set(),
  missionIndex: new Map(),   // mission name -> { mission, series, file }
  imageCache: new Map(),
};

(() => {
  const yieldUI = () => new Promise(r => setTimeout(r, 0));

  function isReplaced(dir) {
    return Data.replacePaths.some(p => dir.toLowerCase().replace(/\/$/, '') === p.toLowerCase().replace(/\/$/, ''));
  }

  // Layered file listing: mod files override vanilla files with the same relative path.
  async function layered(dir, ext) {
    const out = new Map();
    const add = async (fs, src) => {
      if (!fs) return;
      const files = await fs.list(dir);
      for (const p of files) {
        if (ext && !p.toLowerCase().endsWith(ext)) continue;
        out.set(p.toLowerCase(), { path: p, fs, src });
      }
    };
    if (!(Data.mod && isReplaced(dir))) await add(Data.vanilla, 'vanilla');
    await add(Data.mod, 'mod');
    return [...out.values()].sort((a, b) => a.path.toLowerCase() < b.path.toLowerCase() ? -1 : 1);
  }

  async function readText(fs, path) {
    const b = await fs.readBytes(path);
    return b ? PDX.decode(new Uint8Array(b)) : '';
  }

  async function readModDescriptor() {
    Data.replacePaths = [];
    if (!Data.mod) return;
    const top = await Data.mod.list('', false);
    const desc = top.find(p => p.toLowerCase() === 'descriptor.mod') || top.find(p => p.toLowerCase().endsWith('.mod'));
    if (!desc) return;
    const ast = PDX.parse(await readText(Data.mod, desc));
    Data.replacePaths = PDX.getAll(ast, 'replace_path').map(String);
    Data.modName = PDX.get(ast, 'name') || Data.mod.name;
  }

  async function loadLocalisation(progress) {
    Loc.clear();
    const jobs = [];
    const collect = async (fs, base) => {
      if (!fs) return;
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

  async function loadSprites(progress) {
    Data.sprites.clear();
    const files = await layered('interface', '.gfx');
    const texts = await Promise.all(files.map(f => readText(f.fs, f.path)));
    // vanilla first then mod, so mod definitions win
    files.forEach((f, i) => {
      const t = texts[i];
      // fast regex scan of spriteType blocks; full parse is unnecessary
      const re = /(?:spriteType|corneredTileSpriteType|textSpriteType|frameAnimatedSpriteType)\s*=\s*\{([\s\S]*?)\n\s*\}/g;
      let m;
      while ((m = re.exec(t))) {
        const body = m[1];
        const nm = body.match(/\bname\s*=\s*"?([^"\s}]+)"?/);
        const tx = body.match(/\btexture[Ff]ile\s*=\s*"?([^"\n}]+?)"?\s*(?:\n|$|})/);
        if (!nm || !tx) continue;
        const fr = body.match(/\bnoOfFrames\s*=\s*(\d+)/i);
        const prev = Data.sprites.get(nm[1]);
        if (prev && prev.src === 'mod' && f.src === 'vanilla') continue;
        Data.sprites.set(nm[1], { tex: tx[1].trim().replace(/\/\//g, '/').replace(/\\/g, '/'), frames: fr ? +fr[1] : 1, src: f.src });
      }
      if (/core\.gfx$/i.test(f.path)) {
        const tc = t.match(/textcolors\s*=\s*\{([\s\S]*?)\n\s*\}/);
        if (tc) {
          const cols = {};
          const re2 = /\b([A-Za-z0-9])\s*=\s*\{\s*(\d+)\s+(\d+)\s+(\d+)\s*\}/g;
          let c;
          while ((c = re2.exec(tc[1]))) cols[c[1]] = `rgb(${c[2]},${c[3]},${c[4]})`;
          // keep readable defaults for colours that are near-invisible on dark backgrounds
          delete cols.B; delete cols.b; delete cols.P;
          Loc.setColors(cols);
        }
      }
    });
    progress(`Sprites: ${Data.sprites.size}`);
  }

  // Store raw text of each top-level definition so scripted effects can be re-parsed with arguments
  async function loadScripted(dir, target) {
    target.clear();
    for (const f of await layered(dir, '.txt')) {
      const text = await readText(f.fs, f.path);
      let ast;
      try { ast = PDX.parse(text); } catch (e) { console.warn('parse', f.path, e); continue; }
      for (const n of ast) {
        if (Array.isArray(n.v)) target.set(n.k, { text: text.slice(n.s, n.e), file: f.path, block: n.v });
      }
    }
  }

  async function loadModifiers() {
    Data.modifiers.clear();
    for (const dir of ['common/event_modifiers', 'common/province_triggered_modifiers', 'common/triggered_modifiers']) {
      for (const f of await layered(dir, '.txt')) {
        const ast = PDX.parse(await readText(f.fs, f.path));
        for (const n of ast) if (Array.isArray(n.v)) Data.modifiers.set(n.k, n.v);
      }
    }
  }

  async function loadMapKeys() {
    const keysOf = async (path, set) => {
      set.clear();
      for (const fs of [Data.vanilla, Data.mod]) {
        if (!fs) continue;
        const t = await readText(fs, path).catch(() => '');
        if (!t) continue;
        if (fs === Data.mod) set.clear(); // mod map files replace vanilla ones
        for (const n of PDX.parse(t)) if (n.op) set.add(n.k);
      }
    };
    await keysOf('map/area.txt', Data.areas);
    await keysOf('map/region.txt', Data.regions);
    await keysOf('map/superregion.txt', Data.superregions);
    await keysOf('map/provincegroup.txt', Data.provincegroups);
    await keysOf('map/continent.txt', Data.continents);
    Data.tradenodes.clear();
    for (const f of await layered('common/tradenodes', '.txt')) {
      for (const n of PDX.parse(await readText(f.fs, f.path))) if (n.op) Data.tradenodes.add(n.k);
    }
    Data.advisorTypes = new Set();
    for (const f of await layered('common/advisortypes', '.txt')) {
      for (const n of PDX.parse(await readText(f.fs, f.path))) if (n.op) Data.advisorTypes.add(n.k);
    }
    Data.colonialRegions.clear();
    for (const f of await layered('common/colonial_regions', '.txt')) {
      for (const n of PDX.parse(await readText(f.fs, f.path))) if (n.op) Data.colonialRegions.add(n.k);
    }
  }

  async function loadEvents(progress) {
    Data.events.clear();
    const files = await layered('events', '.txt');
    let done = 0;
    const B = 24;
    for (let i = 0; i < files.length; i += B) {
      const batch = files.slice(i, i + B);
      const texts = await Promise.all(batch.map(f => readText(f.fs, f.path)));
      texts.forEach((t, k) => {
        // light scan: id = X ... title = Y (title normally follows id within a few lines)
        const re = /\bid\s*=\s*"?([\w.\-]+)"?/g;
        let m;
        while ((m = re.exec(t))) {
          const after = t.slice(m.index, m.index + 600);
          const tt = after.match(/\btitle\s*=\s*"?([\w.\-]+)"?/);
          const dd = after.match(/\bdesc\s*=\s*"?([\w.\-]+)"?/);
          if (tt && !Data.events.has(m[1])) Data.events.set(m[1], { title: tt[1], desc: dd && dd[1], file: batch[k].path });
        }
      });
      done += batch.length;
      progress(`Events ${done}/${files.length}`);
      await yieldUI();
    }
  }

  // ---- missions ----
  function parseMissionFile(text) {
    const ast = PDX.parse(text);
    const series = [];
    for (const n of ast) {
      if (!Array.isArray(n.v)) continue;
      const s = {
        name: n.k, slot: 1, generic: false, ai: true, hasShield: false,
        potential: null, potentialTags: [], missions: [], raw: text.slice(n.s, n.e),
      };
      let lastPos = 0;
      for (const c of n.v) {
        if (c.k === 'slot') s.slot = parseInt(c.v) || 1;
        else if (c.k === 'generic') s.generic = c.v === 'yes';
        else if (c.k === 'ai') s.ai = c.v !== 'no';
        else if (c.k === 'has_country_shield') s.hasShield = c.v === 'yes';
        else if (c.k === 'potential') s.potential = c.v;
        else if (c.k === 'potential_on_load') s.potentialOnLoad = c.v;
        else if (Array.isArray(c.v)) {
          const m = {
            name: c.k, icon: PDX.get(c.v, 'icon'), position: null,
            required: [], trigger: PDX.get(c.v, 'trigger'), effect: PDX.get(c.v, 'effect'),
            highlight: PDX.get(c.v, 'provinces_to_highlight'), aiWeight: PDX.get(c.v, 'ai_weight'),
            completedBy: PDX.get(c.v, 'completed_by'),
            raw: text.slice(c.s, c.e), series: s,
          };
          const pos = PDX.get(c.v, 'position');
          m.position = pos != null && /^\d+$/.test(pos) ? parseInt(pos) : lastPos + 1;
          lastPos = m.position;
          const req = PDX.get(c.v, 'required_missions');
          if (Array.isArray(req)) m.required = PDX.bareValues(req);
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
  function extractTagOrigins(block) {
    const out = new Map();
    const always = t => out.set(t, null);
    const fromOrigin = (t, origins) => {
      if (out.has(t) && out.get(t) === null) return;
      const set = out.get(t) || new Set();
      for (const o of origins) set.add(o);
      out.set(t, set);
    };
    const str = n => typeof n.v === 'string';
    function walk(b, isAnd) {
      const tags = isAnd ? b.filter(n => n.k === 'tag' && str(n)).map(n => n.v) : [];
      // was_tag = X directly, or OR = { was_tag = X was_tag = Y } holding nothing else
      const origins = [];
      if (tags.length) for (const n of b) {
        if (n.k === 'was_tag' && str(n)) origins.push(n.v);
        else if (n.k === 'OR' && Array.isArray(n.v) && n.v.length && n.v.every(c => c.k === 'was_tag' && str(c))) origins.push(...n.v.map(c => c.v));
      }
      for (const n of b) {
        if (str(n) && (n.k === 'tag' || n.k === 'was_tag' || n.k === 'is_or_was_tag')) {
          if (origins.length && n.k === 'tag') fromOrigin(n.v, origins);
          else if (!(origins.length && n.k === 'was_tag')) always(n.v);
        } else if (Array.isArray(n.v) && n.k !== 'NOT' && n.k !== 'NOR') {
          if (origins.length && n.k === 'OR' && n.v.every(c => c.k === 'was_tag')) continue; // already read as origins
          walk(n.v, n.k === 'AND');
        }
      }
    }
    if (Array.isArray(block)) walk(block, true);
    return out;
  }

  async function loadMissions(progress) {
    Data.missionFiles = [];
    Data.missionIndex.clear();
    const files = await layered('missions', '.txt');
    let done = 0;
    for (const f of files) {
      const text = await readText(f.fs, f.path);
      let series = [];
      let error = null;
      try { series = parseMissionFile(text); } catch (e) { error = String(e); }
      const mf = { name: f.path.replace(/^missions\//i, '').replace(/\.txt$/i, ''), path: f.path, src: f.src, series, error };
      Data.missionFiles.push(mf);
      for (const s of series) {
        s.file = mf;
        for (const m of s.missions) if (!Data.missionIndex.has(m.name)) Data.missionIndex.set(m.name, m);
      }
      if (++done % 20 === 0) { progress(`Missions ${done}/${files.length}`); await yieldUI(); }
    }
  }

  // ---- images ----
  async function resolveTexture(tex) {
    for (const fs of [Data.mod, Data.vanilla]) {
      if (!fs) continue;
      const tryPaths = [tex];
      const base = tex.replace(/\.[^./]+$/, '');
      for (const e of ['.dds', '.tga', '.png']) if (!tex.toLowerCase().endsWith(e)) tryPaths.push(base + e);
      for (const p of tryPaths) {
        const b = await fs.readBytes(p).catch(() => null);
        if (b) return { buf: b, path: p };
      }
    }
    return null;
  }

  // Returns a canvas for a sprite name (optionally a frame index), or null
  Data.sprite = function (name, frameIndex = 0) {
    const key = name + '#' + frameIndex;
    if (Data.imageCache.has(key)) return Data.imageCache.get(key);
    const p = (async () => {
      const sp = Data.sprites.get(name);
      if (!sp) return null;
      const full = await Data.texture(sp.tex);
      if (!full) return null;
      return Images.frame(full, frameIndex, sp.frames);
    })();
    Data.imageCache.set(key, p);
    return p;
  };
  Data.texture = function (tex) {
    const key = 'tex:' + tex.toLowerCase();
    if (Data.imageCache.has(key)) return Data.imageCache.get(key);
    const p = (async () => {
      const r = await resolveTexture(tex);
      if (!r) return null;
      try { return await Images.decode(r.buf, r.path); } catch (e) { console.warn('image', tex, e); return null; }
    })();
    Data.imageCache.set(key, p);
    return p;
  };

  Data.load = async function (modFS, vanillaFS, progress = () => {}) {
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
  };

  Data.parseMissionFile = parseMissionFile;
})();
