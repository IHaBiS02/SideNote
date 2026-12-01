import { DEFAULT_PINNED_NOTE_DRAG_DELAY_MS } from '../constants.js';

const DEFAULT_MOVE_TOLERANCE_PX = 8;
const DEFAULT_DROP_HYSTERESIS_PX = 10;
const SUPPRESS_CLICK_DURATION_MS = 600;
const FLOATING_HORIZONTAL_INSET_PX = 8;
const FOLDER_DROP_INSET_RATIO = 0.2;
const AUTO_SCROLL_EDGE_PX = 35;
const AUTO_SCROLL_STEP_PX = 12;

type ItemDrop = { folderId: string } | { up: true };
let globalSuppressClickUntil = 0;

interface PinnedNoteDragOptions {
  getDragIds?: (id: string) => string[];
  canDrop?: (ids: string[], target: ItemDrop) => boolean;
  onDrop?: (ids: string[], target: ItemDrop) => Promise<void>;
  upTarget?: HTMLElement | null;
  longPressDelayMs?: number;
  moveTolerancePx?: number;
  dropHysteresisPx?: number;
}

interface DragCandidate {
  item: HTMLLIElement;
  noteId: string;
  pointerId: number;
  startX: number;
  startY: number;
  timerId: number;
}

interface ActiveDrag {
  item: HTMLLIElement;
  placeholder: HTMLLIElement;
  pointerId: number;
  grabOffsetY: number;
  dropIndex: number;
  dropBoundariesY: number[];
  initialScrollTop: number;
  ids: string[];
  idSet: Set<string>;
  originalItems: HTMLLIElement[];
  dropTarget?: ItemDrop | null;
  invalidTarget?: boolean;
}

interface PinnedNoteDragController {
  destroy: () => void;
}

type ReorderPinnedNotes = (
  orderedNoteIds: string[],
) => void | Promise<void>;

function findListItem(
  list: HTMLElement,
  target: EventTarget | null,
): HTMLLIElement | null {
  if (!(target instanceof Element)) return null;
  const item = target.closest<HTMLLIElement>('li[data-note-id]');
  return item && list.contains(item) ? item : null;
}

function pinnedNoteIds(list: HTMLElement): string[] {
  return Array.from(
    list.querySelectorAll<HTMLLIElement>('li[data-pinned="true"]'),
  ).map(item => item.dataset.noteId).filter((id): id is string => Boolean(id));
}

function movePinnedPlaceholderAtPointer(
  list: HTMLElement,
  drag: ActiveDrag,
  clientY: number,
  dropHysteresisPx: number,
): void {
  const scrollDelta = list.scrollTop - drag.initialScrollTop;
  let nextDropIndex = drag.dropIndex;

  while (nextDropIndex > 0) {
    const previousBoundary = drag.dropBoundariesY[nextDropIndex - 1]
      - scrollDelta;
    if (clientY >= previousBoundary - dropHysteresisPx) break;
    nextDropIndex -= 1;
  }

  while (nextDropIndex < drag.dropBoundariesY.length) {
    const nextBoundary = drag.dropBoundariesY[nextDropIndex] - scrollDelta;
    if (clientY <= nextBoundary + dropHysteresisPx) break;
    nextDropIndex += 1;
  }

  // Re-inserting the same placeholder on every pointermove restarts its CSS
  // opening animation in Chromium. Only touch the DOM when the drop slot has
  // genuinely changed.
  if (nextDropIndex === drag.dropIndex) return;

  const otherPinnedItems = Array.from(
    list.querySelectorAll<HTMLLIElement>('li[data-pinned="true"]'),
  ).filter((candidate) => {
    const id = candidate.dataset.noteId;
    return !id || !drag.idSet.has(id);
  });
  const insertBefore = otherPinnedItems[nextDropIndex];

  if (insertBefore) {
    list.insertBefore(drag.placeholder, insertBefore);
  } else {
    const firstUnpinnedItem = list.querySelector<HTMLLIElement>(
      'li[data-pinned="false"]',
    );
    list.insertBefore(drag.placeholder, firstUnpinnedItem);
  }
  drag.dropIndex = nextDropIndex;
}

