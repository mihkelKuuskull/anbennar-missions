// Naming the countries, provinces and events a trigger or effect talks about, as parts of sentences.

import { Data } from '../data';
import { Loc } from '../localisation';
import { humanize, locName } from '../localisation/names';
import { capFirst, code, escape, yellow } from './html';

/** A country tag (CAS, A01), but not a logic keyword */
export const isTag = (value: unknown) => /^[A-Z][A-Z0-9]{2}$/.test(String(value)) && !/^(AND|NOT|NOR|OR|YES|NO)$/.test(String(value));
export const isNum = (value: unknown) => /^-?\d+(\.\d+)?$/.test(String(value));
export const isRoot = (value: unknown) => String(value).toUpperCase() === 'ROOT';

/** Scope keywords as words in a sentence */
export const SCOPE_WORDS: Record<string, string> = { ROOT: 'us', THIS: 'this', FROM: 'From', PREV: 'the previous scope', FROMFROM: 'FromFrom', PREVPREV: 'the scope before previous', EMPEROR: 'the Emperor' };

/** A tag or scope keyword that names a country (rather than a culture, religion, …) */
export const isCountryRef = (value: unknown) => isTag(value) || !!SCOPE_WORDS[String(value)];

/** A country (tag, scope keyword, saved event target) as highlighted HTML */
export function country(value: unknown): string {
  if (value == null) {
    return '';
  }
  const text = String(value);
  if (SCOPE_WORDS[text] || SCOPE_WORDS[text.toUpperCase()]) {
    return yellow(SCOPE_WORDS[text] || SCOPE_WORDS[text.toUpperCase()]);
  }
  if (text.startsWith('event_target:')) {
    return yellow(escape(humanize(text.slice(13)))) + ' <span class="dim">(saved target)</span>';
  }
  if (isNum(text)) {
    return province(text);
  }
  if (isTag(text)) {
    const localised = Loc.raw(text);
    return yellow(localised !== undefined ? Loc.format(localised) : escape(text));
  }
  return yellow(locName(text));
}

/** A province id as highlighted HTML with its number; anything else is read as a country */
export function province(value: unknown): string {
  const text = String(value);
  if (isNum(text)) {
    const localised = Loc.raw('PROV' + text);
    // data-place: the Details panel shows it on the map when it's clicked
    return `<span class="y pl-link" data-place="province:${text}">${localised !== undefined ? Loc.format(localised) : 'province ' + text}</span>`
      + `<span class="dim"> (#${text})</span>`;
  }
  return country(text);
}

/** The kinds of map grouping a place link can name, as in data-place="area:deranne_area" */
export type PlaceKind = 'area' | 'region' | 'superregion' | 'provincegroup' | 'continent' | 'tradenode' | 'colonialregion';

/** A map grouping (area, region, trade node …) as highlighted HTML; clickable when its provinces are known */
export function place(kind: PlaceKind, key: unknown) {
  const text = String(key);
  const name = locName(text);
  return Data.placeProvinces.get(kind + ':' + text)?.length
    ? `<span class="y pl-link" data-place="${kind}:${escape(text)}">${name}</span>`
    : yellow(name);
}

/** Sentence subject with verb agreement: ROOT -> "We have", else "Castanor has" */
export const subj = (value: unknown, one: string, we: string) => isRoot(value) ? `We ${we}` : `${capFirst(country(value))} ${one}`;

/** "We gain" / "Castanor gains" */
export const who = (value: unknown) => subj(value, 'gains', 'gain');

/** "Religion is the same as ours" / "… as that of Castanor" */
export const sameAs = (value: unknown) => isRoot(value) ? yellow('ours') : 'that of ' + country(value);

export const its = (value: unknown) => isRoot(value) ? 'our' : 'its';

/** A culture or religion value: "ours" / "that of Castanor" for a country, else its name */
export const cultureOrReligion = (value: string) => isCountryRef(value) ? sameAs(value) : yellow(locName(value));

/** A generic value: a country, a number or a localised name */
export const anyValue = (value: unknown) => isCountryRef(value) ? country(value) : yellow(locName(value));

/** An event by its title, or its id when it has none */
export function eventName(id: unknown) {
  const event = Data.events.get(String(id));
  if (event && Loc.raw(event.title) !== undefined) {
    // data-event: the Details panel opens the event when it's clicked
    return `<span class="y ev-link" data-event="${escape(String(id))}">${Loc.format(Loc.raw(event.title))}</span>`;
  }
  return code(id);
}
