// Numbers, durations, comparisons and negation as words.

import { PDX } from '../parser';
import type { Val } from './context';
import { escape, green, red, yellow } from './html';

/** A number with at most three decimals ("0.333"), or the text as it is */
export function fmtNum(value: unknown) {
  const num = parseFloat(String(value));
  if (isNaN(num)) {
    return escape(value);
  }
  return String(Math.round(num * 1000) / 1000);
}

/** "+5" in green or "-5" in red; invert when a gain is bad (unrest, inflation …) */
export function signed(value: unknown, invert = false, suffix = '') {
  const num = parseFloat(String(value));
  if (isNaN(num)) {
    return yellow(escape(value));
  }
  const text = (num > 0 ? '+' : '') + fmtNum(value) + suffix;
  return (num >= 0) !== invert ? green(text) : red(text);
}

/** A number rounded to two decimals, as text ("12.35") */
export const round2 = (num: number) => String(Math.round(num * 100) / 100);

/** "one/many" by count */
export const plural = (count: string, one: string, many: string) => parseFloat(count) === 1 ? one : many;

/** A number of days in the largest whole unit: "10 years", "6 months", "45 days" */
export function days(amount: unknown) {
  const num = parseInt(String(amount));
  if (isNaN(num)) {
    return escape(amount);
  }
  if (num < 0) {
    return 'until the end of the game';
  }
  if (num % 365 === 0) {
    return `${num / 365} year${num === 365 ? '' : 's'}`;
  }
  if (num >= 365) {
    return `${(num / 365).toFixed(1)} years`;
  }
  if (num % 30 === 0) {
    return `${num / 30} month${num === 30 ? '' : 's'}`;
  }
  return `${num} days`;
}

/** The duration of a block with duration / years / months / days, or null */
export function duration(block: Val) {
  const durationValue = PDX.get(block, 'duration'), years = PDX.get(block, 'years'), months = PDX.get(block, 'months'), dayCount = PDX.get(block, 'days');
  if (years != null) {
    return `${fmtNum(years)} years`;
  }
  // whole years read as years, like the game ("This Casus Belli will last for 10 years")
  if (months != null) {
    return Number(months) % 12 === 0 && Number(months) > 0 ? `${Number(months) / 12} year${Number(months) === 12 ? '' : 's'}` : `${fmtNum(months)} months`;
  }
  if (dayCount != null) {
    return days(dayCount);
  }
  if (durationValue != null) {
    return days(durationValue);
  }
  return null;
}

/** ' for 10 years', ' until the end of the game' or '' */
export function forDuration(block: Val) {
  const durationText = duration(block);
  return !durationText ? '' : durationText === days(-1) ? ' ' + durationText : ` for ${yellow(durationText)}`;
}

/** " for 0.0% of the cost, and 25.0% of the time" (both default to the full amount) */
export function costAndTime(value: Val) {
  const pct = (fraction: unknown) => yellow((parseFloat(String(fraction ?? 1)) * 100).toFixed(1) + '%');
  return ` for ${pct(PDX.get(value, 'cost'))} of the cost, and ${pct(PDX.get(value, 'speed'))} of the time`;
}

const COMPARISONS: Record<string, string> = { '=': 'at least', '>=': 'at least', '>': 'more than', '<': 'less than', '<=': 'at most', '!=': 'not', '?=': 'at least' };
const OPPOSITES: Record<string, string> = { 'at least': 'less than', 'more than': 'at most', 'less than': 'at least', 'at most': 'more than', 'not': 'exactly' };

/** The comparison words for a numeric trigger (in EU4, '=' means '>=') */
export function cmp(op: string | null, neg?: boolean) {
  const word = COMPARISONS[op ?? ''] || 'at least';
  return neg ? OPPOSITES[word] : word;
}

const NEGATIONS: [RegExp, string][] = [
  [/^Is /, 'Is NOT '], [/^Are /, 'Are NOT '], [/^Was /, 'Was NOT '], [/^Has /, 'Does NOT have '], [/^Have /, 'Do NOT have '],
  [/^Owns /, 'Does NOT own '], [/^Controls /, 'Does NOT control '], [/^Can /, 'Can NOT '], [/^Knows /, 'Does NOT know '],
  [/^Uses /, 'Does NOT use '], [/^Employs /, 'Does NOT employ '], [/^Borders /, 'Does NOT border '],
];

/** A condition sentence turned negative: "Has a port" -> "Does NOT have a port" */
export function negate(text: string) {
  for (const [pattern, replacement] of NEGATIONS) {
    if (pattern.test(text)) {
      return text.replace(pattern, replacement);
    }
  }
  return 'NOT: ' + text;
}
