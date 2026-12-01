# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Project Overview

SideNote is a Chrome/Firefox browser extension that provides a simple note-taking interface in the browser's side panel. It supports Markdown editing with live preview, syntax highlighting, dark/light modes, and import/export functionality.

## Development Commands

Development uses Node.js and npm on Windows, macOS, or Linux. Run the commands below from the repository root.

### Build
```bash
npm run build
```
Builds the editor workspace and TypeScript extension runtime, then creates Chrome and Firefox packages in
`build/chrome-*.zip` and `build/firefox-*.zip`, plus the Firefox reviewer source
archive at `build/sidenote-*-source.zip`.

### Firefox Release Source
```bash
npm run release:amo
```
Compatibility alias for `npm run build`.

### Clean Build Directory
```bash
npm run clean
```

### Test
```bash
npm test          # vitest watch mode
npm run test:run  # single run
```
Runs the editor tests followed by the extension unit/integration tests using
Vitest, jsdom, and fake-indexeddb.

### Type Check
```bash
npm run typecheck
```
Checks both the SideNote extension runtime and the editor workspace.

### Install Dependencies
```bash
npm install
```

**Note**: Keep shared development scripts cross-platform. Prefer Node.js APIs and portable npm tools over operating-system-specific shell commands.

## Architecture

### Data Storage
- **IndexedDB**: Primary storage for notes, folders, and images
  - `folders` object store: Parent links, pin order, own and derived modification dates; v5 also adds root `parentId` and image reference IDs to existing note summaries
  - `notes` object store: Full Markdown note content, metadata, settings
  - `noteSummaries` object store: Derived title/ID/pin/recycle metadata used for startup lists; version 3 backfills existing notes
  - `images` object store: Embedded image blobs with a version-4 `deletedAt` index for key-only cleanup scans
- **chrome.storage.local**: Global settings only (migrated from for notes)

### Core Modules
- **src/main.ts**: Entry point; renders the summary-based list before scheduling recycle-bin/image cleanup after the first paint opportunity
- **src/note-summary.ts**: Creates lightweight summary records and identifies hydrated full notes
- **src/vendor-loader.ts**: Loads JSZip, Marked, DOMPurify, and html2pdf only when their features are used
- **src/folder-model.ts**, **src/folders.ts**: Parent-scoped listing, folder dates, move/pin/trash/restore rules; exiting inherits the containing folder's pin state
- **src/list-order.ts**: Shared comparison and batch timestamp calculation
- **src/folder-archive.ts**: Version-2 tree backups with parent/image ID remapping
- **src/types.ts**: Shared note, settings, image, and navigation types
- **src/globals.d.ts**: Types for packaged browser globals and reviewer-safe vendor scripts
- **src/state.ts**: Centralized state management; list entries begin as summaries and are hydrated in place when opened
- **src/constants.ts**: Shared constants (`THIRTY_DAYS_MS`, etc.)
- **src/dom.ts**: Typed DOM element references and selections
- **src/utils.ts**: Utility functions (timestamps, file handling, blob URL tracking)
- **src/ui-helpers.ts**: Shared UI utilities (`createDropdown`)
- **src/settings.ts**: Global settings management, theme, and `populateSettingsForm`
- **src/notes.ts**: Note data operations (CRUD, sorting, pin/unpin, persistent pinned ordering) across summary/full state entries
- **src/history.ts**: Navigation history management
- **src/text-processors.ts**: Plain-text paste processing (tilde escaping and
  optional legacy two-space line breaks)
- **src/import_export.ts**: .snote/.snotes file processing
- **src/document-export.ts**: On-demand self-contained current-note HTML export with
  embedded local/external images and code-copy controls, plus direct rasterized
  PDF generation
- **src/shortcut-setup.ts**: Opens the browser's extension shortcut settings
  from the first-install setup popup
- **sidenote-controls.css**: Shared settings-style button appearance for the
  side panel and shortcut setup popup
- **src/editor/sidenote-editor-adapter.ts**: Connects SideNote storage,
  settings, paste processing, theme CSS, and highlight.js token ranges to the
  reusable editor Web Component
- **src/editor/note-content-styles.ts**: Generates the shared semantic Markdown
  body CSS used by WYSIWYG Preview and standalone HTML/PDF exports while
  adapting their different task-list and table-alignment DOM selectors
