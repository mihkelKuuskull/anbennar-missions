// Which provinces a mission wants taken, for the conquest map (not the ones it only wants developed, built in,
// discovered …). Read from its provinces_to_highlight, which the game lights up on its own map, and from the
// provinces its trigger asks the country to own.

import { Data, type Mission } from './data';
import type { ProvinceStart } from './data/political-map';
import { expandScripted } from './describe/scripted';
import { PDX, type Block, type MaybeBlock, type PNode } from './parser';

/** Only some of these provinces are needed ("15 of these") */
export interface Need { count: number; ids: Set<number> }

export interface MissionProvinces {
  mission: Mission;
  /** provinces the country has to hold */
  take: Set<number>;
  needs: Need[];
  /** the provinces also have to meet a condition that isn't worked out here (a culture, a trade good …) */
  partial: boolean;
}

/** Conditions on a province that it's held by a country */
const HOLDS = /^(owned_by|is_core|country_or_(non_sovereign_)?subject_holds(_or_uncolonized)?)$/;
/** Conditions that pick out some of the provinces of a place */
const NARROWS = /^(culture|culture_group|religion|religion_group|trade_goods|has_terrain|has_port|is_capital|has_province_modifier|province_has_center_of_trade_of_level)$/;
/** Triggers that name a province the country has to own */
const OWNS = /^(owns|owns_core_province|owns_or_(non_sovereign_)?subject_of|owns_or_vassal_of)$/;
/** Triggers that count the owned provinces meeting some conditions */
const COUNTS_OWNED = /^num_of_(owned_provinces|provinces_owned_or_owned_by_(non_sovereign_)?subjects)_with$/;
/** Conditions met by developing or building in a province, not by taking it */
const BUILDS = /^(development|base_(tax|production|manpower)|has_building|has_\w*(building|manufactory|fort)_trigger|province_has_current_tech_fort_trigger|num_of_buildings_in_province|num_of_times_(improved|expanded)\w*|fort_level|has_great_project|has_state_edict|is_prosperous|local_autonomy)$/;
/** Blocks whose conditions must all hold */
const ALL_OF = /^(AND|limit|custom_trigger_tooltip|hidden_trigger|tooltip)$/i;
const ANY_OF = /^(OR|calc_true_if)$/i;
const IF_CHAIN = /^(if|else_if|else)$/i;
/** `area = x` in a province's scope -> the kind of place, as in Data.placeProvinces */
const PLACE_CONDITIONS: Record<string, string> = { area: 'area', region: 'region', superregion: 'superregion', continent: 'continent',
  province_group: 'provincegroup', colonial_region: 'colonialregion', trade_node: 'tradenode' };
/** The kinds in the order the game looks a name up */
const PLACE_KINDS = ['area', 'region', 'superregion', 'provincegroup', 'continent', 'tradenode', 'colonialregion'];
const MAX_DEPTH = 12;

interface Context {
  /** the country whose mission it is */
  tag: string;
  /** the provinces at the start, to tell which have an owner, culture, religion or trade good */
  start: Map<number, ProvinceStart>;
  /** reading a trigger: there a culture or religion can be something to bring about, so it rules no province out */
  trigger: boolean;
}

const isRoot = (value: unknown) => /^(ROOT|yes)$/i.test(String(value));
const isId = (value: unknown) => /^\d+$/.test(String(value));
const idSet = (ids: string[] | undefined) => ids && new Set(ids.map(Number));
const conditions = (block: MaybeBlock) => Array.isArray(block) ? block.filter(node => node.op) : [];

/** A scripted trigger's own block when the node calls one */
function scriptedBlock(node: PNode) {
  const def = Data.scriptedTriggers.get(node.key);
  return def && node.value !== 'no' ? expandScripted(def, node.value) : null;
}

