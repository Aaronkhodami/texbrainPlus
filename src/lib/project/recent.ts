// the last folders that were opened, newest first. a folder handle can be
// kept in indexeddb and used again later, the browser only asks for
// permission once more when it is opened (see openRecentProject)

import { writable } from 'svelte/store';

const DB_NAME = 'texbrain-recent';
const STORE = 'folders';
export const MAX_RECENT = 10;

export interface RecentEntry {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  lastOpened: number;
}

export const recentProjects = writable<RecentEntry[]>([]);

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function readAll(db: IDBDatabase): Promise<RecentEntry[]> {
  const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
  const list = await new Promise<RecentEntry[]>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as RecentEntry[]);
    req.onerror = () => reject(req.error);
  });
  return list.sort((a, b) => b.lastOpened - a.lastOpened);
}

// loads the list into the store, a browser without indexeddb just has none
export async function refreshRecent(): Promise<void> {
  try {
    const db = await openDb();
    recentProjects.set(await readAll(db));
    db.close();
  } catch { recentProjects.set([]); }
}

// puts a folder at the top of the list. the same folder again moves up
// instead of showing twice
export async function recordRecent(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openDb();
    const existing = await readAll(db);
    let id: string | null = null;
    for (const e of existing) {
      try { if (await e.handle.isSameEntry(handle)) { id = e.id; break; } } catch { /* a stale handle */ }
    }
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    store.put({ id: id ?? crypto.randomUUID(), name: handle.name, handle, lastOpened: Date.now() } satisfies RecentEntry);
    // the oldest entries beyond the limit go
    const keep = existing.filter(e => e.id !== id).slice(0, MAX_RECENT - 1);
    for (const e of existing) {
      if (e.id !== id && !keep.includes(e)) store.delete(e.id);
    }
    await done(tx);
    db.close();
  } catch { /* the list is a convenience, never a reason to fail an open */ }
  await refreshRecent();
}

export async function removeRecent(id: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await done(tx);
    db.close();
  } catch { /* nothing to remove */ }
  await refreshRecent();
}

export async function clearRecent(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await done(tx);
    db.close();
  } catch { /* nothing to clear */ }
  await refreshRecent();
}
