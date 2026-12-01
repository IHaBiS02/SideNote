// Import required DOM elements
import {
  noteList,
  newNoteButton,
  folderHeader,
  folderBackButton,
  notesListTitle,
  folderPath,
  folderStatus,
  markdownEditor,
  editorTitle
} from '../dom.js';

// Import required functions from other modules
import { getNote } from '../database/index.js';
import {
  createFolder,
  renameFolder,
  toggleItemPin,
  trashItem,
  reorderItems,
  moveItems,
  visibleItems,
  currentTree,
} from '../folders.js';
import { isFolder, planMove } from '../folder-model.js';
import { createDropdown, positionDropdownNearButton, startInlineTitleEdit } from '../ui-helpers.js';
import { createPinnedNoteDragController } from './pinned-note-drag.js';
import type { PinnedNoteDragController } from './pinned-note-drag.js';
import {
  applyFontSize,
  applyLineHeightSettings,
  isCodeBlockHeaderEnabled,
  normalizeGlobalSettings,
  resolveEffectiveSettings,
  updateLegacyLineBreakControls,
  updateTildeReplacementButton
} from '../settings.js';
import { pushToHistory } from '../history.js';
import {
  notes,
  folders,
  globalSettings,
  currentFolderId,
  setCurrentFolderId,
  setActiveNoteId,
  hydrateNote,
  setOriginalNoteContent,
  setIsPreview
} from '../state.js';
import { isLoadedNote } from '../note-summary.js';
import { showEditorView, showListView } from './view-manager.js';
import { applyEditorDisplayMode } from './editor-mode.js';
import type { Folder, ListItem } from '../types.js';

/**
 * Renders the list of notes.
 */
// === 노트 목록 렌더링 ===

let pinnedNoteDragController: PinnedNoteDragController | null = null;
let noteListClickInitialized = false;
const selectedIds = new Set<string>();
let anchorId: string | null = null;
let selectionParent: string | null = null;
let busy = false;

function getActiveCurrentFolder(): Folder | undefined {
  if (!currentFolderId) return undefined;
  return folders.find(item => item.id === currentFolderId && !item.metadata.deletedAt);
}

function clearSelection(): void {
  selectedIds.clear();
  anchorId = null;
}

function paintSelection(): void {
  for (const row of noteList.querySelectorAll<HTMLElement>('li[data-note-id]')) {
    const noteId = row.dataset.noteId;
    const selected = Boolean(noteId && selectedIds.has(noteId));
    row.classList.toggle('item-selected', selected);
    row.setAttribute('aria-selected', String(selected));
  }
  if (folderStatus) {
    folderStatus.textContent = selectedIds.size ? `${selectedIds.size} selected` : '';
  }
}

async function runListAction(action: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await action();
    clearSelection();
  } catch (error) {
    console.error(error);
    alert(error instanceof Error ? error.message : 'Could not update items');
  } finally {
    busy = false;
    renderNoteList();
  }
}

function openFolder(id: string | null): void {
  clearSelection();
  setCurrentFolderId(id);
  showListView();
}

function createNoteListItem(note: ListItem): HTMLLIElement {
  const li = document.createElement('li');
  li.dataset.noteId = note.id;
  li.dataset.kind = isFolder(note) ? 'folder' : 'note';
  li.dataset.pinned = String(note.isPinned);
  li.tabIndex = 0;
  li.setAttribute('role', 'option');
  li.title = note.isPinned
    ? 'Hold and drag to reorder or move into a pinned folder'
    : 'Hold and drag into an unpinned folder';

  const titleSpan = document.createElement('span');
  titleSpan.className = 'item-title';
  titleSpan.textContent = `${isFolder(note) ? '📁 ' : ''}${note.title}`;
  li.appendChild(titleSpan);

  const controls = document.createElement('div');
  controls.className = 'button-container';
  for (const [className, label, text] of [
    ['pin-note-icon', note.isPinned ? 'Unpin Item' : 'Pin Item', note.isPinned ? '📌' : '📎'],
    ['delete-note-icon', isFolder(note) ? 'Delete Folder and Contents' : 'Delete Note', '🗑️'],
  ]) {
    const button = document.createElement('button');
    button.className = className;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.textContent = text;
    controls.appendChild(button);
  }
  li.appendChild(controls);
  return li;
}

