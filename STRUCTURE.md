# SideNote Extension Structure

This document outlines the internal structure of the SideNote browser extension, detailing the architecture, file organization, and the role of each major component and function.

## 1. Project Overview

SideNote is a browser extension that provides a note-taking interface within the browser's side panel. Markdown remains the persisted format, while Preview is a WYSIWYG document backed by a Lit/ProseMirror Web Component and can be editable or read-only. Double-clicking Preview or pressing Edit opens the complete note as plain Markdown source. The application also supports syntax highlighting, dark/light modes, image embedding, and data import/export.

## 2. File Structure

-   **`manifest.json`**: The core configuration file for the Chrome extension. It defines permissions, icons, and registers the side panel.
-   **`sidepanel.html`**: The main HTML file that defines the structure of the user interface, including all views (note list, editor, settings, etc.).
-   **`shortcut-setup.html` / `shortcut-setup.css`**: Small first-install window that explains an unassigned activation shortcut and links to the browser's shortcut settings.
-   **`sidenote-controls.css`**: Shared settings-style button skin used by both the main settings view and the shortcut setup window, including matching light/dark hover colors and control geometry.
-   **`src/`**: This directory contains the TypeScript extension runtime, organized as readable ES modules. `tsc` preserves this module layout when emitting JavaScript for browser packages.
    -   `main.ts`: The main entry point. It initializes the database, loads settings and lightweight note summaries, renders and binds the list, then schedules expired note/image cleanup after the browser has had a chance to paint.
    -   `types.ts`: Shared full-note, lightweight note-summary, settings, stored-image, and navigation types.
    -   `note-summary.ts`: Creates summary records and distinguishes summaries from hydrated notes.
    -   `vendor-loader.ts`: Deduplicated on-demand script loader for JSZip, Marked, DOMPurify, and html2pdf.
    -   `globals.d.ts`: Declarations for packaged browser/vendor globals.
    -   `database/`: Directory containing modularized IndexedDB operations:
        -   `init.ts`: Database initialization, version-3 summary-store migration, and shared instance management
        -   `notes.ts`: Atomic full-note/summary persistence and note CRUD functions
        -   `images.ts`: Image-related database operations and blob management
        -   `index.ts`: Unified entry point for backward compatibility
    -   `editor/`:
        -   `note-content-styles.ts`: Generates scoped semantic Markdown body CSS for both the ProseMirror Preview DOM and Marked standalone-export DOM. It keeps typography, lists, links, inline code, task checkboxes, images, tables, and highlight token rules in one source while adapting renderer-specific selectors.
        -   `sidenote-editor-adapter.ts`: Connects the reusable `<wysiwyg-markdown>` component to SideNote image storage, paste processing, editor modes, highlight.js syntax token ranges, and the 4.1.14-compatible Preview theme. Preview and source editing share the SideNote-owned `--editor-padding` value, while Preview body rules come from `note-content-styles.ts`.
    -   `dom.ts`: Contains typed DOM element references for all UI elements used throughout the extension.
    -   `notes.ts`: Contains the core logic for managing notes (sorting, deleting, pinning, persistent pinned-note ordering, restoring, etc.).
    -   `notes_view/`: Directory containing modularized UI rendering and view management:
        -   `view-manager.ts`: View switching and navigation management
        -   `note-renderer.ts`: Fragment-based list rendering, delegated list actions, and on-demand note hydration
        -   `pinned-note-drag.ts`: Long-press pointer controller with a fixed floating card, stable hysteresis-based drop slots, animated drop-gap placeholder, cancellation restore, and persisted pinned-note ordering
        -   `editor-mode.ts`: Editable/read-only Preview and full-document source-mode switching with `Edit`/`WYSIWYG` or `Edit`/`Preview` button labels
        -   `recycle-bin-renderer.ts`: Recycle bin rendering and management
        -   `image-modal.ts`: Centered image preview with `Ctrl+wheel` in Chrome/Firefox, Firefox touchpad-pinch capture, direct two-pointer touchscreen pinch, pointer dragging, shared close cleanup, and fresh-open reset
        -   `image-manager.ts`: Image list, usage, navigation, and deletion management
        -   `index.ts`: Unified entry point for backward compatibility
    -   `events/`: Directory containing modularized event handling:
        -   `navigation.ts`: Navigation, history, and back button functionality
        -   `editor.ts`: Note creation, autosave, mode shortcuts, image activation, and title editing
        -   `settings-events.ts`: Settings-related event listeners
        -   `import-export-events.ts`: Import/export functionality
        -   `global-events.ts`: Global keyboard events and system theme detection
        -   `index.ts`: Unified entry point that exports `initializeAllEvents()` function
    -   `history.ts`: Manages the view navigation history stack, allowing for "back" functionality.
    -   `settings.ts`: Manages global and note-specific settings, including default setting normalization and effective setting resolution.
    -   `import_export.ts`: Contains the logic for parsing `.snote` files, saving parsed imports, and packaging `.snote`/`.snotes` zip archives.
    -   `document-export.ts`: Loads its export renderers on demand, renders a sanitized note document using the shared Preview body-style generator, embeds SideNote-managed and reachable external images as Base64 data URLs, keeps HTML task checkboxes locally interactive, adds self-contained code-copy controls, and generates a directly downloadable rasterized PDF from the same DOM without invoking the print dialog.
    -   `utils.ts`: Utility functions for timestamps, filename sanitization, file downloads, scoped blob URL tracking, and image ID extraction.
    -   `text-processors.ts`: Legacy text processing utilities for markdown editing, including tilde escaping, auto line breaks, Enter key handling, and whitespace cleanup.
