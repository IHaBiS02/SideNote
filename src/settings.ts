// Import required DOM elements
import {
  markdownEditor,
  autoLineBreakButton,
  tildeReplacementButton,
  showTildeReplacementButtonCheckbox,
  legacyLineBreakModeCheckbox,
  titleSetting,
  fontSizeSetting,
  lineHeightSetting,
  sourceLineHeightSetting,
  codeLineHeightSetting,
  pinnedNoteDragDelaySetting,
  pinnedNoteDragDelayContainer,
  modeSetting,
  codeBlockHeaderCheckbox,
  wysiwygPreviewCheckbox,
  preventExtraEmptyParagraphsCheckbox,
  preventExtraEmptyParagraphsContainer,
  preventUsedImageDeletionCheckbox
} from './dom.js';

// Import state from state module
import { globalSettings, setActiveNoteId } from './state.js';
import type { GlobalSettings, Note, ThemeMode } from './types.js';
import {
  DEFAULT_PINNED_NOTE_DRAG_DELAY_MS,
  MAX_PINNED_NOTE_DRAG_DELAY_MS,
  MIN_PINNED_NOTE_DRAG_DELAY_MS,
} from './constants.js';

const DEFAULT_LINE_HEIGHT = 1.5;
const DEFAULT_SOURCE_LINE_HEIGHT = 1.2;
const DEFAULT_CODE_LINE_HEIGHT = 1.2;
const MIN_LINE_HEIGHT = 1;
const MAX_LINE_HEIGHT = 3;

const DEFAULT_SETTINGS: Readonly<GlobalSettings> = Object.freeze({
  title: 'default',
  fontSize: 12,
  lineHeight: DEFAULT_LINE_HEIGHT,
  sourceLineHeight: DEFAULT_SOURCE_LINE_HEIGHT,
  codeLineHeight: DEFAULT_CODE_LINE_HEIGHT,
  pinnedNoteDragDelayMs: DEFAULT_PINNED_NOTE_DRAG_DELAY_MS,
  wysiwygPreview: true,
  preventExtraEmptyParagraphs: true,
  legacyLineBreakMode: false,
  autoLineBreak: false,
  showTildeReplacementButton: false,
  tildeReplacement: false,
  codeBlockHeader: true,
  preventUsedImageDeletion: true,
  mode: 'system'
});

function normalizeGlobalSettings(settings: Partial<GlobalSettings> = {}): GlobalSettings {
  const normalizedSettings = {
    ...DEFAULT_SETTINGS,
    ...(settings || {})
  };
  // Remove the retired textarea-only setting from data saved by older versions.
  delete (normalizedSettings as GlobalSettings & { autoAddSpaces?: unknown }).autoAddSpaces;
  normalizedSettings.lineHeight = normalizeLineHeight(normalizedSettings.lineHeight);
  normalizedSettings.sourceLineHeight = normalizeLineHeight(
    normalizedSettings.sourceLineHeight,
    DEFAULT_SOURCE_LINE_HEIGHT,
  );
  normalizedSettings.codeLineHeight = normalizeLineHeight(
    normalizedSettings.codeLineHeight,
    DEFAULT_CODE_LINE_HEIGHT,
  );
  normalizedSettings.pinnedNoteDragDelayMs = normalizePinnedNoteDragDelay(
    normalizedSettings.pinnedNoteDragDelayMs,
  );
  return normalizedSettings;
}

function clampFiniteNumber(value: unknown, min: number, max: number, fallback: number): number {
  const numericValue = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numericValue)) return fallback;
  return Math.min(max, Math.max(min, numericValue));
}

function normalizeLineHeight(value: unknown, fallback = DEFAULT_LINE_HEIGHT): number {
  const clampedValue = clampFiniteNumber(value, MIN_LINE_HEIGHT, MAX_LINE_HEIGHT, fallback);
  return Math.round(clampedValue * 10) / 10;
}

function normalizePinnedNoteDragDelay(
  value: unknown,
  fallback = DEFAULT_PINNED_NOTE_DRAG_DELAY_MS,
): number {
  return Math.round(clampFiniteNumber(
    value,
    MIN_PINNED_NOTE_DRAG_DELAY_MS,
    MAX_PINNED_NOTE_DRAG_DELAY_MS,
    fallback,
  ));
}

