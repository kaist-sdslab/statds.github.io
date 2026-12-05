import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';
const sizingSource = readFileSync(new URL('../assets/editor/image-resize.js', import.meta.url));
const { resizeImageShares, snapImageShare, snapImageSize } = await import(`data:text/javascript;base64,${sizingSource.toString('base64')}`);

const close = (actual, expected) => assert(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('row snapping matches a peer after redistribution and preserves the other ratios', () => {
  const weights = [30, 20, 50];
  const selected = snapImageShare(41.3, weights, 0, 600);
  const shares = resizeImageShares(weights, 0, selected);
  close(selected, 100 * 50 / 120);
  close(shares[0], shares[2]);
  close(shares[1] / shares[2], 20 / 50);
  close(shares.reduce((sum, value) => sum + value, 0), 100);
  assert.deepEqual(weights, [30, 20, 50]);
});

test('two- and three-picture equal splits snap within eight rendered pixels only', () => {
  close(snapImageShare(48.5, [20, 80], 0, 400), 50);
  close(snapImageShare(47.9, [20, 80], 0, 400), 47.9);
  close(snapImageShare(34, [34, 33, 33], 0, 600), 100 / 3);
  close(snapImageShare(34, [34, 33, 33], 0, 1600), 34);
  assert.deepEqual(resizeImageShares([50, 50], 0, 150), [99, 1]);
  assert.deepEqual(resizeImageShares([50, 50], 0, -10), [1, 99]);
  assert.deepEqual(resizeImageShares([80], 0, 40), [100]);
});

test('vertical dragging gives the height snap priority where the width snap overlaps', () => {
  const heights = [1701 / 3024, 1206 / 2095].map(scale => ({ scale, offset: 0 }));
  const expected = 100 * heights[1].scale / (heights[0].scale + heights[1].scale);
  close(snapImageShare(50.1, [50, 50], 0, 600, { heights }), 50);
  close(snapImageShare(50.1, [50, 50], 0, 600, { heights, heightAxis: true }), expected);
  close(snapImageShare(50.5, [50, 50], 0, 600, { heights }), expected);
});

test('vertical snaps use the nearest attainable height and release outside the threshold', () => {
  assert.equal(snapImageSize(147, [120, 150, 400], { min: 20, max: 200 }), 150);
  assert.equal(snapImageSize(141, [150], { min: 20, max: 200 }), 141);
  assert.equal(snapImageSize(400, [400], { min: 20, max: 200 }), 200);
  assert.equal(snapImageSize(1, [5], { min: 20, max: 200 }), 20);
  assert.equal(snapImageSize(75, [NaN, Infinity, undefined]), 75);
  assert.equal(snapImageSize(73, [70, 75]), 75);
});

const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../assets/editor/news-editor.js', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'SDSNewsEditor', target: 'es2020', logLevel: 'silent'
}).outputFiles[0].text;

function environment(direction, widths, dimensions, available) {
  const dom = new JSDOM('<div id="editor"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.TextEncoder = TextEncoder; window.TextDecoder = TextDecoder;
  window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  window.Range.prototype.getClientRects = () => [];
  window.eval(bundle);
  const api = window.SDSNewsEditor;
  const editor = api.createEditor({
    element: window.document.getElementById('editor'),
    value: api.serialize({ type: 'doc', content: [{ type: 'imageRow', attrs: { direction }, content: widths.map((widthPercent, index) => ({ type: 'image', attrs: { src: `/${index}.jpg`, widthPercent } })) }] }),
    resolveAsset: value => value, onUpdate() {}, onSelection() {}
  });
  const container = window.document.querySelector('.sds-image-layout-content');
  Object.defineProperty(container, 'clientWidth', { value: available });
  const figures = [...container.children];
  figures.forEach((figure, index) => {
    const [width, height] = dimensions[index];
    figure.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height });
  });
  const fire = (target, type, x, y, { button = 0, pointerId = 1 } = {}) => {
    const event = new window.MouseEvent(type, { button, clientX: x, clientY: y, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'pointerId', { value: pointerId });
    target.dispatchEvent(event);
  };
  const storedWidths = () => Array.from(editor.getJSON().content.find(node => node.type === 'imageRow').content, node => node.attrs.widthPercent);
  return { dom, window, api, editor, figures, fire, storedWidths, close() { editor.destroy(); dom.window.close(); } };
}

test('pointer resizing excludes row gaps, snaps visible shares, and commits the same equality', () => {
  const env = environment('row', [30, 20, 50], [[180, 90], [120, 120], [300, 150]], 628);
  try {
    const { window, figures, fire, storedWidths } = env;
    fire(figures[0].querySelector('.sds-image-resize'), 'pointerdown', 100, 0);
    fire(window.document, 'pointermove', 168, 1);
    close(Number(figures[0].style.getPropertyValue('--image-weight')), 100 * 50 / 120);
    assert.deepEqual(storedWidths(), [30, 20, 50]);
    fire(window.document, 'pointerup', 168, 1);
    const saved = storedWidths();
    close(saved[0], saved[2]);
    close(saved[1] / saved[2], 20 / 50);
    close(saved.reduce((sum, value) => sum + value, 0), 100);
  } finally { env.close(); }
});

