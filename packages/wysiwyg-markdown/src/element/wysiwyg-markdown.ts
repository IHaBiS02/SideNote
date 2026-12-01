import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { baseKeymap, chainCommands, newlineInCode } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as ProseMirrorNode } from 'prosemirror-model';
import {
  liftListItem,
  sinkListItem,
  splitListItem,
} from 'prosemirror-schema-list';
import {
  EditorState,
  type Plugin,
  Selection,
  type Transaction,
} from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import {
  clearEmptyHeading,
  ignoreEnterInEmptyTopLevelParagraph,
  insertSoftBreak,
  standardCommands,
  type EditorCommand,
} from '../core/commands';
import {
  markdownSchema,
  linkifyPastedSlice,
  parseMarkdown,
  serializeMarkdown,
} from '../core/markdown';
import { ExtensionRegistry } from '../extensions/registry';
import { createStandardInputRules } from '../extensions/standard';
import type { EditorExtension } from '../extensions/types';
import {
  centerSourceCaret,
  centerWysiwygPosition,
  clamp,
  markdownOffsetAtPosition,
  proseMirrorPositionAtMarkdownOffset,
} from './caret-mapping';
import {
  CODE_HIGHLIGHT_REFRESH_META,
  createCodeBlockNodeView,
  createCodeHighlightPlugin,
  type CodeHighlighter,
  type CodeHighlightToken,
} from './code-block-node-view';
import {
  createImageNodeView,
  createListItemNodeView,
  type ImageResolver,
} from './node-views';
import { editorStyles } from './styles';

export type { CodeHighlighter, CodeHighlightToken, ImageResolver };

export type EditorMode = 'wysiwyg' | 'source' | 'readonly';
export type SourceEditScope = 'document' | 'block';

interface BlockSourceRange {
  from: number;
  to: number;
}

export interface WysiwygMarkdownInputDetail {
  markdown: string;
  source: 'keyboard' | 'paste' | 'command' | 'source-edit' | 'api';
}

export interface WysiwygMarkdownImageActivateDetail {
  source: string;
  displaySource: string;
}

export type ImageUploadHandler = (file: File) => Promise<string | null>;
export type PastedTextTransformer = (text: string) => string;

function getClipboardImageFile(event: ClipboardEvent): File | undefined {
  return [...(event.clipboardData?.files ?? [])].find((file) =>
    file.type.startsWith('image/'),
  );
}

export class WysiwygMarkdownElement extends LitElement {
  static formAssociated = true;

  static properties = {
    value: { type: String },
    mode: { type: String, reflect: true },
    placeholder: { type: String },
    readonly: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    name: { type: String, reflect: true },
    sourceEditScope: { type: String, attribute: 'source-edit-scope', reflect: true },
    showCodeBlockHeader: {
      type: Boolean,
      attribute: 'show-code-block-header',
      reflect: true,
    },
    showCodeLineNumbers: {
      type: Boolean,
      attribute: 'show-code-line-numbers',
      reflect: true,
    },
    preventExtraEmptyParagraphs: {
      type: Boolean,
      attribute: 'prevent-extra-empty-paragraphs',
      reflect: true,
    },
    codeHighlighter: { attribute: false },
    themeCss: { attribute: false },
    blockSourceOpen: { state: true },
    blockSourceValue: { state: true },
  };

  static styles = editorStyles;

  value = '';
  mode: EditorMode = 'wysiwyg';
  placeholder = '';
  readonly = false;
  disabled = false;
  name = '';
  sourceEditScope: SourceEditScope = 'document';
  showCodeBlockHeader = true;
  showCodeLineNumbers = false;
  preventExtraEmptyParagraphs = true;
  codeHighlighter?: CodeHighlighter;
  themeCss = '';
  uploadImage?: ImageUploadHandler;
  imageResolver?: ImageResolver;
  transformPastedText?: PastedTextTransformer;

  protected blockSourceOpen = false;
  protected blockSourceValue = '';
  protected documentSourceValue = '';

