// Modifier lists ("Land Morale: +10%"), as the game shows them under a modifier's name.

import { Data } from '../data';
import { Loc } from '../localisation';
import { icon, modifierName } from '../localisation/names';
import type { Ctx, Val } from './context';
import { yellow } from './html';
import { isNum } from './subjects';
import { round2, signed } from './words';

const BAD_WHEN_POSITIVE = /(cost|unrest|autonomy|war_exhaustion|aggressive_expansion|inflation|liberty_desire|corruption|attrition_for_enemies_never|_decay|interest|devastation|years_of_nationalism|harsh_treatment_cost|stability_cost|time_to_fabricate|reduced_liberty|core_creation|ae_impact|warscore_cost|^global_heretic_missionary|enemy_core_creation_never|hostile_attrition_never|monthly_militarized_society_never|local_hostile_attrition_never|rebel_support|tolerance_heretic_never|fort_maintenance|diplomatic_annexation_cost|culture_conversion_cost|religious_unity_never|build_time|recruitment_time|shipbuilding_time|province_warscore_cost|overextension|nationalism|missionary_maintenance_cost|church_power_cost|leader_cost|unjustified_demands)/;
const GOOD_EXCEPT = /(hostile_attrition|attrition_for_enemies|local_hostile_attrition|enemy_core_creation|local_core_creation_never_bad)/;

/** A modifier whose increase is bad for us, so a positive value shows red */
const isBadWhenPositive = (key: string) => BAD_WHEN_POSITIVE.test(key) && !GOOD_EXCEPT.test(key);

/** Whether the game shows a modifier's value as a percentage */
function isPercentModifier(key: string, value: unknown) {
  const num = parseFloat(String(value));
  if (/^(yearly_army_professionalism|yearly_karma_decay)$/.test(key)) {
    return true;
  }
  // flat amounts the game shows without a percent sign ("Merchant Trade Power: +10.00", "Monthly Autonomy Change: -0.05",
  // "Yearly Prestige: +0.50", "Local Goods Produced: +0.50")
  if (/^((infantry|cavalry|artillery)_(fire|shock)|prestige|legitimacy|army_tradition|navy_tradition|republican_tradition|devotion|horde_unity|meritocracy|trade_goods_size|(local_)?hostile_attrition|province_trade_power_value|local_manpower|placed_merchant_power|(country|monarch)_(admin|diplomatic|military)_power|war_exhaustion|local_autonomy|global_autonomy|local_governing_cost_increase|(local_)?own_coast_naval_combat_bonus|local_defender_dice_roll_bonus|movement_speed_in_fleet_modifier|candidate_random_bonus|interest)$/.test(key)) {
    return false;
  }
  if (/(_modifier|_efficiency|_cost|_chance|_speed|discipline|morale|_size|_time|interest|power$|_damage|_combat_ability|_reduction|_impact|tolerance_of_heathens_never|_bonus|_increase|_weight|_multiplier)$/.test(key) && !/(^tolerance|^max_|^trade_goods_size$|(^|_)(monthly|yearly)_(?!.*_modifier$)|_slots|^global_unrest|^local_unrest|^prestige$|^legitimacy$|^diplomats$|^merchants$|^colonists$|^missionaries$)/.test(key)) {
    return true;
  }
  // monthly/yearly gains are flat amounts ("Monthly Vainglory: +0.30", "Yearly Corruption: +0.10"),
  // except army professionalism (shown as "+0.5%") and karma/paragonhood decay (a share of the current value)
  if (/(^|_)(monthly|yearly)_/.test(key)) {
    return false;
  }
  return Math.abs(num) < 1 && !Number.isInteger(num);
}

/** A modifier's value as the game shows it, coloured: 0.1 -> "+10%" */
export function modifierValue(key: string, value: string) {
  const pct = isPercentModifier(key, value);
  const shown = round2(parseFloat(value) * (pct ? 100 : 1));
  return signed(shown, isBadWhenPositive(key), pct ? '%' : '');
}

/**
 * A modifier's name; in a province modifier the game names a few with their local label
 * (regiment_recruit_speed: "Local Recruitment Time", not "Recruitment Time")
 */
function lineName(key: string, local: boolean) {
  const localLabel = local ? Loc.raw('L_' + key.toUpperCase()) : undefined;
  return localLabel ? Loc.format(localLabel, { icon }) : modifierName(key);
}

/** The lines of a modifier block: "Land Morale: +10%", …; local: it's a province modifier */
export function modifierLines(block: Val, local = false) {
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
      last.push(Loc.format(onlyLoc, { icon }));
      continue;
    }
    if (node.value === 'yes' || node.value === 'no') {
      out.push(`${lineName(node.key, local)}: ${yellow(node.value === 'yes' ? 'Yes' : 'No')}`);
      continue;
    }
    if (!isNum(node.value)) {
      continue;
    }
    out.push(`${lineName(node.key, local)}: ${modifierValue(node.key, node.value)}`);
  }
  return out.concat(last);
}

/** A list of modifier lines as HTML */
export const modsList = (lines: string[]) => '<ul class="mods">' + lines.map(line => `<li>${line}</li>`).join('') + '</ul>';

/** The modifier list of a named event modifier, with its description when asked for; local: a province modifier */
export function modifierBlock(name: unknown, ctx?: Ctx, local = false) {
  const definition = Data.modifiers.get(String(name));
  const lines = definition ? modifierLines(definition, local) : [];
  const desc = Loc.raw('desc_' + name) || Loc.raw(name + '_desc');
  let html = '';
  if (lines.length) {
    html += modsList(lines);
  }
  if (desc && ctx && ctx.opts.showModDesc) {
    html += `<div class="moddesc">${Loc.format(desc, { icon })}</div>`;
  }
  return html;
}
