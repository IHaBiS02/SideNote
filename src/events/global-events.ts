// Import DOM elements for global events
import {
  imageManagementView
} from '../dom.js';

// Import functions from other modules
import { applyMode } from '../settings.js';
import { goBack } from './navigation.js';
import { closeImageModal } from '../notes_view/image-modal.js';
import { closeImageManagerDropdowns } from '../notes_view/image-manager.js';

// Import state from state module
import {
  globalSettings
} from '../state.js';

// === Global Event Listeners ===

function initializeGlobalEvents(): void {
  // ESC key to close/go back
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      // Close image modal if open first
      if (closeImageModal()) return;
      // Otherwise go back
      goBack();
    }
  });

  // System theme change detection
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (globalSettings.mode === 'system') {
      applyMode('system');
    }
  });

  // Close dropdowns in image management screen
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (imageManagementView.style.display === 'block') {
      closeImageManagerDropdowns(target);
    }
  });
}

// Export functions
export {
  initializeGlobalEvents
};