- **packages/wysiwyg-markdown/**: Lit/ProseMirror Web Component source, demo,
  tests, and build configuration managed as an npm workspace
- **build.js**: Packages the compiled editor and extension files, including the
  html2pdf browser bundle and its distribution notice, for Chrome and Firefox
- **tsconfig.extension.json**: Compiles readable extension ES modules to
  `build/extension-runtime/` before packaging

### Database Module (`src/database/`)
- **init.ts**: IndexedDB v5 initialization, summary backfill, image-deletion index creation, typed `dbTransaction()` helper, `closeDB()`
- **notes.ts**: Atomic full-note/summary persistence plus note CRUD operations
- **images.ts**: Image CRUD operations plus `deletedAt` index key scans that avoid cloning Blob values
- **tree.ts**: Atomic tree metadata edits, folder timestamp propagation, and unreferenced-image cleanup
- **index.ts**: Re-exports the existing note/image database functions

### Events Module (`src/events/`)
- **editor.ts**: Editor autosave, mode shortcuts, image activation, and title editing
- **navigation.ts**: Back navigation, `saveCurrentEditorIfChanged()`, history dropdown
- **settings-events.ts**: Settings UI event handlers
- **import-export-events.ts**: Import/export button handlers
- **global-events.ts**: Escape key, theme change, dropdown closing
- **index.ts**: Initializes all event listeners

### Notes View Module (`src/notes_view/`)
- **view-manager.ts**: View visibility management (list, editor, settings, etc.)
- **note-renderer.ts**: DocumentFragment list rendering, delegated list actions, and full-note hydration on open
- **pinned-note-drag.ts**: Long-press pointer reordering with a floating pinned
  row, animated drop-gap placeholder, window-level movement, and cancel restore
- **editor-mode.ts**: Switches the shared editor between editable/read-only
  Preview and full-document Markdown source modes
- **image-modal.ts**: Centered fullscreen image preview with a startup-time
  non-passive wheel bridge for `Ctrl+wheel`/touchpad pinch, direct two-pointer
  touchscreen pinch, pointer dragging, and fresh-open reset
- **image-manager.ts**: Image list UI and management
- **recycle-bin-renderer.ts**: Deleted items list rendering
- **index.ts**: Re-exports all view functions

### Key Features Implementation
- **WYSIWYG Markdown**: The editor workspace parses Markdown into a
  ProseMirror document and serializes each change back to Markdown
- **Preview/Source Modes**: Preview uses the same WYSIWYG renderer in editable
  or read-only mode according to settings; double-click or Edit opens the
  complete document in plain Markdown source mode
- **Detached Document Rendering**: Marked and DOMPurify render the bundled
  license document and sanitized standalone exports; note Preview continues to
  use only the ProseMirror renderer
- **Syntax Highlighting**: The SideNote adapter converts highlight.js output
  into editable ProseMirror decorations; multi-line code uses a non-editable
  line-number gutter. Code-copy controls show a one-second success check before
  restoring their icon and expose idle/success/error state accessibly
- **Host Styling**: SideNote injects its 4.1.14-compatible theme through
  `themeCss` because document CSS does not cross the editor Shadow DOM. Its
  semantic body rules come from the same scoped CSS generator used by
  standalone document exports
- **Image Handling**: Images pasted/imported are stored as blobs in IndexedDB; blob URLs are tracked and revoked on re-render to prevent memory leaks. Expired-image and empty-recycle-bin scans use the `deletedAt` index to retrieve only image IDs.
- **HTML/PDF Export**: The current-note export menu can create a self-contained
  HTML document with SideNote-managed and reachable external images embedded as
  Base64 data URLs plus local fenced-code copy buttons. The note body shares
  Preview typography, lists, links, tables, syntax colors, and checkbox styling;
  exported HTML task checkboxes remain interactive but do not persist changes
  back to SideNote. Inaccessible external images fail export rather than
  remaining online dependencies. html2pdf.js
  directly downloads a non-interactive rasterized PDF without the print dialog
  or a remote conversion service
- **Folders**: `+` context menu immediately creates `New Folder` and opens it, like a new note; double-click the open folder heading to rename inline (Enter/Escape/blur saves, empty names keep the original); Ctrl/Cmd/Shift selects one pin section; folder drops reset the moved item pin, header drops inherit the source folder pin. Folder contents keep their internal order. See `FOLDER_IMPLEMENTATION.md`.
- **Pinned Note Ordering**: Pinned rows use delayed Pointer Events, a floating
  drag card, and an animated placeholder gap; completed drops persist
  normalized `pinOrder` values to IndexedDB while cancellation restores order
- **Recycle Bin**: Soft delete with 30-day auto-cleanup (`THIRTY_DAYS_MS`)
- **Startup Loading**: Startup reads `noteSummaries` and folder metadata, batches list DOM work,
  then defers note/image cleanup; full note bodies are loaded on note open or
  another explicit body-dependent feature, and image cleanup reads indexed IDs
  without loading image Blob values
- **Lazy Vendors**: JSZip, Marked, DOMPurify, and html2pdf are packaged locally
  but injected only for archive, license, HTML, or PDF operations. Both global
  and active-note imports await JSZip before reading an archive
- **Shortcut Setup**: `background.ts` checks the activation command only on a
  fresh install and opens `shortcut-setup.html` when the browser reports no
  assigned shortcut

### Test Structure (`tests/`)
```text
tests/
├── setup.js              # Global setup (fake-indexeddb, browser API mock)
├── mocks/
│   └── browser-api.js    # chrome.storage.local mock
├── fixtures/
│   └── notes.js          # Sample note/image data factories
├── unit/                 # Pure function tests
│   ├── text-processors.test.js
│   ├── history.test.js
│   ├── state.test.js
│   ├── settings.test.js
│   ├── settings-ui.test.js
│   ├── utils.test.js
│   └── vendor-loader.test.js
├── database/             # IndexedDB layer tests
│   ├── init.test.js
│   ├── notes.test.js
│   └── images.test.js
└── logic/                # Business logic tests (with mocked DB/views)
    ├── background.test.js
    ├── editor-events.test.js
    ├── sidenote-editor-adapter.test.js
    ├── editor-mode.test.js
    ├── image-modal.test.js
    ├── image-manager.test.js
    ├── document-export.test.js
    ├── import-export.test.js
    ├── import-export-events.test.js
    ├── main.test.js
    ├── notes.test.js
    ├── navigation.test.js
    ├── note-renderer.test.js
    ├── pinned-note-drag.test.js
    └── shortcut-setup.test.js
```

Editor workspace tests are maintained separately:

```text
packages/wysiwyg-markdown/tests/
├── markdown.test.ts       # parser and serializer behavior
├── element.test.ts        # modes, APIs, events, images, and code UI
├── extensions.test.ts     # commands, shortcuts, and input rules
└── setup.ts
```

### State Management Conventions
- ES module exports are live bindings — in-place mutations (splice, push) are visible to all importers
- Prefer in-place mutation for array state when possible
- Use setter functions (`setNotes`, `setDeletedNotes`) only when replacing the entire array

### Settings Scope Conventions
- `isGlobalSettings` determines whether the settings view is editing global settings or the active note's settings.
- Opening settings from the notes list sets `isGlobalSettings` to `true` and edits `globalSettings`, which is stored in `chrome.storage.local`.
- Opening settings from an individual note sets `isGlobalSettings` to `false` and edits that note's `settings`, which is stored with the note in IndexedDB.
- Note-specific settings should fall back to `globalSettings` when the note does not define a value.
- `codeBlockHeader` controls whether preview code blocks show the language/copy header; it supports both global and note-specific values.
- Markdown Preview renders normal newlines as soft breaks. `legacyLineBreakMode`
  is global-only and re-enables older paste/export transformations that use
  two trailing spaces for Markdown line breaks.

## Development Workflow

### Version Updates
When making changes:
1. Update version in `manifest.json`
2. Update version in `package.json` to match
3. Run `npm install` to update `package-lock.json`
4. commit changes to git

### Release Workflow
GitHub Actions publishes releases automatically when a `v*` tag is pushed.
After the version bump commit is on `main`:
```bash
git push origin main
git tag v<version>
git push origin v<version>
```
Example:
```bash
git tag v4.1.14
git push origin v4.1.14
```
The tag version must match `package.json`. The release workflow runs tests,
builds Chrome/Firefox ZIP files and the AMO reviewer source ZIP, creates the
GitHub Release, and uploads `build/*.zip` as release assets.

### Documentation Updates
Documentation is part of every feature change. Inspect the repository's
Markdown files and update every document affected by behavior, architecture,
public API, build, packaging, testing, or release workflow changes. Do not
limit documentation review to the files listed below, and do not modify
unrelated documents merely for churn.

When WYSIWYG behavior changes (including input rules, shortcuts, mouse actions,
paste normalization, Preview modes, or code-block interactions), update both
of these files in the same change and keep their content semantically aligned:

- **packages/wysiwyg-markdown/WYSIWYG_INPUT_BEHAVIORS.md**: English behavior reference
- **packages/wysiwyg-markdown/WYSIWYG_INPUT_BEHAVIORS.ko.md**: Korean behavior reference

Also update the following whenever applicable:

- **STRUCTURE.md**: If architecture/file organization changes
- **Functions.md**: If function signatures or purposes change
- **packages/wysiwyg-markdown/ARCHITECTURE.md**: If editor internals, the host
  boundary, or build flow changes
- **packages/wysiwyg-markdown/README.md** and **README.ko.md**: If the public
  editor API or usage changes
- **README.md**, **RELEASE.md**, and other topical Markdown documents: If their
  feature, development, build, packaging, submission, or release instructions
  are affected

### Git Commit Process
Use the file-based commit method:
```bash
git diff
git log -n 5
# Write commit message to commit_message.txt
git commit -F commit_message.txt
rm commit_message.txt
```
When you commit to git, do not write
```
🤖 Generated with Claude

Co-Authored-By: Claude noreply@anthropic.com
```
on the commit message.

### Testing
After changes:
1. Run `npm run test:run` to verify all tests pass
2. Run `npm run build`
3. Load unpacked extension from `build/chrome/` in Chrome
4. Test in browser side panel

## Important Notes

- Test suite: editor and extension Vitest suites with jsdom + fake-indexeddb
- No linting configuration - maintain consistent code style
- Extension uses Manifest V3 (Chrome) with Firefox compatibility
- Images in notes use markdown format: `![Image](images/[id].png)`
- The packaged side panel loads `vendor/reset.css`, then the shared
  `sidenote-controls.css`, followed by `sidepanel.css`; the latter explicitly
  restores the intended heading sizes/weights, semantic margins, form fonts,
  and line heights. Do not rely on browser UA typography defaults.
- All file paths must be absolute when using file operations
