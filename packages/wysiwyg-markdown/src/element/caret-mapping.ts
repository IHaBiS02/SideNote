import { Selection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { parseMarkdown, serializeMarkdown } from '../core/markdown';

const CURSOR_MARKER_BASE = 'WYSIWYGCURSORMARKER';

const SOURCE_MIRROR_STYLE_PROPERTIES = [
  'direction',
  'font-family',
  'font-size',
  'font-style',
  'font-variant',
  'font-weight',
  'letter-spacing',
  'line-height',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'tab-size',
  'text-align',
  'text-indent',
  'text-transform',
  'white-space',
  'word-break',
  'overflow-wrap',
] as const;

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(value, maximum));
}

export function createUniqueCursorMarker(text: string): string {
  let marker = CURSOR_MARKER_BASE;
  while (text.includes(marker)) {
    marker += 'X';
  }
  return marker;
}

export function markdownOffsetAtPosition(
  state: EditorState,
  currentMarkdown: string,
  position: number,
): number | undefined {
  const { doc, schema } = state;
  const canonicalMarkdown = serializeMarkdown(doc);
  if (canonicalMarkdown !== currentMarkdown) return undefined;

  let insertionPosition = clamp(position, 0, doc.content.size);
  let resolved = doc.resolve(insertionPosition);
  if (!resolved.parent.inlineContent) {
    const nearbySelection =
      Selection.findFrom(resolved, 1, true) ??
      Selection.findFrom(resolved, -1, true);
    if (!nearbySelection) return undefined;
    insertionPosition = nearbySelection.from;
    resolved = doc.resolve(insertionPosition);
  }

  const marker = createUniqueCursorMarker(canonicalMarkdown);
  try {
    const markerNode = schema.text(marker, resolved.marks());
    const markedDocument = state.tr.insert(insertionPosition, markerNode).doc;
    const markedMarkdown = serializeMarkdown(markedDocument);
    const markerOffset = markedMarkdown.indexOf(marker);
    if (markerOffset < 0) return undefined;
    const withoutMarker =
      markedMarkdown.slice(0, markerOffset) +
      markedMarkdown.slice(markerOffset + marker.length);
    return withoutMarker === canonicalMarkdown ? markerOffset : undefined;
  } catch {
    return undefined;
  }
}

export function proseMirrorPositionAtMarkdownOffset(
  markdown: string,
  offset: number,
): number {
  const safeOffset = clamp(offset, 0, markdown.length);
  const parsedDocument = parseMarkdown(markdown);
  const fallbackPosition = markdown.length
    ? Math.round((safeOffset / markdown.length) * parsedDocument.content.size)
    : 0;

  const marker = createUniqueCursorMarker(markdown);
  try {
    const markedMarkdown =
      markdown.slice(0, safeOffset) + marker + markdown.slice(safeOffset);
    const markedDocument = parseMarkdown(markedMarkdown);
    let markerPosition: number | undefined;
    markedDocument.descendants((node, position) => {
      if (markerPosition !== undefined) return false;
      if (!node.isText) return true;
      const index = node.text?.indexOf(marker) ?? -1;
      if (index < 0) return true;
      markerPosition = position + index;
      return false;
    });
    if (markerPosition === undefined) return fallbackPosition;

    const canonicalMarkdown = serializeMarkdown(parsedDocument);
    const markedCanonicalMarkdown = serializeMarkdown(markedDocument);
    if (markedCanonicalMarkdown.replaceAll(marker, '') !== canonicalMarkdown) {
      return fallbackPosition;
    }
    return Math.min(markerPosition, parsedDocument.content.size);
  } catch {
    return fallbackPosition;
  }
}

export function centerSourceCaret(source: HTMLTextAreaElement, offset: number): void {
  if (source.clientWidth <= 0 || source.clientHeight <= 0) return;
  const view = source.ownerDocument.defaultView;
  if (!view) return;
  const computed = view.getComputedStyle(source);
  const mirror = source.ownerDocument.createElement('div');
  const marker = source.ownerDocument.createElement('span');
  mirror.className = 'source-caret-mirror';
  marker.className = 'source-caret-marker';

  for (const property of SOURCE_MIRROR_STYLE_PROPERTIES) {
    mirror.style.setProperty(property, computed.getPropertyValue(property));
  }
  mirror.style.position = 'fixed';
  mirror.style.left = '-10000px';
  mirror.style.top = '0';
  mirror.style.boxSizing = 'border-box';
  mirror.style.width = `${source.clientWidth}px`;
  mirror.style.height = 'auto';
  mirror.style.minHeight = '0';
  mirror.style.overflow = 'hidden';
  mirror.style.visibility = 'hidden';
  mirror.style.margin = '0';
  mirror.textContent = source.value.slice(0, offset);
  marker.textContent = '\u200b';
  mirror.append(marker);
  source.ownerDocument.body.append(mirror);

  try {
    const mirrorRect = mirror.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    const fontSize = Number.parseFloat(computed.fontSize) || 16;
    const lineHeight = Number.parseFloat(computed.lineHeight) || fontSize * 1.2;
    const caretTop = markerRect.top - mirrorRect.top;
    const desiredScrollTop = caretTop - (source.clientHeight - lineHeight) / 2;
    const maxScrollTop = Math.max(0, source.scrollHeight - source.clientHeight);
    source.scrollTop = clamp(desiredScrollTop, 0, maxScrollTop);
  } finally {
    mirror.remove();
  }
}

export function centerWysiwygPosition(
  view: EditorView,
  mount: HTMLElement,
  position: number,
): void {
  if (mount.clientHeight <= 0) return;

  try {
    const caret = view.coordsAtPos(position);
    const mountRect = mount.getBoundingClientRect();
    const caretCenter = (caret.top + caret.bottom) / 2;
    const viewportCenter = mountRect.top + mount.clientHeight / 2;
    const desiredScrollTop = mount.scrollTop + caretCenter - viewportCenter;
    const maxScrollTop = Math.max(0, mount.scrollHeight - mount.clientHeight);
    mount.scrollTop = clamp(desiredScrollTop, 0, maxScrollTop);
  } catch {
    // Invalid or non-layout positions keep the browser's native scroll state.
  }
}
