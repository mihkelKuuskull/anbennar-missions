// Keys read the same way in triggers and effects.

import { locName } from '../../localisation/names';
import { dropEmpty, type Ctx } from '../context';
import { yellow } from '../html';
import { modifierBlock } from '../modifiers';
import { country, province, who } from '../subjects';
import { signed } from '../words';

// things like add_core/add_claim depend on scope
export const TRIGGER_OR_EFFECT = dropEmpty<(value: string, ctx: Ctx) => string>({
  add_core: (value, ctx) => ctx.scope === 'province' ? `${who(value)} a core on this province` : `Gain a core on ${province(value)}`,
  remove_core: (value, ctx) => ctx.scope === 'province' ? `${country(value)} loses its core on this province` : `Lose our core on ${province(value)}`,
  add_claim: (value, ctx) => ctx.scope === 'province' ? `${who(value)} a claim on this province` : `Gain a claim on ${province(value)}`,
  add_permanent_claim: (value, ctx) => ctx.scope === 'province' ? `${who(value)} a permanent claim on this province` : `Gain a permanent claim on ${province(value)}`,
  remove_claim: (value, ctx) => ctx.scope === 'province' ? `${country(value)} loses its claim on this province` : `Lose our claim on ${province(value)}`,
  add_nationalism: value => `${signed(value, true)} years of separatism`,
  cede_province: (value, ctx) => ctx.scope === 'province' ? `This province is ceded to ${country(value)}` : `Cede ${province(value)}`,
  add_province_triggered_modifier: value => `Gain the province modifier ${yellow(locName(value))}${modifierBlock(value, undefined, true)}`,
  add_unit_construction: null,
});
