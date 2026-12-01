import { readTree, publishTree } from './tree.js';
import { updateFolderDates } from '../folder-model.js';
import { dbTransaction, getDB } from './init.js';
import { createNoteSummary } from '../note-summary.js';
import type { Note, NoteSummary, TreeSnapshot } from '../types.js';

/**
 * Retrieves a note object from the database by its ID.
 * @param {string} id The ID of the note to retrieve.
 * @returns {Promise<object>} A promise that resolves with the note object.
 */
function getNote(id: string): Promise<Note | undefined> {
    return dbTransaction('notes', 'readonly', (store) => store.get(id) as IDBRequest<Note | undefined>);
}

/**
 * Saves a note object to the database.
 * @param {object} note The note object to save.
 * @returns {Promise<void>} A promise that resolves when the note is saved.
 */
function saveNote(note: Note): Promise<IDBValidKey> {
    return new Promise((resolve, reject) => {
        const database = getDB();
        if (!database) {
            reject(new Error('DB not initialized'));
            return;
        }

        const transaction = database.transaction(
            ['notes', 'noteSummaries', 'folders'],
            'readwrite',
        );
        const request = transaction.objectStore('notes').put(note);
        transaction.objectStore('noteSummaries').put(createNoteSummary(note));
        let savedKey: IDBValidKey = note.id;
        request.onsuccess = () => {
            savedKey = request.result;
        };
        let tree: TreeSnapshot | undefined;
        let failure: unknown;
        readTree(transaction, snapshot => {
            try {
                const previousModified = new Map(
                    snapshot.folders.map(folder => [folder.id, folder.metadata.lastModified]),
                );
                updateFolderDates(snapshot);
                const foldersStore = transaction.objectStore('folders');
                for (const folder of snapshot.folders) {
                    if (folder.metadata.lastModified !== previousModified.get(folder.id)) {
                        foldersStore.put(folder);
                    }
                }
                tree = snapshot;
            } catch (error) {
                failure = error;
                transaction.abort();
            }
        });
        transaction.oncomplete = () => {
            if (tree) publishTree(tree);
            resolve(savedKey);
        };
        transaction.onerror = () => reject(failure ?? transaction.error);
        transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Storage update aborted'));
    });
}

/**
 * Retrieves all note objects from the database.
 * @returns {Promise<Array<object>>} A promise that resolves with an array of note objects.
 */
function getAllNotes(): Promise<Note[]> {
    return dbTransaction('notes', 'readonly', (store) => store.getAll() as IDBRequest<Note[]>);
}

function getAllNoteSummaries(): Promise<NoteSummary[]> {
    return dbTransaction(
        'noteSummaries',
        'readonly',
        (store) => store.getAll() as IDBRequest<NoteSummary[]>,
    );
}

/**
 * Marks a note as deleted in the database.
 * @param {string} id The ID of the note to delete.
 * @returns {Promise<void>} A promise that resolves when the note is marked as deleted.
 */
async function deleteNoteDB(id: string): Promise<void> {
    const noteObject = await getNote(id);
    if (noteObject) {
        noteObject.metadata.deletedAt = Date.now();
        await saveNote(noteObject);
    }
}

/**
 * Restores a deleted note in the database.
 * @param {string} id The ID of the note to restore.
 * @returns {Promise<void>} A promise that resolves when the note is restored.
 */
async function restoreNoteDB(id: string): Promise<void> {
    const noteObject = await getNote(id);
    if (noteObject) {
        delete noteObject.metadata.deletedAt;
        await saveNote(noteObject);
    }
}

/**
 * Permanently deletes a note from the database.
 * @param {string} id The ID of the note to delete permanently.
 * @returns {Promise<void>} A promise that resolves when the note is deleted.
 */
function deleteNotePermanentlyDB(id: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const database = getDB();
        if (!database) {
            reject(new Error('DB not initialized'));
            return;
        }

        const transaction = database.transaction(
            ['notes', 'noteSummaries'],
            'readwrite',
        );
        transaction.objectStore('notes').delete(id);
        transaction.objectStore('noteSummaries').delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

// Export functions
export {
    saveNote,
    getNote,
    getAllNotes,
    getAllNoteSummaries,
    deleteNoteDB,
    restoreNoteDB,
    deleteNotePermanentlyDB
};
