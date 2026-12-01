// Import required DOM elements
import {
  listView,
  editorView,
  settingsView,
  licenseView,
  recycleBinView,
  imageManagementView
} from '../dom.js';

// Import required functions from other modules
import { pushToHistory } from '../history.js';

// Import state from state module
import {
  currentFolderId,
  isGlobalSettings,
  activeNoteId,
  isPreview,
  setActiveNoteId
} from '../state.js';

// Import render functions that will be needed
import { renderNoteList } from './note-renderer.js';
import { renderDeletedItemsList } from './recycle-bin-renderer.js';
import { renderImagesList } from './image-manager.js';

// === 뷰 전환 함수들 ===

const ALL_VIEWS = [
  listView,
  editorView,
  settingsView,
  licenseView,
  recycleBinView,
  imageManagementView,
] as const;

function activateView(activeView: HTMLDivElement): void {
  for (const view of ALL_VIEWS) {
    view.style.display = view === activeView ? 'block' : 'none';
  }
}

/**
 * Shows the list view.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
function showListView(addToHistory = true): void {
  setActiveNoteId(null);
  activateView(listView);
  if (addToHistory) {
    pushToHistory({ view: 'list', params: { folderId: currentFolderId } });
  }
  renderNoteList();
}

/**
 * Shows the editor view.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
function showEditorView(addToHistory = true): void {
  activateView(editorView);
  if (addToHistory) {
    pushToHistory({ view: 'editor', params: { noteId: activeNoteId, inEditMode: !isPreview } });
  }
}

/**
 * Shows the settings view.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
function showSettingsView(addToHistory = true): void {
  activateView(settingsView);
  if (addToHistory) {
    pushToHistory({ view: 'settings', params: { isGlobal: isGlobalSettings, noteId: activeNoteId } });
  }
}

/**
 * Shows the license view.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
function showLicenseView(addToHistory = true): void {
  activateView(licenseView);
  if (addToHistory) {
    pushToHistory({ view: 'license' });
  }
}

/**
 * Shows the recycle bin view.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
function showRecycleBinView(addToHistory = true): void {
  activateView(recycleBinView);
  if (addToHistory) {
    pushToHistory({ view: 'recycleBin' });
  }
  renderDeletedItemsList();
}

/**
 * Shows the image management view.
 * @param {boolean} addToHistory Whether to add this action to the history.
 */
function showImageManagementView(addToHistory = true): void {
  activateView(imageManagementView);
  if (addToHistory) {
    pushToHistory({ view: 'imageManagement' });
  }
  renderImagesList();
}

// Export functions
export {
  showListView,
  showEditorView,
  showSettingsView,
  showLicenseView,
  showRecycleBinView,
  showImageManagementView
};
