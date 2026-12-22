import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUTTON_VARIANT_NAMES, buildChakraComponents } from '../src/theme/components.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');

test('Chakra theme defines all four shared Button variants with visible focus', () => {
  const components = buildChakraComponents();
  assert.ok(components.Button, 'Button component theme missing');
  assert.ok(components.Button.baseStyle._focusVisible?.outline, 'Button must define visible focus outline');

  for (const variant of BUTTON_VARIANT_NAMES) {
    const def = components.Button.variants[variant];
    assert.ok(def, `Missing Button variant: ${variant}`);
    assert.ok(def.bg, `Button.${variant} must define bg`);
    assert.ok(def.color, `Button.${variant} must define color`);
    assert.ok(def._hover, `Button.${variant} must define _hover`);
  }
});

test('Chakra theme defines unified Modal chrome (overlay, dialog, header, body, footer, closeButton)', () => {
  const { Modal } = buildChakraComponents();
  assert.ok(Modal?.baseStyle, 'Modal.baseStyle missing');
  assert.equal(Modal.baseStyle.overlay.backdropFilter, 'blur(4px)');
  assert.equal(Modal.baseStyle.dialog.bg, 'var(--color-bg-surface)');
  assert.equal(Modal.baseStyle.dialog.borderRadius, 'var(--radius-lg)');
  assert.ok(Modal.baseStyle.header.borderBottom, 'Modal header should have a hairline border');
  assert.ok(Modal.baseStyle.footer.borderTop, 'Modal footer should have a hairline border');
  assert.equal(Modal.baseStyle.body.overflowY, 'auto');
  assert.ok(Modal.baseStyle.closeButton._focusVisible?.outline, 'Modal closeButton must define visible focus');
});

test('package.json does not depend on @chakra-ui/icons', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(FRONTEND_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies?.['@chakra-ui/icons'], undefined);
  assert.equal(pkg.devDependencies?.['@chakra-ui/icons'], undefined);
});
