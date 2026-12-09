// Localisation: loading English .yml files and turning EU4 formatted text into HTML.

export interface FormatOptions {
  /** HTML for a £name£ icon */
  icon?: (name: string) => string;
  /** Values for $name$ placeholders that aren't localisation keys */
  vars?: Record<string, unknown>;
  /** internal recursion guard */
  depth?: number;
}

export const Loc = (() => {
  const map = new Map<string, string>();       // key -> text
  const lower = new Map<string, string>();     // lowercase key -> key (for case-insensitive lookups)
  let colors: Record<string, string> = {
    Y: '#ffd24a',
    G: '#4fd14f',
    R: '#ff5252',
    B: '#6ea8ff',
    W: '#ffffff',
    T: '#e6dcc4',
    O: '#ff9f3a',
    l: '#b9b9b9',
    g: '#9a9a9a',
    b: '#202020',
    P: '#c88cff',
    M: '#ff80c0',
    J: '#ffb070',
    C: '#5fd7ff',
    K: '#d0a060',
    V: '#b07cff',
    E: '#4fd1c5',
    L: '#d4b483',
    S: '#ff7070',
    U: '#9ecbff',
    '0': '#ffffff'
  };

  function setColors(c: Record<string, string>) {
    colors = Object.assign({}, colors, c);
  }

  // priority: lower number = stronger. Only set if not already set by a stronger source.
  const prio = new Map<string, number>();
  function addFile(text: string, priority: number) {
    let i = 0;
    const n = text.length;
    let first = true;
    while (i < n) {
      let j = text.indexOf('\n', i);
      if (j < 0) {
        j = n;
      }
      let line = text.slice(i, j);
      i = j + 1;
      if (first) {
        first = false;
        if (line.charCodeAt(0) === 0xfeff) {
          line = line.slice(1);
        }
      }
      const c = line.indexOf(':');
      if (c <= 0) {
        continue;
      }
      const key = line.slice(0, c).trim();
      if (!key || key[0] === '#' || key.startsWith('l_')) {
        continue;
      }
      const q1 = line.indexOf('"', c);
      if (q1 < 0) {
        continue;
      }
      const q2 = line.lastIndexOf('"');
      if (q2 <= q1) {
        continue;
      }
      const val = line.slice(q1 + 1, q2);
      const p = prio.get(key);
      if (p !== undefined && p <= priority) {
        continue;
      }
      map.set(key, val);
      prio.set(key, priority);
      lower.set(key.toLowerCase(), key);
    }
  }

  // Keys come straight from script, so anything is accepted (a block just isn't found)
  function has(key: unknown) {
    return typeof key === 'string' && map.has(key);
  }

  function raw(key: unknown) {
    if (key == null) {
      return undefined;
    }
    if (typeof key === 'string' && map.has(key)) {
      return map.get(key);
    }
    const k = lower.get(String(key).toLowerCase());
    return k !== undefined ? map.get(k) : undefined;
  }

  const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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

  function dynText(expr: string) {
    const k = expr.trim().toLowerCase();
    if (DYN[k]) {
      return DYN[k];
    }
    // mission/decision tooltips are read in our country's scope, so This.X reads like Root.X
    if (k.startsWith('this.') && k !== 'this.getname' && DYN['root.' + k.slice(5)]) {
      return DYN['root.' + k.slice(5)];
    }
    // estate names ("[Country.GetNobilityName] Influence"): the game shows the estate's own name, "Nobility Influence"
    const estate = /^(?:root|this|country|owner|from)\.get(nobility|burghers|clergy|mages|jains|vaishyas|rajputs|brahmins|marathas|dhimmi|tribes|adventurers|eunuchs|cossacks|artificers|parliament|uppercastes)(?:orfallback)?name$/.exec(k);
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
  const ruler = (t: string) => t
    .replace(/\[(\w+)\.Monarch\.GetTitle\](\s*)\[\1\.Monarch\.GetName\]/gi, '$2[$1.Monarch.GetName]')
    .replace(/\b[Tt]he (\[(?:Root|This)\.Monarch\.GetTitle\])/g, '$1');

  // Convert EU4-formatted text to HTML.
  // opts.icon(name) -> html for £name£ icons; opts.depth internal recursion guard
  function format(text: unknown, opts: FormatOptions = {}) {
    if (text == null) {
      return '';
    }
    const depth = opts.depth || 0;
    // "(Currently: [live value])" can't be known without a save: leave it out
    const s = ruler(String(text)).replace(/\s*\((?:currently|current)\s*:?[^()[]*\[[^\]]+\][^()]*\)/gi, '');
    let out = '';
    let open = 0;
    let i = 0;
    const n = s.length;
    while (i < n) {
      const ch = s[i];
      if (ch === '§') {
        const code = s[i + 1];
        i += 2;
        if (code === '!') {
          if (open > 0) {
            out += '</span>';
            open--;
          }
          continue;
        }
        const col = colors[code];
        if (col) {
          out += `<span style="color:${col}">`;
          open++;
        }
        continue;
      }
      if (ch === '\\' && s[i + 1] === 'n') {
        out += '<br>';
        i += 2;
        continue;
      }
      if (ch === '\n') {
        out += '<br>';
        i++;
        continue;
      }
      if (ch === '$') {
        const j = s.indexOf('$', i + 1);
        if (j > i + 1 && j - i < 80) {
          const inner = s.slice(i + 1, j);
          const [key, fmt] = inner.split('|');
          i = j + 1;
          const rep = depth < 6 ? raw(key) : undefined;
          let html = rep !== undefined ? format(rep, { ...opts, depth: depth + 1 })
            : (opts.vars && opts.vars[key] !== undefined ? esc(opts.vars[key]) : `<span class="var">${esc(key)}</span>`);
          const colMatch = fmt && fmt.match(/[A-Za-z]/);
          if (colMatch && colors[colMatch[0]]) {
            html = `<span style="color:${colors[colMatch[0]]}">${html}</span>`;
          }
          out += html;
          continue;
        }
      }
      if (ch === '[') {
        const j = s.indexOf(']', i + 1);
        if (j > i && j - i < 120) {
          const expr = s.slice(i + 1, j);
          i = j + 1;
          out += `<span class="dyn" title="[${esc(expr)}]">${esc(dynText(expr))}</span>`;
          continue;
        }
      }
      if (ch === '£' || ch === '¤') {
        const j = s.indexOf(ch, i + 1);
        if (j > i && j - i < 60) {
          const name = s.slice(i + 1, j);
          i = j + 1;
          out += opts.icon ? opts.icon(name) : `<span class="ticon">${esc(name)}</span>`;
          continue;
        }
      }
      out += esc(ch);
      i++;
    }
    while (open-- > 0) {
      out += '</span>';
    }
    return out;
  }

  // Plain-text version (for search / names)
  function plain(text: unknown): string {
    if (text == null) {
      return '';
    }
    return ruler(String(text))
      .replace(/§[^!]?|§!/g, '')
      .replace(/\$([^$|]+)(\|[^$]*)?\$/g, (m, k: string) => { const r = raw(k); return r !== undefined ? plain(r) : k; })
      .replace(/\[([^\]]+)\]/g, (m, e: string) => dynText(e))
      .replace(/[£¤][^£¤]*[£¤]/g, '')
      .replace(/\\n/g, ' ');
  }

  function clear() {
    map.clear();
    lower.clear();
    prio.clear();
  }

  return {
    addFile,
    has,
    raw,
    format,
    plain,
    esc,
    setColors,
    clear,
    get size() {
      return map.size;
    },
  };
})();
