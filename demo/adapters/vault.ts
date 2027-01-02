import type { Checkpoint } from "../../src/recovery";
// Only the synthetic host reads snapshot bodies. Never return them through a UI port.
export type Archive = Checkpoint & { payload: string; digest: string };
export interface Vault {
  add(item: Archive): Promise<void>;
  get(id: string): Promise<Archive | undefined>;
  list(church: string): Promise<Checkpoint[]>;
}
export function memoryVault(records = new Map<string, Archive>()): Vault {
  return {
    async add(item) {
      if (records.has(item.id)) throw Error("백업 ID 중복");
      records.set(item.id, structuredClone(item));
    },
    async get(id) {
      return structuredClone(records.get(id));
    },
    async list(church) {
      return Array.from(records.values())
        .filter((x) => x.church === church)
        .map(({ payload: _, digest: __, ...meta }) => meta);
    },
  };
}
export function browserVault(): Vault {
  function tx<T>(
    mode: IDBTransactionMode,
    op: (db: IDBTransaction) => IDBRequest<T>,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("hm-synthetic-recovery-v1", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("copies", { keyPath: "id" });
        request.result
          .createObjectStore("index", { keyPath: "id" })
          .createIndex("church", "church");
      };
      request.onerror = () => reject(Error("합성 백업 저장소 오류"));
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(["copies", "index"], mode);
        transaction.onabort = () => reject(Error("백업 저장 실패"));
        const result = op(transaction);
        transaction.oncomplete = () => resolve(result.result);
        db.close();
      };
    });
  }
  return {
    async add(item) {
      const { payload: _, digest: __, ...meta } = item;
      await tx("readwrite", (t) => {
        t.objectStore("index").add(meta);
        return t.objectStore("copies").add(item);
      });
    },
    get: (id) => tx("readonly", (t) => t.objectStore("copies").get(id)),
    list: (church) =>
      tx("readonly", (t) =>
        t.objectStore("index").index("church").getAll(church),
      ),
  };
}
