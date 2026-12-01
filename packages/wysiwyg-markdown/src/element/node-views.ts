import type { Node as ProseMirrorNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';

export type ImageResolver = (source: string) => Promise<string | null> | string | null;

export interface ImageNodeViewOptions {
  getResolver: () => ImageResolver | undefined;
  reportError: (error: unknown, source: string) => void;
}

export interface ListItemNodeViewOptions {
  isEditable: () => boolean;
  registerRefresh: (refresh: () => void) => () => void;
}

function revokeResolvedImage(source: string | null): void {
  if (source?.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(source);
  }
}

export function createImageNodeView(
  initialNode: ProseMirrorNode,
  options: ImageNodeViewOptions,
): NodeView {
  const image = document.createElement('img');
  let node = initialNode;
  let resolvedSource: string | null = null;
  let destroyed = false;
  let requestId = 0;

  const updateSource = async (source: string): Promise<void> => {
    const currentRequestId = ++requestId;
    image.dataset.source = source;
    image.alt = node.attrs.alt ?? '';
    image.title = node.attrs.title ?? '';

    try {
      const resolver = options.getResolver();
      const nextSource = resolver ? await resolver(source) : source;
      if (destroyed || currentRequestId !== requestId) {
        revokeResolvedImage(nextSource);
        return;
      }

      if (resolvedSource !== nextSource) {
        revokeResolvedImage(resolvedSource);
        resolvedSource = nextSource;
      }

      if (resolvedSource) {
        image.src = resolvedSource;
        image.removeAttribute('data-missing');
      } else {
        image.removeAttribute('src');
        image.dataset.missing = 'true';
        image.alt = node.attrs.alt || `Image not found: ${source}`;
      }
    } catch (error) {
      if (destroyed || currentRequestId !== requestId) return;
      revokeResolvedImage(resolvedSource);
      resolvedSource = null;
      image.removeAttribute('src');
      image.dataset.missing = 'true';
      options.reportError(error, source);
    }
  };

  void updateSource(node.attrs.src);
  return {
    dom: image,
    update: (updatedNode) => {
      if (updatedNode.type !== node.type) return false;
      revokeResolvedImage(resolvedSource);
      resolvedSource = null;
      node = updatedNode;
      void updateSource(updatedNode.attrs.src);
      return true;
    },
    destroy: () => {
      destroyed = true;
      requestId += 1;
      revokeResolvedImage(resolvedSource);
      resolvedSource = null;
    },
  };
}

export function createListItemNodeView(
  initialNode: ProseMirrorNode,
  view: EditorView,
  getPos: () => number | undefined,
  options: ListItemNodeViewOptions,
): NodeView {
  const item = document.createElement('li');
  let node = initialNode;

  if (node.attrs.checked === null) {
    return { dom: item, contentDOM: item };
  }

  item.dataset.task = 'true';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.contentEditable = 'false';
  checkbox.setAttribute('aria-label', 'Toggle task');
  checkbox.checked = Boolean(node.attrs.checked);
  checkbox.disabled = !options.isEditable();

  const content = document.createElement('div');
  content.className = 'task-content';
  item.append(checkbox, content);
  item.dataset.checked = checkbox.checked ? 'true' : 'false';

  const syncEditable = (): void => {
    checkbox.disabled = !options.isEditable();
  };

  const handleChange = (): void => {
    if (!options.isEditable()) {
      checkbox.checked = Boolean(node.attrs.checked);
      return;
    }
    const position = getPos();
    if (typeof position !== 'number') return;
    view.dispatch(
      view.state.tr
        .setNodeMarkup(position, undefined, {
          ...node.attrs,
          checked: checkbox.checked,
        })
        .setMeta('wysiwygMarkdownSource', 'command'),
    );
  };

  checkbox.addEventListener('change', handleChange);
  const unregisterRefresh = options.registerRefresh(syncEditable);

  return {
    dom: item,
    contentDOM: content,
    update: (updatedNode) => {
      if (
        updatedNode.type !== node.type ||
        updatedNode.attrs.checked === null
      ) {
        return false;
      }
      node = updatedNode;
      checkbox.checked = Boolean(updatedNode.attrs.checked);
      syncEditable();
      item.dataset.checked = checkbox.checked ? 'true' : 'false';
      return true;
    },
    stopEvent: (event) => event.target === checkbox,
    destroy: () => {
      unregisterRefresh();
      checkbox.removeEventListener('change', handleChange);
    },
  };
}
