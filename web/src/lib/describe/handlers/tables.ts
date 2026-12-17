// Simple key = value triggers and effects, read from the tables in tables/.

import { Data } from '../../data';
import { Loc } from '../../localisation';
import { locName, papal, unitName } from '../../localisation/names';
import type { KeyNode } from '../../parser';
import type { Ctx, Handler } from '../context';
import { an, capFirst, escape, green, li, red, yellow } from '../html';
import { country, isNum } from '../subjects';
import { ADD_EFFECTS, VALUE_EFFECTS } from '../tables/effects';
import { TRIGGER_OR_EFFECT } from '../tables/either';
import { FRACTION_TRIGGERS, NUMERIC_TRIGGERS, PERCENT_POINT_TRIGGERS, SENTENCE_TRIGGERS, VALUE_TRIGGERS, YES_NO_TRIGGERS } from '../tables/triggers';
import { cmp, fmtNum, negate, round2, signed } from '../words';

export const tables: Handler = (node, ctx) => {
  if (Array.isArray(node.value)) {
    return undefined;
  }
  const value = node.value;
  const result = ctx.mode === 'trigger' ? simpleTrigger(node, value, ctx) : simpleEffect(node.key, value);
  if (result !== undefined) {
    return result;
  }
  const either = TRIGGER_OR_EFFECT[node.key];
  return either ? li(either(value, ctx)) : undefined;
};

function simpleTrigger({ key, op }: KeyNode, value: string, ctx: Ctx) {
  // <idea group>_ideas = 3: how many ideas of the group are taken
  if (/_ideas$/.test(key) && isNum(value) && Loc.raw(key) !== undefined) {
    return li(`${ctx.neg ? 'Has fewer than' : 'Has at least'} ${yellow(escape(value))} idea${value === '1' ? '' : 's'} from ${yellow(locName(key))}`);
  }
  // <advisor type> = 3: employs that advisor of at least that skill
  if (op && Data.advisorTypes && Data.advisorTypes.has(key) && isNum(value)) {
    return li(`${ctx.neg ? 'Does NOT employ' : 'Employs'} ${an(locName(key))} ${yellow(locName(key))} of skill ${yellow(escape(value))} or higher`);
  }
  // special unit counts (num_of_rajput …), named by the game
  if (/^num_of_/.test(key) && isNum(value)) {
    const unit = unitName(key);
    if (unit) {
      return li(`Has ${cmp(op, ctx.neg)} ${yellow(fmtNum(value))} ${escape(unit)}`);
    }
  }
  if (NUMERIC_TRIGGERS[key]) {
    return numericTrigger(key, op, value, ctx);
  }
  if (YES_NO_TRIGGERS[key] && (value === 'yes' || value === 'no')) {
    const holds = (value === 'yes') !== !!ctx.neg;
    // is_emperor: the mod renames the HRE ("Is the Emperor of the EoA")
    const own = key === 'is_emperor' ? Loc.raw('IS_EMPEROR') : undefined;
    const text = own ? Loc.format(own) : papal(YES_NO_TRIGGERS[key]);
    return li(holds ? text : negate(text), '', holds ? '' : 'negated');
  }
  if (VALUE_TRIGGERS[key]) {
    const text = VALUE_TRIGGERS[key](value);
    return li(ctx.neg ? negate(text) : text);
  }
  return undefined;
}

/** "Prestige at least 50" (the game's wording, no "is"), or compared with a country: "Prestige is at least that of Castanor" */
function numericTrigger(key: string, op: string, value: string, ctx: Ctx) {
  const name = papal(NUMERIC_TRIGGERS[key]);
  const comparison = cmp(op, ctx.neg);
  if (key === 'is_year') {
    return li(`The year is ${comparison} ${yellow(escape(value))}`);
  }
  if (!isNum(value) && value !== '') {
    return li(`${name} is ${ctx.neg ? 'lower than' : 'at least that of'} ${country(value)}`);
  }
  if (SENTENCE_TRIGGERS[key]) {
    return li(SENTENCE_TRIGGERS[key](comparison, fmtNum(value)));
  }
  // manpower is in thousands: the game says "Manpower at least 5k"
  if (key === 'manpower' && isNum(value)) {
    return li(`${name} ${comparison} ${yellow(fmtNum(value) + 'k')}`);
  }
  // the game: "Total army size at least 90% of the Force Limit"
  if (key === 'army_size_percentage' || key === 'navy_size_percentage') {
    return li(`Total ${key.slice(0, 4)} size ${comparison} ${yellow(fmtNum(parseFloat(value) * 100) + '%')} of the Force Limit`);
  }
  if (FRACTION_TRIGGERS.has(key)) {
    return li(`${name} ${comparison} ${yellow(fmtNum(parseFloat(value) * 100) + '%')}`);
  }
  return li(`${name} ${comparison} ${yellow(fmtNum(value) + (PERCENT_POINT_TRIGGERS.has(key) ? '%' : ''))}`);
}

function simpleEffect(key: string, value: string) {
  if (ADD_EFFECTS[key]) {
    return addEffect(key, value);
  }
  if (VALUE_EFFECTS[key]) {
    return li(capFirst(VALUE_EFFECTS[key](value)));
  }
  return undefined;
}

/** The size of a gain or loss, green when it's good for us */
const amountOf = (amount: number, invert = false) => ((amount >= 0) !== invert ? green : red)(fmtNum(Math.abs(amount)));

/** "+50 Prestige", "Gain 100 in the treasury", "Gain 2 years of income" */
function addEffect(key: string, value: string) {
  const [baseLabel, invert, mult, unit] = ADD_EFFECTS[key];
  const label = papal(baseLabel);
  if (!isNum(value)) {
    return li(`${label}: ${yellow(escape(value))}`);
  }
  const amount = parseFloat(value);
  const gainOrLose = amount >= 0 ? 'Gain' : 'Lose';
  switch (unit) {
    // "Lose 0.5 years of income", not "Lose -0.5": the verb already says which way
    case 'yoi':
      return li(`${gainOrLose} ${amountOf(amount, invert)} years of income`);
    case 'yom':
      return li(`${gainOrLose} ${amountOf(amount, invert)} years' worth of manpower`);
    case 'yos':
      return li(`${gainOrLose} ${amountOf(amount, invert)} years' worth of sailors`);
    case 'treasury':
      // no currency name: Anbennar has no ducats, and countries name their money differently
      return li(amount >= 0 ? `Gain ${green(fmtNum(value))} in the treasury` : `Lose ${red(fmtNum(-amount))} from the treasury`);
  }
  const shown = mult ? round2(amount * mult) : value;
  return li(`${signed(shown, invert, mult === 100 || unit === '%' ? '%' : '')} ${label}`);
}
