// Import database helpers
import { dbTransaction, getDB } from './init.js';
import type { StoredImage } from '../types.js';

/**
 * Retrieves an image object from the database by its ID.
 * @param {string} id The ID of the image to retrieve.
 * @returns {Promise<object>} A promise that resolves with the image object.
 */
function _getImageObject(id: string): Promise<StoredImage | undefined> {
  return dbTransaction('images', 'readonly', (store) => store.get(id) as IDBRequest<StoredImage | undefined>);
}

/**
 * Saves an image to the database.
 * @param {string} id The ID of the image.
 * @param {Blob} blob The image blob to save.
 * @returns {Promise<void>} A promise that resolves when the image is saved.
 */
function saveImage(id: string, blob: Blob): Promise<IDBValidKey> {
  return dbTransaction('images', 'readwrite', (store) =>
    store.put({ id, blob, deletedAt: null })
  );
}

/**
 * Retrieves an image blob from the database.
 * @param {string} id The ID of the image to retrieve.
 * @returns {Promise<Blob|null>} A promise that resolves with the image blob or null.
 */
async function getImage(id: string): Promise<Blob | null> {
  const imageObject = await _getImageObject(id);
  if (imageObject && !imageObject.deletedAt) {
    return imageObject.blob;
  }
  return null;
}

function setImageDeletedAt(id: string, deletedAt: number | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const database = getDB();
    if (!database) {
      reject(new Error('DB not initialized'));
      return;
    }

    const transaction = database.transaction('images', 'readwrite');
    const store = transaction.objectStore('images');
    const getRequest = store.get(id) as IDBRequest<StoredImage | undefined>;
    getRequest.onsuccess = () => {
      const imageObject = getRequest.result;
      if (imageObject) {
        imageObject.deletedAt = deletedAt;
        store.put(imageObject);
      }
    };
    getRequest.onerror = () => reject(getRequest.error);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'));
  });
}

/**
 * Marks an image as deleted in the database.
 * @param {string} id The ID of the image to delete.
 * @returns {Promise<void>} A promise that resolves when the image is marked as deleted.
 */
function deleteImage(id: string): Promise<void> {
  return setImageDeletedAt(id, Date.now());
}

/**
 * Restores a deleted image in the database.
 * @param {string} id The ID of the image to restore.
 * @returns {Promise<void>} A promise that resolves when the image is restored.
 */
function restoreImage(id: string): Promise<void> {
  return setImageDeletedAt(id, null);
}

/**
 * Permanently deletes an image from the database.
 * @param {string} id The ID of the image to delete permanently.
 * @returns {Promise<void>} A promise that resolves when the image is deleted.
 */
function deleteImagePermanently(id: string): Promise<undefined> {
  return dbTransaction('images', 'readwrite', (store) => store.delete(id));
}

/**
 * Permanently deletes multiple images in a single database transaction.
 */
function deleteImagesPermanently(ids: readonly string[]): Promise<void> {
  if (!ids.length) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const database = getDB();
    if (!database) {
      reject(new Error('DB not initialized'));
      return;
    }

    const transaction = database.transaction('images', 'readwrite');
    const store = transaction.objectStore('images');
    for (const id of ids) {
      store.delete(id);
    }
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'));
  });
}

/**
 * Retrieves all image objects from the database.
 * @returns {Promise<Array<object>>} A promise that resolves with an array of image objects.
 */
function getAllImageObjectsFromDB(): Promise<StoredImage[]> {
  return dbTransaction('images', 'readonly', (store) => store.getAll() as IDBRequest<StoredImage[]>);
}

/**
 * Retrieves deleted image IDs through the deletedAt index without cloning Blob values.
 * @param {number} deletedBefore Optional exclusive deletion timestamp cutoff.
 */
function getDeletedImageIdsFromDB(deletedBefore?: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const database = getDB();
    if (!database) {
      reject(new Error('DB not initialized'));
      return;
    }

    const transaction = database.transaction('images', 'readonly');
    const index = transaction.objectStore('images').index('deletedAt');
    const request = deletedBefore === undefined
      ? index.openKeyCursor()
      : index.openKeyCursor(IDBKeyRange.upperBound(deletedBefore, true));
    const imageIds: string[] = [];

    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (typeof cursor.primaryKey === 'string') {
        imageIds.push(cursor.primaryKey);
      }
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(imageIds);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// Export functions
export {
  saveImage,
  getImage,
  deleteImage,
  restoreImage,
  deleteImagePermanently,
  deleteImagesPermanently,
  getAllImageObjectsFromDB,
  getDeletedImageIdsFromDB,
};
