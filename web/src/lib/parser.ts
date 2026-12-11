// Clausewitz (Paradox script) parser.
// A node is { key, op, value, start, end, quoted }:
//   key        - key (string) or for bare list items the item itself
//   op         - '=', '<', '>', '<=', '>=', '!=', '?=' or null for bare items
//   value      - string value, an array of child nodes (block), or null for bare items
//   start, end - source offsets of the block body (only for blocks), used to re-read raw text
//   quoted     - whether the value (or bare item) was written in quotes

export type Op = '=' | '<' | '>' | '<=' | '>=' | '!=' | '?=';
/** A block's children, in order */
export type Block = PNode[];
/** What can follow `key =`: a word / quoted string, or a { block } */
export type Value = string | Block;
/** `key = value` (start/end only for blocks) */
export interface KeyNode { key: string; op: Op; value: Value; start?: number; end?: number; quoted?: boolean }
/** A bare item in a list, like the `a b c` in `x = { a b c }` */
export interface BareNode { key: string; op: null; value: null; quoted: boolean; start?: undefined; end?: undefined }
export type PNode = KeyNode | BareNode;
/** Anything that might be a block: a string (or nothing) just has no children */
export type MaybeBlock = Value | null | undefined;

type Token =
  | { type: '{'; pos: number }
  | { type: '}'; pos: number }
  | { type: 's'; value: string; quoted?: boolean; pos: number }
  | { type: 'op'; value: Op; pos: number };

export const PDX = (() => {
  const OPS = ['<=', '>=', '!=', '?=', '==', '=', '<', '>'] as const;

  function tokenize(text: string) {
    const toks: Token[] = [];
    const length = text.length;
    let i = 0;
    while (i < length) {
      const charCode = text.charCodeAt(i);
      // whitespace
      if (charCode <= 32 || charCode === 0xfeff) {
        i++;
        continue;
      }
      // comment
      if (charCode === 35 /* # */) {
        while (i < length && text.charCodeAt(i) !== 10) {
          i++;
        }
        continue;
      }
      if (charCode === 123 /* { */ || charCode === 125 /* } */) {
        toks.push(charCode === 123 ? { type: '{', pos: i } : { type: '}', pos: i });
        i++;
        continue;
      }
      if (charCode === 34 /* " */) {
        let j = i + 1;
        let quoted = '';
        while (j < length) {
          const cj = text.charCodeAt(j);
          if (cj === 92 && j + 1 < length && text.charCodeAt(j + 1) === 34) {
            quoted += '"';
            j += 2;
            continue;
          }
          if (cj === 34) {
            break;
          }
          quoted += text[j];
          j++;
        }
        toks.push({ type: 's', value: quoted, quoted: true, pos: i });
        i = j + 1;
        continue;
      }
      if (charCode === 61 || charCode === 60 || charCode === 62 || charCode === 33 || charCode === 63) {
        let op: (typeof OPS)[number] | null = null;
        for (const operator of OPS) {
          if (text.startsWith(operator, i)) {
            op = operator;
            break;
          }
        }
        if (op) {
          toks.push({ type: 'op', value: op === '==' ? '=' : op, pos: i });
          i += op.length;
          continue;
        }
      }
      // bare word
      let j = i;
      while (j < length) {
        const cj = text.charCodeAt(j);
        if (cj <= 32 || cj === 123 || cj === 125 || cj === 61 || cj === 60 || cj === 62 || cj === 35 || cj === 34) {
          break;
        }
        if ((cj === 33 || cj === 63) && text.charCodeAt(j + 1) === 61) {
          break;
        }
        j++;
      }
      if (j === i) {
        j = i + 1;
      }
      toks.push({ type: 's', value: text.slice(i, j), pos: i });
      i = j;
    }
    return toks;
  }

  function parse(text: string) {
    const toks = tokenize(text);
    let pos = 0;

    function parseBlock(depth: number) {
      const out: Block = [];
      while (pos < toks.length) {
        const tk = toks[pos];
        if (tk.type === '}') {
          if (depth > 0) {
            pos++;
            return out;
          }
          pos++; // stray closing brace at top level: ignore
          continue;
        }
        if (tk.type === '{') {
          // anonymous block (e.g. list of blocks)
          pos++;
          const start = tk.pos + 1;
          const value = parseBlock(depth + 1);
          out.push({ key: '', op: '=', value: value, start: start, end: prevEnd() });
          continue;
        }
        // stray operator
        if (tk.type === 'op') {
          pos++;
          continue;
        }
        // string token
        const nx = toks[pos + 1];
        if (nx && nx.type === 'op') {
          const key = tk.value;
          const op = nx.value;
          pos += 2;
          const vt = toks[pos];
          if (!vt) {
            out.push({ key: key, op, value: '' });
            break;
          }
          if (vt.type === '{') {
            pos++;
            const start = vt.pos + 1;
            const value = parseBlock(depth + 1);
            out.push({ key: key, op, value: value, start: start, end: prevEnd() });
          } else if (vt.type === 's') {
            pos++;
            // handle "key = rgb { 1 2 3 }" / "hsv { }"
            const after = toks[pos];
            if (after && after.type === '{' && !vt.quoted && /^(rgb|hsv|hsv360)$/i.test(vt.value)) {
              pos++;
              const value = parseBlock(depth + 1);
              out.push({ key: key, op, value: value });
            } else {
              out.push({ key: key, op, value: vt.value, quoted: !!vt.quoted });
            }
          } else {
            // key = } -> empty value
            out.push({ key: key, op, value: '' });
          }
        } else {
          out.push({ key: tk.value, op: null, value: null, quoted: !!tk.quoted });
          pos++;
        }
      }
      return out;
    }

    function prevEnd() {
      const token = toks[pos - 1];
      return token ? token.pos : text.length;
    }

    return parseBlock(0);
  }

  // ---- helpers for working with parsed nodes ----
  function get(block: MaybeBlock, key: string) {
    if (!Array.isArray(block)) {
      return undefined;
    }
    for (const node of block) {
      if (node.key === key && node.op) {
        return node.value;
      }
    }
    return undefined;
  }

  function getAll(block: MaybeBlock, key: string) {
    if (!Array.isArray(block)) {
      return [];
    }
    return block.filter((node): node is KeyNode => node.key === key && !!node.op).map(node => node.value);
  }

  function getNode(block: MaybeBlock, key: string) {
    if (!Array.isArray(block)) {
      return undefined;
    }
    for (const node of block) {
      if (node.key === key && node.op) {
        return node;
      }
    }
    return undefined;
  }

  function bareValues(block: MaybeBlock) {
    if (!Array.isArray(block)) {
      return [];
    }
    return block.filter(node => node.op === null).map(node => node.key);
  }

  // Decode bytes as UTF-8, falling back to Windows-1252 (EU4 script files are often ANSI)
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const cp1252 = new TextDecoder('windows-1252');
  function decode(bytes: Uint8Array) {
    try { return utf8.decode(bytes); } catch (error) { return cp1252.decode(bytes); }
  }

  return { tokenize, parse, get, getAll, getNode, bareValues, decode };
})();