function resolveEffectiveSettings(note?: Note | null): GlobalSettings {
  const effectiveSettings = normalizeGlobalSettings(globalSettings);
  const noteSettings = note?.settings || {};

  if (noteSettings.title !== undefined) effectiveSettings.title = noteSettings.title;
  if (noteSettings.fontSize !== undefined) effectiveSettings.fontSize = noteSettings.fontSize;
  if (noteSettings.lineHeight !== undefined) {
    effectiveSettings.lineHeight = normalizeLineHeight(
      noteSettings.lineHeight,
      effectiveSettings.lineHeight,
    );
  }
  if (noteSettings.sourceLineHeight !== undefined) {
    effectiveSettings.sourceLineHeight = normalizeLineHeight(
      noteSettings.sourceLineHeight,
      effectiveSettings.sourceLineHeight,
    );
  }
  if (noteSettings.codeLineHeight !== undefined) {
    effectiveSettings.codeLineHeight = normalizeLineHeight(
      noteSettings.codeLineHeight,
      effectiveSettings.codeLineHeight,
    );
  }
  if (noteSettings.codeBlockHeader !== undefined) {
    effectiveSettings.codeBlockHeader = noteSettings.codeBlockHeader;
  }

  return effectiveSettings;
}

function resolveLegacyTextProcessingSettings(
  settings: Partial<GlobalSettings> = globalSettings,
): GlobalSettings {
  const normalizedSettings = normalizeGlobalSettings(settings);
  const tildeReplacement = normalizedSettings.showTildeReplacementButton && normalizedSettings.tildeReplacement;
  if (!normalizedSettings.legacyLineBreakMode) {
    return {
      ...normalizedSettings,
      autoLineBreak: false,
      tildeReplacement
    };
  }

  return {
    ...normalizedSettings,
    tildeReplacement
  };
}

/**
 * Saves the global settings to storage.
 */
// === 설정 저장 함수 ===

function saveGlobalSettings(): void {
  // chrome.storage.local에 전역 설정 저장
  browser.storage.local.set({ globalSettings });
}

/**
 * Applies the font size to the editor and preview elements.
 * @param {number} size The font size to apply.
 */
// === UI 설정 적용 함수 ===

function applyFontSize(size: number): void {
  markdownEditor.style.fontSize = `${size}px`;
  markdownEditor.style.setProperty('--editor-font-size', `${size}px`);
}

/**
 * Applies the WYSIWYG prose and heading line spacing.
 */
function applyLineHeight(lineHeight: number): void {
  const normalizedLineHeight = normalizeLineHeight(lineHeight);
  const value = String(normalizedLineHeight);
  markdownEditor.style.setProperty('--sidenote-line-height', value);
  markdownEditor.style.setProperty('--editor-line-height', value);
  markdownEditor.style.setProperty('--editor-heading-line-height', value);
}

/** Applies the full-document plain-text editor line spacing. */
function applySourceLineHeight(lineHeight: number): void {
  const value = String(normalizeLineHeight(lineHeight, DEFAULT_SOURCE_LINE_HEIGHT));
  markdownEditor.style.setProperty('--editor-source-line-height', value);
}

/** Applies fenced code-block line spacing. */
function applyCodeLineHeight(lineHeight: number): void {
  const value = String(normalizeLineHeight(lineHeight, DEFAULT_CODE_LINE_HEIGHT));
  markdownEditor.style.setProperty('--editor-code-line-height', value);
}

function applyLineHeightSettings(
  settings: Pick<GlobalSettings, 'lineHeight' | 'sourceLineHeight' | 'codeLineHeight'>,
): void {
  applyLineHeight(settings.lineHeight);
  applySourceLineHeight(settings.sourceLineHeight);
  applyCodeLineHeight(settings.codeLineHeight);
}

