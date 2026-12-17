// What the game calls a script key: its localised name, found by trying the key variants the game uses.

import { escape, format, plain } from './format';
import { raw } from './store';

/** HTML for a £name£ text icon; sprites.hydrateIcons() fills it in */
export const icon = (name: string) => `<span class="ticon" data-icon="${escape(name)}"></span>`;

/** A script key as words, for when the game has no name for it: "has_port" -> "Has port" */
export function humanize(key: unknown) {
  const text = String(key).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The localised name of a key (culture, building, idea group, …) as HTML */
export function locName(key: unknown): string {
  if (key == null) {
    return '';
  }
  const text = String(key);
  for (const candidate of [text, text.toUpperCase(), text + '_name', text + '_title', 'building_' + text]) {
    const localised = raw(candidate);
    if (localised !== undefined && localised !== '') {
      return format(localised, { icon });
    }
  }
  // Anbennar's ancestor_X personalities often have no name of their own: use X's
  if (/^ancestor_/.test(text) && raw(text.slice(9)) !== undefined) {
    return locName(text.slice(9)) + ' (ancestor)';
  }
  return escape(humanize(text));
}

/** A mission's title as HTML */
export function missionTitle(name: string) {
  const title = raw(name + '_title');
  return title !== undefined ? format(title) : escape(humanize(name));
}

/** A ruler/heir/consort personality: the key may or may not carry _personality; see locName for ancestor_X */
export const personalityName = (value: unknown) => locName(String(value).replace(/_personality$/, '') + '_personality');

/** Special unit counts (num_of_rajput…): the game's HAVE_AT_LEAST_<UNIT>_THAN text names the unit ("War Artificer Regiments"). */
export function unitName(name: string) {
  const upper = name.replace(/^num_of_/, '').toUpperCase();
  for (const key of [upper, upper.replace(/S$/, ''), upper + 'S']) {
    const match = plain(raw(`HAVE_AT_LEAST_${key}_THAN`) || '').match(/^Have at least \S+ (.+?)\.?\s*$/);
    if (match) {
      return match[1];
    }
  }
  return null;
}

/**
 * Mods rename the Papacy (Anbennar: "Rectorate"), so English text that names it is reworded with the mod's names:
 * the Papal controller from ARE_PAPAL_CONTROLLER ("Are the Papal controller"), Papal influence from
 * PAPAL_INFLUENCE ("Rectorate Influence") and cardinals from PAPACY_ACTIVE_CARDINALS ("Active Veridicals").
 */
export function papal(text: string) {
  if (/Papal controller/.test(text)) {
    const match = plain(raw('ARE_PAPAL_CONTROLLER') || '').match(/^Are (?:the )?(.+?) controller$/i);
    if (match) {
      text = text.replace(/Papal controller/g, `${match[1]} controller`);
    }
  }
  if (/Papal influence/.test(text)) {
    const match = plain(raw('PAPAL_INFLUENCE') || '').match(/^(.+?) influence$/i);
    if (match) {
      text = text.replace(/Papal influence/g, `${match[1]} influence`);
    }
  }
  if (/\bcardinals?\b/.test(text)) {
    const match = plain(raw('PAPACY_ACTIVE_CARDINALS') || '').match(/^Active (.+?)s$/i);
    if (match) {
      text = text.replace(/\bcardinal(s?)\b/g, (_word, pl: string) => match[1].toLowerCase() + pl);
    }
  }
  return text;
}

// modifiers the engine labels with a key unrelated to their name
const ENGINE_MODIFIER_LOC: Record<string, string> = {
  global_tax_income: 'YEARLY_TAX_INCOME',
  global_colonial_growth: 'MODIFIER_COLONIAL_GROWTH',
  range: 'MODIFIER_COLONIAL_RANGE',
  province_trade_power_value: 'PROVINCE_TRADE_VALUE',
  local_autonomy: 'LOCAL_AUTONOMY_MOD',
  global_autonomy: 'GLOBAL_AUTONOMY_MOD',
  merchants: 'NUMBER_OF_MERCHANTS',
  diplomats: 'NUMBER_OF_DIPLOMATS',
  missionaries: 'NUMBER_OF_MISSIONARIES',
  prestige: 'YEARLY_PRESTIGE',
  legitimacy: 'YEARLY_LEGITIMACY',
  army_tradition: 'YEARLY_ARMY_TRADITION',
  navy_tradition: 'YEARLY_NAVY_TRADITION',
  republican_tradition: 'YEARLY_REPUBLICAN_TRADITION',
  devotion: 'YEARLY_DEVOTION',
  horde_unity: 'YEARLY_HORDE_UNITY',
  meritocracy: 'YEARLY_MERITOCRACY',
  province_trade_power_modifier: 'PROVINCE_TRADE_MODIFIER',
  local_hostile_attrition: 'HOSTILE_ATTRITION',
  local_state_maintenance_modifier: 'STATE_MAINTENANCE_MODIFIER',
  fabricate_claims_cost: 'MODIFIER_FABRICATE_CLAIMS_TIME',
  local_manpower: 'LOCAL_MANPOWER_VALUE',
};

/** The name the game shows for a modifier ("Land Morale") as HTML */
export function modifierName(key: unknown) {
  key = String(key);
  // the engine's own names for some modifiers differ from the key: heavy_ship_power -> HEAVYSHIP_POWER,
  // local_manpower_modifier -> LOCAL_MANPOWER, num_accepted_cultures -> MODIFIER_ACCEPTED_CULTURES (before the
  // trigger's own "num_accepted_cultures" text)
  // a key can also name a sentence-long explanation (DIPLOMATIC_REPUTATION): prefer a candidate that reads like a label
  let found: string | undefined;
  const upperKey = String(key).toUpperCase();
  const engine = ENGINE_MODIFIER_LOC[String(key)];
  const candidates = [
    ...(engine ? [engine] : []),
    'MODIFIER_' + upperKey,
    ...(/^NUM_/.test(upperKey) ? ['MODIFIER_' + upperKey.slice(4)] : []),
    upperKey,
    'modifier_' + key,
    key,
    upperKey.replace(/^(HEAVY|LIGHT)_SHIP_/, '$1SHIP_'),
    upperKey.replace(/_MODIFIER$/, ''),
  ];
  for (const candidate of candidates) {
    const localised = raw(candidate);
    if (localised === undefined || localised === '') {
      continue;
    }
    found ??= localised;
    if (!/\.\s*$/.test(localised)) {
      found = localised;
      break;
    }
  }
  if (found !== undefined) {
    return format(found.replace(/\$[A-Z_]+\$/g, '').trim() || found, { icon });
  }
  return escape(humanize(key));
}
