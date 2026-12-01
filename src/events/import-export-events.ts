import { createTreeArchive, importTreeArchive, isTreeArchive } from '../folder-archive.js';
// Import DOM elements for import/export
import {
  globalExportButton,
  globalImportButton,
  globalImportInput,
  exportNoteButton,
  importNoteButton,
  importNoteInput,
  editorTitle,
  markdownEditor
} from '../dom.js';

// Import functions from other modules
import { sortNotes } from '../notes.js';
import { renderNoteList } from '../notes_view/index.js';
import { getAllNotes, getNote, saveNote } from '../database/index.js';
import { 
  getTimestamp, 
  sanitizeFilename, 
  downloadFile
} from '../utils.js';
import {
  createSingleNoteArchive,
  parseSnote,
  parseSnotesArchive,
  saveImportedNotes,
  saveParsedSnote,
  saveParsedSnoteImages
} from '../import_export.js';
import { createDropdown, positionDropdownNearButton, setDropdownTop } from '../ui-helpers.js';
import {
  downloadStandaloneNoteHtml,
  downloadStandaloneNotePdf,
} from '../document-export.js';

// Import state from state module
import {
  notes,
  folders,
  activeNoteId,
  getLoadedNote,
  hydrateNote,
  setCurrentFolderId,
} from '../state.js';
import type { Note } from '../types.js';
import { ensureJsZipLoaded } from '../vendor-loader.js';

interface ExportAllOptions {
  extension?: 'snotes' | 'zip';
  addTwoSpaceLineBreaks?: boolean;
  useTitleFolderNames?: boolean;
}

interface ExportNoteOptions {
  extension?: 'snote' | 'zip';
  addTwoSpaceLineBreaks?: boolean;
}

type ExportAction = () => Promise<void>;
type ZipExportAction = (addTwoSpaceLineBreaks: boolean) => Promise<void>;

interface ExportDropdownOptions {
  archiveExtension: 'snote' | 'snotes';
  zipExport: ZipExportAction;
  archiveExport: ExportAction;
  additionalActions?: Array<{
    label: string;
    action: ExportAction;
  }>;
}

async function loadActiveNotesInListOrder(): Promise<Note[]> {
  const storedNotes = await getAllNotes();
  const activeById = new Map(
    storedNotes
      .filter(note => !note.metadata.deletedAt)
      .map(note => [note.id, note]),
  );
  return notes
    .map(note => activeById.get(note.id))
    .filter((note): note is Note => Boolean(note));
}

async function loadCurrentNote(): Promise<Note | null> {
  const loadedNote = getLoadedNote();
  if (loadedNote) return loadedNote;
  if (!activeNoteId) return null;
  const note = await getNote(activeNoteId);
  return note ? hydrateNote(note) : null;
}

// === Import/Export Event Listeners ===

async function exportAllNotes({
  extension = 'snotes',
  addTwoSpaceLineBreaks = false,
  useTitleFolderNames = false
}: ExportAllOptions = {}): Promise<void> {
  await ensureJsZipLoaded();
  const timestamp = getTimestamp();
  const activeNotes = await loadActiveNotesInListOrder();
  const zip = await createTreeArchive(activeNotes, folders, {
    addTwoSpaceLineBreaks,
    useTitleFolderNames
  });
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadFile(blob, `notes_${timestamp}.${extension}`);
}

async function exportCurrentNote({
  extension = 'snote',
  addTwoSpaceLineBreaks = false,
}: ExportNoteOptions = {}): Promise<void> {
  await ensureJsZipLoaded();
  const note = await loadCurrentNote();
  if (!note) {
    return;
  }

  const sanitizedTitle = sanitizeFilename(note.title || '').trim() || 'note';
  const zip = await createSingleNoteArchive(note, { addTwoSpaceLineBreaks });
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadFile(blob, `${sanitizedTitle}.${extension}`);
}

async function exportCurrentNoteDocument(
  formatLabel: 'HTML' | 'PDF',
  exporter: (note: Note) => Promise<void>,
): Promise<void> {
  const note = await loadCurrentNote();
  if (!note) return;

  try {
    await exporter(note);
  } catch (error) {
    console.error(`Failed to export note as ${formatLabel}:`, error);
    alert(`Failed to save this note as ${formatLabel}. A referenced image may be missing.`);
  }
}

function exportCurrentNoteAsHtml(): Promise<void> {
  return exportCurrentNoteDocument('HTML', downloadStandaloneNoteHtml);
}

function exportCurrentNoteAsPdf(): Promise<void> {
  return exportCurrentNoteDocument('PDF', downloadStandaloneNotePdf);
}

function keepDropdownBottomStable(
  dropdown: HTMLDivElement,
  update: () => void,
): void {
  const previousBottom = dropdown.getBoundingClientRect().bottom;
  update();
  setDropdownTop(dropdown, previousBottom - dropdown.offsetHeight);
}

function addDropdownItem(
  dropdown: HTMLDivElement,
  text: string,
  onClick: ExportAction,
  options: {
    className?: string;
    before?: Node;
  } = {},
): HTMLDivElement {
  const item = document.createElement('div');
  item.textContent = text;
  item.tabIndex = 0;
  if (options.className) {
    item.classList.add(options.className);
  }
  item.addEventListener('click', async (event) => {
    event.stopPropagation();
    try {
      await onClick();
    } finally {
      dropdown.remove();
    }
  });
  if (options.before) {
    dropdown.insertBefore(item, options.before);
  } else {
    dropdown.appendChild(item);
  }
  return item;
}

