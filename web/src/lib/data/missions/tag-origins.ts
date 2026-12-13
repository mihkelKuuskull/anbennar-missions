// Which countries a series' potential lets in.
//
// `tag = F78` next to `was_tag = U13` in the same AND (or the potential's own top level) means "F78, but only
// if it was U13", i.e. a branch a formed nation keeps from its origin. Elsewhere tag / was_tag / is_or_was_tag
// count as plain tags. Negated blocks are skipped. `tag = event_target:X` means whoever saves X
// (see event-targets.ts); it is kept as it is when nobody does.

import type { Block, KeyNode, MaybeBlock, PNode } from '../../parser';
import { mergeOrigins } from '../event-targets';
import { Data } from '../store';
import type { TagOrigins } from '../types';

type StringNode = KeyNode & { value: string };
const isString = (node: PNode): node is StringNode => typeof node.value === 'string';

/** tag -> null (always) or the tags it must have been formed from */
export function tagOrigins(potential: MaybeBlock) {
  const out: TagOrigins = new Map();
  const resolve = (tag: string): TagOrigins => (tag.startsWith('event_target:') && Data.eventTargets.get(tag.slice(13))) || new Map([[tag, null]]);
  const always = (tag: string) => resolve(tag).forEach((origins, each) => mergeOrigins(out, each, origins));
  const fromOrigin = (tag: string, origins: string[]) => resolve(tag).forEach((_, each) => mergeOrigins(out, each, new Set(origins)));

  function walk(block: Block, isAnd: boolean) {
    const tags = isAnd ? block.filter((node): node is StringNode => node.key === 'tag' && isString(node)).map(node => node.value) : [];
    // was_tag = X directly, or OR = { was_tag = X was_tag = Y } holding nothing else
    const origins: string[] = [];
    if (tags.length) {
      for (const node of block) {
        if (node.key === 'was_tag' && isString(node)) {
          origins.push(node.value);
        } else if (node.key === 'OR' && Array.isArray(node.value) && node.value.length && node.value.every(child => child.key === 'was_tag' && isString(child))) {
          origins.push(...node.value.map(child => child.value as string));
        }
      }
    }
    for (const node of block) {
      if (isString(node) && (node.key === 'tag' || node.key === 'was_tag' || node.key === 'is_or_was_tag')) {
        if (origins.length && node.key === 'tag') {
          fromOrigin(node.value, origins);
        } else if (!(origins.length && node.key === 'was_tag')) {
          always(node.value);
        }
      } else if (Array.isArray(node.value) && node.key !== 'NOT' && node.key !== 'NOR') {
        // already read as origins
        if (origins.length && node.key === 'OR' && node.value.every(child => child.key === 'was_tag')) {
          continue;
        }
        walk(node.value, node.key === 'AND');
      }
    }
  }

  if (Array.isArray(potential)) {
    walk(potential, true);
  }
  return out;
}
