// Import required DOM elements
import {
  deletedItemsList
} from '../dom.js';

// Import required functions from other modules
import { restoreItem, purgeItems } from '../folders.js';
import { isFolder } from '../folder-model.js';
import { getAllImageObjectsFromDB, restoreImage, deleteImagePermanently } from '../database/index.js';

// Import state from state module
import {
  deletedNotes,
  folders
} from '../state.js';

import { THIRTY_DAYS_MS } from '../constants.js';
import { createBlobUrlTracker } from '../utils.js';
import { createImageThumbnail, formatImageDisplayName } from './image-manager.js';
import type { ListItem, StoredImage } from '../types.js';

type DeletedNoteItem = ListItem & {
  type: 'note' | 'folder';
  deletedAt: number;
};

type DeletedImageItem = StoredImage & {
  type: 'image';
  deletedAt: number;
};

type DeletedItem = DeletedNoteItem | DeletedImageItem;

const recycleBinBlobUrls = createBlobUrlTracker();
let recycleBinRenderVersion = 0;

function createDeletionDateSpan(deletedAt: number): HTMLSpanElement {
  const deletionDate = new Date(deletedAt + THIRTY_DAYS_MS);
  const deletionDateSpan = document.createElement('span');
  deletionDateSpan.textContent = `Deletes on: ${deletionDate.toLocaleString()}`;
  deletionDateSpan.classList.add('deletion-date');
  return deletionDateSpan;
}

function createDeletedListItem(item: DeletedItem): HTMLLIElement {
  const li = document.createElement('li');
  li.dataset.itemId = item.id;
  li.dataset.itemType = item.type;

  const itemInfo = document.createElement('div');
  itemInfo.classList.add('item-info');

  if (item.type !== 'image') {
    itemInfo.classList.add('note-info');
    const titleSpan = document.createElement('span');
    titleSpan.textContent = `${item.type === 'folder' ? '📁 ' : ''}${item.title}`;
    itemInfo.appendChild(titleSpan);
    itemInfo.appendChild(createDeletionDateSpan(item.deletedAt));
  } else {
    itemInfo.classList.add('image-info');
    itemInfo.appendChild(createImageThumbnail(item.blob, recycleBinBlobUrls));

    const textContainer = document.createElement('div');
    textContainer.classList.add('text-container');

    const imageName = document.createElement('span');
    imageName.classList.add('image-name');
    imageName.textContent = formatImageDisplayName(item.id);
    textContainer.appendChild(imageName);
    textContainer.appendChild(createDeletionDateSpan(item.deletedAt));
    itemInfo.appendChild(textContainer);
  }

  const buttonContainer = document.createElement('div');
  buttonContainer.classList.add('button-container');

  const labelKind = item.type !== 'image' ? 'Note' : 'Image';

  const restoreSpan = document.createElement('span');
  restoreSpan.textContent = '♻️';
  restoreSpan.title = `Restore ${labelKind}`;
  restoreSpan.classList.add('restore-item-icon');
  restoreSpan.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (item.type !== 'image') {
      await restoreItem(item.id);
    } else {
      await restoreImage(item.id);
    }
    void renderDeletedItemsList();
  });

  const deleteSpan = document.createElement('span');
  deleteSpan.textContent = '🗑️';
  deleteSpan.title = `Delete ${labelKind} Permanently`;
  deleteSpan.classList.add('delete-item-icon');
  deleteSpan.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (item.type !== 'image') {
      await purgeItems([item.id]);
    } else {
      await deleteImagePermanently(item.id);
    }
    void renderDeletedItemsList();
  });

  li.appendChild(itemInfo);
  buttonContainer.appendChild(restoreSpan);
  buttonContainer.appendChild(deleteSpan);
  li.appendChild(buttonContainer);
  return li;
}

/**
 * Renders the list of deleted items.
 */
// === 휴지통 항목 렌더링 ===

async function renderDeletedItemsList(): Promise<void> {
  const version = ++recycleBinRenderVersion;

  // 1. 삭제된 노트와 이미지 가져오기
  const deletedImageObjects = (await getAllImageObjectsFromDB()).filter(
    (img): img is StoredImage & { deletedAt: number } => typeof img.deletedAt === 'number',
  );
  if (version !== recycleBinRenderVersion) return;

  // 2. 노트와 이미지를 합쳐서 정렬
  const deletedFolderIds = new Set(
    folders.filter(f => typeof f.metadata.deletedAt === 'number').map(f => f.id),
  );
  const deletedNoteItems: DeletedNoteItem[] = [...deletedNotes, ...folders]
    .filter(
      (item): item is ListItem & { metadata: { deletedAt: number } } => (
        typeof item.metadata.deletedAt === 'number'
        && (!item.parentId || !deletedFolderIds.has(item.parentId))
      ),
    )
    .map(item => ({
      ...item,
      type: isFolder(item) ? 'folder' : 'note',
      deletedAt: item.metadata.deletedAt,
    }));

  const deletedItems: DeletedItem[] = [
    ...deletedNoteItems,
    ...deletedImageObjects.map(image => ({
      ...image,
      type: 'image' as const,
    })),
  ];
  deletedItems.sort((a, b) => b.deletedAt - a.deletedAt);

  // 3. Render list
  recycleBinBlobUrls.revokeAll();
  const fragment = document.createDocumentFragment();
  deletedItems.forEach(item => fragment.appendChild(createDeletedListItem(item)));
  deletedItemsList.replaceChildren(fragment);
}


// Export functions
export {
  renderDeletedItemsList
};
