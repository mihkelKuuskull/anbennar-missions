// Folder access: the Rust side of the app (src-tauri/src/main.rs) lists and reads files.
// All paths are relative to the picked folder and use '/'.

declare global {
  interface Window {
    __TAURI__: { core: { invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> } };
  }
}

export class AppFS {
  readonly root: string;
  readonly name: string;
  private cache = new Map<string, Promise<string[]>>();

  constructor(root: string) {
    this.root = root;
    this.name = root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? root;
  }
  static invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> { return window.__TAURI__.core.invoke<T>(cmd, args); }
  /** Paths of the files under `dir` */
  async list(dir: string, recursive = true): Promise<string[]> {
    const key = dir + '|' + recursive;
    if (!this.cache.has(key)) {
      this.cache.set(key, AppFS.invoke<string[]>('list_files', { root: this.root, dir: dir || '', recursive }).catch(() => []));
    }
    return this.cache.get(key)!;
  }
  /** The file's bytes, or null if it can't be read */
  async readBytes(path: string): Promise<ArrayBuffer | null> {
    try {
      const r = await AppFS.invoke<ArrayBuffer | ArrayBufferView<ArrayBuffer> | number[]>('read_file', { root: this.root, path });
      if (r instanceof ArrayBuffer) {
        return r;
      }
      if (ArrayBuffer.isView(r)) {
        return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength);
      }
      return new Uint8Array(r).buffer;
    } catch (e) { return null; }
  }
  async exists(path: string): Promise<boolean> { return (await this.readBytes(path)) !== null; }
}
