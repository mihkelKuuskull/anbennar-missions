// Scripted triggers and effects: the mod's own named blocks, expanded with their arguments.

import { Data, type ScriptedDef } from '../data';
import { PDX, type Block } from '../parser';
import type { Mode, Val } from './context';

export function scriptedLookup(key: string, mode: Mode) {
  return mode === 'trigger' ? Data.scriptedTriggers.get(key) : Data.scriptedEffects.get(key);
}

const hasArg = (args: Record<string, string>, key: string) => Object.prototype.hasOwnProperty.call(args, key);

/** EU4 scripted argument substitution: $arg$, $arg|default$, [[arg] ... ], [[!arg] ... ] */
export function substitute(text: string, args: Record<string, string>) {
  let remaining = text;
  // conditional blocks (may nest; loop until stable)
  for (let guard = 0; guard < 20; guard++) {
    const match = /\[\[(!?)([\w]+)\]/.exec(remaining);
    if (!match) {
      break;
    }
    // find the matching closing ]
    let depth = 1, i = match.index + match[0].length;
    while (i < remaining.length && depth > 0) {
      if (remaining.startsWith('[[', i)) {
        depth++;
        i += 2;
        continue;
      }
      if (remaining[i] === ']') {
        depth--;
      }
      i++;
    }
    const inner = remaining.slice(match.index + match[0].length, i - 1);
    const keep = match[1] === '!' ? !hasArg(args, match[2]) : hasArg(args, match[2]);
    remaining = remaining.slice(0, match.index) + (keep ? inner : '') + remaining.slice(i);
  }
  return remaining.replace(/\$([\w]+)(?:\|([^$]*))?\$/g, (all, key: string, fallback: string | undefined) => hasArg(args, key) ? args[key] : (fallback !== undefined ? fallback : all));
}

/** A scripted block with the call's arguments filled in, parsed (and cached per set of arguments) */
export function expandScripted(def: ScriptedDef, value: Val) {
  const args: Record<string, string> = {};
  if (Array.isArray(value)) {
    for (const node of value) {
      if (node.op && !Array.isArray(node.value)) {
        args[node.key] = node.value;
      }
    }
  }
  const key = JSON.stringify(args);
  def.cache = def.cache || new Map();
  const hit = def.cache.get(key);
  if (hit) {
    return hit;
  }
  let ast: Block;
  try {
    ast = PDX.parse(substitute(def.text, args));
  } catch {
    ast = [];
  }
  def.cache.set(key, ast);
  return ast;
}
