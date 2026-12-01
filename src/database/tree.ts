import { dbTransaction, getDB } from './init.js';
import { createNoteSummary, mergeNoteSummary } from '../note-summary.js';
import { updateFolderDates } from '../folder-model.js';
import type { Folder, Note, NoteSummary, StoredImage, TreeSnapshot } from '../types.js';

export function getAllFolders(): Promise<Folder[]> {
  return dbTransaction('folders', 'readonly', store => store.getAll() as IDBRequest<Folder[]>);
}

export function publishTree(tree: TreeSnapshot): void {
  document.dispatchEvent(new CustomEvent('sidenote-tree-changed', { detail: tree }));
}

/** Schedule reads within the caller's transaction; never await external work here. */
export function readTree(transaction: IDBTransaction, action: (tree: TreeSnapshot) => void): void {
  const notes = transaction.objectStore('noteSummaries').getAll() as IDBRequest<NoteSummary[]>;
  const folders = transaction.objectStore('folders').getAll() as IDBRequest<Folder[]>;
  let remaining = 2;
  const done = (): void => {
    if (--remaining) return;
    action({ notes: notes.result, folders: folders.result });
  };
  notes.onsuccess = done;
  folders.onsuccess = done;
}

function syncMutatedNotes(
  transaction: IDBTransaction,
  tree: TreeSnapshot,
  oldNotes: Map<string, string>,
  addedNotes: Map<string, Note>,
  abortWithError: (error: unknown) => void,
): void {
  const notesStore = transaction.objectStore('notes');
  const summariesStore = transaction.objectStore('noteSummaries');
  const newIds = new Set(tree.notes.map(n => n.id));

  for (const id of oldNotes.keys()) {
    if (!newIds.has(id)) {
      notesStore.delete(id);
      summariesStore.delete(id);
    }
  }

  for (const summary of tree.notes) {
    if (oldNotes.get(summary.id) === JSON.stringify(summary)) continue;

    const write = (note: Note): void => {
      const merged = mergeNoteSummary(note, summary);
      notesStore.put(merged);
      summariesStore.put(createNoteSummary(merged));
    };

    const added = addedNotes.get(summary.id);
    if (added) {
      write(added);
    } else {
      const request = notesStore.get(summary.id) as IDBRequest<Note | undefined>;
      request.onsuccess = () => {
        try {
          if (!request.result) {
            abortWithError(new Error('Note disappeared during update'));
            return;
          }
          write(request.result);
        } catch (error) {
          abortWithError(error);
        }
      };
    }
  }
}

function syncMutatedFolders(
  transaction: IDBTransaction,
  tree: TreeSnapshot,
  oldFolders: Set<string>,
): void {
  const foldersStore = transaction.objectStore('folders');
  for (const folder of tree.folders) {
    foldersStore.put(folder);
    oldFolders.delete(folder.id);
  }
  for (const id of oldFolders) {
    foldersStore.delete(id);
  }
}

function cleanupUnreferencedImages(
  transaction: IDBTransaction,
  tree: TreeSnapshot,
  oldImages: Set<string>,
  addedImages: StoredImage[],
): void {
  // Only images whose last note reference was permanently removed are deleted.
  // Soft-deleted notes still count as references, making restore lossless.
  const imagesStore = transaction.objectStore('images');
  const remainingImages = new Set(tree.notes.flatMap(n => n.imageIds ?? []));
  for (const id of oldImages) {
    if (!remainingImages.has(id)) {
      imagesStore.delete(id);
    }
  }
  for (const image of addedImages) {
    imagesStore.put(image);
  }
}

/** Tree metadata edits commit together with full-note mirrors and image cleanup. */
export function mutateTree(
  plan: (tree: TreeSnapshot) => void,
  additions: { notes?: Note[]; images?: StoredImage[] } = {},
): Promise<TreeSnapshot> {
  return new Promise((resolve, reject) => {
    const db = getDB();
    if (!db) {
      reject(new Error('DB not initialized'));
      return;
    }

    const transaction = db.transaction(['notes', 'noteSummaries', 'folders', 'images'], 'readwrite');
    let result: TreeSnapshot | undefined;
    let failure: unknown;
    const abortWithError = (error: unknown): void => {
      failure = error;
      transaction.abort();
    };

    readTree(transaction, tree => {
      try {
        const oldNotes = new Map(tree.notes.map(n => [n.id, JSON.stringify(n)]));
        const oldFolders = new Set(tree.folders.map(f => f.id));
        const oldImages = new Set(tree.notes.flatMap(n => n.imageIds ?? []));
        const addedNotesList = additions.notes ?? [];
        for (const note of addedNotesList) {
          tree.notes.push(createNoteSummary(note));
        }

        plan(tree);
        updateFolderDates(tree);

        const addedNotes = new Map(addedNotesList.map(n => [n.id, n]));
        syncMutatedNotes(transaction, tree, oldNotes, addedNotes, abortWithError);
        syncMutatedFolders(transaction, tree, oldFolders);
        cleanupUnreferencedImages(transaction, tree, oldImages, additions.images ?? []);
        result = tree;
      } catch (error) {
        abortWithError(error);
      }
    });

    transaction.oncomplete = () => {
      if (result) {
        publishTree(result);
        resolve(result);
      }
    };
    transaction.onerror = () => reject(failure ?? transaction.error);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Storage update aborted'));
  });
}
