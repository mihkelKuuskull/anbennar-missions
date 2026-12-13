// Map groupings a trigger can name: areas, regions, super-regions, province groups, continents, trade nodes, colonial regions.

import { parseOrWarn, loadKeys, readText } from '../files';
import { Data } from '../store';

export async function loadMap() {
  await loadMapFile('map/area.txt', Data.areas);
  await loadMapFile('map/region.txt', Data.regions);
  await loadMapFile('map/superregion.txt', Data.superregions);
  await loadMapFile('map/provincegroup.txt', Data.provincegroups);
  await loadMapFile('map/continent.txt', Data.continents);
  await loadKeys('common/tradenodes', Data.tradenodes);
  await loadKeys('common/colonial_regions', Data.colonialRegions);
}

/** The keys of one map file; the mod's copy replaces vanilla's */
async function loadMapFile(path: string, into: Set<string>) {
  into.clear();
  for (const fs of [Data.vanilla, Data.mod]) {
    if (!fs) {
      continue;
    }
    const text = await readText(fs, path).catch(() => '');
    if (!text) {
      continue;
    }
    if (fs === Data.mod) {
      into.clear();
    }
    for (const node of parseOrWarn(text, path) ?? []) {
      if (node.op) {
        into.add(node.key);
      }
    }
  }
}
