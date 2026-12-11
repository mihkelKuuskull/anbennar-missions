// Mission helpers shared by the UI: names, the country index, the mission graph and tooltip text.
import { Data, type Mission, type Series } from './data';
import { Loc } from './localisation';
import { Describe, type Mode } from './describe';
import type { MaybeBlock } from './parser';

/** One series a country can have, and the tags it must have been formed from (null: always) */
export interface CountryEntry { series: Series; origins: Set<string> | null }
export interface Country { entries: CountryEntry[]; origins: string[] }
export type CountryIndex = Map<string, Country>;

/**
 * tag -> { entries: [{ series, origins }], origins: [tag…] } across all mission files.
 * origins is null for a series the tag always has, or the Set of tags it must have been
 * (formed from) for the series to apply.
 */
export function buildCountryIndex() {
  const index: CountryIndex = new Map();
  for (const file of Data.missionFiles) {
    for (const series of file.series) {
      for (const [tag, origins] of series.tagOrigins) {
        if (!index.has(tag)) {
          index.set(tag, { entries: [], origins: [] });
        }
        index.get(tag)!.entries.push({ series: series, origins });
      }
    }
  }
  for (const country of index.values()) {
    const all = new Set(country.entries.flatMap(entry => entry.origins ? [...entry.origins] : []));
    country.origins = [...all].sort((left, right) => countryName(left).localeCompare(countryName(right)));
  }
  return index;
}

/** The series a country has when it was `origin` (null: none of its listed origins). */
export const seriesFor = (country: Country | null | undefined, origin: string | null) =>
  country ? country.entries.filter(entry => !entry.origins || (origin != null && entry.origins.has(origin))).map(entry => entry.series) : [];

/** The origin to show when none was picked: the first one, so a formed nation isn't shown bare. */
export const defaultOrigin = (country: Country | null | undefined) => country?.origins[0] ?? null;

export const countryName = (tag: string) => Loc.plain(Loc.raw(tag) || tag);
export const missionTitle = (mission: Mission) => Loc.plain(Loc.raw(mission.name + '_title') || Describe.humanize(mission.name));
export const missionTitleHTML = (mission: Mission) => Loc.format(Loc.raw(mission.name + '_title') || Describe.humanize(mission.name));

// ---------- races (Anbennar) ----------
// A race is a scripted trigger culture_is_<race> with a <race>_administration modifier (the
// country's primary race, given at the start by its primary culture), so helpers like
// culture_is_short_lived are left out.
export interface Race { key: string; name: string }
export interface CountryRaces { culture: string; group: string | undefined; races: Race[] }

/** Whether a culture trigger holds for this culture: knows culture, culture_group, AND / OR / NOT and other culture_is_ triggers */
function cultureMatches(block: MaybeBlock, culture: string, group: string | undefined, all = true, depth = 0): boolean {
  if (!Array.isArray(block) || depth > 10) {
    return false;
  }
  const test = (node: (typeof block)[number]): boolean | null => {
    const value = node.value;
    if (node.key === 'culture') {
      return value === culture;
    }
    if (node.key === 'culture_group') {
      return value === group;
    }
    if (node.key === 'OR') {
      return cultureMatches(value, culture, group, false, depth + 1);
    }
    if (NEGATE.has(node.key)) {
      return !cultureMatches(value, culture, group, false, depth + 1);
    }
    if (node.key === 'AND' || node.key === 'custom_trigger_tooltip') {
      return cultureMatches(value, culture, group, true, depth + 1);
    }
    const def = Data.scriptedTriggers.get(node.key);
    if (def && /^culture_is_/.test(node.key) && (value === 'yes' || value === 'no')) {
      return cultureMatches(def.block, culture, group, true, depth + 1) === (value === 'yes');
    }
    // anything else (a tooltip key…) says nothing about the culture
    return null;
  };
  const results = block.map(test).filter((result): result is boolean => result !== null);
  return results.length > 0 && (all ? results.every(Boolean) : results.some(Boolean));
}

/** The races a country starts with, from its primary culture; null when the mod has no races or the country no culture */
export function countryRaces(tag: string): CountryRaces | null {
  const culture = Data.primaryCultures.get(tag);
  if (!culture) {
    return null;
  }
  const group = Data.cultureGroups.get(culture);
  const races: Race[] = [];
  for (const [name, def] of Data.scriptedTriggers) {
    const key = name.match(/^culture_is_(\w+)$/)?.[1];
    if (key && Data.modifiers.has(`${key}_administration`) && cultureMatches(def.block, culture, group)) {
      const label = Loc.plain(Loc.raw(`${key}_administration`) || '').replace(/\s*administration$/i, '');
      races.push({ key, name: label || key.split('_').map(word => word[0].toUpperCase() + word.slice(1)).join('-') });
    }
  }
  return races.length ? { culture, group, races } : null;
}

