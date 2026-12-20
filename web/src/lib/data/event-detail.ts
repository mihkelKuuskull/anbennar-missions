// A whole event (picture, text, options and their effects), read from its file when it is opened.
// loadEvents only scans the events for their titles; parsing every event file up front would be slow.

import { PDX, type Block, type MaybeBlock } from '../parser';
import { parseOrWarn, readText } from './files';
import { Data } from './store';

/** A text or picture an event picks by a trigger (`desc = { trigger = {…} desc = key }`), or always (trigger null) */
export interface EventChoice { value: string; trigger: Block | null }

export interface EventOption {
  /** localisation key of the button text */
  name: string;
  /** when the option is offered (null: always) */
  trigger: Block | null;
  /** the option's effects, without name, trigger, ai_chance and the like */
  effects: Block;
}

export interface EventDetail {
  id: string;
  kind: 'country' | 'province';
  title: string;
  descs: EventChoice[];
  pictures: EventChoice[];
  triggeredOnly: boolean;
  hidden: boolean;
  trigger: Block | null;
  immediate: Block | null;
  after: Block | null;
  options: EventOption[];
  file: string;
}

// event files parsed so far (path -> its top-level nodes)
const files = new Map<string, Promise<Block | null>>();

export function clearEventDetails() {
  files.clear();
}

const OPTION_KEYS = new Set(['name', 'trigger', 'ai_chance', 'highlight', 'goto', 'exclusive']);
const asBlock = (value: MaybeBlock) => (Array.isArray(value) ? value : null);

/** A trigger, or null when it's missing or only `always = yes` */
const meaningful = (trigger: Block | null) =>
  trigger && !trigger.every(node => node.key === 'always' && node.value === 'yes') ? trigger : null;

/** `desc = key` or `desc = { trigger = {…} desc = key }`, each of them */
function choices(block: Block, key: string): EventChoice[] {
  return block.filter(node => node.key === key && node.op).flatMap(node => {
    if (typeof node.value === 'string') {
      return [{ value: node.value, trigger: null }];
    }
    const value = PDX.get(node.value, key);
    return typeof value === 'string' ? [{ value, trigger: asBlock(PDX.get(node.value, 'trigger')) }] : [];
  });
}

/** The event with this id, read from the file it was found in, or null */
export async function loadEventDetail(id: string): Promise<EventDetail | null> {
  const event = Data.events.get(id);
  const fs = event && Data[event.src];
  if (!event || !fs) {
    return null;
  }
  if (!files.has(event.file)) {
    files.set(event.file, readText(fs, event.file).then(text => parseOrWarn(text, event.file)));
  }
  const ast = await files.get(event.file)!;
  const node = ast?.find(item => /^(country|province)_event$/.test(item.key) && Array.isArray(item.value) && String(PDX.get(item.value, 'id')) === id);
  if (!node || !Array.isArray(node.value)) {
    return null;
  }
  const block = node.value;
  const yes = (key: string) => String(PDX.get(block, key)) === 'yes';
  return {
    id,
    kind: node.key === 'province_event' ? 'province' : 'country',
    title: event.title,
    descs: choices(block, 'desc'),
    pictures: choices(block, 'picture'),
    triggeredOnly: yes('is_triggered_only'),
    hidden: yes('hidden'),
    trigger: meaningful(asBlock(PDX.get(block, 'trigger'))),
    immediate: asBlock(PDX.get(block, 'immediate')),
    after: asBlock(PDX.get(block, 'after')),
    options: block.filter(item => item.key === 'option' && Array.isArray(item.value)).map(item => {
      const option = item.value as Block;
      const name = PDX.get(option, 'name');
      return {
        name: typeof name === 'string' ? name : '',
        trigger: meaningful(asBlock(PDX.get(option, 'trigger'))),
        effects: option.filter(child => !OPTION_KEYS.has(child.key)),
      };
    }),
    file: event.file,
  };
}
