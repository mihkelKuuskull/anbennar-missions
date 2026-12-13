// The English localisation files, mod over vanilla (files in a replace/ folder over both).

import type { AppFS } from '../../fs';
import { Loc } from '../../localisation';
import { inBatches } from '../files';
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
