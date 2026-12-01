import {
  newNoteButton,
  editorTitle,
  markdownEditor,
  toggleViewButton
} from '../dom.js';

import { sortNotes } from '../notes.js';
import {
  openNote,
  getPreviewModeButtonLabel,
  togglePreview,
  showImageModal,
  renderNoteList
} from '../notes_view/index.js';
import { saveNote } from '../database/index.js';
import { pushToHistory } from '../history.js';
import { resolveEffectiveSettings } from '../settings.js';
import { startInlineTitleEdit } from '../ui-helpers.js';
import { deriveDefaultNoteTitle } from '../utils.js';

import {
  notes,
  currentFolderId,
  activeNoteId,
  isPreview,
  getLoadedNote,
  setIsPreview,
  setOriginalNoteContent,
} from '../state.js';
import type { WysiwygMarkdownImageActivateDetail } from '../../packages/wysiwyg-markdown/src/index.js';

function handleModeChange(event: Event): void {
  const mode = (event as CustomEvent<{ mode?: string }>).detail?.mode;
  if (mode !== 'source' && mode !== 'wysiwyg' && mode !== 'readonly') return;

  const nextIsPreview = mode !== 'source';
  if (nextIsPreview === isPreview) return;

  setIsPreview(nextIsPreview);
  toggleViewButton.textContent = nextIsPreview
    ? 'Edit'
    : getPreviewModeButtonLabel();
  pushToHistory({
    view: 'editor',
    params: { noteId: activeNoteId, inEditMode: !nextIsPreview }
  });
}

async function handleCreateNewNote(): Promise<void> {
  const now = Date.now();
  const newNote = {
    id: crypto.randomUUID(),
    parentId: currentFolderId,
    title: 'New Note',
    content: '',
    settings: {},
    metadata: {
      createdAt: now,
      lastModified: now
    },
    isPinned: false
  };
  await saveNote(newNote);
  if (!notes.some(n => n.id === newNote.id)) notes.push(newNote);
  sortNotes();
  const inEditMode = false;
  const noteId = newNote.id;
  pushToHistory({ view: 'editor', params: { noteId, inEditMode } });
  await openNote(noteId, inEditMode, false);
}

async function handleEditorInput(): Promise<void> {
  const note = getLoadedNote();
  if (!note) return;

  note.content = markdownEditor.value;
  note.metadata.lastModified = Date.now();
  const titleSource = resolveEffectiveSettings(note).title;
  let titleChanged = false;
  // Use first line as title when default title setting is used
  if (titleSource === 'default') {
    const newTitle = deriveDefaultNoteTitle(note.content);
    if (note.title !== newTitle) {
      note.title = newTitle;
      editorTitle.textContent = note.title;
      titleChanged = true;
    }
  }
  sortNotes();
  await saveNote(note);
  setOriginalNoteContent(note.content);
  if (titleChanged) {
    renderNoteList();
  }
}

function handleEditorKeydown(e: KeyboardEvent): void {
  // WYSIWYG owns Shift+Enter as an inline soft break. Keep the legacy
  // preview shortcut only for the full-document source editor.
  if (e.shiftKey && e.key === 'Enter' && markdownEditor.mode === 'source') {
    e.preventDefault();
    togglePreview();
  }
}

function handleImageActivate(event: Event): void {
  const displaySource = (
    event as CustomEvent<WysiwygMarkdownImageActivateDetail | undefined>
  ).detail?.displaySource;
  if (displaySource) showImageModal(displaySource);
}

function handleEditorTitleDoubleClick(): void {
  const note = getLoadedNote();
  if (!note) return;

  note.settings = note.settings || {};
  let titleSource = resolveEffectiveSettings(note).title;
  // Change from default to custom title when double-clicking
  if (titleSource === 'default') {
    note.settings.title = 'custom';
    titleSource = 'custom';
  }
  if (titleSource !== 'custom') return;

  startInlineTitleEdit({
    heading: editorTitle,
    initialValue: note.title,
    onCommit: async (value, input) => {
      note.title = value;
      note.metadata.lastModified = Date.now();
      editorTitle.textContent = note.title;
      sortNotes();
      await saveNote(note);
      renderNoteList();
      input.replaceWith(editorTitle);
    },
  });
}

function initializeEditorEvents(): void {
  // A double-click in editable or read-only Preview opens the full source editor.
  markdownEditor.addEventListener('mode-change', handleModeChange);
  newNoteButton.addEventListener('click', handleCreateNewNote);
  markdownEditor.addEventListener('input', handleEditorInput);
  toggleViewButton.addEventListener('click', togglePreview);
  markdownEditor.addEventListener('keydown', handleEditorKeydown);
  markdownEditor.addEventListener('image-activate', handleImageActivate);
  editorTitle.addEventListener('dblclick', handleEditorTitleDoubleClick);
}

export {
  initializeEditorEvents
};
