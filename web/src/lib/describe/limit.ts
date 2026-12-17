// Blocks with a limit = { … } (if, iterators, scopes): the limit as conditions, the rest as the body.

import type { PNode } from '../parser';
import { sub, type Ctx, type Mode, type Val } from './context';
import { li, ul } from './html';
import { country, isTag } from './subjects';
import { describeBlock } from './walk';

const limitNodes = (value: PNode[]) => value.flatMap(node => node.key.toLowerCase() === 'limit' && Array.isArray(node.value) ? node.value : []);

/** The limit as a condition list (HTML, or '' without one), and the other nodes */
export function limitAndBody(value: Val, ctx: Ctx, scopeKind?: string) {
  if (!Array.isArray(value)) {
    return { limit: '', body: [] };
  }
  const limit = limitNodes(value);
  const body = value.filter(node => node.key.toLowerCase() !== 'limit' && !(node.key === 'type' && /^(all|any)$/i.test(String(node.value))));
  const limitHtml = limit.length ? ul(describeBlock(limit, sub(ctx, { mode: 'trigger', neg: false, scope: scopeKind || ctx.scope, foreign: scopeKind === 'country' || ctx.foreign })), 'cond') : '';
  return { limit: limitHtml, body };
}

/** A short limit written on one line ("Castanor and Dameria both exist"), or null */
export function inlineLimit(value: Val) {
  if (!Array.isArray(value)) {
    return null;
  }
  const limit = limitNodes(value).filter(node => node.op);
  if (!limit.length || limit.length > 4) {
    return null;
  }
  if (limit.every(node => node.key === 'exists' && isTag(node.value))) {
    const names = limit.map(node => country(node.value));
    return (names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]) + (names.length === 1 ? ' exists' : names.length === 2 ? ' both exist' : ' all exist');
  }
  return null;
}

/** "Every owned province where: <limit> must: <items>" */
export function scopeList(head: string, limit: string, items: string[], mode: Mode) {
  const then = limit && items.length ? `<div class="then">${mode === 'trigger' ? 'must:' : 'gets:'}</div>` : '';
  return li(`<span class="scope">${head}${limit ? ' where:' : ':'}</span>`, limit + then + ul(items));
}
