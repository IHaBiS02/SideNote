import type { Node as ProseMirrorNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view';
import { markdownSchema } from '../core/markdown';
import { clamp } from './caret-mapping';

export interface CodeHighlightToken {
  from: number;
  to: number;
  className: string;
}

export type CodeHighlighter = (
  code: string,
  language: string,
) => readonly CodeHighlightToken[];

type CodeCopyFeedbackState = 'idle' | 'success' | 'error';

export const CODE_HIGHLIGHT_REFRESH_META = 'wysiwygMarkdownRefreshCodeHighlight';
const codeHighlightPluginKey = new PluginKey<DecorationSet>('codeHighlight');

export interface CodeBlockNodeViewOptions {
  isEditable: () => boolean;
  showCodeBlockHeader: () => boolean;
  showCodeLineNumbers: () => boolean;
  registerRefresh: (refresh: () => void) => () => void;
}

export function parseCodeBlockLanguage(params: unknown): {
  info: string;
  language: string;
} {
  const info = String(params ?? '').trim();
  const language = info.split(/\s+/)[0] || '';
  return { info, language };
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.readOnly = true;
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  document.body.append(textarea);
  textarea.select();
  try {
    if (!document.execCommand('copy')) {
      throw new Error('The browser rejected the copy command.');
    }
  } finally {
    textarea.remove();
  }
}

function buildCodeHighlightDecorations(
  documentNode: ProseMirrorNode,
  highlighter?: CodeHighlighter,
): DecorationSet {
  if (!highlighter) return DecorationSet.empty;
  const decorations: Decoration[] = [];

  documentNode.descendants((node, position) => {
    if (node.type !== markdownSchema.nodes.code_block) return true;
    const language = parseCodeBlockLanguage(node.attrs.params).language || 'text';
    let tokens: readonly CodeHighlightToken[];
    try {
      tokens = highlighter(node.textContent, language) ?? [];
    } catch {
      return false;
    }

    for (const token of tokens) {
      const from = clamp(token.from, 0, node.textContent.length);
      const to = clamp(token.to, from, node.textContent.length);
      if (from === to || !token.className.trim()) continue;
      decorations.push(
        Decoration.inline(position + 1 + from, position + 1 + to, {
          class: token.className,
        }),
      );
    }
    return false;
  });

  return DecorationSet.create(documentNode, decorations);
}

export function createCodeHighlightPlugin(
  getHighlighter: () => CodeHighlighter | undefined,
): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: codeHighlightPluginKey,
    state: {
      init: (_config, state) => buildCodeHighlightDecorations(state.doc, getHighlighter()),
      apply: (tr, decorations) => {
        if (tr.docChanged || tr.getMeta(CODE_HIGHLIGHT_REFRESH_META)) {
          return buildCodeHighlightDecorations(tr.doc, getHighlighter());
        }
        return decorations;
      },
    },
    props: {
      decorations: (state) => codeHighlightPluginKey.getState(state) ?? DecorationSet.empty,
    },
  });
}

