// Effects with a block value of their own shape: add_country_modifier = { name = X duration = 365 } …
// An entry returns undefined to leave the node to the generic reading; undefined/null entries note keys left to it.

import { Data } from '../../data';
import { Loc } from '../../localisation';
import { locName } from '../../localisation/names';
import { PDX, type Block, type Value } from '../../parser';
import { asBlock, dropEmpty, sub, type Special } from '../context';
import { code, escape, green, li, red, ul, yellow } from '../html';
import { modifierBlock, modifierLines, modsList } from '../modifiers';
import { country, eventName, isRoot, subj } from '../subjects';
import { SCOPES } from '../tables/scopes';
import { costAndTime, days, fmtNum, forDuration, signed } from '../words';
import { varPair } from './variables';
import { describeBlock } from '../walk';

/** A government reform's mechanics as the game lists them: term duration, factions and custom attributes */
function reformMechanics(definition: Block) {
  const out: string[] = [];
  const duration = PDX.get(definition, 'duration');
  if (duration !== undefined && !Array.isArray(duration)) {
    out.push(Loc.format(Loc.raw('mechanic_duration') || 'Term duration: $VALUE|Y$', { vars: { VALUE: duration } }));
  }
  const factions = PDX.get(definition, 'factions');
  if (Array.isArray(factions) && factions.length) {
    out.push(`${Loc.format(Loc.raw('FACTIONS') || 'Enables factions: ')}${factions.map(faction => escape(Loc.plain(Loc.raw(faction.key) || faction.key))).join(', ')}`);
  }
  for (const attribute of asBlock(PDX.get(definition, 'custom_attributes'))) {
    const text = typeof attribute.value === 'string' ? Loc.raw(`mechanic_${attribute.key}_${attribute.value}`) : undefined;
    if (text) {
      out.push(Loc.format(text));
    }
  }
  return out;
}

/** add_country_modifier and friends: the modifier's name, duration and modifier lines */
function modEffect(kind: string): Special {
  const local = /province/.test(kind);
  return (value, ctx) => {
    if (!Array.isArray(value)) {
      return li(`Gain the ${kind} modifier ${yellow(locName(value))}`, modifierBlock(value, ctx, local));
    }
    const name = PDX.get(value, 'name');
    const hidden = PDX.get(value, 'hidden') === 'yes';
    const desc = PDX.get(value, 'desc');
    const extra = desc && Loc.raw(desc) ? `<div class="moddesc">${Loc.format(Loc.raw(desc))}</div>` : '';
    if (hidden && !ctx.opts.showHidden) {
      return null;
    }
    return li(`Gain the ${kind} modifier ${yellow(locName(name))}${forDuration(value)}:`, modifierBlock(name, ctx, local) + extra, hidden ? 'hidden' : '');
  };
}

