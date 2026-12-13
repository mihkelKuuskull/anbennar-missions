// Advisor types, government reforms and the tier each reform belongs to.

import { PDX } from '../../parser';
import { forEachScriptFile, loadDefinitions } from '../files';
import { Data } from '../store';

export async function loadGovernments() {
  await loadDefinitions('common/advisortypes', Data.advisorTypes);
  await loadDefinitions('common/government_reforms', Data.reforms);
  await loadReformTiers();
}

/** Each reform's tier: the position of the first governments' reform_levels entry that lists it */
async function loadReformTiers() {
  Data.reformTiers.clear();
  await forEachScriptFile('common/governments', ast => {
    for (const government of ast) {
      const levels = Array.isArray(government.value) ? PDX.get(government.value, 'reform_levels') : undefined;
      if (!Array.isArray(levels)) {
        continue;
      }
      levels.filter(level => Array.isArray(level.value)).forEach((level, i) => {
        const reforms = PDX.get(level.value, 'reforms');
        if (!Array.isArray(reforms)) {
          return;
        }
        for (const reform of reforms) {
          if (!Data.reformTiers.has(reform.key)) {
            Data.reformTiers.set(reform.key, i + 1);
          }
        }
      });
    }
  });
}