test('side-by-side photos with similar ratios snap to equal heights with a short vertical drag', () => {
  const scales = [1701 / 3024, 1206 / 2095];
  const env = environment('row', [50, 50], scales.map(scale => [300, 300 * scale]), 614);
  try {
    const { window, figures, fire, storedWidths, editor, api } = env;
    fire(figures[0].querySelector('.sds-image-resize'), 'pointerdown', 100, 100);
    fire(window.document, 'pointermove', 100, 102);
    const heights = figures.map((figure, index) => Number(figure.style.getPropertyValue('--image-weight')) * 6 * scales[index]);
    close(heights[0], heights[1]);
    fire(window.document, 'pointerup', 100, 102);
    const saved = storedWidths();
    close(saved[0], 100 * scales[1] / (scales[0] + scales[1]));
    close(saved[1], 100 - saved[0]);
    const reloaded = api.parseDocument(api.serialize(editor.getJSON()));
    assert.deepEqual(Array.from(reloaded.content[0].content, child => child.attrs.widthPercent), saved);
    assert(editor.commands.undo());
    assert.deepEqual(storedWidths(), [50, 50]);
  } finally { env.close(); }
});

test('column pointer resizing uses vertical motion and snaps to a sibling height without changing it', () => {
  const env = environment('column', [50, 75], [[200, 100], [300, 150]], 400);
  try {
    const { window, figures, fire, storedWidths } = env;
    fire(figures[0].querySelector('.sds-image-resize'), 'pointerdown', 100, 100);
    fire(window.document, 'pointermove', 999, 147);
    assert.equal(figures[0].style.width, '75%');
    assert.equal(figures[1].style.width, '75%');
    assert.deepEqual(storedWidths(), [50, 75]);
    fire(window.document, 'pointerup', 999, 147);
    assert.deepEqual(storedWidths(), [75, 75]);
  } finally { env.close(); }
});

test('different aspect ratios keep an exact fractional column snap when saved and undone', () => {
  const env = environment('column', [50, 80], [[200, 100], [320, 400 / 3]], 400);
  try {
    const { window, api, editor, figures, fire, storedWidths } = env;
    fire(figures[0].querySelector('.sds-image-resize'), 'pointerdown', 100, 100);
    fire(window.document, 'pointermove', 100, 130);
    close(Number.parseFloat(figures[0].style.width), 200 / 3);
    fire(window.document, 'pointerup', 100, 130);
    close(storedWidths()[0], 200 / 3);
    assert.equal(storedWidths()[1], 80);
    const saved = api.serialize(editor.getJSON());
    close(api.parseDocument(saved).content[0].content[0].attrs.widthPercent, 200 / 3);
    assert(api.renderDocument(api.parseDocument(saved)).includes(`width:${storedWidths()[0]}%`));
    assert(editor.commands.undo());
    assert.deepEqual(storedWidths(), [50, 80]);
  } finally { env.close(); }
});

test('cancel and Escape restore previews, and another pointer cannot finish or cancel a resize', () => {
  const env = environment('row', [30, 20, 50], [[180, 90], [120, 120], [300, 150]], 628);
  try {
    const { window, figures, fire, storedWidths } = env;
    const handle = figures[0].querySelector('.sds-image-resize');
    fire(handle, 'pointerdown', 100, 0);
    fire(window.document, 'pointermove', 168, 0);
    fire(window.document, 'pointercancel', 168, 0, { pointerId: 2 });
    fire(window.document, 'pointerup', 168, 0, { pointerId: 2 });
    assert.notEqual(Number(figures[0].style.getPropertyValue('--image-weight')), 30);
    fire(window.document, 'pointercancel', 168, 0);
    assert.deepEqual(storedWidths(), [30, 20, 50]);
    assert.deepEqual(figures.map(figure => Number(figure.style.getPropertyValue('--image-weight'))), [30, 20, 50]);
    fire(handle, 'pointerdown', 100, 0);
    fire(window.document, 'pointermove', 168, 0);
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fire(window.document, 'pointerup', 168, 0);
    assert.deepEqual(storedWidths(), [30, 20, 50]);
    assert.deepEqual(figures.map(figure => Number(figure.style.getPropertyValue('--image-weight'))), [30, 20, 50]);
    fire(handle, 'pointerdown', 100, 0, { button: 2 });
    fire(window.document, 'pointermove', 168, 0);
    assert.deepEqual(figures.map(figure => Number(figure.style.getPropertyValue('--image-weight'))), [30, 20, 50]);
    fire(handle, 'pointerdown', 100, 0);
    fire(window.document, 'pointermove', 168, 0);
    window.dispatchEvent(new window.Event('blur'));
    fire(window.document, 'pointerup', 168, 0);
    assert.deepEqual(storedWidths(), [30, 20, 50]);
    assert.deepEqual(figures.map(figure => Number(figure.style.getPropertyValue('--image-weight'))), [30, 20, 50]);
  } finally { env.close(); }
});
