// Mission helpers shared by the UI: names, the country index, the mission graph and tooltip text.
import { Data } from './data.js';
import { Loc } from './loc.js';
import { Describe } from './describe.js';

const esc = s => Loc.esc(s);

/**
 * tag -> { entries: [{ series, origins }], origins: [tag…] } across all mission files.
 * origins is null for a series the tag always has, or the Set of tags it must have been
 * (formed from) for the series to apply.
 */
export function buildCountryIndex() {
  const index = new Map();
  for (const f of Data.missionFiles) for (const s of f.series) for (const [t, origins] of s.tagOrigins) {
    if (!index.has(t)) index.set(t, { entries: [], origins: [] });
    index.get(t).entries.push({ series: s, origins });
  }
  for (const c of index.values()) {
    const all = new Set(c.entries.flatMap(e => e.origins ? [...e.origins] : []));
    c.origins = [...all].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  }
  return index;
}

/** The series a country has when it was `origin` (null: none of its listed origins). */
export const seriesFor = (country, origin) =>
  country ? country.entries.filter(e => !e.origins || (origin != null && e.origins.has(origin))).map(e => e.series) : [];

/** The origin to show when none was picked: the first one, so a formed nation isn't shown bare. */
export const defaultOrigin = country => country?.origins[0] ?? null;

export const countryName = t => Loc.plain(Loc.raw(t) || t);
export const missionTitle = m => Loc.plain(Loc.raw(m.name + '_title') || Describe.humanize(m.name));
export const missionTitleHTML = m => Loc.format(Loc.raw(m.name + '_title') || Describe.humanize(m.name));

// ---------- the mission graph ----------
export function ancestors(name, acc = new Set()) {
  const m = Data.missionIndex.get(name);
  if (!m) return acc;
  for (const r of m.required) if (!acc.has(r)) { acc.add(r); ancestors(r, acc); }
  return acc;
}
export function dependents(name) {
  const out = [];
  for (const m of Data.missionIndex.values()) if (m.required.includes(name)) out.push(m);
  return out;
}
export function descendants(name, acc = new Set()) {
  for (const m of dependents(name)) if (!acc.has(m.name)) { acc.add(m.name); descendants(m.name, acc); }
  return acc;
}

// ---------- describing missions (HTML) ----------
const descOpts = { showHidden: false, markScripted: false };
export function describeSection(block, mode, scope) {
  if (!Array.isArray(block) || !block.length) return '<div class="dim">None</div>';
  return Describe.describe(block, mode, { ...descOpts, scope }) || '<div class="dim">Nothing visible (only hidden script)</div>';
}
export function missionDesc(m) {
  const d = Loc.raw(m.name + '_desc');
  return d ? Loc.format(d, { icon: Describe.icon }) : '';
}

/** Tooltip for a mission. part: null (everything), 'trigger' or 'effect'. isShown(name): is it in the visible tree? */
export function missionTooltip(m, part, isShown) {
  let h = '';
  if (!part) {
    h += `<div class="tt-title">${missionTitleHTML(m)}</div>`;
    const d = missionDesc(m);
    if (d) h += `<div class="tt-desc">${d}</div>`;
    const ext = m.required.filter(r => !isShown(r));
    if (ext.length) h += `<div class="tt-sec">Also requires</div><div>${ext.map(r => `<span class="y">${Describe.missionTitle(r)}</span>`).join(', ')}</div>`;
  }
  if (!part || part === 'trigger') h += `<div class="tt-sec">Requirements</div>${describeSection(m.trigger, 'trigger', 'country')}`;
  if (!part || part === 'effect') h += `<div class="tt-sec">Rewards</div>${describeSection(m.effect, 'effect', 'country')}`;
  return h;
}
