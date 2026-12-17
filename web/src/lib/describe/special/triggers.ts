// Triggers with a block value of their own shape: has_opinion = { who = X value = 50 } …
// An entry returns undefined to leave the node to the generic reading; undefined/null entries note keys left to it.

import { Loc } from '../../localisation';
import { locName, missionTitle, modifierName } from '../../localisation/names';
import { PDX, type Value } from '../../parser';
import { dropEmpty, sub, type Ctx, type Special } from '../context';
import { an, code, escape, li, ul, yellow } from '../html';
import { modifierValue } from '../modifiers';
import { country, isNum, isRoot } from '../subjects';
import { describeBlock } from '../walk';
import { cmp, days, fmtNum } from '../words';
import { varPair } from './variables';

/** A variable as the game names it: by its localisation ("Number of completed campaigns") if it has one */
function variableName(name: unknown) {
  const localised = Loc.raw(String(name));
  return localised ? yellow(Loc.format(localised)) : `Variable ${code(name)}`;
}

export const SPECIAL_TRIGGERS = dropEmpty<Special>({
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
    return li(`Has ${cmp('=', ctx.neg)} ${modifierValue(String(which), String(raw))} ${modifierName(which)}`);
  },
  check_variable: (value, ctx) => { const [varName, varValue] = varPair(value); return li(`${variableName(varName)} is ${cmp('=', ctx.neg)} ${yellow(escape(varValue))}`); },
  is_variable_equal: (value, ctx) => Array.isArray(value) ? li(`${variableName(PDX.get(value, 'which'))} ${ctx.neg ? 'is NOT' : 'equals'} ${yellow(escape(PDX.get(value, 'value')))}`) : undefined,
  variable_arithmetic_trigger: (value, ctx) => li(`${ctx.neg ? 'NOT: ' : ''}Variable calculation check`, ctx.opts.showHidden ? ul(describeBlock(value, sub(ctx, { neg: false })), 'hidden') : ''),
  province_has_center_of_trade_of_level: (value, ctx) => li(`Has a center of trade of level ${cmp('=', ctx.neg)} ${yellow(escape(value))}`),
  // the scope country holds a spy network of `value` built by `who`
  has_spy_network_from: (value, ctx) => Array.isArray(value) ? li(`Has a spy network of ${cmp('=', ctx.neg)} ${yellow(fmtNum(PDX.get(value, 'value')))} from ${country(PDX.get(value, 'who'))}`) : undefined,
  has_spy_network_in: (value, ctx) => Array.isArray(value) ? li(`${ctx.neg ? 'Do NOT have' : 'Have'} a Spy Network of at least size ${yellow(fmtNum(PDX.get(value, 'value')))} in ${country(PDX.get(value, 'who'))}`) : undefined,
  employed_advisor: (value, ctx) => {
    if (!Array.isArray(value)) {
      return undefined;
    }
    const type = PDX.get(value, 'type'), category = PDX.get(value, 'category'), skill = PDX.get(value, 'skill');
    const culture = PDX.get(value, 'culture'), religion = PDX.get(value, 'religion'), group = PDX.get(value, 'culture_group');
    const CATEGORIES: Record<string, string> = { adm: 'administrative', dip: 'diplomatic', mil: 'military' };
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
    } else {
      words.push((category ? (CATEGORIES[String(category)] || escape(category)) + ' ' : '') + 'advisor');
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
    const amount = `${ctx.neg ? 'fewer than' : 'at least'} ${yellow(fmtNum(PDX.get(value, 'amount') || 1))}`, kind = `${type ? locName(type) + ' ' : ''}regiments`;
    return li(isRoot(who) ? `Has ${amount} of our ${kind} present` : `Has ${amount} ${kind} of ${country(who)} present`);
  },
  infantry_in_province: unitsHere('infantry'),
  cavalry_in_province: unitsHere('cavalry'),
  artillery_in_province: unitsHere('artillery'),
  heavy_ships_in_province: unitsHere('heavy ships'),
  light_ships_in_province: unitsHere('light ships'),
  galleys_in_province: unitsHere('galleys'),
  transports_in_province: unitsHere('transports'),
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
    const attackLeaders = all('attacker_leader'), defenseLeaders = all('defender_leader');
    if (attackLeaders.length) {
      parts.push(`${list(attackLeaders)} leading the attack`);
    }
    if (defenseLeaders.length) {
      parts.push(`${list(defenseLeaders)} leading the defense`);
    }
    const attackers = all('attackers'), defenders = all('defenders'), participants = all('participants');
    if (attackers.length) {
      parts.push(`${list(attackers)} attacking`);
    }
    if (defenders.length) {
      parts.push(`${list(defenders)} defending`);
    }
    if (participants.length) {
      parts.push(`${list(participants)} taking part`);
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
    const rootLeads = value.filter(child => child.key === 'attacker_leader').every(child => isRoot(child.value)) && attackLeaders.length === 1;
    if (rootLeads && !defenseLeaders.length && !attackers.length && !defenders.length && !ctx.neg) {
      const extra = parts.filter(part => /casus belli|war goal/.test(part));
      return li(`We are the war leader in an offensive war${participants.length ? ' involving ' + list(participants) : ''}${extra.length ? ' (' + extra.join(', ') + ')' : ''}`, rest.length ? ul(describeBlock(rest, sub(ctx, { neg: false }))) : '');
    }
    return li(`${ctx.neg ? 'Is NOT' : 'Is'} in a war${parts.length ? ' with ' + parts.join(', ') : ''}`, rest.length ? ul(describeBlock(rest, sub(ctx, { neg: false }))) : '');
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

/** "At least 3 infantry here" */
function unitsHere(what: string): Special {
  return (value, ctx) => li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(value))} ${what} here`);
}

/** "At least 5 owned provinces with: <conditions>" */
function countWith(what: string, value: Value, ctx: Ctx) {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const amount = PDX.get(value, 'value') || PDX.get(value, 'amount') || '1';
  const rest = value.filter(child => child.key !== 'value' && child.key !== 'amount');
  return li(`${ctx.neg ? 'Fewer than' : 'At least'} ${yellow(escape(amount))} ${what} with:`, ul(describeBlock(rest, sub(ctx, { neg: false, scope: 'province', here: undefined })), 'cond'));
}
