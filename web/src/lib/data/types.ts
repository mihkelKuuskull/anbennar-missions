// The shapes of what is loaded from the game and mod folders.

import type { Block, Value } from '../parser';

/** Where a file came from: the mod folder or the EU4 install */
export type Source = 'mod' | 'vanilla';

/** Reports a loading step to the user ("Events 120/400") */
export type Progress = (message: string) => void;

export interface Mission {
  name: string;
  icon: Value | undefined;
  position: number;
  /** names of the missions that must be completed first */
  required: string[];
  /** conditions for the provinces the game lights up on its map for this mission */
  highlight: Value | undefined;
  trigger: Value | undefined;
  effect: Value | undefined;
  aiWeight: Value | undefined;
  completedBy: Value | undefined;
  raw: string;
  series: Series;
}

/** tag -> null (the series always applies) or the tags it must have been formed from */
export type TagOrigins = Map<string, Set<string> | null>;

/** A column of missions, with the conditions for a country to get it */
export interface Series {
  name: string;
  slot: number;
  generic: boolean;
  ai: boolean;
  hasShield: boolean;
  potential: Value | null;
  potentialOnLoad?: Value | null;
  /** the tags the potential lets in (the keys of tagOrigins) */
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

export interface GameEvent { title: string; desc: string | null; file: string; src: Source }