export function createCodeBlockNodeView(
  initialNode: ProseMirrorNode,
  view: EditorView,
  getPos: () => number | undefined,
  options: CodeBlockNodeViewOptions,
): NodeView {
  const container = document.createElement('div');
  container.className = 'code-block-container';

  const header = document.createElement('div');
  header.className = 'code-block-header';
  header.setAttribute('part', 'code-block-header');
  header.contentEditable = 'false';

  const languageControl = document.createElement('span');
  languageControl.className = 'code-block-language-control';
  languageControl.setAttribute('part', 'code-block-language-control');

  const languageEditor = document.createElement('input');
  languageEditor.type = 'text';
  languageEditor.className = 'code-block-language code-block-language-editor';
  languageEditor.setAttribute('part', 'code-block-language-editor');
  languageEditor.setAttribute('aria-label', 'Code language');
  languageEditor.title = 'Edit code language';
  languageEditor.placeholder = 'text';
  languageEditor.autocomplete = 'off';
  languageEditor.spellcheck = false;
  languageEditor.readOnly = !options.isEditable();

  const languageDisplay = document.createElement('span');
  languageDisplay.className = 'code-block-language code-block-language-display';
  languageDisplay.setAttribute('part', 'code-block-language');
  languageDisplay.setAttribute('aria-hidden', 'true');
  languageControl.append(languageEditor, languageDisplay);

  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'copy-code-button';
  copyButton.setAttribute('part', 'copy-code-button');
  copyButton.setAttribute('aria-label', 'Copy code');
  copyButton.setAttribute('aria-live', 'polite');
  copyButton.setAttribute('aria-atomic', 'true');
  copyButton.title = 'Copy code';
  copyButton.textContent = '📄';

  const pre = document.createElement('pre');
  pre.className = 'code-block-body';
  pre.setAttribute('part', 'code-block-body');
  const code = document.createElement('code');
  code.className = 'hljs';
  pre.append(code);

  const body = document.createElement('div');
  body.className = 'code-block-content';

  const lineNumbers = document.createElement('pre');
  lineNumbers.className = 'code-line-numbers';
  lineNumbers.setAttribute('part', 'code-line-numbers');
  lineNumbers.setAttribute('aria-hidden', 'true');
  lineNumbers.contentEditable = 'false';
  const lineNumberCode = document.createElement('code');
  lineNumbers.append(lineNumberCode);

  body.append(lineNumbers, pre);
  header.append(languageControl, copyButton);
  container.append(header, body);

  let node = initialNode;
  let copyFeedbackState: CodeCopyFeedbackState = 'idle';
  let copyFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  const clearFeedbackTimer = (): void => {
    if (copyFeedbackTimer !== undefined) {
      clearTimeout(copyFeedbackTimer);
      copyFeedbackTimer = undefined;
    }
  };

  const renderCopyFeedback = (): void => {
    copyButton.dataset.copyState = copyFeedbackState;
    if (copyFeedbackState === 'success') {
      copyButton.textContent = '✓';
      copyButton.setAttribute('aria-label', 'Code copied');
      copyButton.title = 'Code copied';
    } else if (copyFeedbackState === 'error') {
      copyButton.textContent = '!';
      copyButton.setAttribute('aria-label', 'Copy failed');
      copyButton.title = 'Copy failed';
    } else {
      copyButton.textContent = '📄';
      copyButton.setAttribute('aria-label', 'Copy code');
      copyButton.title = 'Copy code';
    }
  };

  const setCopyFeedback = (nextState: Exclude<CodeCopyFeedbackState, 'idle'>): void => {
    if (destroyed) return;
    clearFeedbackTimer();
    copyFeedbackState = nextState;
    renderCopyFeedback();
    copyFeedbackTimer = setTimeout(() => {
      copyFeedbackTimer = undefined;
      if (destroyed) return;
      copyFeedbackState = 'idle';
      renderCopyFeedback();
    }, 1000);
  };

  const syncChrome = (): void => {
    const editable = options.isEditable();
    if (!editable && !languageEditor.readOnly) {
      languageEditor.blur();
    }
    languageEditor.readOnly = !editable;
    header.hidden = !options.showCodeBlockHeader();
    const lineCount = Number(body.dataset.lineCount ?? 0);
    const showLineNumbers = options.showCodeLineNumbers() && lineCount > 1;
    lineNumbers.hidden = !showLineNumbers;
    body.toggleAttribute('data-line-numbers', showLineNumbers);
  };

  const updatePresentation = (): void => {
    const { language: storedLanguage } = parseCodeBlockLanguage(node.attrs.params);
    const codeLanguage = storedLanguage || 'text';
    if (!languageEditor.matches(':focus')) languageEditor.value = storedLanguage;
    languageDisplay.textContent = codeLanguage;
    code.dataset.language = codeLanguage;

    const lines = node.textContent.split('\n');
    lineNumberCode.textContent = lines.map((_line, index) => index + 1).join('\n');
    body.dataset.lineCount = String(lines.length);
    syncChrome();
    renderCopyFeedback();
  };

  const commitLanguageEdit = (): void => {
    if (languageEditor.readOnly) return;
    const { info: currentParams, language: currentLanguage } = parseCodeBlockLanguage(
      node.attrs.params,
    );
    const nextLanguage = parseCodeBlockLanguage(languageEditor.value).language.replaceAll('`', '');
    const suffix = currentParams.slice(currentLanguage.length);
    const nextParams = nextLanguage ? `${nextLanguage}${suffix}`.trim() : '';
    if (nextParams === currentParams) return;

    const position = getPos();
    if (typeof position !== 'number') return;
    view.dispatch(
      view.state.tr
        .setNodeMarkup(position, undefined, {
          ...node.attrs,
          params: nextParams || null,
        })
        .setMeta('wysiwygMarkdownSource', 'command'),
    );
  };

  const cancelLanguageEdit = (): void => {
    languageEditor.value = parseCodeBlockLanguage(node.attrs.params).language;
    languageEditor.blur();
  };

  const handleLanguageEditorKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      languageEditor.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelLanguageEdit();
    }
  };

  const handleLanguageEditorInput = (event: Event): void => {
    event.stopPropagation();
  };

  const handleCopy = async (): Promise<void> => {
    try {
      await copyTextToClipboard(node.textContent);
      setCopyFeedback('success');
    } catch {
      setCopyFeedback('error');
    }
  };

  languageEditor.addEventListener('input', handleLanguageEditorInput);
  languageEditor.addEventListener('keydown', handleLanguageEditorKeyDown);
  languageEditor.addEventListener('blur', commitLanguageEdit);
  copyButton.addEventListener('click', handleCopy);
  const unregisterRefresh = options.registerRefresh(syncChrome);
  updatePresentation();

  return {
    dom: container,
    contentDOM: code,
    update: (updatedNode) => {
      if (updatedNode.type !== node.type) return false;
      node = updatedNode;
      updatePresentation();
      return true;
    },
    stopEvent: (event) =>
      event.target instanceof Node &&
      (header.contains(event.target) || lineNumbers.contains(event.target)),
    ignoreMutation: (mutation) => {
      if (mutation.type === 'selection') {
        return header.contains(mutation.target) || lineNumbers.contains(mutation.target);
      }
      return (
        !code.contains(mutation.target) ||
        (mutation.target === code && mutation.type === 'attributes')
      );
    },
    destroy: () => {
      destroyed = true;
      clearFeedbackTimer();
      unregisterRefresh();
      languageEditor.removeEventListener('input', handleLanguageEditorInput);
      languageEditor.removeEventListener('keydown', handleLanguageEditorKeyDown);
      languageEditor.removeEventListener('blur', commitLanguageEdit);
      copyButton.removeEventListener('click', handleCopy);
    },
  };
}
