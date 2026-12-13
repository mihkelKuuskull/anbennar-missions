// A scripted trigger or effect: its expanded script, read in place (labelled with its name when asked).

import { sub, type Handler } from '../context';
import { escape, li, ul } from '../html';
import { expandScripted, scriptedLookup } from '../scripted';
import { describeBlock } from '../walk';

export const scripted: Handler = ({ key, value }, ctx) => {
  const definition = scriptedLookup(key, ctx.mode);
  if (!definition) {
    return undefined;
  }
  // my_scripted_trigger = no: the trigger must be false
  const negated = value === 'no' && ctx.mode === 'trigger';
  const items = describeBlock(expandScripted(definition, value), sub(ctx, negated ? { neg: !ctx.neg } : {}));
  if (!items.length) {
    return null;
  }
  if (ctx.opts.markScripted) {
    return li(`<span class="scripted" title="scripted ${ctx.mode}: ${escape(key)}">${escape(key)}:</span>`, ul(items));
  }
  return items;
};
