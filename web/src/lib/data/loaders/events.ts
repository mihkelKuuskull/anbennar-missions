// Events: each event id with its title and description keys, and what it sets and fires.

import { collectTargetSaves } from '../event-targets';
import { inBatches, layered, readText } from '../files';
import { clearEventDetails } from '../event-detail';
import { Data } from '../store';
import { readEventFlows } from '../unlocks';
import type { Progress, Source } from '../types';

export async function loadEvents(progress: Progress) {
  Data.events.clear();
  Data.eventFlows.clear();
  clearEventDetails();
  const files = await layered('events', '.txt');
  await inBatches(files, 24,
    file => readText(file.fs, file.path),
    (text, file) => {
      collectTargetSaves(text, file.path);
      readEventTitles(text, file.path, file.src);
      readEventFlows(text);
    },
    done => progress(`Events ${done}/${files.length}`));
}

/** A light scan instead of a full parse: id = X … title = Y (the title normally follows the id within a few lines) */
function readEventTitles(text: string, path: string, src: Source) {
  for (const match of text.matchAll(/\bid\s*=\s*"?([\w.-]+)"?/g)) {
    const after = text.slice(match.index, match.index + 600);
    const title = after.match(/\btitle\s*=\s*"?([\w.-]+)"?/);
    const desc = after.match(/\bdesc\s*=\s*"?([\w.-]+)"?/);
    if (title && !Data.events.has(match[1])) {
      Data.events.set(match[1], { title: title[1], desc: desc ? desc[1] : null, file: path, src });
    }
  }
}
