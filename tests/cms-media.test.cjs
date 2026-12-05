const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('a replacement draft image takes precedence over a stale Decap asset at the same path', () => {
  const window = {};
  let imageWidget;
  vm.runInNewContext(readFileSync(join(__dirname, '../assets/js/cms-media.js'), 'utf8'), {
    window,
    document: { getElementById: () => ({ textContent: '{"basePath":"/"}' }) },
    CMS: { getWidget: () => ({}), registerWidget: widget => { imageWidget = widget; } },
    createClass: definition => definition,
    h: (type, props, ...children) => ({ type, props, children })
  });
  const { resolveAsset } = window.SDSCMSMedia;
  const imagePath = 'assets/media/news/photo.jpg';
  const oldAsset = { path: imagePath, url: 'blob:previous-upload' };
  const getAsset = () => oldAsset;
  const draft = (path, url, draft = true) => new Map(Object.entries({ path, url, draft }));
  const entry = new Map([['mediaFiles', [
    draft('assets/media/people/photo.jpg', 'blob:other-folder'),
    draft(imagePath, 'blob:stored-version', false),
    draft(imagePath, 'blob:replacement-upload')
  ]]]);

  const replacement = resolveAsset(getAsset, '/old-site/media/news/photo.jpg', undefined, entry);
  assert.equal(replacement.path, imagePath);
  assert.equal(String(replacement), 'blob:replacement-upload');
  const control = imageWidget.controlComponent.render.call({ props: { entry, getAsset } }).children[0];
  assert.equal(String(control.props.getAsset('/media/news/photo.jpg')), 'blob:replacement-upload');

  entry.get('mediaFiles').pop();
  assert.equal(resolveAsset(getAsset, '/media/news/photo.jpg', undefined, entry), oldAsset);
  assert.equal(control.props.getAsset('/media/news/photo.jpg'), oldAsset);
});
