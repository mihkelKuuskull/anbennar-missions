// Loading English .yml localisation files and looking keys up.

const map = new Map<string, string>();       // key -> text
const lower = new Map<string, string>();     // lowercase key -> key (for case-insensitive lookups)

// priority: lower number = stronger. Only set if not already set by a stronger source.
const prio = new Map<string, number>();
export function addFile(text: string, priority: number) {
  let i = 0;
  const length = text.length;
  let first = true;
  while (i < length) {
    let j = text.indexOf('\n', i);
    if (j < 0) {
      j = length;
    }
    let line = text.slice(i, j);
    i = j + 1;
    if (first) {
      first = false;
      if (line.charCodeAt(0) === 0xfeff) {
        line = line.slice(1);
      }
    }
    const colon = line.indexOf(':');
    if (colon <= 0) {
      continue;
    }
    const key = line.slice(0, colon).trim();
    if (!key || key[0] === '#' || key.startsWith('l_')) {
      continue;
    }
    const q1 = line.indexOf('"', colon);
    if (q1 < 0) {
      continue;
    }
    const q2 = line.lastIndexOf('"');
    if (q2 <= q1) {
      continue;
    }
    const val = line.slice(q1 + 1, q2);
    const existingPrio = prio.get(key);
    if (existingPrio !== undefined && existingPrio <= priority) {
      continue;
    }
    map.set(key, val);
    prio.set(key, priority);
    lower.set(key.toLowerCase(), key);
  }
}

// Keys come straight from script, so anything is accepted (a block just isn't found)
export function has(key: unknown) {
  return typeof key === 'string' && map.has(key);
}

export function raw(key: unknown) {
  if (key == null) {
    return undefined;
  }
  if (typeof key === 'string' && map.has(key)) {
    return map.get(key);
  }
  const actualKey = lower.get(String(key).toLowerCase());
  return actualKey !== undefined ? map.get(actualKey) : undefined;
}

export function clear() {
  map.clear();
  lower.clear();
  prio.clear();
}

export function size() {
  return map.size;
}
