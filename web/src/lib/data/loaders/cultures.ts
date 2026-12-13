// Culture groups: which group each culture belongs to.

import { forEachScriptFile } from '../files';
import { Data } from '../store';

/** Keys inside a culture group that are not cultures */
const GROUP_KEYS = new Set(['graphical_culture', 'second_graphical_culture', 'male_names', 'female_names', 'dynasty_names']);

export async function loadCultures() {
  Data.cultureGroups.clear();
  await forEachScriptFile('common/cultures', ast => {
    for (const group of ast) {
      if (!Array.isArray(group.value)) {
        continue;
      }
      for (const culture of group.value) {
        if (Array.isArray(culture.value) && !GROUP_KEYS.has(culture.key)) {
          Data.cultureGroups.set(culture.key, group.key);
        }
      }
    }
  });
}
