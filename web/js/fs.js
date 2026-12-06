// Folder access: the Rust side of the app (src-tauri/src/main.rs) lists and reads files.
// All paths are relative to the picked folder and use '/'.
'use strict';

class AppFS {
  constructor(root) {
    this.root = root;
    this.name = root.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    this.cache = new Map();
  }
  static invoke(cmd, args) { return window.__TAURI__.core.invoke(cmd, args); }
  async list(dir, recursive = true) {
    const key = dir + '|' + recursive;
    if (!this.cache.has(key)) this.cache.set(key, AppFS.invoke('list_files', { root: this.root, dir: dir || '', recursive }).catch(() => []));
    return this.cache.get(key);
  }
  async readBytes(path) {
    try {
      const r = await AppFS.invoke('read_file', { root: this.root, path });
      if (r instanceof ArrayBuffer) return r;
      if (ArrayBuffer.isView(r)) return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength);
      return new Uint8Array(r).buffer;
    } catch (e) { return null; }
  }
  async exists(path) { return (await this.readBytes(path)) !== null; }
}
