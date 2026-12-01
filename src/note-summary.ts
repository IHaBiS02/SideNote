import { extractImageIds } from './utils.js';
import type { Note, NoteListEntry, NoteSummary } from './types.js';

function createNoteSummary(note: Note): NoteSummary {
  return {
    id: note.id,
    parentId: note.parentId ?? null,
    imageIds: extractImageIds(note.content),
    ...(note.deletionGroup ? { deletionGroup: note.deletionGroup } : {}),
    title: note.title,
    metadata: { ...note.metadata },
    isPinned: note.isPinned === true,
    ...(Number.isFinite(note.pinnedAt)
      ? { pinnedAt: Number(note.pinnedAt) }
      : {}),
    ...(Number.isFinite(note.pinOrder)
      ? { pinOrder: Number(note.pinOrder) }
      : {}),
  };
}

function mergeNoteSummary(note: Note, summary: NoteSummary): Note {
  const { imageIds: _ignoredImageIds, ...summaryFields } = summary;
  const merged: Note = {
    ...note,
    ...summaryFields,
    metadata: { ...summary.metadata },
  };
  if (summary.pinOrder === undefined) delete merged.pinOrder;
  if (summary.pinnedAt === undefined) delete merged.pinnedAt;
  if (summary.deletionGroup === undefined) delete merged.deletionGroup;
  return merged;
}

function isLoadedNote(note: NoteListEntry | undefined | null): note is Note {
  return Boolean(note && 'content' in note && typeof note.content === 'string');
}

export { createNoteSummary, mergeNoteSummary, isLoadedNote };
