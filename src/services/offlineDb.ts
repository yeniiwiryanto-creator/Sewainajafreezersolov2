import { openDB, type IDBPDatabase } from 'idb';
import {
  ALL_COLLECTIONS,
  type AppDataState,
  type BaseEntity,
  type CollectionName,
  type FormDraft,
  type SyncQueueItem,
} from '../types';

const DB_NAME = 'sewain_aja_freezer_soc_offline_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getOfflineDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        for (const col of ALL_COLLECTIONS) {
          if (!db.objectStoreNames.contains(col)) {
            db.createObjectStore(col, { keyPath: 'id' });
          }
        }
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sync_queue')) {
          db.createObjectStore('sync_queue', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function loadAllLocalData(userId: string): Promise<AppDataState> {
  const db = await getOfflineDb();
  const state = {} as Record<CollectionName, BaseEntity[]>;
  for (const col of ALL_COLLECTIONS) {
    const all = (await db.getAll(col)) as BaseEntity[];
    state[col] = all.filter((item) => item.userId === userId);
  }
  return state as unknown as AppDataState;
}

export async function putLocalRecord<T extends BaseEntity>(
  collectionName: CollectionName,
  record: T
): Promise<void> {
  const db = await getOfflineDb();
  await db.put(collectionName, record);
}

export async function replaceLocalCollection<T extends BaseEntity>(
  collectionName: CollectionName,
  userId: string,
  records: T[]
): Promise<void> {
  const db = await getOfflineDb();
  const tx = db.transaction(collectionName, 'readwrite');
  const existing = (await tx.store.getAll()) as BaseEntity[];
  for (const item of existing) {
    if (item.userId === userId) {
      await tx.store.delete(item.id);
    }
  }
  for (const rec of records) {
    await tx.store.put(rec);
  }
  await tx.done;
}

export async function deleteLocalRecord(
  collectionName: CollectionName,
  id: string
): Promise<void> {
  const db = await getOfflineDb();
  await db.delete(collectionName, id);
}

export async function clearLocalCollections(
  collections: CollectionName[],
  userId: string
): Promise<void> {
  const db = await getOfflineDb();
  for (const col of collections) {
    const tx = db.transaction(col, 'readwrite');
    const all = (await tx.store.getAll()) as BaseEntity[];
    for (const item of all) {
      if (item.userId === userId) {
        await tx.store.delete(item.id);
      }
    }
    await tx.done;
  }
}

export async function getAllDrafts(): Promise<FormDraft[]> {
  const db = await getOfflineDb();
  const list = (await db.getAll('drafts')) as FormDraft[];
  return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export async function saveDraft(draft: FormDraft): Promise<void> {
  const db = await getOfflineDb();
  await db.put('drafts', draft);
}

export async function deleteDraft(id: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete('drafts', id);
}

export async function clearAllDrafts(): Promise<void> {
  const db = await getOfflineDb();
  await db.clear('drafts');
}

export async function enqueueSyncItem(item: SyncQueueItem): Promise<void> {
  const db = await getOfflineDb();
  await db.put('sync_queue', item);
}

export async function getPendingSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await getOfflineDb();
  const list = (await db.getAll('sync_queue')) as SyncQueueItem[];
  return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeSyncQueueItem(id: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete('sync_queue', id);
}
