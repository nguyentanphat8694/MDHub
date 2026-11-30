import fs from 'node:fs/promises';
import path from 'node:path';

export interface BlobStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  deletePrefix(prefix: string): Promise<void>;
}

export class LocalBlobStorage implements BlobStorage {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(key: string): string {
    const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const target = path.resolve(this.rootDir, normalized);
    if (
      target !== this.rootDir &&
      !target.startsWith(this.rootDir + path.sep)
    ) {
      throw new Error(`Unsafe storage key: ${key}`);
    }
    return target;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const filePath = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, data);
  }

  async get(key: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(key);
    return fs.readFile(filePath);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const dirPath = this.resolveSafePath(prefix);
    await fs.rm(dirPath, { recursive: true, force: true });
  }
}