-   **`sidepanel.css`**: The primary stylesheet for the extension's UI. It is
    loaded after `vendor/reset.css` and `sidenote-controls.css`, then explicitly
    defines the heading, semantic margin, form-control font, and line-height
    baseline shared by Chrome and Firefox.
-   **`dark_mode.css`**: A supplementary stylesheet containing CSS variables and rules specifically for the dark mode theme.
-   **`background.ts`**: Cross-browser background source compiled to the packaged `background.js`; it opens Chrome's side panel or Firefox's sidebar from the extension action/command. On initial installation it reads the registered commands and opens the shortcut setup window only when the browser reports the activation command as unassigned.
-   **`tsconfig.extension.json`**: Strict TypeScript configuration that emits readable ES modules and `background.js` into `build/extension-runtime/`.
-   **`src/shortcut-setup.ts`**: Opens Firefox's native extension shortcut settings API or Chrome's `chrome://extensions/shortcuts` page from the setup window.
-   **`packages/wysiwyg-markdown/`**: The reusable Lit/ProseMirror editor npm workspace:
    -   `src/index.ts`: Public exports and idempotent registration of `<wysiwyg-markdown>`.
    -   `src/core/markdown.ts`: ProseMirror schema plus Markdown parser and serializer. It covers headings, emphasis, strikethrough, lists/tasks, soft breaks, fenced code, links, and images. Link serialization uses explicit `[text](destination)` syntax, including when the text and destination are identical. `linkifyPastedSlice()` links HTTP(S) clipboard text only; normal parsing keeps bare URLs plain so source edits survive mode switches.
    -   `src/core/commands.ts`: Standard history, block, and inline-format commands, including `insertSoftBreak`, empty-heading reset, and the predicate used by configurable repeated-Enter suppression in empty top-level paragraphs.
    -   `src/element/wysiwyg-markdown.ts`: Form-associated Lit custom element, ProseMirror lifecycle, source modes, events, image hooks, public API, and middle-/Ctrl-/Cmd-click link navigation.
    -   `src/element/caret-mapping.ts`: Bidirectional ProseMirror/Markdown caret position mapping and scroll centering for source/WYSIWYG transitions.
    -   `src/element/code-block-node-view.ts`: Code-block NodeView (directly editable language controls, line-number gutter, per-block copy feedback, and ProseMirror `ignoreMutation` chrome isolation) plus cached syntax-highlight decoration plugin.
    -   `src/element/node-views.ts`: Image NodeView (race-safe async resolution and blob URL lifecycle) and task list-item NodeView.
    -   `src/element/styles.ts`: Minimal component-owned layout and state CSS. Product styling is supplied by the host through `themeCss`.
    -   `src/extensions/registry.ts`: Extension validation, priority ordering, command merging, shortcuts, and input-rule plugins.
    -   `src/extensions/standard.ts`: Built-in Markdown input rules for headings, code blocks, quotes, lists, task items, and horizontal rules.
    -   `src/extensions/types.ts`: Command, shortcut, and input-rule extension contracts.
    -   `demo/`: Standalone browser demo that does not depend on SideNote storage.
    -   `tests/`: Parser/serializer, Web Component, and extension tests.
    -   `MARKDOWN_SYNTAX_TEST.md`: Complete manual test note covering every supported Markdown node and inline mark plus the WYSIWYG interaction checklist.
    -   `WYSIWYG_INPUT_BEHAVIORS.md` and `WYSIWYG_INPUT_BEHAVIORS.ko.md`: English and Korean references for built-in Markdown input rules, keyboard/mouse actions, Preview modes, and paste normalization; both are updated together.
    -   `scripts/generate-third-party-licenses.mjs`: Generates the root `LIBRARY_LICENSES.md` from the complete extension and editor runtime dependency graphs.