function editFolderTitle(): void {
  const heading = notesListTitle;
  const folder = getActiveCurrentFolder();
  if (!heading || !folder || busy) return;
  clearSelection();
  paintSelection();

  startInlineTitleEdit({
    heading,
    initialValue: folder.title,
    inputId: 'folder-title-input',
    ariaLabel: 'Folder name',
    selectAll: true,
    onCommit: (rawValue, input) => {
      const name = rawValue.trim();
      heading.textContent = folder.title;
      input.replaceWith(heading);
      if (name && name !== folder.title) {
        void runListAction(() => renameFolder(folder.id, name));
      }
    },
  });
}

function handleCreateFolderContextMenu(event: MouseEvent): void {
  event.preventDefault();
  const dropdown = createDropdown({
    className: 'folder-create-menu',
    populate: (menu) => {
      menu.classList.add('action-dropdown');
      const item = document.createElement('div');
      item.textContent = 'Create Folder';
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.addEventListener('click', (clickEvent) => {
        clickEvent.stopPropagation();
        menu.remove();
        void runListAction(async () => openFolder(await createFolder('New Folder')));
      });
      item.addEventListener('keydown', (keyEvent) => {
        if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
          keyEvent.preventDefault();
          item.click();
        }
      });
      menu.appendChild(item);
    },
  });
  if (dropdown) {
    positionDropdownNearButton(dropdown, newNoteButton);
  }
}

function handleSelectionClick(
  event: MouseEvent,
  items: readonly ListItem[],
  item: ListItem,
): void {
  const first = items.find(entry => selectedIds.has(entry.id));
  if (first && first.isPinned !== item.isPinned) return;

  if (event.shiftKey && anchorId) {
    const start = items.findIndex(entry => entry.id === anchorId);
    const end = items.indexOf(item);
    if (start >= 0) {
      const range = items.slice(Math.min(start, end), Math.max(start, end) + 1);
      for (const entry of range) {
        if (entry.isPinned === item.isPinned) selectedIds.add(entry.id);
      }
    }
  } else {
    if (selectedIds.has(item.id)) selectedIds.delete(item.id);
    else selectedIds.add(item.id);
    anchorId = item.id;
  }

  if (!selectedIds.size) anchorId = null;
  paintSelection();
}

async function handleNoteListClick(event: MouseEvent): Promise<void> {
  if (busy || !(event.target instanceof Element)) return;
  const row = event.target.closest<HTMLElement>('li[data-note-id]');
  const items = visibleItems();
  const item = items.find(entry => entry.id === row?.dataset.noteId);
  if (!item) return;

  if (event.ctrlKey || event.metaKey || event.shiftKey) {
    handleSelectionClick(event, items, item);
    return;
  }
  if (event.target.closest('.pin-note-icon')) {
    await runListAction(() => toggleItemPin(item.id));
    return;
  }
  if (event.target.closest('.delete-note-icon')) {
    await runListAction(() => trashItem(item.id));
    return;
  }

  clearSelection();
  paintSelection();
  if (isFolder(item)) openFolder(item.id);
  else await openNote(item.id);
}

function initializeNoteListClickDelegation(): void {
  if (noteListClickInitialized) return;
  noteListClickInitialized = true;

  notesListTitle?.addEventListener('dblclick', editFolderTitle);
  noteList.setAttribute('role', 'listbox');
  noteList.setAttribute('aria-multiselectable', 'true');
  noteList.setAttribute('aria-label', 'Notes and folders');

  folderBackButton?.addEventListener('click', () => {
    if (!busy) {
      openFolder(folders.find(f => f.id === currentFolderId)?.parentId ?? null);
    }
  });
  newNoteButton?.addEventListener('contextmenu', handleCreateFolderContextMenu);

  noteList.addEventListener('keydown', (event) => {
    if (
      (event.key === 'Enter' || event.key === ' ')
      && event.target instanceof HTMLElement
      && event.target.matches('li[data-note-id]')
    ) {
      event.preventDefault();
      event.target.click();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && selectedIds.size) {
      event.preventDefault();
      event.stopImmediatePropagation();
      clearSelection();
      paintSelection();
    }
  }, true);
  noteList.addEventListener('click', handleNoteListClick);
}

