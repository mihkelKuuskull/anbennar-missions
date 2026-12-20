// Scope changes: owner = { … }, capital_scope = { … }, 123 = { … }, CAS = { … }, deranne_area = { … } …

import { Data } from '../../data';
import { papal } from '../../localisation/names';
import { PDX, type Block, type PNode } from '../../parser';
import { sub, type Ctx, type Handler } from '../context';
import { code, li, ul } from '../html';
import { limitAndBody, scopeList } from '../limit';
import { country, cultureOrReligion, isNum, isTag, place, province, who, type PlaceKind } from '../subjects';
import { SCOPES } from '../tables/scopes';
import { describeBlock } from '../walk';

export const scopes: Handler = (node, ctx) => {
  const { key, value } = node;
  if (!Array.isArray(value)) {
    return undefined;
  }
  // area = { … } / region = { … }: the provinces in the same area or region as this one
  if (key === 'area' || key === 'region') {
    const type = String(PDX.get(value, 'type') || '').toLowerCase();
    const { limit, body } = limitAndBody(value, ctx, 'province');
    const head = ctx.mode === 'trigger' ? `${type === 'all' ? 'Every' : 'Any'} province in the same ${key}` : `Every province in the same ${key}`;
    const items = describeBlock(body, sub(ctx, { neg: false, scope: 'province', here: undefined }));
    return scopeList((ctx.neg ? 'NOT: ' : '') + head, limit, items, ctx.mode);
  }
  const target = scopeTarget(key);
  if (target) {
    // in another country's scope its capital is just "Capital"; ROOT is us again, another country is someone else
    const label = key === 'capital_scope' && ctx.foreign ? 'Capital' : target.label;
    const foreign = key === 'ROOT' ? false : target.scope === 'country' && key !== 'THIS' && key !== 'PREV' && key !== 'FROM' ? true : ctx.foreign;
    const items = describeBlock(value, sub(ctx, { neg: false, scope: target.scope ?? ctx.scope, here: isNum(key) ? key : undefined, foreign }));
    return li(`<span class="scope">${label}${ctx.neg ? ' (must NOT):' : ':'}</span>`, ul(items));
  }
  if (isMapGroup(key)) {
    return mapGroup(key, value, ctx);
  }
  return undefined;
};

/** The label of a scope key and what it changes the scope to (undefined: unchanged), or null */
function scopeTarget(key: string): { label: string; scope?: string } | null {
  if (SCOPES[key]) {
    return { label: papal(SCOPES[key]), scope: key !== 'ROOT' && /province|capital|location|sea_zone/.test(key) ? 'province' : 'country' };
  }
  if (key.startsWith('event_target:')) {
    return { label: `Saved target ${code(key.slice(13))}` };
  }
  if (isNum(key)) {
    return { label: province(key), scope: 'province' };
  }
  if (isTag(key)) {
    return { label: country(key), scope: 'country' };
  }
  return null;
}

const isMapGroup = (key: string) => Data.areas.has(key) || Data.regions.has(key) || Data.superregions.has(key) || Data.provincegroups.has(key)
  || Data.continents.has(key) || Data.tradenodes.has(key) || Data.colonialRegions.has(key);

/** Which kind of grouping a map group key is (areas first, as the game looks them up) */
const placeKind = (key: string): PlaceKind => Data.areas.has(key) ? 'area' : Data.regions.has(key) ? 'region' : Data.superregions.has(key) ? 'superregion'
  : Data.provincegroups.has(key) ? 'provincegroup' : Data.continents.has(key) ? 'continent' : Data.tradenodes.has(key) ? 'tradenode' : 'colonialregion';

/** deranne_area = { … }: every province in an area, region, trade node … */
function mapGroup(key: string, value: Block, ctx: Ctx) {
  // the game capitalises these: "Deranne Area", "Businor Region"
  const kind = Data.areas.has(key) ? 'Area' : Data.regions.has(key) ? 'Region' : Data.superregions.has(key) ? 'Super-region' : Data.tradenodes.has(key) ? 'Trade Node' : '';
  const type = String(PDX.get(value, 'type') || '').toLowerCase();
  const name = place(placeKind(key), key) + (kind ? ' ' + kind : '');
  const { limit, body } = limitAndBody(value, ctx, 'province');
  const only: PNode | undefined = !limit && body.length === 1 && !Array.isArray(body[0].value) ? body[0] : undefined;
  if (ctx.mode === 'effect' && only) {
    // a claim on every province of an area/region: the game says "X gains a permanent claim on Y Region."
    if (/^add_(permanent_)?claim$/.test(only.key)) {
      return li(`${who(String(only.value))} a ${only.key === 'add_claim' ? '' : 'permanent '}claim on ${name}`);
    }
    // likewise "Culture in Mushroom Forest Region will become Dugui'hí."
    if (/^change_(culture|religion)$/.test(only.key)) {
      return li(`${only.key === 'change_culture' ? 'Culture' : 'Religion'} in ${name} becomes ${cultureOrReligion(String(only.value))}`);
    }
  }
  let head;
  if (ctx.mode === 'trigger') {
    head = ctx.neg ? (type === 'all' ? `Not every province in ${name}` : `No province in ${name}`) : (type === 'all' ? `Every province in ${name}` : `Any province in ${name}`);
  } else {
    head = `Every province in ${name}`;
  }
  const items = describeBlock(body, sub(ctx, { neg: false, scope: 'province', here: undefined }));
  return scopeList(head, limit, items, ctx.mode);
}
