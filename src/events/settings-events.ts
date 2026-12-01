// Import DOM elements for settings
import {
  settingsButton,
  globalSettingsButton,
  licensesButton,
  recycleBinButton,
  imageManagementButton,
  emptyRecycleBinButton,
  titleSetting,
  fontSizeSetting,
  lineHeightSetting,
  sourceLineHeightSetting,
  codeLineHeightSetting,
  pinnedNoteDragDelaySetting,
  modeSetting,
  autoLineBreakButton,
  tildeReplacementButton,
  showTildeReplacementButtonCheckbox,
  legacyLineBreakModeCheckbox,
  codeBlockHeaderCheckbox,
  wysiwygPreviewCheckbox,
  preventExtraEmptyParagraphsCheckbox,
  preventUsedImageDeletionCheckbox,
  licenseContent,
  editorTitle,
  markdownEditor
} from '../dom.js';

// Import functions from other modules
import { emptyRecycleBin, sortNotes } from '../notes.js';
import {
  showSettingsView,
  showLicenseView,
  showRecycleBinView,
  showImageManagementView,
  renderDeletedItemsList
} from '../notes_view/index.js';
import {
  saveGlobalSettings,
  applyFontSize,
  applyLineHeight,
  applySourceLineHeight,
  applyCodeLineHeight,
  applyMode,
  MIN_LINE_HEIGHT,
  MAX_LINE_HEIGHT,
  MIN_PINNED_NOTE_DRAG_DELAY_MS,
  MAX_PINNED_NOTE_DRAG_DELAY_MS,
  normalizeLineHeight,
  normalizePinnedNoteDragDelay,
  updateAutoLineBreakButton,
  updateTildeReplacementButton,
  updateLegacyLineBreakControls,
  populateSettingsForm
} from '../settings.js';
import { saveNote } from '../database/index.js';
import { createDropdown } from '../ui-helpers.js';
import { deriveDefaultNoteTitle } from '../utils.js';
import { ensureMarkdownRenderersLoaded } from '../vendor-loader.js';

// Import state from state module
import {
  globalSettings,
  isGlobalSettings,
  getLoadedNote,
  setIsGlobalSettings
} from '../state.js';
import type { GlobalSettings, Note, NoteSettings, ThemeMode } from '../types.js';

type LineHeightSettingKey = 'lineHeight' | 'sourceLineHeight' | 'codeLineHeight';
type GlobalBooleanSettingKey = {
  [K in keyof GlobalSettings]: GlobalSettings[K] extends boolean ? K : never;
}[keyof GlobalSettings];

async function updateScopedSetting<K extends keyof NoteSettings>(
  settingKey: K,
  value: NonNullable<NoteSettings[K]>,
  hooks: {
    onGlobal?: () => void;
    onNote?: (note: Note) => void;
  } = {},
): Promise<void> {
  if (isGlobalSettings) {
    globalSettings[settingKey] = value;
    hooks.onGlobal?.();
    saveGlobalSettings();
    return;
  }

  const note = getLoadedNote();
  if (!note) return;

  note.settings = note.settings || {};
  note.settings[settingKey] = value;
  note.metadata.lastModified = Date.now();
  hooks.onNote?.(note);
  sortNotes();
  await saveNote(note);
}

function registerLineHeightSetting(
  input: HTMLInputElement,
  settingKey: LineHeightSettingKey,
  applyValue: (value: number) => void,
): void {
  input.addEventListener('input', async () => {
    const parsedValue = Number.parseFloat(input.value);
    if (
      !Number.isFinite(parsedValue)
      || parsedValue < MIN_LINE_HEIGHT
      || parsedValue > MAX_LINE_HEIGHT
    ) {
      return;
    }

    const value = normalizeLineHeight(parsedValue);
    await updateScopedSetting(settingKey, value, {
      onGlobal: () => applyValue(value),
      onNote: () => applyValue(value),
    });
  });
}

function bindGlobalCheckbox(
  checkbox: HTMLInputElement,
  key: GlobalBooleanSettingKey,
  options: {
    onlyWhenGlobal?: boolean;
    onChange?: (value: boolean) => void;
  } = {},
): void {
  checkbox.addEventListener('change', () => {
    if (options.onlyWhenGlobal && !isGlobalSettings) return;
    const value = checkbox.checked;
    globalSettings[key] = value;
    options.onChange?.(value);
    saveGlobalSettings();
  });
}

function bindGlobalToggleButton(
  button: HTMLButtonElement,
  key: GlobalBooleanSettingKey,
  onToggle: () => void,
): void {
  button.addEventListener('click', () => {
    globalSettings[key] = !globalSettings[key];
    onToggle();
    saveGlobalSettings();
  });
}

async function handleLicensesClick(): Promise<void> {
  try {
    await ensureMarkdownRenderersLoaded();
    const response = await fetch('LIBRARY_LICENSES.md');
    if (!response.ok) {
      throw new Error(`Failed to load LIBRARY_LICENSES.md: ${response.status}`);
    }
    const text = await response.text();
    const dirtyHtml = marked.parse(text);
    licenseContent.innerHTML = DOMPurify.sanitize(dirtyHtml);
    showLicenseView();
  } catch (error) {
    console.error('Failed to open library licenses:', error);
  }
}