-   **`build.js`**: Packages the compiled editor and extension sources for Chrome and Firefox. It reads the editor bundle from `packages/wysiwyg-markdown/dist/`; generated bundles are not checked into Git.
-   **`scripts/create-amo-source-package.mjs`**: Creates the allow-listed, deterministic source ZIP used for Firefox AMO review.
-   **`build/<browser>/vendor/`**: Generated output directory containing runtime third-party browser assets plus the first-party `wysiwyg-markdown.js` bundle. There is no tracked source-level `vendor/` directory.

## 3. HTML Structure (`sidepanel.html`)

The UI is a single-page application with several distinct "views" that are shown or hidden as needed.

-   **`#list-view`**: The main screen.
    -   `#notes-list-body` lays out the current folder path and selection status above the scrolling direct-child note/folder list (`#note-list`), between the header and toolbar.
    -   The open folder heading shares centered note-title styling; inline renaming replaces it with the same `.title-input` used by notes.
    -   Contains the "New Note" button (`#new-note-button`).
    -   A toolbar with global actions: Import (`#global-import-button`), Export (`#global-export-button`), and Settings (`#global-settings-button`).
-   **`#editor-view`**: The screen for writing and viewing a single note.
    -   A header with a "Back" button (`#back-button`) and the note's title (`#editor-title`).
    -   `#markdown-editor`: A `<wysiwyg-markdown>` custom element. New notes and normal note opening start in WYSIWYG Preview mode, editable by default or read-only when configured; double-click or the Edit button opens the full document as plain Markdown source. Its public `value` remains a Markdown string.
    -   A toolbar with buttons for toggling the view and note-specific import/export/settings. The view button uses `Edit`/`WYSIWYG` when editable WYSIWYG Preview is enabled and `Edit`/`Preview` for the read-only renderer.
-   **`#settings-view`**: The screen for configuring settings.
    -   Can be accessed globally (from list view) or for a specific note (from editor view).
    -   Controls for UI Mode (Light/Dark), Title behavior, Font Size, independent WYSIWYG, Plain Text, and Code Block Line Spacing (`1.0`–`3.0`), and the global-only **Prevent Extra Empty Paragraphs** preference. Every settings checkbox, selection field, and number input has a native hover tooltip describing its effect, scope, limits, and defaults where applicable, with one sentence per line. Font size and all three spacing values support global values plus note-specific overrides.
    -   Checkbox for "Prevent deletion of used images".
    -   Legacy controls for adding two trailing spaces to pasted lines and tilde escaping.
    -   Buttons to navigate to Image Management, Recycle Bin, and Licenses pages.
