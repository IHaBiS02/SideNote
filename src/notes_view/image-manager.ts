// Import required DOM elements
import {
  imageList,
  markdownEditor
} from '../dom.js';

// Import required functions from other modules
import {
  getAllImageObjectsFromDB,
  getAllNotes,
  deleteImage,
} from '../database/index.js';
import { createBlobUrlTracker, extractImageIds } from '../utils.js';
import type { BlobUrlTracker } from '../utils.js';
import { normalizeGlobalSettings } from '../settings.js';

// Import state from state module
import {
  notes,
  globalSettings
} from '../state.js';

// Import note renderer for opening notes
import { openNote } from './note-renderer.js';

// Import image modal
import { showImageModal } from './image-modal.js';
import type { Note, StoredImage } from '../types.js';

const imageListBlobUrls = createBlobUrlTracker();
let imageListRenderVersion = 0;

function formatImageDisplayName(imageId: string): string {
  return `image_${imageId.substring(0, 8)}.png`;
}

function createImageThumbnail(
  blob: Blob | null | undefined,
  tracker: BlobUrlTracker,
): HTMLImageElement {
  const img = document.createElement('img');
  if (blob) {
    const blobUrl = tracker.create(blob);
    img.src = blobUrl;
    img.onclick = () => showImageModal(blobUrl);
  }
  return img;
}

function closeImageManagerDropdowns(outsideTarget?: Element): void {
  if (!outsideTarget || !outsideTarget.closest('.notes-dropdown, .usage-icon')) {
    document.querySelectorAll('.notes-dropdown').forEach(dropdown => dropdown.remove());
  }
  if (!outsideTarget || !outsideTarget.closest('.image-title-dropdown, .image-name')) {
    document.querySelectorAll('.image-title-dropdown').forEach(dropdown => dropdown.remove());
  }
}

function toggleAnchoredDropdown(
  anchor: HTMLElement,
  className: string,
  populate: (dropdown: HTMLDivElement) => void,
): void {
  const isAlreadyOpen = Boolean(anchor.querySelector(`.${className}`));
  closeImageManagerDropdowns();
  if (isAlreadyOpen) return;

  const dropdown = document.createElement('div');
  dropdown.classList.add(className);
  populate(dropdown);
  anchor.appendChild(dropdown);
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    console.error('Failed to copy to clipboard:', err);
    const textArea = document.createElement('textarea');
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
    } finally {
      document.body.removeChild(textArea);
    }
  }
}

function buildImageUsageMap(storedNotes: readonly Note[]): Map<string, Note[]> {
  const activeNoteIds = new Set(notes.map(note => note.id));
  const imageUsageMap = new Map<string, Note[]>();
  for (const note of storedNotes) {
    if (!activeNoteIds.has(note.id) || note.metadata.deletedAt) continue;
    for (const imageId of extractImageIds(note.content || '')) {
      const list = imageUsageMap.get(imageId);
      if (list) list.push(note);
      else imageUsageMap.set(imageId, [note]);
    }
  }
  return imageUsageMap;
}

function createImageListItem(
  imageObject: StoredImage,
  notesUsingImage: readonly Note[],
): HTMLLIElement {
  const imageId = imageObject.id;
  const isUsed = notesUsingImage.length > 0;
  const li = document.createElement('li');
  li.dataset.imageId = imageId;

  const imageInfo = document.createElement('div');
  imageInfo.classList.add('image-info');
  imageInfo.appendChild(createImageThumbnail(imageObject.blob, imageListBlobUrls));

  const imageName = document.createElement('span');
  imageName.classList.add('image-name');
  imageName.textContent = formatImageDisplayName(imageId);
  imageName.onclick = (e) => {
    e.stopPropagation();
    toggleAnchoredDropdown(e.currentTarget as HTMLElement, 'image-title-dropdown', (dropdown) => {
      dropdown.onclick = (event) => {
        if (event.target === dropdown) dropdown.remove();
      };

      const copyMarkdownItem = document.createElement('div');
      copyMarkdownItem.textContent = 'Copy Image Markdown';
      copyMarkdownItem.onclick = async (event) => {
        event.stopPropagation();
        await copyTextToClipboard(`![Image](images/${imageId}.png)`);
        dropdown.remove();
      };
      dropdown.appendChild(copyMarkdownItem);
    });
  };
  imageInfo.appendChild(imageName);
  li.appendChild(imageInfo);

  const usageIcon = document.createElement('span');
  usageIcon.classList.add('usage-icon');
  usageIcon.textContent = isUsed ? '✅' : '❌';
  usageIcon.title = isUsed ? 'Image is used in one or more notes' : 'Image is not used in any note';

  if (isUsed) {
    usageIcon.onclick = (e) => {
      e.stopPropagation();
      toggleAnchoredDropdown(e.currentTarget as HTMLElement, 'notes-dropdown', (dropdown) => {
        notesUsingImage.forEach(note => {
          const noteItem = document.createElement('div');
          noteItem.textContent = note.title;
          noteItem.onclick = async () => {
            if (!await openNote(note.id, false)) return;
            void markdownEditor.updateComplete.then(() => {
              markdownEditor.scrollToImage(`images/${imageId}.png`);
            });
          };
          dropdown.appendChild(noteItem);
        });
      });
    };
  }
  li.appendChild(usageIcon);

  const deleteIcon = document.createElement('span');
  deleteIcon.textContent = '🗑️';
  deleteIcon.classList.add('delete-image-icon');
  deleteIcon.title = 'Move Image to Recycle Bin';
  deleteIcon.onclick = async (e) => {
    e.stopPropagation();
    if (normalizeGlobalSettings(globalSettings).preventUsedImageDeletion && isUsed) {
      return;
    }
    try {
      await deleteImage(imageId);
      void renderImagesList();
    } catch (err) {
      console.error('Failed to delete image:', err);
    }
  };
  li.appendChild(deleteIcon);

  return li;
}

/**
 * Renders the list of images.
 */
async function renderImagesList(): Promise<void> {
  const version = ++imageListRenderVersion;
  try {
    const [imageObjects, storedNotes] = await Promise.all([
      getAllImageObjectsFromDB(),
      getAllNotes(),
    ]);
    if (version !== imageListRenderVersion) return;

    const imageUsageMap = buildImageUsageMap(storedNotes);
    const activeImages = imageObjects.filter(img => !img.deletedAt);

    imageListBlobUrls.revokeAll();
    const fragment = document.createDocumentFragment();
    for (const imageObject of activeImages) {
      fragment.appendChild(
        createImageListItem(imageObject, imageUsageMap.get(imageObject.id) ?? []),
      );
    }
    imageList.replaceChildren(fragment);
  } catch (err) {
    if (version !== imageListRenderVersion) return;
    console.error('Failed to render image list:', err);
    imageListBlobUrls.revokeAll();
    imageList.innerHTML = '<li>Error loading images. See console for details.</li>';
  }
}

// Export functions
export {
  showImageModal,
  renderImagesList,
  formatImageDisplayName,
  createImageThumbnail,
  closeImageManagerDropdowns,
};