/** Whether a province's conditions ask that we hold it; negated: that we don't (a highlight lights up what's still missing) */
function asksHolding(block: MaybeBlock, negated: boolean, depth = 0): boolean {
  return depth < MAX_DEPTH && conditions(block).some(node => {
    if (HOLDS.test(node.key)) {
      return !negated && isRoot(node.value);
    }
    if (node.key === 'owner') {
      return !negated && isRoot(PDX.get(node.value, 'tag'));
    }
    if (/^NOT$/i.test(node.key)) {
      return asksHolding(node.value, !negated, depth + 1);
    }
    if (ALL_OF.test(node.key) || ANY_OF.test(node.key) || IF_CHAIN.test(node.key)) {
      return asksHolding(node.value, negated, depth + 1);
    }
    const scripted = scriptedBlock(node);
    return !!scripted && asksHolding(scripted, negated, depth + 1);
  });
}

/** Whether a province's conditions ask to develop it or build in it */
const asksBuilding = (block: MaybeBlock): boolean => conditions(block).some(node => BUILDS.test(node.key)
  || ((ALL_OF.test(node.key) || ANY_OF.test(node.key) || IF_CHAIN.test(node.key)) && asksBuilding(node.value)));

/** A test of a province at the start for a condition on its owner, culture, religion or trade good; null for any other condition */
function startTest(node: PNode, context: Context): ((id: number) => boolean) | null {
  const { key, value } = node;
  if (/^OR$/i.test(key)) {
    const tests = conditions(value).map(child => startTest(child, context));
    return tests.length && tests.every(test => test !== null) ? id => tests.some(test => test(id)) : null;
  }
  if (typeof value !== 'string' || !context.start.size || isRoot(value) || (context.trigger && key !== 'trade_goods')) {
    return null;
  }
  switch (key) {
    case 'owned_by':
      return id => context.start.get(id)?.owner?.toUpperCase() === value.toUpperCase();
    case 'culture':
    case 'religion':
    case 'trade_goods':
      return id => context.start.get(id)?.[key] === value;
    case 'culture_group':
      return id => Data.cultureGroups.get(context.start.get(id)?.culture ?? '') === value;
  }
  return null;
}

/** The provinces that can meet some conditions, as far as these name places */
interface Match {
  /** null: no place is named, so it could be any */
  ids: Set<number> | null;
  /** some alternative names no place, so provinces outside `ids` can match too */
  loose: boolean;
  /** provinces ruled out */
  not: Set<number>;
  /** nothing but places decides it */
  exact: boolean;
  partial: boolean;
  /** the provinces of `ids` that are asked for because we don't hold them yet */
  take: Set<number>;
}

const anywhere = (partial = false): Match => ({ ids: null, loose: false, not: new Set(), exact: false, partial, take: new Set() });
const only = (ids: Set<number>): Match => ({ ids, loose: false, not: new Set(), exact: true, partial: false, take: new Set() });

function matchAll(block: MaybeBlock, context: Context, depth = 0): Match {
  const parts: Match[] = [];
  const tests: ((id: number) => boolean)[] = [];
  const nodes = conditions(block);
  // "not ours" next to the places counts for all of them, one inside an alternative only for its own
  let direct = false;
  const add = (part: Match, from: PNode[]) => {
    parts.push(part);
    direct ||= !part.ids && asksHolding(from, true);
  };
  for (const [i, node] of nodes.entries()) {
    if (IF_CHAIN.test(node.key)) {
      // an if and its else_ifs / else are alternatives
      if (node.key.toLowerCase() === 'if') {
        let end = i + 1;
        while (end < nodes.length && /^else(_if)?$/i.test(nodes[end].key)) {
          end++;
        }
        const chain = nodes.slice(i, end);
        add(anyOf(chain.map(branch => matchAll(branch.value, context, depth + 1))), chain);
      }
      continue;
    }
    const test = startTest(node, context);
    if (test) {
      tests.push(test);
      add(anywhere(), [node]);
      continue;
    }
    add(matchNode(node, context, depth), [node]);
  }
  const strict = parts.filter(part => part.ids && !part.loose);
  const used = strict.length ? strict : parts.filter(part => part.ids);
  const not = new Set(parts.flatMap(part => part.ids ? [] : [...part.not]));
  const ids = used.length ? new Set([...used[0].ids!].filter(id => !not.has(id) && used.every(part => part.ids!.has(id)) && tests.every(test => test(id)))) : null;
  const take = new Set([...ids ?? []].filter(id => direct || used.some(part => part.take.has(id))));
  return { ids, loose: !strict.length && used.length > 0, not, exact: parts.every(part => part.exact), partial: parts.some(part => part.partial), take };
}

