// Triggers and effects with a block of their own shape (see special/).

import type { Handler } from '../context';
import { SPECIAL_EFFECTS } from '../special/effects';
import { SPECIAL_TRIGGERS } from '../special/triggers';

export const special: Handler = ({ key, value }, ctx) => {
  const describe = (ctx.mode === 'trigger' ? SPECIAL_TRIGGERS : SPECIAL_EFFECTS)[key];
  return describe ? describe(value, ctx) : undefined;
};
