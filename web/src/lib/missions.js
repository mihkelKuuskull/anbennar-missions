// Mission helpers shared by the UI: names, the country index, the mission graph and tooltip text.
import { Data } from './data.js';
import { Loc } from './loc.js';
import { Describe } from './describe.js';

const esc = s => Loc.esc(s);

/**
 * tag -> { entries: [{ series, origins }], origins: [tag…] } across all mission files.
 * origins is null for a series the tag always has, or the Set of tags it must have been
 * (formed from) for the series to apply.
 */
export function buildCountryIndex() {
  const index = new Map();
  for (const f of Data.missionFiles) for (const s of f.series) for (const [t, origins] of s.tagOrigins) {
    if (!index.has(t)) index.set(t, { entries: [], origins: [] });
    index.get(t).entries.push({ series: s, origins });
  }
  for (const c of index.values()) {
    const all = new Set(c.entries.flatMap(e => e.origins ? [...e.origins] : []));
    c.origins = [...all].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  }
  return index;
}

/** The series a country has when it was `origin` (null: none of its listed origins). */
export const seriesFor = (country, origin) =>
  country ? country.entries.filter(e => !e.origins || (origin != null && e.origins.has(origin))).map(e => e.series) : [];

/** The origin to show when none was picked: the first one, so a formed nation isn't shown bare. */
export const defaultOrigin = country => country?.origins[0] ?? null;

export const countryName = t => Loc.plain(Loc.raw(t) || t);
export const missionTitle = m => Loc.plain(Loc.raw(m.name + '_title') || Describe.humanize(m.name));
export const missionTitleHTML = m => Loc.format(Loc.raw(m.name + '_title') || Describe.humanize(m.name));

// ---------- magic schools and artificery (Anbennar) ----------
export const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'];
// The mastery names the game shows for school levels 0-3, with the text colour code it uses for each
export const SCHOOL_LEVELS = [['Novice', 'g'], ['Proficient', 'Z'], ['Renowned', 's'], ['Legendary', 'y']];
const schoolLevelRe = new RegExp(`^is_(ruler|overall|estate|heir|consort)_(${SCHOOLS.join('|')})_level_(\\d)(_minimum)?$`);
// Triggers that need artificery to be running
const artificeTriggerRe = /^(num_artifice_inventions_discovered|artifice_has_num_inventions_active|unlocked_artifice_invention_\w+)$/;
const NEGATE = new Set(['NOT', 'NOR']);
const CONDITIONAL = new Set(['if', 'else_if', 'else', 'trigger_switch']);

/**
 * What a set of series asks for in magic and artificery, read from mission triggers and effects.
 * schools: school -> { level (highest asked: 0 Novice … 3 Legendary, -1 if not given), missions: [name…] }
 * artificery: { unlocks: [name…] (rewards that start artificery), requires: [name…] (need it unconditionally) }
 * Negated checks and `if` limits are skipped. Magic checks inside an `if` still count (the mage
 * branch of a mission), artificery ones don't (most are "if you have artificers, also…").
 */
export function magicNeeds(series) {
  const schools = new Map(), unlocks = new Set(), requires = new Set();
  const addSchool = (school, level, m) => {
    const s = schools.get(school) || schools.set(school, { level: -1, missions: [] }).get(school);
    s.level = Math.max(s.level, level);
    if (!s.missions.includes(m.name)) s.missions.push(m.name);
  };
  function walkTrigger(block, m, conditional) {
    if (!Array.isArray(block)) return;
    for (const n of block) {
      if (NEGATE.has(n.k) || n.k === 'limit') continue;
      const lv = typeof n.k === 'string' && n.k.match(schoolLevelRe);
      if (lv && n.v === 'yes') addSchool(lv[2], +lv[3], m);
      else if (Array.isArray(n.v) && /school|spell/.test(n.k)) {
        const sc = n.v.find(c => c.k === 'school');
        if (sc && SCHOOLS.includes(sc.v)) addSchool(sc.v, -1, m);
      }
      if (!conditional) {
        if (artificeTriggerRe.test(n.k)) requires.add(m.name);
        else if (n.k === 'has_estate' && n.v === 'estate_artificers') requires.add(m.name);
        else if (n.k === 'has_country_flag' && (n.v === 'artificery_unlocked' || n.v === 'magic_artificery_artificery_only')) requires.add(m.name);
        else if (/^estate_(loyalty|influence)$/.test(n.k) && Array.isArray(n.v) && n.v.some(c => c.k === 'estate' && c.v === 'estate_artificers')) requires.add(m.name);
      }
      if (Array.isArray(n.v)) walkTrigger(n.v, m, conditional || CONDITIONAL.has(n.k));
    }
  }
  function walkEffect(block, m) {
    if (!Array.isArray(block)) return;
    for (const n of block) {
      if (n.k === 'limit') continue;
      if (n.k === 'unlock_artificery' && n.v === 'yes') unlocks.add(m.name);
      else if (n.k === 'id' && typeof n.v === 'string' && /^magic_artificery_setup\./.test(n.v)) unlocks.add(m.name);
      if (Array.isArray(n.v)) walkEffect(n.v, m);
    }
  }
  for (const s of series) for (const m of s.missions) {
    walkTrigger(m.trigger, m, false);
    walkEffect(m.effect, m);
  }
  const sorted = new Map([...schools].sort((a, b) => SCHOOLS.indexOf(a[0]) - SCHOOLS.indexOf(b[0])));
  return { schools: sorted, artificery: { unlocks: [...unlocks], requires: [...requires] } };
}

// ---------- the mission graph ----------
export function ancestors(name, acc = new Set()) {
  const m = Data.missionIndex.get(name);
  if (!m) return acc;
  for (const r of m.required) if (!acc.has(r)) { acc.add(r); ancestors(r, acc); }
  return acc;
}
export function dependents(name) {
  const out = [];
  for (const m of Data.missionIndex.values()) if (m.required.includes(name)) out.push(m);
  return out;
}
export function descendants(name, acc = new Set()) {
  for (const m of dependents(name)) if (!acc.has(m.name)) { acc.add(m.name); descendants(m.name, acc); }
  return acc;
}

// ---------- describing missions (HTML) ----------
const descOpts = { showHidden: false, markScripted: false };
export function describeSection(block, mode, scope) {
  if (!Array.isArray(block) || !block.length) return '<div class="dim">None</div>';
  return Describe.describe(block, mode, { ...descOpts, scope }) || '<div class="dim">Nothing visible (only hidden script)</div>';
}
export function missionDesc(m) {
  const d = Loc.raw(m.name + '_desc');
  return d ? Loc.format(d, { icon: Describe.icon }) : '';
}

/** Tooltip for a mission. part: null (everything), 'trigger' or 'effect'. isShown(name): is it in the visible tree? */
export function missionTooltip(m, part, isShown) {
  let h = '';
  if (!part) {
    h += `<div class="tt-title">${missionTitleHTML(m)}</div>`;
    const d = missionDesc(m);
    if (d) h += `<div class="tt-desc">${d}</div>`;
    const ext = m.required.filter(r => !isShown(r));
    if (ext.length) h += `<div class="tt-sec">Also requires</div><div>${ext.map(r => `<span class="y">${Describe.missionTitle(r)}</span>`).join(', ')}</div>`;
  }
  if (!part || part === 'trigger') h += `<div class="tt-sec">Requirements</div>${describeSection(m.trigger, 'trigger', 'country')}`;
  if (!part || part === 'effect') h += `<div class="tt-sec">Rewards</div>${describeSection(m.effect, 'effect', 'country')}`;
  return h;
}