function anyOf(parts: Match[]): Match {
  const named = parts.filter(part => part.ids);
  if (!named.length) {
    return anywhere(parts.some(part => part.partial));
  }
  return {
    ids: new Set(named.flatMap(part => [...part.ids!])),
    loose: named.length < parts.length || named.some(part => part.loose),
    not: new Set(),
    exact: parts.every(part => part.exact),
    partial: named.some(part => part.partial),
    take: new Set(named.flatMap(part => [...part.take])),
  };
}

function matchNode(node: PNode, context: Context, depth: number): Match {
  const { key, value } = node;
  if (depth > MAX_DEPTH) {
    return anywhere();
  }
  if (key === 'province_id' && isId(value)) {
    return only(new Set([Number(value)]));
  }
  if (key === 'is_capital_of' && typeof value === 'string') {
    const capital = Data.startCapitals.get(isRoot(value) ? context.tag : value);
    return capital ? only(new Set([Number(capital)])) : anywhere();
  }
  if (PLACE_CONDITIONS[key] && typeof value === 'string') {
    const ids = idSet(Data.placeProvinces.get(PLACE_CONDITIONS[key] + ':' + value));
    return ids ? only(ids) : anywhere(true);
  }
  const around = key.match(/^(area|region|superregion)_for_scope_province$/);
  if (around) {
    // the area or region around a province it names: region_for_scope_province = { is_capital_of = ROOT }
    const { ids } = matchAll(value, context, depth + 1);
    const places = [...Data.placeProvinces].filter(([place]) => place.startsWith(around[1] + ':'))
      .map(([, provinces]) => provinces.map(Number)).filter(provinces => provinces.some(id => ids?.has(id)));
    return places.length ? { ...only(new Set(places.flat())), exact: false } : anywhere();
  }
  if (/^NOT$/i.test(key)) {
    // none of these: only what places alone decide can be ruled out
    const excluded = conditions(value).map(child => matchNode(child, context, depth + 1)).filter(part => part.exact && part.ids);
    return { ...anywhere(), not: new Set(excluded.flatMap(part => [...part.ids!])) };
  }
  if (ANY_OF.test(key)) {
    return anyOf(conditions(value).filter(child => child.key !== 'amount').map(child => matchAll([child], context, depth + 1)));
  }
  if (ALL_OF.test(key)) {
    return matchAll(conditions(value).filter(child => child.key !== 'tooltip' || Array.isArray(child.value)), context, depth + 1);
  }
  const scripted = scriptedBlock(node);
  return scripted ? matchAll(scripted, context, depth + 1) : anywhere(NARROWS.test(key) || (key === 'owner' && !asksHolding([node], false)));
}

/** What a trigger asks for, gathered while walking it */
interface Found {
  take: Set<number>;
  /** those of `take` named one by one */
  named: Set<number>;
  needs: Need[];
  partial: boolean;
  /** it asks to hold some province, known or not */
  holding: boolean;
}

const nothing = (): Found => ({ take: new Set(), named: new Set(), needs: [], partial: false, holding: false });

/** The provinces of a scope: 123 = { … } or deranne_area = { … } */
function scopeProvinces(key: string) {
  if (isId(key)) {
    return new Set([Number(key)]);
  }
  const kind = PLACE_KINDS.find(name => Data.placeProvinces.has(name + ':' + key));
  return kind ? idSet(Data.placeProvinces.get(kind + ':' + key))! : null;
}

