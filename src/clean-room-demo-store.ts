import { canWriteRevision, validateInspection, type DemoScope, type Inspection } from "./clean-room-demo";
import { imageSize } from "./clean-room-demo-photo";

const databaseName = "thaicon-clean-room-demo";
const table = "inspections";
const photoTable = "inspection-photos";

export type InspectionSummary = Pick<Inspection, "id" | "status" | "measuredAt">;
type InspectionDetails = Omit<Inspection, "photos">;

export class InspectionConflict extends Error {}

function splitInspection({ photos, ...details }: Inspection) {
  return { details, photos };
}

async function transact<T>(
  mode: IDBTransactionMode,
  tables: string[],
  run: (transaction: IDBTransaction, done: (value: T) => void, fail: (error: Error) => void) => void,
) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2);
    let blocked = false;
    request.onupgradeneeded = event => {
      const photos = request.result.createObjectStore(photoTable);
      if (event.oldVersion === 0) {
        request.result.createObjectStore(table);
        return;
      }
      const migration = request.transaction!.objectStore(table).openCursor();
      migration.onsuccess = () => {
        const cursor = migration.result;
        if (!cursor) return;
        const record = cursor.value as Inspection | null;
        if (record && Array.isArray(record.photos)) {
          const { details, photos: attachments } = splitInspection(record);
          photos.put(attachments, cursor.primaryKey);
          cursor.update(details);
        }
        cursor.continue();
      };
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("กรุณาปิดแท็บ Demo เวอร์ชันเดิมแล้วเปิดใหม่"));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(tables, mode);
      let result: T;
      let failure: Error | undefined;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("ยกเลิกการบันทึก"));
      const fail = (error: Error) => { failure = error; transaction.abort(); };
      try {
        run(transaction, value => { result = value; }, fail);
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
  const validDetails = (row: InspectionDetails | undefined): row is InspectionDetails =>
    Boolean(row && valid({ ...row, photos: [] }));
  return {
    async saveInspection(record: Inspection) {
      const candidate = structuredClone(record);
      if (!valid(candidate) || !await validPhotos(candidate)) throw new Error("ข้อมูลใบตรวจหรือรูปไม่ถูกต้อง");
      return transact<Inspection>("readwrite", [table, photoTable], (transaction, done, fail) => {
        const store = transaction.objectStore(table);
        const key = prefix + candidate.id;
        const request = store.get(key);
        request.onsuccess = () => {
          const existing = request.result as InspectionDetails | undefined;
          if (existing && (!validDetails(existing) || existing.id !== candidate.id)) {
            fail(new Error("ข้อมูลใบตรวจที่บันทึกไว้ไม่ถูกต้อง"));
            return;
          }
          if (!canWriteRevision(existing, candidate.revision)) {
            fail(new InspectionConflict(existing
              ? "ใบตรวจถูกบันทึกจากแท็บอื่นหรือยืนยันแล้ว"
              : "ใบตรวจถูกล้างจากอีกแท็บ ค่าที่กรอกยังอยู่"));
            return;
          }
          const saved = { ...candidate, revision: candidate.revision + 1 };
          const { details, photos } = splitInspection(saved);
          store.put(details, key);
          transaction.objectStore(photoTable).put(photos, key);
          done(saved);
        };
      });
    },
    listInspections() {
      return transact<InspectionSummary[]>("readonly", [table], (transaction, done) => {
        const request = transaction.objectStore(table).openCursor(range);
        const found: InspectionSummary[] = [];
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) { done(found.sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))); return; }
          const row = cursor.value as InspectionDetails;
          if (validDetails(row) && cursor.key === prefix + row.id) {
            const { id, status, measuredAt } = row;
            found.push({ id, status, measuredAt });
          }
          cursor.continue();
        };
      });
    },
    async getInspection(id: string) {
      const record = await transact<Inspection | undefined>("readonly", [table, photoTable], (transaction, done) => {
        const key = prefix + id;
        const details = transaction.objectStore(table).get(key);
        const photos = transaction.objectStore(photoTable).get(key);
        photos.onsuccess = () => {
          const row = details.result as InspectionDetails | undefined;
          done(row?.id === id ? { ...row, photos: photos.result } : undefined);
        };
      });
      if (!record) throw new Error("ไม่พบใบตรวจล่าสุด ค่าที่กรอกยังอยู่");
      if (!valid(record) || !await validPhotos(record)) throw new Error("เปิดใบตรวจไม่ได้ ข้อมูลหรือรูปที่บันทึกไว้ไม่ถูกต้อง");
      return record;
    },
    clearInspections() {
      return transact<void>("readwrite", [table, photoTable], (transaction, done) => {
        transaction.objectStore(table).delete(range);
        transaction.objectStore(photoTable).delete(range);
        done(undefined);
      });
    },
  };
}
