// Text the script shows instead of (or hides from) the game's own reading: custom tooltips and hidden blocks.

import { Loc } from '../../localisation';
import { icon } from '../../localisation/names';
import { PDX, type Value } from '../../parser';
import { asBlock, sub, type Ctx, type Handler } from '../context';
import { capFirst, code, li, ul } from '../html';
import { describeBlock } from '../walk';

export const tooltips: Handler = ({ key, value }, ctx) => {
  switch (key) {
    case 'hidden_effect':
    case 'hidden_trigger':
      if (!ctx.opts.showHidden) {
        return null;
      }
      return li('<span class="hidden-h">Hidden:</span>', ul(describeBlock(value, sub(ctx, {})), 'hidden'));

    case 'custom_tooltip':
      return Array.isArray(value) ? describeBlock(value, ctx) : customTooltip(value, ctx);

    case 'custom_trigger_tooltip': {
      const tooltip = PDX.get(value, 'tooltip');
      const tooltipText = tooltip != null ? Loc.raw(tooltip) : undefined;
      const text = tooltip == null ? 'Custom condition' : tooltipText !== undefined ? capFirst(Loc.format(tooltipText, { icon })) : code(tooltip);
      const script = ctx.opts.showHidden ? ul(describeBlock(asBlock(value).filter(child => child.key !== 'tooltip'), sub(ctx, {})), 'hidden') : '';
      return li(ctx.neg ? 'NOT: ' + text : text, script, 'custom');
    }

    case 'tooltip':
      // a tooltip block is shown in the tooltip but not executed
      return Array.isArray(value) ? describeBlock(value, ctx) : null;

    case 'desc':
      return null;
  }
  return undefined;
};

/** custom_tooltip = KEY: the localised text, with [This.GetName] filled in where it can be */
function customTooltip(value: Value, ctx: Ctx) {
  let raw = Loc.raw(value);
  // in a named province's scope, [This.GetName] is that province ("…the Center of Trade in Toarnaire")
  const here = ctx.here !== undefined ? Loc.raw('PROV' + ctx.here) : undefined;
  if (raw !== undefined && here) {
    raw = raw.replace(/\[(?:This\.)?GetName\]/gi, '§Y' + here + '§!');
  } else if (raw !== undefined && ctx.scope === 'province') {
    raw = raw.replace(/\[(?:This\.)?GetName\]/gi, 'this province');
  }
  // "[Root.GetName] gains…" reads "our country gains…": still a sentence, so capitalise it
  return li(raw !== undefined ? capFirst(Loc.format(raw, { icon })) : code(value), '', 'custom');
}
