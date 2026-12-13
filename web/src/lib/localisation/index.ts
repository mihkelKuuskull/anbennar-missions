// Localisation: loading English .yml files, turning EU4 formatted text into HTML, and naming script keys.

import { setColors } from './colors';
import { escape, format, plain } from './format';
import { humanize, icon, locName, missionTitle, modifierName, papal, personalityName, unitName } from './names';
import { addFile, clear, has, raw, size } from './store';

export type { FormatOptions } from './format';

export const Loc = {
  addFile,
  has,
  raw,
  format,
  plain,
  escape,
  setColors,
  clear,
  // what the game calls a script key
  name: locName,
  humanize,
  missionTitle,
  modifierName,
  personalityName,
  unitName,
  papal,
  icon,
  get size() {
    return size();
  },
};
