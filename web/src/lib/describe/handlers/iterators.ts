// Iterators: any_owned_province, every_subject_country, random_ally, all_core_province …

import { humanize } from '../../localisation/names';
import { PDX } from '../../parser';
import { sub, type Handler } from '../context';
import { escape, yellow } from '../html';
import { limitAndBody, scopeList } from '../limit';
import { ITERATORS } from '../tables/scopes';
import { describeBlock } from '../walk';

/** "known country" -> "known countries", "subject" -> "subjects" */
const plural = (label: string) => /[^aeiou]y$/.test(label) ? label.slice(0, -1) + 'ies' : label + 's';

export const iterators: Handler = ({ key, value }, ctx) => {
  const match = /^(any|every|random|all)_(.+)$/.exec(key);
  if (!match || !Array.isArray(value)) {
    return undefined;
  }
  const [, kind, what] = match;
  if (!ITERATORS[what] && !/province|country|subject|ally|rival|member|node|company|state|elector/.test(what)) {
    return undefined;
  }
  const label = ITERATORS[what] || humanize(what).toLowerCase();
  const scopeKind = /province|node|state/.test(what) ? 'province' : 'country';
  const { limit, body } = limitAndBody(value, ctx, scopeKind);
  const count = PDX.get(value, 'count');
  let head;
  if (kind === 'any') {
    head = ctx.neg ? `No ${label}` : count ? `At least ${yellow(escape(count))} ${count === '1' ? label : plural(label)}` : `Any ${label}`;
  } else if (kind === 'all') {
    head = ctx.neg ? `Not every ${label}` : `Every ${label}`;
  } else if (kind === 'every') {
    head = `Every ${label}`;
  } else {
    head = `A random ${label}`;
  }
  const items = describeBlock(body.filter(child => child.key !== 'count' && child.key !== 'random_limit'), sub(ctx, { neg: false, scope: scopeKind, here: undefined, foreign: scopeKind === 'country' || ctx.foreign }));
  return scopeList(head, limit, items, ctx.mode);
};
