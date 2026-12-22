import test from 'node:test';
import assert from 'node:assert/strict';
import { isActivationKey, isEditableTarget, onActivateKey, interactiveProps } from '../src/utils/a11y.mjs';

test('isActivationKey matches Enter and Space variants only', () => {
  assert.equal(isActivationKey('Enter'), true);
  assert.equal(isActivationKey(' '), true);
  assert.equal(isActivationKey('Spacebar'), true);
  assert.equal(isActivationKey('Escape'), false);
  assert.equal(isActivationKey('a'), false);
  assert.equal(isActivationKey('Tab'), false);
});

test('isEditableTarget identifies inputs, textareas, selects, and contentEditable', () => {
  assert.equal(isEditableTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableTarget({ tagName: 'textarea' }), true);
  assert.equal(isEditableTarget({ tagName: 'SELECT' }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV' }), false);
  assert.equal(isEditableTarget(null), false);
});

test('onActivateKey invokes handler and preventsDefault on Enter and Space', () => {
  let calls = 0;
  const handler = onActivateKey(() => { calls += 1; });

  let prevented = false;
  handler({ key: 'Enter', preventDefault() { prevented = true; } });
  assert.equal(calls, 1);
  assert.equal(prevented, true);

  prevented = false;
  handler({ key: ' ', preventDefault() { prevented = true; } });
  assert.equal(calls, 2);
  assert.equal(prevented, true);

  prevented = false;
  handler({ key: 'Escape', preventDefault() { prevented = true; } });
  assert.equal(calls, 2);
  assert.equal(prevented, false);
});

test('onActivateKey ignores already-prevented events and bubbled events from nested controls', () => {
  let calls = 0;
  const handler = onActivateKey(() => { calls += 1; });
  const row = { tagName: 'DIV' };

  handler({ key: 'Enter', defaultPrevented: true, target: row, currentTarget: row });
  handler({ key: 'Enter', target: { tagName: 'INPUT' }, currentTarget: row });
  handler({ key: ' ', target: { tagName: 'BUTTON' }, currentTarget: row });
  handler({ key: 'Enter', target: { tagName: 'A' }, currentTarget: row });
  assert.equal(calls, 0);

  // Direct event on the row itself still fires
  handler({ key: 'Enter', target: row, currentTarget: row, preventDefault() {} });
  assert.equal(calls, 1);
});

test('interactiveProps returns role, tabIndex, aria-label, and keyboard/click handlers', () => {
  let clicked = 0;
  const props = interactiveProps(() => { clicked += 1; }, { label: 'Open game' });
  assert.equal(props.role, 'button');
  assert.equal(props.tabIndex, 0);
  assert.equal(props['aria-label'], 'Open game');
  assert.equal(props['aria-disabled'], undefined);

  props.onClick();
  props.onKeyDown({ key: 'Enter', preventDefault() {} });
  assert.equal(clicked, 2);
});

test('interactiveProps disables interaction when disabled=true', () => {
  const props = interactiveProps(() => {}, { disabled: true });
  assert.equal(props.role, 'button');
  assert.equal(props.tabIndex, -1);
  assert.equal(props['aria-disabled'], true);
  assert.equal(props.onClick, undefined);
  assert.equal(props.onKeyDown, undefined);
});
