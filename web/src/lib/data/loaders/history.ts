// Country history (history/countries): each country's primary culture, capital, and flags, modifiers and reforms at the game's start.

import { PDX, type Block } from '../../parser';
import { inBatches, layered, parseOrWarn, readText } from '../files';
import { Data } from '../store';
import type { Progress } from '../types';

/** History effects that set or clear a flag, and the condition that then holds ("has_country_flag=x") */
const FLAG_SETTERS: Record<string, string> = { set_country_flag: 'has_country_flag', set_global_flag: 'has_global_flag', set_ruler_flag: 'has_ruler_flag' };
const FLAG_CLEARERS: Record<string, string> = { clr_country_flag: 'has_country_flag', clr_ruler_flag: 'has_ruler_flag' };

/** The game's start date: history entries dated up to it already apply */
const START_DATE = [1444, 11, 11];

export function isBeforeStart(key: string) {
  const match = key.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) {
    return false;
  }
  const date = [+match[1], +match[2], +match[3]];
  const diff = date.findIndex((part, i) => part !== START_DATE[i]);
  return diff < 0 || date[diff] < START_DATE[diff];
}

export async function loadHistory(progress: Progress) {
  Data.primaryCultures.clear();
  Data.startCapitals.clear();
  Data.startFlags.clear();
  Data.startGlobalFlags.clear();
  const files = await layered('history/countries', '.txt');
  await inBatches(files, 32,
    file => readText(file.fs, file.path),
    (text, file) => readCountryHistory(file.path.split('/').pop()!.slice(0, 3).toUpperCase(), text, file.path),
    done => progress(`Country history ${done}/${files.length}`));
}

/** The start value, then any dated change up to the start date, in file order */
function readCountryHistory(tag: string, text: string, path: string) {
  const ast = parseOrWarn(text, path);
  if (!ast) {
    return;
  }
  let culture = PDX.get(ast, 'primary_culture');
  let capital = PDX.get(ast, 'capital');
  const flags = new Set<string>();
  const readFlags = (block: Block) => {
    for (const node of block) {
      if (typeof node.value === 'string' && FLAG_SETTERS[node.key]) {
        const condition = FLAG_SETTERS[node.key] + '=' + node.value;
        (node.key === 'set_global_flag' ? Data.startGlobalFlags : flags).add(condition);
      } else if (typeof node.value === 'string' && FLAG_CLEARERS[node.key]) {
        flags.delete(FLAG_CLEARERS[node.key] + '=' + node.value);
      } else if (node.key === 'add_government_reform' && typeof node.value === 'string') {
        flags.add('has_reform=' + node.value);
      } else if (node.key === 'add_country_modifier' && Array.isArray(node.value)) {
        const name = PDX.get(node.value, 'name');
        if (typeof name === 'string') {
          flags.add('has_country_modifier=' + name);
        }
      }
    }
  };
  readFlags(ast);
  for (const node of ast) {
    if (Array.isArray(node.value) && isBeforeStart(node.key)) {
      culture = PDX.get(node.value, 'primary_culture') ?? culture;
      capital = PDX.get(node.value, 'capital') ?? capital;
      readFlags(node.value);
    }
  }
  if (typeof culture === 'string') {
    Data.primaryCultures.set(tag, culture);
  }
  if (typeof capital === 'string') {
    Data.startCapitals.set(tag, capital);
  }
  if (flags.size) {
    Data.startFlags.set(tag, flags);
  }
}
