// The English localisation files, mod over vanilla (files in a replace/ folder over both).

import type { AppFS } from '../../fs';
import { Loc } from '../../localisation';
import { PDX } from '../../parser';
import { clearDefinedTexts, setDefinedText } from '../../localisation/scope-names';
import { forEachScriptFile, inBatches } from '../files';
import { Data } from '../store';
import type { Progress } from '../types';

interface LocFile { fs: AppFS; path: string; priority: number }

export async function loadLocalisation(progress: Progress) {
  Loc.clear();
  const files: LocFile[] = [];
  const collect = async (fs: AppFS | null, priority: number) => {
    if (!fs) {
      return;
    }
    for (const path of (await fs.list('localisation')).filter(filePath => /l_english\.yml$/i.test(filePath))) {
      files.push({ fs, path, priority: /\/replace\//i.test(path) ? 0 : priority });
    }
  };
  await collect(Data.mod, 1);
  await collect(Data.vanilla, 2);
  await inBatches(files, 16,
    file => file.fs.readBytes(file.path).then(bytes => bytes ? new TextDecoder('utf-8').decode(bytes) : ''),
    (text, file) => Loc.addFile(text, file.priority),
    done => progress(`Localisation ${done}/${files.length}`));
}

/**
 * customizable_localization: each defined_text picks one of its texts by triggers the viewer can't check without a
 * save. Shown: the text for no particular condition (trigger = { always = yes }, or none), else the first one.
 */
export async function loadDefinedTexts() {
  clearDefinedTexts();
  await forEachScriptFile('customizable_localization', ast => {
    for (const node of ast) {
      if (node.key !== 'defined_text' || !Array.isArray(node.value)) {
        continue;
      }
      const name = PDX.get(node.value, 'name');
      const texts = node.value.filter(child => child.key === 'text' && Array.isArray(child.value)).map(child => child.value as typeof ast);
      const isDefault = (text: typeof ast) => {
        const trigger = PDX.get(text, 'trigger');
        return trigger === undefined || (Array.isArray(trigger) && (trigger.length === 0 || (trigger.length === 1 && trigger[0].key === 'always' && trigger[0].value === 'yes')));
      };
      const picked = texts.find(isDefault) ?? texts[0];
      const key = picked && PDX.get(picked, 'localisation_key');
      if (typeof name === 'string' && typeof key === 'string') {
        setDefinedText(name, key);
      }
    }
  });
}
