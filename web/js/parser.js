// Clausewitz (Paradox script) parser.
// A node is { k, op, v, s, e }:
//   k  - key (string) or for bare list items the item itself
//   op - '=', '<', '>', '<=', '>=', '!=', '?=' or null for bare items
//   v  - string value, an array of child nodes (block), or null for bare items
//   s,e - source offsets of the block body (only for blocks), used to re-read raw text
'use strict';

const PDX = (() => {
  const OPS = ['<=', '>=', '!=', '?=', '==', '=', '<', '>'];

  function tokenize(text) {
    const toks = [];
    const n = text.length;
    let i = 0;
    while (i < n) {
      const c = text.charCodeAt(i);
      // whitespace
      if (c <= 32 || c === 0xfeff) { i++; continue; }
      // comment
      if (c === 35 /* # */) {
        while (i < n && text.charCodeAt(i) !== 10) i++;
        continue;
      }
      if (c === 123 /* { */ || c === 125 /* } */) {
        toks.push({ t: c === 123 ? '{' : '}', p: i });
        i++;
        continue;
      }
      if (c === 34 /* " */) {
        let j = i + 1;
        let s = '';
        while (j < n) {
          const cj = text.charCodeAt(j);
          if (cj === 92 && j + 1 < n && text.charCodeAt(j + 1) === 34) { s += '"'; j += 2; continue; }
          if (cj === 34) break;
          s += text[j];
          j++;
        }
        toks.push({ t: 's', v: s, q: true, p: i });
        i = j + 1;
        continue;
      }
      if (c === 61 || c === 60 || c === 62 || c === 33 || c === 63) {
        let op = null;
        for (const o of OPS) {
          if (text.startsWith(o, i)) { op = o; break; }
        }
        if (op) {
          toks.push({ t: 'op', v: op === '==' ? '=' : op, p: i });
          i += op.length;
          continue;
        }
      }
      // bare word
      let j = i;
      while (j < n) {
        const cj = text.charCodeAt(j);
        if (cj <= 32 || cj === 123 || cj === 125 || cj === 61 || cj === 60 || cj === 62 || cj === 35 || cj === 34) break;
        if ((cj === 33 || cj === 63) && text.charCodeAt(j + 1) === 61) break;
        j++;
      }
      if (j === i) j = i + 1;
      toks.push({ t: 's', v: text.slice(i, j), p: i });
      i = j;
    }
    return toks;
  }

  function parse(text) {
    const toks = tokenize(text);
    let pos = 0;

    function parseBlock(depth) {
      const out = [];
      while (pos < toks.length) {
        const tk = toks[pos];
        if (tk.t === '}') {
          if (depth > 0) { pos++; return out; }
          pos++; // stray closing brace at top level: ignore
          continue;
        }
        if (tk.t === '{') {
          // anonymous block (e.g. list of blocks)
          pos++;
          const start = tk.p + 1;
          const v = parseBlock(depth + 1);
          out.push({ k: '', op: '=', v, s: start, e: prevEnd() });
          continue;
        }
        if (tk.t === 'op') { pos++; continue; } // stray operator
        // string token
        const nx = toks[pos + 1];
        if (nx && nx.t === 'op') {
          const key = tk.v;
          const op = nx.v;
          pos += 2;
          const vt = toks[pos];
          if (!vt) { out.push({ k: key, op, v: '' }); break; }
          if (vt.t === '{') {
            pos++;
            const start = vt.p + 1;
            const v = parseBlock(depth + 1);
            out.push({ k: key, op, v, s: start, e: prevEnd() });
          } else if (vt.t === 's') {
            pos++;
            // handle "key = rgb { 1 2 3 }" / "hsv { }"
            const after = toks[pos];
            if (after && after.t === '{' && !vt.q && /^(rgb|hsv|hsv360)$/i.test(vt.v)) {
              pos++;
              const v = parseBlock(depth + 1);
              out.push({ k: key, op, v });
            } else {
              out.push({ k: key, op, v: vt.v, q: !!vt.q });
            }
          } else {
            // key = } -> empty value
            out.push({ k: key, op, v: '' });
          }
        } else {
          out.push({ k: tk.v, op: null, v: null, q: !!tk.q });
          pos++;
        }
      }
      return out;
    }

    function prevEnd() {
      const t = toks[pos - 1];
      return t ? t.p : text.length;
    }

    return parseBlock(0);
  }

  // ---- helpers for working with parsed nodes ----
  function get(block, key) {
    if (!Array.isArray(block)) return undefined;
    for (const n of block) if (n.k === key && n.op) return n.v;
    return undefined;
  }
  function getAll(block, key) {
    if (!Array.isArray(block)) return [];
    return block.filter(n => n.k === key && n.op).map(n => n.v);
  }
  function getNode(block, key) {
    if (!Array.isArray(block)) return undefined;
    for (const n of block) if (n.k === key && n.op) return n;
    return undefined;
  }
  function bareValues(block) {
    if (!Array.isArray(block)) return [];
    return block.filter(n => n.op === null).map(n => n.k);
  }

  // Decode bytes as UTF-8, falling back to Windows-1252 (EU4 script files are often ANSI)
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const cp1252 = new TextDecoder('windows-1252');
  function decode(bytes) {
    try { return utf8.decode(bytes); } catch (e) { return cp1252.decode(bytes); }
  }

  return { tokenize, parse, get, getAll, getNode, bareValues, decode };
})();
