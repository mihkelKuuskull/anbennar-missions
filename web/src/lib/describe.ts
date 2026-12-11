// Turns EU4 trigger/effect script into readable English (as HTML lists).
import { PDX, type Block, type PNode, type Value } from './parser';
import { Loc } from './localisation';
import { Data, type ScriptedDef } from './data';

/** Reading a block as conditions (trigger) or as things that happen (effect) */
export type Mode = 'trigger' | 'effect';
export interface DescribeOptions {
  /** show hidden_effect / hidden_trigger contents and the script behind custom tooltips */
  showHidden?: boolean;
  /** label expanded scripted triggers / effects with their name */
  markScripted?: boolean;
  /** show modifier descriptions under their effects */
  showModDesc?: boolean;
  /** 'country' or 'province': what the block is read in */
  scope?: string;
}
interface Ctx {
  mode: Mode; neg: boolean; depth: number; scope: string; opts: DescribeOptions;
  /** the province id when the scope is one named province, for [This.GetName] in its tooltips */
  here?: string;
}
/** What describing one node gives: one <li>, several, or nothing */
type Out = string | string[] | null | undefined;
/** A node value, or something that may be a block */
type Val = Value | null | undefined;
type Special = (value: Value, ctx: Ctx, node: PNode) => Out;

/** The table without its empty entries (entries left in to note that a key is deliberately not listed) */
/** A value's children: none unless it's a block */
const asBlock = (value: Value | null | undefined) => Array.isArray(value) ? value : [];

function dropEmpty<T>(table: Record<string, T | null | undefined | ''>) {
  for (const key of Object.keys(table)) {
    if (!table[key]) {
      delete table[key];
    }
  }
  return table as Record<string, T>;
}

