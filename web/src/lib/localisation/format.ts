// Turning EU4 formatted text (§ $ £ ¤ [ markup) into HTML or plain text.

import { colors } from './colors';
import { dynText, ruler } from './scope-names';
import { raw } from './store';

export interface FormatOptions {
  /** HTML for a £name£ icon */
  icon?: (name: string) => string;
  /** Values for $name$ placeholders that aren't localisation keys */
  vars?: Record<string, unknown>;
  /** internal recursion guard */
  depth?: number;
}

export const escape = (text: unknown) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Convert EU4-formatted text to HTML.
// opts.icon(name) -> html for £name£ icons; opts.depth internal recursion guard
export function format(text: unknown, opts: FormatOptions = {}) {
  if (text == null) {
    return '';
  }
  const depth = opts.depth || 0;
  // "(Currently: [live value])" can't be known without a save: leave it out
  const cleaned = ruler(String(text)).replace(/\s*\((?:currently|current)\s*:?[^()[]*\[[^\]]+\][^()]*\)/gi, '');
  let out = '';
  let open = 0;
  let i = 0;
  const length = cleaned.length;
  while (i < length) {
    const ch = cleaned[i];
    if (ch === '§') {
      const code = cleaned[i + 1];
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
    if (ch === '\\' && cleaned[i + 1] === 'n') {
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
      const j = cleaned.indexOf('$', i + 1);
      if (j > i + 1 && j - i < 80) {
        const inner = cleaned.slice(i + 1, j);
        const [key, fmt] = inner.split('|');
        i = j + 1;
        const rep = depth < 6 ? raw(key) : undefined;
        let html = rep !== undefined ? format(rep, { ...opts, depth: depth + 1 })
          : (opts.vars && opts.vars[key] !== undefined ? escape(opts.vars[key]) : `<span class="var">${escape(key)}</span>`);
        const colMatch = fmt && fmt.match(/[A-Za-z]/);
        if (colMatch && colors[colMatch[0]]) {
          html = `<span style="color:${colors[colMatch[0]]}">${html}</span>`;
        }
        out += html;
        continue;
      }
    }
    if (ch === '[') {
      const j = cleaned.indexOf(']', i + 1);
      if (j > i && j - i < 120) {
        const expr = cleaned.slice(i + 1, j);
        i = j + 1;
        out += `<span class="dyn" title="[${escape(expr)}]">${escape(dynText(expr))}</span>`;
        continue;
      }
    }
    if (ch === '£' || ch === '¤') {
      const j = cleaned.indexOf(ch, i + 1);
      if (j > i && j - i < 60) {
        const name = cleaned.slice(i + 1, j);
        i = j + 1;
        out += opts.icon ? opts.icon(name) : `<span class="ticon">${escape(name)}</span>`;
        continue;
      }
    }
    out += escape(ch);
    i++;
  }
  while (open-- > 0) {
    out += '</span>';
  }
  return out;
}

// Plain-text version (for search / names)
export function plain(text: unknown): string {
  if (text == null) {
    return '';
  }
  return ruler(String(text))
    .replace(/§[^!]?|§!/g, '')
    .replace(/\$([^$|]+)(\|[^$]*)?\$/g, (match, key: string) => { const localised = raw(key); return localised !== undefined ? plain(localised) : key; })
    .replace(/\[([^\]]+)\]/g, (match, expr: string) => dynText(expr))
    .replace(/[£¤][^£¤]*[£¤]/g, '')
    .replace(/\\n/g, ' ');
}
