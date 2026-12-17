// Map groupings a trigger can name: areas, regions, super-regions, province groups, continents, trade nodes, colonial regions.
// For areas, regions, super-regions and continents also what they hold, so a province's place can be looked up.

import type { Block, PNode } from '../../parser';
import { parseOrWarn, loadKeys, readText } from '../files';
import { Data } from '../store';

/** The bare items of a list (`x = { a b c }`) */
const items = (value: PNode['value']) => Array.isArray(value) ? value.filter(node => node.op === null).map(node => node.key) : [];

export async function loadMap() {
  Data.provinceArea.clear();
  Data.areaRegion.clear();
  Data.regionSuperregion.clear();
  Data.provinceContinents.clear();
  // area = { 1 2 3 }
  await loadMapFile('map/area.txt', Data.areas, node => items(node.value).forEach(id => Data.provinceArea.set(id, node.key)));
  // region = { areas = { a b } }
  await loadMapFile('map/region.txt', Data.regions, node => Array.isArray(node.value)
    && items(node.value.find(child => child.key === 'areas')?.value ?? null).forEach(area => Data.areaRegion.set(area, node.key)));
  // superregion = { region_a region_b }
  await loadMapFile('map/superregion.txt', Data.superregions, node => items(node.value).forEach(region => Data.regionSuperregion.set(region, node.key)));
  await loadMapFile('map/provincegroup.txt', Data.provincegroups);
  // continent = { 1 2 3 }; a province can be in more than one list (island_check_provinces isn't a real continent)
  await loadMapFile('map/continent.txt', Data.continents, node => items(node.value).forEach(id => {
    const continents = Data.provinceContinents.get(id) ?? new Set<string>();
    Data.provinceContinents.set(id, continents.add(node.key));
  }));
  await loadKeys('common/tradenodes', Data.tradenodes);
  await loadKeys('common/colonial_regions', Data.colonialRegions);
}

/** The keys of one map file, each also handed to visit (the mod's copy replaces vanilla's) */
async function loadMapFile(path: string, into: Set<string>, visit?: (node: PNode) => void) {
  into.clear();
  let entries: Block = [];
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
    entries = (parseOrWarn(text, path) ?? []).filter(node => node.op);
    for (const node of entries) {
      into.add(node.key);
    }
  }
  if (visit) {
    entries.forEach(visit);
  }
}
