// AND, OR, NOT, NOR, NAND and calc_true_if.

import { Loc } from '../../localisation';
import { icon } from '../../localisation/names';
import { PDX, type PNode, type Value } from '../../parser';
import { asBlock, sub, type Ctx, type Handler } from '../context';
import { capFirst, escape, li, ul, yellow } from '../html';
import { describeBlock } from '../walk';

const heading = (text: string) => `<span class="logic">${text}</span>`;

export const logic: Handler = ({ key, value }, ctx) => {
  const plain = sub(ctx, { neg: false });
  switch (key) {
    case 'AND':
      if (ctx.neg) {
        return li('Not all of the following are true:', ul(describeBlock(value, plain)));
      }
      return describeBlock(value, ctx);

    case 'OR': {
      if (ctx.neg) {
        return li('None of the following are true:', ul(describeBlock(value, plain)));
      }
      // an AND directly inside an OR is one alternative: keep it grouped
      const inner = sub(ctx, {});
      const items = asBlock(value).flatMap(child => /^and$/i.test(child.key) && Array.isArray(child.value)
        ? [li(heading('All of the following:'), ul(describeBlock(child.value, sub(inner, {}))))]
        : describeBlock([child], inner));
      return li(heading('At least one of:'), ul(items));
    }

    case 'NOT':
    case 'NOR': {
      if (ctx.neg) {
        return describeBlock(value, plain);
      }
      const children = asBlock(value).filter(child => child.op);
      const only = children.length === 1 ? children[0] : null;
      if (only?.key === 'OR' && Array.isArray(only.value)) {
        return li(heading('None of the following:'), ul(describeBlock(only.value, plain)));
      }
      if (only?.key === 'AND' && Array.isArray(only.value)) {
        return li(heading('Not all of the following:'), ul(describeBlock(only.value, plain)));
      }
      if (only) {
        return describeBlock(children, sub(ctx, { neg: true }));
      }
      return li(heading('None of the following:'), ul(describeBlock(value, plain)));
    }

    case 'NAND':
      return li(heading('Not all of the following:'), ul(describeBlock(value, plain)));

    case 'calc_true_if':
      return calcTrueIf(value, ctx);
  }
  return undefined;
};

/** "At least 2 of the following:", or the game's own sentence when the block has a desc */
function calcTrueIf(value: Value, ctx: Ctx) {
  const amount = PDX.get(value, 'amount') || '1';
  const desc = PDX.get(value, 'desc');
  // with a desc the game shows "At least N<desc>" instead of the list. A desc that starts on
  // its own line ("\nHave 2 Allies that…") is a full sentence that already says the number.
  const descText = desc ? Loc.raw(desc) : undefined;
  if (descText !== undefined) {
    const script = ctx.opts.showHidden ? ul(describeBlock(asBlock(value).filter(child => child.key !== 'amount' && child.key !== 'desc'), sub(ctx, {})), 'hidden') : '';
    const alone = /^\s*\\n/.test(descText);
    const body = Loc.format(descText.replace(/^(\\n|\s)+/, ''), { icon });
    const text = alone ? capFirst(body) : `At least ${yellow(escape(amount))}${/^[:,]/.test(descText.trim()) ? '' : ' '}${body}`;
    return li(ctx.neg ? 'NOT: ' + text : text, script, 'custom');
  }
  const rest = asBlock(value).filter(child => child.key !== 'amount');
  // one all_subject_country = { … } inside: it counts the subjects that meet the conditions, like
  // any_subject_country = { count = N … } (the game: "At least 4: All subject countries: …")
  const each = rest.length === 1 && Array.isArray(rest[0].value) ? /^(?:all|every|any)_(.+)$/.exec(rest[0].key) : null;
  if (each) {
    const counted: PNode = { key: 'any_' + each[1], op: '=', value: [{ key: 'count', op: '=', value: amount }, ...asBlock(rest[0].value)] };
    return describeBlock([counted], ctx);
  }
  return li(heading(`At least ${yellow(escape(amount))} of the following:`), ul(describeBlock(rest, sub(ctx, {}))));
}
