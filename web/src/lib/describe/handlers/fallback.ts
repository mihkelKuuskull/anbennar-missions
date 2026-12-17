// Keys nothing else knows: the key's localised name (or the key as words) with its value, marked as unknown.

import { Loc } from '../../localisation';
import { humanize, locName } from '../../localisation/names';
import { sub, type Handler } from '../context';
import { escape, li, ul, yellow } from '../html';
import { anyValue, country, isCountryRef, isNum } from '../subjects';
import { cmp, fmtNum, signed } from '../words';
import { describeBlock } from '../walk';

export const fallback: Handler = ({ key, value, op }, ctx) => {
  const localised = Loc.raw(key);
  const label = localised && localised.trim() && localised.length < 60 && !/\$/.test(localised) ? Loc.format(localised) : escape(humanize(key));
  const not = ctx.neg ? 'NOT: ' : '';
  const unknown = (html: string) => li(html, '', 'unknown');

  if (Array.isArray(value)) {
    // a short block of key = value pairs is shown on one line
    const allSimple = value.every(child => child.op && !Array.isArray(child.value));
    if (allSimple && value.length && value.length <= 6) {
      const parts = value.map(child => `${escape(humanize(child.key)).toLowerCase()} ${yellow(isCountryRef(child.value) ? country(child.value) : isNum(child.value) ? fmtNum(child.value) : locName(child.value))}`);
      return unknown(`${not}${label}: ${parts.join(', ')}`);
    }
    return li(`${not}${label}:`, ul(describeBlock(value, sub(ctx, { neg: false }))), 'unknown');
  }
  if (ctx.mode === 'trigger') {
    if (value === 'yes' || value === 'no') {
      const holds = (value === 'yes') !== !!ctx.neg;
      return unknown(holds ? label : 'NOT: ' + label);
    }
    // shipyard = 3: the game says "Have at least 3 Shipyard"
    const building = ctx.scope === 'country' && isNum(value) ? Loc.raw('building_' + key) : undefined;
    if (building) {
      return li(`${ctx.neg ? 'Have fewer than' : 'Have at least'} ${yellow(fmtNum(value))} ${yellow(Loc.format(building))}`);
    }
    if (isNum(value)) {
      return unknown(`${label} is ${cmp(op, ctx.neg)} ${yellow(fmtNum(value))}`);
    }
    return unknown(`${not}${label}: ${anyValue(value)}`);
  }
  if (value === 'yes') {
    return unknown(label);
  }
  if (isNum(value)) {
    return unknown(`${label}: ${signed(value)}`);
  }
  return unknown(`${label}: ${anyValue(value)}`);
};