// ---------- magic schools and artificery (Anbennar) ----------
export const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'];
// The mastery names the game shows for school levels 0-3, with the text colour code it uses for each
export const SCHOOL_LEVELS: [name: string, color: string][] = [['Novice', 'g'], ['Proficient', 'Z'], ['Renowned', 's'], ['Legendary', 'y']];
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
export interface SchoolNeed { level: number; missions: string[] }
export interface MagicNeeds {
  schools: Map<string, SchoolNeed>;
  artificery: { unlocks: string[]; requires: string[] };
}
export function magicNeeds(series: Series[]): MagicNeeds {
  const schools = new Map<string, SchoolNeed>(), unlocks = new Set<string>(), requires = new Set<string>();
  const addSchool = (school: string, level: number, mission: Mission) => {
    const need = schools.get(school) || schools.set(school, { level: -1, missions: [] }).get(school)!;
    need.level = Math.max(need.level, level);
    if (!need.missions.includes(mission.name)) {
      need.missions.push(mission.name);
    }
  };
  function walkTrigger(block: MaybeBlock, mission: Mission, conditional: boolean) {
    if (!Array.isArray(block)) {
      return;
    }
    for (const node of block) {
      if (NEGATE.has(node.key) || node.key === 'limit') {
        continue;
      }
      const lv = node.key.match(schoolLevelRe);
      if (lv && node.value === 'yes') {
        addSchool(lv[2], +lv[3], mission);
      }
      else if (Array.isArray(node.value) && /school|spell/.test(node.key)) {
        const sc = node.value.find(child => child.key === 'school');
        if (sc && typeof sc.value === 'string' && SCHOOLS.includes(sc.value)) {
          addSchool(sc.value, -1, mission);
        }
      }
      if (!conditional) {
        if (artificeTriggerRe.test(node.key)) {
          requires.add(mission.name);
        }
        else if (node.key === 'has_estate' && node.value === 'estate_artificers') {
          requires.add(mission.name);
        }
        else if (node.key === 'has_country_flag' && (node.value === 'artificery_unlocked' || node.value === 'magic_artificery_artificery_only')) {
          requires.add(mission.name);
        }
        else if (/^estate_(loyalty|influence)$/.test(node.key) && Array.isArray(node.value) && node.value.some(child => child.key === 'estate' && child.value === 'estate_artificers')) {
          requires.add(mission.name);
        }
      }
      if (Array.isArray(node.value)) {
        walkTrigger(node.value, mission, conditional || CONDITIONAL.has(node.key));
      }
    }
  }

  function walkEffect(block: MaybeBlock, mission: Mission) {
    if (!Array.isArray(block)) {
      return;
    }
    for (const node of block) {
      if (node.key === 'limit') {
        continue;
      }
      if (node.key === 'unlock_artificery' && node.value === 'yes') {
        unlocks.add(mission.name);
      }
      else if (node.key === 'id' && typeof node.value === 'string' && /^magic_artificery_setup\./.test(node.value)) {
        unlocks.add(mission.name);
      }
      if (Array.isArray(node.value)) {
        walkEffect(node.value, mission);
      }
    }
  }
  for (const seriesItem of series) {
    for (const mission of seriesItem.missions) {
      walkTrigger(mission.trigger, mission, false);
      walkEffect(mission.effect, mission);
    }
  }
  const sorted = new Map([...schools].sort((left, right) => SCHOOLS.indexOf(left[0]) - SCHOOLS.indexOf(right[0])));
  return { schools: sorted, artificery: { unlocks: [...unlocks], requires: [...requires] } };
}

// ---------- the mission graph ----------
export function ancestors(name: string, acc = new Set<string>()) {
  const mission = Data.missionIndex.get(name);
  if (!mission) {
    return acc;
  }
  for (const requiredName of mission.required) {
    if (!acc.has(requiredName)) {
      acc.add(requiredName);
      ancestors(requiredName, acc);
    }
  }
  return acc;
}

export function dependents(name: string) {
  const out: Mission[] = [];
  for (const mission of Data.missionIndex.values()) {
    if (mission.required.includes(name)) {
      out.push(mission);
    }
  }
  return out;
}

export function descendants(name: string, acc = new Set<string>()) {
  for (const mission of dependents(name)) {
    if (!acc.has(mission.name)) {
      acc.add(mission.name);
      descendants(mission.name, acc);
    }
  }
  return acc;
}

// ---------- describing missions (HTML) ----------
const descOpts = { showHidden: false, markScripted: false };
export function describeSection(block: MaybeBlock, mode: Mode, scope: string) {
  if (!Array.isArray(block) || !block.length) {
    return '<div class="dim">None</div>';
  }
  return Describe.describe(block, mode, { ...descOpts, scope }) || '<div class="dim">Nothing visible (only hidden script)</div>';
}

export function missionDesc(mission: Mission) {
  const desc = Loc.raw(mission.name + '_desc');
  return desc ? Loc.format(desc, { icon: Describe.icon }) : '';
}

/** Tooltip for a mission. part: null (everything), 'trigger' or 'effect'. isShown(name): is it in the visible tree? */
export function missionTooltip(mission: Mission, part: 'trigger' | 'effect' | null, isShown: (name: string) => boolean) {
  let html = '';
  if (!part) {
    html += `<div class="tt-title">${missionTitleHTML(mission)}</div>`;
    const desc = missionDesc(mission);
    if (desc) {
      html += `<div class="tt-desc">${desc}</div>`;
    }
    const ext = mission.required.filter(name => !isShown(name));
    if (ext.length) {
      html += `<div class="tt-sec">Also requires</div><div>${ext.map(name => `<span class="y">${Describe.missionTitle(name)}</span>`).join(', ')}</div>`;
    }
  }
  if (!part || part === 'trigger') {
    html += `<div class="tt-sec">Requirements</div>${describeSection(mission.trigger, 'trigger', 'country')}`;
  }
  if (!part || part === 'effect') {
    html += `<div class="tt-sec">Rewards</div>${describeSection(mission.effect, 'effect', 'country')}`;
  }
  return html;
}
