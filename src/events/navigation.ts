// Import DOM elements for navigation
import {
  backButton,
  folderBackButton,
  settingsBackButton,
  licenseBackButton,
  recycleBinBackButton,
  imageManagementBackButton,
  markdownEditor
} from '../dom.js';

// Import functions from other modules
import { sortNotes } from '../notes.js';
import {
  showListView,
  showSettingsView,
  showLicenseView,
  showRecycleBinView,
  showImageManagementView,
  openNote,
  renderNoteList
} from '../notes_view/index.js';
import { getNote, saveNote } from '../database/index.js';
import { populateSettingsForm } from '../settings.js';
import { createDropdown } from '../ui-helpers.js';

// Import state from state module
import {
  notes,
  folders,
  setCurrentFolderId,
  isGlobalSettings,
  originalNoteContent,
  setIsGlobalSettings,
  setOriginalNoteContent,
  getLoadedNote,
  hydrateNote,
} from '../state.js';

import {
  moveBack,
  getCurrentHistoryState,
  getHistory,
  getHistoryIndex,
  goToHistoryState
} from '../history.js';
import type { NavigationHistoryState } from '../types.js';

// === Navigation utility functions ===

// Save editor content if changed before navigating away
async function saveCurrentEditorIfChanged(): Promise<void> {
  const currentState = getCurrentHistoryState();
  if (currentState && currentState.view === 'editor') {
    const note = getLoadedNote(currentState.params?.noteId ?? null);
    if (note && markdownEditor.value !== originalNoteContent) {
      note.content = markdownEditor.value;
      note.metadata.lastModified = Date.now();
      sortNotes();
      await saveNote(note);
      setOriginalNoteContent(note.content);
      renderNoteList();
    }
  }
}

function syncHistoryDropdownSelection(dropdown: Element): void {
  const currentIndex = getHistoryIndex();
  const history = getHistory();
  dropdown.querySelectorAll('div').forEach((item, reversedIndex) => {
    const originalIndex = history.length - 1 - reversedIndex;
    item.classList.toggle('current-history-item', originalIndex === currentIndex);
  });
}

function formatHistoryItemTitle(state: NavigationHistoryState): string {
  if (state.view === 'editor' && state.params?.noteId) {
    const note = notes.find(n => n.id === state.params?.noteId);
    const noteTitle = note ? note.title : 'Untitled';
    const mode = state.params.inEditMode ? 'Edit' : 'Preview';
    return `${mode}: ${noteTitle}`;
  }
  if (state.view === 'list') {
    const folderId = state.params?.folderId;
    return folderId
      ? `Folder: ${folders.find(folder => folder.id === folderId)?.title ?? 'Untitled'}`
      : 'Notes';
  }
  return state.view.charAt(0).toUpperCase() + state.view.slice(1);
}

// Navigate to a given state (view switching)
async function navigateToState(
  state: NavigationHistoryState | undefined,
): Promise<void> {
    if (!state) {
        showListView(false);
        return;
    }

    switch (state.view) {
        case 'list':
            setCurrentFolderId(state.params?.folderId ?? null);
            showListView(false);
            break;
        case 'editor':
            if (!state.params?.noteId) {
                showListView(false);
                return;
            }
            await openNote(
              state.params.noteId,
              state.params.inEditMode ?? false,
              false,
            );
            break;
        case 'settings':
            setIsGlobalSettings(state.params?.isGlobal ?? false);
            if (isGlobalSettings) {
                populateSettingsForm(true);
            } else {
                const noteId = state.params?.noteId ?? null;
                const note = getLoadedNote(noteId)
                  || (noteId ? await getNote(noteId) : undefined);
                if (note) hydrateNote(note);
                if (!note || !populateSettingsForm(false, note)) {
                    showListView(false);
                    return;
                }
            }
            showSettingsView(false);
            break;
        case 'license':
            showLicenseView(false);
            break;
        case 'recycleBin':
            showRecycleBinView(false);
            break;
        case 'imageManagement':
            showImageManagementView(false);
            break;
        default:
            showListView(false);
    }
}

// Go back to previous screen
async function goBack(): Promise<void> {
  await saveCurrentEditorIfChanged();

  const previousState = moveBack();
  if (previousState) {
    await navigateToState(previousState);

    const existingDropdown = document.querySelector('.history-dropdown');
    if (existingDropdown) {
      syncHistoryDropdownSelection(existingDropdown);
    }
  }
}

function populateHistoryDropdown(dropdown: Element): void {
  dropdown.innerHTML = ''; // Clear existing items
  const history = getHistory();
  if (history.length === 0) {
    dropdown.remove();
    return;
  }

  // The history is displayed from most recent to oldest, so we reverse it for display
  [...history].reverse().forEach((state, reversedIndex) => {
    const originalIndex = history.length - 1 - reversedIndex;
    const item = document.createElement('div');
    const title = formatHistoryItemTitle(state);
    item.textContent = title;
    item.title = title;

    item.addEventListener('click', async () => {
      const targetState = history[originalIndex];

      await saveCurrentEditorIfChanged();

      goToHistoryState(originalIndex);
      await navigateToState(targetState);
      dropdown.remove();
    });
    dropdown.appendChild(item);
  });
  syncHistoryDropdownSelection(dropdown);
}

function showHistoryDropdown(_targetButton: EventTarget | null): void {
  const history = getHistory();
  if (history.length === 0) return;

  createDropdown({
    className: 'history-dropdown',
    populate: (dropdown) => populateHistoryDropdown(dropdown),
    excludeFromClose: [],
  });
}

function refreshHistoryDropdown(): void {
  const existingDropdown = document.querySelector<HTMLDivElement>('.history-dropdown');
  if (existingDropdown) {
    populateHistoryDropdown(existingDropdown);
  }
}

// === Navigation Event Listeners ===

const backButtons = [
  backButton,
  settingsBackButton,
  licenseBackButton,
  recycleBinBackButton,
  imageManagementBackButton
];

// Add event listeners to all back buttons
function initializeNavigationEvents(): void {
  backButtons.forEach(button => {
    button.addEventListener('click', goBack);
  });

  // Folder left-click opens its parent; only the history menu is shared.
  [...backButtons, folderBackButton].forEach(button => {
    button?.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showHistoryDropdown(e.currentTarget);
    });
  });

  document.addEventListener('historytruncated', refreshHistoryDropdown);
}

// Export functions
export {
    navigateToState,
    goBack,
    populateHistoryDropdown,
    showHistoryDropdown,
    refreshHistoryDropdown,
    initializeNavigationEvents
};
