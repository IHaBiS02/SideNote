# WYSIWYG Markdown editor architecture

URL linkification is paste-only: the element's `transformPasted` hook calls
`linkifyPastedSlice()` on clipboard content, preserving existing marks and slice
boundaries and skipping code/links. Markdown parsing disables bare-URL linkification,
so manual source edits and mode changes do not restore deliberately removed links.
Explicit `[text](URL)` and `<URL>` syntax continue to parse as links.

This document describes the editor as it exists in the SideNote repository.
The editor is reusable first-party code, but it is developed and released as an
internal npm workspace rather than as a separate repository.

## Responsibilities

The editor owns:

- Markdown parsing and serialization;
- the Lit custom element and its Shadow DOM;
- ProseMirror state, history, selection, commands, and input rules;
- WYSIWYG, full-document source, and optional block-source modes;
- editable code-block chrome and decoration-based syntax highlighting;
- extension registration and form-associated element behavior.

SideNote owns:

- note persistence and IndexedDB image storage;
- application settings and navigation state;
- the 4.1.14-compatible visual theme;
- highlight.js tokenization;
- legacy pasted-text processing;
- image-modal presentation and image-management navigation;
- deciding when Preview/WYSIWYG and Markdown source modes are active.

## Workspace layout

```text
packages/wysiwyg-markdown/
├─ src/
│  ├─ index.ts                       # package entry and custom-element registration
│  ├─ core/
│  │  ├─ markdown.ts                # schema, parser, and serializer
│  │  └─ commands.ts                # standard command implementations
│  ├─ element/
│  │  ├─ wysiwyg-markdown.ts        # Lit/ProseMirror Web Component
│  │  ├─ caret-mapping.ts           # source/WYSIWYG caret mapping & scroll centering
│  │  ├─ code-block-node-view.ts    # code-block chrome, copy feedback & cached highlight plugin
│  │  ├─ node-views.ts              # image and task list-item NodeViews
│  │  └─ styles.ts                  # minimal component-owned CSS
│  └─ extensions/
│     ├─ registry.ts                # extension ordering and plugin assembly
│     ├─ standard.ts                # built-in Markdown input rules
│     └─ types.ts                   # extension contracts
├─ demo/                            # standalone browser demo
├─ tests/                           # parser, element, and extension tests
├─ scripts/
│  └─ generate-third-party-licenses.mjs
├─ package.json
├─ vite.config.ts
└─ tsconfig*.json
```

## Data flow

Markdown is the canonical value at every application boundary.

```text
SideNote note.content (Markdown)
  -> editor.value / setMarkdown()
  -> Markdown parser
  -> ProseMirror document
  -> WYSIWYG editing transaction
  -> Markdown serializer
  -> input/change event detail.markdown
  -> SideNote autosave
```

The editor never stores SideNote note objects or IndexedDB records. Switching
to source mode exposes the complete Markdown string; switching back parses that
string into the same ProseMirror schema.

## Element contract

Importing `src/index.ts` registers `<wysiwyg-markdown>` if it is not already
registered. The element is form-associated and keeps `value` as Markdown.

Primary properties:

- `value`, `mode`, `placeholder`, `readonly`, `disabled`, and `name`;
- `sourceEditScope` (`document` by default, `block` as opt-in);
- `showCodeBlockHeader`, `showCodeLineNumbers`, and
  `preventExtraEmptyParagraphs`;
- `themeCss` and `codeHighlighter`;
- `uploadImage`, `imageResolver`, and `transformPastedText` hooks.

Public methods include Markdown getters/setters, mode and focus control,
undo/redo, named-command execution, extension management, and text/Markdown/
image insertion. `scrollToImage(source)` provides source-based navigation
without exposing the Shadow DOM. The complete contract is documented in
`Functions.md` and the package README.

The ProseMirror DOM-event bridge treats a middle-button `auxclick` and a
primary-button `Ctrl+click`/`Cmd+click` on a rendered anchor as explicit
new-tab navigation. All three paths share the same safe `window.open` call,
while an unmodified primary click remains available to document editing and
image activation.