function isDarkThemeMode(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  return mode === 'system'
    && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

/**
 * Applies the color mode to the document body.
 * @param {string} mode The color mode to apply.
 */
function applyMode(mode: ThemeMode): void {
  document.body.classList.toggle('dark-mode', isDarkThemeMode(mode));
}

/**
 * Updates the auto line break button text and title.
 */
// === 버튼 상태 업데이트 함수 ===

function updateAutoLineBreakButton(
  settings: GlobalSettings = normalizeGlobalSettings(globalSettings),
): void {
  // 자동 줄바꿈 버튼 아이콘 및 툴팁 업데이트
  autoLineBreakButton.hidden = !settings.legacyLineBreakMode;
  autoLineBreakButton.disabled = !settings.legacyLineBreakMode;
  autoLineBreakButton.textContent = settings.autoLineBreak ? '↩✅' : '↩❌';
  autoLineBreakButton.title = settings.autoLineBreak ? 'Auto Line Break Enabled' : 'Auto Line Break Disabled';
}

/**
 * Updates the tilde replacement checkbox state and title.
 */
function updateTildeReplacementButton(
  settings: GlobalSettings = normalizeGlobalSettings(globalSettings),
): void {
  // 틸데(~) 자동 변환 버튼 아이콘 및 툴팁 업데이트
  tildeReplacementButton.hidden = !settings.showTildeReplacementButton;
  tildeReplacementButton.disabled = !settings.showTildeReplacementButton;
  tildeReplacementButton.textContent = settings.tildeReplacement ? '~✅' : '~❌';
  tildeReplacementButton.title = settings.tildeReplacement ? 'Tilde Replacement Enabled' : 'Tilde Replacement Disabled';
}

function updateLegacyLineBreakControls(
  settings: GlobalSettings = normalizeGlobalSettings(globalSettings),
): void {
  legacyLineBreakModeCheckbox.checked = settings.legacyLineBreakMode;
  updateAutoLineBreakButton(settings);
}

function isCodeBlockHeaderEnabled(note?: Note | null): boolean {
  return resolveEffectiveSettings(note).codeBlockHeader !== false;
}

/**
 * Populates the settings form fields based on global or note-specific settings.
 * @param {boolean} isGlobal Whether to show global settings.
 * @param {object} [note] The note object (required when isGlobal is false).
 * @returns {boolean} True if form was populated, false if note not found.
 */
function populateSettingsForm(isGlobal: boolean, note?: Note | null): boolean {
  if (!isGlobal && !note) return false;

  const effectiveGlobalSettings = normalizeGlobalSettings(globalSettings);
  pinnedNoteDragDelayContainer.hidden = !isGlobal;
  preventExtraEmptyParagraphsContainer.hidden = !isGlobal;

  let scopedSettings: GlobalSettings;
  if (isGlobal) {
    scopedSettings = effectiveGlobalSettings;
    pinnedNoteDragDelaySetting.value = String(effectiveGlobalSettings.pinnedNoteDragDelayMs);
  } else {
    note!.settings = note!.settings || {};
    scopedSettings = resolveEffectiveSettings(note);
    setActiveNoteId(note!.id);
  }

  titleSetting.value = scopedSettings.title;
  fontSizeSetting.value = String(scopedSettings.fontSize);
  lineHeightSetting.value = String(scopedSettings.lineHeight);
  sourceLineHeightSetting.value = String(scopedSettings.sourceLineHeight);
  codeLineHeightSetting.value = String(scopedSettings.codeLineHeight);
  codeBlockHeaderCheckbox.checked = scopedSettings.codeBlockHeader !== false;

  wysiwygPreviewCheckbox.checked = effectiveGlobalSettings.wysiwygPreview !== false;
  preventExtraEmptyParagraphsCheckbox.checked =
    effectiveGlobalSettings.preventExtraEmptyParagraphs !== false;
  modeSetting.value = effectiveGlobalSettings.mode;
  showTildeReplacementButtonCheckbox.checked = effectiveGlobalSettings.showTildeReplacementButton;
  updateLegacyLineBreakControls(effectiveGlobalSettings);
  updateTildeReplacementButton(effectiveGlobalSettings);
  preventUsedImageDeletionCheckbox.checked = effectiveGlobalSettings.preventUsedImageDeletion;
  return true;
}

// Export functions
export {
  DEFAULT_SETTINGS,
  MIN_LINE_HEIGHT,
  MAX_LINE_HEIGHT,
  MIN_PINNED_NOTE_DRAG_DELAY_MS,
  MAX_PINNED_NOTE_DRAG_DELAY_MS,
  normalizeGlobalSettings,
  normalizeLineHeight,
  normalizePinnedNoteDragDelay,
  resolveEffectiveSettings,
  resolveLegacyTextProcessingSettings,
  saveGlobalSettings,
  applyFontSize,
  applyLineHeight,
  applySourceLineHeight,
  applyCodeLineHeight,
  applyLineHeightSettings,
  isDarkThemeMode,
  applyMode,
  updateAutoLineBreakButton,
  updateTildeReplacementButton,
  updateLegacyLineBreakControls,
  isCodeBlockHeaderEnabled,
  populateSettingsForm
};
