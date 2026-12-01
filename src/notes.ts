import { getDeletedImageIdsFromDB, deleteImagesPermanently } from './database/index.js';
import { notes, deletedNotes, folders } from './state.js';
import { compareItems, resolvePinnedOrder } from './list-order.js';
import {
  toggleItemPin,
  trashItem,
  restoreItem,
  purgeItems,
  reorderItems,
  visibleItems,
} from './folders.js';
import type { NoteListEntry } from './types.js';

function sortNotes(): void {
  notes.sort(compareItems);
}

async function deleteNote(id: string): Promise<NoteListEntry | null> {
  await trashItem(id);
  return deletedNotes.find(n => n.id === id) ?? null;
}

async function restoreNote(id: string): Promise<NoteListEntry | null> {
  await restoreItem(id);
  return notes.find(n => n.id === id) ?? null;
}

async function togglePin(id: string): Promise<NoteListEntry | null> {
  await toggleItemPin(id);
  return notes.find(n => n.id === id) ?? null;
}

async function reorderPinnedNotes(ids: string[]): Promise<boolean> {
  const pinned = visibleItems().filter(item => item.isPinned);
  if (!resolvePinnedOrder(pinned, ids)) return false;
  if (pinned.every((item, index) => item.id === ids[index])) return false;
  await reorderItems(ids);
  return true;
}

async function deleteNotePermanently(id: string): Promise<void> {
  await purgeItems([id]);
}

async function emptyRecycleBin(): Promise<{ deletedNotesCount: number; deletedImagesCount: number }> {
  const deletedNotesCount = deletedNotes.length;
  const ids = [...deletedNotes, ...folders.filter(f => f.metadata.deletedAt)].map(i => i.id);
  if (ids.length) await purgeItems(ids);
  const imageIds = await getDeletedImageIdsFromDB();
  await deleteImagesPermanently(imageIds);
  return { deletedNotesCount, deletedImagesCount: imageIds.length };
}

export {
  sortNotes,
  deleteNote,
  restoreNote,
  togglePin,
  reorderPinnedNotes,
  deleteNotePermanently,
  emptyRecycleBin,
};
