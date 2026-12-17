// Mission helpers shared by the UI: names, the country index, the mission graph and tooltip text.
import { Data, type Mission, type Series } from './data';
import { unlockingMissions } from './data/unlocks';
import { Loc } from './localisation';
import { Describe, type Mode } from './describe';
import type { Block, MaybeBlock, PNode } from './parser';

/** One series a country can have, and the tags it must have been formed from (null: always) */
export interface CountryEntry { series: Series; origins: Set<string> | null }
export interface Country { tag: string; entries: CountryEntry[]; origins: string[] }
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
          index.set(tag, { tag, entries: [], origins: [] });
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

const originSeries = (country: Country | null | undefined, origin: string | null) =>
  country ? country.entries.filter(entry => !entry.origins || (origin != null && entry.origins.has(origin))).map(entry => entry.series) : [];

/**
 * The series a country has when it was `origin` (null: none of its listed origins), on `branch`
 * (a Branch key; null or unknown: the series it starts with).
 */
export const seriesFor = (country: Country | null | undefined, origin: string | null, branch: string | null = null) => {
  const { base, branches } = branchesFor(country, origin);
  return branches.find(entry => entry.key === branch)?.series ?? base;
};

// The simple `key = value` conditions a potential asks for (yes) and rules out (no), at its top
// level, inside AND, and as the children of NOT (which is a NOR); and its ORs made of only such
// conditions (anyOf: one of each list must hold).
function potentialLiterals(potential: MaybeBlock) {
  const yes = new Set<string>(), no = new Set<string>(), anyOf: string[][] = [];
  const simple = (node: PNode) => typeof node.value === 'string' && node.op === '=';
  const walk = (block: MaybeBlock, negated: boolean) => {
    if (!Array.isArray(block)) {
      return;
    }
    for (const node of block) {
      if (simple(node)) {
        (negated ? no : yes).add(node.key + '=' + (node.value as string));
      }
      else if (Array.isArray(node.value) && node.key === 'AND' && !negated) {
        walk(node.value, false);
      }
      else if (Array.isArray(node.value) && node.key === 'NOT' && !negated) {
        walk(node.value, true);
      }
      else if (Array.isArray(node.value) && node.key === 'OR' && !negated && node.value.length && node.value.every(simple)) {
        anyOf.push(node.value.map(child => child.key + '=' + (child.value as string)));
      }
    }
  };
  walk(potential, false);
  return { yes, no, anyOf };
}

// Conditions that don't hold when the game starts unless the country's history sets them: an
// event, a choice or a mission sets them later, so a series that needs one is a later branch.
const LATER = new Set(['has_country_flag', 'has_global_flag', 'has_ruler_flag', 'has_country_modifier', 'has_ruler_modifier',
  'has_disaster', 'is_incident_happened']);
const holdsAtStart = (tag: string | undefined, literal: string) =>
  Data.startGlobalFlags.has(literal) || (tag != null && !!Data.startFlags.get(tag)?.has(literal));

/** One way a country's tree can turn out: the conditions it takes (key) and the series it then has */
export interface Branch { key: string; label: string; conditions: string[]; series: Series[] }

/**
 * A series' missions in order, each on the row of its position, but like the game, below the one
 * before it: a mission whose position is already taken (two at position 1, say) goes on the next
 * row, and the ones after it move down with it.
 */
export function seriesRows(entry: Series) {
  let last = 0;
  return entry.missions.map((mission, i) => ({ mission, i }))
    .sort((left, right) => left.mission.position - right.mission.position || left.i - right.i)
    .map(({ mission }) => ({ mission, row: last = Math.max(mission.position, last + 1) }));
}

const overlap = (left: Series, right: Series) => left.slot === right.slot
  && seriesRows(left).some(({ row }) => seriesRows(right).some(other => other.row === row));
const collisions = (series: Series[]) => series.reduce((sum, entry, i) => sum + series.slice(i + 1).filter(other => overlap(entry, other)).length, 0);
// most branches take one or two conditions; past this the subsets get too many to try
const MAX_CONDITIONS = 3;
// country -> origin -> its branches (a reload builds new country objects)
const branchCache = new WeakMap<Country, Map<string | null, { base: Series[]; branches: Branch[] }>>();

