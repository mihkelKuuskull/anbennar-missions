// Turns EU4 trigger/effect script into readable English (as HTML lists).
//
// walk.ts reads a block node by node, handing each node to the handlers in handlers/. Simple keys are
// looked up in tables/, block-shaped ones in special/.

import type { DescribeOptions, Mode, Val } from './context';
import { ul } from './html';
import { modifierLines } from './modifiers';
import { country, province } from './subjects';
import { describeBlock } from './walk';

export type { DescribeOptions, Mode } from './context';

/** A block as a readable HTML list */
function describe(nodes: Val, mode: Mode, opts: DescribeOptions = {}) {
  return ul(describeBlock(nodes, { mode, neg: false, depth: 0, scope: opts.scope || 'country', opts }), 'tt');
}

export const Describe = {
  describe,
  modifierLines,
  country,
  province,
};
