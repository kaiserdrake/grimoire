// Pure keyboard accessibility helpers for interactive non-button elements
// (e.g., list rows, cards, draggable tiles, table rows).

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isActivationKey(key) {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  if (typeof target.tagName === 'string' && EDITABLE_TAGS.has(target.tagName.toUpperCase())) {
    return true;
  }
  return false;
}

/**
 * Returns an onKeyDown handler that triggers `handler` on Enter or Space,
 * ignoring bubbled events from nested inputs/buttons or already-prevented events.
 */
export function onActivateKey(handler) {
  if (typeof handler !== 'function') return undefined;
  return (e) => {
    if (!e || e.defaultPrevented) return;
    if (!isActivationKey(e.key)) return;
    if (e.target && e.currentTarget && e.target !== e.currentTarget) {
      if (isEditableTarget(e.target)) return;
      const tag = typeof e.target.tagName === 'string' ? e.target.tagName.toUpperCase() : '';
      if (tag === 'BUTTON' || tag === 'A') return;
    }
    if (typeof e.preventDefault === 'function') e.preventDefault();
    handler(e);
  };
}

/**
 * Builds standard keyboard + ARIA props for a clickable non-button element.
 */
export function interactiveProps(onClick, { label, disabled = false, role = 'button' } = {}) {
  const props = {
    role,
    tabIndex: disabled ? -1 : 0,
  };
  if (label !== undefined) props['aria-label'] = label;
  if (disabled) {
    props['aria-disabled'] = true;
  } else if (typeof onClick === 'function') {
    props.onClick = onClick;
    props.onKeyDown = onActivateKey(onClick);
  }
  return props;
}
