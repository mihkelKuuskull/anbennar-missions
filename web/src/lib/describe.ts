// Turns EU4 trigger/effect script into readable English (as HTML lists).
import { PDX, type Block, type PNode, type Value } from './parser';
import { Loc } from './loc';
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
type Special = (v: Value, ctx: Ctx, n: PNode) => Out;

/** The table without its empty entries (entries left in to note that a key is deliberately not listed) */
/** A value's children: none unless it's a block */
const asBlock = (v: Value | null | undefined) => Array.isArray(v) ? v : [];

function dropEmpty<T>(table: Record<string, T | null | undefined | ''>) {
  for (const k of Object.keys(table)) {
    if (!table[k]) {
      delete table[k];
    }
  }
  return table as Record<string, T>;
}

export const Describe = (() => {
  const esc = (s: unknown) => Loc.esc(s);
  const icon = (name: string) => `<span class="ticon" data-icon="${esc(name)}"></span>`;
  const Y = (s: unknown) => `<span class="y">${s}</span>`;
  const G = (s: unknown) => `<span class="g">${s}</span>`;
  const R = (s: unknown) => `<span class="r">${s}</span>`;
  const code = (s: unknown) => `<code>${esc(s)}</code>`;

  // ---------- naming helpers ----------
  function humanize(k: unknown) {
    const s = String(k).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function locName(k: unknown): string {
    if (k == null) {
      return '';
    }
    const s = String(k);
    for (const c of [s, s.toUpperCase(), s + '_name', s + '_title', 'building_' + s]) {
      const r = Loc.raw(c);
      if (r !== undefined && r !== '') {
        return Loc.format(r, { icon: icon });
      }
    }
    // Anbennar's ancestor_X personalities often have no name of their own: use X's
    if (/^ancestor_/.test(s) && Loc.raw(s.slice(9)) !== undefined) {
      return locName(s.slice(9)) + ' (ancestor)';
    }
    return esc(humanize(s));
  }
  const isTag = (v: unknown) => /^[A-Z][A-Z0-9]{2}$/.test(String(v)) && !/^(AND|NOT|NOR|OR|YES|NO)$/.test(String(v));
  const isNum = (v: unknown) => /^-?\d+(\.\d+)?$/.test(String(v));
  const SCOPE_WORDS: Record<string, string> = { ROOT: 'us', THIS: 'this', FROM: 'From', PREV: 'the previous scope', FROMFROM: 'FromFrom', PREVPREV: 'the scope before previous' };
  function country(v: unknown): string {
    if (v == null) {
      return '';
    }
    const s = String(v);
    if (SCOPE_WORDS[s] || SCOPE_WORDS[s.toUpperCase()]) {
      return Y(SCOPE_WORDS[s] || SCOPE_WORDS[s.toUpperCase()]);
    }
    if (s.startsWith('event_target:')) {
      return Y(esc(humanize(s.slice(13)))) + ' <span class="dim">(saved target)</span>';
    }
    if (isNum(s)) {
      return province(s);
    }
    if (isTag(s)) {
      const r = Loc.raw(s);
      return Y(r !== undefined ? Loc.format(r) : esc(s));
    }
    return Y(locName(s));
  }

  function province(v: unknown): string {
    const s = String(v);
    if (isNum(s)) {
      const r = Loc.raw('PROV' + s);
      return Y(r !== undefined ? Loc.format(r) : 'province ' + s) + `<span class="dim"> (#${s})</span>`;
    }
    return country(s);
  }
  const an = (w: unknown) => /^[aeiou]/i.test(String(w).replace(/<[^>]+>/g, '')) ? 'an' : 'a';
  // ruler/heir/consort personality: the key may or may not carry _personality; see locName for ancestor_X
  const personalityName = (v: unknown) => locName(String(v).replace(/_personality$/, '') + '_personality');
  // sentence subject with verb agreement: ROOT -> "We have", else "Castanor has"
  const subj = (v: unknown, one: string, we: string) => isRoot(v) ? `We ${we}` : `${capFirst(country(v))} ${one}`;
  const isRoot = (v: unknown) => String(v).toUpperCase() === 'ROOT';
  // upper-case the first visible letter of an HTML fragment ("[Root.Monarch.GetName] is…" -> "Our ruler is…")
  const capFirst = (h: unknown) => String(h).replace(/^((?:<[^>]*>|\s)*)([a-z])/, (m, a: string, b: string) => a + b.toUpperCase());
  // Special unit counts (num_of_rajput…): the game's HAVE_AT_LEAST_<UNIT>_THAN text names the unit ("War Artificer Regiments").
  function unitName(k: string) {
    const u = k.replace(/^num_of_/, '').toUpperCase();
    for (const key of [u, u.replace(/S$/, ''), u + 'S']) {
      const m = Loc.plain(Loc.raw(`HAVE_AT_LEAST_${key}_THAN`) || '').match(/^Have at least \S+ (.+?)\.?\s*$/);
      if (m) {
        return m[1];
      }
    }
    return null;
  }

  // Mods rename the Papacy (Anbennar: "Rectorate"); take the name from ARE_PAPAL_CONTROLLER ("Are the Papal controller").
  // Same for Papal influence: PAPAL_INFLUENCE ("Rectorate Influence").
  // Same for cardinals: PAPACY_ACTIVE_CARDINALS ("Active Veridicals").
  function papal(s: string) {
    if (/Papal controller/.test(s)) {
      const m = Loc.plain(Loc.raw('ARE_PAPAL_CONTROLLER') || '').match(/^Are (?:the )?(.+?) controller$/i);
      if (m) {
        s = s.replace(/Papal controller/g, `${m[1]} controller`);
      }
    }
    if (/Papal influence/.test(s)) {
      const m = Loc.plain(Loc.raw('PAPAL_INFLUENCE') || '').match(/^(.+?) influence$/i);
      if (m) {
        s = s.replace(/Papal influence/g, `${m[1]} influence`);
      }
    }
    if (/\bcardinals?\b/.test(s)) {
      // PAPACY_ACTIVE_CARDINALS: "Active Cardinals" (Anbennar: "Active Veridicals")
      const m = Loc.plain(Loc.raw('PAPACY_ACTIVE_CARDINALS') || '').match(/^Active (.+?)s$/i);
      if (m) {
        s = s.replace(/\bcardinal(s?)\b/g, (x, pl: string) => m[1].toLowerCase() + pl);
      }
    }
    return s;
  }
  // "Religion is the same as ours" / "… as that of Castanor"
  const sameAs = (v: unknown) => isRoot(v) ? Y('ours') : 'that of ' + country(v);
  const its = (v: unknown) => isRoot(v) ? 'our' : 'its';
  function fmtNum(v: unknown) {
    const n = parseFloat(String(v));
    if (isNaN(n)) {
      return esc(v);
    }
    return String(Math.round(n * 1000) / 1000);
  }

  function signed(v: unknown, invert = false, suffix = '') {
    const n = parseFloat(String(v));
    if (isNaN(n)) {
      return Y(esc(v));
    }
    const t = (n > 0 ? '+' : '') + fmtNum(v) + suffix;
    return (n >= 0) !== invert ? G(t) : R(t);
  }

  function days(d: unknown) {
    const n = parseInt(String(d));
    if (isNaN(n)) {
      return esc(d);
    }
    if (n < 0) {
      return 'until the end of the game';
    }
    if (n % 365 === 0) {
      return `${n / 365} year${n === 365 ? '' : 's'}`;
    }
    if (n >= 365) {
      return `${(n / 365).toFixed(1)} years`;
    }
    if (n % 30 === 0) {
      return `${n / 30} month${n === 30 ? '' : 's'}`;
    }
    return `${n} days`;
  }

  function duration(block: Val) {
    const d = PDX.get(block, 'duration'), y = PDX.get(block, 'years'), m = PDX.get(block, 'months'), dd = PDX.get(block, 'days');
    if (y != null) {
      return `${fmtNum(y)} years`;
    }
    // whole years read as years, like the game ("This Casus Belli will last for 10 years")
    if (m != null) {
      return Number(m) % 12 === 0 && Number(m) > 0 ? `${Number(m) / 12} year${Number(m) === 12 ? '' : 's'}` : `${fmtNum(m)} months`;
    }
    if (dd != null) {
      return days(dd);
    }
    if (d != null) {
      return days(d);
    }
    return null;
  }

  /** " for 0.0% of the cost, and 25.0% of the time" (both default to the full amount) */
  function costAndTime(v: Val) {
    const pct = (x: unknown) => Y((parseFloat(String(x ?? 1)) * 100).toFixed(1) + '%');
    return ` for ${pct(PDX.get(v, 'cost'))} of the cost, and ${pct(PDX.get(v, 'speed'))} of the time`;
  }

  /** ' for 10 years', ' until the end of the game' or '' */
  function forDuration(block: Val) {
    const d = duration(block);
    return !d ? '' : d === days(-1) ? ' ' + d : ` for ${Y(d)}`;
  }

  // comparison words for numeric triggers (EU4 '=' means '>=')
  function cmp(op: string | null, neg?: boolean) {
    let w = ({ '=': 'at least', '>=': 'at least', '>': 'more than', '<': 'less than', '<=': 'at most', '!=': 'not', '?=': 'at least' } as Record<string, string>)[op ?? ''] || 'at least';
    if (neg) {
      w = ({ 'at least': 'less than', 'more than': 'at most', 'less than': 'at least', 'at most': 'more than', 'not': 'exactly' } as Record<string, string>)[w];
    }
    return w;
  }

  function negate(s: string) {
    const rules: [RegExp, string][] = [
      [/^Is /, 'Is NOT '], [/^Are /, 'Are NOT '], [/^Was /, 'Was NOT '], [/^Has /, 'Does NOT have '], [/^Have /, 'Do NOT have '],
      [/^Owns /, 'Does NOT own '], [/^Controls /, 'Does NOT control '], [/^Can /, 'Can NOT '], [/^Knows /, 'Does NOT know '],
      [/^Uses /, 'Does NOT use '], [/^Employs /, 'Does NOT employ '], [/^Borders /, 'Does NOT border '],
    ];
    for (const [re, rep] of rules) {
      if (re.test(s)) {
        return s.replace(re, rep);
      }
    }
    return 'NOT: ' + s;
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
  function modifierName(k: unknown) {
    k = String(k);
    // the engine's own names for some modifiers differ from the key: heavy_ship_power -> HEAVYSHIP_POWER,
    // local_manpower_modifier -> LOCAL_MANPOWER, num_accepted_cultures -> MODIFIER_ACCEPTED_CULTURES (before the
    // trigger's own "num_accepted_cultures" text)
    // a key can also name a sentence-long explanation (DIPLOMATIC_REPUTATION): prefer a candidate that reads like a label
    let found: string | undefined;
    const K = String(k).toUpperCase();
    const engine = ENGINE_MODIFIER_LOC[String(k)];
    for (const c of [...(engine ? [engine] : []), 'MODIFIER_' + K,...(/^NUM_/.test(K) ? ['MODIFIER_' + K.slice(4)] : []), K,'modifier_' + k, k, K.replace(/^(HEAVY|LIGHT)_SHIP_/, '$1SHIP_'), K.replace(/_MODIFIER$/, '')]) {
      const r = Loc.raw(c);
      if (r === undefined || r === '') {
        continue;
      }
      found ??= r;
      if (!/\.\s*$/.test(r)) {
        found = r;
        break;
      }
    }
    if (found !== undefined) {
      return Loc.format(found.replace(/\$[A-Z_]+\$/g, '').trim() || found, { icon: icon });
    }
    return esc(humanize(k));
  }

  function isPercentModifier(k: string, v: unknown) {
    const n = parseFloat(String(v));
    if (/^(yearly_army_professionalism|yearly_karma_decay)$/.test(k)) {
      return true;
    }
    // flat amounts the game shows without a percent sign ("Merchant Trade Power: +10.00", "Monthly Autonomy Change: -0.05")
    if (/^(placed_merchant_power|(country|monarch)_(admin|diplomatic|military)_power|war_exhaustion|local_autonomy|global_autonomy|local_governing_cost_increase|(local_)?own_coast_naval_combat_bonus|local_defender_dice_roll_bonus|movement_speed_in_fleet_modifier|candidate_random_bonus|interest)$/.test(k)) {
      return false;
    }
    if (/(_modifier|_efficiency|_cost|_chance|_speed|discipline|morale|_size|_time|interest|power$|_damage|_combat_ability|_reduction|_impact|tolerance_of_heathens_never|_bonus|_increase|_weight|_multiplier)$/.test(k) && !/(^tolerance|^max_|^trade_goods_size$|^(monthly|yearly)_(?!.*_modifier$)|_slots|^global_unrest|^local_unrest|^prestige$|^legitimacy$|^diplomats$|^merchants$|^colonists$|^missionaries$)/.test(k)) {
      return true;
    }
    // monthly/yearly gains are flat amounts ("Monthly Vainglory: +0.30", "Yearly Corruption: +0.10"),
    // except army professionalism (shown as "+0.5%") and karma/paragonhood decay (a share of the current value)
    if (/^(monthly|yearly)_/.test(k)) {
      return false;
    }
    return Math.abs(n) < 1 && !Number.isInteger(n);
  }

  function modifierLines(block: Val) {
    if (!Array.isArray(block)) {
      return [];
    }
    const out: string[] = [], last: string[] = [];
    for (const n of block) {
      if (!n.op || Array.isArray(n.v)) {
        continue;
      }
      if (/^(picture|religion|secondary_religion|is_bad|desc|icon|monarch_power|allow_only_[a-z_]+)$/.test(n.k)) {
        continue;
      }
      // is_<unit>_modifier = yes limits the modifier to one unit type: the game says so in a line at the end
      const only = /^is_([a-z_]+)_modifier$/.exec(n.k);
      const onlyLoc = only && n.v === 'yes' ? Loc.raw(`ONLY_${only[1].toUpperCase()}_MODIFIER`) : undefined;
      if (onlyLoc) {
        last.push(Loc.format(onlyLoc, { icon: icon }));
        continue;
      }
      if (n.v === 'yes' || n.v === 'no') {
        out.push(`${modifierName(n.k)}: ${Y(n.v === 'yes' ? 'Yes' : 'No')}`);
        continue;
      }
      if (!isNum(n.v)) {
        continue;
      }
      const pct = isPercentModifier(n.k, n.v);
      const val = pct ? parseFloat(n.v) * 100 : parseFloat(n.v);
      const bad = BAD_WHEN_POSITIVE.test(n.k) && !GOOD_EXCEPT.test(n.k);
      out.push(`${modifierName(n.k)}: ${signed(String(Math.round(val * 100) / 100), bad, pct ? '%' : '')}`);
    }
    return out.concat(last);
  }

  function modifierBlock(name: unknown, ctx?: Ctx) {
    const mb = Data.modifiers.get(String(name));
    const lines = mb ? modifierLines(mb) : [];
    const desc = Loc.raw('desc_' + name) || Loc.raw(name + '_desc');
    let html = '';
    if (lines.length) {
      html += '<ul class="mods">' + lines.map(l => `<li>${l}</li>`).join('') + '</ul>';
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
  const plural = (n: string, one: string, many: string) => parseFloat(n) === 1 ? one : many;
  const SENT_T: Record<string, (cmp: string, n: string) => string> = {
    treasury: (c, n) => `Has ${c} ${Y(n)} in the treasury`,
    num_of_times_expanded_infrastructure: (c, n) => `Infrastructure has been expanded ${c} ${Y(n)} ${plural(n, 'time', 'times')}`,
    num_of_times_improved: (c, n) => `Has been developed ${c} ${Y(n)} ${plural(n, 'time', 'times')}`,
    num_of_times_improved_by_owner: (c, n) => `Has been developed by its owner ${c} ${Y(n)} ${plural(n, 'time', 'times')}`,
    num_of_loans: (c, n) => `Has ${c} ${Y(n)} ${plural(n, 'loan', 'loans')}`,
    num_of_cavalry: (c, n) => `Has ${c} ${Y(n)} cavalry ${plural(n, 'regiment', 'regiments')}`,
    num_of_infantry: (c, n) => `Has ${c} ${Y(n)} infantry ${plural(n, 'regiment', 'regiments')}`,
    num_of_artillery: (c, n) => `Has ${c} ${Y(n)} artillery ${plural(n, 'regiment', 'regiments')}`,
    num_of_heavy_ship: (c, n) => `Has ${c} ${Y(n)} heavy ${plural(n, 'ship', 'ships')}`,
    num_of_light_ship: (c, n) => `Has ${c} ${Y(n)} light ${plural(n, 'ship', 'ships')}`,
    num_of_galley: (c, n) => `Has ${c} ${Y(n)} ${plural(n, 'galley', 'galleys')}`,
    num_of_transport: (c, n) => `Has ${c} ${Y(n)} ${plural(n, 'transport', 'transports')}`,
    years_of_income: (c, n) => `Has ${c} ${Y(n)} years of income in the treasury`,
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
  const VAL_T = dropEmpty<(v: string) => string>({
    advisor: v => `Employs ${an(locName(v))} ${Y(locName(v))}`,
    has_age_ability: v => `Has unlocked the age ability ${Y(locName(v))}`,
    consort_culture: v => `Consort culture is ${Y(locName(v))}`,
    template: v => `Is ${Y(locName(v))}`,
    has_church_aspect: v => `Has the church aspect ${Y(locName(v))}`,
    has_unlocked_cult: v => `Has unlocked the cult ${Y(locName(v))}`,
    has_heir: null,
    tag: v => `Is ${country(v)}`,
    was_tag: v => `Was ${country(v)} at some point`,
    is_or_was_tag: v => `Is or was ${country(v)}`,
    owned_by: v => `Is owned by ${country(v)}`,
    controlled_by: v => `Is controlled by ${country(v)}`,
    owns: v => `Owns ${province(v)}`,
    owns_core_province: v => `Owns ${province(v)} as a core`,
    controls: v => `Controls ${province(v)}`,
    owns_or_vassal_of: v => `Owns ${province(v)} or is a vassal of its owner`,
    owns_or_subject_of: v => `${province(v)} is owned by us or our subject`,
    owns_or_non_sovereign_subject_of: v => `${province(v)} is owned by us or our non-tributary subject`,
    country_or_subject_holds: v => `Is owned by ${country(v)} or ${its(v)} subjects`,
    country_or_non_sovereign_subject_holds: v => `Is owned by ${country(v)} or ${its(v)} non-tributary subjects`,
    country_or_subject_holds_or_uncolonized: v => `Is owned by ${country(v)}, ${its(v)} subjects, or uncolonized`,
    owned_by_subject_of: v => `Is owned by a subject of ${country(v)}`,
    is_core: v => `Is a core of ${country(v)}`,
    is_claim: v => `${subj(v, 'has', 'have')} a claim on it`,
    is_permanent_claim: v => `${subj(v, 'has', 'have')} a permanent claim on it`,
    is_capital_of: v => `Is the capital of ${country(v)}`,
    capital: v => `Capital is ${province(v)}`,
    province_id: v => `Is ${province(v)}`,
    culture: v => isTag(v) || SCOPE_WORDS[String(v)] ? `Culture is the same as ${sameAs(v)}` : `Culture is ${Y(locName(v))}`,
    primary_culture: v => `Primary culture is ${Y(locName(v))}`,
    culture_group: v => `Culture group is ${Y(locName(v))}`,
    accepted_culture: v => `${Y(locName(v))} is an accepted culture`,
    religion: v => `Religion is ${isTag(v) || SCOPE_WORDS[String(v)] ? 'the same as ' + sameAs(v) : Y(locName(v))}`,
    religion_group: v => `Religion group is ${Y(locName(v))}`,
    dominant_religion: v => `Dominant religion is ${Y(locName(v))}`,
    secondary_religion: v => `Secondary religion is ${Y(locName(v))}`,
    trade_goods: v => `Produces ${Y(locName(v))}`,
    has_terrain: v => `Terrain is ${Y(locName(v))}`,
    has_climate: v => `Climate is ${Y(locName(v))}`,
    has_winter: v => `Has ${Y(locName(v))}`,
    has_monsoon: v => `Has ${Y(locName(v))}`,
    continent: v => `Is in ${Y(locName(v))}`,
    area: v => `Is in the ${Y(locName(v))} area`,
    region: v => `Is in the ${Y(locName(v))} region`,
    superregion: v => `Is in the ${Y(locName(v))} super-region`,
    colonial_region: v => `Is in ${Y(locName(v))}`,
    province_group: v => `Is in province group ${Y(locName(v))}`,
    trade_node: v => `Is in the ${Y(locName(v))} trade node`,
    has_building: v => `Has a ${Y(locName(v))}`,
    has_province_modifier: v => `Has the province modifier ${Y(locName(v))}`,
    has_country_modifier: v => `Has the country modifier ${Y(locName(v))}`,
    has_ruler_modifier: v => `Ruler has the modifier ${Y(locName(v))}`,
    has_country_flag: v => `Has country flag ${code(v)}`,
    has_province_flag: v => `Has province flag ${code(v)}`,
    has_global_flag: v => `Global flag ${code(v)} is set`,
    has_ruler_flag: v => `Ruler has flag ${code(v)}`,
    has_heir_flag: v => `Heir has flag ${code(v)}`,
    had_country_flag: null,
    has_saved_event_target: v => `Event target ${code(v)} is saved`,
    has_saved_global_event_target: v => `Global event target ${code(v)} is saved`,
    has_idea_group: v => `Has the ${Y(locName(v))} idea group`,
    full_idea_group: v => `Has completed the ${Y(locName(v))} idea group`,
    has_idea: v => `Has the idea ${Y(locName(v))}`,
    government: v => `Government is ${Y(locName(v))}`,
    has_reform: v => `Has the government reform ${Y(locName(v))}`,
    technology_group: v => `Technology group is ${Y(locName(v))}`,
    has_institution: v => `Has embraced ${Y(locName(v))}`,
    is_institution_enabled: v => `${Y(locName(v))} has appeared`,
    current_age: v => `Current age is ${Y(locName(v))}`,
    has_estate: v => `Has the ${Y(locName(v))} estate`,
    has_estate_privilege: v => `Has granted the estate privilege ${Y(locName(v))}`,
    has_state_edict: v => `Has the state edict ${Y(locName(v))}`,
    has_disaster: v => `Is suffering the disaster ${Y(locName(v))}`,
    has_great_project: v => `Has the monument ${Y(locName(v))}`,
    has_government_attribute: v => `Government has the attribute ${Y(modifierName(v))}`,
    has_dlc: v => `Has DLC ${Y(esc(v))}`,
    alliance_with: v => `Is allied with ${country(v)}`,
    is_subject_of: v => isRoot(v) ? `Is ${Y('our')} subject` : `Is a subject of ${country(v)}`,
    vassal_of: v => isRoot(v) ? `Is ${Y('our')} vassal` : `Is a vassal of ${country(v)}`,
    overlord_of: v => `Is the overlord of ${country(v)}`,
    junior_union_with: v => `Is the junior partner of ${country(v)}`,
    senior_union_with: v => `Is the senior partner of ${country(v)}`,
    marriage_with: v => `Has a royal marriage with ${country(v)}`,
    war_with: v => `Is at war with ${country(v)}`,
    truce_with: v => `Has a truce with ${country(v)}`,
    is_rival: v => `Is a rival of ${country(v)}`,
    is_enemy: v => `Is an enemy of ${country(v)}`,
    is_neighbor_of: v => `Borders ${country(v)}`,
    has_discovered: v => `Has discovered ${province(v)}`,
    guarantees: v => `Guarantees ${country(v)}`,
    is_colonial_nation_of: v => `Is a colonial nation of ${country(v)}`,
    trade_embargo_by: v => `Is embargoed by ${country(v)}`,
    trade_embargoing: v => `Is embargoing ${country(v)}`,
    has_spy_network_from: null,
    has_spy_network_in: null,
    tribal_land_of: v => `Is tribal land of ${country(v)}`,
    is_subject_of_type: v => { const n = locName(v); return `Is ${an(n)} ${Y(n)}`; },
    num_of_owned_provinces_with: null,
    has_construction: v => `Is constructing a ${Y(locName(v))}`,
    employed_advisor: null,
    has_personal_deity: v => `Worships ${Y(locName(v))}`,
    has_unit_type: v => `Uses ${Y(locName(v))} units`,
    mission_completed: v => `Has completed the mission ${Y(missionTitle(v))}`,
    has_completed_mission: null,
    ruler_has_personality: v => `Ruler has the ${Y(personalityName(v))} trait`,
    heir_has_personality: v => `Heir has the ${Y(personalityName(v))} trait`,
    consort_has_personality: v => `Consort has the ${Y(personalityName(v))} trait`,
    dynasty: v => `Ruler dynasty is ${Y(locName(v))}`,
    faction_in_power: v => `${Y(locName(v))} faction is in power`,
    is_incident_happened: v => `Incident ${Y(locName(v))} has happened`,
    hre_reform_passed: v => `Imperial reform ${Y(locName(v))} has been passed`,
    has_harmonized_with: v => `Has harmonized with ${Y(locName(v))}`,
    has_mercenary_company: v => `Has hired ${Y(locName(v))}`,
    has_leader: v => `Has the leader ${Y(esc(v))}`,
    has_adm_advisor: null,
    has_dip_advisor: null,
    has_mil_advisor: null,
    government_rank: null,
    rank: null,
    total_number_of_cardinals: null,
    has_opinion_modifier: null,
    has_supply_depot: v => `Has a supply depot`,
    is_capital_of_ruler: null,
    heir_nationality: v => `Heir is from ${country(v)}`,
    ruler_religion: v => `Ruler religion is ${Y(locName(v))}`,
    heir_religion: v => `Heir religion is ${Y(locName(v))}`,
    ruler_culture: v => `Ruler culture is ${Y(locName(v))}`,
    heir_culture: v => `Heir culture is ${Y(locName(v))}`,
    has_trade_company_investment_in_area: null,
    has_casus_belli: null,
    has_climate_type: null,
    is_in_trade_league_with: v => `Is in a trade league with ${country(v)}`,
    is_league_enemy: v => `Is a league enemy of ${country(v)}`,
    produces_more_than: null,
    is_strongest_trade_power: v => `Is the strongest trade power in ${country(v)}`,
    has_owner_religion: null,
    has_won_war_against: v => `Has won a war against ${country(v)}`,
    controlled_by_owner: null,
    is_looted: null,
    is_subject_of_type_with_overlord: null,
    preferred_emperor: v => `${subj(v, 'is', 'are')} the preferred Emperor`,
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
    const r = Loc.raw(name + '_title');
    return r !== undefined ? Loc.format(r) : esc(humanize(name));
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
  Object.keys(ADD_E).forEach(k => { if (!ADD_E[k][0]) {
    delete ADD_E[k];
  } });

  const VAL_E = dropEmpty<(v: string) => string>({
    center_of_trade: v => `Center of trade level becomes ${Y(esc(v))}`,
    set_country_flag: v => `<span class="dim">Set country flag ${code(v)}</span>`,
    clr_country_flag: v => `<span class="dim">Clear country flag ${code(v)}</span>`,
    set_province_flag: v => `<span class="dim">Set province flag ${code(v)}</span>`,
    clr_province_flag: v => `<span class="dim">Clear province flag ${code(v)}</span>`,
    set_global_flag: v => `<span class="dim">Set global flag ${code(v)}</span>`,
    clr_global_flag: v => `<span class="dim">Clear global flag ${code(v)}</span>`,
    set_ruler_flag: v => `<span class="dim">Set ruler flag ${code(v)}</span>`,
    clr_ruler_flag: v => `<span class="dim">Clear ruler flag ${code(v)}</span>`,
    save_event_target_as: v => `<span class="dim">Save this as event target ${code(v)}</span>`,
    save_global_event_target_as: v => `<span class="dim">Save this as global event target ${code(v)}</span>`,
    clear_global_event_target: v => `<span class="dim">Clear global event target ${code(v)}</span>`,
    change_culture: v => `Change culture to ${isTag(v) || SCOPE_WORDS[String(v)] ? sameAs(v) : Y(locName(v))}`,
    change_religion: v => `Change religion to ${isTag(v) || SCOPE_WORDS[String(v)] ? sameAs(v) : Y(locName(v))}`,
    change_primary_culture: v => `Change primary culture to ${isTag(v) || SCOPE_WORDS[String(v)] ? sameAs(v) : Y(locName(v))}`,
    add_accepted_culture: v => `Accept the ${Y(locName(v))} culture`,
    remove_accepted_culture: v => `No longer accept the ${Y(locName(v))} culture`,
    change_trade_goods: v => `Change trade goods to ${Y(locName(v))}`,
    change_technology_group: v => `Change technology group to ${Y(locName(v))}`,
    change_unit_type: v => `Change unit type to ${Y(locName(v))}`,
    change_government: v => `Change government to ${Y(locName(v))}`,
    add_government_reform: v => `Enact the government reform ${Y(locName(v))}`,
    remove_government_reform: v => `Remove the government reform ${Y(locName(v))}`,
    set_government_rank: v => `Set government rank to ${Y(locName('RANK_' + v) || v)}`,
    add_building: v => `Gain a ${Y(locName(v))}`,
    remove_building: v => `Lose the ${Y(locName(v))}`,
    remove_country_modifier: v => `Lose the country modifier ${Y(locName(v))}`,
    remove_province_modifier: v => `Lose the province modifier ${Y(locName(v))}`,
    remove_ruler_modifier: v => `Lose the ruler modifier ${Y(locName(v))}`,
    remove_province_triggered_modifier: v => `Lose ${Y(locName(v))}`,
    add_idea: v => `Gain the idea ${Y(locName(v))}`,
    add_idea_group: v => `Gain the idea group ${Y(locName(v))}`,
    set_capital: v => `Move the capital to ${province(v)}`,
    move_capital: v => `Move the capital to ${province(v)}`,
    rename_capital: v => `Rename the capital to ${Y(esc(v))}`,
    change_province_name: v => `Rename the province to ${Y(esc(v))}`,
    rename_province: v => `Rename the province to ${Y(esc(v))}`,
    change_tag: v => `Become ${country(v)}`,
    override_country_name: v => `Our country is now called ${Y(locName(v))}`,
    restore_country_name: () => 'Restore our original country name',
    add_ruler_personality: v => `Ruler gains the ${Y(personalityName(v))} trait`,
    add_heir_personality: v => `Heir gains the ${Y(personalityName(v))} trait`,
    remove_ruler_personality: v => `Ruler loses the ${Y(personalityName(v))} trait`,
    add_consort_personality: v => `Consort gains the ${Y(personalityName(v))} trait`,
    complete_mission: v => `Complete the mission ${Y(missionTitle(v))}`,
    swap_non_generic_missions: () => 'Unlock new missions (swap in country-specific mission trees)',
    discover_country: v => `Discover the territory known to ${country(v)}`,
    add_historical_friend: v => `Become historical friends with ${country(v)}`,
    add_historical_rival: v => `Become historical rivals with ${country(v)}`,
    remove_historical_friend: v => `No longer historical friends with ${country(v)}`,
    release: v => `Release ${country(v)}`,
    vassalize: v => `${subj(v, 'becomes', 'become')} our vassal`,
    inherit: v => `Inherit ${country(v)}`,
    create_alliance: v => `Form an alliance with ${country(v)}`,
    create_marriage: v => `Form a royal marriage with ${country(v)}`,
    create_vassal: v => `${subj(v, 'becomes', 'become')} our vassal`,
    create_union: v => `Form a personal union over ${country(v)}`,
    break_alliance: v => `Break the alliance with ${country(v)}`,
    break_union: v => `Break the union with ${country(v)}`,
    white_peace: v => `White peace with ${country(v)}`,
    unlock_merc_company: null,
    set_estate_privilege: v => `Grant the privilege ${Y(locName(v))}`,
    remove_estate_privilege: v => `Revoke the privilege ${Y(locName(v))}`,
    set_ruler_religion: v => `Ruler religion becomes ${Y(locName(v))}`,
    set_ruler_culture: v => `Ruler culture becomes ${Y(locName(v))}`,
    set_heir_religion: v => `Heir religion becomes ${Y(locName(v))}`,
    set_heir_culture: v => `Heir culture becomes ${Y(locName(v))}`,
    add_institution: v => `${Y(locName(v))} is fully embraced here`,
    embrace_institution: v => `Embrace ${Y(locName(v))}`,
    add_harmonized_religion: v => `Harmonize with ${Y(locName(v))}`,
    set_hre_religion: v => `HRE official religion becomes ${Y(locName(v))}`,
    set_personal_deity: v => `Worship ${Y(locName(v))}`,
    add_great_project: v => `Gain the monument ${Y(locName(v))}`,
    add_trade_node_income: null,
    change_controller: v => `Controller changes to ${country(v)}`,
    change_owner: v => `Owner changes to ${country(v)}`,
    add_disaster_progress: null,
    remove_cores_on_province: null,
    enable_hre_leagues: () => 'Enable HRE leagues',
    add_cardinal: () => papal('Gain a cardinal'),
    set_papal_controller: v => papal(`${subj(v, 'becomes', 'become')} the Papal controller`),
    kill_heir: () => 'The heir dies',
    kill_ruler: () => 'The ruler dies',
    exile_ruler_as: v => `Exile the ruler`,
    remove_advisor: v => `Remove the ${Y(locName(v))} advisor`,
    set_dynasty: v => `Change ruler dynasty to ${Y(locName(v))}`,
    add_reform_center: v => `Become a center of reformation for ${Y(locName(v))}`,
    set_ai_attitude: null,
    set_in_empire: v => v === 'yes' ? 'Join the HRE' : 'Leave the HRE',
    set_hre_religion_locked: null,
    kill_units: null,
    change_mercantilism: null,
    cede_province: v => `Cede this province to ${country(v)}`,
    add_permanent_power_projection: null,
    remove_estate: null,
    add_queen_heir_or_disinherit: null,
    add_cb: null,
    set_seat_in_parliament: v => v === 'yes' ? 'Gain a seat in parliament' : 'Lose the seat in parliament',
    change_siege: null,
    set_variable_to_scope: null,
    set_revolution_target: null,
    add_named_unrest: null,
    create_colony: v => `Create a colony of ${fmtNum(v)} settlers`,
    add_siberian_construction: v => `Gain ${G(fmtNum(v))} Siberian frontier settlers`,
    change_estate_land_share: null,
    add_reform_progress: null,
    release_all_subjects: () => 'Release all subjects',
    join_league: null,
    convert_to_trade_company: () => 'Convert to a trade company',
    declare_war: v => `Declare war on ${country(v)}`,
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
    const s = items.filter(Boolean).join('');
    return s ? `<ul${cls ? ` class="${cls}"` : ''}>${s}</ul>` : '';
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
    let t = text;
    // conditional blocks (may nest; loop until stable)
    for (let guard = 0; guard < 20; guard++) {
      const m = /\[\[(!?)([\w]+)\]/.exec(t);
      if (!m) {
        break;
      }
      // find matching closing ]
      let depth = 1, i = m.index + m[0].length;
      while (i < t.length && depth > 0) {
        if (t.startsWith('[[', i)) {
          depth++;
          i += 2;
          continue;
        }
        if (t[i] === ']') {
          depth--;
        }
        i++;
      }
      const inner = t.slice(m.index + m[0].length, i - 1);
      const has = Object.prototype.hasOwnProperty.call(args, m[2]);
      const keep = m[1] === '!' ? !has : has;
      t = t.slice(0, m.index) + (keep ? inner : '') + t.slice(i);
    }
    t = t.replace(/\$([\w]+)(?:\|([^$]*))?\$/g, (all, k: string, def: string | undefined) => Object.prototype.hasOwnProperty.call(args, k) ? args[k] : (def !== undefined ? def : all));
    return t;
  }

  function expandScripted(def: ScriptedDef, value: Val) {
    const args: Record<string, string> = {};
    if (Array.isArray(value)) {
      for (const n of value) {
        if (n.op && !Array.isArray(n.v)) {
          args[n.k] = n.v;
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
    try { ast = PDX.parse(substitute(def.text, args)); } catch (e) { ast = []; }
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
      const n = nodes[i];
      try {
        const r = node(n, ctx, nodes, i);
        if (Array.isArray(r)) {
          out.push(...r);
        } else if (r) {
          out.push(r);
        }
      } catch (e) {
        console.warn('describe error', n, e);
        out.push(li(`${code(n.k)} <span class="dim">(could not describe)</span>`));
      }
    }
    return out;
  }

  // see the if/else case in node(): the lines to show for an if + else pair whose branches are the same custom
  // tooltips but for a £yes£/£no£ mark, or null
  function tooltipPair(ifV: Value | null, next: PNode | undefined, ctx: Ctx) {
    if (!next || next.k.toLowerCase() !== 'else' || !Array.isArray(ifV) || !Array.isArray(next.v)) {
      return null;
    }
    const keys = (b: Block) => {
      const shown = b.filter(x => x.k.toLowerCase() !== 'limit' && !(/^hidden_(effect|trigger)$/i.test(x.k) && !ctx.opts.showHidden));
      return shown.length && shown.every(x => x.k.toLowerCase() === 'custom_tooltip' && typeof x.v === 'string' && Loc.raw(x.v) !== undefined)
        ? shown.map(x => String(x.v)) : null;
    };
    const a = keys(ifV), b = keys(next.v);
    if (!a || !b || a.length !== b.length) {
      return null;
    }
    const unmarked = (key: string) => String(Loc.raw(key)).replace(/[£¤](yes|no)[£¤]\s*/gi, '');
    if (!a.every((key, i) => Loc.plain(unmarked(key)).trim() === Loc.plain(unmarked(b[i])).trim())) {
      return null;
    }
    return a.map(key => li(Loc.format(unmarked(key), { icon: icon }), '', 'custom'));
  }

  function sub(ctx: Ctx, patch: Partial<Ctx>): Ctx {
    return Object.assign({}, ctx, patch, { depth: ctx.depth + 1 });
  }

  function limitAndBody(v: Val, ctx: Ctx, scopeKind?: string) {
    if (!Array.isArray(v)) {
      return { limit: '', body: [] };
    }
    const lim = v.flatMap(n => n.k.toLowerCase() === 'limit' && Array.isArray(n.v) ? n.v : []);
    const rest = v.filter(n => n.k.toLowerCase() !== 'limit' && !(n.k === 'type' && /^(all|any)$/i.test(String(n.v))));
    const limHtml = lim.length ? ul(block(lim, sub(ctx, { mode: 'trigger', neg: false, scope: scopeKind || ctx.scope })), 'cond') : '';
    return { limit: limHtml, body: rest };
  }

  // a short limit (only "TAG exists" / simple yes-no checks) written on one line, or null
  function inlineLimit(v: Val) {
    if (!Array.isArray(v)) {
      return null;
    }
    const lim = v.flatMap(n => n.k.toLowerCase() === 'limit' && Array.isArray(n.v) ? n.v : []).filter(n => n.op);
    if (!lim.length || lim.length > 4) {
      return null;
    }
    if (lim.every(n => n.k === 'exists' && isTag(n.v))) {
      const names = lim.map(n => country(n.v));
      return (names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]) + (names.length === 1 ? ' exists' : names.length === 2 ? ' both exist' : ' all exist');
    }
    return null;
  }

  function node(n: PNode, ctx: Ctx, siblings: Block, idx: number) {
    let k = n.k;
    const { v, op } = n;
    const mode = ctx.mode;
    if (ctx.depth > 40) {
      return li('…');
    }
    // bare value
    if (op === null) {
      return li(Y(esc(k)));
    }
    // keywords are case-insensitive in the game
    const kl = k.toLowerCase();
    if (/^(and|or|not|nor|nand)$/.test(kl)) {
      k = k.toUpperCase();
    }
    else if (/^(if|else|else_if|limit|hidden_effect|hidden_trigger|custom_tooltip|tooltip)$/.test(kl)) {
      k = kl;
    }
    if ((k === 'for' || k === 'while') && Array.isArray(v) && (PDX.get(v, 'amount') || PDX.get(v, 'count')) && PDX.get(v, 'effect') !== undefined) {
      const amt = PDX.get(v, 'amount') || PDX.get(v, 'count');
      let eff = PDX.get(v, 'effect');
      if (typeof eff === 'string') {
        try { eff = PDX.parse(eff); } catch (e) { eff = []; }
      }
      return li(`<span class="logic">Repeat ${Y(esc(amt))} times:</span>`, ul(block(eff, sub(ctx, {}))));
    }
    if ((k === 'area' || k === 'region') && Array.isArray(v)) {
      const type = String(PDX.get(v, 'type') || '').toLowerCase();
      const { limit, body } = limitAndBody(v, ctx, 'province');
      const head = mode === 'trigger' ? `${type === 'all' ? 'Every' : 'Any'} province in the same ${k}` : `Every province in the same ${k}`;
      const kids = block(body, sub(ctx, { neg: false, scope: 'province', here: undefined }));
      return li(`<span class="scope">${ctx.neg ? 'NOT: ' : ''}${head}${limit ? ' where:' : ':'}</span>`, limit + (limit && kids.length ? '<div class="then">' + (mode === 'trigger' ? 'must:' : 'gets:') + '</div>' : '') + ul(kids));
    }

    // ---- logic ----
    if (k === 'AND') {
      if (ctx.neg) {
        return li('Not all of the following are true:', ul(block(v, sub(ctx, { neg: false }))));
      }
      return block(v, ctx);
    }
    if (k === 'OR') {
      if (ctx.neg) {
        return li('None of the following are true:', ul(block(v, sub(ctx, { neg: false }))));
      }
      // an AND directly inside an OR is one alternative: keep it grouped
      const inner = sub(ctx, {});
      const items = (Array.isArray(v) ? v : []).flatMap(c => /^and$/i.test(c.k) && Array.isArray(c.v)
        ? [li('<span class="logic">All of the following:</span>', ul(block(c.v, sub(inner, {}))))]
        : block([c], inner));
      return li('<span class="logic">At least one of:</span>', ul(items));
    }
    if (k === 'NOT' || k === 'NOR') {
      const kids = Array.isArray(v) ? v.filter(x => x.op) : [];
      if (ctx.neg) {
        return block(v, sub(ctx, { neg: false }));
      }
      if (kids.length === 1 && kids[0].k === 'OR' && Array.isArray(kids[0].v)) {
        return li('<span class="logic">None of the following:</span>', ul(block(kids[0].v, sub(ctx, { neg: false }))));
      }
      if (kids.length === 1 && kids[0].k === 'AND' && Array.isArray(kids[0].v)) {
        return li('<span class="logic">Not all of the following:</span>', ul(block(kids[0].v, sub(ctx, { neg: false }))));
      }
      if (kids.length === 1) {
        return block(kids, sub(ctx, { neg: true }));
      }
      return li('<span class="logic">None of the following:</span>', ul(block(v, sub(ctx, { neg: false }))));
    }
    if (mode === 'trigger' && /_ideas$/.test(k) && isNum(v) && Loc.raw(k) !== undefined) {
      return li(`${ctx.neg ? 'Has fewer than' : 'Has at least'} ${Y(esc(v))} idea${v === '1' ? '' : 's'} from ${Y(locName(k))}`);
    }
    if (k === 'trigger_switch' && Array.isArray(v)) {
      const on = PDX.get(v, 'on_trigger');
      const cases = v.filter(x => Array.isArray(x.v));
      return li(`<span class="logic">Depending on ${esc(humanize(on || '?')).toLowerCase()}:</span>`, ul(cases.map(c =>
        li(`${c.k === 'fallback' ? 'Otherwise' : Y(on === 'has_country_flag' || /flag/.test(String(on || '')) ? code(c.k) : locName(c.k))}:`, ul(block(c.v, sub(ctx, {})))))));
    }
    if (mode === 'effect' && (k === 'trigger' || k === 'potential' || k === 'allow') && Array.isArray(v)) {
      return li('<span class="logic">Only if:</span>', ul(block(v, sub(ctx, { mode: 'trigger', neg: false })), 'cond'));
    }
    if (mode === 'trigger' && op && Data.advisorTypes && Data.advisorTypes.has(k) && isNum(v)) {
      return li(`${ctx.neg ? 'Does NOT employ' : 'Employs'} ${an(locName(k))} ${Y(locName(k))} of skill ${Y(esc(v))} or higher`);
    }
    if (k === 'NAND') {
      return li('<span class="logic">Not all of the following:</span>', ul(block(v, sub(ctx, { neg: false }))));
    }
    if (k === 'calc_true_if') {
      const amt = PDX.get(v, 'amount') || '1';
      const desc = PDX.get(v, 'desc');
      // with a desc the game shows "At least N<desc>" instead of the list. A desc that starts on
      // its own line ("\nHave 2 Allies that…") is a full sentence that already says the number.
      const d = desc ? Loc.raw(desc) : undefined;
      if (d !== undefined) {
        const inner = ctx.opts.showHidden ? ul(block(asBlock(v).filter(x => x.k !== 'amount' && x.k !== 'desc'), sub(ctx, {})), 'hidden') : '';
        const alone = /^\s*\\n/.test(d);
        const body = Loc.format(d.replace(/^(\\n|\s)+/, ''), { icon: icon });
        const text = alone ? capFirst(body) : `At least ${Y(esc(amt))}${/^[:,]/.test(d.trim()) ? '' : ' '}${body}`;
        return li(ctx.neg ? 'NOT: ' + text : text, inner, 'custom');
      }
      return li(`<span class="logic">At least ${Y(esc(amt))} of the following:</span>`, ul(block(asBlock(v).filter(x => x.k !== 'amount'), sub(ctx, {}))));
    }
    if (k === 'hidden_effect' || k === 'hidden_trigger') {
      if (!ctx.opts.showHidden) {
        return null;
      }
      return li('<span class="hidden-h">Hidden:</span>', ul(block(v, sub(ctx, {})), 'hidden'));
    }
    if (k === 'custom_tooltip') {
      if (Array.isArray(v)) {
        return block(v, ctx);
      }
      let raw = Loc.raw(v);
      // in a named province's scope, [This.GetName] is that province ("…the Center of Trade in Toarnaire")
      const here = ctx.here !== undefined ? Loc.raw('PROV' + ctx.here) : undefined;
      if (raw !== undefined && here) {
        raw = raw.replace(/\[(?:This\.)?GetName\]/gi, '§Y' + here + '§!');
      }
      else if (raw !== undefined && ctx.scope === 'province') {
        raw = raw.replace(/\[(?:This\.)?GetName\]/gi, 'this province');
      }
      // "[Root.GetName] gains…" reads "our country gains…": still a sentence, so capitalise it
      return li(raw !== undefined ? capFirst(Loc.format(raw, { icon: icon })) : code(v), '', 'custom');
    }
    if (k === 'custom_trigger_tooltip') {
      const tt = PDX.get(v, 'tooltip');
      const text = tt != null ? (Loc.raw(tt) !== undefined ? capFirst(Loc.format(Loc.raw(tt), { icon: icon })) : code(tt)) : 'Custom condition';
      const inner = ctx.opts.showHidden ? ul(block(asBlock(v).filter(x => x.k !== 'tooltip'), sub(ctx, {})), 'hidden') : '';
      return li(ctx.neg ? 'NOT: ' + text : text, inner, 'custom');
    }
    if (k === 'tooltip' && Array.isArray(v)) {
      return block(v, ctx); // shown in the tooltip but not executed
    }
    if (k === 'tooltip' || k === 'desc') {
      return null;
    }
    if (k === 'limit') {
      return li('<span class="logic">Only if:</span>', ul(block(v, sub(ctx, { mode: 'trigger', neg: false })), 'cond'));
    }
    if (k === 'if' || k === 'else_if' || k === 'else') {
      // if = { limit = {…} custom_tooltip = X_yes_tt } else = { custom_tooltip = X_no_tt }, where both say the same thing
      // apart from a £yes£/£no£ mark: the game shows just that one line, so the viewer does too (without the mark,
      // which needs a save, and without the limit, which the tooltip already puts in words)
      if (mode === 'effect' && k === 'if') {
        const pair = tooltipPair(v, siblings[idx + 1], ctx);
        if (pair) {
          return pair;
        }
      }
      if (mode === 'effect' && k === 'else' && siblings[idx - 1]?.k.toLowerCase() === 'if' && tooltipPair(siblings[idx - 1].v, n, ctx)) {
        return null;
      }
      const { limit, body } = limitAndBody(v, ctx);
      const head = k === 'if' ? 'If:' : k === 'else_if' ? 'Otherwise, if:' : 'Otherwise:';
      const bodyHtml = ul(block(body, sub(ctx, {})));
      if (!bodyHtml && !limit) {
        return null;
      }
      const inl = inlineLimit(v);
      if (inl) {
        return li(`<span class="logic">${k === 'if' ? 'If' : 'Otherwise, if'}</span> ${inl}<span class="logic">:</span>`, bodyHtml, 'ifblock');
      }
      return li(`<span class="logic">${head}</span>`, limit + (limit ? '<div class="then">then:</div>' : '') + bodyHtml, 'ifblock');
    }
    if (k === 'random_list') {
      const opts = (Array.isArray(v) ? v : []).filter(x => Array.isArray(x.v) && isNum(x.k));
      const total = opts.reduce((a, x) => a + parseFloat(x.k), 0) || 1;
      return li('<span class="logic">One of the following at random:</span>', ul(opts.map(o => {
        const kids = asBlock(o.v).filter(x => x.k !== 'modifier');
        return li(`${Y(Math.round(parseFloat(o.k) / total * 100) + '%')} chance:`, ul(block(kids, sub(ctx, {}))));
      })));
    }
    if (k === 'random' && Array.isArray(v)) {
      const ch = PDX.get(v, 'chance');
      return li(`<span class="logic">${ch ? Y(esc(ch) + '%') + ' chance of' : 'A random chance of'}:</span>`, ul(block(v.filter(x => x.k !== 'chance' && x.k !== 'modifier'), sub(ctx, {}))));
    }
    if (k === 'while' || k === 'for') {
      const { limit, body } = limitAndBody(v, ctx);
      return li(`<span class="logic">Repeat${limit ? ' while:' : ':'}</span>`, limit + ul(block(body.filter(x => x.k !== 'count'), sub(ctx, {}))));
    }

    // ---- scripted triggers / effects ----
    const sdef = scriptedLookup(k, mode);
    if (sdef && !NATIVE_OVERRIDE.has(k)) {
      if (v === 'no' && mode === 'trigger') {
        const ast = expandScripted(sdef, v);
        return wrapScripted(k, block(ast, sub(ctx, { neg: !ctx.neg })), ctx);
      }
      const ast = expandScripted(sdef, v);
      return wrapScripted(k, block(ast, sub(ctx, {})), ctx);
    }

    // ---- iterators ----
    const im = /^(any|every|random|all)_(.+)$/.exec(k);
    if (im && Array.isArray(v) && (ITER[im[2]] || /province|country|subject|ally|rival|member|node|company|state|elector/.test(im[2]))) {
      const label = ITER[im[2]] || humanize(im[2]).toLowerCase();
      const scopeKind = /province|node|state/.test(im[2]) ? 'province' : 'country';
      const { limit, body } = limitAndBody(v, ctx, scopeKind);
      const count = PDX.get(v, 'count');
      const bodyNodes = body.filter(x => x.k !== 'count' && x.k !== 'random_limit');
      let head;
      if (im[1] === 'any') {
        head = ctx.neg ? `No ${label}` : count ? `At least ${Y(esc(count))} ${label}${count === '1' ? '' : 's'}` : `Any ${label}`;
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
    const special = (mode === 'trigger' ? SPECIAL_T : SPECIAL_E)[k] || SPECIAL_ANY[k];
    if (special) {
      const r = special(v, ctx, n);
      if (r !== undefined) {
        return r;
      }
    }

    // ---- scope changes ----
    if (Array.isArray(v)) {
      let label = null, scopeKind = ctx.scope;
      if (SCOPES[k]) {
        label = papal(SCOPES[k]);
        scopeKind = /province|capital|location|sea_zone/.test(k) ? 'province' : 'country';
        if (k === 'ROOT') {
          scopeKind = 'country';
        }
      }
      else if (k.startsWith('event_target:')) {
        label = `Saved target ${code(k.slice(13))}`;
      }
      else if (isNum(k)) {
        label = province(k);
        scopeKind = 'province';
      }
      else if (isTag(k)) {
        label = country(k);
        scopeKind = 'country';
      }
      else if (Data.areas.has(k) || Data.regions.has(k) || Data.superregions.has(k) || Data.provincegroups.has(k) || Data.continents.has(k) || Data.tradenodes.has(k) || Data.colonialRegions.has(k)) {
        // the game capitalises these: "Deranne Area", "Businor Region"
        const kind = Data.areas.has(k) ? 'Area' : Data.regions.has(k) ? 'Region' : Data.superregions.has(k) ? 'Super-region' : Data.tradenodes.has(k) ? 'Trade Node' : '';
        const type = String(PDX.get(v, 'type') || '').toLowerCase();
        const nm = Y(locName(k)) + (kind ? ' ' + kind : '');
        const { limit, body } = limitAndBody(v, ctx, 'province');
        // a claim on every province of an area/region: the game says "X gains a permanent claim on Y Region."
        if (mode === 'effect' && !limit && body.length === 1 && /^add_(permanent_)?claim$/.test(body[0].k) && !Array.isArray(body[0].v)) {
          return li(`${who(String(body[0].v))} a ${body[0].k === 'add_claim' ? '' : 'permanent '}claim on ${nm}`);
        }
        // likewise "Culture in Mushroom Forest Region will become Dugui'hí."
        if (mode === 'effect' && !limit && body.length === 1 && /^change_(culture|religion)$/.test(body[0].k) && !Array.isArray(body[0].v)) {
          const to = String(body[0].v);
          return li(`${body[0].k === 'change_culture' ? 'Culture' : 'Religion'} in ${nm} becomes ${isTag(to) || SCOPE_WORDS[to] ? sameAs(to) : Y(locName(to))}`);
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
        return li(`<span class="scope">${label}${ctx.neg ? ' (must NOT):' : ':'}</span>`, ul(block(v, sub(ctx, { neg: false, scope: scopeKind, here: isNum(k) ? k : undefined }))));
      }
    }

    // ---- simple tables ----
    if (mode === 'trigger') {
      if (/^num_of_/.test(k) && isNum(v)) {
        const unit = unitName(k);
        if (unit) {
          return li(`Has ${cmp(op, ctx.neg)} ${Y(fmtNum(v))} ${esc(unit)}`);
        }
      }
      if (NUM_T[k] && !Array.isArray(v)) {
        const name = papal(NUM_T[k]);
        if (k === 'is_year') {
          return li(`The year is ${cmp(op, ctx.neg)} ${Y(esc(v))}`);
        }
        if (!isNum(v) && v !== '') {
          return li(`${name} is ${ctx.neg ? 'lower than' : 'at least that of'} ${country(v)}`);
        }
        if (SENT_T[k]) {
          return li(SENT_T[k](cmp(op, ctx.neg), fmtNum(v)));
        }
        if (PCT_T.has(k)) {
          return li(`${name} is ${cmp(op, ctx.neg)} ${Y(fmtNum(parseFloat(v) * 100) + '%')}`);
        }
        return li(`${name} is ${cmp(op, ctx.neg)} ${Y(fmtNum(v) + (PCTPT_T.has(k) ? '%' : ''))}`);
      }
      if (BOOL_T[k] && (v === 'yes' || v === 'no')) {
        const pos = (v === 'yes') !== !!ctx.neg;
        const t = papal(BOOL_T[k]);
        return li(pos ? t : negate(t), '', pos ? '' : 'negated');
      }
      if (VAL_T[k] && !Array.isArray(v)) {
        const s = VAL_T[k](v);
        return li(ctx.neg ? negate(s) : s);
      }
    } else {
      if (ADD_E[k] && !Array.isArray(v)) {
        const [label0, inv, mult, unit] = ADD_E[k];
        const label = papal(label0);
        if (!isNum(v)) {
          return li(`${label}: ${Y(esc(v))}`);
        }
        const n2 = parseFloat(v);
        if (unit === 'yoi') {
          return li(`${n2 >= 0 ? 'Gain' : 'Lose'} ${signed(v, inv)} years of income`);
        }
        if (unit === 'yom') {
          return li(`${n2 >= 0 ? 'Gain' : 'Lose'} ${signed(v, inv)} years' worth of manpower`);
        }
        // no currency name: Anbennar has no ducats, and countries name their money differently
        if (unit === 'treasury') {
          return li(n2 >= 0 ? `Gain ${G(fmtNum(v))} in the treasury` : `Lose ${R(fmtNum(-n2))} from the treasury`);
        }
        if (unit === 'yos') {
          return li(`${n2 >= 0 ? 'Gain' : 'Lose'} ${signed(v, inv)} years' worth of sailors`);
        }
        const shown = mult ? String(Math.round(n2 * mult * 100) / 100) : v;
        return li(`${signed(shown, inv, mult === 100 ? '%' : '')} ${label}`);
      }
      if (VAL_E[k] && !Array.isArray(v)) {
        return li(capFirst(VAL_E[k](v)));
      }
    }
    // effects/triggers that make sense in both
    if (BOTH[k] && !Array.isArray(v)) {
      return li(BOTH[k](v, ctx));
    }

    return fallback(n, ctx);
  }

  function wrapScripted(name: string, items: string[], ctx: Ctx) {
    if (!items.length) {
      return null;
    }
    if (ctx.opts.markScripted) {
      return li(`<span class="scripted" title="scripted ${ctx.mode}: ${esc(name)}">${esc(name)}:</span>`, ul(items));
    }
    return items;
  }

  // things like add_core/add_claim depend on scope
  const BOTH = dropEmpty<(v: string, c: Ctx) => string>({
    add_core: (v, c) => c.scope === 'province' ? `${who(v)} a core on this province` : `Gain a core on ${province(v)}`,
    remove_core: (v, c) => c.scope === 'province' ? `${country(v)} loses its core on this province` : `Lose our core on ${province(v)}`,
    add_claim: (v, c) => c.scope === 'province' ? `${who(v)} a claim on this province` : `Gain a claim on ${province(v)}`,
    add_permanent_claim: (v, c) => c.scope === 'province' ? `${who(v)} a permanent claim on this province` : `Gain a permanent claim on ${province(v)}`,
    remove_claim: (v, c) => c.scope === 'province' ? `${country(v)} loses its claim on this province` : `Lose our claim on ${province(v)}`,
    add_nationalism: v => `${signed(v, true)} years of separatism`,
    cede_province: (v, c) => c.scope === 'province' ? `This province is ceded to ${country(v)}` : `Cede ${province(v)}`,
    add_province_triggered_modifier: v => `Gain the province modifier ${Y(locName(v))}${modifierBlock(v)}`,
    add_unit_construction: null,
  });
  function who(v: string) {
    return subj(v, 'gains', 'gain');
  }

  // trigger blocks with a special shape
  const SPECIAL_T = dropEmpty<Special>({
    has_government_power: (v, ctx) => Array.isArray(v) && PDX.get(v, 'power_type') && isNum(PDX.get(v, 'value'))
      ? li(`Has ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))} ${Y(locName(PDX.get(v, 'power_type')))}`) : undefined,
    num_of_owned_provinces_with: (v, ctx) => countWith('owned provinces', v, ctx),
    num_of_provinces_owned_or_owned_by_non_sovereign_subjects_with: (v, ctx) => countWith('provinces owned by us or our non-tributary subjects', v, ctx),
    num_of_provinces_owned_or_owned_by_subjects_with: (v, ctx) => countWith('provinces owned by us or our subjects', v, ctx),
    num_of_states_owned_or_owned_by_non_sovereign_subjects_with: (v, ctx) => countWith('states owned by us or our non-tributary subjects', v, ctx),
    development_in_provinces: (v, ctx) => countWith('development across provinces', v, ctx),
    has_opinion: (v, ctx) => Array.isArray(v) ? li(`${isRoot(PDX.get(v, 'who')) ? 'Their opinion' : 'Opinion'} of ${country(PDX.get(v, 'who'))} is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))}`) : undefined,
    reverse_has_opinion: (v, ctx) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))}'s opinion of us is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))}`) : undefined,
    has_opinion_modifier: (v, ctx) => Array.isArray(v) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} the opinion modifier ${Y(locName(PDX.get(v, 'modifier')))} towards ${country(PDX.get(v, 'who'))}`) : undefined,
    estate_loyalty: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} loyalty is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'loyalty')))}`) : undefined,
    estate_influence: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} influence is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'influence')))}`) : undefined,
    estate_territory: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} land share is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'territory')))}%`) : undefined,
    trade_share: (v, ctx) => Array.isArray(v) ? li(`${country(PDX.get(v, 'country'))} has ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'share')))}% of the trade power here`) : undefined,
    has_global_modifier_value: (v, ctx) => {
      if (!Array.isArray(v)) {
        return undefined;
      }
      const which = PDX.get(v, 'which'), raw = PDX.get(v, 'value');
      if (!isNum(raw)) {
        return li(`${modifierName(which)} is ${cmp('=', ctx.neg)} ${Y(esc(raw))}`);
      }
      // shown like a modifier: 0.4 -> +40%
      const pct = isPercentModifier(String(which), raw);
      const shown = String(Math.round(parseFloat(String(raw)) * (pct ? 100 : 1) * 100) / 100);
      const bad = BAD_WHEN_POSITIVE.test(String(which)) && !GOOD_EXCEPT.test(String(which));
      return li(`Has ${cmp('=', ctx.neg)} ${signed(shown, bad, pct ? '%' : '')} ${modifierName(which)}`);
    },
    check_variable: (v, ctx) => { const [w, x] = varPair(v); return li(`Variable ${code(w)} is ${cmp("=", ctx.neg)} ${Y(esc(x))}`); },
    is_variable_equal: (v, ctx) => Array.isArray(v) ? li(`Variable ${code(PDX.get(v, 'which'))} ${ctx.neg ? 'is NOT' : 'equals'} ${Y(esc(PDX.get(v, 'value')))}`) : undefined,
    variable_arithmetic_trigger: (v, ctx) => li(`${ctx.neg ? 'NOT: ' : ''}Variable calculation check`, ctx.opts.showHidden ? ul(block(v, sub(ctx, { neg: false })), 'hidden') : ''),
    province_has_center_of_trade_of_level: (v, ctx) => li(`Has a center of trade of level ${cmp('=', ctx.neg)} ${Y(esc(v))}`),
    // the scope country holds a spy network of `value` built by `who`
    has_spy_network_from: (v, ctx) => Array.isArray(v) ? li(`Has a spy network of ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))} from ${country(PDX.get(v, 'who'))}`) : undefined,
    has_spy_network_in: (v, ctx) => Array.isArray(v) ? li(`Our spy network in ${country(PDX.get(v, 'who'))} is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))}`) : undefined,
    employed_advisor: (v, ctx) => {
      if (!Array.isArray(v)) {
        return undefined;
      }
      const type = PDX.get(v, 'type'), cat = PDX.get(v, 'category'), skill = PDX.get(v, 'skill');
      const culture = PDX.get(v, 'culture'), religion = PDX.get(v, 'religion'), group = PDX.get(v, 'culture_group');
      const CAT: Record<string, string> = { adm: 'administrative', dip: 'diplomatic', mil: 'military' };
      const words = [];
      if (skill) {
        words.push(`level ${Y(esc(skill))}`);
      }
      for (const x of [culture, group, religion]) {
        if (x) {
          words.push(Y(isRoot(x) ? 'our' : locName(x)));
        }
      }
      if (type) {
        words.push(Y(locName(type)));
      }
      else {
        words.push((cat ? (CAT[String(cat)] || esc(cat)) + ' ' : '') + 'advisor');
      }
      const phrase = words.join(' ');
      return li(`${ctx.neg ? 'Does NOT employ' : 'Employs'} ${an(phrase)} ${phrase}`);
    },
    has_adm_advisor: (v, ctx) => li(`${ctx.neg ? 'Does NOT have' : 'Has'} an administrative advisor`),
    has_dip_advisor: (v, ctx) => li(`${ctx.neg ? 'Does NOT have' : 'Has'} a diplomatic advisor`),
    has_mil_advisor: (v, ctx) => li(`${ctx.neg ? 'Does NOT have' : 'Has'} a military advisor`),
    government_rank: (v, ctx) => li(`Government rank is ${cmp('=', ctx.neg)} ${Y(v === '1' ? 'Duchy' : v === '2' ? 'Kingdom' : v === '3' ? 'Empire' : esc(v))}`),
    has_casus_belli: (v, ctx) => Array.isArray(v) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} a ${Y(locName(PDX.get(v, 'type')))} casus belli against ${country(PDX.get(v, 'target'))}`) : undefined,
    has_trade_company_investment_in_area: (v, ctx) => Array.isArray(v) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} the ${Y(locName(PDX.get(v, 'investment')))} investment here`) : undefined,
    is_subject_of_type_with_overlord: (v, ctx) => Array.isArray(v) ? li(`Is ${an(locName(PDX.get(v, 'type')))} ${Y(locName(PDX.get(v, 'type')))} of ${country(PDX.get(v, 'who'))}`) : undefined,
    has_privateer_share_in_trade_node: (v, ctx) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} has a privateering share of ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'share')))}%`) : undefined,
    num_of_units_in_province: (v, ctx) => {
      if (!Array.isArray(v)) {
        return undefined;
      }
      const who = PDX.get(v, 'who') || 'ROOT', type = PDX.get(v, 'type');
      // province scope: the province stays the subject
      const amt = `${ctx.neg ? 'fewer than' : 'at least'} ${Y(fmtNum(PDX.get(v, 'amount') || 1))}`, kind = `${type ? locName(type) + ' ' : ''}regiments`;
      return li(isRoot(who) ? `Has ${amt} of our ${kind} present` : `Has ${amt} ${kind} of ${country(who)} present`);
    },
    infantry_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} infantry here`),
    cavalry_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} cavalry here`),
    artillery_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} artillery here`),
    heavy_ships_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} heavy ships here`),
    light_ships_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} light ships here`),
    galleys_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} galleys here`),
    transports_in_province: (v, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(v))} transports here`),
    trading_policy_in_node: (v, ctx) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} has the trading policy ${Y(locName(PDX.get(v, 'policy')))} in ${Y(locName(PDX.get(v, 'node')))}`) : undefined,
    war_score_against: (v, ctx) => Array.isArray(v) ? li(`War score against ${country(PDX.get(v, 'who'))} is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))}`) : undefined,
    trust: (v, ctx) => Array.isArray(v) ? li(`Trust with ${country(PDX.get(v, 'who'))} is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))}`) : undefined,
    has_great_project: (v, ctx) => Array.isArray(v) ? li(`${ctx.neg ? 'Does NOT have' : 'Has'} the monument ${Y(locName(PDX.get(v, 'type')))}${PDX.get(v, 'tier') ? ` at tier ${Y(esc(PDX.get(v, 'tier')))} or higher` : ''}`) : undefined,
    trading_part: (v, ctx) => Array.isArray(v) ? li(`Controls ${cmp('=', ctx.neg)} ${Y(fmtNum(parseFloat(String(PDX.get(v, 'value'))) * 100) + '%')} of the world's ${Y(locName(PDX.get(v, 'trade_goods')))} trade`) : undefined,
    has_completed_mission: (v, ctx) => li(`${ctx.neg ? 'Has NOT completed' : 'Has completed'} the mission ${Y(missionTitle(String(v)))}`),
    had_country_flag: (v, ctx) => Array.isArray(v) ? li(`Has had flag ${code(PDX.get(v, 'flag'))} for ${ctx.neg ? 'less than' : 'at least'} ${days(PDX.get(v, 'days'))}`) : undefined,
    had_province_flag: (v, ctx) => Array.isArray(v) ? li(`Has had province flag ${code(PDX.get(v, 'flag'))} for ${ctx.neg ? 'less than' : 'at least'} ${days(PDX.get(v, 'days'))}`) : undefined,
    had_global_flag: (v, ctx) => Array.isArray(v) ? li(`Global flag ${code(PDX.get(v, 'flag'))} has been set for ${ctx.neg ? 'less than' : 'at least'} ${days(PDX.get(v, 'days'))}`) : undefined,
    num_of_times_expanded_infrastructure: undefined,
    culture_is_human: null,
    total_number_of_cardinals: null,
    rank: (v, ctx) => li(`Government rank is ${cmp('=', ctx.neg)} ${Y(esc(v))}`),
    has_estate_influence_modifier: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} ${ctx.neg ? 'does NOT have' : 'has'} the influence modifier ${Y(locName(PDX.get(v, 'modifier')))}`) : undefined,
    has_estate_loyalty_modifier: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} ${ctx.neg ? 'does NOT have' : 'has'} the loyalty modifier ${Y(locName(PDX.get(v, 'modifier')))}`) : undefined,
    max_years_since: null,
    production_leader: (v, ctx) => Array.isArray(v) ? li(`${ctx.neg ? 'Is NOT' : 'Is'} the largest producer of ${Y(locName(PDX.get(v, 'trade_goods')))}`) : undefined,
    trade_goods_produced_amount: (v, ctx) => Array.isArray(v) ? li(`Produces ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'amount')))} ${Y(locName(PDX.get(v, 'trade_goods')))}`) : undefined,
    is_in_war: (v, ctx) => {
      if (!Array.isArray(v)) {
        return undefined;
      }
      const all = (key: string) => v.filter(x => x.k === key && !Array.isArray(x.v)).map(x => country(x.v));
      const list = (a: string[]) => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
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
        const x = PDX.get(v, key);
        if (x) {
          parts.push(`${key === 'war_goal' ? 'war goal' : 'casus belli'} ${Y(locName(x))}`);
        }
      }
      const known = /^(attacker_leader|defender_leader|attackers|defenders|participants|casus_belli|war_goal)$/;
      const rest = v.filter(x => !known.test(x.k));
      // common mission shape: we lead the attack, others named as participants
      const rootLeads = v.filter(x => x.k === 'attacker_leader').every(x => isRoot(x.v)) && al.length === 1;
      if (rootLeads && !dl.length && !att.length && !def.length && !ctx.neg) {
        const extra = parts.filter(p2 => /casus belli|war goal/.test(p2));
        return li(`We are the war leader in an offensive war${par.length ? ' involving ' + list(par) : ''}${extra.length ? ' (' + extra.join(', ') + ')' : ''}`, rest.length ? ul(block(rest, sub(ctx, { neg: false }))) : '');
      }
      return li(`${ctx.neg ? 'Is NOT' : 'Is'} in a war${parts.length ? ' with ' + parts.join(', ') : ''}`, rest.length ? ul(block(rest, sub(ctx, { neg: false }))) : '');
    },
    owes_favors: (v, ctx) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} owes us ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'value')))} favors`) : undefined,
    has_global_flag: undefined,
    faction_influence: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'faction')))} influence is ${cmp('=', ctx.neg)} ${Y(fmtNum(PDX.get(v, 'influence')))}`) : undefined,
    num_of_buildings_in_province: undefined,
    at_least_magic_project_level: undefined,
    always: (v, ctx) => li(((v === 'yes') !== !!ctx.neg) ? 'Always true' : 'Never true (impossible)', '', ((v === 'yes') !== !!ctx.neg) ? '' : 'negated'),
    exists: (v, ctx) => v === 'yes' || v === 'no' ? li(((v === 'yes') !== !!ctx.neg) ? 'Exists' : 'Does NOT exist') : li(`${country(v)} ${ctx.neg ? 'does NOT exist' : 'exists'}`),
    mission_completed: undefined,
    total_development: undefined,
  });

  function countWith(what: string, v: Value, ctx: Ctx) {
    if (!Array.isArray(v)) {
      return undefined;
    }
    const val = PDX.get(v, 'value') || PDX.get(v, 'amount') || '1';
    const rest = v.filter(x => x.k !== 'value' && x.k !== 'amount');
    return li(`${ctx.neg ? 'Fewer than' : 'At least'} ${Y(esc(val))} ${what} with:`, ul(block(rest, sub(ctx, { neg: false, scope: 'province', here: undefined })), 'cond'));
  }

  function modEffect(kind: string): Special {
    return (v, ctx) => {
      if (!Array.isArray(v)) {
        return li(`Gain the ${kind} modifier ${Y(locName(v))}`, modifierBlock(v, ctx));
      }
      const name = PDX.get(v, 'name');
      const hidden = PDX.get(v, 'hidden') === 'yes';
      const desc = PDX.get(v, 'desc');
      const forTxt = forDuration(v);
      const extra = desc && Loc.raw(desc) ? `<div class="moddesc">${Loc.format(Loc.raw(desc))}</div>` : '';
      if (hidden && !ctx.opts.showHidden) {
        return null;
      }
      return li(`Gain the ${kind} modifier ${Y(locName(name))}${forTxt}:`, modifierBlock(name, ctx) + extra, hidden ? 'hidden' : '');
    };
  }

  function eventName(id: unknown) {
    const ev = Data.events.get(String(id));
    if (ev && Loc.raw(ev.title) !== undefined) {
      return Y(Loc.format(Loc.raw(ev.title)));
    }
    return code(id);
  }

  const SPECIAL_E = dropEmpty<Special>({
    add_country_modifier: modEffect('country'),
    add_province_modifier: modEffect('province'),
    add_permanent_province_modifier: modEffect('permanent province'),
    add_ruler_modifier: modEffect('ruler'),
    add_trade_modifier: (v, ctx) => Array.isArray(v) ? li(`${subj(PDX.get(v, 'who'), 'gains', 'gain')} ${Y(fmtNum(PDX.get(v, 'power')))} trade power (${Y(locName(PDX.get(v, 'key')))})${forDuration(v)}`) : undefined,
    add_disaster_modifier: modEffect('disaster'),
    country_event: (v, ctx) => eventEffect(v, ctx, 'country'),
    province_event: (v, ctx) => eventEffect(v, ctx, 'province'),
    country_event_with_insight: (v, ctx) => eventEffect(v, ctx, 'country'),
    define_advisor: (v, ctx) => {
      if (!Array.isArray(v)) {
        return undefined;
      }
      const type = PDX.get(v, 'type'), skill = PDX.get(v, 'skill'), cm = PDX.get(v, 'cost_multiplier'), disc = PDX.get(v, 'discount'), name = PDX.get(v, 'name');
      // like the game: "The <culture> <religion> <Type>, <Name>, joins your court. (Skill 3, <bonus>) This advisor is 75% cheaper ..."
      const fixed = (x: unknown) => x != null && Loc.raw(String(x)) !== undefined && !isRoot(String(x)) && !SCOPES[String(x)] ? Y(locName(x)) + ' ' : '';
      const who = fixed(PDX.get(v, 'culture')) + fixed(PDX.get(v, 'religion')) + Y(locName(type));
      let s = name ? `The ${who}, ${Y(esc(name))}, joins our court` : `${/^[AEIOU]/i.test(who.replace(/<[^>]*>/g, '')) ? 'An' : 'A'} ${who} joins our court`;
      const def = Data.advisorTypes.get(String(type));
      const info = [...(skill ? [`Skill ${Y(skill)}`] : []), ...(def ? modifierLines(def) : [])];
      if (info.length) {
        s += ` (${info.join(', ')})`;
      }
      const cheaper = cm && parseFloat(String(cm)) < 1 ? Math.round((1 - parseFloat(String(cm))) * 100) : disc === 'yes' ? 50 : 0;
      if (cheaper) {
        s += ` and is ${G(cheaper + '%')} cheaper to employ`;
      }
      return li(s);
    },
    define_general: (v, ctx) => leader(v, 'general'),
    define_admiral: (v, ctx) => leader(v, 'admiral'),
    define_conquistador: (v, ctx) => leader(v, 'conquistador'),
    define_explorer: (v, ctx) => leader(v, 'explorer'),
    create_general: (v, ctx) => leader(v, 'general'),
    create_admiral: (v, ctx) => leader(v, 'admiral'),
    create_conquistador: (v, ctx) => leader(v, 'conquistador'),
    create_explorer: (v, ctx) => leader(v, 'explorer'),
    define_ruler: (v) => li('A new ruler takes the throne' + leaderStats(v)),
    define_heir: (v) => li('A new heir is born' + leaderStats(v)),
    define_consort: (v) => li('Gain a new consort' + leaderStats(v)),
    add_opinion: (v) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} gains the opinion modifier ${Y(locName(PDX.get(v, 'modifier')))} towards us`) : undefined,
    reverse_remove_opinion: (v) => Array.isArray(v) ? li(`We lose the opinion modifier ${Y(locName(PDX.get(v, 'modifier')))} towards ${country(PDX.get(v, 'who'))}`) : undefined,
    remove_church_aspect: v => li(`Lose the church aspect ${Y(locName(v))}`),
    add_church_aspect: v => li(`Gain the church aspect ${Y(locName(v))}`),
    show_ambient_object: () => null,
    hide_ambient_object: () => null,
    play_sound: () => null,
    reverse_add_opinion: (v) => Array.isArray(v) ? li(`We gain the opinion modifier ${Y(locName(PDX.get(v, 'modifier')))} towards ${country(PDX.get(v, 'who'))}`) : undefined,
    remove_opinion: (v) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} loses the opinion modifier ${Y(locName(PDX.get(v, 'modifier')))}`) : undefined,
    add_trust: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'value'))} trust with ${country(PDX.get(v, 'who'))}${PDX.get(v, 'mutual') === 'yes' ? ' (mutual)' : ''}`) : undefined,
    add_favors: (v) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} owes us ${signed(PDX.get(v, 'amount'))} favors`) : undefined,
    add_casus_belli: (v) => Array.isArray(v) ? li(`Gain a ${Y(locName(PDX.get(v, 'type')))} casus belli against ${country(PDX.get(v, 'target'))}${forDuration(v)}`) : undefined,
    // the target gains a CB against the scope's country: that's us at the top, "this country" when ROOT gets it inside another scope
    reverse_add_casus_belli: (v) => Array.isArray(v) ? li(`${subj(PDX.get(v, 'target'), 'gains', 'gain')} a ${Y(locName(PDX.get(v, 'type')))} casus belli against ${isRoot(PDX.get(v, 'target')) ? 'this country' : 'us'}${forDuration(v)}`) : undefined,
    add_estate_loyalty: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'loyalty'))} ${Y(locName(PDX.get(v, 'estate')))} loyalty`) : undefined,
    add_estate_influence_modifier: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} gets ${signed(PDX.get(v, 'influence'))} influence (${Y(locName(PDX.get(v, 'desc')))})${forDuration(v)}`) : undefined,
    add_estate_loyalty_modifier: (v, ctx) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate')))} gets ${signed(PDX.get(v, 'loyalty'))} loyalty (${Y(locName(PDX.get(v, 'desc')))})${forDuration(v)}`) : undefined,
    change_estate_land_share: (v) => Array.isArray(v) ? li(`${Y(locName(PDX.get(v, 'estate') || 'all estates'))} land share changes by ${signed(PDX.get(v, 'share'))}%`) : undefined,
    add_faction_influence: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'influence'))} ${Y(locName(PDX.get(v, 'faction')))} faction influence`) : undefined,
    // the game: "Enact The Mudaliar System Tier 7 Government Reform. Gives the following effects: Reform Modifiers: ..."
    add_government_reform: (v) => {
      if (Array.isArray(v)) {
        return undefined;
      }
      const tier = Data.reformTiers.get(String(v)), def = Data.reforms.get(String(v));
      const lines = def ? modifierLines(PDX.get(def, 'modifiers')) : [];
      return li(`Enact ${Y(locName(v))}${tier ? `, a Tier ${Y(tier)} government reform` : ' (government reform)'}${lines.length ? ':' : ''}`,
        lines.length ? `<div class="then">${Y('Reform Modifiers:')}</div><ul class="mods">` + lines.map(l => `<li>${l}</li>`).join('') + '</ul>' : '');
    },
    add_government_power: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'value'))} ${Y(locName(PDX.get(v, 'power_type')))}`) : undefined,
    // the game's ADD_BUILDING_CONSTRUCTION_EFFECT / ADD_CULTURE_CONSTRUCTION_EFFECT: cost and speed are shares of the normal ones
    add_building_construction: (v) => Array.isArray(v) ? li(`Start construction of ${Y(locName(PDX.get(v, 'building')))}${costAndTime(v)}`) : undefined,
    add_culture_construction: (v) => Array.isArray(v) ? li(`Start culture conversion${costAndTime(v)}`) : undefined,
    add_great_project_construction: (v) => li('Start upgrading a monument'),
    set_variable: (v) => { const [w, x] = varPair(v); return li(`<span class="dim">Set variable ${code(w)} to ${esc(x)}</span>`); },
    change_variable: (v) => { const [w, x] = varPair(v); return li(`<span class="dim">Increase variable ${code(w)} by ${esc(x)}</span>`); },
    subtract_variable: (v) => { const [w, x] = varPair(v); return li(`<span class="dim">Decrease variable ${code(w)} by ${esc(x)}</span>`); },
    multiply_variable: (v) => { const [w, x] = varPair(v); return li(`<span class="dim">Multiply variable ${code(w)} by ${esc(x)}</span>`); },
    divide_variable: (v) => { const [w, x] = varPair(v); return li(`<span class="dim">Divide variable ${code(w)} by ${esc(x)}</span>`); },
    export_to_variable: (v, ctx) => ctx.opts.showHidden && Array.isArray(v) ? li(`<span class="dim">Store ${esc(PDX.get(v, 'value'))} in variable ${code(PDX.get(v, 'which') || PDX.get(v, 'variable_name'))}</span>`) : null,
    kill_units: (v) => Array.isArray(v) ? li(`Lose ${Y(fmtNum(PDX.get(v, 'amount')))} ${locName(PDX.get(v, 'type') || 'units')} regiments of ${country(PDX.get(v, 'who'))}`) : undefined,
    add_unit_construction: (v) => Array.isArray(v) ? li(`Start recruiting ${Y(fmtNum(PDX.get(v, 'amount')))} ${Y(locName(PDX.get(v, 'type')))}${PDX.get(v, 'cost') === '0' ? ' for free' : ''}`) : undefined,
    create_subject: (v) => Array.isArray(v) ? li(`${country(PDX.get(v, 'subject'))} becomes our ${Y(locName(PDX.get(v, 'subject_type')))}`) : undefined,
    unlock_merc_company: (v) => Array.isArray(v) ? li(`Unlock the mercenary company ${Y(locName(PDX.get(v, 'merc_company')))}${PDX.get(v, 'free_merc') === 'yes' ? ' (' + G('free') + ')' : ''}`) : undefined,
    add_spy_network_in: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'value'))} spy network in ${country(PDX.get(v, 'who'))}`) : undefined,
    add_spy_network_from: (v) => Array.isArray(v) ? li(`${country(PDX.get(v, 'who'))} gains ${signed(PDX.get(v, 'value'))} spy network in us`) : undefined,
    spawn_rebels: (v) => Array.isArray(v) ? li(`${R('Rebels rise')}: ${Y(fmtNum(PDX.get(v, 'size') || 1))} regiments of ${Y(locName(PDX.get(v, 'type')))}`) : undefined,
    add_accepted_culture: undefined,
    add_mercantilism: undefined,
    declare_war_with_cb: (v) => Array.isArray(v) ? li(`Declare war on ${country(PDX.get(v, 'who'))} with the ${Y(locName(PDX.get(v, 'casus_belli')))} casus belli`) : undefined,
    change_price: (v) => Array.isArray(v) ? li(`The price of ${Y(locName(PDX.get(v, 'trade_goods')))} changes by ${signed(PDX.get(v, 'value'), false, '%')}${forDuration(v)}`) : undefined,
    add_institution_embracement: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'value'), false, '%')} ${Y(locName(PDX.get(v, 'which')))} embracement`) : undefined,
    add_power_projection: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'amount'))} power projection (${Y(locName(PDX.get(v, 'type')))})`) : undefined,
    add_core_never: undefined,
    add_army_tradition_or_mil_power: (v) => Array.isArray(v) ? li(`${signed(PDX.get(v, 'amount'))} army tradition (military power if at the cap)`) : undefined,
    add_stability_or_adm_power: (v) => li(`${G('+1')} stability (or ${G('+50')} administrative power if at the cap)`),
    add_legitimacy_or_monarch_power: (v) => li(`Gain legitimacy (or equivalent / monarch power if at the cap)`),
    change_mana: undefined,
    random_owned_province: undefined,
  });
  const SPECIAL_ANY: Record<string, Special> = {};

  // keys that exist both natively and as a scripted name should keep native handling
  const NATIVE_OVERRIDE = new Set<string>([]);

  function eventEffect(v: Value, ctx: Ctx, kind: string) {
    const id = Array.isArray(v) ? PDX.get(v, 'id') : v;
    const d = Array.isArray(v) ? PDX.get(v, 'days') : null;
    const rnd = Array.isArray(v) ? PDX.get(v, 'random') : null;
    let s = `Trigger the ${kind === 'province' ? 'province ' : ''}event ${eventName(id)}`;
    if (d && d !== '0') {
      s += ` in ${Y(days(d))}`;
    }
    if (rnd) {
      s += ` (plus up to ${days(rnd)})`;
    }
    return li(s + ` <span class="dim">(${esc(id)})</span>`);
  }

  function leaderStats(v: Value) {
    if (!Array.isArray(v)) {
      return '';
    }
    const parts: string[] = [];
    for (const k of ['adm', 'dip', 'mil', 'fire', 'shock', 'manuever', 'siege']) {
      const x = PDX.get(v, k);
      if (x != null) {
        parts.push(`${k} ${Y(esc(x))}`);
      }
    }
    const nm = PDX.get(v, 'name');
    return (nm ? ` named ${Y(esc(nm))}` : '') + (parts.length ? ' (' + parts.join(', ') + ')' : '');
  }

  function leader(v: Value, what: string) {
    const art = /^[aeiou]/.test(what) ? 'an' : 'a';
    if (!Array.isArray(v)) {
      return li(`Gain ${art} ${what}`);
    }
    const tr = PDX.get(v, 'tradition');
    return li(`Gain ${art} ${what}${leaderStats(v)}${tr ? ` with ${Y(esc(tr))} tradition` : ''}`);
  }

  function fallback(n: PNode, ctx: Ctx) {
    const k = n.k, v = n.v, op = n.op;
    const lk = Loc.raw(k);
    const label = lk && lk.trim() && lk.length < 60 && !/\$/.test(lk) ? Loc.format(lk) : esc(humanize(k));
    if (Array.isArray(v)) {
      // generic block: key = value pairs inside are shown in place
      const allSimple = v.every(x => x.op && !Array.isArray(x.v));
      if (allSimple && v.length && v.length <= 6) {
        const parts = v.map(x => `${esc(humanize(x.k)).toLowerCase()} ${Y(isTag(x.v) || SCOPE_WORDS[String(x.v)] ? country(x.v) : isNum(x.v) ? fmtNum(x.v) : locName(x.v))}`);
        return li(`${ctx.neg ? 'NOT: ' : ''}${label}: ${parts.join(', ')}`, '', 'unknown');
      }
      return li(`${ctx.neg ? 'NOT: ' : ''}${label}:`, ul(block(v, sub(ctx, { neg: false }))), 'unknown');
    }
    if (ctx.mode === 'trigger') {
      if (v === 'yes' || v === 'no') {
        const pos = (v === 'yes') !== !!ctx.neg;
        return li(pos ? label : 'NOT: ' + label, '', 'unknown');
      }
      if (isNum(v)) {
        return li(`${label} is ${cmp(op, ctx.neg)} ${Y(fmtNum(v))}`, '', 'unknown');
      }
      return li(`${ctx.neg ? 'NOT: ' : ''}${label}: ${isTag(v) || SCOPE_WORDS[String(v)] ? country(v) : Y(locName(v))}`, '', 'unknown');
    }
    if (v === 'yes') {
      return li(label, '', 'unknown');
    }
    if (isNum(v)) {
      return li(`${label}: ${signed(v)}`, '', 'unknown');
    }
    return li(`${label}: ${isTag(v) || SCOPE_WORDS[String(v)] ? country(v) : Y(locName(v))}`, '', 'unknown');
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
function varPair(v: Value): [string, string] {
  if (!Array.isArray(v)) {
    return [String(v), ''];
  }
  const w = PDX.get(v, 'which'), x = PDX.get(v, 'value');
  if (w !== undefined) {
    return [String(w), x !== undefined ? String(x) : ''];
  }
  const first = v.find(n => n.op && !Array.isArray(n.v));
  return first ? [first.k, String(first.v)] : ['?', ''];
}