The element emits composed, bubbling `input`, `change`, `mode-change`,
`selection-change`, `image-activate`, and `editor-error` events so host
applications can listen outside the Shadow DOM. `image-activate` carries both
the persisted Markdown source and resolved display source.
SideNote consumes that display source in its separate image-modal module, which
owns fitted centering, a startup-time non-passive root wheel bridge for
pointer-anchored `Ctrl+wheel`/touchpad-pinch zoom, direct two-pointer
touchscreen pinch using distance and centroid changes, pointer-captured
panning, shared backdrop/`Escape` cleanup, and fresh-open view reset. These
host interactions are intentionally outside the reusable editor component.

## Markdown and editing behavior

`core/markdown.ts` extends the ProseMirror CommonMark schema with task-list
state, strikethrough, soft breaks, fenced-code language metadata, and image
metadata. Parsing uses markdown-it through `prosemirror-markdown`; serialization
returns stable Markdown for persistence.

Built-in input rules recognize:

- `#` through `######` followed by a space for headings;
- triple backticks for a code block;
- `>` for blockquotes;
- `-`, `+`, or `*` for bullet lists;
- numbered-list prefixes;
- `[ ]` and `[x]` inside list items;
- `---` for a horizontal rule.

The built-in list keymap runs `splitListItem`, `sinkListItem`, and
`liftListItem` before the base keymap. Enter continues bullet and ordered lists
while an empty item can fall through to the base list-exit behavior. Tab nests
an item below its preceding sibling and Shift+Tab moves a nested item outward.
`Shift+Enter` inserts a soft break inside the current list item or other normal
inline content and preserves newline behavior inside code. Pressing `Backspace`
in an empty heading converts it to a paragraph, removing the corresponding
Markdown heading marker without opening source mode. When the
`preventExtraEmptyParagraphs` property is enabled, the block-editing keymap
consumes `Enter` in an empty top-level paragraph before the base keymap can
create another empty node. This avoids transient document structure that has no
distinct CommonMark serialization. Disabling the property falls through to
normal ProseMirror paragraph creation, while nested empty list items always
reach the normal list-exit behavior. SideNote initializes the property from its
global-only setting and updates it live. SideNote uses
full-document source mode when the user
double-clicks Preview or presses Edit. A double-click coordinate is resolved to
a ProseMirror document position, then mapped into canonical Markdown by
temporarily inserting a unique text marker during serialization. The source
textarea opens with its caret at that Markdown offset and uses a style-matched
offscreen mirror to measure wrapped caret height for centered scrolling. When
source mode closes, a marker inserted at the source selection is parsed back to
a ProseMirror position; the editor restores that selection and centers it in the
WYSIWYG scroll viewport. Both centering paths clamp at the document edges. The
double-click handler rejects native task-checkbox targets before coordinate
mapping because NodeView `stopEvent` suppresses ProseMirror handling but does
not stop native DOM bubbling to the editor mount. SideNote's global
`wysiwygPreview` preference chooses `wysiwyg` or `readonly` for Preview
without changing renderers, so both variants retain the same document structure,
theme, syntax highlighting, and code-block chrome. The SideNote host also uses
that preference to label the source-mode return button `WYSIWYG` for editable
Preview or `Preview` for the read-only renderer.

## Extensions

An `EditorExtension` can contribute:

- named commands;
- ProseMirror key bindings;
- regular-expression input rules;
- a numeric priority used for deterministic ordering.

`editor.use(extension)` registers an extension and rebuilds the plugin list.
`removeExtension(name)` removes it. Duplicate or empty names are rejected.
Extension commands are called with the current state, optional dispatch
function, and view.

Component-owned CSS defines the structural grid and padding for fenced code;
host CSS supplies colors, typography, and product-specific borders. Fenced
code blocks apply `--editor-code-background` to the content wrapper,
line-number `pre`, body `pre`, and nested `code` element. This prevents the
generic `--editor-muted-background` used by inline code and other muted
surfaces from showing through code-block padding or grid gaps. The header uses
the separate `--editor-code-header-background` variable. The
`--editor-code-content-padding` variable defaults to `5px` and is applied with
selectors specific enough to win over the generic Shadow DOM `pre code` rule;
multi-line blocks reuse it for vertical padding, gutter spacing, and the body
right edge. Because SideNote's injected theme resets generic `pre` padding after
the component stylesheet, the adapter repeats the numbered-block `pre` and
nested `code` block-padding rules with host-level specificity. Both the gutter
and body therefore receive one shared 5px vertical inset without double
padding.