-   **`#license-view`**: Displays the generated `LIBRARY_LICENSES.md`, which contains extension and WYSIWYG editor runtime dependency notices.
-   **`#recycle-bin-view`**: Displays a list of deleted items (`#deleted-items-list`), both notes and images, with options to restore or delete them permanently. Includes an "Empty Recycle Bin" button.
-   **`#image-management-view`**: Displays a list of all images (`#image-list`) with usage information and deletion controls.

## 4. TypeScript Extension Logic

### Core Concepts & State Management

-   **State Variables**:
    -   `notes`: An array of lightweight `NoteSummary` records at startup. An entry is replaced in place by its full `Note` after the note is opened or another body-dependent operation loads it. Pinned notes may include `pinOrder`; older records fall back to `pinnedAt`.
    -   `deletedNotes`: The same summary-or-hydrated representation for notes in the recycle bin.
    -   `activeNoteId`: Stores the `id` of the note currently being edited.
    -   `globalSettings`: An object holding all global application settings, including WYSIWYG `lineHeight` (default `1.5`), `sourceLineHeight` and `codeLineHeight` (default `1.2`), `pinnedNoteDragDelayMs` (default `350`, range `100`–`2000`), `wysiwygPreview` (default `true`) for editable versus read-only Preview, and `preventExtraEmptyParagraphs` (default `true`).
    -   `isPreview`: A boolean flag to track if the editor is in "Preview" or "Edit" mode.
    -   Navigation history is managed through the `history.ts` module.
-   **Data Persistence**:
    -   Full notes live in IndexedDB `notes`, list/recycle metadata lives in the derived `noteSummaries` store, and images live in `images`. The image store has a non-unique `deletedAt` index so maintenance can enumerate deleted image IDs without cloning Blob values. Saving, deleting, restoring, or permanently removing a note updates both note stores atomically.
    -   `chrome.storage.local` stores `globalSettings` and is also used for the one-time migration of old note data.
    -   Startup runs through `bootstrap()` so storage load and migration complete before the list renders. Cleanup is deliberately scheduled after the initial paint and does not delay opening the list.

### Function Breakdown

#### Initialization & Data Management (`main.ts`, `src/database/`)

-   **`bootstrap()`**: Runs IndexedDB initialization, settings/summary load and migration, initial list rendering, and event binding; `scheduleStartupMaintenance()` then defers expired note/image cleanup until after a paint opportunity.
-   **`initDB()`**: Initializes IndexedDB version 5 with `notes`, `noteSummaries`, `folders`, and `images`; upgrading from version 2 backfills summaries from existing full notes, upgrading from version 3 adds the image `deletedAt` index, and upgrading to version 5 assigns existing notes to the root and adds summary image references (located in `src/database/init.ts`).
-   **`loadAndMigrateData()`**: Migrates legacy `chrome.storage.local` notes when necessary, then reads only `noteSummaries` for the initial active/recycle lists.
-   **`saveNote()` / `getNote()` / `getAllNoteSummaries()` / `getAllNotes()` / etc.**: Note persistence functions. Normal list startup uses summaries; body-dependent features explicitly fetch full notes.
-   **`saveImage()` / `getImage()` / `deleteImage()` / etc.**: Async image CRUD operations in `src/database/images.ts`; `getDeletedImageIdsFromDB()` uses an index key cursor for cleanup paths that do not need image data.
-   **`sortNotes()`**: Keeps pinned notes first using persisted `pinOrder` (or legacy `pinnedAt`) and sorts regular notes by `lastModified`.
-   **`cleanupDeletedNotes()` / `cleanupDeletedImages()`**: Automatically and permanently deletes items from the recycle bin that are older than 30 days. Image cleanup queries only indexed primary keys and does not read stored Blob values.
    -   Note operations mutate state and persist through the database layer. UI refreshes are handled by the event or view caller rather than by `src/notes.ts`.