/** Collect the provinces a country's conditions name */
function walkTrigger(block: MaybeBlock, context: Context, found: Found, depth = 0) {
  if (depth > MAX_DEPTH) {
    return;
  }
  const addAll = (into: Set<number>, ids: Iterable<number>) => {
    for (const id of ids) {
      into.add(id);
    }
  };
  for (const node of conditions(block)) {
    const { key, value } = node;
    if (OWNS.test(key)) {
      found.holding = true;
      if (isId(value)) {
        found.take.add(Number(value));
        found.named.add(Number(value));
      }
    } else if (!Array.isArray(value)) {
      const scripted = scriptedBlock(node);
      if (scripted) {
        walkTrigger(scripted, context, found, depth + 1);
      }
    } else if (COUNTS_OWNED.test(key) || key === 'any_owned_province') {
      const { ids, partial } = matchAll(value, context);
      // "10 provinces with 20 development" is about developing, unless the highlight says to take them
      const building = asksBuilding(value);
      found.holding ||= !building;
      if (ids?.size) {
        if (!building) {
          addAll(found.take, ids);
        }
        const count = key === 'any_owned_province' ? 1 : Number(PDX.get(value, 'value') ?? PDX.get(value, 'amount'));
        if (count < ids.size) {
          found.needs.push({ count, ids });
        }
        found.partial ||= partial;
      }
    } else if (ANY_OF.test(key)) {
      const amount = Number(PDX.get(value, 'amount') ?? 1);
      const each = conditions(value).map(child => {
        const own = nothing();
        walkTrigger([child], context, own, depth + 1);
        return own;
      });
      for (const own of each) {
        addAll(found.take, own.take);
        addAll(found.named, own.named);
        found.needs.push(...own.needs);
        found.partial ||= own.partial;
        found.holding ||= own.holding;
      }
      // a choice between single provinces: "1 of these"
      const single = each.filter(own => own.take.size);
      if (single.length > amount && single.every(own => own.take.size === 1)) {
        const ids = new Set(single.flatMap(own => [...own.take]));
        if (ids.size > amount) {
          found.needs.push({ count: amount, ids });
        }
      }
    } else if (ALL_OF.test(key) || IF_CHAIN.test(key) || key === 'ROOT') {
      walkTrigger(value.filter(child => child.key !== 'limit'), context, found, depth + 1);
    } else {
      const place = scopeProvinces(key);
      if (place) {
        if (!asksHolding(value, false)) {
          continue;
        }
        found.holding = true;
        const inner = matchAll(value, context);
        const ids = inner.ids ? new Set([...place].filter(id => inner.ids!.has(id))) : new Set([...place].filter(id => !inner.not.has(id)));
        addAll(found.take, ids);
        if (isId(key)) {
          addAll(found.named, ids);
        }
        // holding it as one of several ways to meet the condition: some provinces are fine as they are
        found.partial ||= inner.partial || (ids.size > 1 && !asksHolding(value.filter(child => !ANY_OF.test(child.key)), false));
        if (ids.size > 1 && String(PDX.get(value, 'type')).toLowerCase() !== 'all') {
          found.needs.push({ count: 1, ids });
        }
        continue;
      }
      const scripted = scriptedBlock(node);
      if (scripted) {
        walkTrigger(scripted, context, found, depth + 1);
      }
    }
  }
}

/**
 * The provinces a mission of `tag` wants taken, or null when it doesn't want any. `take` is empty when it does, but
 * which ones depends on the game being played ("provinces of our rival"). `start` narrows conditions on an owner,
 * culture, religion or trade good down to the provinces that have it at the start.
 */
export function missionProvinces(mission: Mission, tag: string, start = new Map<number, ProvinceStart>()): MissionProvinces | null {
  const highlight: Block = Array.isArray(mission.highlight) ? mission.highlight : [];
  const lit = matchAll(highlight, { tag, start, trigger: false });
  const found = nothing();
  walkTrigger(mission.trigger, { tag, start, trigger: true }, found);
  // the highlight is what the mission's author picked to show: a whole region in the trigger only stands in for it
  const { ids } = lit;
  const take = ids ? new Set([...lit.take, ...found.named, ...[...found.take].filter(id => ids.has(id))]) : found.take;
  if (!take.size && !found.holding && !asksHolding(highlight, true)) {
    return null;
  }
  const needs = found.needs.map(need => ({ count: need.count, ids: new Set([...need.ids].filter(id => take.has(id))) }))
    .filter(need => need.count < need.ids.size);
  return { mission, take, needs, partial: ids ? lit.partial : found.partial };
}

/** Whether a mission needs only some provinces like this one, not this one itself */
export const isOptional = (entry: MissionProvinces, id: number) => entry.partial || entry.needs.some(({ ids }) => ids.has(id));
