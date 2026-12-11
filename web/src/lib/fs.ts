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

  static invoke<T = unknown>(cmd: string, args?: Record<string, unknown>) {
    return window.__TAURI__.core.invoke<T>(cmd, args);
  }

  async list(dir: string, recursive = true) {
    const key = dir + '|' + recursive;
    if (!this.cache.has(key)) {
      this.cache.set(key, AppFS.invoke<string[]>('list_files', { root: this.root, dir: dir || '', recursive }).catch(() => []));
    }
    return this.cache.get(key)!;
  }

  async readBytes(path: string) {
    try {
      const result = await AppFS.invoke<ArrayBuffer | ArrayBufferView<ArrayBuffer> | number[]>('read_file', { root: this.root, path });
      if (result instanceof ArrayBuffer) {
        return result;
      }
      if (ArrayBuffer.isView(result)) {
        return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength);
      }
      return new Uint8Array(result).buffer;
    } catch (error) { return null; }
  }

  async exists(path: string) {
    return (await this.readBytes(path)) !== null;
  }
}