/**
 * The ways a country's tree changes as it plays. A series that needs a condition that doesn't hold
 * at the start (a flag, modifier, disaster or incident the country's history doesn't give it), or
 * one that an overlapping series in its cells rules out, belongs to a later branch. `base` is the
 * tree at the start; each branch flips some of those conditions and lists the series the country
 * has then. Conditions that series need together make one choice, and a branch changes one choice
 * at a time, plus the ones it builds on: a part unlocked by a mission (or an event it fires) in a
 * later branch comes with that branch, so stages stack (Masked Butcher's b, then b + c…). Picks that
 * change nothing, or that put two alternatives on the same cells (two rival choices at once), aren't
 * branches.
 */
export function branchesFor(country: Country | null | undefined, origin: string | null) {
  const byOrigin = country && (branchCache.get(country) ?? branchCache.set(country, new Map()).get(country)!);
  const cached = byOrigin?.get(origin);
  if (cached) {
    return cached;
  }
  const all = originSeries(country, origin);
  const literals = new Map(all.map(entry => [entry, potentialLiterals(entry.potential)]));
  const needed = (entry: Series) => [...literals.get(entry)!.yes, ...literals.get(entry)!.anyOf.flat()];
  const deciding = new Set<string>();
  for (const entry of all) {
    for (const literal of needed(entry)) {
      if (LATER.has(literal.split('=')[0])) {
        deciding.add(literal);
      }
    }
  }
  for (const left of all) {
    for (const right of all) {
      if (left !== right && overlap(left, right)) {
        for (const literal of literals.get(left)!.yes) {
          if (literals.get(right)!.no.has(literal)) {
            deciding.add(literal);
          }
        }
      }
    }
  }
  // what a condition is at the start, and what it is once a branch flips it
  const start = new Map([...deciding].map(literal => [literal, holdsAtStart(country?.tag, literal)]));
  // choices: conditions a series needs together are one choice
  const parent = new Map([...deciding].map(literal => [literal, literal]));
  const root = (literal: string): string => parent.get(literal) === literal ? literal : root(parent.get(literal)!);
  for (const entry of all) {
    const own = needed(entry).filter(literal => deciding.has(literal));
    for (const literal of own.slice(1)) {
      parent.set(root(literal), root(own[0]));
    }
  }
  const choices = new Map<string, string[]>();
  for (const literal of [...deciding].sort()) {
    (choices.get(root(literal)) ?? choices.set(root(literal), []).get(root(literal))!).push(literal);
  }
  // what a condition the country gains later builds on: the conditions the series need that hold a
  // mission unlocking it (dark_below's mission is in the start tree: none; rulers_end's series needs
  // dark_below: that). Unlocked from the start tree, by no mission, or by one in a series it needs
  // itself: nothing to build on
  const after = new Map<string, string[]>();
  for (const literal of deciding) {
    if (start.get(literal)) {
      continue;
    }
    const by = unlockingMissions(literal);
    const options = all.filter(entry => entry.missions.some(mission => by.has(mission.name)))
      .map(entry => [...literals.get(entry)!.yes].filter(need => deciding.has(need) && !start.get(need)));
    if (options.length && options.every(needs => needs.length && !needs.includes(literal))) {
      after.set(literal, options.reduce((fewest, needs) => needs.length < fewest.length ? needs : fewest));
    }
  }
  // a pick with everything it builds on, in turn
  const stacked = (taken: string[]) => {
    const result = new Set<string>();
    const add = (literal: string) => {
      if (!result.has(literal)) {
        result.add(literal);
        (after.get(literal) ?? []).forEach(add);
      }
    };
    taken.forEach(add);
    return [...result].sort();
  };
  const pick = (taken: Set<string>) => {
    const holds = (literal: string) => !deciding.has(literal) || start.get(literal) !== taken.has(literal);
    return all.filter(entry => {
      const { yes, no, anyOf } = literals.get(entry)!;
      return [...yes].every(holds)
        && ![...no].some(literal => deciding.has(literal) && holds(literal))
        && anyOf.every(options => options.some(holds));
    });
  };
  const base = pick(new Set());
  const baseCollisions = collisions(base);
  const seen = new Set([base.map(entry => all.indexOf(entry)).join(',')]);
  const branches: Branch[] = [];
  // each branch's label with every stage it builds on spelled out
  const fullLabel = new Map<Branch, string>();
  // one choice at a time, the others as they start; smallest subsets first, so each tree is
  // reached by the fewest conditions that give it
  const subsets = (conditions: string[], size: number, from = 0): string[][] => size === 0 ? [[]]
    : conditions.slice(from).flatMap((literal, i) => subsets(conditions, size - 1, from + i + 1).map(rest => [literal, ...rest]));
  // a later part a mission unlocks comes with the branch that mission is on, unless together they
  // put two series on the same cells (rival choices): then it is shown alone. Fewest conditions
  // first, so a stacked branch comes after the ones it builds on
  const picks = [...choices.values()].flatMap(conditions => Array.from({ length: Math.min(MAX_CONDITIONS, conditions.length) },
    (_, i) => subsets(conditions, i + 1)).flat())
    .map(taken => {
      const withBase = stacked(taken);
      return withBase.length > taken.length && collisions(pick(new Set(withBase))) <= baseCollisions ? withBase : taken;
    })
    .sort((left, right) => left.length - right.length);
  for (const taken of picks) {
    const series = pick(new Set(taken));
    const id = series.map(entry => all.indexOf(entry)).join(',');
    if (seen.has(id) || collisions(series) > baseCollisions) {
      continue;
    }
    seen.add(id);
    // named after what it adds, on top of the branch it builds on if there is one (the one with
    // the most of its conditions)
    const under = branches.filter(other => other.conditions.every(literal => taken.includes(literal)))
      .reduce<Branch | null>((best, other) => !best || other.conditions.length > best.conditions.length ? other : best, null);
    const from = under?.series ?? base;
    const added = series.filter(entry => !from.includes(entry));
    // each added series by its first mission
    const titles = [...new Set(added.filter(entry => entry.missions.length)
      .map(entry => missionTitle(entry.missions.reduce((first, mission) => mission.position < first.position ? mission : first))))];
    const own = titles.length ? titles.slice(0, 2).join(' / ') + (titles.length > 2 ? ' …' : '') : 'Without ' + from.filter(entry => !series.includes(entry)).length + ' series';
    // a stage on a stage: the one before stands for the rest, so the newest part stays in view
    const before = under && (under.label.includes(' + ') ? '…' : under.label);
    const branch: Branch = { key: taken.join('&'), label: before ? `${before} + ${own}` : own, conditions: taken, series };
    fullLabel.set(branch, under ? `${fullLabel.get(under)} + ${own}` : own);
    branches.push(branch);
  }
  // same label twice: spell out the stages a shortened one builds on, then if that isn't enough
  // (e.g. two versions of one series) tell them apart by their conditions
  const repeats = () => branches.filter(branch => branches.some(other => other !== branch && other.label === branch.label));
  for (const branch of repeats()) {
    branch.label = fullLabel.get(branch)!;
  }
  for (const branch of repeats()) {
    branch.label += ` (${branch.conditions.map(literal => literal.split('=')[1]).join(', ')})`;
  }
  const result = { base, branches };
  byOrigin?.set(origin, result);
  return result;
}

