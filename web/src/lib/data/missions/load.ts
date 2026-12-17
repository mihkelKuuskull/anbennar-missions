// Loading the mission files into Data.missionFiles and Data.missionIndex.

import { PDX, type Block, type PNode, type Value } from '../../parser';
import { collectTargetSaves } from '../event-targets';
import { layered, readText, yieldUI } from '../files';
import { Data } from '../store';
import type { MissionFile, Progress, Series } from '../types';
import { parseMissionFile } from './parse';
import { tagOrigins } from './tag-origins';

export async function loadMissions(progress: Progress) {
  Data.missionFiles = [];
  Data.missionIndex.clear();
  const files = await layered('missions', '.txt');
  let done = 0;
  for (const file of files) {
    const text = await readText(file.fs, file.path);
    let ast: Block | null = null, series: Series[] = [], error: string | null = null;
    try {
      ast = PDX.parse(text);
      series = parseMissionFile(ast, text);
    } catch (err) {
      error = String(err);
    }
    if (ast) {
      collectTargetSaves(text, file.path, ast);
    }
    const missionFile: MissionFile = { name: file.path.replace(/^missions\//i, '').replace(/\.txt$/i, ''), path: file.path, src: file.src, series, error };
    Data.missionFiles.push(missionFile);
    for (const seriesItem of series) {
      seriesItem.file = missionFile;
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

/** Reads each series' potential for the countries it lets in; run once every event target save is known */
export function readSeriesTags() {
  const all = Data.missionFiles.flatMap(file => file.series);
  for (const series of all) {
    series.tagOrigins = tagOrigins(series.potential);
  }
  // a series that names no tag: the countries that start with what it needs. A generic one (generic = yes) the game
  // gives only when none of the country's own series takes its slot
  const ownSlots = new Set(all.filter(series => !series.generic).flatMap(series => [...series.tagOrigins.keys()].map(tag => tag + '#' + series.slot)));
  for (const series of all) {
    if (!series.tagOrigins.size) {
      for (const tag of tagsWithStartCondition(series.potential)) {
        if (!series.generic || !ownSlots.has(tag + '#' + series.slot)) {
          series.tagOrigins.set(tag, null);
        }
      }
    }
  }
  for (const series of all) {
    series.potentialTags = [...series.tagOrigins.keys()];
  }
}

/** Conditions a country's history can give it at the start, as Data.startFlags records them ("has_reform=x") */
const START_CONDITION = /^(has_country_flag|has_country_modifier|has_reform)$/;
/** have_had_reform = x holds at the start when has_reform = x does */
const startLiteral = (key: string, value: string) => (key === 'have_had_reform' ? 'has_reform' : key) + '=' + value;

/**
 * A series that names no tag but needs a flag, modifier or government reform some countries' history gives them at
 * the start (has_country_modifier = lake_federation_member, has_reform = dwarovar_adventurer_reform), or a scripted
 * trigger that is only a list of tags (is_adventurer = yes): those countries, also checked against its culture,
 * culture group and capital_scope conditions, less the ones its NOT = { tag = … } rules out.
 * Conditions history and the map can't answer are left out.
 */
function tagsWithStartCondition(potential: Value | null) {
  if (!Array.isArray(potential)) {
    return [];
  }
  // always = no: the mod has switched the series off
  if (potential.some(node => node.key === 'always' && node.value === 'no')) {
    return [];
  }
  const needs: string[] = [], anyOf: string[][] = [], tagLists: Set<string>[] = [], capitalScopes: Block[] = [];
  const excluded = new Set<string>();
  let culture: string | null = null, cultureGroup: string | null = null;
  const isStartCondition = (node: { key: string; value: unknown }) =>
    typeof node.value === 'string' && (START_CONDITION.test(node.key) || node.key === 'have_had_reform');
  const walk = (block: Block) => {
    for (const node of block) {
      const tagList = node.value === 'yes' ? scriptedTagList(node.key) : null;
      if (tagList) {
        tagLists.push(tagList);
      } else if (typeof node.value === 'string' && START_CONDITION.test(node.key)) {
        needs.push(startLiteral(node.key, node.value));
      } else if (typeof node.value === 'string' && node.key === 'culture') {
        culture = node.value;
      } else if (typeof node.value === 'string' && node.key === 'culture_group') {
        cultureGroup = node.value;
      } else if (node.key === 'capital_scope' && Array.isArray(node.value)) {
        capitalScopes.push(node.value);
      } else if (node.key === 'AND' && Array.isArray(node.value)) {
        walk(node.value);
      } else if (node.key === 'OR' && Array.isArray(node.value) && node.value.length && node.value.every(isStartCondition)) {
        anyOf.push(node.value.map(child => startLiteral(child.key, child.value as string)));
      } else if (node.key === 'NOT' && Array.isArray(node.value)) {
        for (const child of node.value) {
          if (child.key === 'tag' && typeof child.value === 'string') {
            excluded.add(child.value);
          }
        }
      }
    }
  };
  walk(potential);
  if (!needs.length && !anyOf.length && !tagLists.length) {
    return [];
  }
  const known = new Set([...Data.startFlags.keys(), ...Data.startCapitals.keys(), ...Data.primaryCultures.keys()]);
  return [...known].filter(tag => {
    const flags = Data.startFlags.get(tag) ?? new Set<string>();
    const primary = Data.primaryCultures.get(tag);
    const capital = Data.startCapitals.get(tag);
    return !excluded.has(tag)
      && needs.every(need => flags.has(need))
      && anyOf.every(options => options.some(option => flags.has(option)))
      && tagLists.every(tags => tags.has(tag))
      && (culture === null || primary === culture)
      && (cultureGroup === null || (primary !== undefined && Data.cultureGroups.get(primary) === cultureGroup))
      // only a clear "no" rules a country out: a capital we don't know, or a condition we can't check, lets it in
      && capitalScopes.every(scope => capital === undefined || provinceMatches(scope, capital) !== false);
  });
}

/**
 * The tags of a scripted trigger that is only a list of them (is_adventurer = { OR = { tag = B02 tag = B03 … } },
 * maybe inside a custom_trigger_tooltip), or null
 */
function scriptedTagList(name: string) {
  const definition = Data.scriptedTriggers.get(name);
  if (!definition) {
    return null;
  }
  const tags = new Set<string>();
  const collect = (block: Block): boolean => block.every(node => {
    if (node.key === 'tag' && typeof node.value === 'string') {
      tags.add(node.value);
      return true;
    }
    if (node.key === 'tooltip' && typeof node.value === 'string') {
      return true;
    }
    return (node.key === 'OR' || node.key === 'custom_trigger_tooltip') && Array.isArray(node.value) && collect(node.value);
  });
  return collect(definition.block) && tags.size ? tags : null;
}

/** Where a province is on the map: its area, region, super-region and continent (undefined when not listed) */
function provincePlace(id: string) {
  const area = Data.provinceArea.get(id);
  const region = area && Data.areaRegion.get(area);
  return { area, region, superregion: region && Data.regionSuperregion.get(region), continents: Data.provinceContinents.get(id) };
}

/**
 * Whether a province meets a block of conditions as an AND: true, false, or null when one of them is something the
 * map can't answer
 */
function provinceMatches(block: Block, id: string): boolean | null {
  const place = provincePlace(id);
  const one = (node: PNode): boolean | null => {
    if (typeof node.value === 'string') {
      switch (node.key) {
        case 'area': return place.area === undefined ? null : place.area === node.value;
        case 'region': return place.region === undefined ? null : place.region === node.value;
        case 'superregion': return place.superregion === undefined ? null : place.superregion === node.value;
        case 'continent': return place.continents === undefined ? null : place.continents.has(node.value);
        case 'province_id': return node.value === id;
        default: return null;
      }
    }
    if (!Array.isArray(node.value)) {
      return null;
    }
    if (node.key === 'AND') {
      return provinceMatches(node.value, id);
    }
    if (node.key === 'OR' || node.key === 'NOT') {
      const results = node.value.map(one);
      const any = results.includes(true) ? true : results.every(result => result === false) ? false : null;
      return node.key === 'NOT' ? (any === null ? null : !any) : any;
    }
    return null;
  };
  const results = block.map(one);
  return results.includes(false) ? false : results.every(result => result === true) ? true : null;
}