function buildFolderPath(): string[] {
  const path: string[] = [];
  const folderById = new Map(folders.map(item => [item.id, item]));
  let current = currentFolderId ? folderById.get(currentFolderId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current.title);
    current = current.parentId ? folderById.get(current.parentId) : undefined;
  }
  return path;
}

function updateFolderHeader(): void {
  if (folderBackButton) {
    folderBackButton.hidden = currentFolderId === null;
  }
  const path = buildFolderPath();
  if (notesListTitle) {
    notesListTitle.classList.toggle('folder-title', currentFolderId !== null);
    notesListTitle.textContent = path.at(-1) ?? 'Notes';
    notesListTitle.title = currentFolderId ? 'Double-click to rename folder' : 'Notes';
  }
  if (folderPath) {
    folderPath.textContent = path.length ? ['Notes', ...path].join(' / ') : '';
    folderPath.title = folderPath.textContent;
    folderPath.hidden = !path.length;
  }
}

function renderNoteList(): void {
  initializeNoteListClickDelegation();
  pinnedNoteDragController?.destroy();
  pinnedNoteDragController = null;

  if (currentFolderId && !getActiveCurrentFolder()) {
    setCurrentFolderId(null);
  }
  if (selectionParent !== currentFolderId) {
    clearSelection();
    selectionParent = currentFolderId;
  }

  const items = visibleItems();
  const visibleIdSet = new Set(items.map(item => item.id));
  for (const id of selectedIds) {
    if (!visibleIdSet.has(id)) selectedIds.delete(id);
  }

  const fragment = document.createDocumentFragment();
  items.forEach(item => fragment.appendChild(createNoteListItem(item)));
  noteList.replaceChildren(fragment);

  updateFolderHeader();
  paintSelection();

  pinnedNoteDragController = createPinnedNoteDragController(
    noteList,
    ids => runListAction(() => reorderItems(ids)),
    {
      longPressDelayMs: normalizeGlobalSettings(globalSettings).pinnedNoteDragDelayMs,
      getDragIds: (id) => {
        if (busy) return [];
        if (!selectedIds.has(id)) {
          clearSelection();
          selectedIds.add(id);
          anchorId = id;
          paintSelection();
        }
        return items.filter(i => selectedIds.has(i.id)).map(i => i.id);
      },
      upTarget: currentFolderId ? folderHeader : null,
      canDrop: (ids, target) => {
        try {
          planMove(structuredClone(currentTree()), ids, currentFolderId, target);
          return true;
        } catch {
          return false;
        }
      },
      onDrop: (ids, target) => runListAction(() => moveItems(ids, target)),
    },
  );
}

/**
 * Opens a note in the editor.
 * @param {string} noteId The ID of the note to open.
 * @param {boolean} inEditMode Whether to open the note in edit mode.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
// === 노트 열기 및 편집 ===

async function openNote(
  noteId: string,
  inEditMode = false,
  addToHistory = true,
): Promise<boolean> {
  const entry = notes.find(n => n.id === noteId);
  const note = isLoadedNote(entry) ? entry : await getNote(noteId);
  if (note) {
    hydrateNote(note);
    setCurrentFolderId(note.parentId ?? null);
    setActiveNoteId(noteId);
    setOriginalNoteContent(note.content); // 원본 내용 저장 (변경 감지용)
    editorTitle.textContent = note.title;
    markdownEditor.value = note.content;
    markdownEditor.showCodeBlockHeader = isCodeBlockHeaderEnabled(note);
    // 노트 설정 적용 (폰트 크기, 줄 간격 등)
    const effectiveSettings = resolveEffectiveSettings(note);
    applyFontSize(effectiveSettings.fontSize);
    applyLineHeightSettings(effectiveSettings);
    updateLegacyLineBreakControls();
    updateTildeReplacementButton();
    showEditorView(false);
    // 모드 설정 (편집/미리보기)
    setIsPreview(!inEditMode);
    applyEditorDisplayMode();
    if (addToHistory) {
        pushToHistory({ view: 'editor', params: { noteId, inEditMode } });
    }
    return true;
  }
  return false;
}

// Export functions
export {
  renderNoteList,
  openNote
};
