import { canWriteRevision, validateInspection, type DemoScope, type Inspection } from "./clean-room-demo";
import { imageSize } from "./clean-room-demo-photo";

const databaseName = "thaicon-clean-room-demo";
const table = "inspections";

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void, fail: (error: Error) => void) => void) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(table, mode);
      let result: T;
      let failure: Error | undefined;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("ยกเลิกการบันทึก"));
      const fail = (error: Error) => { failure = error; transaction.abort(); };
      try {
        run(transaction.objectStore(table), value => { result = value; }, fail);
      } catch {
        fail(new Error("เปิดข้อมูลการตรวจไม่ได้"));
      }
    });
  } finally {
    database.close();
  }
}

async function validPhotos(record: Inspection) {
  try {
    for (const { blob } of record.photos) {
      if (blob.type !== "image/jpeg") return false;
      imageSize(new Uint8Array(await blob.arrayBuffer()), blob.type);
    }
    return true;
  } catch {
    return false;
  }
}

export function createInspectionStore(scope: DemoScope) {
  const prefix = JSON.stringify([scope.siteId, scope.assetId, scope.roomKey, scope.technicianId]) + ":";
  const range = IDBKeyRange.bound(prefix, prefix + "\uffff");
  const valid = (row: Inspection) => !validateInspection(row, scope, row?.status === "confirmed").some(Boolean);
  return {
    async saveInspection(record: Inspection) {
      const candidate = structuredClone(record);
      if (!valid(candidate) || !await validPhotos(candidate)) throw new Error("ข้อมูลใบตรวจหรือรูปไม่ถูกต้อง");
      return transact<Inspection>("readwrite", (store, done, fail) => {
        const key = prefix + candidate.id;
        const request = store.get(key);
        request.onsuccess = () => {
          const existing = request.result as Inspection | undefined;
          if ((existing && (!valid(existing) || existing.id !== candidate.id)) || !canWriteRevision(existing, candidate.revision)) {
            fail(new Error("ใบตรวจถูกบันทึกจากแท็บอื่นหรือยืนยันแล้ว กรุณาเปิดรายการล่าสุด"));
            return;
          }
          const saved = { ...candidate, revision: candidate.revision + 1 };
          store.put(saved, key);
          done(saved);
        };
      });
    },
    async listInspections() {
      const rows = await transact<Inspection[]>("readonly", (store, done) => {
        const request = store.openCursor(range);
        const found: Inspection[] = [];
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) { done(found); return; }
          const row = cursor.value as Inspection;
          if (valid(row) && cursor.key === prefix + row.id) found.push(row);
          cursor.continue();
        };
      });
      const checks = await Promise.all(rows.map(validPhotos));
      return rows.filter((_, index) => checks[index]).sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    },
    clearInspections() {
      return transact<void>("readwrite", (store, done) => { store.delete(range); done(undefined); });
    },
  };
}