/** The origin to show when none was picked: the first one, so a formed nation isn't shown bare. */
export const defaultOrigin = (country: Country | null | undefined) => country?.origins[0] ?? null;

export const countryName = (tag: string) => Loc.plain(Loc.raw(tag) || tag);
export const missionTitle = (mission: Mission) => Loc.plain(Loc.raw(mission.name + '_title') || Loc.humanize(mission.name));
export const missionTitleHTML = (mission: Mission) => Loc.format(Loc.raw(mission.name + '_title') || Loc.humanize(mission.name));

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
  return Describe.describe(fromIsRoot(block), mode, { ...descOpts, scope }) || '<div class="dim">Nothing visible (only hidden script)</div>';
}

/** In a mission's trigger and effect FROM is the mission's own country too: the game shows
 *  "add_core = FROM" as "Corvuria gains core on Banwick" */
function fromIsRoot(block: Block): Block {
  const swap = <T>(value: T): T => (typeof value === 'string' && value.toUpperCase() === 'FROM' ? 'ROOT' as T : value);
  return block.map(node => ({ ...node, key: swap(node.key), value: Array.isArray(node.value) ? fromIsRoot(node.value) : swap(node.value) }) as PNode);
}

export function missionDesc(mission: Mission) {
  const desc = Loc.raw(mission.name + '_desc');
  return desc ? Loc.format(desc, { icon: Loc.icon }) : '';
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
      html += `<div class="tt-sec">Also requires</div><div>${ext.map(name => `<span class="y">${Loc.missionTitle(name)}</span>`).join(', ')}</div>`;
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
