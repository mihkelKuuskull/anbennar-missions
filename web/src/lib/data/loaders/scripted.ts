// Scripted triggers / effects and event modifiers: named blocks the game's script refers to.

import { collectTargetSaves } from '../event-targets';
import { forEachScriptFile } from '../files';
import { Data } from '../store';
import type { ScriptedDef } from '../types';

/** Keeps the text of each definition too, so a scripted block can be parsed again with its arguments filled in */
export async function loadScripted(dir: string, into: Map<string, ScriptedDef>) {
  into.clear();
  await forEachScriptFile(dir, (ast, text, file) => {
    collectTargetSaves(text, file.path, ast);
    for (const node of ast) {
      if (Array.isArray(node.value)) {
        into.set(node.key, { text: text.slice(node.start, node.end), file: file.path, block: node.value });
      }
    }
  });
}

export async function loadModifiers() {
  Data.modifiers.clear();
  for (const dir of ['common/event_modifiers', 'common/province_triggered_modifiers', 'common/triggered_modifiers']) {
    await forEachScriptFile(dir, (ast, text, file) => {
      collectTargetSaves(text, file.path, ast);
      for (const node of ast) {
        if (Array.isArray(node.value)) {
          Data.modifiers.set(node.key, node.value);
        }
      }
    });
  }
}
