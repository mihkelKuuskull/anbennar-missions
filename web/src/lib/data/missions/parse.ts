// A mission file: its series (columns) and their missions.

import { PDX, type Block, type PNode } from '../../parser';
import type { Mission, Series } from '../types';

export function parseMissionFile(ast: Block, text: string) {
  return ast.filter(node => Array.isArray(node.value)).map(node => parseSeries(node, text));
}

function parseSeries(node: PNode, text: string): Series {
  const series: Series = {
    name: node.key,
    slot: 1,
    generic: false,
    ai: true,
    hasShield: false,
    potential: null,
    potentialTags: [],
    tagOrigins: new Map(),
    missions: [],
    raw: text.slice(node.start, node.end),
    file: null,
  };
  let lastPosition = 0;
  for (const child of node.value as Block) {
    switch (child.key) {
      case 'slot':
        series.slot = parseInt(String(child.value)) || 1;
        break;
      case 'generic':
        series.generic = child.value === 'yes';
        break;
      case 'ai':
        series.ai = child.value !== 'no';
        break;
      case 'has_country_shield':
        series.hasShield = child.value === 'yes';
        break;
      case 'potential':
        series.potential = child.value;
        break;
      case 'potential_on_load':
        series.potentialOnLoad = child.value;
        break;
      default:
        if (Array.isArray(child.value)) {
          const mission = parseMission(child, child.value, text, series, lastPosition);
          lastPosition = mission.position;
          series.missions.push(mission);
        }
    }
  }
  return series;
}

/** A mission; one without a position goes right below the one before it */
function parseMission(node: PNode, block: Block, text: string, series: Series, lastPosition: number): Mission {
  const position = PDX.get(block, 'position');
  const required = PDX.get(block, 'required_missions');
  return {
    name: node.key,
    icon: PDX.get(block, 'icon'),
    position: position != null && /^\d+$/.test(String(position)) ? parseInt(String(position)) : lastPosition + 1,
    required: Array.isArray(required) ? PDX.bareValues(required) : [],
    trigger: PDX.get(block, 'trigger'),
    effect: PDX.get(block, 'effect'),
    highlight: PDX.get(block, 'provinces_to_highlight'),
    aiWeight: PDX.get(block, 'ai_weight'),
    completedBy: PDX.get(block, 'completed_by'),
    raw: text.slice(node.start, node.end),
    series,
  };
}
