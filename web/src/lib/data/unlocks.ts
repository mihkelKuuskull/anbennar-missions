// Which missions unlock a condition: their effect sets the flag or adds the modifier, or fires an event that does
// (or fires one that fires one that does…). Used to stack a later branch on the branch whose mission unlocks it.

import { Data } from './store';

/** What an event or mission effect brings about: the conditions it makes hold ("has_country_flag=x") and the events it fires */
export interface Flow { sets: string[]; fires: string[] }

const SETTERS = /\b(set_country_flag|set_global_flag|set_ruler_flag)\s*=\s*"?([\w.-]+)/g;
const MODIFIERS = /\b(add_country_modifier|add_ruler_modifier)\s*=\s*\{[^{}]*?\bname\s*=\s*"?([\w.-]+)/g;
const FIRES = /\b(?:country|province)_event\s*=\s*\{[^{}]*?\bid\s*=\s*"?([\w.-]+)/g;
const CONDITION: Record<string, string> = {
  set_country_flag: 'has_country_flag', set_global_flag: 'has_global_flag', set_ruler_flag: 'has_ruler_flag',
  add_country_modifier: 'has_country_modifier', add_ruler_modifier: 'has_ruler_modifier',
};

const stripComments = (text: string) => text.replace(/#[^\n]*/g, '');

/** A light scan of some script for what it sets and the events it fires */
export function scanFlow(text: string): Flow {
  text = stripComments(text);
  const sets = [...text.matchAll(SETTERS), ...text.matchAll(MODIFIERS)].map(match => CONDITION[match[1]] + '=' + match[2]);
  return { sets, fires: [...text.matchAll(FIRES)].map(match => match[1]) };
}

/** Each top-level country_event / province_event in an events file, by id, with what it sets and fires */
export function readEventFlows(text: string) {
  text = stripComments(text);
  let depth = 0, start = -1, isEvent = false;
  for (const match of text.matchAll(/([\w.]+)\s*=\s*\{|\{|\}/g)) {
    if (match[0] === '}') {
      if (--depth === 0 && isEvent) {
        const body = text.slice(start, match.index);
        const id = body.match(/\bid\s*=\s*"?([\w.-]+)/);
        if (id && !Data.eventFlows.has(id[1])) {
          Data.eventFlows.set(id[1], scanFlow(body));
        }
      }
      depth = Math.max(0, depth);
    } else {
      if (depth++ === 0) {
        isEvent = match[1] === 'country_event' || match[1] === 'province_event';
        start = match.index + match[0].length;
      }
    }
  }
}

// condition -> the missions that bring it about, built on first use after each load
let index: Map<string, Set<string>> | null = null;
let indexedAt = -1;
// how many events deep to follow a chain back to a mission
const MAX_DEPTH = 8;

/** The missions whose completion brings about a condition ("has_country_flag=x"), directly or through events */
export function unlockingMissions(condition: string): Set<string> {
  if (!index || indexedAt !== Data.loadTime) {
    index = buildIndex();
    indexedAt = Data.loadTime;
  }
  return index.get(condition) ?? new Set();
}

function buildIndex() {
  // who fires each event; who sets each condition (event ids and mission names, kept apart by a prefix)
  const firedBy = new Map<string, Set<string>>(), setBy = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) =>
    (map.get(key) ?? map.set(key, new Set()).get(key)!).add(value);
  const record = (node: string, flow: Flow) => {
    flow.sets.forEach(condition => add(setBy, condition, node));
    flow.fires.forEach(id => add(firedBy, id, node));
  };
  for (const [id, flow] of Data.eventFlows) {
    record('event:' + id, flow);
  }
  for (const mission of Data.missionIndex.values()) {
    record('mission:' + mission.name, scanFlow(mission.raw));
  }
  const result = new Map<string, Set<string>>();
  for (const [condition, setters] of setBy) {
    const missions = new Set<string>(), seen = new Set<string>();
    let frontier = [...setters];
    for (let depth = 0; depth <= MAX_DEPTH && frontier.length; depth++) {
      const next: string[] = [];
      for (const node of frontier) {
        if (seen.has(node)) {
          continue;
        }
        seen.add(node);
        if (node.startsWith('mission:')) {
          missions.add(node.slice('mission:'.length));
        } else {
          next.push(...firedBy.get(node.slice('event:'.length)) ?? []);
        }
      }
      frontier = next;
    }
    if (missions.size) {
      result.set(condition, missions);
    }
  }
  return result;
}