export const SPECIAL_EFFECTS = dropEmpty<Special>({
  add_country_modifier: modEffect('country'),
  add_province_modifier: modEffect('province'),
  add_permanent_province_modifier: modEffect('permanent province'),
  add_ruler_modifier: modEffect('ruler'),
  add_trade_modifier: (value, ctx) => Array.isArray(value) ? li(`${subj(PDX.get(value, 'who'), 'gains', 'gain')} ${yellow(fmtNum(PDX.get(value, 'power')))} trade power (${yellow(locName(PDX.get(value, 'key')))})${forDuration(value)}`) : undefined,
  add_disaster_modifier: modEffect('disaster'),
  country_event: value => eventEffect(value, 'country'),
  province_event: value => eventEffect(value, 'province'),
  country_event_with_insight: value => eventEffect(value, 'country'),
  define_advisor: value => {
    if (!Array.isArray(value)) {
      return undefined;
    }
    const type = PDX.get(value, 'type'), skill = PDX.get(value, 'skill'), costMultiplier = PDX.get(value, 'cost_multiplier'), discount = PDX.get(value, 'discount'), name = PDX.get(value, 'name');
    // like the game: "The <culture> <religion> <Type>, <Name>, joins your court. (Skill 3, <bonus>) This advisor is 75% cheaper ..."
    const fixed = (candidate: unknown) => candidate != null && Loc.raw(String(candidate)) !== undefined && !isRoot(String(candidate)) && !SCOPES[String(candidate)] ? yellow(locName(candidate)) + ' ' : '';
    const advisor = fixed(PDX.get(value, 'culture')) + fixed(PDX.get(value, 'religion')) + yellow(locName(type));
    let html = name ? `The ${advisor}, ${yellow(escape(name))}, joins our court` : `${/^[AEIOU]/i.test(advisor.replace(/<[^>]*>/g, '')) ? 'An' : 'A'} ${advisor} joins our court`;
    const definition = Data.advisorTypes.get(String(type));
    const info = [...(skill ? [`Skill ${yellow(skill)}`] : []), ...(definition ? modifierLines(definition) : [])];
    if (info.length) {
      html += ` (${info.join(', ')})`;
    }
    const cheaper = costMultiplier && parseFloat(String(costMultiplier)) < 1 ? Math.round((1 - parseFloat(String(costMultiplier))) * 100) : discount === 'yes' ? 50 : 0;
    if (cheaper) {
      html += ` and is ${green(cheaper + '%')} cheaper to employ`;
    }
    return li(html);
  },
  define_general: value => leader(value, 'general'),
  define_admiral: value => leader(value, 'admiral'),
  define_conquistador: value => leader(value, 'conquistador'),
  define_explorer: value => leader(value, 'explorer'),
  create_general: value => leader(value, 'general'),
  create_admiral: value => leader(value, 'admiral'),
  create_conquistador: value => leader(value, 'conquistador'),
  create_explorer: value => leader(value, 'explorer'),
  define_ruler: value => li('A new ruler takes the throne' + leaderStats(value)),
  define_heir: value => li('A new heir is born' + leaderStats(value)),
  define_consort: value => li('Gain a new consort' + leaderStats(value)),
  add_opinion: value => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} gains the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards us`) : undefined,
  reverse_remove_opinion: value => Array.isArray(value) ? li(`We lose the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards ${country(PDX.get(value, 'who'))}`) : undefined,
  remove_church_aspect: value => li(`Lose the church aspect ${yellow(locName(value))}`),
  add_church_aspect: value => li(`Gain the church aspect ${yellow(locName(value))}`),
  show_ambient_object: () => null,
  hide_ambient_object: () => null,
  play_sound: () => null,
  reverse_add_opinion: value => Array.isArray(value) ? li(`We gain the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))} towards ${country(PDX.get(value, 'who'))}`) : undefined,
  remove_opinion: value => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} loses the opinion modifier ${yellow(locName(PDX.get(value, 'modifier')))}`) : undefined,
  add_trust: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'))} trust with ${country(PDX.get(value, 'who'))}${PDX.get(value, 'mutual') === 'yes' ? ' (mutual)' : ''}`) : undefined,
  add_favors: value => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} owes us ${signed(PDX.get(value, 'amount'))} favors`) : undefined,
  add_casus_belli: value => Array.isArray(value) ? li(`Gain a ${yellow(locName(PDX.get(value, 'type')))} casus belli against ${country(PDX.get(value, 'target'))}${forDuration(value)}`) : undefined,
  // the target gains a CB against the scope's country: that's us at the top, "this country" when ROOT gets it inside another scope
  reverse_add_casus_belli: value => Array.isArray(value) ? li(`${subj(PDX.get(value, 'target'), 'gains', 'gain')} a ${yellow(locName(PDX.get(value, 'type')))} casus belli against ${isRoot(PDX.get(value, 'target')) ? 'this country' : 'us'}${forDuration(value)}`) : undefined,
  add_estate_loyalty: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'loyalty'))} ${yellow(locName(PDX.get(value, 'estate')))} loyalty`) : undefined,
  add_estate_influence_modifier: value => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} gets ${signed(PDX.get(value, 'influence'))} influence (${yellow(locName(PDX.get(value, 'desc')))})${forDuration(value)}`) : undefined,
  add_estate_loyalty_modifier: value => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate')))} gets ${signed(PDX.get(value, 'loyalty'))} loyalty (${yellow(locName(PDX.get(value, 'desc')))})${forDuration(value)}`) : undefined,
  change_estate_land_share: value => Array.isArray(value) ? li(`${yellow(locName(PDX.get(value, 'estate') || 'all estates'))} land share changes by ${signed(PDX.get(value, 'share'))}%`) : undefined,
  add_faction_influence: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'influence'))} ${yellow(locName(PDX.get(value, 'faction')))} faction influence`) : undefined,
  // the game: "Enact The Mudaliar System Tier 7 Government Reform. Gives the following effects: <its effect>
  // Government Mechanics: Term duration: 4 … Reform Modifiers: ..."
  add_government_reform: (value, ctx) => {
    if (Array.isArray(value)) {
      return undefined;
    }
    const tier = Data.reformTiers.get(String(value)), definition = Data.reforms.get(String(value));
    const lines = definition ? modifierLines(PDX.get(definition, 'modifiers')) : [];
    const effect = definition ? PDX.get(definition, 'effect') : undefined;
    const effectHtml = Array.isArray(effect) ? ul(describeBlock(effect, sub(ctx, {}))) : '';
    const mechanics = definition ? reformMechanics(definition) : [];
    const heading = (key: string, fallback: string) => `<div class="then">${Loc.format((Loc.raw(key) || fallback).replace(/\\n\s*$/, ''))}</div>`;
    let body = '';
    if (effectHtml) {
      body += heading('DISASTER_GIVES', 'Gives the following effects:') + effectHtml;
    }
    if (mechanics.length) {
      body += heading('REFORM_MECHANICS', '§YGovernment Mechanics:§!') + modsList(mechanics);
    }
    if (lines.length) {
      body += heading('REFORM_MODIFIERS', '§YReform Modifiers:§!') + modsList(lines);
    }
    return li(`Enact ${yellow(locName(value))}${tier ? `, a Tier ${yellow(tier)} government reform` : ' (government reform)'}${body ? ':' : ''}`, body);
  },
  add_government_power: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'))} ${yellow(locName(PDX.get(value, 'power_type')))}`) : undefined,
  // the game's ADD_BUILDING_CONSTRUCTION_EFFECT / ADD_CULTURE_CONSTRUCTION_EFFECT: cost and speed are shares of the normal ones
  add_building_construction: value => Array.isArray(value) ? li(`Start construction of ${yellow(locName(PDX.get(value, 'building')))}${costAndTime(value)}`) : undefined,
  add_culture_construction: value => Array.isArray(value) ? li(`Start culture conversion${costAndTime(value)}`) : undefined,
  add_great_project_construction: () => li('Start upgrading a monument'),
  set_variable: variableEffect('Set', 'to'),
  change_variable: variableEffect('Increase', 'by'),
  subtract_variable: variableEffect('Decrease', 'by'),
  multiply_variable: variableEffect('Multiply', 'by'),
  divide_variable: variableEffect('Divide', 'by'),
  export_to_variable: (value, ctx) => ctx.opts.showHidden && Array.isArray(value) ? li(`<span class="dim">Store ${escape(PDX.get(value, 'value'))} in variable ${code(PDX.get(value, 'which') || PDX.get(value, 'variable_name'))}</span>`) : null,
  kill_units: value => Array.isArray(value) ? li(`Lose ${yellow(fmtNum(PDX.get(value, 'amount')))} ${locName(PDX.get(value, 'type') || 'units')} regiments of ${country(PDX.get(value, 'who'))}`) : undefined,
  add_unit_construction: value => Array.isArray(value) ? li(`Start recruiting ${yellow(fmtNum(PDX.get(value, 'amount')))} ${yellow(locName(PDX.get(value, 'type')))}${PDX.get(value, 'cost') === '0' ? ' for free' : ''}`) : undefined,
  create_subject: value => Array.isArray(value) ? li(`${country(PDX.get(value, 'subject'))} becomes our ${yellow(locName(PDX.get(value, 'subject_type')))}`) : undefined,
  unlock_merc_company: value => Array.isArray(value) ? li(`Unlock the mercenary company ${yellow(locName(PDX.get(value, 'merc_company')))}${PDX.get(value, 'free_merc') === 'yes' ? ' (' + green('free') + ')' : ''}`) : undefined,
  add_spy_network_in: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'))} spy network in ${country(PDX.get(value, 'who'))}`) : undefined,
  add_spy_network_from: value => Array.isArray(value) ? li(`${country(PDX.get(value, 'who'))} gains ${signed(PDX.get(value, 'value'))} spy network in us`) : undefined,
  spawn_rebels: value => Array.isArray(value) ? li(`${red('Rebels rise')}: ${yellow(fmtNum(PDX.get(value, 'size') || 1))} regiments of ${yellow(locName(PDX.get(value, 'type')))}`) : undefined,
  add_accepted_culture: undefined,
  add_mercantilism: undefined,
  declare_war_with_cb: value => Array.isArray(value) ? li(`Declare war on ${country(PDX.get(value, 'who'))} with the ${yellow(locName(PDX.get(value, 'casus_belli')))} casus belli`) : undefined,
  change_price: value => Array.isArray(value) ? li(`The price of ${yellow(locName(PDX.get(value, 'trade_goods')))} changes by ${signed(PDX.get(value, 'value'), false, '%')}${forDuration(value)}`) : undefined,
  add_institution_embracement: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'value'), false, '%')} ${yellow(locName(PDX.get(value, 'which')))} embracement`) : undefined,
  add_power_projection: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'amount'))} power projection (${yellow(locName(PDX.get(value, 'type')))})`) : undefined,
  add_core_never: undefined,
  add_army_tradition_or_mil_power: value => Array.isArray(value) ? li(`${signed(PDX.get(value, 'amount'))} army tradition (military power if at the cap)`) : undefined,
  add_stability_or_adm_power: () => li(`${green('+1')} stability (or ${green('+50')} administrative power if at the cap)`),
  add_legitimacy_or_monarch_power: () => li(`Gain legitimacy (or equivalent / monarch power if at the cap)`),
  change_mana: undefined,
  random_owned_province: undefined,
});

