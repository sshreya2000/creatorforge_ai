import type { PresenterProfile } from '../types/studio';

const DB_NAME = 'creatorforge-media-v1';
const DB_VERSION = 1;
const PRESENTER_STORE = 'presenter';
const SCENE_IMAGES_STORE = 'sceneImages';

interface StoredSceneImage {
  key: string;
  projectId: string;
  sceneId: string;
  base64: string;
  mimeType: string;
  generatedAt?: string;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PRESENTER_STORE)) {
        db.createObjectStore(PRESENTER_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SCENE_IMAGES_STORE)) {
        const store = db.createObjectStore(SCENE_IMAGES_STORE, { keyPath: 'key' });
        store.createIndex('projectId', 'projectId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function savePresenterMedia(presenter: PresenterProfile): Promise<void> {
  if (!presenter.referenceImageBase64) return;
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(PRESENTER_STORE, 'readwrite');
    tx.objectStore(PRESENTER_STORE).put({ ...presenter, id: 'active' });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}

export async function loadPresenterMedia(): Promise<PresenterProfile | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(PRESENTER_STORE, 'readonly');
    const req = tx.objectStore(PRESENTER_STORE).get('active');
    req.onsuccess = () => {
      db.close();
      const res = req.result as PresenterProfile | undefined;
      resolve(res?.referenceImageBase64 ? res : null);
    };
    req.onerror = () => {
      db.close();
      resolve(null);
    };
  });
}

export async function saveSceneImageMedia(
  projectId: string,
  sceneId: string,
  base64: string,
  mimeType: string,
  generatedAt?: string
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const record: StoredSceneImage = {
    key: `${projectId}:${sceneId}`,
    projectId,
    sceneId,
    base64,
    mimeType,
    generatedAt,
  };
  await new Promise<void>((resolve) => {
    const tx = db.transaction(SCENE_IMAGES_STORE, 'readwrite');
    tx.objectStore(SCENE_IMAGES_STORE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}

export async function loadAllSceneImages(): Promise<Record<string, StoredSceneImage>> {
  const db = await openDb();
  if (!db) return {};
  return new Promise((resolve) => {
    const tx = db.transaction(SCENE_IMAGES_STORE, 'readonly');
    const req = tx.objectStore(SCENE_IMAGES_STORE).getAll();
    req.onsuccess = () => {
      db.close();
      const map: Record<string, StoredSceneImage> = {};
      for (const item of (req.result as StoredSceneImage[]) || []) {
        map[item.key] = item;
      }
      resolve(map);
    };
    req.onerror = () => {
      db.close();
      resolve({});
    };
  });
}

export async function deleteProjectSceneImages(projectId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(SCENE_IMAGES_STORE, 'readwrite');
    const idx = tx.objectStore(SCENE_IMAGES_STORE).index('projectId');
    const req = idx.openCursor(IDBKeyRange.only(projectId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}
