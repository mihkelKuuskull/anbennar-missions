// Reading a block node by node. Each node goes through the handlers in order; the first that knows it describes it.

import type { Block, KeyNode, PNode } from '../parser';
import type { Ctx, Handler, Val } from './context';
import { code, escape, li, yellow } from './html';
import { fallback } from './handlers/fallback';
import { control } from './handlers/control';
import { iterators } from './handlers/iterators';
import { logic } from './handlers/logic';
import { scopes } from './handlers/scopes';
import { scripted } from './handlers/scripted';
import { special } from './handlers/special';
import { tables } from './handlers/tables';
import { tooltips } from './handlers/tooltips';

/** In order: a node goes to the first handler that doesn't return undefined. */
const HANDLERS: Handler[] = [
  logic,      // AND, OR, NOT, NOR, NAND, calc_true_if
  control,    // if / else, limit, random_list, random, for / while, trigger_switch
  tooltips,   // custom_tooltip, custom_trigger_tooltip, hidden_effect, tooltip, desc
  scripted,   // the mod's scripted triggers and effects
  iterators,  // any_owned_province, every_subject_country, …
  special,    // triggers and effects with a block of their own shape
  scopes,     // owner = { … }, 123 = { … }, CAS = { … }, an area or region
  tables,     // simple key = value triggers and effects
  fallback,   // anything else, in generic words
];

/** A block as a list of <li> strings */
export function describeBlock(nodes: Val, ctx: Ctx) {
  if (!Array.isArray(nodes)) {
    return [];
  }
  const out: string[] = [];
  nodes.forEach((node, index) => {
    try {
      const result = describeNode(node, ctx, nodes, index);
      if (Array.isArray(result)) {
        out.push(...result);
      } else if (result) {
        out.push(result);
      }
    } catch (error) {
      console.warn('describe error', node, error);
      out.push(li(`${code(node.key)} <span class="dim">(could not describe)</span>`));
    }
  });
  return out;
}

function describeNode(scriptNode: PNode, ctx: Ctx, siblings: Block, index: number) {
  if (ctx.depth > 40) {
    return li('…');
  }
  // a bare value in a list
  if (scriptNode.op === null) {
    return li(yellow(escape(scriptNode.key)));
  }
  const node: KeyNode = { ...scriptNode, key: normalizeKeyword(scriptNode.key) };
  for (const handler of HANDLERS) {
    const result = handler(node, ctx, siblings, index);
    if (result !== undefined) {
      return result;
    }
  }
  return null;
}

/** Keywords are case-insensitive in the game: AND/OR/NOT in capitals, the rest in lower case */
function normalizeKeyword(key: string) {
  const lower = key.toLowerCase();
  if (/^(and|or|not|nor|nand)$/.test(lower)) {
    return key.toUpperCase();
  }
  if (/^(if|else|else_if|limit|hidden_effect|hidden_trigger|custom_tooltip|tooltip)$/.test(lower)) {
    return lower;
  }
  return key;
}