The Shadow DOM stylesheet also owns a deterministic semantic typography
baseline: body and heading line heights default to `1.5`, and heading sizes,
weights, margins, paragraph margins, and list margins are explicit. A host can
override the line heights through `--editor-line-height` and
`--editor-heading-line-height` without depending on browser UA defaults.
Native bullet and ordered-list markers are styled inside the Shadow DOM through
`--editor-list-marker-color`; the default is derived from `currentColor`, while
hosts such as SideNote provide explicit light- and dark-theme values.
Markdown table cells use collapsed 1px borders through
`--editor-table-border-color`. The reusable default follows `currentColor`,
while SideNote supplies black for its light theme and white for its dark theme.
Unspecified table columns center their cell content in the Shadow DOM
stylesheet. Markdown alignment attributes are emitted as inline cell styles,
so explicit left, center, and right columns override the shared default.
Attribute selectors apply `--editor-table-aligned-cell-padding` only on the
aligned edge of explicit left and right cells; its reusable default is `5px`.
Full-document source mode and fenced code blocks default to `1.2`, exposed
separately through `--editor-source-line-height` and
`--editor-code-line-height` so their compact layout does not affect prose.
SideNote exposes separate global and note-specific controls for WYSIWYG,
full-document plain-text, and fenced-code line spacing. Each accepts `1.0`
through `3.0` in `0.1` increments and writes only its corresponding component
host variables, so the three surfaces remain independently configurable.

## SideNote adapter

`src/editor/sidenote-editor-adapter.ts` is the only SideNote-specific bridge.
It assigns the host theme through `themeCss`, converts highlight.js spans into
ProseMirror decoration ranges, configures code headers and line numbers,
initializes `preventExtraEmptyParagraphs` from the saved global setting,
resolves `images/{id}.png` references to scoped Blob URLs, stores pasted image
files in IndexedDB, and applies enabled legacy text transformations.

The host composes the semantic part of that injected theme with
`src/editor/note-content-styles.ts`. The same generator targets the sanitized
Marked tree used for SideNote's standalone HTML/PDF exports, adapting task-list
and table-alignment selectors while keeping typography, links, inline code,
checkboxes, tables, images, and syntax token colors aligned. Component-owned
editing chrome and export-owned page layout remain outside that shared layer.

The adapter intentionally does not modify the editor's default CSS source.
SideNote controls fonts, colors, product-specific borders, and light/dark
themes through the injected trusted CSS string and shared CSS variables. The
editor keeps reusable code-block grid and padding rules, plus the default table
cell grid, in its base stylesheet.

## Code blocks

The editor's code-block node view (`element/code-block-node-view.ts`) keeps
editable code separate from non-editable UI. The optional header shows language
and copy controls. Multi-line blocks get a generated line-number gutter;
single-line blocks omit the gutter. Syntax highlighting uses decorations cached
in plugin state (recomputed only when the document or `codeHighlighter` changes)
instead of replacing editable DOM, so copy, selection, undo, and serialization
continue to operate on plain code text. Each code-block node view ignores
non-content chrome mutations through `ignoreMutation` and tracks its own
idle/success/error copy feedback timer (cleaned up on destroy). Successful
copies display `✓` for one second before restoring the copy icon, and failures
briefly display `!`.

## Build and packaging

From the SideNote repository root, `npm run build` performs the complete build:

1. clean prior output and editor `dist`;
2. generate one `LIBRARY_LICENSES.md` from the extension and editor runtime
   dependency graphs;
3. bundle the TypeScript editor with Vite and emit declarations;
4. package Chrome and Firefox extensions;
5. create the allow-listed Firefox AMO reviewer source ZIP.

The generated first-party bundle is written to
`packages/wysiwyg-markdown/dist/wysiwyg-markdown.js` and then copied directly
to each browser output as `vendor/wysiwyg-markdown.js`. It is ignored by Git.

## Verification

- `npm run typecheck`: editor TypeScript validation;
- `npm run test:editor`: parser, element, and extension tests;
- `npm run test:extension`: SideNote integration and application tests;
- `npm run test:run`: both test suites;
- `npm run demo --workspace @sidenote/wysiwyg-markdown`: standalone demo.
