// Everything loaded from the folders, filled in by load() in index.ts.

import type { AppFS } from '../fs';
import type { Block } from '../parser';
import type { Flow } from './unlocks';
import type { GameEvent, Mission, MissionFile, ScriptedDef, SpriteDef, TagOrigins } from './types';

export const Data = {
  mod: null as AppFS | null,
  vanilla: null as AppFS | null,
  /** the mod's replace_path folders: vanilla files there are ignored */
  replacePaths: [] as string[],
  missionFiles: [] as MissionFile[],
  missionIndex: new Map<string, Mission>(),      // mission name
  sprites: new Map<string, SpriteDef>(),        // spriteType name
  scriptedTriggers: new Map<string, ScriptedDef>(),
  scriptedEffects: new Map<string, ScriptedDef>(),
  modifiers: new Map<string, Block>(),           // event modifier name -> block
  events: new Map<string, GameEvent>(),          // event id
  eventFlows: new Map<string, Flow>(),           // event id -> the flags and modifiers it sets, and the events it fires
  areas: new Set<string>(),
  regions: new Set<string>(),
  superregions: new Set<string>(),
  provincegroups: new Set<string>(),
  continents: new Set<string>(),
  provinceArea: new Map<string, string>(),       // province id -> its area, from map/area.txt
  areaRegion: new Map<string, string>(),         // area -> its region, from map/region.txt
  regionSuperregion: new Map<string, string>(),  // region -> its super-region, from map/superregion.txt
  provinceContinents: new Map<string, Set<string>>(), // province id -> the continent lists it is in, from map/continent.txt
  tradenodes: new Set<string>(),
  colonialRegions: new Set<string>(),
  placeProvinces: new Map<string, string[]>(),   // "area:x", "region:y", "tradenode:z" … -> its province ids, from the map files
  advisorTypes: new Map<string, Block>(),        // advisor type -> its definition
  reforms: new Map<string, Block>(),             // government reform -> its definition
  reformTiers: new Map<string, number>(),        // government reform -> tier (1-based), from the governments' reform_levels
  cultureGroups: new Map<string, string>(),      // culture -> its culture group
  primaryCultures: new Map<string, string>(),    // tag -> primary culture at the game's start, from history/countries
  startCapitals: new Map<string, string>(),      // tag -> its capital's province id at the start, from history/countries
  startFlags: new Map<string, Set<string>>(),    // tag -> flags, modifiers and reforms it has at the start ("has_country_flag=x", "has_reform=y"), from history/countries
  startGlobalFlags: new Set<string>(),           // global flags set at the start ("has_global_flag=x"), from history/countries
  eventTargets: new Map<string, TagOrigins>(),   // global event target -> the tags that save it (and what they were)
  loadTime: 0,
};