function showZipLineBreakOptions(
  parentItem: HTMLDivElement,
  exportZip: ZipExportAction,
): void {
  const dropdown = parentItem.closest<HTMLDivElement>('.export-options-dropdown');
  if (!dropdown) {
    return;
  }

  const existingOptions = dropdown.querySelectorAll('.export-zip-line-break-option');
  if (existingOptions.length > 0) {
    keepDropdownBottomStable(dropdown, () => {
      existingOptions.forEach(option => option.remove());
    });
    return;
  }

  keepDropdownBottomStable(dropdown, () => {
    addDropdownItem(dropdown, 'Export original', () => exportZip(false), {
      className: 'export-zip-line-break-option',
      before: parentItem,
    });
    addDropdownItem(dropdown, 'Export with two-space line breaks', () => exportZip(true), {
      className: 'export-zip-line-break-option',
      before: parentItem,
    });
  });
}

function showExportOptionsDropdown(
  button: HTMLButtonElement,
  {
    archiveExtension,
    zipExport,
    archiveExport,
    additionalActions = [],
  }: ExportDropdownOptions,
): void {
  const dropdown = createDropdown({
    className: 'export-options-dropdown',
    populate: (dropdownElement) => {
      dropdownElement.classList.add('action-dropdown');
      const zipItem = addDropdownItem(dropdownElement, 'Export as .zip', () => zipExport(false));
      zipItem.classList.add('export-zip-option');
      zipItem.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        showZipLineBreakOptions(zipItem, zipExport);
      });

      addDropdownItem(dropdownElement, `Export as .${archiveExtension}`, archiveExport);
      additionalActions.forEach(({ label, action }) => {
        addDropdownItem(dropdownElement, label, action);
      });
    },
    excludeFromClose: ['.export-options-dropdown']
  });

  if (dropdown) {
    positionDropdownNearButton(dropdown, button);
  }
}

function appendUniqueNotes(incoming: readonly Note[]): void {
  const existingIds = new Set(notes.map(note => note.id));
  for (const note of incoming) {
    if (!existingIds.has(note.id)) {
      notes.push(note);
      existingIds.add(note.id);
    }
  }
}

async function handleGlobalImport(file: File): Promise<void> {
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.snote') && !lowerName.endsWith('.snotes')) {
    throw new Error(`Unsupported import file extension: ${file.name}`);
  }

  await ensureJsZipLoaded();
  const zip = await JSZip.loadAsync(file);

  if (lowerName.endsWith('.snote')) {
    const parsedNote = await parseSnote(zip);
    const newNote = await saveParsedSnote(parsedNote, {
      metadata: {
        ...parsedNote.metadata,
        lastModified: Date.now()
      }
    });
    appendUniqueNotes([newNote]);
  } else if (await isTreeArchive(zip)) {
    await importTreeArchive(zip);
  } else {
    const parsedNotes = await parseSnotesArchive(zip);
    const existingRootItems = [...notes, ...folders].filter(
      item => !item.parentId && !item.metadata.deletedAt,
    );
    const newNotes = await saveImportedNotes(parsedNotes, existingRootItems);
    appendUniqueNotes(newNotes);
  }

  setCurrentFolderId(null);
  sortNotes();
  renderNoteList();
}

async function handleActiveNoteImport(file: File): Promise<void> {
  const note = await loadCurrentNote();
  if (!note) return;

  await ensureJsZipLoaded();
  const zip = await JSZip.loadAsync(file);
  const importedNote = await parseSnote(zip);

  await saveParsedSnoteImages(importedNote);
  note.title = importedNote.title;
  note.content = importedNote.content;
  note.settings = importedNote.settings;
  note.metadata.lastModified = Date.now();
  editorTitle.textContent = note.title;
  markdownEditor.value = note.content;
  sortNotes();
  await saveNote(note);
}

function bindFileImportInput(
  input: HTMLInputElement,
  handler: (file: File) => Promise<void>,
  label: 'file' | 'note',
): void {
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;

    try {
      await handler(file);
    } catch (error) {
      console.error(`Error importing ${label}:`, error);
      alert(`Failed to import ${label}. It may be corrupted or in the wrong format.`);
    }

    input.value = '';
  });
}

function initializeImportExportEvents(): void {
  // Export all notes
  globalExportButton.addEventListener('click', async () => {
    await exportAllNotes();
  });

  globalExportButton.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    showExportOptionsDropdown(globalExportButton, {
      archiveExtension: 'snotes',
      zipExport: (addTwoSpaceLineBreaks) => exportAllNotes({
        extension: 'zip',
        addTwoSpaceLineBreaks,
        useTitleFolderNames: true
      }),
      archiveExport: () => exportAllNotes()
    });
  });

  // Export current note
  exportNoteButton.addEventListener('click', async () => {
    await exportCurrentNote();
  });

  exportNoteButton.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    showExportOptionsDropdown(exportNoteButton, {
      archiveExtension: 'snote',
      zipExport: (addTwoSpaceLineBreaks) => exportCurrentNote({
        extension: 'zip',
        addTwoSpaceLineBreaks
      }),
      archiveExport: () => exportCurrentNote(),
      additionalActions: [
        { label: 'Save as PDF', action: exportCurrentNoteAsPdf },
        { label: 'Save as HTML', action: exportCurrentNoteAsHtml },
      ],
    });
  });

  // Global import button
  globalImportButton.addEventListener('click', () => {
    globalImportInput.click();
  });

  // Import note button
  importNoteButton.addEventListener('click', () => {
    importNoteInput.click();
  });

  bindFileImportInput(globalImportInput, handleGlobalImport, 'file');
  bindFileImportInput(importNoteInput, handleActiveNoteImport, 'note');
}

// Export functions
export {
  exportAllNotes,
  exportCurrentNote,
  exportCurrentNoteAsHtml,
  exportCurrentNoteAsPdf,
  initializeImportExportEvents
};
