// Map groupings a trigger can name: areas, regions, super-regions, province groups, continents, trade nodes, colonial regions.
// For areas, regions, super-regions and continents also what they hold, so a province's place can be looked up,
// and for every grouping the provinces in it, so it can be shown on the map (Data.placeProvinces).

import type { Block, PNode } from '../../parser';
import { forEachScriptFile, parseOrWarn, readText } from '../files';
import { Data } from '../store';

/** The bare items of a list (`x = { a b c }`) */
const items = (value: PNode['value']) => Array.isArray(value) ? value.filter(node => node.op === null).map(node => node.key) : [];
/** The bare items of a block's child list (`members = { 1 2 3 }`) */
const childItems = (node: PNode, key: string) => Array.isArray(node.value) ? items(node.value.find(child => child.key === key)?.value ?? null) : [];

export async function loadMap() {
  Data.provinceArea.clear();
  Data.areaRegion.clear();
  Data.regionSuperregion.clear();
  Data.provinceContinents.clear();
  Data.placeProvinces.clear();
  const places = Data.placeProvinces;
  // area = { 1 2 3 }
  await loadMapFile('map/area.txt', Data.areas, node => {
    const ids = items(node.value);
    ids.forEach(id => Data.provinceArea.set(id, node.key));
    places.set('area:' + node.key, ids);
  });
  // region = { areas = { a b } }
  const regionAreas = new Map<string, string[]>();
  await loadMapFile('map/region.txt', Data.regions, node => {
    const areas = childItems(node, 'areas');
    areas.forEach(area => Data.areaRegion.set(area, node.key));
    regionAreas.set(node.key, areas);
  });
  for (const [region, areas] of regionAreas) {
    places.set('region:' + region, areas.flatMap(area => places.get('area:' + area) ?? []));
  }
  // superregion = { region_a region_b }
  await loadMapFile('map/superregion.txt', Data.superregions, node => {
    const regions = items(node.value);
    regions.forEach(region => Data.regionSuperregion.set(region, node.key));
    places.set('superregion:' + node.key, regions.flatMap(region => places.get('region:' + region) ?? []));
  });
  await loadMapFile('map/provincegroup.txt', Data.provincegroups, node => places.set('provincegroup:' + node.key, items(node.value)));
  // continent = { 1 2 3 }; a province can be in more than one list (island_check_provinces isn't a real continent)
  await loadMapFile('map/continent.txt', Data.continents, node => {
    const ids = items(node.value);
    ids.forEach(id => {
      const continents = Data.provinceContinents.get(id) ?? new Set<string>();
      Data.provinceContinents.set(id, continents.add(node.key));
    });
    places.set('continent:' + node.key, ids);
  });
  // node = { members = { 1 2 3 } … }
  await loadGroups('common/tradenodes', Data.tradenodes, 'tradenode', 'members');
  // colonial_x = { provinces = { 1 2 3 } … }
  await loadGroups('common/colonial_regions', Data.colonialRegions, 'colonialregion', 'provinces');
}

/** The keys of a folder's `name = { list = { … } }` entries, and the provinces each lists (later files win) */
async function loadGroups(dir: string, into: Set<string>, kind: string, list: string) {
  into.clear();
  await forEachScriptFile(dir, ast => {
    for (const node of ast) {
      if (node.op) {
        into.add(node.key);
        Data.placeProvinces.set(kind + ':' + node.key, childItems(node, list));
      }
    }
  });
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
