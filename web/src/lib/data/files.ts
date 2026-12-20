// Reading the game's files: mod files over vanilla ones, parsed, in batches.

import type { AppFS } from '../fs';
import { PDX, type Block } from '../parser';
import { Data } from './store';
import type { Source } from './types';

export interface LayeredFile { path: string; fs: AppFS; src: Source }

/** Lets the window repaint between batches of work */
export const yieldUI = () => new Promise(resolve => setTimeout(resolve, 0));

export async function readText(fs: AppFS, path: string) {
  const bytes = await fs.readBytes(path);
  return bytes ? PDX.decode(new Uint8Array(bytes)) : '';
}

/** Parsed script, or null (with a warning) when the file can't be parsed */
export function parseOrWarn(text: string, path: string): Block | null {
  try {
    return PDX.parse(text);
  } catch (error) {
    console.warn('parse', path, error);
    return null;
  }
}

/** The mod's replace_path folders, from its descriptor */
export async function readModDescriptor() {
  Data.replacePaths = [];
  if (!Data.mod) {
    return;
  }
  const top = await Data.mod.list('', false);
  const descriptor = top.find(fileName => fileName.toLowerCase() === 'descriptor.mod') || top.find(fileName => fileName.toLowerCase().endsWith('.mod'));
  if (!descriptor) {
    return;
  }
  const ast = parseOrWarn(await readText(Data.mod, descriptor), descriptor);
  if (!ast) {
    return;
  }
  Data.replacePaths = PDX.getAll(ast, 'replace_path').map(String);
}

export function isReplaced(dir: string) {
  return Data.replacePaths.some(replacePath => dir.toLowerCase().replace(/\/$/, '') === replacePath.toLowerCase().replace(/\/$/, ''));
}

/** The files of a folder, sorted by path: a mod file replaces the vanilla file with the same path */
export async function layered(dir: string, ext: string) {
  const out = new Map<string, LayeredFile>();
  const add = async (fs: AppFS | null, src: Source) => {
    if (!fs) {
      return;
    }
    for (const filePath of await fs.list(dir)) {
      if (ext && !filePath.toLowerCase().endsWith(ext)) {
        continue;
      }
      out.set(filePath.toLowerCase(), { path: filePath, fs, src });
    }
  };
  if (!(Data.mod && isReplaced(dir))) {
    await add(Data.vanilla, 'vanilla');
  }
  await add(Data.mod, 'mod');
  return [...out.values()].sort((left, right) => left.path.toLowerCase() < right.path.toLowerCase() ? -1 : 1);
}

/** Each .txt file of a folder, read and parsed, one after another; files that can't be parsed are skipped */
export async function forEachScriptFile(dir: string, visit: (ast: Block, text: string, file: LayeredFile) => void) {
  for (const file of await layered(dir, '.txt')) {
    const text = await readText(file.fs, file.path);
    const ast = parseOrWarn(text, file.path);
    if (ast) {
      visit(ast, text, file);
    }
  }
}

/** Every `name = { … }` at the top of a folder's files, into the map (later files win) */
export async function loadDefinitions(dir: string, into: Map<string, Block>) {
  into.clear();
  await forEachScriptFile(dir, ast => {
    for (const node of ast) {
      if (node.op && Array.isArray(node.value)) {
        into.set(node.key, node.value);
      }
    }
  });
}

/** Every `name = …` key at the top of a folder's files, into the set */
export async function loadKeys(dir: string, into: Set<string>) {
  into.clear();
  await forEachScriptFile(dir, ast => {
    for (const node of ast) {
      if (node.op) {
        into.add(node.key);
      }
    }
  });
}

/**
 * Many files read in parallel batches, handled in order. After each batch, report(done) tells the user
 * how far along it is and the window gets to repaint.
 */
export async function inBatches<T>(items: T[], size: number, read: (item: T) => Promise<string>, handle: (text: string, item: T) => void, report: (done: number) => void) {
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    const texts = await Promise.all(batch.map(read));
    texts.forEach((text, index) => handle(text, batch[index]));
    report(i + batch.length);
    await yieldUI();
  }
}