#### View Management (`src/notes_view/`, `history.ts`, `src/events/`)

-   **`showListView()` / `showEditorView()` / `showSettingsView()` / etc.**: A set of functions in `src/notes_view/view-manager.ts` that control UI visibility. They now accept an `addToHistory` parameter and will call `pushToHistory` to record the navigation change.
-   **`pushToHistory()` / `popFromHistory()` / etc.**: Functions in `history.ts` for managing the `navigationHistory` stack.
-   **`goBack()`**: A function in `src/events/navigation.ts` that is triggered by non-folder back buttons or the Escape key. It uses the `navigationHistory` to return the user to the previously visited view.
-   **Back buttons (Context Menu)**: Right-clicking any back button, including the folder back button, opens the shared navigation history dropdown. Root lists appear as `Notes`; folder lists use their current folder names. Selecting an entry restores that view without adding history. Ordinary folder back-button clicks still open the immediate parent.
-   **`navigateToState(state)`**: Navigates to a specific view state based on the provided state object.
-   **History Dropdown Management**: Functions in `src/events/navigation.ts` to show, populate, and refresh the navigation history dropdown.

#### Note List (`src/notes_view/`, `src/events/`)

-   **`renderNoteList()`**: Builds every row in one `DocumentFragment`, replaces the list children once, and uses one delegated list click handler for open/pin/delete actions (located in `src/notes_view/note-renderer.ts`).
-   **Pinned-note drag ordering**: Holding a pinned row for the global `pinnedNoteDragDelayMs` duration (350ms by default) activates `pinned-note-drag.ts`. The global settings view allows 100–2000ms; note-specific settings do not expose or override it. The grabbed row becomes a slightly inset, rounded fixed card that follows the pointer, while a separate animated placeholder moves through the pinned section and opens the current drop gap. Keeping the captured row at one DOM position until `pointerup` prevents Chromium from ending the drag when reordering or leaving the original row. Drop slots are calculated from stable row-center snapshots with a 10px hysteresis zone, and the placeholder DOM node moves only when the selected slot changes, preventing its opening animation from repeatedly restarting at a boundary. A completed drop replaces the placeholder and `reorderItems()` saves parent-scoped normalized positions to IndexedDB; pointer cancellation or window blur restores the original position. Short taps and movements made before activation preserve normal click and scroll behavior.
-   **`newNoteButton` (Event Listener)**: Creates a new, empty note object and opens it (handled in `src/events/editor.ts`).
-   **`deleteNote(noteId)`**: Moves a note to the recycle bin by adding a `deletedAt` timestamp.
-   **`togglePin(noteId)`**: Toggles the pin status of a note.
-   **`emptyRecycleBin()`**: Empties the recycle bin after two-step confirmation (handled in `src/events/settings-events.ts`); deleted image IDs come from the key-only `deletedAt` index scan.

#### Editor (`src/notes_view/`, `src/events/`)

-   **`openNote(noteId, inEditMode, addToHistory)`**: Asynchronously fetches the full note when the list entry is still a summary, hydrates it in place, populates the editor, and records the action in navigation history (located in `src/notes_view/note-renderer.ts`).
-   **`markdownEditor` (Event Listeners)** (handled in `src/events/editor.ts`):
    -   `input`: Updates the note content and metadata on every keystroke.
    -   WYSIWYG paste hooks save images to IndexedDB and apply enabled legacy text formatting through `src/editor/sidenote-editor-adapter.ts`.
    -   `keydown`: WYSIWYG `Enter` continues bullet and ordered lists with the next item. With the global `preventExtraEmptyParagraphs` setting enabled (default), it is consumed in an already empty top-level paragraph to avoid a non-serializable extra block; disabling the setting restores normal repeated-Enter behavior. `Tab`/`Shift+Tab` changes the current list-item nesting level, and `Shift+Enter` inserts a single inline soft break inside the current list item or block; the full-document source editor retains `Shift+Enter` preview switching.
    -   `image-activate`: Opens the SideNote image modal using the display URL supplied by the component.
    -   Custom title editing: `Enter` or `Escape` commits the title input; `Escape` is consumed before global back navigation so the note stays open.
