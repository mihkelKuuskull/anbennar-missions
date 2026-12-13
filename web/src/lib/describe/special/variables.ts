// Script variables: check_variable, set_variable, change_variable …

import { PDX, type Value } from '../../parser';

/** "which = X value = Y", or the short form "X = Y" */
export function varPair(value: Value): [string, string] {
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
