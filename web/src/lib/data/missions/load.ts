// Loading the mission files into Data.missionFiles and Data.missionIndex.

import { PDX, type Block } from '../../parser';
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
  for (const file of Data.missionFiles) {
    for (const series of file.series) {
      series.tagOrigins = tagOrigins(series.potential);
      series.potentialTags = [...series.tagOrigins.keys()];
    }
  }
}
