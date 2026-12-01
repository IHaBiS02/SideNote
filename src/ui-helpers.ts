const DROPDOWN_VIEWPORT_MARGIN_PX = 6;
const dropdownCleanups = new WeakMap<Element, () => void>();

/**
 * Creates and shows a dropdown element attached to the document body.
 * @param {Object} options
 * @param {string} options.className - CSS class for the dropdown.
 * @param {function(HTMLDivElement): void} options.populate - Callback to populate dropdown content.
 * @param {string[]} [options.excludeFromClose] - CSS selectors to exclude from outside-click closing.
 * @returns {HTMLDivElement | null} The dropdown element, or null if an existing dropdown was toggled closed.
 */
interface DropdownOptions {
  className: string;
  populate: (dropdown: HTMLDivElement) => void;
  excludeFromClose?: string[];
}

interface InlineTitleEditOptions {
  heading: HTMLElement;
  initialValue: string;
  inputId?: string;
  ariaLabel?: string;
  selectAll?: boolean;
  onCommit: (value: string, input: HTMLInputElement) => void | Promise<void>;
}

function createDropdown({
  className,
  populate,
  excludeFromClose = [],
}: DropdownOptions): HTMLDivElement | null {
  // Remove any existing dropdown of the same class
  const existing = document.querySelector(`.${className}`);
  if (existing) {
    dropdownCleanups.get(existing)?.();
    existing.remove();
    return null;
  }

  const dropdown = document.createElement('div');
  dropdown.classList.add(className);

  populate(dropdown);

  document.body.appendChild(dropdown);

  let closeDropdown: ((event: MouseEvent) => void) | null = null;
  const detachListener = (): void => {
    if (!closeDropdown) return;
    document.removeEventListener('click', closeDropdown);
    closeDropdown = null;
    dropdownCleanups.delete(dropdown);
  };
  dropdownCleanups.set(dropdown, detachListener);

  // Close when clicking outside
  setTimeout(() => {
    if (!dropdown.isConnected) {
      dropdownCleanups.delete(dropdown);
      return;
    }
    closeDropdown = (event: MouseEvent) => {
      if (!dropdown.isConnected) {
        detachListener();
        return;
      }
      const target = event.target;
      // Check if click is on the dropdown itself
      if (target instanceof Node && dropdown.contains(target)) return;

      // Check if click is on any excluded selectors
      if (target instanceof Element) {
        for (const selector of excludeFromClose) {
          if (target.matches(selector) || target.closest(selector)) return;
        }
      }

      dropdown.remove();
      detachListener();
    };
    document.addEventListener('click', closeDropdown);
  }, 0);

  return dropdown;
}

function positionDropdownNearButton(
  dropdown: HTMLDivElement,
  button: HTMLButtonElement,
): void {
  const rect = button.getBoundingClientRect();
  const margin = DROPDOWN_VIEWPORT_MARGIN_PX;
  const left = Math.min(rect.left, window.innerWidth - dropdown.offsetWidth - margin);
  const topAbove = rect.top - dropdown.offsetHeight - margin;
  const top = topAbove >= margin ? topAbove : rect.bottom + margin;

  dropdown.style.left = `${Math.max(margin, left)}px`;
  setDropdownTop(dropdown, top);
}

function setDropdownTop(dropdown: HTMLDivElement, top: number): void {
  const margin = DROPDOWN_VIEWPORT_MARGIN_PX;
  const maxTop = window.innerHeight - dropdown.offsetHeight - margin;
  const boundedTop = Math.min(Math.max(margin, top), Math.max(margin, maxTop));
  dropdown.style.top = `${boundedTop}px`;
}

/**
 * Replaces a heading element with an inline text input and commits once on
 * Enter, Escape, or blur (ignoring IME composition).
 */
function startInlineTitleEdit({
  heading,
  initialValue,
  inputId,
  ariaLabel,
  selectAll = false,
  onCommit,
}: InlineTitleEditOptions): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  if (inputId) input.id = inputId;
  input.className = 'title-input';
  if (ariaLabel) input.setAttribute('aria-label', ariaLabel);
  input.value = initialValue;

  let finished = false;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    void onCommit(input.value, input);
  };

  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  });
  input.addEventListener('blur', finish);

  heading.replaceWith(input);
  input.focus();
  if (selectAll) input.select();
  return input;
}

export {
  createDropdown,
  positionDropdownNearButton,
  setDropdownTop,
  startInlineTitleEdit,
};