  #view?: EditorView;
  #registry = new ExtensionRegistry();
  #blockSourceRange?: BlockSourceRange;
  #lastDocumentMarkdown = '';
  readonly #historyPlugin = history();
  readonly #standardInputRulesPlugin = createStandardInputRules();
  readonly #codeHighlightPlugin = createCodeHighlightPlugin(() => this.codeHighlighter);
  readonly #historyKeymapPlugin = keymap({
    'Mod-z': undo,
    'Shift-Mod-z': redo,
    'Mod-y': redo,
  });
  readonly #blockEditingKeymapPlugin = keymap({
    Backspace: clearEmptyHeading,
    Enter: (state) =>
      this.preventExtraEmptyParagraphs &&
      ignoreEnterInEmptyTopLevelParagraph(state),
  });
  readonly #lineBreakKeymapPlugin = keymap({
    'Shift-Enter': chainCommands(newlineInCode, insertSoftBreak),
  });
  readonly #listEditingKeymapPlugin = keymap({
    Enter: splitListItem(markdownSchema.nodes.list_item),
    Tab: sinkListItem(markdownSchema.nodes.list_item),
    'Shift-Tab': liftListItem(markdownSchema.nodes.list_item),
  });
  readonly #baseKeymapPlugin = keymap(baseKeymap);
  #internals?: ElementInternals;
  #defaultValue = '';
  #sourceReturnMode: Exclude<EditorMode, 'source'> = 'wysiwyg';
  #pendingSourceOffset?: number;
  #pendingWysiwygPosition?: number;
  readonly #codeBlockChromeRefreshers = new Set<() => void>();
  readonly #taskCheckboxRefreshers = new Set<() => void>();

  constructor() {
    super();
    if (typeof this.attachInternals === 'function') {
      this.#internals = this.attachInternals();
    }
  }

  connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute('role')) this.setAttribute('role', 'textbox');
    if (!this.hasAttribute('aria-multiline')) {
      this.setAttribute('aria-multiline', 'true');
    }
    if (this.hasUpdated && !this.#view) {
      void this.updateComplete.then(() => this.#mountEditor());
    }
  }

  render() {
    const sourceMode = this.mode === 'source';
    const empty = !this.value.trim();

    return html`
      <div class="surface" part="surface">
        ${empty && !sourceMode && this.placeholder
          ? html`<div class="placeholder" part="placeholder">${this.placeholder}</div>`
          : nothing}
        <div
          id="editor-mount"
          class="editor-mount"
          part="editor"
          ?hidden=${sourceMode}
          @dblclick=${this.#handleEditorDoubleClick}
        ></div>
        <textarea
          id="document-source"
          class="source-editor"
          part="source-editor"
          aria-label="Markdown source"
          spellcheck="false"
          ?hidden=${!sourceMode}
          ?readonly=${this.readonly}
          ?disabled=${this.disabled}
          .value=${this.documentSourceValue}
          @input=${this.#handleDocumentSourceInput}
          @keydown=${this.#handleDocumentSourceKeyDown}
          @paste=${this.#handleDocumentSourcePaste}
        ></textarea>
        ${this.blockSourceOpen
          ? html`
              <section class="block-source-panel" part="block-source-panel">
                <textarea
                  id="block-source"
                  aria-label="Block Markdown source"
                  spellcheck="false"
                  .value=${this.blockSourceValue}
                  @input=${this.#handleBlockSourceInput}
                  @keydown=${this.#handleBlockSourceKeyDown}
                ></textarea>
                <div class="block-source-actions">
                  <button type="button" @click=${this.cancelBlockSourceEdit}>취소</button>
                  <button
                    type="button"
                    class="primary"
                    @click=${this.applyBlockSourceEdit}
                  >적용</button>
                </div>
              </section>
            `
          : nothing}
        <style id="host-theme"></style>
      </div>
    `;
  }

  protected firstUpdated(): void {
    this.#mountEditor();
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!this.hasUpdated && changed.has('value')) {
      this.value = serializeMarkdown(this.#parseOrReport(this.value));
    }
    if (changed.has('mode')) {
      const previousMode = changed.get('mode');
      if (this.mode === 'source') {
        if (previousMode === 'wysiwyg' || previousMode === 'readonly') {
          this.#sourceReturnMode = previousMode;
        }
        this.documentSourceValue = this.value;
        if (previousMode !== 'source' && this.#pendingSourceOffset === undefined) {
          this.#pendingSourceOffset = this.#view
            ? markdownOffsetAtPosition(
                this.#view.state,
                this.value,
                this.#view.state.selection.head,
              )
            : undefined;
        }
      } else if (previousMode === 'source') {
        const source = this.renderRoot.querySelector<HTMLTextAreaElement>(
          '#document-source',
        );
        const markdown = source?.value ?? this.documentSourceValue;
        const offset = source?.selectionStart ?? markdown.length;
        this.#pendingWysiwygPosition = proseMirrorPositionAtMarkdownOffset(
          markdown,
          offset,
        );
      }
    }
  }

  #mountEditor(): void {
    if (!this.isConnected || this.#view) return;
    const mount = this.renderRoot.querySelector<HTMLElement>('#editor-mount');
    if (!mount) throw new Error('Editor mount element was not created.');

    const document = this.#parseOrReport(this.value);
    this.#lastDocumentMarkdown = serializeMarkdown(document);
    this.#defaultValue = this.value;
    this.documentSourceValue = this.value;
    const state = EditorState.create({
      doc: document,
      schema: markdownSchema,
      plugins: this.#createPlugins(),
    });

    this.#view = new EditorView(mount, {
      state,
      editable: () => this.#isEditable(),
      dispatchTransaction: (transaction) => this.#dispatchTransaction(transaction),
      transformPastedText: (text) => this.transformPastedText?.(text) ?? text,
      transformPasted: (slice, view) => {
        const { selection, storedMarks } = view.state;
        if (
          selection.$from.parent.type.spec.code ||
          (storedMarks ?? selection.$from.marks()).some((mark) => mark.type.spec.code)
        ) {
          return slice;
        }
        return linkifyPastedSlice(slice);
      },
      handlePaste: (view, event) => this.#handleImagePaste(view, event),
      handleDOMEvents: {
        blur: () => {
          this.#emitChange('keyboard');
          return false;
        },
        auxclick: (_view, event) => this.#handleLinkAuxClick(event),
        click: (_view, event) =>
          this.#handleLinkModifiedClick(event) || this.#handleImageActivate(event),
      },
      nodeViews: {
        code_block: (node, view, getPos) =>
          createCodeBlockNodeView(node, view, getPos, {
            isEditable: () => this.#isEditable(),
            showCodeBlockHeader: () => this.showCodeBlockHeader,
            showCodeLineNumbers: () => this.showCodeLineNumbers,
            registerRefresh: (refresh) => {
              this.#codeBlockChromeRefreshers.add(refresh);
              return () => this.#codeBlockChromeRefreshers.delete(refresh);
            },
          }),
        image: (node) =>
          createImageNodeView(node, {
            getResolver: () => this.imageResolver,
            reportError: (error, source) => this.#reportError(error, source),
          }),
        list_item: (node, view, getPos) =>
          createListItemNodeView(node, view, getPos, {
            isEditable: () => this.#isEditable(),
            registerRefresh: (refresh) => {
              this.#taskCheckboxRefreshers.add(refresh);
              return () => this.#taskCheckboxRefreshers.delete(refresh);
            },
          }),
      },
    });
    this.#syncFormValue();
  }

  protected updated(changed: PropertyValues<this>): void {
    if (changed.has('value') || changed.has('disabled')) {
      this.#syncFormValue();
    }

    if (changed.has('themeCss')) {
      const theme = this.renderRoot.querySelector<HTMLStyleElement>('#host-theme');
      if (theme) theme.textContent = this.themeCss;
    }

    if (!this.#view) return;

    if (
      changed.has('value') &&
      this.mode !== 'source' &&
      this.value !== this.#lastDocumentMarkdown
    ) {
      this.#replaceDocument(this.value, false);
    }

    const modeChanged = changed.has('mode');
    const editabilityChanged =
      modeChanged || changed.has('readonly') || changed.has('disabled');

    if (modeChanged) {
      const previousMode = changed.get('mode');
      const enteringSource = previousMode !== 'source' && this.mode === 'source';
      const leavingSource = previousMode === 'source' && this.mode !== 'source';
      if (leavingSource) {
        this.#replaceDocument(this.documentSourceValue, true, 'source-edit');
      }
      this.#view.setProps({ editable: () => this.#isEditable() });
      if (enteringSource) {
        const offset = this.#pendingSourceOffset;
        this.#pendingSourceOffset = undefined;
        this.#focusSourceAtOffset(offset);
      } else if (leavingSource) {
        const position = this.#pendingWysiwygPosition;
        this.#pendingWysiwygPosition = undefined;
        if (position !== undefined) this.#focusWysiwygAtPosition(position);
      }
      this.#emitEvent('mode-change', { mode: this.mode });
    } else if (editabilityChanged) {
      this.#view.setProps({ editable: () => this.#isEditable() });
    }

    if (editabilityChanged) {
      this.#refreshTaskCheckboxes();
    }

    if (
      editabilityChanged ||
      changed.has('showCodeBlockHeader') ||
      changed.has('showCodeLineNumbers')
    ) {
      this.#refreshCodeBlockChrome();
    }

    if (changed.has('codeHighlighter')) {
      this.#view.dispatch(
        this.#view.state.tr.setMeta(CODE_HIGHLIGHT_REFRESH_META, true),
      );
    }
  }

  disconnectedCallback(): void {
    this.#view?.destroy();
    this.#view = undefined;
    this.#codeBlockChromeRefreshers.clear();
    this.#taskCheckboxRefreshers.clear();
    super.disconnectedCallback();
  }

  getMarkdown(): string {
    return this.value;
  }

  setMarkdown(markdown: string): void {
    this.value = markdown ?? '';
    if (this.mode === 'source') this.documentSourceValue = this.value;
  }

  formResetCallback(): void {
    this.setMarkdown(this.#defaultValue);
  }

  setMode(mode: EditorMode): void {
    if (!['wysiwyg', 'source', 'readonly'].includes(mode)) {
      throw new Error(`Unsupported editor mode: ${mode}`);
    }
    this.mode = mode;
  }

  override focus(options?: FocusOptions): void {
    if (this.mode === 'source') {
      void this.updateComplete.then(() => {
        if (!this.isConnected || this.mode !== 'source') return;
        this.renderRoot
          .querySelector<HTMLTextAreaElement>('#document-source')
          ?.focus(options);
      });
      return;
    }
    this.#view?.focus();
  }

  undo(): boolean {
    if (!this.#view) return false;
    return undo(this.#view.state, this.#dispatchCommandTransaction, this.#view);
  }

  redo(): boolean {
    if (!this.#view) return false;
    return redo(this.#view.state, this.#dispatchCommandTransaction, this.#view);
  }

  execute(commandName: string): boolean {
    if (!this.#view) return false;
    const command = this.#commands()[commandName];
    if (!command) return false;
    return command({
      state: this.#view.state,
      dispatch: this.#dispatchCommandTransaction,
      view: this.#view,
    });
  }

  use(extension: EditorExtension): void {
    this.#registry.add(extension);
    this.#reconfigurePlugins();
  }

  removeExtension(name: string): boolean {
    const removed = this.#registry.remove(name);
    if (removed) this.#reconfigurePlugins();
    return removed;
  }

  getExtensions(): readonly EditorExtension[] {
    return this.#registry.list();
  }

  insertText(text: string): boolean {
    if (!this.#view || !this.#isEditable()) return false;
    const { from, to } = this.#view.state.selection;
    this.#view.dispatch(
      this.#view.state.tr
        .insertText(text, from, to)
        .setMeta('wysiwygMarkdownSource', 'api'),
    );
    return true;
  }

  insertMarkdown(markdown: string): boolean {
    if (!this.#view || !this.#isEditable()) return false;
    const parsed = this.#parseOrReport(markdown);
    const { from, to } = this.#view.state.selection;
    this.#view.dispatch(
      this.#view.state.tr
        .replaceWith(from, to, parsed.content)
        .scrollIntoView()
        .setMeta('wysiwygMarkdownSource', 'api'),
    );
    return true;
  }

  replaceSelection(markdown: string): boolean {
    return this.insertMarkdown(markdown);
  }

  insertImage(source: string, alt = 'Image', title: string | null = null): boolean {
    if (!this.#view || !this.#isEditable()) return false;
    const image = markdownSchema.nodes.image.create({ src: source, alt, title });
    this.#view.dispatch(
      this.#view.state.tr
        .replaceSelectionWith(image)
        .scrollIntoView()
        .setMeta('wysiwygMarkdownSource', 'api'),
    );
    return true;
  }

  cancelBlockSourceEdit = (): void => {
    this.#closeBlockSourceEdit(false);
  };

  applyBlockSourceEdit = (): void => {
    if (!this.#view || !this.#blockSourceRange) return;
    const parsed = this.#parseOrReport(this.blockSourceValue);
    const { from, to } = this.#blockSourceRange;
    this.#view.dispatch(
      this.#view.state.tr
        .replaceWith(from, to, parsed.content)
        .scrollIntoView()
        .setMeta('wysiwygMarkdownSource', 'source-edit'),
    );
    this.#closeBlockSourceEdit(true);
  };

  #closeBlockSourceEdit(emitChange: boolean): void {
    this.blockSourceOpen = false;
    this.blockSourceValue = '';
    this.#blockSourceRange = undefined;
    this.#view?.setProps({ editable: () => this.#isEditable() });
    this.#refreshTaskCheckboxes();
    this.#refreshCodeBlockChrome();
    if (emitChange) this.#emitChange('source-edit');
    this.#view?.focus();
  }

  #dispatchCommandTransaction = (transaction: Transaction): void => {
    this.#view?.dispatch(transaction.setMeta('wysiwygMarkdownSource', 'command'));
  };

  #isEditable(): boolean {
    return (
      this.mode === 'wysiwyg' &&
      !this.readonly &&
      !this.disabled &&
      !this.blockSourceOpen
    );
  }

  #createPlugins(): Plugin[] {
    return [
      this.#historyPlugin,
      this.#blockEditingKeymapPlugin,
      this.#standardInputRulesPlugin,
      this.#codeHighlightPlugin,
      ...this.#registry.plugins(),
      this.#listEditingKeymapPlugin,
      this.#lineBreakKeymapPlugin,
      this.#historyKeymapPlugin,
      this.#baseKeymapPlugin,
    ];
  }

  #reconfigurePlugins(): void {
    if (!this.#view) return;
    this.#view.updateState(
      this.#view.state.reconfigure({ plugins: this.#createPlugins() }),
    );
  }

  #commands(): Record<string, EditorCommand> {
    return this.#registry.commands(standardCommands);
  }

  #dispatchTransaction(transaction: Transaction): void {
    if (!this.#view) return;
    const state = this.#view.state.apply(transaction);
    this.#view.updateState(state);

    if (transaction.docChanged) {
      const markdown = serializeMarkdown(state.doc);
      this.#lastDocumentMarkdown = markdown;
      this.value = markdown;
      this.documentSourceValue = markdown;
      if (!transaction.getMeta('wysiwygMarkdownSilent')) {
        const source =
          transaction.getMeta('wysiwygMarkdownSource') ??
          (transaction.getMeta('paste') ? 'paste' : 'keyboard');
        this.#emitInput(source);
      }
    }

    if (transaction.selectionSet) {
      this.#emitEvent('selection-change', {
        from: state.selection.from,
        to: state.selection.to,
      });
    }
  }

  #replaceDocument(
    markdown: string,
    emit: boolean,
    source: WysiwygMarkdownInputDetail['source'] = 'api',
  ): void {
    if (!this.#view) return;
    const parsed = this.#parseOrReport(markdown);
    const transaction = this.#view.state.tr.replaceWith(
      0,
      this.#view.state.doc.content.size,
      parsed.content,
    );
    transaction.setMeta('wysiwygMarkdownSource', source);
    transaction.setMeta('wysiwygMarkdownSilent', !emit);
    if (source === 'api') transaction.setMeta('addToHistory', false);
    this.#view.dispatch(transaction);
  }

  #parseOrReport(markdown: string): ProseMirrorNode {
    try {
      return parseMarkdown(markdown);
    } catch (error) {
      this.#reportError(error, markdown);
      return parseMarkdown('');
    }
  }

  #emitEvent<T>(name: string, detail: T): void {
    this.dispatchEvent(
      new CustomEvent<T>(name, {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #emitInput(source: WysiwygMarkdownInputDetail['source']): void {
    this.#emitEvent<WysiwygMarkdownInputDetail>('input', {
      markdown: this.value,
      source,
    });
  }

  #emitChange(source: WysiwygMarkdownInputDetail['source']): void {
    this.#emitEvent<WysiwygMarkdownInputDetail>('change', {
      markdown: this.value,
      source,
    });
  }

  #syncFormValue(): void {
    if (this.#internals && typeof this.#internals.setFormValue === 'function') {
      this.#internals.setFormValue(this.disabled ? null : this.value);
    }
  }

  #reportError(error: unknown, markdown: string): void {
    this.#emitEvent('editor-error', { error, markdown });
  }

  #handleImagePaste(view: EditorView, event: ClipboardEvent): boolean {
    const file = getClipboardImageFile(event);
    if (!file || !this.uploadImage) return false;

    event.preventDefault();
    const selection = {
      from: view.state.selection.from,
      to: view.state.selection.to,
    };
    void this.#uploadAndInsertImage(file, selection);
    return true;
  }

  async #uploadAndInsertImage(file: File, selection: BlockSourceRange): Promise<void> {
    if (!this.#view || !this.uploadImage) return;
    try {
      const source = await this.uploadImage(file);
      if (!source || !this.#view) return;
      const image = markdownSchema.nodes.image.create({
        src: source,
        alt: file.name || 'Image',
        title: null,
      });
      const maximum = this.#view.state.doc.content.size;
      const from = Math.min(selection.from, maximum);
      const to = Math.min(selection.to, maximum);
      this.#view.dispatch(
        this.#view.state.tr
          .replaceWith(from, to, image)
          .scrollIntoView()
          .setMeta('wysiwygMarkdownSource', 'paste'),
      );
    } catch (error) {
      this.#reportError(error, `[image paste: ${file.name}]`);
    }
  }

  #refreshCodeBlockChrome(): void {
    this.#codeBlockChromeRefreshers.forEach((refresh) => refresh());
  }

  #refreshTaskCheckboxes(): void {
    this.#taskCheckboxRefreshers.forEach((refresh) => refresh());
  }

  #handleEditorDoubleClick = (event: MouseEvent): void => {
    if (!this.#view || this.disabled || this.readonly) return;

    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.matches('li[data-task] > input[type="checkbox"]')
    ) {
      return;
    }

    if (this.sourceEditScope !== 'block') {
      let sourceOffset: number | undefined;
      try {
        const result = this.#view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        if (result) {
          sourceOffset = markdownOffsetAtPosition(
            this.#view.state,
            this.value,
            result.pos,
          );
        }
      } catch {
        // Coordinate lookup can fail in non-layout environments. Source mode
        // still opens and preserves the textarea's existing selection.
      }

      event.preventDefault();
      this.#pendingSourceOffset = sourceOffset;
      this.setMode('source');
      return;
    }

    if (!this.#isEditable()) return;
    const result = this.#view.posAtCoords({
      left: event.clientX,
      top: event.clientY,
    });
    if (!result) return;

    const resolved = this.#view.state.doc.resolve(result.pos);
    if (resolved.depth < 1) return;
    const node = resolved.node(1);
    const from = resolved.before(1);
    const to = resolved.after(1);
    const temporaryDocument = markdownSchema.topNodeType.create(null, [node]);

    this.#blockSourceRange = { from, to };
    this.blockSourceValue = serializeMarkdown(temporaryDocument);
    this.blockSourceOpen = true;
    this.#view.setProps({ editable: () => this.#isEditable() });
    this.#refreshTaskCheckboxes();
    this.#refreshCodeBlockChrome();
    void this.updateComplete.then(() => {
      if (!this.isConnected || !this.blockSourceOpen) return;
      const textarea = this.renderRoot.querySelector<HTMLTextAreaElement>('#block-source');
      textarea?.focus();
      textarea?.select();
    });
  };

  #focusSourceAtOffset(offset?: number): void {
    const source = this.renderRoot.querySelector<HTMLTextAreaElement>(
      '#document-source',
    );
    if (!source) return;
    const sourceOffset = clamp(offset ?? source.selectionStart, 0, source.value.length);
    source.focus();
    source.setSelectionRange(sourceOffset, sourceOffset);
    centerSourceCaret(source, sourceOffset);
  }

  #focusWysiwygAtPosition(position: number): void {
    if (!this.#view) return;
    const { doc } = this.#view.state;
    const safePosition = clamp(position, 0, doc.content.size);
    const selection = Selection.near(doc.resolve(safePosition), 1);
    this.#view.dispatch(this.#view.state.tr.setSelection(selection));
    try {
      this.#view.focus();
    } catch {
      this.#view.dom.focus();
    }
    const mount = this.renderRoot.querySelector<HTMLElement>('#editor-mount');
    if (mount) {
      centerWysiwygPosition(this.#view, mount, selection.head);
    }
  }

  #handleLinkAuxClick(event: MouseEvent): boolean {
    if (event.button !== 1) return false;
    return this.#openLinkInNewTab(event);
  }

  #handleLinkModifiedClick(event: MouseEvent): boolean {
    if (event.button !== 0 || (!event.ctrlKey && !event.metaKey)) return false;
    return this.#openLinkInNewTab(event);
  }

  #openLinkInNewTab(event: MouseEvent): boolean {
    const link = event
      .composedPath()
      .find((target): target is HTMLAnchorElement => target instanceof HTMLAnchorElement);
    if (!link?.href) return false;

    event.preventDefault();
    window.open(link.href, '_blank', 'noopener,noreferrer');
    return true;
  }

  #handleImageActivate(event: MouseEvent): boolean {
    const image = event
      .composedPath()
      .find((target): target is HTMLImageElement => target instanceof HTMLImageElement);
    const source = image?.dataset.source;
    if (!image || !source) return false;

    this.#emitEvent<WysiwygMarkdownImageActivateDetail>('image-activate', {
      source,
      displaySource: image.currentSrc || image.src,
    });
    return false;
  }

  scrollToImage(
    source: string,
    options: ScrollIntoViewOptions = { behavior: 'smooth', block: 'center' },
  ): boolean {
    const image = Array.from(
      this.renderRoot.querySelectorAll<HTMLImageElement>('img[data-source]'),
    ).find((candidate) => candidate.dataset.source === source);
    if (!image) return false;
    image.scrollIntoView(options);
    return true;
  }

  #handleDocumentSourceInput = (event: InputEvent): void => {
    this.documentSourceValue = (event.currentTarget as HTMLTextAreaElement).value;
    this.value = this.documentSourceValue;
    this.#emitInput('source-edit');
  };

  #handleDocumentSourceKeyDown = (event: KeyboardEvent): void => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      this.setMode(this.#sourceReturnMode);
    }
  };

  #handleDocumentSourcePaste = (event: ClipboardEvent): void => {
    if (this.disabled || this.readonly) return;
    const textarea = event.currentTarget as HTMLTextAreaElement;
    const image = getClipboardImageFile(event);

    if (image && this.uploadImage) {
      event.preventDefault();
      const selectionStart = textarea.selectionStart;
      const selectionEnd = textarea.selectionEnd;
      void this.uploadImage(image)
        .then((source) => {
          if (!source || !this.isConnected || this.mode !== 'source') return;
          const alt = (image.name || 'Image').replaceAll(']', '\\]');
          const safeStart = clamp(selectionStart, 0, textarea.value.length);
          const safeEnd = clamp(selectionEnd, safeStart, textarea.value.length);
          this.#replaceDocumentSourceSelection(
            textarea,
            `![${alt}](${source})`,
            safeStart,
            safeEnd,
          );
        })
        .catch((error) => this.#reportError(error, `[image paste: ${image.name}]`));
      return;
    }

    if (!this.transformPastedText) return;
    const text = event.clipboardData?.getData('text/plain');
    if (text === undefined) return;
    const transformed = this.transformPastedText(text);
    if (transformed === text) return;
    event.preventDefault();
    this.#replaceDocumentSourceSelection(textarea, transformed);
  };

  #replaceDocumentSourceSelection(
    textarea: HTMLTextAreaElement,
    text: string,
    start = textarea.selectionStart,
    end = textarea.selectionEnd,
  ): void {
    textarea.value =
      textarea.value.slice(0, start) + text + textarea.value.slice(end);
    const cursor = start + text.length;
    textarea.setSelectionRange(cursor, cursor);
    this.documentSourceValue = textarea.value;
    this.value = textarea.value;
    this.#emitInput('source-edit');
  }

  #handleBlockSourceInput = (event: InputEvent): void => {
    this.blockSourceValue = (event.currentTarget as HTMLTextAreaElement).value;
  };

  #handleBlockSourceKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelBlockSourceEdit();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      this.applyBlockSourceEdit();
    }
  };
}

declare global {
  interface HTMLElementTagNameMap {
    'wysiwyg-markdown': WysiwygMarkdownElement;
  }
}
