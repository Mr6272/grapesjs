import type { AssetRecord, ProjectRecord } from './types';

const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_ASSETS = 'assets';

/**
 * Minimal promise wrapper over IndexedDB. No third-party dependency: two object stores,
 * keyPath on the record id, and the small set of CRUD calls the manager needs.
 */
export class ProjectDb {
  private db: IDBDatabase | null = null;

  constructor(private dbName: string) {}

  private open(): Promise<IDBDatabase> {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          const store = db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt');
        }
      };
      req.onsuccess = () => {
        this.db = req.result;
        resolve(this.db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  private async tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = fn(transaction.objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // ---- projects -------------------------------------------------------------------------------

  putProject(record: ProjectRecord): Promise<IDBValidKey> {
    return this.tx(STORE_PROJECTS, 'readwrite', (s) => s.put(record));
  }

  getProject(id: string): Promise<ProjectRecord | undefined> {
    return this.tx(STORE_PROJECTS, 'readonly', (s) => s.get(id) as IDBRequest<ProjectRecord | undefined>);
  }

  deleteProject(id: string): Promise<undefined> {
    return this.tx(STORE_PROJECTS, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>);
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const all = await this.tx(STORE_PROJECTS, 'readonly', (s) => s.getAll() as IDBRequest<ProjectRecord[]>);
    return [...all].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // ---- assets ---------------------------------------------------------------------------------

  putAsset(record: AssetRecord): Promise<IDBValidKey> {
    return this.tx(STORE_ASSETS, 'readwrite', (s) => s.put(record));
  }

  async listAssets(): Promise<AssetRecord[]> {
    const all = await this.tx(STORE_ASSETS, 'readonly', (s) => s.getAll() as IDBRequest<AssetRecord[]>);
    return [...all].sort((a, b) => b.createdAt - a.createdAt);
  }

  deleteAsset(id: string): Promise<undefined> {
    return this.tx(STORE_ASSETS, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>);
  }

  close() {
    this.db?.close();
    this.db = null;
  }
}