function clearFloatingStyles(item: HTMLLIElement): void {
  item.style.removeProperty('left');
  item.style.removeProperty('top');
  item.style.removeProperty('width');
  item.style.removeProperty('height');
}

function autoScrollList(list: HTMLElement, clientY: number, bounds: DOMRect): void {
  if (clientY > bounds.bottom - AUTO_SCROLL_EDGE_PX) {
    list.scrollTop += AUTO_SCROLL_STEP_PX;
  } else if (clientY < bounds.top + AUTO_SCROLL_EDGE_PX) {
    list.scrollTop -= AUTO_SCROLL_STEP_PX;
  }
}

/**
 * Adds long-press pointer reordering to the pinned section of a note list.
 */
function createPinnedNoteDragController(
  list: HTMLElement,
  onReorder: ReorderPinnedNotes,
  options: PinnedNoteDragOptions = {},
): PinnedNoteDragController {
  const longPressDelayMs = options.longPressDelayMs
    ?? DEFAULT_PINNED_NOTE_DRAG_DELAY_MS;
  const moveTolerancePx = options.moveTolerancePx
    ?? DEFAULT_MOVE_TOLERANCE_PX;
  const dropHysteresisPx = options.dropHysteresisPx
    ?? DEFAULT_DROP_HYSTERESIS_PX;
  let highlighted: HTMLElement | null = null;
  let candidate: DragCandidate | null = null;
  let activeDrag: ActiveDrag | null = null;
  let suppressClickUntil = 0;

  const clearHighlight = (): void => {
    highlighted?.classList.remove('folder-drop-target', 'folder-drop-invalid');
    highlighted = null;
  };

  const armClickSuppression = (): void => {
    suppressClickUntil = Date.now() + SUPPRESS_CLICK_DURATION_MS;
    globalSuppressClickUntil = suppressClickUntil;
  };

  const restoreOriginalOrder = (items: readonly HTMLLIElement[], onlyConnected = false): void => {
    for (const item of items) {
      if (!onlyConnected || item.isConnected) {
        list.appendChild(item);
      }
    }
  };

  const clearCandidate = (): void => {
    if (!candidate) return;
    window.clearTimeout(candidate.timerId);
    candidate = null;
  };

  const releasePointer = (drag: ActiveDrag): void => {
    try {
      if (drag.item.hasPointerCapture?.(drag.pointerId)) {
        drag.item.releasePointerCapture?.(drag.pointerId);
      }
    } catch {
      // The browser may already have released capture during cancellation.
    }
  };

  const cleanUpActiveDrag = (drag: ActiveDrag): void => {
    clearHighlight();
    for (const item of drag.originalItems) item.style.removeProperty('display');
    delete drag.item.dataset.dragCount;
    drag.placeholder.remove();
    drag.item.classList.remove('pinned-note-dragging');
    drag.item.removeAttribute('aria-grabbed');
    clearFloatingStyles(drag.item);
    list.classList.remove('pinned-note-reorder-active');
    releasePointer(drag);
  };

  const activateCandidate = (): void => {
    const current = candidate;
    if (!current || !current.item.isConnected) {
      clearCandidate();
      return;
    }

    const bounds = current.item.getBoundingClientRect();
    const originalItems = Array.from(list.querySelectorAll<HTMLLIElement>('li[data-note-id]'));
    const ids = options.getDragIds?.(current.noteId) ?? [current.noteId];
    if (!ids.length) {
      clearCandidate();
      return;
    }

    const idSet = new Set(ids);
    for (const item of originalItems) {
      const id = item.dataset.noteId;
      if (item !== current.item && id && idSet.has(id)) {
        item.style.display = 'none';
      }
    }
    if (ids.length > 1) {
      current.item.dataset.dragCount = String(ids.length);
    }

    let dropIndex = 0;
    let dropBoundariesY: number[] = [];
    if (current.item.dataset.pinned === 'true') {
      const pinnedItems = Array.from(
        list.querySelectorAll<HTMLLIElement>('li[data-pinned="true"]'),
      );
      const currentIndex = pinnedItems.indexOf(current.item);
      if (currentIndex >= 0) {
        dropIndex = pinnedItems
          .slice(0, currentIndex)
          .filter((item) => {
            const id = item.dataset.noteId;
            return !id || !idSet.has(id);
          })
          .length;
      }
      dropBoundariesY = pinnedItems
        .filter((item) => {
          const id = item.dataset.noteId;
          return !id || !idSet.has(id);
        })
        .map((item) => {
          const itemBounds = item.getBoundingClientRect();
          return itemBounds.top + itemBounds.height / 2;
        });
    }

    const placeholder = document.createElement('li');
    placeholder.classList.add('pinned-note-drop-placeholder');
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.setAttribute('role', 'presentation');
    placeholder.style.setProperty(
      '--pinned-note-placeholder-height',
      `${bounds.height}px`,
    );

    list.insertBefore(placeholder, current.item);

    candidate = null;
    activeDrag = {
      item: current.item,
      ids,
      idSet,
      originalItems,
      placeholder,
      pointerId: current.pointerId,
      grabOffsetY: Math.min(
        bounds.height,
        Math.max(0, current.startY - bounds.top),
      ),
      dropIndex,
      dropBoundariesY,
      initialScrollTop: list.scrollTop,
    };
    suppressClickUntil = Number.POSITIVE_INFINITY;
    list.classList.add('pinned-note-reorder-active');
    current.item.classList.add('pinned-note-dragging');
    current.item.setAttribute('aria-grabbed', 'true');
    current.item.style.left = `${bounds.left + FLOATING_HORIZONTAL_INSET_PX}px`;
    current.item.style.top = `${bounds.top}px`;
    current.item.style.width = `${Math.max(
      0,
      bounds.width - FLOATING_HORIZONTAL_INSET_PX * 2,
    )}px`;
    current.item.style.height = `${bounds.height}px`;

    try {
      current.item.setPointerCapture?.(current.pointerId);
    } catch {
      // Window listeners continue the drag if pointer capture is unavailable.
    }
  };

  const finishActiveDrag = (event?: PointerEvent): void => {
    const finishedDrag = activeDrag;
    if (!finishedDrag) return;
    activeDrag = null;
    if (event?.cancelable) event.preventDefault();

    const reorder = finishedDrag.item.dataset.pinned === 'true'
      && !finishedDrag.dropTarget
      && !finishedDrag.invalidTarget;
    if (reorder) {
      for (const item of finishedDrag.originalItems) {
        const id = item.dataset.noteId;
        if (id && finishedDrag.idSet.has(id)) {
          list.insertBefore(item, finishedDrag.placeholder);
        }
      }
    } else {
      restoreOriginalOrder(finishedDrag.originalItems);
    }
    cleanUpActiveDrag(finishedDrag);
    armClickSuppression();

    const action = finishedDrag.dropTarget && options.onDrop
      ? options.onDrop(finishedDrag.ids, finishedDrag.dropTarget)
      : reorder ? onReorder(pinnedNoteIds(list)) : undefined;
    void Promise.resolve(action).catch((error) => {
      restoreOriginalOrder(finishedDrag.originalItems, true);
      console.error('Failed to move items:', error);
    });
  };

  const cancelActiveDrag = (): void => {
    const cancelledDrag = activeDrag;
    if (!cancelledDrag) return;
    activeDrag = null;

    restoreOriginalOrder(cancelledDrag.originalItems);
    cleanUpActiveDrag(cancelledDrag);
    armClickSuppression();
  };

  const updateDropTarget = (drag: ActiveDrag, clientX: number, clientY: number): boolean => {
    clearHighlight();
    drag.dropTarget = null;
    drag.invalidTarget = false;

    const under = document.elementFromPoint?.(clientX, clientY);
    const header = options.upTarget;
    const row = under?.closest<HTMLElement>('li[data-kind="folder"]');
    let target: ItemDrop | null = null;

    if (header && under && header.contains(under)) {
      target = { up: true };
      highlighted = header;
    } else if (row && list.contains(row)) {
      const folderId = row.dataset.noteId;
      const rect = row.getBoundingClientRect();
      const inset = rect.height * FOLDER_DROP_INSET_RATIO;
      if (folderId && clientY >= rect.top + inset && clientY <= rect.bottom - inset) {
        target = { folderId };
        highlighted = row;
      }
    }

    if (target) {
      const valid = options.canDrop?.(drag.ids, target) ?? true;
      drag.dropTarget = valid ? target : null;
      drag.invalidTarget = !valid;
      highlighted?.classList.add(valid ? 'folder-drop-target' : 'folder-drop-invalid');
      return true;
    }

    const bounds = list.getBoundingClientRect();
    if (
      clientY < bounds.top
      || clientY > bounds.bottom
      || clientX < bounds.left
      || clientX > bounds.right
    ) {
      drag.invalidTarget = true;
      return true;
    }

    autoScrollList(list, clientY, bounds);
    return false;
  };

  const handlePointerDown = (event: PointerEvent): void => {
    // A fresh press is a new gesture, so it must not inherit a previous drop's click suppression.
    globalSuppressClickUntil = 0;
    suppressClickUntil = 0;
    if (event.button !== 0 || event.isPrimary === false || candidate || activeDrag) {
      return;
    }
    if (event.target instanceof Element
      && event.target.closest('.button-container')) {
      return;
    }

    const item = findListItem(list, event.target);
    const noteId = item?.dataset.noteId;
    if (!item || !noteId || (item.dataset.pinned !== 'true' && !options.onDrop)) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;

    candidate = {
      item,
      noteId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      timerId: window.setTimeout(activateCandidate, longPressDelayMs),
    };
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (candidate && event.pointerId === candidate.pointerId) {
      const distance = Math.hypot(
        event.clientX - candidate.startX,
        event.clientY - candidate.startY,
      );
      if (distance > moveTolerancePx) clearCandidate();
      return;
    }

    if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
    if (event.cancelable) event.preventDefault();

    activeDrag.item.style.top = `${event.clientY - activeDrag.grabOffsetY}px`;
    if (options.onDrop && updateDropTarget(activeDrag, event.clientX, event.clientY)) {
      return;
    }
    if (activeDrag.item.dataset.pinned !== 'true') return;
    movePinnedPlaceholderAtPointer(
      list,
      activeDrag,
      event.clientY,
      dropHysteresisPx,
    );
  };

  const handlePointerEnd = (event: PointerEvent, cancelled: boolean): void => {
    if (candidate && event.pointerId === candidate.pointerId) {
      clearCandidate();
      return;
    }
    if (activeDrag && event.pointerId === activeDrag.pointerId) {
      if (cancelled) cancelActiveDrag();
      else finishActiveDrag(event);
    }
  };

  const handlePointerUp = (event: PointerEvent): void => handlePointerEnd(event, false);
  const handlePointerCancel = (event: PointerEvent): void => handlePointerEnd(event, true);

  const handleClick = (event: MouseEvent): void => {
    if (Date.now() > Math.max(suppressClickUntil, globalSuppressClickUntil)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const handleContextMenu = (event: MouseEvent): void => {
    const item = findListItem(list, event.target);
    if (item && (candidate?.item === item || activeDrag?.item === item)) {
      event.preventDefault();
    }
  };

  const handleTouchMove = (event: TouchEvent): void => {
    if (activeDrag && event.cancelable) event.preventDefault();
  };

  const handleWindowBlur = (): void => {
    clearCandidate();
    cancelActiveDrag();
  };

  const handleKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && (candidate || activeDrag)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      clearCandidate();
      cancelActiveDrag();
    }
  };
  window.addEventListener('keydown', handleKey, true);
  list.addEventListener('pointerdown', handlePointerDown);
  window.addEventListener('click', handleClick, true);
  list.addEventListener('contextmenu', handleContextMenu);
  list.addEventListener('touchmove', handleTouchMove, { passive: false });
  window.addEventListener('pointermove', handlePointerMove, { passive: false });
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerCancel);
  window.addEventListener('blur', handleWindowBlur);

  return {
    destroy: () => {
      window.removeEventListener('keydown', handleKey, true);
      clearCandidate();
      cancelActiveDrag();
      list.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('click', handleClick, true);
      list.removeEventListener('contextmenu', handleContextMenu);
      list.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('blur', handleWindowBlur);
    },
  };
}

export {
  createPinnedNoteDragController,
};

export type {
  PinnedNoteDragController,
  PinnedNoteDragOptions,
};
