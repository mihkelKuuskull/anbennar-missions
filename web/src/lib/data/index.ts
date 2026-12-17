// Loads everything the mission viewer needs from a mod folder and/or the EU4 install folder.
//
// Each loader in loaders/ (and missions/) reads one kind of game file into the Data store. While reading,
// the script files are also searched for global event target saves (event-targets.ts), which the missions'
// potentials can refer to; so the series' countries are read last.

import type { AppFS } from '../fs';
import { clearTextures } from '../img/textures';
import { loadTargetSaves } from './event-targets';
import { readModDescriptor } from './files';
import { loadCultures } from './loaders/cultures';
import { loadEvents } from './loaders/events';
import { loadGovernments } from './loaders/governments';
import { loadHistory } from './loaders/history';
import { loadDefinedTexts, loadLocalisation } from './loaders/localisation';
import { loadMap } from './loaders/map';
import { loadModifiers, loadScripted } from './loaders/scripted';
import { loadSprites } from './loaders/sprites';
import { loadMissions, readSeriesTags } from './missions/load';
import { Data } from './store';
import type { Progress } from './types';

export { Data } from './store';
export type * from './types';

export async function loadData(modFS: AppFS | null, vanillaFS: AppFS | null, progress: Progress = () => {}) {
  Data.mod = modFS;
  Data.vanilla = vanillaFS;
  clearTextures();
  Data.eventTargets.clear();
  const start = performance.now();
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
  await loadMap();
  await loadGovernments();
  progress('Cultures');
  await loadCultures();
  await loadHistory(progress);
  await loadLocalisation(progress);
  await loadDefinedTexts();
  await loadEvents(progress);
  progress('Event targets');
  await loadTargetSaves();
  readSeriesTags();
  Data.loadTime = Math.round(performance.now() - start);
  progress(`Loaded in ${(Data.loadTime / 1000).toFixed(1)}s`);
}
