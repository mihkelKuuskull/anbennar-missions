// Readable names for [Root.X]-style dynamic text commands.

import { raw } from './store';

// Friendly names for common dynamic text commands in [ ] brackets
const DYN: Record<string, string> = {
  'root.getname': 'our country',
  'root.getadjective': 'our',
  'root.getusableadjective': 'our',
  'root.capital.getname': 'our capital',
  'root.monarch.getname': 'our ruler',
  'root.monarch.gettitle': 'our ruler',
  'root.getrulertitle': 'Ruler',
  'root.heir.getname': 'our heir',
  'root.gettitle': 'our country',
  'root.religion.getname': 'our religion',
  'root.culture.getname': 'our culture',
  'root.owner.getname': 'the owner',
  'this.getname': 'this',
  'prev.getname': 'the previous scope',
  'from.getname': 'the other country',
  'getname': 'this',
  'root.monarch.getherhis': 'their',
  'root.monarch.getsheheheshe': 'they',
  'root.monarch.getherhim': 'them',
  'root.monarch.getshehe': 'our ruler', // "If [..GetSheHe] already has…": "they" would need "have"
  'root.monarch.gethisher': 'their',
  'root.monarch.gethimher': 'them',
  'root.getmagesname': 'Mages', // Anbennar: the country's mage estate ("Mages", "Magisterium"…)
};

// the country whose missions are shown: the game names it for [Root.GetName] in its missions' text
let rootTag: string | null = null;
export function setRootTag(tag: string | null) {
  rootTag = tag;
}

// customizable_localization: [Root.fashion_made] picks one of several texts by its triggers
const definedTexts = new Map<string, string>();   // defined_text name -> the localisation key we show
export function setDefinedText(name: string, key: string) {
  definedTexts.set(name, key);
}
export function clearDefinedTexts() {
  definedTexts.clear();
}
/** The localisation text for a [Scope.name] whose name is a defined_text, or undefined */
export function definedText(expr: string) {
  const name = expr.trim().split('.').pop() ?? '';
  const key = definedTexts.get(name);
  return key === undefined ? undefined : raw(key);
}

/** A country's name or adjective by its tag, without colour codes */
function tagText(tag: string, what: string) {
  const text = raw(tag + (what.toLowerCase() === 'name' ? '' : '_ADJ'));
  return text ? text.replace(/§.?/g, '') : undefined;
}

/** The text for a dynamic command the viewer knows by name, or undefined */
export function knownDynText(expr: string) {
  const key = expr.trim().toLowerCase();
  const rootName = rootTag ? /^(?:root|this)\.get(name|adjective|usableadjective)$/.exec(key) : null;
  const rootText = rootName && rootTag && tagText(rootTag, rootName[1] === 'name' ? 'name' : 'adjective');
  if (rootText) {
    return rootText;
  }
  if (DYN[key]) {
    return DYN[key];
  }
  // a variable's current value ("[4000.LAKE_x_completed_var.GetValue] Federation members…") needs a save: N
  if (/\.getvalue$/.test(key)) {
    return 'N';
  }
  // a country by its tag: "[Z97.GetName]" -> "Ravelian State", "[Z97.GetAdjective]" -> "Ravelian"
  const tagged = /^([A-Z][A-Z0-9]{2})\.Get(Name|Adjective)$/.exec(expr.trim());
  const byTag = tagged && tagText(tagged[1], tagged[2]);
  if (byTag) {
    return byTag;
  }
  // mission/decision tooltips are read in our country's scope, so This.X reads like Root.X
  if (key.startsWith('this.') && key !== 'this.getname' && DYN['root.' + key.slice(5)]) {
    return DYN['root.' + key.slice(5)];
  }
  // estate names ("[Country.GetNobilityName] Influence"): the game shows the estate's own name, "Nobility Influence"
  const estate = /^(?:root|this|country|owner|from)\.get(nobility|burghers|clergy|mages|jains|vaishyas|rajputs|brahmins|marathas|dhimmi|tribes|adventurers|eunuchs|cossacks|artificers|parliament|uppercastes)(?:orfallback)?name$/.exec(key);
  if (estate) {
    return estate[1] === 'uppercastes' ? 'Upper Castes' : estate[1][0].toUpperCase() + estate[1].slice(1);
  }
  return undefined;
}

export function dynText(expr: string) {
  const known = knownDynText(expr);
  if (known !== undefined) {
    return known;
  }
  // Root.GetName style chains -> readable
  const parts = expr.split('.');
  const last = (parts.pop() ?? '').replace(/^Get/, '');
  const scope = parts.join(' ').replace(/Root/i, 'our').replace(/From/i, 'the other');
  return (scope ? scope + ' ' : '') + last.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

// "[Root.Monarch.GetTitle] [Root.Monarch.GetName]" and "The [Root.Monarch.GetTitle]" both just mean our ruler: say it once
export const ruler = (text: string) => text
  .replace(/\[(\w+)\.Monarch\.GetTitle\](\s*)\[\1\.Monarch\.GetName\]/gi, '$2[$1.Monarch.GetName]')
  .replace(/\b[Tt]he (\[(?:Root|This)\.Monarch\.GetTitle\])/g, '$1');
