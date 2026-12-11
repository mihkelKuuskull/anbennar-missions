// Localisation: loading English .yml files and turning EU4 formatted text into HTML.

import { setColors } from './colors';
import { escape, format, plain } from './format';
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
  get size() {
    return size();
  },
};