export const Describe = (() => {
  const escape = (text: unknown) => Loc.escape(text);
  const icon = (name: string) => `<span class="ticon" data-icon="${escape(name)}"></span>`;
  const yellow = (text: unknown) => `<span class="y">${text}</span>`;
  const green = (text: unknown) => `<span class="g">${text}</span>`;
  const red = (text: unknown) => `<span class="r">${text}</span>`;
  const code = (text: unknown) => `<code>${escape(text)}</code>`;

  // ---------- naming helpers ----------
  function humanize(key: unknown) {
    const text = String(key).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function locName(key: unknown): string {
    if (key == null) {
      return '';
    }
    const text = String(key);
    for (const candidate of [text, text.toUpperCase(), text + '_name', text + '_title', 'building_' + text]) {
      const localised = Loc.raw(candidate);
      if (localised !== undefined && localised !== '') {
        return Loc.format(localised, { icon: icon });
      }
    }
    // Anbennar's ancestor_X personalities often have no name of their own: use X's
    if (/^ancestor_/.test(text) && Loc.raw(text.slice(9)) !== undefined) {
      return locName(text.slice(9)) + ' (ancestor)';
    }
    return escape(humanize(text));
  }
  const isTag = (value: unknown) => /^[A-Z][A-Z0-9]{2}$/.test(String(value)) && !/^(AND|NOT|NOR|OR|YES|NO)$/.test(String(value));
  const isNum = (value: unknown) => /^-?\d+(\.\d+)?$/.test(String(value));
  const SCOPE_WORDS: Record<string, string> = { ROOT: 'us', THIS: 'this', FROM: 'From', PREV: 'the previous scope', FROMFROM: 'FromFrom', PREVPREV: 'the scope before previous' };
  function country(value: unknown): string {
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

  function province(value: unknown): string {
    const text = String(value);
    if (isNum(text)) {
      const localised = Loc.raw('PROV' + text);
      return yellow(localised !== undefined ? Loc.format(localised) : 'province ' + text) + `<span class="dim"> (#${text})</span>`;
    }
    return country(text);
  }
  const an = (word: unknown) => /^[aeiou]/i.test(String(word).replace(/<[^>]+>/g, '')) ? 'an' : 'a';
  // ruler/heir/consort personality: the key may or may not carry _personality; see locName for ancestor_X
  const personalityName = (value: unknown) => locName(String(value).replace(/_personality$/, '') + '_personality');
  // sentence subject with verb agreement: ROOT -> "We have", else "Castanor has"
  const subj = (value: unknown, one: string, we: string) => isRoot(value) ? `We ${we}` : `${capFirst(country(value))} ${one}`;
  const isRoot = (value: unknown) => String(value).toUpperCase() === 'ROOT';
  // upper-case the first visible letter of an HTML fragment ("[Root.Monarch.GetName] is…" -> "Our ruler is…")
  const capFirst = (html: unknown) => String(html).replace(/^((?:<[^>]*>|\s)*)([a-z])/, (match, prefix: string, letter: string) => prefix + letter.toUpperCase());
  // Special unit counts (num_of_rajput…): the game's HAVE_AT_LEAST_<UNIT>_THAN text names the unit ("War Artificer Regiments").
  function unitName(name: string) {
    const upper = name.replace(/^num_of_/, '').toUpperCase();
    for (const key of [upper, upper.replace(/S$/, ''), upper + 'S']) {
      const match = Loc.plain(Loc.raw(`HAVE_AT_LEAST_${key}_THAN`) || '').match(/^Have at least \S+ (.+?)\.?\s*$/);
      if (match) {
        return match[1];
      }
    }
    return null;
  }

  // Mods rename the Papacy (Anbennar: "Rectorate"); take the name from ARE_PAPAL_CONTROLLER ("Are the Papal controller").
  // Same for Papal influence: PAPAL_INFLUENCE ("Rectorate Influence").
  // Same for cardinals: PAPACY_ACTIVE_CARDINALS ("Active Veridicals").
  function papal(text: string) {
    if (/Papal controller/.test(text)) {
      const match = Loc.plain(Loc.raw('ARE_PAPAL_CONTROLLER') || '').match(/^Are (?:the )?(.+?) controller$/i);
      if (match) {
        text = text.replace(/Papal controller/g, `${match[1]} controller`);
      }
    }
    if (/Papal influence/.test(text)) {
      const match = Loc.plain(Loc.raw('PAPAL_INFLUENCE') || '').match(/^(.+?) influence$/i);
      if (match) {
        text = text.replace(/Papal influence/g, `${match[1]} influence`);
      }
    }
    if (/\bcardinals?\b/.test(text)) {
      // PAPACY_ACTIVE_CARDINALS: "Active Cardinals" (Anbennar: "Active Veridicals")
      const match = Loc.plain(Loc.raw('PAPACY_ACTIVE_CARDINALS') || '').match(/^Active (.+?)s$/i);
      if (match) {
        text = text.replace(/\bcardinal(s?)\b/g, (_word, pl: string) => match[1].toLowerCase() + pl);
      }
    }
    return text;
  }
  // "Religion is the same as ours" / "… as that of Castanor"
  const sameAs = (value: unknown) => isRoot(value) ? yellow('ours') : 'that of ' + country(value);
  const its = (value: unknown) => isRoot(value) ? 'our' : 'its';
  function fmtNum(value: unknown) {
    const num = parseFloat(String(value));
    if (isNaN(num)) {
      return escape(value);
    }
    return String(Math.round(num * 1000) / 1000);
  }

  function signed(value: unknown, invert = false, suffix = '') {
    const num = parseFloat(String(value));
    if (isNaN(num)) {
      return yellow(escape(value));
    }
    const text = (num > 0 ? '+' : '') + fmtNum(value) + suffix;
    return (num >= 0) !== invert ? green(text) : red(text);
  }

  function days(amount: unknown) {
    const num = parseInt(String(amount));
    if (isNaN(num)) {
      return escape(amount);
    }
    if (num < 0) {
      return 'until the end of the game';
    }
    if (num % 365 === 0) {
      return `${num / 365} year${num === 365 ? '' : 's'}`;
    }
    if (num >= 365) {
      return `${(num / 365).toFixed(1)} years`;
    }
    if (num % 30 === 0) {
      return `${num / 30} month${num === 30 ? '' : 's'}`;
    }
    return `${num} days`;
  }

  function duration(block: Val) {
    const durationValue = PDX.get(block, 'duration'), years = PDX.get(block, 'years'), months = PDX.get(block, 'months'), dd = PDX.get(block, 'days');
    if (years != null) {
      return `${fmtNum(years)} years`;
    }
    // whole years read as years, like the game ("This Casus Belli will last for 10 years")
    if (months != null) {
      return Number(months) % 12 === 0 && Number(months) > 0 ? `${Number(months) / 12} year${Number(months) === 12 ? '' : 's'}` : `${fmtNum(months)} months`;
    }
    if (dd != null) {
      return days(dd);
    }
    if (durationValue != null) {
      return days(durationValue);
    }
    return null;
  }

  /** " for 0.0% of the cost, and 25.0% of the time" (both default to the full amount) */
  function costAndTime(value: Val) {
    const pct = (fraction: unknown) => yellow((parseFloat(String(fraction ?? 1)) * 100).toFixed(1) + '%');
    return ` for ${pct(PDX.get(value, 'cost'))} of the cost, and ${pct(PDX.get(value, 'speed'))} of the time`;
  }

  /** ' for 10 years', ' until the end of the game' or '' */
  function forDuration(block: Val) {
    const durationText = duration(block);
    return !durationText ? '' : durationText === days(-1) ? ' ' + durationText : ` for ${yellow(durationText)}`;
  }

  // comparison words for numeric triggers (EU4 '=' means '>=')
  function cmp(op: string | null, neg?: boolean) {
    let word = ({ '=': 'at least', '>=': 'at least', '>': 'more than', '<': 'less than', '<=': 'at most', '!=': 'not', '?=': 'at least' } as Record<string, string>)[op ?? ''] || 'at least';
    if (neg) {
      word = ({ 'at least': 'less than', 'more than': 'at most', 'less than': 'at least', 'at most': 'more than', 'not': 'exactly' } as Record<string, string>)[word];
    }
    return word;
  }

  function negate(text: string) {
    const rules: [RegExp, string][] = [
      [/^Is /, 'Is NOT '], [/^Are /, 'Are NOT '], [/^Was /, 'Was NOT '], [/^Has /, 'Does NOT have '], [/^Have /, 'Do NOT have '],
      [/^Owns /, 'Does NOT own '], [/^Controls /, 'Does NOT control '], [/^Can /, 'Can NOT '], [/^Knows /, 'Does NOT know '],
      [/^Uses /, 'Does NOT use '], [/^Employs /, 'Does NOT employ '], [/^Borders /, 'Does NOT border '],
    ];
    for (const [re, rep] of rules) {
      if (re.test(text)) {
        return text.replace(re, rep);
      }
    }
    return 'NOT: ' + text;
  }

  // ---------- modifiers ----------
  const BAD_WHEN_POSITIVE = /(cost|unrest|autonomy|war_exhaustion|aggressive_expansion|inflation|liberty_desire|corruption|attrition_for_enemies_never|_decay|interest|devastation|years_of_nationalism|harsh_treatment_cost|stability_cost|time_to_fabricate|reduced_liberty|core_creation|ae_impact|warscore_cost|^global_heretic_missionary|enemy_core_creation_never|hostile_attrition_never|monthly_militarized_society_never|local_hostile_attrition_never|rebel_support|tolerance_heretic_never|fort_maintenance|diplomatic_annexation_cost|culture_conversion_cost|religious_unity_never|build_time|recruitment_time|shipbuilding_time|province_warscore_cost|overextension|nationalism|missionary_maintenance_cost|church_power_cost|leader_cost|unjustified_demands)/;
  const GOOD_EXCEPT = /(hostile_attrition|attrition_for_enemies|local_hostile_attrition|enemy_core_creation|local_core_creation_never_bad)/;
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
  };
  function modifierName(key: unknown) {
    key = String(key);
    // the engine's own names for some modifiers differ from the key: heavy_ship_power -> HEAVYSHIP_POWER,
    // local_manpower_modifier -> LOCAL_MANPOWER, num_accepted_cultures -> MODIFIER_ACCEPTED_CULTURES (before the
    // trigger's own "num_accepted_cultures" text)
    // a key can also name a sentence-long explanation (DIPLOMATIC_REPUTATION): prefer a candidate that reads like a label
    let found: string | undefined;
    const upperKey = String(key).toUpperCase();
    const engine = ENGINE_MODIFIER_LOC[String(key)];
    for (const candidate of [...(engine ? [engine] : []), 'MODIFIER_' + upperKey,...(/^NUM_/.test(upperKey) ? ['MODIFIER_' + upperKey.slice(4)] : []), upperKey,'modifier_' + key, key, upperKey.replace(/^(HEAVY|LIGHT)_SHIP_/, '$1SHIP_'), upperKey.replace(/_MODIFIER$/, '')]) {
      const localised = Loc.raw(candidate);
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
      return Loc.format(found.replace(/\$[A-Z_]+\$/g, '').trim() || found, { icon: icon });
    }
    return escape(humanize(key));
  }

  function isPercentModifier(key: string, value: unknown) {
    const num = parseFloat(String(value));
    if (/^(yearly_army_professionalism|yearly_karma_decay)$/.test(key)) {
      return true;
    }
    // flat amounts the game shows without a percent sign ("Merchant Trade Power: +10.00", "Monthly Autonomy Change: -0.05")
    if (/^(placed_merchant_power|(country|monarch)_(admin|diplomatic|military)_power|war_exhaustion|local_autonomy|global_autonomy|local_governing_cost_increase|(local_)?own_coast_naval_combat_bonus|local_defender_dice_roll_bonus|movement_speed_in_fleet_modifier|candidate_random_bonus|interest)$/.test(key)) {
      return false;
    }
    if (/(_modifier|_efficiency|_cost|_chance|_speed|discipline|morale|_size|_time|interest|power$|_damage|_combat_ability|_reduction|_impact|tolerance_of_heathens_never|_bonus|_increase|_weight|_multiplier)$/.test(key) && !/(^tolerance|^max_|^trade_goods_size$|^(monthly|yearly)_(?!.*_modifier$)|_slots|^global_unrest|^local_unrest|^prestige$|^legitimacy$|^diplomats$|^merchants$|^colonists$|^missionaries$)/.test(key)) {
      return true;
    }
    // monthly/yearly gains are flat amounts ("Monthly Vainglory: +0.30", "Yearly Corruption: +0.10"),
    // except army professionalism (shown as "+0.5%") and karma/paragonhood decay (a share of the current value)
    if (/^(monthly|yearly)_/.test(key)) {
      return false;
    }
    return Math.abs(num) < 1 && !Number.isInteger(num);
  }

  function modifierLines(block: Val) {
    if (!Array.isArray(block)) {
      return [];
    }
    const out: string[] = [], last: string[] = [];
    for (const node of block) {
      if (!node.op || Array.isArray(node.value)) {
        continue;
      }
      if (/^(picture|religion|secondary_religion|is_bad|desc|icon|monarch_power|allow_only_[a-z_]+)$/.test(node.key)) {
        continue;
      }
      // is_<unit>_modifier = yes limits the modifier to one unit type: the game says so in a line at the end
      const only = /^is_([a-z_]+)_modifier$/.exec(node.key);
      const onlyLoc = only && node.value === 'yes' ? Loc.raw(`ONLY_${only[1].toUpperCase()}_MODIFIER`) : undefined;
      if (onlyLoc) {
        last.push(Loc.format(onlyLoc, { icon: icon }));
        continue;
      }
      if (node.value === 'yes' || node.value === 'no') {
        out.push(`${modifierName(node.key)}: ${yellow(node.value === 'yes' ? 'Yes' : 'No')}`);
        continue;
      }
      if (!isNum(node.value)) {
        continue;
      }
      const pct = isPercentModifier(node.key, node.value);
      const val = pct ? parseFloat(node.value) * 100 : parseFloat(node.value);
      const bad = BAD_WHEN_POSITIVE.test(node.key) && !GOOD_EXCEPT.test(node.key);
      out.push(`${modifierName(node.key)}: ${signed(String(Math.round(val * 100) / 100), bad, pct ? '%' : '')}`);
    }
    return out.concat(last);
  }

  function modifierBlock(name: unknown, ctx?: Ctx) {
    const mb = Data.modifiers.get(String(name));
    const lines = mb ? modifierLines(mb) : [];
    const desc = Loc.raw('desc_' + name) || Loc.raw(name + '_desc');
    let html = '';
    if (lines.length) {
      html += '<ul class="mods">' + lines.map(line => `<li>${line}</li>`).join('') + '</ul>';
    }
    if (desc && ctx && ctx.opts.showModDesc) {
      html += `<div class="moddesc">${Loc.format(desc, { icon: icon })}</div>`;
    }
    return html;
  }

  // ---------- tables of triggers ----------
  // numeric triggers: "<label> is at least N"
  const NUM_T = dropEmpty<string>({
    army_size: 'Army size (regiments)',
    navy_size: 'Navy size (ships)',
    army_size_percentage: 'Army size as % of force limit',
    navy_size_percentage: 'Navy size as % of force limit',
    treasury: 'Treasury',
    prestige: 'Prestige',
    stability: 'Stability',
    legitimacy: 'Legitimacy',
    republican_tradition: 'Republican tradition',
    devotion: 'Devotion',
    horde_unity: 'Horde unity',
    meritocracy: 'Meritocracy',
    army_tradition: 'Army tradition',
    navy_tradition: 'Navy tradition',
    army_professionalism: 'Army professionalism',
    mercantilism: 'Mercantilism',
    absolutism: 'Absolutism',
    adm_power: 'Administrative power',
    dip_power: 'Diplomatic power',
    mil_power: 'Military power',
    adm_tech: 'Administrative technology',
    dip_tech: 'Diplomatic technology',
    mil_tech: 'Military technology',
    development: 'Development',
    base_tax: 'Base tax',
    base_production: 'Base production',
    base_manpower: 'Base manpower',
    total_development: 'Total development',
    num_of_cities: 'Number of owned provinces',
    num_of_ports: 'Number of ports',
    num_of_colonies: 'Number of colonies',
    num_of_colonists: 'Number of colonists',
    num_of_subjects: 'Number of subjects',
    num_of_allies: 'Number of allies',
    num_of_loans: 'Number of loans',
    num_of_generals: 'Number of generals',
    num_of_admirals: 'Number of admirals',
    num_of_cavalry: 'Cavalry regiments',
    num_of_artillery: 'Artillery regiments',
    num_of_infantry: 'Infantry regiments',
    num_of_heavy_ship: 'Heavy ships',
    num_of_light_ship: 'Light ships',
    num_of_galley: 'Galleys',
    num_of_transport: 'Transports',
    num_of_merchants: 'Merchants',
    num_of_diplomats: 'Diplomats',
    num_of_missionaries: 'Missionaries',
    num_of_rebel_armies: 'Rebel armies',
    num_of_rebel_controlled_provinces: 'Rebel-controlled provinces',
    num_of_vassals: 'Vassals',
    num_of_unions: 'Junior partners',
    num_of_trade_embargos: 'Trade embargoes',
    unrest: 'Unrest',
    local_autonomy: 'Local autonomy',
    devastation: 'Devastation',
    nationalism: 'Years of separatism',
    prosperity: 'Prosperity',
    fort_level: 'Fort level',
    corruption: 'Corruption',
    inflation: 'Inflation',
    war_exhaustion: 'War exhaustion',
    overextension_percentage: 'Overextension',
    liberty_desire: 'Liberty desire',
    religious_unity: 'Religious unity',
    manpower: 'Manpower (thousands)',
    max_manpower: 'Max manpower (thousands)',
    manpower_percentage: 'Manpower as % of max',
    sailors: 'Sailors',
    monthly_income: 'Monthly income',
    years_of_income: 'Treasury in years of income',
    innovativeness: 'Innovativeness',
    splendor: 'Splendor',
    government_reform_progress: 'Reform progress',
    reform_level: 'Government reform tier',
    church_power: 'Church power',
    fervor: 'Fervor',
    karma: 'Karma',
    piety: 'Piety',
    patriarch_authority: 'Patriarch authority',
    papal_influence: 'Papal influence',
    invested_papal_influence: 'Invested Papal influence',
    num_of_cardinals: 'Number of cardinals',
    imperial_influence: 'Imperial authority',
    imperial_mandate: 'Mandate',
    power_projection: 'Power projection',
    diplomatic_reputation: 'Diplomatic reputation',
    num_of_times_improved: 'Times this province was developed',
    num_of_times_improved_by_owner: 'Times developed by its owner',
    num_of_times_expanded_infrastructure: 'Times infrastructure was expanded',
    num_of_buildings_in_province: 'Buildings in province',
    num_free_building_slots: 'Free building slots',
    hre_size: 'HRE members',
    num_of_electors: 'Electors',
    grown_by_development: 'Development gained since the start of the mission',
    grown_by_states: 'States gained since the start of the mission',
    current_income_balance: 'Monthly balance',
    num_of_owned_provinces_with_trade_goods: 'Owned provinces',
    num_of_estate_privileges: 'Estate privileges',
    num_of_estate_agendas_completed: 'Estate agendas completed',
    num_of_war_reparations: 'War reparations',
    num_of_hired_mercenary_companies: 'Hired mercenary companies',
    trade_income_percentage: 'Trade income share',
    production_income_percentage: 'Production income share',
    tax_income_percentage: 'Tax income share',
    production_efficiency: 'Production efficiency',
    trade_efficiency: 'Trade efficiency',
    land_morale: 'Land morale',
    naval_morale: 'Naval morale',
    discipline: 'Discipline',
    land_forcelimit: 'Land force limit',
    naval_forcelimit: 'Naval force limit',
    ruler_age: 'Ruler age',
    heir_age: 'Heir age',
    adm: 'Ruler administrative skill',
    dip: 'Ruler diplomatic skill',
    mil: 'Ruler military skill',
    heir_adm: 'Heir administrative skill',
    heir_dip: 'Heir diplomatic skill',
    heir_mil: 'Heir military skill',
    is_year: 'The year',
    num_of_states: 'Number of states',
    crown_land_share: 'Crown land',
    num_of_continents: 'Continents with owned provinces',
    num_accepted_cultures: 'Accepted cultures',
    max_sailors: 'Max sailors',
    province_trade_power: 'Province trade power',
    num_of_trade_companies: 'Trade companies',
    yearly_corruption_increase: 'Yearly corruption',
    tolerance_to_this: 'Tolerance',
    trade_goods_produced_amount: 'Goods produced',
    num_of_custom_nations: 'Custom nations',
    estate_influence_cap: 'Estate influence',
    government_rank: 'Government rank',
    num_of_strong_trade_companies: 'Strong trade companies',
    num_of_total_ports: 'Ports',
    num_of_merchants_needed: 'Merchants',
    num_investments_in_trade_company_region: 'Investments in trade company region',
    num_of_centers_of_trade: 'Centers of trade',
    num_of_powerful_estates: 'Powerful estates',
    isolationism: 'Isolationism level',
    cavalry_fraction: 'Cavalry fraction',
    infantry_fraction: 'Infantry fraction',
    artillery_fraction: 'Artillery fraction',
    war_score: 'War score',
    army_size_percentage_never: '',
    trade_income_percentage_never: '',
    tribal_development: 'Tribal development',
    has_tax_buildings: 'Tax buildings',
    average_unrest: 'Average unrest',
    average_autonomy: 'Average autonomy',
    average_effective_unrest: 'Average unrest',
    average_home_autonomy: 'Average autonomy',
    num_of_banners: 'Banners',
    num_of_janissaries: 'Janissaries',
    num_of_cossacks: 'Cossacks',
    num_of_streltsy: 'Streltsy',
    num_of_war_elephants: 'War elephants',
    num_of_marines: 'Marines',
    num_of_rajput: 'Rajputs',
  });
  // triggers whose value is a fraction but read as a percentage
  // numeric triggers that read better as a whole sentence: (comparison, value) -> text
  const plural = (count: string, one: string, many: string) => parseFloat(count) === 1 ? one : many;
  const SENT_T: Record<string, (cmp: string, count: string) => string> = {
    treasury: (comparison, count) => `Has ${comparison} ${yellow(count)} in the treasury`,
    num_of_times_expanded_infrastructure: (comparison, count) => `Infrastructure has been expanded ${comparison} ${yellow(count)} ${plural(count, 'time', 'times')}`,
    num_of_times_improved: (comparison, count) => `Has been developed ${comparison} ${yellow(count)} ${plural(count, 'time', 'times')}`,
    num_of_times_improved_by_owner: (comparison, count) => `Has been developed by its owner ${comparison} ${yellow(count)} ${plural(count, 'time', 'times')}`,
    num_of_loans: (comparison, count) => `Has ${comparison} ${yellow(count)} ${plural(count, 'loan', 'loans')}`,
    num_of_cavalry: (comparison, count) => `Has ${comparison} ${yellow(count)} cavalry ${plural(count, 'regiment', 'regiments')}`,
    num_of_infantry: (comparison, count) => `Has ${comparison} ${yellow(count)} infantry ${plural(count, 'regiment', 'regiments')}`,
    num_of_artillery: (comparison, count) => `Has ${comparison} ${yellow(count)} artillery ${plural(count, 'regiment', 'regiments')}`,
    num_of_heavy_ship: (comparison, count) => `Has ${comparison} ${yellow(count)} heavy ${plural(count, 'ship', 'ships')}`,
    num_of_light_ship: (comparison, count) => `Has ${comparison} ${yellow(count)} light ${plural(count, 'ship', 'ships')}`,
    num_of_galley: (comparison, count) => `Has ${comparison} ${yellow(count)} ${plural(count, 'galley', 'galleys')}`,
    num_of_transport: (comparison, count) => `Has ${comparison} ${yellow(count)} ${plural(count, 'transport', 'transports')}`,
    years_of_income: (comparison, count) => `Has ${comparison} ${yellow(count)} years of income in the treasury`,
  };
  // triggers whose value is already in percentage points
  const PCTPT_T = new Set(['liberty_desire', 'local_autonomy', 'inflation', 'crown_land_share', 'average_autonomy', 'average_home_autonomy', 'mercantilism', 'war_score']);
  const PCT_T = new Set(['cavalry_fraction', 'infantry_fraction', 'artillery_fraction', 'army_size_percentage', 'navy_size_percentage', 'manpower_percentage', 'sailors_percentage', 'trade_income_percentage', 'production_income_percentage', 'tax_income_percentage', 'overextension_percentage', 'religious_unity', 'army_professionalism']);
  // yes/no triggers
  const BOOL_T: Record<string, string> = {
    is_at_war: 'Is at war',
    is_capital: 'Is the capital',
    is_city: 'Is a city (fully colonized)',
    is_coastal: 'Is coastal',
    has_port: 'Has a port',
    is_colony: 'Is a colony',
    is_core: 'Is a core',
    is_emperor: 'Is the Holy Roman Emperor',
    is_elector: 'Is an elector',
    is_part_of_hre: 'Is part of the HRE',
    is_great_power: 'Is a Great Power',
    is_subject: 'Is a subject',
    is_vassal: 'Is a vassal',
    is_free_or_tributary_trigger: 'Is independent or a tributary',
    is_colonial_nation: 'Is a colonial nation',
    is_revolutionary: 'Is revolutionary',
    is_lesser_in_union: 'Is the junior partner in a union',
    is_in_deficit: 'Is in deficit',
    is_bankrupt: 'Is bankrupt',
    is_sea: 'Is a sea province',
    is_wasteland: 'Is wasteland',
    is_empty: 'Is uncolonized',
    is_prosperous: 'Is prosperous',
    is_state: 'Is a state',
    is_territory: 'Is a territory',
    is_overseas: 'Is overseas',
    is_looted: 'Is looted',
    has_siege: 'Is under siege',
    is_blockaded: 'Is blockaded',
    has_any_disaster: 'Has an active disaster',
    is_female: 'Ruler is female',
    female: 'Is female',
    has_regency: 'Has a regency',
    has_heir: 'Has an heir',
    has_female_heir: 'Has a female heir',
    has_consort: 'Has a consort',
    has_regency_or_is_in_war_and_has_regency: 'Has a regency',
    is_nomad: 'Is a nomad',
    is_tribal: 'Is tribal',
    is_monarchy: 'Is a monarchy',
    is_republic: 'Is a republic',
    is_theocracy: 'Is a theocracy',
    is_horde: 'Is a horde',
    is_native: 'Is native',
    is_defender_of_faith: 'Is Defender of the Faith',
    is_papal_controller: 'Is the Papal controller',
    is_league_leader: 'Is a religious league leader',
    is_crusade_target: 'Is the crusade target',
    is_in_league_war: 'Is in a league war',
    is_strongest_trade_power: 'Is the strongest trade power',
    is_permanent_claim: 'Has a permanent claim',
    is_claim: 'Has a claim',
    is_reformation_center: 'Is a center of reformation',
    is_island: 'Is an island',
    is_institution_origin: 'Is an institution origin',
    has_climate: 'Has climate',
    has_fort: 'Has a fort',
    has_seat_in_parliament: 'Has a seat in parliament',
    has_active_policy: 'Has active policy',
    is_backing_current_issue: 'Backs the current issue',
    has_parliament: 'Has a parliament',
    is_emperor_of_china: 'Is the Emperor of China',
    is_imperial_ban_allowed: 'Imperial ban is allowed',
    has_harmonized_with: 'Has harmonized with',
    is_lacking_institutions: 'Is lacking institutions',
    is_playing_custom_nation: 'Is a custom nation',
    ai: 'Is AI-controlled',
    is_hegemon: 'Is a hegemon',
    has_any_great_project: 'Has a monument',
    has_supply_depot: 'Has a supply depot',
    has_privateers: 'Has privateers',
    is_trade_league_leader: 'Is a trade league leader',
    has_any_ongoing_construction: 'Has a construction in progress',
    has_no_ongoing_construction: 'Has no construction in progress',
    has_owner_culture: 'Has the owner\'s culture',
    has_owner_religion: 'Has the owner\'s religion',
    has_owner_accepted_culture: 'Has a culture accepted by its owner',
    is_state_core: 'Is a state core',
    is_occupied: 'Is occupied',
    is_powerful_ai: 'Is a powerful AI',
    has_influencing_fort: 'Is in a fort\'s zone of control',
    is_in_capital_area: 'Is in the capital area',
    has_new_dynasty: 'Has a new dynasty',
    is_previous_papal_controller: 'Was the previous Papal controller',
    has_great_project_requirement: 'Meets monument requirements',
    has_empty_adjacent_province: 'Has an empty adjacent province',
    is_capital_of_ruler: 'Is the capital',
    has_dlc_trigger: 'Has DLC',
    always: 'Always',
    has_any_estates: 'Has estates',
    is_hre_leader: 'Is the HRE leader',
    is_force_converted: 'Was force converted',
    is_mother_of_ruler: 'Is the ruler\'s mother',
    is_mothball: 'Is mothballed',
    has_matching_religion: 'Has matching religion',
    is_rival_of_root: 'Is our rival',
    exists: 'Exists',
    is_council_enabled: 'Council of Trent is active',
    is_subject_other_than_tributary_trigger: 'Is a subject (non-tributary)',
    is_in_coalition: 'Is in a coalition',
    is_dynamic_tag: 'Is a dynamic country',
    is_client_nation: 'Is a client state',
  };
  // triggers taking a value
  const VAL_T = dropEmpty<(value: string) => string>({
    advisor: value => `Employs ${an(locName(value))} ${yellow(locName(value))}`,
    has_age_ability: value => `Has unlocked the age ability ${yellow(locName(value))}`,
    consort_culture: value => `Consort culture is ${yellow(locName(value))}`,
    template: value => `Is ${yellow(locName(value))}`,
    has_church_aspect: value => `Has the church aspect ${yellow(locName(value))}`,
    has_unlocked_cult: value => `Has unlocked the cult ${yellow(locName(value))}`,
    has_heir: null,
    tag: value => `Is ${country(value)}`,
    was_tag: value => `Was ${country(value)} at some point`,
    is_or_was_tag: value => `Is or was ${country(value)}`,
    owned_by: value => `Is owned by ${country(value)}`,
    controlled_by: value => `Is controlled by ${country(value)}`,
    owns: value => `Owns ${province(value)}`,
    owns_core_province: value => `Owns ${province(value)} as a core`,
    controls: value => `Controls ${province(value)}`,
    owns_or_vassal_of: value => `Owns ${province(value)} or is a vassal of its owner`,
    owns_or_subject_of: value => `${province(value)} is owned by us or our subject`,
    owns_or_non_sovereign_subject_of: value => `${province(value)} is owned by us or our non-tributary subject`,
    country_or_subject_holds: value => `Is owned by ${country(value)} or ${its(value)} subjects`,
    country_or_non_sovereign_subject_holds: value => `Is owned by ${country(value)} or ${its(value)} non-tributary subjects`,
    country_or_subject_holds_or_uncolonized: value => `Is owned by ${country(value)}, ${its(value)} subjects, or uncolonized`,
    owned_by_subject_of: value => `Is owned by a subject of ${country(value)}`,
    is_core: value => `Is a core of ${country(value)}`,
    is_claim: value => `${subj(value, 'has', 'have')} a claim on it`,
    is_permanent_claim: value => `${subj(value, 'has', 'have')} a permanent claim on it`,
    is_capital_of: value => `Is the capital of ${country(value)}`,
    capital: value => `Capital is ${province(value)}`,
    province_id: value => `Is ${province(value)}`,
    culture: value => isTag(value) || SCOPE_WORDS[String(value)] ? `Culture is the same as ${sameAs(value)}` : `Culture is ${yellow(locName(value))}`,
    primary_culture: value => `Primary culture is ${yellow(locName(value))}`,
    culture_group: value => `Culture group is ${yellow(locName(value))}`,
    accepted_culture: value => `${yellow(locName(value))} is an accepted culture`,
    religion: value => `Religion is ${isTag(value) || SCOPE_WORDS[String(value)] ? 'the same as ' + sameAs(value) : yellow(locName(value))}`,
    religion_group: value => `Religion group is ${yellow(locName(value))}`,
    dominant_religion: value => `Dominant religion is ${yellow(locName(value))}`,
    secondary_religion: value => `Secondary religion is ${yellow(locName(value))}`,
    trade_goods: value => `Produces ${yellow(locName(value))}`,
    has_terrain: value => `Terrain is ${yellow(locName(value))}`,
    has_climate: value => `Climate is ${yellow(locName(value))}`,
    has_winter: value => `Has ${yellow(locName(value))}`,
    has_monsoon: value => `Has ${yellow(locName(value))}`,
    continent: value => `Is in ${yellow(locName(value))}`,
    area: value => `Is in the ${yellow(locName(value))} area`,
    region: value => `Is in the ${yellow(locName(value))} region`,
    superregion: value => `Is in the ${yellow(locName(value))} super-region`,
    colonial_region: value => `Is in ${yellow(locName(value))}`,
    province_group: value => `Is in province group ${yellow(locName(value))}`,
    trade_node: value => `Is in the ${yellow(locName(value))} trade node`,
    has_building: value => `Has a ${yellow(locName(value))}`,
    has_province_modifier: value => `Has the province modifier ${yellow(locName(value))}`,
    has_country_modifier: value => `Has the country modifier ${yellow(locName(value))}`,
    has_ruler_modifier: value => `Ruler has the modifier ${yellow(locName(value))}`,
    has_country_flag: value => `Has country flag ${code(value)}`,
    has_province_flag: value => `Has province flag ${code(value)}`,
    has_global_flag: value => `Global flag ${code(value)} is set`,
    has_ruler_flag: value => `Ruler has flag ${code(value)}`,
    has_heir_flag: value => `Heir has flag ${code(value)}`,
    had_country_flag: null,
    has_saved_event_target: value => `Event target ${code(value)} is saved`,
    has_saved_global_event_target: value => `Global event target ${code(value)} is saved`,
    has_idea_group: value => `Has the ${yellow(locName(value))} idea group`,
    full_idea_group: value => `Has completed the ${yellow(locName(value))} idea group`,
    has_idea: value => `Has the idea ${yellow(locName(value))}`,
    government: value => `Government is ${yellow(locName(value))}`,
    has_reform: value => `Has the government reform ${yellow(locName(value))}`,
    technology_group: value => `Technology group is ${yellow(locName(value))}`,
    has_institution: value => `Has embraced ${yellow(locName(value))}`,
    is_institution_enabled: value => `${yellow(locName(value))} has appeared`,
    current_age: value => `Current age is ${yellow(locName(value))}`,
    has_estate: value => `Has the ${yellow(locName(value))} estate`,
    has_estate_privilege: value => `Has granted the estate privilege ${yellow(locName(value))}`,
    has_state_edict: value => `Has the state edict ${yellow(locName(value))}`,
    has_disaster: value => `Is suffering the disaster ${yellow(locName(value))}`,
    has_great_project: value => `Has the monument ${yellow(locName(value))}`,
    has_government_attribute: value => `Government has the attribute ${yellow(modifierName(value))}`,
    has_dlc: value => `Has DLC ${yellow(escape(value))}`,
    alliance_with: value => `Is allied with ${country(value)}`,
    is_subject_of: value => isRoot(value) ? `Is ${yellow('our')} subject` : `Is a subject of ${country(value)}`,
    vassal_of: value => isRoot(value) ? `Is ${yellow('our')} vassal` : `Is a vassal of ${country(value)}`,
    overlord_of: value => `Is the overlord of ${country(value)}`,
    junior_union_with: value => `Is the junior partner of ${country(value)}`,
    senior_union_with: value => `Is the senior partner of ${country(value)}`,
    marriage_with: value => `Has a royal marriage with ${country(value)}`,
    war_with: value => `Is at war with ${country(value)}`,
    truce_with: value => `Has a truce with ${country(value)}`,
    is_rival: value => `Is a rival of ${country(value)}`,
    is_enemy: value => `Is an enemy of ${country(value)}`,
    is_neighbor_of: value => `Borders ${country(value)}`,
    has_discovered: value => `Has discovered ${province(value)}`,
    guarantees: value => `Guarantees ${country(value)}`,
    is_colonial_nation_of: value => `Is a colonial nation of ${country(value)}`,
    trade_embargo_by: value => `Is embargoed by ${country(value)}`,
    trade_embargoing: value => `Is embargoing ${country(value)}`,
    has_spy_network_from: null,
    has_spy_network_in: null,
    tribal_land_of: value => `Is tribal land of ${country(value)}`,
    is_subject_of_type: value => { const name = locName(value); return `Is ${an(name)} ${yellow(name)}`; },
    num_of_owned_provinces_with: null,
    has_construction: value => `Is constructing a ${yellow(locName(value))}`,
    employed_advisor: null,
    has_personal_deity: value => `Worships ${yellow(locName(value))}`,
    has_unit_type: value => `Uses ${yellow(locName(value))} units`,
    mission_completed: value => `Has completed the mission ${yellow(missionTitle(value))}`,
    has_completed_mission: null,
    ruler_has_personality: value => `Ruler has the ${yellow(personalityName(value))} trait`,
    heir_has_personality: value => `Heir has the ${yellow(personalityName(value))} trait`,
    consort_has_personality: value => `Consort has the ${yellow(personalityName(value))} trait`,
    dynasty: value => `Ruler dynasty is ${yellow(locName(value))}`,
    faction_in_power: value => `${yellow(locName(value))} faction is in power`,
    is_incident_happened: value => `Incident ${yellow(locName(value))} has happened`,
    hre_reform_passed: value => `Imperial reform ${yellow(locName(value))} has been passed`,
    has_harmonized_with: value => `Has harmonized with ${yellow(locName(value))}`,
    has_mercenary_company: value => `Has hired ${yellow(locName(value))}`,
    has_leader: value => `Has the leader ${yellow(escape(value))}`,
    has_adm_advisor: null,
    has_dip_advisor: null,
    has_mil_advisor: null,
    government_rank: null,
    rank: null,
    total_number_of_cardinals: null,
    has_opinion_modifier: null,
    has_supply_depot: value => `Has a supply depot`,
    is_capital_of_ruler: null,
    heir_nationality: value => `Heir is from ${country(value)}`,
    ruler_religion: value => `Ruler religion is ${yellow(locName(value))}`,
    heir_religion: value => `Heir religion is ${yellow(locName(value))}`,
    ruler_culture: value => `Ruler culture is ${yellow(locName(value))}`,
    heir_culture: value => `Heir culture is ${yellow(locName(value))}`,
    has_trade_company_investment_in_area: null,
    has_casus_belli: null,
    has_climate_type: null,
    is_in_trade_league_with: value => `Is in a trade league with ${country(value)}`,
    is_league_enemy: value => `Is a league enemy of ${country(value)}`,
    produces_more_than: null,
    is_strongest_trade_power: value => `Is the strongest trade power in ${country(value)}`,
    has_owner_religion: null,
    has_won_war_against: value => `Has won a war against ${country(value)}`,
    controlled_by_owner: null,
    is_looted: null,
    is_subject_of_type_with_overlord: null,
    preferred_emperor: value => `${subj(value, 'is', 'are')} the preferred Emperor`,
    has_privateer_share_in_trade_node: null,
    is_great_power_or_has_hegemony: null,
    has_heir_leader_from: null,
    has_ruler_leader_from: null,
    num_of_owned_and_controlled_institutions: null,
    is_heir_leader: null,
    is_ruler_leader: null,
    culture_is_human: null,
    has_ever_humiliated: null,
  });

  function missionTitle(name: string) {
    const title = Loc.raw(name + '_title');
    return title !== undefined ? Loc.format(title) : escape(humanize(name));
  }

  // ---------- iterators & scopes ----------
  const ITER: Record<string, string> = {
    owned_province: 'owned province',
    province: 'province',
    known_country: 'known country',
    subject_country: 'subject',
    ally: 'ally',
    neighbor_province: 'neighboring province',
    core_province: 'core province',
    country: 'country',
    rival_country: 'rival',
    neighbor_country: 'neighbor',
    heretic_province: 'heretic province',
    hired_mercenary_company: 'employed mercenary company',
    active_trade_node: 'active trade node',
    trade_node: 'trade node',
    empty_neighbor_province: 'empty neighboring province',
    elector: 'elector',
    enemy_country: 'enemy',
    war_enemy_country: 'country we are at war with',
    privateering_country: 'privateering country',
    trade_node_member_country: 'country in this trade node',
    trade_node_member_province: 'province in this trade node',
    coalition_member: 'coalition member',
    heretic_country: 'heretic country',
    claimed_province: 'claimed province',
    state_province: 'state province',
    army: 'army',
    navy: 'navy',
    unit: 'unit',
    rebel_faction: 'rebel faction',
    province_in_state: 'province in this state',
    current_trade_node: 'current trade node',
    countries_including_self: 'country (including us)',
    estate: 'estate',
    harmonized_religion: 'harmonized religion',
    guaranteed_country: 'guaranteed country',
    area_province: 'province in this area',
    region_province: 'province in this region',
    federation_member: 'federation member',
    tributary_country: 'tributary',
    vassal: 'vassal',
    war_participant: 'war participant',
    subject_of_subject: 'subject of a subject',
    non_sovereign_subject_country: 'non-tributary subject',
  };
  const SCOPES: Record<string, string> = {
    capital_scope: 'Our capital',
    owner: 'Owner',
    controller: 'Controller',
    overlord: 'Our overlord',
    emperor: 'The Holy Roman Emperor',
    colonial_parent: 'Colonial parent',
    crusade_target: 'The crusade target',
    ROOT: 'Our country',
    FROM: 'From',
    THIS: 'This scope',
    PREV: 'The previous scope',
    PREVPREV: 'The scope before previous',
    FROMFROM: 'FromFrom',
    papal_controller: 'The Papal controller',
    capital: 'Capital',
    home_province: 'Home province',
    location: 'Location',
    defender_of_faith: 'The Defender of the Faith',
    revolution_target: 'The revolution target',
    strongest_trade_power: 'The strongest trade power',
    most_province_trade_power: 'The country with most trade power here',
    sea_zone: 'The sea zone',
    trade_company: 'Trade company',
  };

  // ---------- effects ----------
  // numeric "add" effects: key -> [label, invertColor]
  const ADD_E: Record<string, [label: string, invert?: boolean, mult?: number, unit?: string]> = {
    add_prestige: ['Prestige'],
    add_treasury: ['Treasury', false, undefined, 'treasury'],
    add_adm_power: ['Administrative power'],
    add_dip_power: ['Diplomatic power'],
    add_mil_power: ['Military power'],
    add_stability: ['Stability'],
    add_legitimacy: ['Legitimacy'],
    add_republican_tradition: ['Republican tradition'],
    add_devotion: ['Devotion'],
    add_horde_unity: ['Horde unity'],
    add_meritocracy: ['Meritocracy'],
    add_army_tradition: ['Army tradition'],
    add_navy_tradition: ['Navy tradition'],
    add_army_professionalism: ['Army professionalism', false, 100],
    add_mercantilism: ['Mercantilism'],
    add_absolutism: ['Absolutism'],
    add_base_tax: ['Base tax'],
    add_base_production: ['Base production'],
    add_base_manpower: ['Base manpower'],
    add_manpower: ['Manpower', false, 1000],
    add_sailors: ['Sailors'],
    add_inflation: ['Inflation', true],
    add_corruption: ['Corruption', true],
    add_war_exhaustion: ['War exhaustion', true],
    add_unrest: ['Unrest', true],
    add_local_autonomy: ['Local autonomy', true],
    add_devastation: ['Devastation', true],
    add_nationalism: ['Years of separatism', true],
    add_prosperity: ['Prosperity'],
    add_power_projection: ['Power projection'],
    add_splendor: ['Splendor'],
    add_church_power: ['Church power'],
    add_fervor: ['Fervor'],
    add_karma: ['Karma'],
    add_piety: ['Piety', false, 100],
    add_patriarch_authority: ['Patriarch authority', false, 100],
    add_papal_influence: ['Papal influence'],
    add_imperial_influence: ['Imperial authority'],
    add_innovativeness: ['Innovativeness'],
    change_innovativeness: ['Innovativeness'],
    add_harmony: ['Harmony'],
    add_doom: ['Doom', true],
    add_authority: ['Authority'],
    add_government_reform_progress: ['Reform progress'],
    change_government_reform_progress: ['Reform progress'],
    add_scaled_imperial_influence: ['Imperial authority'],
    add_reform_desire: ['Reform desire'],
    add_years_of_income: ['Years of income', false, 0, 'yoi'],
    add_yearly_manpower: ['Years of manpower', false, 0, 'yom'],
    add_yearly_sailors: ['Years of sailors', false, 0, 'yos'],
    add_liberty_desire: ['Liberty desire', true],
    add_mandate: ['Mandate'],
    add_army_tradition_or_mil_power_never: ['Army tradition'],
    add_tribal_allegiance: ['Tribal allegiance'],
    add_isolationism: ['Isolationism'],
    add_militarised_society: ['Militarization'],
    add_adm_power_never: [''],
    add_trade_power: ['Trade power'],
    add_center_of_trade_level: ['Center of trade level'],
    add_province_trade_power: ['Trade power'],
    add_institution_embracement: ['Institution embracement'],
    add_random_development: ['Random development'],
    add_dev_from_country: ['Development'],
    add_colonysize: ['Colonists'],
    add_missionary_strength: ['Missionary strength'],
    add_heir_claim: ['Heir claim'],
    add_heir_support: ['Heir support'],
    add_loot: ['Loot'],
    add_construction_progress: ['Construction progress'],
    change_mil: ['Ruler military skill'],
    change_adm: ['Ruler administrative skill'],
    change_dip: ['Ruler diplomatic skill'],
    add_karma_never: [''],
    add_naval_doctrine: [''],
    add_tariff_value: ['Tariffs'],
    add_great_project_tier: ['Monument tier'],
    add_federation_advancement: ['Federation cohesion'],
    add_rebel_progress: ['Rebel progress', true],
    add_spy_network_progress: [''],
    add_navy_professionalism: [''],
    add_mana: [''],
    add_estate_loyalty_never: [''],
  };
  Object.keys(ADD_E).forEach(key => { if (!ADD_E[key][0]) {
    delete ADD_E[key];
  } });

  const VAL_E = dropEmpty<(value: string) => string>({
    center_of_trade: value => `Center of trade level becomes ${yellow(escape(value))}`,
    set_country_flag: value => `<span class="dim">Set country flag ${code(value)}</span>`,
    clr_country_flag: value => `<span class="dim">Clear country flag ${code(value)}</span>`,
    set_province_flag: value => `<span class="dim">Set province flag ${code(value)}</span>`,
    clr_province_flag: value => `<span class="dim">Clear province flag ${code(value)}</span>`,
    set_global_flag: value => `<span class="dim">Set global flag ${code(value)}</span>`,
    clr_global_flag: value => `<span class="dim">Clear global flag ${code(value)}</span>`,
    set_ruler_flag: value => `<span class="dim">Set ruler flag ${code(value)}</span>`,
    clr_ruler_flag: value => `<span class="dim">Clear ruler flag ${code(value)}</span>`,
    save_event_target_as: value => `<span class="dim">Save this as event target ${code(value)}</span>`,
    save_global_event_target_as: value => `<span class="dim">Save this as global event target ${code(value)}</span>`,
    clear_global_event_target: value => `<span class="dim">Clear global event target ${code(value)}</span>`,
    change_culture: value => `Change culture to ${isTag(value) || SCOPE_WORDS[String(value)] ? sameAs(value) : yellow(locName(value))}`,
    change_religion: value => `Change religion to ${isTag(value) || SCOPE_WORDS[String(value)] ? sameAs(value) : yellow(locName(value))}`,
    change_primary_culture: value => `Change primary culture to ${isTag(value) || SCOPE_WORDS[String(value)] ? sameAs(value) : yellow(locName(value))}`,
    add_accepted_culture: value => `Accept the ${yellow(locName(value))} culture`,
    remove_accepted_culture: value => `No longer accept the ${yellow(locName(value))} culture`,
    change_trade_goods: value => `Change trade goods to ${yellow(locName(value))}`,
    change_technology_group: value => `Change technology group to ${yellow(locName(value))}`,
    change_unit_type: value => `Change unit type to ${yellow(locName(value))}`,
    change_government: value => `Change government to ${yellow(locName(value))}`,
    add_government_reform: value => `Enact the government reform ${yellow(locName(value))}`,
    remove_government_reform: value => `Remove the government reform ${yellow(locName(value))}`,
    set_government_rank: value => `Set government rank to ${yellow(locName('RANK_' + value) || value)}`,
    add_building: value => `Gain a ${yellow(locName(value))}`,
    remove_building: value => `Lose the ${yellow(locName(value))}`,
    remove_country_modifier: value => `Lose the country modifier ${yellow(locName(value))}`,
    remove_province_modifier: value => `Lose the province modifier ${yellow(locName(value))}`,
    remove_ruler_modifier: value => `Lose the ruler modifier ${yellow(locName(value))}`,
    remove_province_triggered_modifier: value => `Lose ${yellow(locName(value))}`,
    add_idea: value => `Gain the idea ${yellow(locName(value))}`,
    add_idea_group: value => `Gain the idea group ${yellow(locName(value))}`,
    set_capital: value => `Move the capital to ${province(value)}`,
    move_capital: value => `Move the capital to ${province(value)}`,
    rename_capital: value => `Rename the capital to ${yellow(escape(value))}`,
    change_province_name: value => `Rename the province to ${yellow(escape(value))}`,
    rename_province: value => `Rename the province to ${yellow(escape(value))}`,
    change_tag: value => `Become ${country(value)}`,
    override_country_name: value => `Our country is now called ${yellow(locName(value))}`,
    restore_country_name: () => 'Restore our original country name',
    add_ruler_personality: value => `Ruler gains the ${yellow(personalityName(value))} trait`,
    add_heir_personality: value => `Heir gains the ${yellow(personalityName(value))} trait`,
    remove_ruler_personality: value => `Ruler loses the ${yellow(personalityName(value))} trait`,
    add_consort_personality: value => `Consort gains the ${yellow(personalityName(value))} trait`,
    complete_mission: value => `Complete the mission ${yellow(missionTitle(value))}`,
    swap_non_generic_missions: () => 'Unlock new missions (swap in country-specific mission trees)',
    discover_country: value => `Discover the territory known to ${country(value)}`,
    add_historical_friend: value => `Become historical friends with ${country(value)}`,
    add_historical_rival: value => `Become historical rivals with ${country(value)}`,
    remove_historical_friend: value => `No longer historical friends with ${country(value)}`,
    release: value => `Release ${country(value)}`,
    vassalize: value => `${subj(value, 'becomes', 'become')} our vassal`,
    inherit: value => `Inherit ${country(value)}`,
    create_alliance: value => `Form an alliance with ${country(value)}`,
    create_marriage: value => `Form a royal marriage with ${country(value)}`,
    create_vassal: value => `${subj(value, 'becomes', 'become')} our vassal`,
    create_union: value => `Form a personal union over ${country(value)}`,
    break_alliance: value => `Break the alliance with ${country(value)}`,
    break_union: value => `Break the union with ${country(value)}`,
    white_peace: value => `White peace with ${country(value)}`,
    unlock_merc_company: null,
    set_estate_privilege: value => `Grant the privilege ${yellow(locName(value))}`,
    remove_estate_privilege: value => `Revoke the privilege ${yellow(locName(value))}`,
    set_ruler_religion: value => `Ruler religion becomes ${yellow(locName(value))}`,
    set_ruler_culture: value => `Ruler culture becomes ${yellow(locName(value))}`,
    set_heir_religion: value => `Heir religion becomes ${yellow(locName(value))}`,
    set_heir_culture: value => `Heir culture becomes ${yellow(locName(value))}`,
    add_institution: value => `${yellow(locName(value))} is fully embraced here`,
    embrace_institution: value => `Embrace ${yellow(locName(value))}`,
    add_harmonized_religion: value => `Harmonize with ${yellow(locName(value))}`,
    set_hre_religion: value => `HRE official religion becomes ${yellow(locName(value))}`,
    set_personal_deity: value => `Worship ${yellow(locName(value))}`,
    add_great_project: value => `Gain the monument ${yellow(locName(value))}`,
    add_trade_node_income: null,
    change_controller: value => `Controller changes to ${country(value)}`,
    change_owner: value => `Owner changes to ${country(value)}`,
    add_disaster_progress: null,
    remove_cores_on_province: null,
    enable_hre_leagues: () => 'Enable HRE leagues',
    add_cardinal: () => papal('Gain a cardinal'),
    set_papal_controller: value => papal(`${subj(value, 'becomes', 'become')} the Papal controller`),
    kill_heir: () => 'The heir dies',
    kill_ruler: () => 'The ruler dies',
    exile_ruler_as: value => `Exile the ruler`,
    remove_advisor: value => `Remove the ${yellow(locName(value))} advisor`,
    set_dynasty: value => `Change ruler dynasty to ${yellow(locName(value))}`,
    add_reform_center: value => `Become a center of reformation for ${yellow(locName(value))}`,
    set_ai_attitude: null,
    set_in_empire: value => value === 'yes' ? 'Join the HRE' : 'Leave the HRE',
    set_hre_religion_locked: null,
    kill_units: null,
    change_mercantilism: null,
    cede_province: value => `Cede this province to ${country(value)}`,
    add_permanent_power_projection: null,
    remove_estate: null,
    add_queen_heir_or_disinherit: null,
    add_cb: null,
    set_seat_in_parliament: value => value === 'yes' ? 'Gain a seat in parliament' : 'Lose the seat in parliament',
    change_siege: null,
    set_variable_to_scope: null,
    set_revolution_target: null,
    add_named_unrest: null,
    create_colony: value => `Create a colony of ${fmtNum(value)} settlers`,
    add_siberian_construction: value => `Gain ${green(fmtNum(value))} Siberian frontier settlers`,
    change_estate_land_share: null,
    add_reform_progress: null,
    release_all_subjects: () => 'Release all subjects',
    join_league: null,
    convert_to_trade_company: () => 'Convert to a trade company',
    declare_war: value => `Declare war on ${country(value)}`,
    add_scaled_imperial_influence_never: null,
    add_age_modifier_never: null,
    change_statists_vs_orangists: null,
    set_saved_name: null,
    add_trade_company_investment: null,
    add_heir_claim_never: null,
    add_province_to_xia_effect: null,
  });

  // ---------- context / rendering ----------
  function li(html: string, children?: string, cls?: string) {
    return `<li${cls ? ` class="${cls}"` : ''}>${html}${children || ''}</li>`;
  }

  function ul(items: (string | null | undefined)[], cls?: string) {
    const html = items.filter(Boolean).join('');
    return html ? `<ul${cls ? ` class="${cls}"` : ''}>${html}</ul>` : '';
  }

  function scriptedLookup(key: string, mode: Mode) {
    if (mode === 'trigger') {
      return Data.scriptedTriggers.get(key);
    }
    if (mode === 'effect') {
      return Data.scriptedEffects.get(key);
    }
    return undefined;
  }

  // EU4 scripted argument substitution: $arg$, $arg|default$, [[arg] ... ], [[!arg] ... ]
  function substitute(text: string, args: Record<string, string>) {
    let remaining = text;
    // conditional blocks (may nest; loop until stable)
    for (let guard = 0; guard < 20; guard++) {
      const match = /\[\[(!?)([\w]+)\]/.exec(remaining);
      if (!match) {
        break;
      }
      // find matching closing ]
      let depth = 1, i = match.index + match[0].length;
      while (i < remaining.length && depth > 0) {
        if (remaining.startsWith('[[', i)) {
          depth++;
          i += 2;
          continue;
        }
        if (remaining[i] === ']') {
          depth--;
        }
        i++;
      }
      const inner = remaining.slice(match.index + match[0].length, i - 1);
      const has = Object.prototype.hasOwnProperty.call(args, match[2]);
      const keep = match[1] === '!' ? !has : has;
      remaining = remaining.slice(0, match.index) + (keep ? inner : '') + remaining.slice(i);
    }
    remaining = remaining.replace(/\$([\w]+)(?:\|([^$]*))?\$/g, (all, key: string, def: string | undefined) => Object.prototype.hasOwnProperty.call(args, key) ? args[key] : (def !== undefined ? def : all));
    return remaining;
  }

  function expandScripted(def: ScriptedDef, value: Val) {
    const args: Record<string, string> = {};
    if (Array.isArray(value)) {
      for (const node of value) {
        if (node.op && !Array.isArray(node.value)) {
          args[node.key] = node.value;
        }
      }
    }
    const key = JSON.stringify(args);
    def.cache = def.cache || new Map();
    const hit = def.cache.get(key);
    if (hit) {
      return hit;
    }
    let ast: Block;
    try { ast = PDX.parse(substitute(def.text, args)); } catch (error) { ast = []; }
    def.cache.set(key, ast);
    return ast;
  }

  // Main: describe a block, returning an array of <li> strings.
  function block(nodes: Val, ctx: Ctx) {
    if (!Array.isArray(nodes)) {
      return [];
    }
    const out: string[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const scriptNode = nodes[i];
      try {
        const result = node(scriptNode, ctx, nodes, i);
        if (Array.isArray(result)) {
          out.push(...result);
        } else if (result) {
          out.push(result);
        }
      } catch (error) {
        console.warn('describe error', scriptNode, error);
        out.push(li(`${code(scriptNode.key)} <span class="dim">(could not describe)</span>`));
      }
    }
    return out;
  }

  // see the if/else case in node(): the lines to show for an if + else pair whose branches are the same custom
  // tooltips but for a £yes£/£no£ mark, or null
  function tooltipPair(ifV: Value | null, next: PNode | undefined, ctx: Ctx) {
    if (!next || next.key.toLowerCase() !== 'else' || !Array.isArray(ifV) || !Array.isArray(next.value)) {
      return null;
    }
    const keys = (nodes: Block) => {
      const shown = nodes.filter(child => child.key.toLowerCase() !== 'limit' && !(/^hidden_(effect|trigger)$/i.test(child.key) && !ctx.opts.showHidden));
      return shown.length && shown.every(child => child.key.toLowerCase() === 'custom_tooltip' && typeof child.value === 'string' && Loc.raw(child.value) !== undefined)
        ? shown.map(child => String(child.value)) : null;
    };
    const ifKeys = keys(ifV), elseKeys = keys(next.value);
    if (!ifKeys || !elseKeys || ifKeys.length !== elseKeys.length) {
      return null;
    }
    const unmarked = (key: string) => String(Loc.raw(key)).replace(/[£¤](yes|no)[£¤]\s*/gi, '');
    if (!ifKeys.every((key, i) => Loc.plain(unmarked(key)).trim() === Loc.plain(unmarked(elseKeys[i])).trim())) {
      return null;
    }
    return ifKeys.map(key => li(Loc.format(unmarked(key), { icon: icon }), '', 'custom'));
  }

  function sub(ctx: Ctx, patch: Partial<Ctx>): Ctx {
    return Object.assign({}, ctx, patch, { depth: ctx.depth + 1 });
  }

  function limitAndBody(value: Val, ctx: Ctx, scopeKind?: string) {
    if (!Array.isArray(value)) {
      return { limit: '', body: [] };
    }
    const lim = value.flatMap(node => node.key.toLowerCase() === 'limit' && Array.isArray(node.value) ? node.value : []);
    const rest = value.filter(node => node.key.toLowerCase() !== 'limit' && !(node.key === 'type' && /^(all|any)$/i.test(String(node.value))));
    const limHtml = lim.length ? ul(block(lim, sub(ctx, { mode: 'trigger', neg: false, scope: scopeKind || ctx.scope })), 'cond') : '';
    return { limit: limHtml, body: rest };
  }

  // a short limit (only "TAG exists" / simple yes-no checks) written on one line, or null
  function inlineLimit(value: Val) {
    if (!Array.isArray(value)) {
      return null;
    }
    const lim = value.flatMap(node => node.key.toLowerCase() === 'limit' && Array.isArray(node.value) ? node.value : []).filter(node => node.op);
    if (!lim.length || lim.length > 4) {
      return null;
    }
    if (lim.every(node => node.key === 'exists' && isTag(node.value))) {
      const names = lim.map(node => country(node.value));
      return (names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]) + (names.length === 1 ? ' exists' : names.length === 2 ? ' both exist' : ' all exist');
    }
    return null;
  }

  function node(scriptNode: PNode, ctx: Ctx, siblings: Block, idx: number) {
    let key = scriptNode.key;
    const { value: value, op } = scriptNode;
    const mode = ctx.mode;
    if (ctx.depth > 40) {
      return li('…');
    }
    // bare value
    if (op === null) {
      return li(yellow(escape(key)));
    }
    // keywords are case-insensitive in the game
    const kl = key.toLowerCase();
    if (/^(and|or|not|nor|nand)$/.test(kl)) {
      key = key.toUpperCase();
    }
    else if (/^(if|else|else_if|limit|hidden_effect|hidden_trigger|custom_tooltip|tooltip)$/.test(kl)) {
      key = kl;
    }
    if ((key === 'for' || key === 'while') && Array.isArray(value) && (PDX.get(value, 'amount') || PDX.get(value, 'count')) && PDX.get(value, 'effect') !== undefined) {
      const amt = PDX.get(value, 'amount') || PDX.get(value, 'count');
      let eff = PDX.get(value, 'effect');
      if (typeof eff === 'string') {
        try { eff = PDX.parse(eff); } catch (error) { eff = []; }
      }
      return li(`<span class="logic">Repeat ${yellow(escape(amt))} times:</span>`, ul(block(eff, sub(ctx, {}))));
    }
    if ((key === 'area' || key === 'region') && Array.isArray(value)) {
      const type = String(PDX.get(value, 'type') || '').toLowerCase();
      const { limit, body } = limitAndBody(value, ctx, 'province');
      const head = mode === 'trigger' ? `${type === 'all' ? 'Every' : 'Any'} province in the same ${key}` : `Every province in the same ${key}`;
      const kids = block(body, sub(ctx, { neg: false, scope: 'province', here: undefined }));
      return li(`<span class="scope">${ctx.neg ? 'NOT: ' : ''}${head}${limit ? ' where:' : ':'}</span>`, limit + (limit && kids.length ? '<div class="then">' + (mode === 'trigger' ? 'must:' : 'gets:') + '</div>' : '') + ul(kids));
    }

    // ---- logic ----
    if (key === 'AND') {
      if (ctx.neg) {
        return li('Not all of the following are true:', ul(block(value, sub(ctx, { neg: false }))));
      }
      return block(value, ctx);
    }
    if (key === 'OR') {
      if (ctx.neg) {
        return li('None of the following are true:', ul(block(value, sub(ctx, { neg: false }))));
      }
      // an AND directly inside an OR is one alternative: keep it grouped
      const inner = sub(ctx, {});
      const items = (Array.isArray(value) ? value : []).flatMap(child => /^and$/i.test(child.key) && Array.isArray(child.value)
        ? [li('<span class="logic">All of the following:</span>', ul(block(child.value, sub(inner, {}))))]
        : block([child], inner));
      return li('<span class="logic">At least one of:</span>', ul(items));
    }
    if (key === 'NOT' || key === 'NOR') {
      const kids = Array.isArray(value) ? value.filter(child => child.op) : [];
      if (ctx.neg) {
        return block(value, sub(ctx, { neg: false }));
      }
      if (kids.length === 1 && kids[0].key === 'OR' && Array.isArray(kids[0].value)) {
        return li('<span class="logic">None of the following:</span>', ul(block(kids[0].value, sub(ctx, { neg: false }))));
      }
      if (kids.length === 1 && kids[0].key === 'AND' && Array.isArray(kids[0].value)) {
        return li('<span class="logic">Not all of the following:</span>', ul(block(kids[0].value, sub(ctx, { neg: false }))));
      }
      if (kids.length === 1) {
        return block(kids, sub(ctx, { neg: true }));
      }
      return li('<span class="logic">None of the following:</span>', ul(block(value, sub(ctx, { neg: false }))));
    }
    if (mode === 'trigger' && /_ideas$/.test(key) && isNum(value) && Loc.raw(key) !== undefined) {
      return li(`${ctx.neg ? 'Has fewer than' : 'Has at least'} ${yellow(escape(value))} idea${value === '1' ? '' : 's'} from ${yellow(locName(key))}`);
    }
    if (key === 'trigger_switch' && Array.isArray(value)) {
      const on = PDX.get(value, 'on_trigger');
      const cases = value.filter(child => Array.isArray(child.value));
      return li(`<span class="logic">Depending on ${escape(humanize(on || '?')).toLowerCase()}:</span>`, ul(cases.map(child =>
        li(`${child.key === 'fallback' ? 'Otherwise' : yellow(on === 'has_country_flag' || /flag/.test(String(on || '')) ? code(child.key) : locName(child.key))}:`, ul(block(child.value, sub(ctx, {})))))));
    }
    if (mode === 'effect' && (key === 'trigger' || key === 'potential' || key === 'allow') && Array.isArray(value)) {
      return li('<span class="logic">Only if:</span>', ul(block(value, sub(ctx, { mode: 'trigger', neg: false })), 'cond'));
    }
    if (mode === 'trigger' && op && Data.advisorTypes && Data.advisorTypes.has(key) && isNum(value)) {
      return li(`${ctx.neg ? 'Does NOT employ' : 'Employs'} ${an(locName(key))} ${yellow(locName(key))} of skill ${yellow(escape(value))} or higher`);
    }
    if (key === 'NAND') {
      return li('<span class="logic">Not all of the following:</span>', ul(block(value, sub(ctx, { neg: false }))));
    }
    if (key === 'calc_true_if') {
      const amt = PDX.get(value, 'amount') || '1';
      const desc = PDX.get(value, 'desc');
      // with a desc the game shows "At least N<desc>" instead of the list. A desc that starts on
      // its own line ("\nHave 2 Allies that…") is a full sentence that already says the number.
      const descText = desc ? Loc.raw(desc) : undefined;
      if (descText !== undefined) {
        const inner = ctx.opts.showHidden ? ul(block(asBlock(value).filter(child => child.key !== 'amount' && child.key !== 'desc'), sub(ctx, {})), 'hidden') : '';
        const alone = /^\s*\\n/.test(descText);
        const body = Loc.format(descText.replace(/^(\\n|\s)+/, ''), { icon: icon });
        const text = alone ? capFirst(body) : `At least ${yellow(escape(amt))}${/^[:,]/.test(descText.trim()) ? '' : ' '}${body}`;
        return li(ctx.neg ? 'NOT: ' + text : text, inner, 'custom');
      }
      return li(`<span class="logic">At least ${yellow(escape(amt))} of the following:</span>`, ul(block(asBlock(value).filter(child => child.key !== 'amount'), sub(ctx, {}))));
    }
    if (key === 'hidden_effect' || key === 'hidden_trigger') {
      if (!ctx.opts.showHidden) {
        return null;
      }
      return li('<span class="hidden-h">Hidden:</span>', ul(block(value, sub(ctx, {})), 'hidden'));
    }
    if (key === 'custom_tooltip') {
      if (Array.isArray(value)) {
        return block(value, ctx);
      }
      let raw = Loc.raw(value);
      // in a named province's scope, [This.GetName] is that province ("…the Center of Trade in Toarnaire")
      const here = ctx.here !== undefined ? Loc.raw('PROV' + ctx.here) : undefined;
      if (raw !== undefined && here) {
        raw = raw.replace(/\[(?:This\.)?GetName\]/gi, '§Y' + here + '§!');
      }
      else if (raw !== undefined && ctx.scope === 'province') {
        raw = raw.replace(/\[(?:This\.)?GetName\]/gi, 'this province');
      }
      // "[Root.GetName] gains…" reads "our country gains…": still a sentence, so capitalise it
      return li(raw !== undefined ? capFirst(Loc.format(raw, { icon: icon })) : code(value), '', 'custom');
    }
    if (key === 'custom_trigger_tooltip') {
      const tt = PDX.get(value, 'tooltip');
      const text = tt != null ? (Loc.raw(tt) !== undefined ? capFirst(Loc.format(Loc.raw(tt), { icon: icon })) : code(tt)) : 'Custom condition';
      const inner = ctx.opts.showHidden ? ul(block(asBlock(value).filter(child => child.key !== 'tooltip'), sub(ctx, {})), 'hidden') : '';
      return li(ctx.neg ? 'NOT: ' + text : text, inner, 'custom');
    }
    if (key === 'tooltip' && Array.isArray(value)) {
      return block(value, ctx); // shown in the tooltip but not executed
    }
    if (key === 'tooltip' || key === 'desc') {
      return null;
    }
    if (key === 'limit') {
      return li('<span class="logic">Only if:</span>', ul(block(value, sub(ctx, { mode: 'trigger', neg: false })), 'cond'));
    }
    if (key === 'if' || key === 'else_if' || key === 'else') {
      // if = { limit = {…} custom_tooltip = X_yes_tt } else = { custom_tooltip = X_no_tt }, where both say the same thing
      // apart from a £yes£/£no£ mark: the game shows just that one line, so the viewer does too (without the mark,
      // which needs a save, and without the limit, which the tooltip already puts in words)
      if (mode === 'effect' && key === 'if') {
        const pair = tooltipPair(value, siblings[idx + 1], ctx);
        if (pair) {
          return pair;
        }
      }
      if (mode === 'effect' && key === 'else' && siblings[idx - 1]?.key.toLowerCase() === 'if' && tooltipPair(siblings[idx - 1].value, scriptNode, ctx)) {
        return null;
      }
      const { limit, body } = limitAndBody(value, ctx);
      const head = key === 'if' ? 'If:' : key === 'else_if' ? 'Otherwise, if:' : 'Otherwise:';
      const bodyHtml = ul(block(body, sub(ctx, {})));
      if (!bodyHtml && !limit) {
        return null;
      }
      const inl = inlineLimit(value);
      if (inl) {
        return li(`<span class="logic">${key === 'if' ? 'If' : 'Otherwise, if'}</span> ${inl}<span class="logic">:</span>`, bodyHtml, 'ifblock');
      }
      return li(`<span class="logic">${head}</span>`, limit + (limit ? '<div class="then">then:</div>' : '') + bodyHtml, 'ifblock');
    }
    if (key === 'random_list') {
      const opts = (Array.isArray(value) ? value : []).filter(child => Array.isArray(child.value) && isNum(child.key));
      const total = opts.reduce((sum, child) => sum + parseFloat(child.key), 0) || 1;
      return li('<span class="logic">One of the following at random:</span>', ul(opts.map(option => {
        const kids = asBlock(option.value).filter(child => child.key !== 'modifier');
        return li(`${yellow(Math.round(parseFloat(option.key) / total * 100) + '%')} chance:`, ul(block(kids, sub(ctx, {}))));
      })));
    }
    if (key === 'random' && Array.isArray(value)) {
      const ch = PDX.get(value, 'chance');
      return li(`<span class="logic">${ch ? yellow(escape(ch) + '%') + ' chance of' : 'A random chance of'}:</span>`, ul(block(value.filter(child => child.key !== 'chance' && child.key !== 'modifier'), sub(ctx, {}))));
    }
    if (key === 'while' || key === 'for') {
      const { limit, body } = limitAndBody(value, ctx);
      return li(`<span class="logic">Repeat${limit ? ' while:' : ':'}</span>`, limit + ul(block(body.filter(child => child.key !== 'count'), sub(ctx, {}))));
    }

    // ---- scripted triggers / effects ----
    const sdef = scriptedLookup(key, mode);
    if (sdef && !NATIVE_OVERRIDE.has(key)) {
      if (value === 'no' && mode === 'trigger') {
        const ast = expandScripted(sdef, value);
        return wrapScripted(key, block(ast, sub(ctx, { neg: !ctx.neg })), ctx);
      }
      const ast = expandScripted(sdef, value);
      return wrapScripted(key, block(ast, sub(ctx, {})), ctx);
    }

    // ---- iterators ----
    const im = /^(any|every|random|all)_(.+)$/.exec(key);
    if (im && Array.isArray(value) && (ITER[im[2]] || /province|country|subject|ally|rival|member|node|company|state|elector/.test(im[2]))) {
      const label = ITER[im[2]] || humanize(im[2]).toLowerCase();
      const scopeKind = /province|node|state/.test(im[2]) ? 'province' : 'country';
      const { limit, body } = limitAndBody(value, ctx, scopeKind);
      const count = PDX.get(value, 'count');
      const bodyNodes = body.filter(child => child.key !== 'count' && child.key !== 'random_limit');
      let head;
      if (im[1] === 'any') {
        head = ctx.neg ? `No ${label}` : count ? `At least ${yellow(escape(count))} ${label}${count === '1' ? '' : 's'}` : `Any ${label}`;
      }
      else if (im[1] === 'all') {
        head = ctx.neg ? `Not every ${label}` : `Every ${label}`;
      }
      else if (im[1] === 'every') {
        head = `Every ${label}`;
      }
      else {
        head = `A random ${label}`;
      }
      const kids = block(bodyNodes, sub(ctx, { neg: false, scope: scopeKind, here: undefined }));
      return li(`<span class="scope">${head}${limit ? ' where:' : ':'}</span>`, limit + (limit && kids.length ? '<div class="then">' + (mode === 'trigger' ? 'must:' : 'gets:') + '</div>' : '') + ul(kids));
    }

    // ---- specific complex triggers / effects ----
    const special = (mode === 'trigger' ? SPECIAL_T : SPECIAL_E)[key] || SPECIAL_ANY[key];
    if (special) {
      const result = special(value, ctx, scriptNode);
      if (result !== undefined) {
        return result;
      }
    }

    // ---- scope changes ----
    if (Array.isArray(value)) {
      let label = null, scopeKind = ctx.scope;
      if (SCOPES[key]) {
        label = papal(SCOPES[key]);
        scopeKind = /province|capital|location|sea_zone/.test(key) ? 'province' : 'country';
        if (key === 'ROOT') {
          scopeKind = 'country';
        }
      }
      else if (key.startsWith('event_target:')) {
        label = `Saved target ${code(key.slice(13))}`;
      }
      else if (isNum(key)) {
        label = province(key);
        scopeKind = 'province';
      }
      else if (isTag(key)) {
        label = country(key);
        scopeKind = 'country';
      }
      else if (Data.areas.has(key) || Data.regions.has(key) || Data.superregions.has(key) || Data.provincegroups.has(key) || Data.continents.has(key) || Data.tradenodes.has(key) || Data.colonialRegions.has(key)) {
        // the game capitalises these: "Deranne Area", "Businor Region"
        const kind = Data.areas.has(key) ? 'Area' : Data.regions.has(key) ? 'Region' : Data.superregions.has(key) ? 'Super-region' : Data.tradenodes.has(key) ? 'Trade Node' : '';
        const type = String(PDX.get(value, 'type') || '').toLowerCase();
        const nm = yellow(locName(key)) + (kind ? ' ' + kind : '');
        const { limit, body } = limitAndBody(value, ctx, 'province');
        // a claim on every province of an area/region: the game says "X gains a permanent claim on Y Region."
        if (mode === 'effect' && !limit && body.length === 1 && /^add_(permanent_)?claim$/.test(body[0].key) && !Array.isArray(body[0].value)) {
          return li(`${who(String(body[0].value))} a ${body[0].key === 'add_claim' ? '' : 'permanent '}claim on ${nm}`);
        }
        // likewise "Culture in Mushroom Forest Region will become Dugui'hí."
        if (mode === 'effect' && !limit && body.length === 1 && /^change_(culture|religion)$/.test(body[0].key) && !Array.isArray(body[0].value)) {
          const to = String(body[0].value);
          return li(`${body[0].key === 'change_culture' ? 'Culture' : 'Religion'} in ${nm} becomes ${isTag(to) || SCOPE_WORDS[to] ? sameAs(to) : yellow(locName(to))}`);
        }
        let head;
        if (mode === 'trigger') {
          head = ctx.neg ? (type === 'all' ? `Not every province in ${nm}` : `No province in ${nm}`) : (type === 'all' ? `Every province in ${nm}` : `Any province in ${nm}`);
        }
        else {
          head = `Every province in ${nm}`;
        }
        const kids = block(body, sub(ctx, { neg: false, scope: 'province', here: undefined }));
        return li(`<span class="scope">${head}${limit ? ' where:' : ':'}</span>`, limit + (limit && kids.length ? '<div class="then">' + (mode === 'trigger' ? 'must:' : 'gets:') + '</div>' : '') + ul(kids));
      }
      if (label) {
        return li(`<span class="scope">${label}${ctx.neg ? ' (must NOT):' : ':'}</span>`, ul(block(value, sub(ctx, { neg: false, scope: scopeKind, here: isNum(key) ? key : undefined }))));
      }
    }

    // ---- simple tables ----
    if (mode === 'trigger') {
      if (/^num_of_/.test(key) && isNum(value)) {
        const unit = unitName(key);
        if (unit) {
          return li(`Has ${cmp(op, ctx.neg)} ${yellow(fmtNum(value))} ${escape(unit)}`);
        }
      }
      if (NUM_T[key] && !Array.isArray(value)) {
        const name = papal(NUM_T[key]);
        if (key === 'is_year') {
          return li(`The year is ${cmp(op, ctx.neg)} ${yellow(escape(value))}`);
        }
        if (!isNum(value) && value !== '') {
          return li(`${name} is ${ctx.neg ? 'lower than' : 'at least that of'} ${country(value)}`);
        }
        if (SENT_T[key]) {
          return li(SENT_T[key](cmp(op, ctx.neg), fmtNum(value)));
        }
        if (PCT_T.has(key)) {
          return li(`${name} is ${cmp(op, ctx.neg)} ${yellow(fmtNum(parseFloat(value) * 100) + '%')}`);
        }
        return li(`${name} is ${cmp(op, ctx.neg)} ${yellow(fmtNum(value) + (PCTPT_T.has(key) ? '%' : ''))}`);
      }
      if (BOOL_T[key] && (value === 'yes' || value === 'no')) {
        const pos = (value === 'yes') !== !!ctx.neg;
        const text = papal(BOOL_T[key]);
        return li(pos ? text : negate(text), '', pos ? '' : 'negated');
      }
      if (VAL_T[key] && !Array.isArray(value)) {
        const text = VAL_T[key](value);
        return li(ctx.neg ? negate(text) : text);
      }
    } else {
      if (ADD_E[key] && !Array.isArray(value)) {
        const [label0, inv, mult, unit] = ADD_E[key];
        const label = papal(label0);
        if (!isNum(value)) {
          return li(`${label}: ${yellow(escape(value))}`);
        }
        const n2 = parseFloat(value);
        if (unit === 'yoi') {
          return li(`${n2 >= 0 ? 'Gain' : 'Lose'} ${signed(value, inv)} years of income`);
        }
        if (unit === 'yom') {
          return li(`${n2 >= 0 ? 'Gain' : 'Lose'} ${signed(value, inv)} years' worth of manpower`);
        }
        // no currency name: Anbennar has no ducats, and countries name their money differently
        if (unit === 'treasury') {
          return li(n2 >= 0 ? `Gain ${green(fmtNum(value))} in the treasury` : `Lose ${red(fmtNum(-n2))} from the treasury`);
        }
        if (unit === 'yos') {
          return li(`${n2 >= 0 ? 'Gain' : 'Lose'} ${signed(value, inv)} years' worth of sailors`);
        }
        const shown = mult ? String(Math.round(n2 * mult * 100) / 100) : value;
        return li(`${signed(shown, inv, mult === 100 ? '%' : '')} ${label}`);
      }
      if (VAL_E[key] && !Array.isArray(value)) {
        return li(capFirst(VAL_E[key](value)));
      }
    }
    // effects/triggers that make sense in both
    if (BOTH[key] && !Array.isArray(value)) {
      return li(BOTH[key](value, ctx));
    }

    return fallback(scriptNode, ctx);
  }

  function wrapScripted(name: string, items: string[], ctx: Ctx) {
    if (!items.length) {
      return null;
    }
    if (ctx.opts.markScripted) {
      return li(`<span class="scripted" title="scripted ${ctx.mode}: ${escape(name)}">${escape(name)}:</span>`, ul(items));
    }
    return items;
  }

  // things like add_core/add_claim depend on scope
  const BOTH = dropEmpty<(value: string, ctx: Ctx) => string>({
    add_core: (value, ctx) => ctx.scope === 'province' ? `${who(value)} a core on this province` : `Gain a core on ${province(value)}`,
    remove_core: (value, ctx) => ctx.scope === 'province' ? `${country(value)} loses its core on this province` : `Lose our core on ${province(value)}`,
    add_claim: (value, ctx) => ctx.scope === 'province' ? `${who(value)} a claim on this province` : `Gain a claim on ${province(value)}`,
    add_permanent_claim: (value, ctx) => ctx.scope === 'province' ? `${who(value)} a permanent claim on this province` : `Gain a permanent claim on ${province(value)}`,
    remove_claim: (value, ctx) => ctx.scope === 'province' ? `${country(value)} loses its claim on this province` : `Lose our claim on ${province(value)}`,
    add_nationalism: value => `${signed(value, true)} years of separatism`,
    cede_province: (value, ctx) => ctx.scope === 'province' ? `This province is ceded to ${country(value)}` : `Cede ${province(value)}`,
    add_province_triggered_modifier: value => `Gain the province modifier ${yellow(locName(value))}${modifierBlock(value)}`,
    add_unit_construction: null,
  });
  function who(value: string) {
    return subj(value, 'gains', 'gain');
  }

  // trigger blocks with a special shape
  const SPECIAL_T = dropEmpty<Special>({
    has_government_power: (value, ctx) => Array.isArray(value) && PDX.get(value, 'power_type') && isNum(PDX.get(value, 'value'))
      ? li(`Has ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))} ${yellow(locName(PDX.get(value, 'power_type')))}`) : undefined,
    num_of_owned_provinces_with: (value, ctx) => countWith('owned provinces', value, ctx),
    num_of_provinces_owned_or_owned_by_non_sovereign_subjects_with: (value, ctx) => countWith('provinces owned by us or our non-tributary subjects', value, ctx),
    num_of_provinces_owned_or_owned_by_subjects_with: (value, ctx) => countWith('provinces owned by us or our subjects', value, ctx),
    num_of_states_owned_or_owned_by_non_sovereign_subjects_with: (value, ctx) => countWith('states owned by us or our non-tributary subjects', value, ctx),
    development_in_provinces: (value, ctx) => countWith('development across provinces', value, ctx),
    has_opinion: (value, ctx) => Array.isArray(value) ? li(`${isRoot(PDX.get(value, 'who')) ? 'Their opinion' : 'Opinion'} of ${country(PDX.get(value, 'who'))} is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))}`) : undefined,
    reverse_has_opinion: (value, ctx) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))}'s opinion of us is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))}`) : undefined,
    has_opinion_modifier: (value, ctx) => Array.isArray(value) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards ${country(PDX.get(value, 'who'))}`) : undefined,
    estate_loyalty: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} loyalty is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'loyalty')))}`) : undefined,
    estate_influence: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} influence is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'influence')))}`) : undefined,
    estate_territory: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} land share is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'territory')))}%`) : undefined,
    trade_share: (value, ctx) => Array.isArray(value) ? li(`${country(PDX.get(value, 'country'))} has ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'share')))}% of the trade power here`) : undefined,
    has_global_modifier_value: (value, ctx) => {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const which = PDX.get(value, 'which'), raw = PDX.get(value, 'value');
      if (!isNum(raw)) {
        return li(`${modifierName(which)} is ${cmp('=', ctx.neg)} ${yellow(escape(raw))}`);
      }
      // shown like a modifier: 0.4 -> +40%
      const pct = isPercentModifier(String(which), raw);
      const shown = String(Math.round(parseFloat(String(raw)) * (pct ? 100 : 1) * 100) / 100);
      const bad = BAD_WHEN_POSITIVE.test(String(which)) && !GOOD_EXCEPT.test(String(which));
      return li(`Has ${cmp('=', ctx.neg)} ${signed(shown, bad, pct ? '%' : '')} ${modifierName(which)}`);
    },
    check_variable: (value, ctx) => { const [varName, varValue] = varPair(value); return li(`Variable ${code(varName)} is ${cmp("=", ctx.neg)} ${yellow(escape(varValue))}`); },
    is_variable_equal: (value, ctx) => Array.isArray(value) ? li(`Variable ${code(PDX.get(value, 'which'))} ${ctx.neg ? 'is NOT' : 'equals'} ${yellow(escape(PDX.get(value, 'value')))}`) : undefined,
    variable_arithmetic_trigger: (value, ctx) => li(`${ctx.neg ? 'NOT: ' : ''}Variable calculation check`, ctx.opts.showHidden ? ul(block(value, sub(ctx, { neg: false })), 'hidden') : ''),
    province_has_center_of_trade_of_level: (value, ctx) => li(`Has a center of trade of level ${cmp('=', ctx.neg)} ${yellow(escape(value))}`),
    // the scope country holds a spy network of `value` built by `who`
    has_spy_network_from: (value, ctx) => Array.isArray(value) ? li(`Has a spy network of ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))} from ${country(PDX.get(value, 'who'))}`) : undefined,
    has_spy_network_in: (value, ctx) => Array.isArray(value) ? li(`Our spy network in ${country(PDX.get(value, 'who'))} is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))}`) : undefined,
    employed_advisor: (value, ctx) => {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const type = PDX.get(value, 'type'), cat = PDX.get(value, 'category'), skill = PDX.get(value, 'skill');
      const culture = PDX.get(value, 'culture'), religion = PDX.get(value, 'religion'), group = PDX.get(value, 'culture_group');
      const CAT: Record<string, string> = { adm: 'administrative', dip: 'diplomatic', mil: 'military' };
      const words = [];
      if (skill) {
        words.push(`level ${yellow(escape(skill))}`);
      }
      for (const item of [culture, group, religion]) {
        if (item) {
          words.push(yellow(isRoot(item) ? 'our' : locName(item)));
        }
      }
      if (type) {
        words.push(yellow(locName(type)));
      }
      else {
        words.push((cat ? (CAT[String(cat)] || escape(cat)) + ' ' : '') + 'advisor');
      }
      const phrase = words.join(' ');
      return li(`${ctx.neg ? 'Does NOT employ' : 'Employs'} ${an(phrase)} ${phrase}`);
    },
    has_adm_advisor: (value, ctx) => li(`${ctx.neg ? 'Does NOT have' : 'Has'} an administrative advisor`),
    has_dip_advisor: (value, ctx) => li(`${ctx.neg ? 'Does NOT have' : 'Has'} a diplomatic advisor`),
    has_mil_advisor: (value, ctx) => li(`${ctx.neg ? 'Does NOT have' : 'Has'} a military advisor`),
    government_rank: (value, ctx) => li(`Government rank is ${cmp('=', ctx.neg)} ${yellow(value === '1' ? 'Duchy' : value === '2' ? 'Kingdom' : value === '3' ? 'Empire' : escape(value))}`),
    has_casus_belli: (value, ctx) => Array.isArray(value) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} a ${yellow(locName(PDX.get(value, 'type')))} casus belli against ${country(PDX.get(value, 'target'))}`) : undefined,
    has_trade_company_investment_in_area: (value, ctx) => Array.isArray(value) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} the ${yellow(locName(PDX.get(value, 'investment')))} investment here`) : undefined,
    is_subject_of_type_with_overlord: (value, ctx) => Array.isArray(value) ? li(`Is ${an(locName(PDX.get(value, 'type')))} ${yellow(locName(PDX.get(value, 'type')))} of ${country(PDX.get(value, 'who'))}`) : undefined,
    has_privateer_share_in_trade_node: (value, ctx) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} has a privateering share of ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'share')))}%`) : undefined,
    num_of_units_in_province: (value, ctx) => {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const who = PDX.get(value, 'who') || 'ROOT', type = PDX.get(value, 'type');
      // province scope: the province stays the subject
      const amt = `${ctx.neg ? 'fewer than' : 'at least'} ${yellow(fmtNum(PDX.get(value, 'amount') || 1))}`, kind = `${type ? locName(type) + ' ' : ''}regiments`;
      return li(isRoot(who) ? `Has ${amt} of our ${kind} present` : `Has ${amt} ${kind} of ${country(who)} present`);
    },
    infantry_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} infantry here`),
    cavalry_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} cavalry here`),
    artillery_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} artillery here`),
    heavy_ships_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} heavy ships here`),
    light_ships_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} light ships here`),
    galleys_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} galleys here`),
    transports_in_province: (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} transports here`),
    trading_policy_in_node: (value, ctx) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} has the trading policy ${yellow(locName(PDX.get(value, 'policy')))} in ${yellow(locName(PDX.get(value, 'node')))}`) : undefined,
    war_score_against: (value, ctx) => Array.isArray(value) ? li(`War score against ${country(PDX.get(value, 'who'))} is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))}`) : undefined,
    trust: (value, ctx) => Array.isArray(value) ? li(`Trust with ${country(PDX.get(value, 'who'))} is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))}`) : undefined,
    has_great_project: (value, ctx) => Array.isArray(value) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} the monument ${yellow(locName(PDX.get(value, 'type')))}${PDX.get(value, 'tier') ? ` at tier ${yellow(escape(PDX.get(value, 'tier')))} or higher` : ''}`) : undefined,
    trading_part: (value, ctx) => Array.isArray(value) ? li(`Controls ${cmp('=', ctx.neg)} ${yellow(fmtNum(parseFloat(String(PDX.get(value, 'value'))) * 100) + '%')} of the world's ${yellow(locName(PDX.get(value, 'trade_goods')))} trade`) : undefined,
    has_completed_mission: (value, ctx) => li(`${ctx.neg ? 'Has NOT completed' : 'Has completed'} the mission ${yellow(missionTitle(String(value)))}`),
    had_country_flag: (value, ctx) => Array.isArray(value) ? li(`Has had flag ${code(PDX.get(value, 'flag'))} for ${ctx.neg ? 'less than' : 'at least'} ${days(PDX.get(value, 'days'))}`) : undefined,
    had_province_flag: (value, ctx) => Array.isArray(value) ? li(`Has had province flag ${code(PDX.get(value, 'flag'))} for ${ctx.neg ? 'less than' : 'at least'} ${days(PDX.get(value, 'days'))}`) : undefined,
    had_global_flag: (value, ctx) => Array.isArray(value) ? li(`Global flag ${code(PDX.get(value, 'flag'))} has been set for ${ctx.neg ? 'less than' : 'at least'} ${days(PDX.get(value, 'days'))}`) : undefined,
    num_of_times_expanded_infrastructure: undefined,
    culture_is_human: null,
    total_number_of_cardinals: null,
    rank: (value, ctx) => li(`Government rank is ${cmp('=', ctx.neg)} ${yellow(escape(value))}`),
    has_estate_influence_modifier: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} ${ctx.neg ? 'does NOT have' : 'has'} the influence modifier ${yellow(locName(PDX.get(value, 'modifier')))}`) : undefined,
    has_estate_loyalty_modifier: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} ${ctx.neg ? 'does NOT have' : 'has'} the loyalty modifier ${yellow(locName(PDX.get(value, 'modifier')))}`) : undefined,
    max_years_since: null,
    production_leader: (value, ctx) => Array.isArray(value) ? li(`${ctx.neg ? 'Is NOT' : 'Is'} the largest producer of ${yellow(locName(PDX.get(value, 'trade_goods')))}`) : undefined,
    trade_goods_produced_amount: (value, ctx) => Array.isArray(value) ? li(`Produces ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'amount')))} ${yellow(locName(PDX.get(value, 'trade_goods')))}`) : undefined,
    is_in_war: (value, ctx) => {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const all = (key: string) => value.filter(child => child.key === key && !Array.isArray(child.value)).map(child => country(child.value));
      const list = (names: string[]) => names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
      const parts = [];
      const al = all('attacker_leader'), dl = all('defender_leader');
      if (al.length) {
        parts.push(`${list(al)} leading the attack`);
      }
      if (dl.length) {
        parts.push(`${list(dl)} leading the defense`);
      }
      const att = all('attackers'), def = all('defenders'), par = all('participants');
      if (att.length) {
        parts.push(`${list(att)} attacking`);
      }
      if (def.length) {
        parts.push(`${list(def)} defending`);
      }
      if (par.length) {
        parts.push(`${list(par)} taking part`);
      }
      for (const key of ['casus_belli', 'war_goal']) {
        const found = PDX.get(value, key);
        if (found) {
          parts.push(`${key === 'war_goal' ? 'war goal' : 'casus belli'} ${yellow(locName(found))}`);
        }
      }
      const known = /^(attacker_leader|defender_leader|attackers|defenders|participants|casus_belli|war_goal)$/;
      const rest = value.filter(child => !known.test(child.key));
      // common mission shape: we lead the attack, others named as participants
      const rootLeads = value.filter(child => child.key === 'attacker_leader').every(child => isRoot(child.value)) && al.length === 1;
      if (rootLeads && !dl.length && !att.length && !def.length && !ctx.neg) {
        const extra = parts.filter(p2 => /casus belli|war goal/.test(p2));
        return li(`We are the war leader in an offensive war${par.length ? ' involving ' + list(par) : ''}${extra.length ? ' (' + extra.join(', ') + ')' : ''}`, rest.length ? ul(block(rest, sub(ctx, { neg: false }))) : '');
      }
      return li(`${ctx.neg ? 'Is NOT' : 'Is'} in a war${parts.length ? ' with ' + parts.join(', ') : ''}`, rest.length ? ul(block(rest, sub(ctx, { neg: false }))) : '');
    },
    owes_favors: (value, ctx) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} owes us ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))} favors`) : undefined,
    has_global_flag: undefined,
    faction_influence: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'faction')))} influence is ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'influence')))}`) : undefined,
    num_of_buildings_in_province: undefined,
    at_least_magic_project_level: undefined,
    always: (value, ctx) => li(((value === 'yes') !== !!ctx.neg) ? 'Always true' : 'Never true (impossible)', '', ((value === 'yes') !== !!ctx.neg) ? '' : 'negated'),
    exists: (value, ctx) => value === 'yes' || value === 'no' ? li(((value === 'yes') !== !!ctx.neg) ? 'Exists' : 'Does NOT exist') : li(`${country(value)} ${ctx.neg ? 'does NOT exist' : 'exists'}`),
    mission_completed: undefined,
    total_development: undefined,
  });

  function countWith(what: string, value: Value, ctx: Ctx) {
    if (!Array.isArray(value)) {
      return undefined;
    }
    const val = PDX.get(value, 'value') || PDX.get(value, 'amount') || '1';
    const rest = value.filter(child => child.key !== 'value' && child.key !== 'amount');
    return li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(val))} ${what} with:`, ul(block(rest, sub(ctx, { neg: false, scope: 'province', here: undefined })), 'cond'));
  }

  function modEffect(kind: string): Special {
    return (value, ctx) => {
      if (!Array.isArray(value)) {
        return li(`Gain the ${kind} modifier ${yellow(locName(value))}`, modifierBlock(value, ctx));
      }
      const name = PDX.get(value, 'name');
      const hidden = PDX.get(value, 'hidden') === 'yes';
      const desc = PDX.get(value, 'desc');
      const forTxt = forDuration(value);
      const extra = desc && Loc.raw(desc) ? `<div class="moddesc">${Loc.format(Loc.raw(desc))}</div>` : '';
      if (hidden && !ctx.opts.showHidden) {
        return null;
      }
      return li(`Gain the ${kind} modifier ${yellow(locName(name))}${forTxt}:`, modifierBlock(name, ctx) + extra, hidden ? 'hidden' : '');
    };
  }

  function eventName(id: unknown) {
    const ev = Data.events.get(String(id));
    if (ev && Loc.raw(ev.title) !== undefined) {
      return yellow(Loc.format(Loc.raw(ev.title)));
    }
    return code(id);
  }

  const SPECIAL_E = dropEmpty<Special>({
    add_country_modifier: modEffect('country'),
    add_province_modifier: modEffect('province'),
    add_permanent_province_modifier: modEffect('permanent province'),
    add_ruler_modifier: modEffect('ruler'),
    add_trade_modifier: (value, ctx) => Array.isArray(value) ? li(`${subj(PDX.get(value, 'who'), 'gains', 'gain')} ${yellow(fmtNum(PDX.get(value, 'power')))} trade power (${yellow(locName(PDX.get(value, 'key')))})${forDuration(value)}`) : undefined,
    add_disaster_modifier: modEffect('disaster'),
    country_event: (value, ctx) => eventEffect(value, ctx, 'country'),
    province_event: (value, ctx) => eventEffect(value, ctx, 'province'),
    country_event_with_insight: (value, ctx) => eventEffect(value, ctx, 'country'),
    define_advisor: (value, ctx) => {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const type = PDX.get(value, 'type'), skill = PDX.get(value, 'skill'), cm = PDX.get(value, 'cost_multiplier'), disc = PDX.get(value, 'discount'), name = PDX.get(value, 'name');
      // like the game: "The <culture> <religion> <Type>, <Name>, joins your court. (Skill 3, <bonus>) This advisor is 75% cheaper ..."
      const fixed = (candidate: unknown) => candidate != null && Loc.raw(String(candidate)) !== undefined && !isRoot(String(candidate)) && !SCOPES[String(candidate)] ? yellow(locName(candidate)) + ' ' : '';
      const who = fixed(PDX.get(value, 'culture')) + fixed(PDX.get(value, 'religion')) + yellow(locName(type));
      let html = name ? `The ${who}, ${yellow(escape(name))}, joins our court` : `${/^[AEIOU]/i.test(who.replace(/<[^>]*>/g, '')) ? 'An' : 'A'} ${who} joins our court`;
      const def = Data.advisorTypes.get(String(type));
      const info = [...(skill ? [`Skill ${yellow(skill)}`] : []), ...(def ? modifierLines(def) : [])];
      if (info.length) {
        html += ` (${info.join(', ')})`;
      }
      const cheaper = cm && parseFloat(String(cm)) < 1 ? Math.round((1 - parseFloat(String(cm))) * 100) : disc === 'yes' ? 50 : 0;
      if (cheaper) {
        html += ` and is ${green(cheaper + '%')} cheaper to employ`;
      }
      return li(html);
    },
    define_general: (value, ctx) => leader(value, 'general'),
    define_admiral: (value, ctx) => leader(value, 'admiral'),
    define_conquistador: (value, ctx) => leader(value, 'conquistador'),
    define_explorer: (value, ctx) => leader(value, 'explorer'),
    create_general: (value, ctx) => leader(value, 'general'),
    create_admiral: (value, ctx) => leader(value, 'admiral'),
    create_conquistador: (value, ctx) => leader(value, 'conquistador'),
    create_explorer: (value, ctx) => leader(value, 'explorer'),
    define_ruler: (value) => li('A new ruler takes the throne' + leaderStats(value)),
    define_heir: (value) => li('A new heir is born' + leaderStats(value)),
    define_consort: (value) => li('Gain a new consort' + leaderStats(value)),
    add_opinion: (value) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} gains the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards us`) : undefined,
    reverse_remove_opinion: (value) => Array.isArray(value) ? li(`We lose the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards ${country(PDX.get(value, 'who'))}`) : undefined,
    remove_church_aspect: value => li(`Lose the church aspect ${yellow(locName(value))}`),
    add_church_aspect: value => li(`Gain the church aspect ${yellow(locName(value))}`),
    show_ambient_object: () => null,
    hide_ambient_object: () => null,
    play_sound: () => null,
    reverse_add_opinion: (value) => Array.isArray(value) ? li(`We gain the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards ${country(PDX.get(value, 'who'))}`) : undefined,
    remove_opinion: (value) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} loses the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))}`) : undefined,
    add_trust: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'))} trust with ${country(PDX.get(value, 'who'))}${PDX.get(value, 'mutual') === 'yes' ? ' (mutual)' : ''}`) : undefined,
    add_favors: (value) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} owes us ${signed(PDX.get(value, 'amount'))} favors`) : undefined,
    add_casus_belli: (value) => Array.isArray(value) ? li(`Gain a ${yellow(locName(PDX.get(value, 'type')))} casus belli against ${country(PDX.get(value, 'target'))}${forDuration(value)}`) : undefined,
    // the target gains a CB against the scope's country: that's us at the top, "this country" when ROOT gets it inside another scope
    reverse_add_casus_belli: (value) => Array.isArray(value) ? li(`${subj(PDX.get(value, 'target'), 'gains', 'gain')} a ${yellow(locName(PDX.get(value, 'type')))} casus belli against ${isRoot(PDX.get(value, 'target')) ? 'this country' : 'us'}${forDuration(value)}`) : undefined,
    add_estate_loyalty: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'loyalty'))} ${yellow(locName(PDX.get(value, 'estate')))} loyalty`) : undefined,
    add_estate_influence_modifier: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} gets ${signed(PDX.get(value, 'influence'))} influence (${yellow(locName(PDX.get(value, 'desc')))})${forDuration(value)}`) : undefined,
    add_estate_loyalty_modifier: (value, ctx) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} gets ${signed(PDX.get(value, 'loyalty'))} loyalty (${yellow(locName(PDX.get(value, 'desc')))})${forDuration(value)}`) : undefined,
    change_estate_land_share: (value) => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate') || 'all estates'))} land share changes by ${signed(PDX.get(value, 'share'))}%`) : undefined,
    add_faction_influence: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'influence'))} ${yellow(locName(PDX.get(value, 'faction')))} faction influence`) : undefined,
    // the game: "Enact The Mudaliar System Tier 7 Government Reform. Gives the following effects: Reform Modifiers: ..."
    add_government_reform: (value) => {
      if (Array.isArray(value)) {
        return undefined;
      }
      const tier = Data.reformTiers.get(String(value)), def = Data.reforms.get(String(value));
      const lines = def ? modifierLines(PDX.get(def, 'modifiers')) : [];
      return li(`Enact ${yellow(locName(value))}${tier ? `, a Tier ${yellow(tier)} government reform` : ' (government reform)'}${lines.length ? ':' : ''}`,
        lines.length ? `<div class="then">${yellow('Reform Modifiers:')}</div><ul class="mods">` + lines.map(line => `<li>${line}</li>`).join('') + '</ul>' : '');
    },
    add_government_power: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'))} ${yellow(locName(PDX.get(value, 'power_type')))}`) : undefined,
    // the game's ADD_BUILDING_CONSTRUCTION_EFFECT / ADD_CULTURE_CONSTRUCTION_EFFECT: cost and speed are shares of the normal ones
    add_building_construction: (value) => Array.isArray(value) ? li(`Start construction of ${yellow(locName(PDX.get(value, 'building')))}${costAndTime(value)}`) : undefined,
    add_culture_construction: (value) => Array.isArray(value) ? li(`Start culture conversion${costAndTime(value)}`) : undefined,
    add_great_project_construction: (value) => li('Start upgrading a monument'),
    set_variable: (value) => { const [varName, varValue] = varPair(value); return li(`<span class="dim">Set variable ${code(varName)} to ${escape(varValue)}</span>`); },
    change_variable: (value) => { const [varName, varValue] = varPair(value); return li(`<span class="dim">Increase variable ${code(varName)} by ${escape(varValue)}</span>`); },
    subtract_variable: (value) => { const [varName, varValue] = varPair(value); return li(`<span class="dim">Decrease variable ${code(varName)} by ${escape(varValue)}</span>`); },
    multiply_variable: (value) => { const [varName, varValue] = varPair(value); return li(`<span class="dim">Multiply variable ${code(varName)} by ${escape(varValue)}</span>`); },
    divide_variable: (value) => { const [varName, varValue] = varPair(value); return li(`<span class="dim">Divide variable ${code(varName)} by ${escape(varValue)}</span>`); },
    export_to_variable: (value, ctx) => ctx.opts.showHidden && Array.isArray(value) ? li(`<span class="dim">Store ${escape(PDX.get(value, 'value'))} in variable ${code(PDX.get(value, 'which') || PDX.get(value, 'variable_name'))}</span>`) : null,
    kill_units: (value) => Array.isArray(value) ? li(`Lose ${yellow(fmtNum(PDX.get(value, 'amount')))} ${locName(PDX.get(value, 'type') || 'units')} regiments of ${country(PDX.get(value, 'who'))}`) : undefined,
    add_unit_construction: (value) => Array.isArray(value) ? li(`Start recruiting ${yellow(fmtNum(PDX.get(value, 'amount')))} ${yellow(locName(PDX.get(value, 'type')))}${PDX.get(value, 'cost') === '0' ? ' for free' : ''}`) : undefined,
    create_subject: (value) => Array.isArray(value) ? li(`${country(PDX.get(value, 'subject'))} becomes our ${yellow(locName(PDX.get(value, 'subject_type')))}`) : undefined,
    unlock_merc_company: (value) => Array.isArray(value) ? li(`Unlock the mercenary company ${yellow(locName(PDX.get(value, 'merc_company')))}${PDX.get(value, 'free_merc') === 'yes' ? ' (' + green('free') + ')' : ''}`) : undefined,
    add_spy_network_in: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'))} spy network in ${country(PDX.get(value, 'who'))}`) : undefined,
    add_spy_network_from: (value) => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} gains ${signed(PDX.get(value, 'value'))} spy network in us`) : undefined,
    spawn_rebels: (value) => Array.isArray(value) ? li(`${red('Rebels rise')}: ${yellow(fmtNum(PDX.get(value, 'size') || 1))} regiments of ${yellow(locName(PDX.get(value, 'type')))}`) : undefined,
    add_accepted_culture: undefined,
    add_mercantilism: undefined,
    declare_war_with_cb: (value) => Array.isArray(value) ? li(`Declare war on ${country(PDX.get(value, 'who'))} with the ${yellow(locName(PDX.get(value, 'casus_belli')))} casus belli`) : undefined,
    change_price: (value) => Array.isArray(value) ? li(`The price of ${yellow(locName(PDX.get(value, 'trade_goods')))} changes by ${signed(PDX.get(value, 'value'), false, '%')}${forDuration(value)}`) : undefined,
    add_institution_embracement: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'), false, '%')} ${yellow(locName(PDX.get(value, 'which')))} embracement`) : undefined,
    add_power_projection: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'amount'))} power projection (${yellow(locName(PDX.get(value, 'type')))})`) : undefined,
    add_core_never: undefined,
    add_army_tradition_or_mil_power: (value) => Array.isArray(value) ? li(`${signed(PDX.get(value, 'amount'))} army tradition (military power if at the cap)`) : undefined,
    add_stability_or_adm_power: (value) => li(`${green('+1')} stability (or ${green('+50')} administrative power if at the cap)`),
    add_legitimacy_or_monarch_power: (value) => li(`Gain legitimacy (or equivalent / monarch power if at the cap)`),
    change_mana: undefined,
    random_owned_province: undefined,
  });
  const SPECIAL_ANY: Record<string, Special> = {};

  // keys that exist both natively and as a scripted name should keep native handling
  const NATIVE_OVERRIDE = new Set<string>([]);

  function eventEffect(value: Value, ctx: Ctx, kind: string) {
    const id = Array.isArray(value) ? PDX.get(value, 'id') : value;
    const delay = Array.isArray(value) ? PDX.get(value, 'days') : null;
    const rnd = Array.isArray(value) ? PDX.get(value, 'random') : null;
    let html = `Trigger the ${kind === 'province' ? 'province ' : ''}event ${eventName(id)}`;
    if (delay && delay !== '0') {
      html += ` in ${yellow(days(delay))}`;
    }
    if (rnd) {
      html += ` (plus up to ${days(rnd)})`;
    }
    return li(html + ` <span class="dim">(${escape(id)})</span>`);
  }

  function leaderStats(value: Value) {
    if (!Array.isArray(value)) {
      return '';
    }
    const parts: string[] = [];
    for (const key of ['adm', 'dip', 'mil', 'fire', 'shock', 'manuever', 'siege']) {
      const found = PDX.get(value, key);
      if (found != null) {
        parts.push(`${key} ${yellow(escape(found))}`);
      }
    }
    const nm = PDX.get(value, 'name');
    return (nm ? ` named ${yellow(escape(nm))}` : '') + (parts.length ? ' (' + parts.join(', ') + ')' : '');
  }

  function leader(value: Value, what: string) {
    const art = /^[aeiou]/.test(what) ? 'an' : 'a';
    if (!Array.isArray(value)) {
      return li(`Gain ${art} ${what}`);
    }
    const tr = PDX.get(value, 'tradition');
    return li(`Gain ${art} ${what}${leaderStats(value)}${tr ? ` with ${yellow(escape(tr))} tradition` : ''}`);
  }

  function fallback(node: PNode, ctx: Ctx) {
    const key = node.key, value = node.value, op = node.op;
    const lk = Loc.raw(key);
    const label = lk && lk.trim() && lk.length < 60 && !/\$/.test(lk) ? Loc.format(lk) : escape(humanize(key));
    if (Array.isArray(value)) {
      // generic block: key = value pairs inside are shown in place
      const allSimple = value.every(child => child.op && !Array.isArray(child.value));
      if (allSimple && value.length && value.length <= 6) {
        const parts = value.map(child => `${escape(humanize(child.key)).toLowerCase()} ${yellow(isTag(child.value) || SCOPE_WORDS[String(child.value)] ? country(child.value) : isNum(child.value) ? fmtNum(child.value) : locName(child.value))}`);
        return li(`${ctx.neg ? 'NOT: ' : ''}${label}: ${parts.join(', ')}`, '', 'unknown');
      }
      return li(`${ctx.neg ? 'NOT: ' : ''}${label}:`, ul(block(value, sub(ctx, { neg: false }))), 'unknown');
    }
    if (ctx.mode === 'trigger') {
      if (value === 'yes' || value === 'no') {
        const pos = (value === 'yes') !== !!ctx.neg;
        return li(pos ? label : 'NOT: ' + label, '', 'unknown');
      }
      if (isNum(value)) {
        return li(`${label} is ${cmp(op, ctx.neg)} ${yellow(fmtNum(value))}`, '', 'unknown');
      }
      return li(`${ctx.neg ? 'NOT: ' : ''}${label}: ${isTag(value) || SCOPE_WORDS[String(value)] ? country(value) : yellow(locName(value))}`, '', 'unknown');
    }
    if (value === 'yes') {
      return li(label, '', 'unknown');
    }
    if (isNum(value)) {
      return li(`${label}: ${signed(value)}`, '', 'unknown');
    }
    return li(`${label}: ${isTag(value) || SCOPE_WORDS[String(value)] ? country(value) : yellow(locName(value))}`, '', 'unknown');
  }

  // ---------- public ----------
  /** A block as a readable HTML list */
  function describe(nodes: Val, mode: Mode, opts: DescribeOptions = {}) {
    const ctx: Ctx = { mode, neg: false, depth: 0, scope: opts.scope || 'country', opts };
    return ul(block(nodes, ctx), 'tt');
  }

  return {
    describe,
    modifierLines,
    missionTitle,
    humanize,
    locName,
    country,
    province,
    /** HTML for a £name£ text icon; sprites.hydrateIcons() fills it in */
    icon,
    _substitute: substitute,
  };
})();

// "which = X value = Y" or the short form "X = Y"
function varPair(value: Value): [string, string] {
  if (!Array.isArray(value)) {
    return [String(value), ''];
  }
  const which = PDX.get(value, 'which'), amount = PDX.get(value, 'value');
  if (which !== undefined) {
    return [String(which), amount !== undefined ? String(amount) : ''];
  }
  const first = value.find(node => node.op && !Array.isArray(node.value));
  return first ? [first.key, String(first.value)] : ['?', ''];
}
