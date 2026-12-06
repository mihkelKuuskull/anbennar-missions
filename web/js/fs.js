// Folder access backends. All paths are relative to the picked folder and use '/'.
//  - HandleFS: File System Access API (Chrome/Edge), can be remembered between visits
//  - FileListFS: <input webkitdirectory> fallback (Firefox etc.)
//  - HttpFS: a local dev server exposing /__list?dir=... (used for testing)
'use strict';

class HandleFS {
  constructor(handle) { this.handle = handle; this.name = handle.name; this.cache = new Map(); }
  async _dir(path) {
    let h = this.handle;
    if (!path) return h;
    this.dirCache = this.dirCache || new Map();
    const ck = path.toLowerCase();
    if (this.dirCache.has(ck)) return this.dirCache.get(ck);
    for (const part of path.split('/').filter(Boolean)) {
      let found = null;
      try { found = await h.getDirectoryHandle(part); }
      catch (e) {
        for await (const [n, en] of h.entries()) {
          if (en.kind === 'directory' && n.toLowerCase() === part.toLowerCase()) { found = en; break; }
        }
      }
      if (!found) { this.dirCache.set(ck, null); return null; }
      h = found;
    }
    this.dirCache.set(ck, h);
    return h;
  }
  async list(dir, recursive = true) {
    const key = dir + '|' + recursive;
    if (this.cache.has(key)) return this.cache.get(key);
    const out = [];
    const start = await this._dir(dir);
    if (start) {
      const walk = async (h, prefix) => {
        const subs = [];
        for await (const [n, e] of h.entries()) {
          if (e.kind === 'file') out.push(prefix + n);
          else if (recursive) subs.push(walk(e, prefix + n + '/'));
        }
        await Promise.all(subs);
      };
      await walk(start, dir ? dir.replace(/\/?$/, '/') : '');
    }
    this.cache.set(key, out);
    return out;
  }
  async _file(path) {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop();
    const d = await this._dir(parts.join('/'));
    if (!d) return null;
    try { return await (await d.getFileHandle(name)).getFile(); }
    catch (e) {
      for await (const [n, en] of d.entries()) {
        if (en.kind === 'file' && n.toLowerCase() === name.toLowerCase()) return en.getFile();
      }
      return null;
    }
  }
  async readBytes(path) { const f = await this._file(path); return f ? f.arrayBuffer() : null; }
  async exists(path) { return !!(await this._file(path)); }
}

class FileListFS {
  constructor(files) {
    this.files = new Map();
    let root = '';
    for (const f of files) {
      const rel = f.webkitRelativePath || f.name;
      if (!root) root = rel.split('/')[0];
      this.files.set(rel.slice(root.length + 1).toLowerCase(), { path: rel.slice(root.length + 1), file: f });
    }
    this.name = root;
  }
  async list(dir, recursive = true) {
    const pre = dir ? dir.toLowerCase().replace(/\/?$/, '/') : '';
    const out = [];
    for (const [k, v] of this.files) {
      if (!k.startsWith(pre)) continue;
      if (!recursive && k.slice(pre.length).includes('/')) continue;
      out.push(v.path);
    }
    return out;
  }
  async readBytes(path) { const e = this.files.get(path.toLowerCase()); return e ? e.file.arrayBuffer() : null; }
  async exists(path) { return this.files.has(path.toLowerCase()); }
}

class HttpFS {
  constructor(base, name) { this.base = base.replace(/\/?$/, '/'); this.name = name || base; this.cache = new Map(); }
  async list(dir, recursive = true) {
    const key = dir + '|' + recursive;
    if (this.cache.has(key)) return this.cache.get(key);
    const r = await fetch(this.base + '__list?dir=' + encodeURIComponent(dir || '') + '&recursive=' + (recursive ? 1 : 0));
    const out = r.ok ? await r.json() : [];
    this.cache.set(key, out);
    return out;
  }
  async readBytes(path) {
    const r = await fetch(this.base + path.split('/').map(encodeURIComponent).join('/'));
    return r.ok ? r.arrayBuffer() : null;
  }
  async exists(path) { return (await this.readBytes(path)) !== null; }
}

// Desktop app: the Rust side lists and reads files (no browser folder restrictions)
class TauriFS {
  constructor(root) {
    this.root = root;
    this.name = root.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    this.cache = new Map();
  }
  static invoke(cmd, args) { return window.__TAURI__.core.invoke(cmd, args); }
  async list(dir, recursive = true) {
    const key = dir + '|' + recursive;
    if (!this.cache.has(key)) this.cache.set(key, TauriFS.invoke('list_files', { root: this.root, dir: dir || '', recursive }).catch(() => []));
    return this.cache.get(key);
  }
  async readBytes(path) {
    try {
      const r = await TauriFS.invoke('read_file', { root: this.root, path });
      if (r instanceof ArrayBuffer) return r;
      if (ArrayBuffer.isView(r)) return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength);
      return new Uint8Array(r).buffer;
    } catch (e) { return null; }
  }
  async exists(path) { return (await this.readBytes(path)) !== null; }
}

// Remember folder handles between visits (IndexedDB can store FileSystemDirectoryHandle)
const HandleStore = (() => {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('eu4-mission-viewer', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('handles');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function set(key, val) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(val, key);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  }
  async function get(key) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction('handles', 'readonly');
      const r = tx.objectStore('handles').get(key);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  return { set, get };
})();
