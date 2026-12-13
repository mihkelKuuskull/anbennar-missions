// Who saves each global event target.
//
// A mission potential can ask for `tag = event_target:X` where X is a global event target some script saves.
// Find who saves it: the `tag` / `was_tag` in the limits around each save_global_event_target_as, or, after a
// `change_tag = Y` earlier in the same effect, Y formed from those tags. A save with no such condition around it
// (a debug event, say) tells us nothing. The loaders pass every script file they read through here.

import type { Block } from '../parser';
import { layered, parseOrWarn, readText } from './files';
import { Data } from './store';
import type { TagOrigins } from './types';

/** Adds a tag with its origins (null: any origin) to a TagOrigins map */
export function mergeOrigins(into: TagOrigins, tag: string, origins: Set<string> | null) {
  if (into.get(tag) === null) {
    return;
  }
  if (!origins) {
    into.set(tag, null);
    return;
  }
  const set = into.get(tag) || new Set();
  origins.forEach(origin => set.add(origin));
  into.set(tag, set);
}

/** Notes the event target saves in a script file (parsed already, or parsed here when it has any) */
export function collectTargetSaves(text: string, path: string, parsed?: Block) {
  if (!text.includes('save_global_event_target_as')) {
    return;
  }
  const ast = parsed ?? parseOrWarn(text, path);
  if (ast) {
    findSaves(ast, []);
  }
}

/** The other places that save global event targets, which nothing else reads */
export async function loadTargetSaves() {
  for (const dir of ['decisions', 'common/on_actions']) {
    for (const file of await layered(dir, '.txt')) {
      collectTargetSaves(await readText(file.fs, file.path), file.path);
    }
  }
}

/** Where a node sits: each enclosing block and the node's index in it */
type BlockPath = { block: Block; index: number }[];

function findSaves(block: Block, stack: BlockPath) {
  block.forEach((node, index) => {
    const path = [...stack, { block, index }];
    if (node.key === 'save_global_event_target_as' && typeof node.value === 'string') {
      noteSave(node.value, path);
    } else if (Array.isArray(node.value)) {
      findSaves(node.value, path);
    }
  });
}

function noteSave(target: string, path: BlockPath) {
  const tags = new Set<string>();
  let changedTo: string | null = null;
  for (const { block: around, index: at } of [...path].reverse()) {
    for (const sibling of around) {
      if (sibling.key === 'limit' && Array.isArray(sibling.value)) {
        limitTags(sibling.value, tags);
      }
    }
    if (changedTo == null) {
      const change = around.slice(0, at).reverse().find(sibling => sibling.key === 'change_tag' && typeof sibling.value === 'string');
      changedTo = change ? change.value as string : null;
    }
  }
  if (!tags.size && !changedTo) {
    return;
  }
  const savers = Data.eventTargets.get(target) ?? Data.eventTargets.set(target, new Map()).get(target)!;
  if (changedTo) {
    mergeOrigins(savers, changedTo, tags.size ? tags : null);
  } else {
    tags.forEach(tag => mergeOrigins(savers, tag, null));
  }
}

/** The tag / was_tag a limit asks for, inside AND and OR but not NOT / NOR */
function limitTags(block: Block, out: Set<string>) {
  for (const node of block) {
    if ((node.key === 'tag' || node.key === 'was_tag') && typeof node.value === 'string') {
      out.add(node.value);
    } else if ((node.key === 'OR' || node.key === 'AND') && Array.isArray(node.value)) {
      limitTags(node.value, out);
    }
  }
}