-   **`getPreviewModeButtonLabel()` / `applyEditorDisplayMode()` / `togglePreview()`**: Uses the same custom element for editable WYSIWYG and read-only Preview, selected by the global `wysiwygPreview` setting, switches Edit to full-document Markdown source mode, and labels the source-mode return button `WYSIWYG` or `Preview` accordingly (located in `src/notes_view/editor-mode.ts`).
-   **Image integration**: The component resolves stored images through the adapter, emits `image-activate` for modal opening, and exposes `scrollToImage()` so image management can navigate without reaching into the component Shadow DOM. The host modal initially fits and centers each image. A capture-phase, non-passive `window` listener registered when `image-modal.ts` loads handles `Ctrl+wheel` in both browser families and Firefox's synthetic touchpad-pinch wheel events. Chromium extension Side Panels may consume physical touchpad pinch before it reaches the DOM, so that gesture is not supported there. Direct touchscreen input tracks two Pointer Events to zoom from their distance and pan from their moving centroid; mouse and single-touch dragging remain available. Backdrop and `Escape` close through the same state-clearing function, and reopening starts from the fitted center.

#### Settings & Recycle Bin (`settings.ts`, `src/notes_view/`, `src/events/`)

-   **Settings Listeners**: Update `globalSettings` or note-specific settings (handled in `src/events/settings-events.ts`).
-   **Line-height applicators**: `applyLineHeight()`, `applySourceLineHeight()`, and `applyCodeLineHeight()` update the WYSIWYG, plain-text source, and fenced-code CSS variables independently. `applyLineHeightSettings()` applies the effective trio when a note opens or SideNote starts.
-   **`applyMode(mode)`**: Toggles the `dark-mode` class on the `<body>`.
-   **`renderDeletedItemsList()`**: Combines the in-memory deleted-note summaries with deleted images loaded when the recycle-bin view is opened, sorts them by deletion date, and renders restore/permanent-delete controls (located in `src/notes_view/recycle-bin-renderer.ts`).
-   **`renderImagesList()`**: Loads full active note bodies only when image management is opened, then renders image usage and delete controls. Usage detection is based on exact Markdown image references extracted from note content (located in `src/notes_view/image-manager.ts`).
-   **`restoreNote(noteId)` / `restoreImage(id)`**: Moves an item from the recycle bin back to the active state.
-   **`deleteNotePermanently(noteId)` / `deleteImagePermanently(id)`**: Removes an item permanently from storage.

#### Import & Export (`import_export.ts`, `src/events/`)

-   **Export Buttons**: Left-click packages one or all notes into a `.snote` or `.snotes` zip file. Right-click opens an export format dropdown with `.zip` above `.snote`/`.snotes`. Right-clicking the `.zip` option inserts original Markdown and Markdown with two-space line breaks options above the `.zip` row. The current-note menu additionally offers **Save as PDF** and **Save as HTML**. All-notes `.zip` exports use sanitized note titles as folder names, while `.snotes` keeps note IDs for compatibility. Shared helpers in `src/import_export.ts` write note content (`note.md`), metadata (`metadata.json`), associated images, and an all-notes root manifest that maps folders to displayed order, pinned state, and pinned order.
-   **Standalone documents**: `src/document-export.ts` requests Marked and DOMPurify only when HTML/PDF export starts, and requests html2pdf only for PDF. It sanitizes and highlights the document, shares Preview body styles, embeds images as Base64, preserves local HTML checkbox/copy interactions, and produces a rasterized A4 PDF without a print dialog or remote service.
-   **Archive import/export**: `src/events/import-export-events.ts` requests JSZip only when an import or archive export action actually runs. Exporting all notes is another explicit body-dependent operation and reads the full active-note records in displayed summary order.
-   **Import Buttons**: Unzip a `.snote` or `.snotes` file and parse metadata/content/images without saving first. Manifest-based `.snotes` imports preserve their internal display order and pinned state. Imported pinned positions are normalized after the existing pinned range to prevent `pinOrder` collisions; imported regular timestamps are assigned a unique descending range above existing regular notes. Legacy `.snotes` files without a manifest remain supported.

