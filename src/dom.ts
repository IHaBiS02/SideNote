// === 메인 뷰 요소 ===
import type { WysiwygMarkdownElement } from '../packages/wysiwyg-markdown/src/index.js';

const listView = document.getElementById('list-view') as HTMLDivElement;
const editorView = document.getElementById('editor-view') as HTMLDivElement;
const noteList = document.getElementById('note-list') as HTMLUListElement;
const newNoteButton = document.getElementById('new-note-button') as HTMLButtonElement;
const backButton = document.getElementById('back-button') as HTMLButtonElement;
const folderHeader = document.getElementById('folder-header') as HTMLDivElement | null;
const folderBackButton = document.getElementById('folder-back-button') as HTMLButtonElement | null;
const notesListTitle = document.getElementById('notes-list-title') as HTMLHeadingElement | null;
const folderPath = document.getElementById('folder-path') as HTMLDivElement | null;
const folderStatus = document.getElementById('folder-status') as HTMLDivElement | null;
// === 에디터 관련 요소 ===
const editorTitle = document.getElementById('editor-title') as HTMLHeadingElement;
const markdownEditor = document.getElementById('markdown-editor') as WysiwygMarkdownElement;
const toggleViewButton = document.getElementById('toggle-view-button') as HTMLButtonElement;
// === 설정 및 라이선스 뷰 요소 ===
const settingsView = document.getElementById('settings-view') as HTMLDivElement;
const settingsButton = document.getElementById('settings-button') as HTMLButtonElement;
const globalSettingsButton = document.getElementById('global-settings-button') as HTMLButtonElement;
const settingsBackButton = document.getElementById('settings-back-button') as HTMLButtonElement;
const licensesButton = document.getElementById('licenses-button') as HTMLButtonElement;
const licenseView = document.getElementById('license-view') as HTMLDivElement;
const licenseBackButton = document.getElementById('license-back-button') as HTMLButtonElement;
const licenseContent = document.getElementById('license-content') as HTMLDivElement;
// === 노트 설정 요소 ===
const titleSetting = document.getElementById('title-setting') as HTMLSelectElement;
const fontSizeSetting = document.getElementById('font-size-setting') as HTMLInputElement;
const lineHeightSetting = document.getElementById('line-height-setting') as HTMLInputElement;
const sourceLineHeightSetting = document.getElementById('source-line-height-setting') as HTMLInputElement;
const codeLineHeightSetting = document.getElementById('code-line-height-setting') as HTMLInputElement;
const pinnedNoteDragDelaySetting = document.getElementById('pinned-note-drag-delay-setting') as HTMLInputElement;
const pinnedNoteDragDelayContainer = document.getElementById('pinned-note-drag-delay-container') as HTMLDivElement;
const modeSetting = document.getElementById('mode-setting') as HTMLSelectElement;
const autoLineBreakButton = document.getElementById('auto-line-break-button') as HTMLButtonElement;
const tildeReplacementButton = document.getElementById('tilde-replacement-button') as HTMLButtonElement;
const showTildeReplacementButtonCheckbox = document.getElementById('show-tilde-replacement-button-checkbox') as HTMLInputElement;
const legacyLineBreakModeCheckbox = document.getElementById('legacy-line-break-mode-checkbox') as HTMLInputElement;
const codeBlockHeaderCheckbox = document.getElementById('code-block-header-checkbox') as HTMLInputElement;
const wysiwygPreviewCheckbox = document.getElementById('wysiwyg-preview-checkbox') as HTMLInputElement;
const preventExtraEmptyParagraphsCheckbox = document.getElementById('prevent-extra-empty-paragraphs-checkbox') as HTMLInputElement;
const preventExtraEmptyParagraphsContainer = document.getElementById('prevent-extra-empty-paragraphs-setting') as HTMLDivElement;
// === 가져오기/내보내기 요소 ===
const globalExportButton = document.getElementById('global-export-button') as HTMLButtonElement;
const globalImportButton = document.getElementById('global-import-button') as HTMLButtonElement;
const globalImportInput = document.getElementById('global-import-input') as HTMLInputElement;
const exportNoteButton = document.getElementById('export-note-button') as HTMLButtonElement;
const importNoteButton = document.getElementById('import-note-button') as HTMLButtonElement;
const importNoteInput = document.getElementById('import-note-input') as HTMLInputElement;
// === 휴지통 관련 요소 ===
const recycleBinButton = document.getElementById('recycle-bin-button') as HTMLButtonElement;
const recycleBinView = document.getElementById('recycle-bin-view') as HTMLDivElement;
const recycleBinBackButton = document.getElementById('recycle-bin-back-button') as HTMLButtonElement;
// === 이미지 관리 요소 ===
const imageManagementButton = document.getElementById('image-management-button') as HTMLButtonElement;
const imageManagementView = document.getElementById('image-management-view') as HTMLDivElement;
const imageManagementBackButton = document.getElementById('image-management-back-button') as HTMLButtonElement;
const imageList = document.getElementById('image-list') as HTMLUListElement;
const deletedItemsList = document.getElementById('deleted-items-list') as HTMLUListElement;
const emptyRecycleBinButton = document.getElementById('empty-recycle-bin-button') as HTMLButtonElement;
const preventUsedImageDeletionCheckbox = document.getElementById('prevent-used-image-deletion-checkbox') as HTMLInputElement;

// Export all DOM elements
export {
  listView,
  editorView,
  noteList,
  newNoteButton,
  backButton,
  folderHeader,
  folderBackButton,
  notesListTitle,
  folderPath,
  folderStatus,
  editorTitle,
  markdownEditor,
  toggleViewButton,
  settingsView,
  settingsButton,
  globalSettingsButton,
  settingsBackButton,
  licensesButton,
  licenseView,
  licenseBackButton,
  licenseContent,
  titleSetting,
  fontSizeSetting,
  lineHeightSetting,
  sourceLineHeightSetting,
  codeLineHeightSetting,
  pinnedNoteDragDelaySetting,
  pinnedNoteDragDelayContainer,
  modeSetting,
  autoLineBreakButton,
  tildeReplacementButton,
  showTildeReplacementButtonCheckbox,
  legacyLineBreakModeCheckbox,
  codeBlockHeaderCheckbox,
  wysiwygPreviewCheckbox,
  preventExtraEmptyParagraphsCheckbox,
  preventExtraEmptyParagraphsContainer,
  globalExportButton,
  globalImportButton,
  globalImportInput,
  exportNoteButton,
  importNoteButton,
  importNoteInput,
  recycleBinButton,
  recycleBinView,
  recycleBinBackButton,
  imageManagementButton,
  imageManagementView,
  imageManagementBackButton,
  imageList,
  deletedItemsList,
  emptyRecycleBinButton,
  preventUsedImageDeletionCheckbox
};