function handleEmptyRecycleBinClick(e: MouseEvent): void {
  e.stopPropagation();

  createDropdown({
    className: 'confirmation-dropdown',
    populate: (dropdown) => {
      const eraseAction = document.createElement('div');
      eraseAction.textContent = 'Erase All Notes';
      eraseAction.classList.add('delete-action');

      const handleFirstClick = (event: MouseEvent): void => {
        event.stopPropagation();

        const confirmAction = document.createElement('div');
        confirmAction.textContent = 'Are you sure?';
        confirmAction.classList.add('delete-action', 'confirm');

        confirmAction.addEventListener('click', async () => {
          await emptyRecycleBin();
          renderDeletedItemsList();
          dropdown.remove();
        });

        dropdown.insertBefore(confirmAction, eraseAction);
        eraseAction.removeEventListener('click', handleFirstClick);
      };

      eraseAction.addEventListener('click', handleFirstClick);
      dropdown.appendChild(eraseAction);
    },
  });
}

// === Settings Event Listeners ===

function initializeSettingsEvents(): void {
  // Open note settings
  settingsButton.addEventListener('click', () => {
    setIsGlobalSettings(false);
    const note = getLoadedNote();
    populateSettingsForm(false, note);
    showSettingsView();
  });

  // Open global settings
  globalSettingsButton.addEventListener('click', () => {
    setIsGlobalSettings(true);
    populateSettingsForm(true);
    showSettingsView();
  });

  licensesButton.addEventListener('click', handleLicensesClick);
  recycleBinButton.addEventListener('click', () => showRecycleBinView());
  imageManagementButton.addEventListener('click', () => showImageManagementView());
  emptyRecycleBinButton.addEventListener('click', handleEmptyRecycleBinClick);

  // Mode setting change
  modeSetting.addEventListener('change', () => {
    const value = modeSetting.value as ThemeMode;
    globalSettings.mode = value;
    saveGlobalSettings();
    applyMode(value);
  });

  // Title setting change
  titleSetting.addEventListener('change', async () => {
    const value = titleSetting.value;
    await updateScopedSetting('title', value, {
      onNote: (note) => {
        if (value === 'default') {
          note.title = deriveDefaultNoteTitle(note.content);
          editorTitle.textContent = note.title;
        }
      },
    });
  });

  // Font size setting change
  fontSizeSetting.addEventListener('input', async () => {
    const value = parseInt(fontSizeSetting.value, 10);
    if (isNaN(value) || value < 1) {
      return;
    }

    await updateScopedSetting('fontSize', value, {
      onNote: () => applyFontSize(value),
    });
  });

  registerLineHeightSetting(lineHeightSetting, 'lineHeight', applyLineHeight);
  registerLineHeightSetting(
    sourceLineHeightSetting,
    'sourceLineHeight',
    applySourceLineHeight,
  );
  registerLineHeightSetting(codeLineHeightSetting, 'codeLineHeight', applyCodeLineHeight);

  // This affects note-list interaction only and is intentionally global-only.
  pinnedNoteDragDelaySetting.addEventListener('input', () => {
    if (!isGlobalSettings) return;

    const parsedValue = Number.parseInt(pinnedNoteDragDelaySetting.value, 10);
    if (
      !Number.isFinite(parsedValue)
      || parsedValue < MIN_PINNED_NOTE_DRAG_DELAY_MS
      || parsedValue > MAX_PINNED_NOTE_DRAG_DELAY_MS
    ) {
      return;
    }

    globalSettings.pinnedNoteDragDelayMs = normalizePinnedNoteDragDelay(parsedValue);
    saveGlobalSettings();
  });

  // Code block header setting
  codeBlockHeaderCheckbox.addEventListener('change', async () => {
    const value = codeBlockHeaderCheckbox.checked;
    await updateScopedSetting('codeBlockHeader', value);
    markdownEditor.showCodeBlockHeader = value;
  });

  // Choose whether Preview is directly editable or read-only. Both options
  // use the same WYSIWYG renderer so their layout and theme remain identical.
  bindGlobalCheckbox(wysiwygPreviewCheckbox, 'wysiwygPreview');

  // This keyboard interaction preference is global-only and applies to the
  // currently open editor immediately.
  bindGlobalCheckbox(preventExtraEmptyParagraphsCheckbox, 'preventExtraEmptyParagraphs', {
    onlyWhenGlobal: true,
    onChange: (value) => {
      markdownEditor.preventExtraEmptyParagraphs = value;
    },
  });

  bindGlobalCheckbox(legacyLineBreakModeCheckbox, 'legacyLineBreakMode', {
    onChange: () => updateLegacyLineBreakControls(),
  });
  bindGlobalToggleButton(autoLineBreakButton, 'autoLineBreak', updateAutoLineBreakButton);

  bindGlobalCheckbox(showTildeReplacementButtonCheckbox, 'showTildeReplacementButton', {
    onChange: () => updateTildeReplacementButton(),
  });
  bindGlobalToggleButton(tildeReplacementButton, 'tildeReplacement', updateTildeReplacementButton);

  bindGlobalCheckbox(preventUsedImageDeletionCheckbox, 'preventUsedImageDeletion');
}

// Export functions
export {
  initializeSettingsEvents
};