## 5. Packaged Runtime Assets (`build/<browser>/vendor/`)

`build.js` copies the exact locked browser assets below into each extension
package. Most are third-party libraries from `node_modules`; the editor bundle
is first-party generated code and is listed separately. JSZip, Marked,
DOMPurify, and html2pdf remain packaged locally for offline operation but are
injected by `src/vendor-loader.ts` only when their feature is invoked;
highlight.js remains an initial editor dependency.

-   **`marked.min.js`**: Renders the bundled generated license Markdown and parses Markdown for standalone note export.
-   **`dompurify.min.js`**: Sanitizes the license view and standalone exported note documents.
-   **`highlight.min.js`**: Highlights editable Preview code and standalone exported code blocks.
-   **`html2pdf.bundle.min.js`**: Bundled html2pdf.js, html2canvas, jsPDF, and DOMPurify runtime used for direct local PDF generation.
-   **`html2pdf.bundle.min.js.LICENSE.txt`**: Upstream distribution notices kept beside the minified PDF bundle.
-   **`jszip.min.js`**: A library for creating, reading, and editing `.zip` files, used for the import/export functionality.
-   **`browser-polyfill.min.js`**: WebExtension browser API Polyfill for cross-browser compatibility.
-   **`reset.css`**: Removes browser UA styling differences before SideNote's explicit baseline is applied.

### First-party generated asset

-   **`wysiwyg-markdown.js`**: Self-contained Lit/ProseMirror Web Component bundle generated from `packages/wysiwyg-markdown/src/`. Code tokens use the local highlight.js runtime and Atom One color variables without replacing editable DOM. Multi-line code uses a separate non-editable gutter whose line boxes and spacing mirror the editable code body and the 4.1.14 layout; single-line code hides it so copied and saved code remains clean.

The root `npm run build` command first regenerates the combined extension/editor
dependency notices and builds the editor workspace. It then compiles
`background.ts` and `src/**/*.ts` into readable JavaScript under
`build/extension-runtime/`, copies that runtime, the editor bundle, and
`LIBRARY_LICENSES.md` into the Chrome and Firefox outputs, and creates the
allow-listed AMO reviewer source ZIP. The repository therefore has one lockfile,
one build command, and no manual synchronization step.

## Folder hierarchy (5.0.0)

- `src/list-order.ts`: Shared list comparison and timestamp ceiling used by imports and moves.
- `src/folder-model.ts`: Body-free child listing, iterative folder date aggregation, move validation, subtree discovery.
- `src/folders.ts`: Folder/item mutations, current-list queries, deletion groups and restoration.
- `src/database/tree.ts`: Atomic edits across notes, summaries, folders and image cleanup; publishes committed snapshots.
- `src/folder-archive.ts`: v2 archive hierarchy, validation and fresh item/image IDs.

The renderer combines direct-child note summaries and folders. It manages one-pin-section
selection and passes selected IDs plus folder/header targets to the existing pointer
controller. Header drops inherit the containing folder's pin state. List history stores
`folderId`; returning from the editor restores its containing list. Startup reads folder
metadata along with summaries. Autosave updates ancestor dates in the same transaction.
See [FOLDER_IMPLEMENTATION.md](FOLDER_IMPLEMENTATION.md) for migration and runtime details.