// a negative change reads the other way round: "Increase … by -5" is "Decrease … by 5"
const OPPOSITE: Record<string, string> = { Increase: 'Decrease', Decrease: 'Increase' };

/**
 * "Decrease Toiling Souls by 100000" for a variable the mod gives a name (the player sees it), else
 * "Set variable x to 5" and the like, dimmed (script bookkeeping)
 */
function variableEffect(verb: string, joiner: string): Special {
  return value => {
    const [name, amount] = varPair(value);
    const localised = Loc.raw(name);
    if (localised === undefined) {
      return li(`<span class="dim">${verb} variable ${code(name)} ${joiner} ${escape(amount)}</span>`);
    }
    const flip = OPPOSITE[verb] && /^-\d/.test(amount);
    // no amount: it comes from another variable (which = a which = b)
    const by = amount ? ` ${joiner} ${yellow(fmtNum(flip ? amount.slice(1) : amount))}` : '';
    return li(`${flip ? OPPOSITE[verb] : verb} ${yellow(Loc.format(localised))}${by}`);
  };
}

/** "Trigger the event <title> in 30 days (plus up to 10 days)" */
function eventEffect(value: Value, kind: string) {
  const id = Array.isArray(value) ? PDX.get(value, 'id') : value;
  const delay = Array.isArray(value) ? PDX.get(value, 'days') : null;
  const randomDelay = Array.isArray(value) ? PDX.get(value, 'random') : null;
  let html = `Trigger the ${kind === 'province' ? 'province ' : ''}event ${eventName(id)}`;
  if (delay && delay !== '0') {
    html += ` in ${yellow(days(delay))}`;
  }
  if (randomDelay) {
    html += ` (plus up to ${days(randomDelay)})`;
  }
  // no id after it: an event without a title is already shown by its id
  return li(html);
}

/** " named X (adm 3, dip 2, …)" for a new ruler, heir or leader */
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
  const name = PDX.get(value, 'name');
  return (name ? ` named ${yellow(escape(name))}` : '') + (parts.length ? ' (' + parts.join(', ') + ')' : '');
}

/** "Gain a general (fire 2, shock 3) with 50 tradition" */
function leader(value: Value, what: string) {
  const article = /^[aeiou]/.test(what) ? 'an' : 'a';
  if (!Array.isArray(value)) {
    return li(`Gain ${article} ${what}`);
  }
  const tradition = PDX.get(value, 'tradition');
  return li(`Gain ${article} ${what}${leaderStats(value)}${tradition ? ` with ${yellow(escape(tradition))} tradition` : ''}`);
}
