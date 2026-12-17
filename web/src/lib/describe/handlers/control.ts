// Control flow: if / else_if / else, limit, random_list, random, for / while and trigger_switch.

import { Loc } from '../../localisation';
import { humanize, icon, locName } from '../../localisation/names';
import { PDX, type Block, type PNode, type Value } from '../../parser';
import { asBlock, sub, type Ctx, type Handler } from '../context';
import { code, escape, li, ul, yellow } from '../html';
import { inlineLimit, limitAndBody } from '../limit';
import { isNum } from '../subjects';
import { describeBlock } from '../walk';

const heading = (text: string) => `<span class="logic">${text}</span>`;

export const control: Handler = (node, ctx, siblings, index) => {
  const { key, value } = node;
  const onlyIf = () => li(heading('Only if:'), ul(describeBlock(value, sub(ctx, { mode: 'trigger', neg: false })), 'cond'));

  if ((key === 'for' || key === 'while') && Array.isArray(value) && (PDX.get(value, 'amount') || PDX.get(value, 'count')) && PDX.get(value, 'effect') !== undefined) {
    return repeatEffect(value, ctx);
  }
  if (key === 'trigger_switch' && Array.isArray(value)) {
    return triggerSwitch(value, ctx);
  }
  if (ctx.mode === 'effect' && (key === 'trigger' || key === 'potential' || key === 'allow') && Array.isArray(value)) {
    return onlyIf();
  }
  if (key === 'limit') {
    return onlyIf();
  }
  if (key === 'if' || key === 'else_if' || key === 'else') {
    return ifElse(node, ctx, siblings, index);
  }
  if (key === 'random_list') {
    return randomList(value, ctx);
  }
  if (key === 'random' && Array.isArray(value)) {
    const chance = PDX.get(value, 'chance');
    const items = describeBlock(value.filter(child => child.key !== 'chance' && child.key !== 'modifier'), sub(ctx, {}));
    return li(heading(`${chance ? yellow(escape(chance) + '%') + ' chance of' : 'A random chance of'}:`), ul(items));
  }
  if (key === 'while' || key === 'for') {
    const { limit, body } = limitAndBody(value, ctx);
    return li(heading(`Repeat${limit ? ' while:' : ':'}`), limit + ul(describeBlock(body.filter(child => child.key !== 'count'), sub(ctx, {}))));
  }
  return undefined;
};

/** for = { amount = 3 effect = "…" }: the effect repeated */
function repeatEffect(value: Block, ctx: Ctx) {
  const amount = PDX.get(value, 'amount') || PDX.get(value, 'count');
  let effect = PDX.get(value, 'effect');
  if (typeof effect === 'string') {
    try {
      effect = PDX.parse(effect);
    } catch {
      effect = [];
    }
  }
  return li(heading(`Repeat ${yellow(escape(amount))} times:`), ul(describeBlock(effect, sub(ctx, {}))));
}

/** trigger_switch = { on_trigger = has_country_flag  a = { … }  b = { … } } */
function triggerSwitch(value: Block, ctx: Ctx) {
  const on = PDX.get(value, 'on_trigger');
  const cases = value.filter(child => Array.isArray(child.value));
  const caseName = (child: PNode) => child.key === 'fallback' ? 'Otherwise' : yellow(on === 'has_country_flag' || /flag/.test(String(on || '')) ? code(child.key) : locName(child.key));
  return li(heading(`Depending on ${escape(humanize(on || '?')).toLowerCase()}:`), ul(cases.map(child =>
    li(`${caseName(child)}:`, ul(describeBlock(child.value, sub(ctx, {})))))));
}

function ifElse(node: PNode, ctx: Ctx, siblings: Block, index: number) {
  const { key, value } = node;
  // if = { limit = {…} custom_tooltip = X_yes_tt } else = { custom_tooltip = X_no_tt }, where both say the same thing
  // apart from a £yes£/£no£ mark: the game shows just that one line, so the viewer does too (without the mark,
  // which needs a save, and without the limit, which the tooltip already puts in words)
  if (ctx.mode === 'effect' && key === 'if') {
    const pair = tooltipPair(value, siblings[index + 1], ctx);
    if (pair) {
      return pair;
    }
  }
  if (ctx.mode === 'effect' && key === 'else' && siblings[index - 1]?.key.toLowerCase() === 'if' && tooltipPair(siblings[index - 1].value, node, ctx)) {
    return null;
  }
  const { limit, body } = limitAndBody(value, ctx);
  const bodyHtml = ul(describeBlock(body, sub(ctx, {})));
  // nothing visible happens (if = { limit = {…} hidden_effect = {…} }): the game shows nothing, unless an
  // else after it needs this branch's condition to make sense
  const elseFollows = /^else(_if)?$/i.test(siblings[index + 1]?.key ?? '');
  if (!bodyHtml && (!limit || !elseFollows)) {
    return null;
  }
  const inline = inlineLimit(value);
  if (inline) {
    return li(`${heading(key === 'if' ? 'If' : 'Otherwise, if')} ${inline}${heading(':')}`, bodyHtml, 'ifblock');
  }
  const head = key === 'if' ? 'If:' : key === 'else_if' ? 'Otherwise, if:' : 'Otherwise:';
  return li(heading(head), limit + (limit ? '<div class="then">then:</div>' : '') + bodyHtml, 'ifblock');
}

/**
 * The lines to show for an if + else pair whose branches are the same custom tooltips but for a £yes£/£no£
 * mark, or null
 */
function tooltipPair(ifValue: Value | null, next: PNode | undefined, ctx: Ctx) {
  if (!next || next.key.toLowerCase() !== 'else' || !Array.isArray(ifValue) || !Array.isArray(next.value)) {
    return null;
  }
  const tooltipKeys = (nodes: Block) => {
    const shown = nodes.filter(child => child.key.toLowerCase() !== 'limit' && !(/^hidden_(effect|trigger)$/i.test(child.key) && !ctx.opts.showHidden));
    return shown.length && shown.every(child => child.key.toLowerCase() === 'custom_tooltip' && typeof child.value === 'string' && Loc.raw(child.value) !== undefined)
      ? shown.map(child => String(child.value)) : null;
  };
  const ifKeys = tooltipKeys(ifValue), elseKeys = tooltipKeys(next.value);
  if (!ifKeys || !elseKeys || ifKeys.length !== elseKeys.length) {
    return null;
  }
  const unmarked = (key: string) => String(Loc.raw(key)).replace(/[£¤](yes|no)[£¤]\s*/gi, '');
  if (!ifKeys.every((key, i) => Loc.plain(unmarked(key)).trim() === Loc.plain(unmarked(elseKeys[i])).trim())) {
    return null;
  }
  return ifKeys.map(key => li(Loc.format(unmarked(key), { icon }), '', 'custom'));
}

/** random_list = { 25 = { … } 75 = { … } }: each option with its chance */
function randomList(value: Value, ctx: Ctx) {
  const options = asBlock(value).filter(child => Array.isArray(child.value) && isNum(child.key));
  const total = options.reduce((sum, child) => sum + parseFloat(child.key), 0) || 1;
  return li(heading('One of the following at random:'), ul(options.map(option => {
    const children = asBlock(option.value).filter(child => child.key !== 'modifier');
    return li(`${yellow(Math.round(parseFloat(option.key) / total * 100) + '%')} chance:`, ul(describeBlock(children, sub(ctx, {}))));
  })));
}
