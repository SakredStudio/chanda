import test from 'node:test';
import assert from 'node:assert/strict';
import { ICON_NAMES, icon } from '../lib/icons.js';

test('icons: exports clean inline SVG line icons using currentColor and aria-hidden', () => {
  assert.ok(Array.isArray(ICON_NAMES) && ICON_NAMES.length >= 20, 'Expected full icon set');

  for (const name of ICON_NAMES) {
    const svg = icon(name);
    assert.ok(svg.startsWith('<svg '), `Icon ${name} must render an <svg>`);
    assert.ok(svg.includes('stroke="currentColor"'), `Icon ${name} must use currentColor`);
    assert.ok(svg.includes('aria-hidden="true"'), `Icon ${name} must be aria-hidden`);
    assert.ok(svg.includes('width="20"'), `Icon ${name} default size should be ~20px`);
  }

  const big = icon('wallet', { size: 28, className: 'custom-ico' });
  assert.ok(big.includes('width="28"') && big.includes('height="28"'));
  assert.ok(big.includes('custom-ico'));
  assert.equal(icon('nonexistent-icon-xyz'), '');
});
