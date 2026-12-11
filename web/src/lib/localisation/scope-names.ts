// Readable names for [Root.X]-style dynamic text commands.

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
  'root.getmagesname': 'Mages', // Anbennar: the country's mage estate ("Mages", "Magisterium"…)
};

export function dynText(expr: string) {
  const key = expr.trim().toLowerCase();
  if (DYN[key]) {
    return DYN[key];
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
