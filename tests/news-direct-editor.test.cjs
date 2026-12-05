const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
function environment(loadEditor = true) {
  const dom = new JSDOM('<div id="editor"></div><div id="other"></div>', { url: 'https://example.com/admin/', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.TextEncoder = TextEncoder; dom.window.TextDecoder = TextDecoder;
  dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  dom.window.Range.prototype.getClientRects = () => [];
  if (loadEditor) dom.window.eval(fs.readFileSync(path.join(__dirname, '../assets/vendor/news-editor.js'), 'utf8'));
  return { dom, window: dom.window, api: dom.window.SDSNewsEditor };
}
function mountNewsControl(window, props) {
  let definition;
  window.CMS = { registerWidget: (_, control) => { definition = control; } };
  window.createClass = x => x; window.h = (type, props, ...children) => ({ type, props, children });
  window.SDSCMSMedia = { resolveAsset: (_, src) => src };
  window.SDSCMSPortrait = { FrameEditor() {} };
  window.eval(fs.readFileSync(path.join(__dirname, '../assets/js/cms-news-cover.js'), 'utf8'));
  window.eval(fs.readFileSync(path.join(__dirname, '../assets/js/cms-news-direct.js'), 'utf8'));
  const instance = { props, host: window.document.getElementById('editor'), state: definition.getInitialState(), setState(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch); } };
  for (const [name, value] of Object.entries(definition)) if (typeof value === 'function') instance[name] = value.bind(instance);
  instance.componentDidMount();
  return instance;
}
test('text alignment updates the editable document itself and survives saving', () => {
  const { dom, window, api } = environment(); let saved;
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value: 'Original **bold** text.', resolveAsset: x => x, onUpdate: value => { saved = value; }, onSelection: () => {} });
  editor.commands.setTextSelection(1); editor.commands.setTextAlign('right');
  assert.equal(window.document.querySelector('.sds-news-input p').style.textAlign, 'right');
  assert.equal(api.parseDocument(saved).content[0].attrs.textAlign, 'right');
  assert(window.document.querySelector('strong'));
  assert.equal(window.document.querySelectorAll('[contenteditable="true"]').length, 1);
  assert.equal(window.document.querySelectorAll('textarea').length, 0);
  editor.destroy(); dom.window.close();
});
test('the toolbar refreshes once when a transaction changes the selection', () => {
  const { dom, window, api } = environment(); let selectionUpdates = 0;
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value: 'Original text.', resolveAsset: src => src, onUpdate: () => {}, onSelection: () => { selectionUpdates++; } });
  selectionUpdates = 0;
  editor.commands.setTextSelection(5);
  assert.equal(editor.state.selection.from, 5);
  assert.equal(selectionUpdates, 1);
  editor.commands.toggleBold();
  assert.equal(editor.state.selection.from, 5);
  assert.equal(selectionUpdates, 2);
  editor.destroy(); dom.window.close();
});
test('image selection exposes a resize handle and width/position update the input DOM', () => {
  const { dom, window, api } = environment(); let saved;
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value: 'Photo:', resolveAsset: () => 'https://example.com/photo.jpg', onUpdate: value => { saved = value; }, onSelection: () => {} });
  editor.commands.setTextSelection(1); editor.commands.setImage({ src: '/media/photo.jpg' });
  let position; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') position = pos; });
  editor.commands.setNodeSelection(position); editor.commands.updateAttributes('image', { widthPercent: 45, alignment: 'right', caption: '설명' });
  const figure = window.document.querySelector('.sds-inline-image');
  assert.equal(figure.style.width, '45%'); assert.equal(figure.style.marginLeft, 'auto');
  assert.equal(figure.querySelector('img').getAttribute('src'), 'https://example.com/photo.jpg');
  assert.equal(figure.querySelector('figcaption'), null);
  figure.querySelector('.sds-image-resize').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(api.parseDocument(saved).content.find(n => n.type === 'image').attrs.widthPercent, 50);
  const second = api.createEditor({ element: window.document.getElementById('other'), value: saved, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  assert.equal(window.document.querySelector('#other .sds-inline-image').style.width, '50%');
  second.destroy(); editor.destroy(); dom.window.close();
});
test('previous layout blocks become directly editable text/images and unsafe text is escaped', () => {
  const { dom, window, api } = environment();
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode('Old caption')));
  const value = `{{< news-align align="center" >}}\n\nParagraph **bold**.\n\n{{< /news-align >}}\n\n{{< news-image src="/photo.jpg" width="50" align="left" wrap="true" caption64="${encoded}" >}}`;
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  assert.equal(window.document.querySelector('p').style.textAlign, 'center');
  assert.equal(window.document.querySelector('.sds-inline-image').style.width, '50%');
  assert.equal(window.document.querySelector('figcaption'), null);
  const malicious = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script>', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] };
  const html = api.renderDocument(malicious); assert(!html.includes('<script>')); assert(!html.includes('javascript:'));
  assert.equal(JSON.stringify(api.parseDocument(api.serialize(malicious))), JSON.stringify(malicious));
  assert.throws(() => api.legacyHTML('{{< unknown >}}'), /unsupported shortcode/);
  editor.destroy(); dom.window.close();
});
test('the News widget consumes repeat Media Library selections and frames the cover below the article', () => {
  const { dom, window, api } = environment(); let opened, cleared, saved;
  const props = { value: 'Existing text.', entry: { get: () => 'test.md', getIn: keys => keys[1] === 'body_alignment' ? 'left' : '' }, field: {}, getAsset: x => x, mediaPaths: new Map(),
    onChange: value => { saved = value; }, onOpenMediaLibrary: options => { opened = options; }, onRemoveInsertedMedia: id => { cleared = id; }, onRemoveMediaControl: () => {} };
  const instance = mountNewsControl(window, props);
  instance.editor.commands.setTextSelection(2); instance.openImage();
  assert.equal(opened.forImage, true); assert.equal(opened.allowMultiple, false);
  assert.equal(opened.privateUpload, undefined);
  const before = instance.props; instance.props = { ...props, mediaPaths: new Map([[opened.controlID, '/media/new.jpg']]) }; instance.componentDidUpdate(before);
  assert.equal(cleared, opened.controlID); assert(saved.includes('news-content'));
  const editorBefore = instance.editor, previous = instance.props;
  instance.props = { ...instance.props, value: saved }; instance.componentDidUpdate(previous);
  assert.equal(instance.editor, editorBefore);
  assert.equal(window.document.querySelector('.sds-inline-image img').getAttribute('src'), '/media/new.jpg');
  instance.editor.commands.deleteSelection();
  assert.equal(window.document.querySelectorAll('.sds-inline-image img').length, 0);
  const firstSelection = instance.props;
  instance.props = { ...instance.props, value: saved, mediaPaths: new Map([[opened.controlID, '']]) };
  instance.componentDidUpdate(firstSelection);
  instance.openImage();
  const clearedSelection = instance.props;
  instance.props = { ...instance.props, mediaPaths: new Map([[opened.controlID, '/media/new.jpg']]) };
  instance.componentDidUpdate(clearedSelection);
  assert.equal(window.document.querySelector('.sds-inline-image img').getAttribute('src'), '/media/new.jpg');
  assert.equal(window.document.querySelectorAll('.sds-inline-image img').length, 1);
  instance.editor.commands.focus('end');
  instance.editor.commands.setImage({ src: '/media/second.jpg' });
  const photos = [];
  instance.editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') photos.push(pos); });
  assert(api.dropImage(instance.editor, photos[1], photos[0], 'row-after'));
  window.document.querySelector('.sds-layout-move').click();
  const article = () => instance.render().children[0];
  const toolbar = article().children.find(child => child?.props?.className === 'sds-image-toolbar');
  const [checkbox, label] = toolbar.children[0].children;
  assert.match(label, /Use group as banner/);
  checkbox.props.onChange({ target: { checked: true } });
  assert.equal(api.getCover(api.parseDocument(saved)).cover_group.images.length, 2);

  instance.editor.commands.focus('end');
  const panel = () => instance.render().children.at(-1);
  const placement = index => panel().children[2].children[index];
  const enable = (index, checked) => placement(index).children[1].children[0].props.onChange({ target: { checked } });
  const updateFrame = (index, value) => placement(index).children[2].props.onChange(value);
  const firstPhotoFrames = () => api.getCover(api.parseDocument(saved)).cover_group.images[0].cover_frames;
  const bodyBeforeFraming = api.renderDocument(api.parseDocument(saved));
  assert.equal(panel().props.className, 'sds-cover-framing');
  assert.equal(article().props.className, 'sds-news-editor');
  assert(article().children.some(child => child?.props?.className === 'sds-editor-surface'));
  assert.equal(placement(0).children[2].props.className, 'news-cover-preview');
  assert.equal(placement(1).children[2].props.className, 'news-cover-preview');
  enable(0, true);
  updateFrame(0, { position_x: 20, position_y: 70, zoom: 1.5 });
  enable(1, true);
  updateFrame(1, { position_x: 80, position_y: 15, zoom: 2 });
  assert.equal(firstPhotoFrames().home.position_y, 70);
  assert.equal(firstPhotoFrames().list.position_y, 15);
  assert.equal(api.getCover(api.parseDocument(saved)).cover_group.images[1].cover_frames, undefined);
  assert.equal(api.renderDocument(api.parseDocument(saved)), bodyBeforeFraming);
  enable(0, false);
  assert.equal(firstPhotoFrames().home, undefined);
  assert.equal(firstPhotoFrames().list.zoom, 2);
  instance.componentWillUnmount(); dom.window.close();
});

test('the News widget validates the new article after switching entries', () => {
  const { dom, window } = environment(); let saved;
  const props = (path, value) => ({ value, entry: { get: () => path, getIn: () => undefined }, field: {}, mediaPaths: new Map(), onChange: next => { saved = next; } });
  const first = props('first.md', 'First article.');
  const instance = mountNewsControl(window, first);
  instance.editor.commands.insertContent('Edited ');
  assert.equal(instance.getValidateValue(), saved);
  instance.props = props('second.md', 'Second article.');
  instance.componentDidUpdate(first);
  assert.equal(instance.editor.getText(), 'Second article.');
  assert.equal(instance.getValidateValue(), 'Second article.');
  instance.componentWillUnmount(); dom.window.close();
});

test('an unsupported News article keeps its source editable while formatting is disabled', () => {
  const { dom, window } = environment(); let saved;
  const value = '{{< unsupported-shortcode >}}';
  const props = { value, entry: { get: () => 'legacy.md', getIn: () => undefined }, field: {}, mediaPaths: new Map(), onChange: next => { saved = next; } };
  const instance = mountNewsControl(window, props);
  const editor = () => instance.render().children[0];
  const toolbar = editor().children.find(child => child?.props?.className === 'sds-editor-toolbar');
  const size = toolbar.children.flatMap(child => child?.children || []).find(child => child?.props?.['aria-label'] === 'Font size in pixels');
  assert.equal(size.props.disabled, true);
  const sizeEvent = { target: { value: '16' } };
  assert.doesNotThrow(() => size.props.onFocus(sizeEvent));
  assert.doesNotThrow(() => size.props.onChange(sizeEvent));
  assert.doesNotThrow(() => size.props.onBlur(sizeEvent));
  const error = editor().children.find(child => child?.props?.className === 'sds-editor-error');
  const source = error.children.find(child => child?.type === 'textarea');
  assert.equal(source.props.value, value);
  source.props.onChange({ target: { value: 'Recovered article.' } });
  assert.equal(saved, 'Recovered article.');
  instance.props = { ...props, value: saved };
  instance.componentDidUpdate(props);
  assert.equal(instance.editor.getText(), 'Recovered article.');
  assert.equal(instance.isValid(), true);
  instance.componentWillUnmount(); dom.window.close();
});

test('grouping two groups preserves their layout and exposes all nested cover photos for editing', () => {
  const { dom, window, api } = environment();
  const image = src => ({ type: 'image', attrs: { src } });
  const group = (direction, ...paths) => ({ type: 'imageRow', attrs: { direction }, content: paths.map(image) });
  const editor = api.createEditor({ element: window.document.getElementById('editor'),
    value: api.serialize({ type: 'doc', content: [group('row', '/a.jpg', '/b.jpg'), group('column', '/c.jpg', '/d.jpg'), { type: 'paragraph' }] }),
    resolveAsset: src => src, onUpdate: () => {}, onSelection: () => {} });
  assert(api.dropImage(editor, 0, editor.state.doc.firstChild.nodeSize, 'row-before'));
  const combined = editor.state.doc.firstChild;
  assert.deepEqual(Array.from(combined.content.content, item => item.attrs.direction), ['row', 'column']);
  editor.commands.setNodeSelection(0);
  api.selectCover(editor, true);
  const { cover, positions } = api.getEditableCover(editor);
  assert.equal(cover.cover_group.images[1].cover_group.direction, 'column');
  assert.deepEqual(Array.from(positions, pos => editor.state.doc.nodeAt(pos).attrs.src), ['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg']);
  editor.commands.focus('end');
  api.setCoverFrame(editor, 'home', { position_x: 20, position_y: 40, zoom: 2 }, positions[3]);
  assert.equal(api.getCover(editor.getJSON()).cover_group.images[1].cover_group.images[1].cover_frames.home.zoom, 2);
  const preview = new window.DOMParser().parseFromString(api.renderDocument(editor.getJSON()), 'text/html');
  assert.equal(preview.querySelector('.news-image-layout').querySelectorAll('.news-image-layout').length, 2);
  editor.destroy(); dom.window.close();
});

test('the News control and preview share a deferred bundle and recover together after a failed request', () => {
  const { dom, window } = environment(false);
  const loader = window.document.createElement('script');
  loader.dataset.editorSrc = '/vendor/news-editor.fixture.js';
  loader.dataset.editorIntegrity = 'sha256-fixture';
  Object.defineProperty(window.document, 'currentScript', { value: loader });
  let controlDefinition, previewDefinition;
  window.CMS = { registerWidget: (_, control, preview) => { controlDefinition = control; previewDefinition = preview; } };
  window.createClass = methods => methods;
  window.h = (type, props, ...children) => ({ type, props, children });
  window.SDSCMSMedia = { resolveAsset: (_, src) => src };
  window.eval(fs.readFileSync(path.join(__dirname, '../assets/js/cms-news-direct.js'), 'utf8'));
  const requests = () => [...window.document.querySelectorAll('script[src]')];
  assert.equal(requests().length, 0);

  const createInstance = (definition, props) => {
    const instance = { props, host: window.document.getElementById('editor'), state: definition.getInitialState(), setState(patch) {
      const previousState = { ...this.state };
      Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch);
      this.componentDidUpdate?.(this.props, previousState);
    } };
    for (const [name, method] of Object.entries(definition)) instance[name] = method.bind(instance);
    return instance;
  };
  const props = { value: 'First article', onChange: () => {}, getAsset: src => src };
  const preview = createInstance(previewDefinition, props);
  const abandoned = createInstance(previewDefinition, props);
  const control = createInstance(controlDefinition, props);
  preview.componentDidMount();
  abandoned.componentDidMount();
  abandoned.componentWillUnmount();
  control.componentDidMount();
  assert.equal(requests().length, 1);
  assert.equal(requests()[0].integrity, loader.dataset.editorIntegrity);
  assert.match(control.isValid().error.message, /still loading/);

  requests()[0].dispatchEvent(new window.Event('error'));
  assert.equal(requests().length, 0);
  assert.match(control.isValid().error.message, /could not load/i);
  assert.equal(preview.render().children[0].props.role, 'alert');
  preview.render().children[1].props.onClick();
  assert.equal(requests().length, 1);

  const replacement = { ...props, value: 'A different **article**' };
  control.props = replacement;
  preview.props = replacement;
  window.eval(fs.readFileSync(path.join(__dirname, '../assets/vendor/news-editor.js'), 'utf8'));
  requests()[0].dispatchEvent(new window.Event('load'));
  assert.equal(control.isValid(), true);
  assert.equal(window.document.querySelector('#editor strong').textContent, 'article');
  assert.match(preview.render().props.dangerouslySetInnerHTML.__html, /<strong>article<\/strong>/);
  assert.equal(abandoned.state.loadState, 'loading');
  const cached = createInstance(previewDefinition, replacement);
  cached.componentDidMount();
  assert.equal(requests().length, 1);
  assert.match(cached.render().props.dangerouslySetInnerHTML.__html, /<strong>article<\/strong>/);
  control.componentWillUnmount(); preview.componentWillUnmount(); cached.componentWillUnmount();
  dom.window.close();
});

test('only one body image is the cover; deletion clears the cover and legacy covers import once', () => {
  const { dom, window, api } = environment(); let saved;
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value: 'Existing article.', coverImage: '/legacy.jpg', coverAlt: 'Legacy', resolveAsset: x => x, onUpdate: value => { saved = value; }, onSelection: () => {} });
  const photos = () => { const result = []; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') result.push({ node, pos }); }); return result; };
  assert.equal(photos().length, 1); assert.equal(api.getCover(editor.getJSON()).image, '/legacy.jpg');
  editor.commands.focus('end'); editor.commands.setImage({ src: '/second.jpg', widthPercent: 40, alignment: 'left', wrap: true });
  editor.commands.setNodeSelection(photos()[1].pos); api.selectCover(editor, true);
  assert.equal(photos().filter(p => p.node.attrs.cover).length, 1);
  assert.equal(api.getCover(api.parseDocument(saved)).image, '/second.jpg');
  editor.commands.deleteSelection(); assert.equal(api.getCover(editor.getJSON()).image, '');
  editor.destroy(); dom.window.close();
});

test('a group banner survives saving and merging and transfers to its last photo', () => {
  const { dom, window, api } = environment(); let saved;
  const photo = (src, cover = false) => ({ type: 'image', attrs: { src, cover } });
  const value = api.serialize({ type: 'doc', content: [
    photo('/single.jpg', true), { type: 'imageRow', content: [photo('/first.jpg'), photo('/second.jpg')] }, { type: 'paragraph' }
  ] });
  const create = (id, content) => api.createEditor({ element: window.document.getElementById(id), value: content, resolveAsset: src => src, onUpdate: next => { saved = next; }, onSelection: () => {} });
  const positionOf = (editor, predicate) => {
    let position;
    editor.state.doc.descendants((node, pos) => { if (predicate(node)) position = pos; });
    return position;
  };
  const group = node => node.type.name === 'imageRow';
  const file = src => node => node.attrs.src === src;
  const editor = create('editor', value);
  editor.commands.setNodeSelection(positionOf(editor, group));
  api.selectCover(editor, true);
  assert.equal(editor.state.selection.node.type.name, 'imageRow');
  assert.equal(editor.state.doc.firstChild.attrs.cover, false);
  editor.commands.setNodeSelection(positionOf(editor, file('/second.jpg')));
  api.setCoverFrame(editor, 'home', { position_x: 25, position_y: 75, zoom: 1.7 });
  const reopened = create('other', saved);
  const savedGroup = api.getCover(reopened.getJSON()).cover_group;
  assert.equal(savedGroup.direction, 'row');
  assert.equal(savedGroup.images.map(photo => photo.image).join(' '), '/first.jpg /second.jpg');
  assert.equal(savedGroup.images[1].cover_frames.home.zoom, 1.7);

  reopened.commands.setNodeSelection(positionOf(reopened, file('/first.jpg')));
  api.selectCover(reopened, true);
  assert.equal(api.getCover(reopened.getJSON()).cover_group, undefined);
  assert.equal(api.getCover(reopened.getJSON()).image, '/first.jpg');
  reopened.commands.setNodeSelection(positionOf(reopened, group));
  api.selectCover(reopened, true);
  assert(api.dropImage(reopened, positionOf(reopened, group), positionOf(reopened, file('/single.jpg')), 'column-after'));
  const merged = api.getCover(reopened.getJSON()).cover_group;
  assert.equal(merged.direction, 'column');
  assert.equal(merged.images.map(photo => photo.image).join(' '), '/single.jpg /first.jpg /second.jpg');
  assert.equal(merged.images[2].cover_frames.home.position_y, 75);
  for (const src of ['/single.jpg', '/first.jpg']) {
    reopened.commands.setNodeSelection(positionOf(reopened, file(src)));
    reopened.commands.deleteSelection();
  }
  assert.equal(positionOf(reopened, group), undefined);
  assert.equal(api.getCover(reopened.getJSON()).image, '/second.jpg');
  assert.equal(api.getCover(reopened.getJSON()).cover_frames.home.position_x, 25);
  reopened.commands.setNodeSelection(positionOf(reopened, file('/second.jpg')));
  api.selectCover(reopened, false);
  assert.equal(api.getCover(reopened.getJSON()).image, '');
  reopened.destroy(); editor.destroy(); dom.window.close();
});

test('font settings, all heading levels and image text wrapping survive editing and reopening', () => {
  const { dom, window, api } = environment(); let saved;
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value: 'Formatted text', resolveAsset: x => x, onUpdate: value => { saved = value; }, onSelection: () => {} });
  editor.commands.selectAll(); editor.commands.setMark('textStyle', { fontFamily: 'serif', fontSize: 24, color: '#123456' });
  editor.commands.setHeading({ level: 4 }); editor.commands.updateAttributes('heading', { lineHeight: '1.5', clear: 'both' });
  assert.equal(window.document.querySelector('h4 span').style.fontSize, '24px');
  assert.equal(window.document.querySelector('h4').style.lineHeight, '1.5');
  const html = api.renderDocument(api.parseDocument(saved));
  assert(html.includes('font-family:Georgia, serif')); assert(html.includes('color:#123456')); assert(html.includes('clear:both'));
  const second = api.createEditor({ element: window.document.getElementById('other'), value: saved, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  assert.equal(window.document.querySelector('#other h4 span').style.fontSize, '24px');
  second.destroy(); editor.destroy(); dom.window.close();
});

test('CMS wrapper receives media-only updates; links appear immediately without selected text', () => {
  const { dom, window } = environment(); let definition;
  window.CMS = { registerWidget: (_, control) => { definition = control; } };
  window.createClass = x => x; window.h = (type, props, ...children) => ({ type, props, children });
  window.SDSCMSMedia = { resolveAsset: (getAsset, src) => getAsset(src) };
  window.eval(fs.readFileSync(path.join(__dirname, '../assets/js/cms-news-direct.js'), 'utf8'));
  const props = { value: 'Existing text.', entry: { get: () => 'test.md', getIn: () => '' }, field: {}, getAsset: x => x, mediaPaths: new Map(), onChange: () => {}, onClearMediaControl: () => {}, onRemoveMediaControl: () => {} };
  const instance = { props, host: window.document.getElementById('editor'), state: definition.getInitialState(), setState(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch); } };
  for (const [name, value] of Object.entries(definition)) if (typeof value === 'function') instance[name] = value.bind(instance);
  instance.componentDidMount();
  assert(instance.shouldComponentUpdate({ ...props, mediaPaths: new Map([['media', '/new.jpg']]) }));
  assert(instance.shouldComponentUpdate(props, { ...instance.state, revision: 3 }));
  instance.editor.commands.setTextSelection(1); instance.openLink(); instance.state.link = { url: 'example.com', text: '' }; instance.saveLink();
  const anchor = window.document.querySelector('.sds-news-input a');
  assert.equal(anchor.textContent, 'https://example.com'); assert.equal(anchor.getAttribute('href'), 'https://example.com');
  instance.editor.commands.focus('end'); instance.editor.commands.setImage({ src: '/photo.jpg' });
  const previous = instance.props; instance.props = { ...props, getAsset: () => 'blob:https://example.com/new-photo' }; instance.componentDidUpdate(previous);
  assert.equal(window.document.querySelector('.sds-inline-image img').getAttribute('src'), 'blob:https://example.com/new-photo');
  instance.componentWillUnmount(); dom.window.close();
});

test('font-size input applies immediately without losing toolbar focus, including an unselected paragraph', () => {
  const { dom, window, api } = environment(); let definition, saved;
  window.CMS = { registerWidget: (_, control) => { definition = control; } };
  window.createClass = x => x; window.h = (type, props, ...children) => ({ type, props, children });
  window.SDSCMSMedia = { resolveAsset: (_, src) => src };
  window.eval(fs.readFileSync(path.join(__dirname, '../assets/js/cms-news-direct.js'), 'utf8'));
  const props = { value: 'Live size', entry: { get: () => 'size.md', getIn: () => '' }, field: {}, getAsset: x => x, mediaPaths: new Map(), onChange: value => { saved = value; } };
  const instance = { props, host: window.document.getElementById('editor'), state: definition.getInitialState(), setState(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch); } };
  for (const [name, value] of Object.entries(definition)) if (typeof value === 'function') instance[name] = value.bind(instance);
  instance.componentDidMount(); instance.editor.commands.setTextSelection(3);
  const field = window.document.createElement('input'); window.document.body.append(field); field.focus(); field.value = '24';
  instance.beginFontSize({ target: field }); instance.updateFontSize({ target: field });
  assert.equal(window.document.querySelector('.sds-news-input span').style.fontSize, '24px');
  assert(api.renderDocument(api.parseDocument(saved)).includes('font-size:24px'));
  assert.equal(window.document.activeElement, field);
  field.value = '32'; instance.updateFontSize({ target: field });
  assert.equal(window.document.querySelector('.sds-news-input span').style.fontSize, '32px');
  instance.editor.commands.setTextSelection({ from: 1, to: 5 }); api.applyFontSize(instance.editor, 20);
  assert.equal(window.document.querySelector('.sds-news-input span').style.fontSize, '20px');
  assert.equal(window.document.querySelectorAll('.sds-news-input span')[1].style.fontSize, '32px');
  const empty = api.createEditor({ element: window.document.getElementById('other'), value: '', resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  api.applyFontSize(empty, 28); empty.commands.insertContent('New text');
  assert.equal(window.document.querySelector('#other span').style.fontSize, '28px'); empty.destroy();
  instance.componentWillUnmount(); dom.window.close();
});

test('dragging an image beside another creates a saved row; extraction, ratios, undo and cover flags survive', () => {
  const { dom, window, api } = environment(); let saved;
  const photo = (src, cover = false) => ({ type: 'image', attrs: { src, cover, widthPercent: 100, alignment: 'center', wrap: false } });
  const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const value = api.serialize({ type: 'doc', content: [photo('/a.jpg', true), paragraph('Words stay next to the moved photo.'), photo('/b.jpg'), photo('/c.jpg'), paragraph('Final paragraph.')] });
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: next => { saved = next; }, onSelection: () => {} });
  const positions = () => { const result = {}; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') result[node.attrs.src] = pos; if (node.type.name === 'paragraph' && node.textContent.startsWith('Words')) result.text = pos; }); return result; };
  let p = positions(); assert(api.dropImage(editor, p['/a.jpg'], p['/b.jpg'], 'row-before'));
  let row = editor.getJSON().content.find(n => n.type === 'imageRow');
  assert.deepEqual(Array.from(row.content, n => n.attrs.src), ['/a.jpg', '/b.jpg']);
  assert.equal(api.getCover(api.parseDocument(saved)).image, '/a.jpg');
  assert.equal(window.document.querySelectorAll('.news-image-row figure').length, 2);
  p = positions(); assert(api.dropImage(editor, p['/c.jpg'], p['/b.jpg'], 'row-after'));
  row = editor.getJSON().content.find(n => n.type === 'imageRow'); assert.equal(row.content.length, 3);
  api.setImageWidth(editor, 50); row = editor.getJSON().content.find(n => n.type === 'imageRow');
  assert.equal(row.content[2].attrs.widthPercent, 50); assert.equal(row.content.reduce((sum, n) => sum + n.attrs.widthPercent, 0), 100);
  p = positions(); assert(api.dropImage(editor, p['/a.jpg'], p['/b.jpg'], 'row-after'));
  row = editor.getJSON().content.find(n => n.type === 'imageRow');
  assert.deepEqual(Array.from(row.content, n => n.attrs.widthPercent), [25, 25, 50]);
  p = positions(); assert(api.dropImage(editor, p['/a.jpg'], p.text, 'wrap-left'));
  const moved = editor.getJSON().content.find(n => n.type === 'image' && n.attrs.src === '/a.jpg');
  assert.equal(moved.attrs.alignment, 'left'); assert.equal(moved.attrs.wrap, true);
  assert.equal(editor.getJSON().content.find(n => n.type === 'imageRow').content.length, 2);
  editor.commands.undo(); assert.equal(editor.getJSON().content.find(n => n.type === 'imageRow').content.length, 3);
  const second = api.createEditor({ element: window.document.getElementById('other'), value: api.serialize(editor.getJSON()), resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  assert.equal(window.document.querySelectorAll('#other .news-image-row figure').length, 3);
  assert(api.renderDocument(second.getJSON()).includes('news-image-row'));
  second.destroy(); editor.destroy(); dom.window.close();
});

test('actual pointer drag shows the row drop hint and arranges on release; cancel is non-destructive', () => {
  const { dom, window, api } = environment();
  const value = api.serialize({ type: 'doc', content: [{ type: 'image', attrs: { src: '/a.jpg' } }, { type: 'image', attrs: { src: '/b.jpg' } }, { type: 'paragraph' }] });
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  editor.view.dom.getBoundingClientRect = () => rect(0, 0, 600, 600);
  const figures = window.document.querySelectorAll('figure');
  figures[0].getBoundingClientRect = () => rect(20, 40, 240, 120); figures[1].getBoundingClientRect = () => rect(20, 220, 240, 120);
  const fire = (target, type, x, y) => target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, cancelable: true }));
  fire(figures[0].querySelector('.sds-image-move'), 'pointerdown', 30, 50); fire(window.document, 'pointermove', 60, 280);
  assert.equal(window.document.querySelector('.sds-image-drop-hint').textContent, 'Images side by side');
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(window.document.querySelector('.sds-image-drop-indicator'), null); assert(!editor.getJSON().content.some(n => n.type === 'imageRow'));
  fire(figures[0].querySelector('img'), 'pointerdown', 30, 50); fire(window.document, 'pointermove', 240, 280); fire(window.document, 'pointerup', 240, 280);
  assert.equal(editor.getJSON().content[0].type, 'imageRow');
  assert.equal(editor.getJSON().content[0].content.length, 2);
  assert.equal(window.document.querySelector('.sds-image-drop-hint'), null);
  editor.destroy(); dom.window.close();
});

test('deleting from a row unwraps a single remaining image without losing its cover', () => {
  const { dom, window, api } = environment();
  const value = api.serialize({ type: 'doc', content: [{ type: 'imageRow', content: [{ type: 'image', attrs: { src: '/a.jpg', cover: true } }, { type: 'image', attrs: { src: '/b.jpg' } }] }, { type: 'paragraph' }] });
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  let position; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image' && node.attrs.src === '/b.jpg') position = pos; });
  editor.commands.setNodeSelection(position); editor.commands.deleteSelection();
  assert(!editor.getJSON().content.some(n => n.type === 'imageRow'));
  assert.equal(api.getCover(editor.getJSON()).image, '/a.jpg');
  assert.equal(editor.getJSON().content[0].attrs.widthPercent, 100);
  editor.destroy(); dom.window.close();
});

test('touch uses the image grip while allowing normal scrolling on pictures; keyboard moves and arranges', () => {
  const { dom, window, api } = environment();
  const value = api.serialize({ type: 'doc', content: [{ type: 'image', attrs: { src: '/a.jpg', cover: true } }, { type: 'image', attrs: { src: '/b.jpg' } }, { type: 'paragraph', content: [{ type: 'text', text: 'After photos' }] }] });
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  editor.view.dom.getBoundingClientRect = () => rect(0, 0, 360, 600);
  const images = window.document.querySelectorAll('figure');
  images[0].getBoundingClientRect = () => rect(10, 20, 160, 100); images[1].getBoundingClientRect = () => rect(10, 200, 160, 100);
  const touch = (target, type, x, y) => { const event = new window.MouseEvent(type, { button: 0, bubbles: true, clientX: x, clientY: y, cancelable: true }); Object.defineProperty(event, 'pointerType', { value: 'touch' }); target.dispatchEvent(event); return event; };
  assert(!touch(images[0].querySelector('img'), 'pointerdown', 20, 40).defaultPrevented);
  touch(window.document, 'pointermove', 30, 250); assert.equal(window.document.querySelector('.sds-image-drop-hint'), null);
  assert(touch(images[0].querySelector('.sds-image-move'), 'pointerdown', 20, 40).defaultPrevented);
  touch(window.document, 'pointermove', 140, 250); touch(window.document, 'pointerup', 140, 250);
  assert.equal(editor.getJSON().content[0].type, 'imageRow');
  const key = name => editor.view.nodeDOM(editor.state.selection.from).querySelector('.sds-image-move').dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  key('ArrowDown'); assert(!editor.getJSON().content.some(n => n.type === 'imageRow'));
  key('ArrowLeft'); assert.equal(editor.getJSON().content[0].type, 'imageRow');
  assert.equal(api.getCover(editor.getJSON()).image, '/a.jpg');
  editor.destroy(); dom.window.close();
});

test('two pictures form a row or column beside article text; the whole layout moves and resizes', () => {
  const { dom, window, api } = environment(); let saved;
  const value = api.serialize({ type: 'doc', content: [{ type: 'image', attrs: { src: '/a.jpg', cover: true } }, { type: 'image', attrs: { src: '/b.jpg' } }, { type: 'paragraph', content: [{ type: 'text', text: 'Main text next to both pictures.' }] }] });
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: next => { saved = next; }, onSelection: () => {} });
  const positions = () => { const p = {}; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') p[node.attrs.src] = pos; if (node.type.name === 'imageRow') p.layout = pos; if (node.type.name === 'paragraph' && node.textContent.startsWith('Main text')) p.text = pos; }); return p; };
  let p = positions(); assert(api.dropImage(editor, p['/a.jpg'], p.text, 'wrap-left'));
  p = positions(); assert(api.dropImage(editor, p['/b.jpg'], p['/a.jpg'], 'row-after'));
  let layout = editor.getJSON().content.find(n => n.type === 'imageRow');
  assert.equal(layout.attrs.direction, 'row'); assert.equal(layout.attrs.alignment, 'left'); assert.equal(layout.attrs.wrap, true);
  assert(window.document.querySelector('.news-image-row.news-image-layout-left.news-image-layout-wrap'));
  api.setLayoutWidth(editor, positions().layout, 40);
  assert.equal(window.document.querySelector('.sds-image-layout').style.width, '40%');
  assert(api.renderDocument(api.parseDocument(saved)).includes('width:40%'));
  p = positions(); assert(api.dropImage(editor, p.layout, p.text, 'wrap-right'));
  layout = editor.getJSON().content.find(n => n.type === 'imageRow'); assert.equal(layout.attrs.alignment, 'right');
  assert.equal(layout.attrs.widthPercent, 40); assert.equal(editor.state.selection.node.type.name, 'imageRow');
  editor.commands.undo(); assert.equal(editor.getJSON().content.find(n => n.type === 'imageRow').attrs.alignment, 'left');
  p = positions(); assert(api.dropImage(editor, p['/b.jpg'], p['/a.jpg'], 'column-before'));
  layout = editor.getJSON().content.find(n => n.type === 'imageRow');
  assert.equal(layout.attrs.direction, 'column'); assert.equal(layout.attrs.wrap, true); assert.equal(layout.attrs.widthPercent, 40);
  assert.deepEqual(Array.from(layout.content, n => n.attrs.src), ['/b.jpg', '/a.jpg']);
  assert.deepEqual(Array.from(layout.content, n => n.attrs.widthPercent), [100, 100]);
  assert(window.document.querySelector('.news-image-column.news-image-layout-wrap'));
  api.setImageWidth(editor, 70); layout = editor.getJSON().content.find(n => n.type === 'imageRow');
  assert.deepEqual(Array.from(layout.content, n => n.attrs.widthPercent), [70, 100]);
  p = positions(); assert(api.dropImage(editor, p.layout, p.text, 'wrap-right'));
  const second = api.createEditor({ element: window.document.getElementById('other'), value: saved, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  assert(window.document.querySelector('#other .news-image-column.news-image-layout-right.news-image-layout-wrap'));
  assert.equal(window.document.querySelector('#other .sds-image-layout').style.width, '40%');
  assert.equal(api.getCover(second.getJSON()).image, '/a.jpg');
  assert(second.state.doc.textContent.includes('Main text next to both pictures.'));
  p = positions(); editor.commands.setNodeSelection(p['/b.jpg']); editor.commands.deleteSelection();
  const remaining = editor.getJSON().content.find(n => n.type === 'image');
  assert.equal(remaining.attrs.src, '/a.jpg'); assert.equal(remaining.attrs.widthPercent, 40);
  assert.equal(remaining.attrs.alignment, 'right'); assert.equal(remaining.attrs.wrap, true);
  second.destroy(); editor.destroy(); dom.window.close();
});

test('pointer drop above a photo creates a column and the Images handle places both beside text', () => {
  const { dom, window, api } = environment();
  const value = api.serialize({ type: 'doc', content: [{ type: 'image', attrs: { src: '/a.jpg' } }, { type: 'image', attrs: { src: '/b.jpg' } }, { type: 'paragraph', content: [{ type: 'text', text: 'Body paragraph' }] }] });
  const editor = api.createEditor({ element: window.document.getElementById('editor'), value, resolveAsset: x => x, onUpdate: () => {}, onSelection: () => {} });
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  editor.view.dom.getBoundingClientRect = () => rect(0, 0, 600, 800);
  const figures = window.document.querySelectorAll('figure');
  figures[0].getBoundingClientRect = () => rect(20, 40, 240, 120); figures[1].getBoundingClientRect = () => rect(20, 240, 240, 120);
  const fire = (target, type, x, y) => target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, cancelable: true }));
  fire(figures[0].querySelector('img'), 'pointerdown', 40, 70); fire(window.document, 'pointermove', 120, 250);
  assert.equal(window.document.querySelector('.sds-image-drop-hint').textContent, 'Images stacked vertically');
  fire(window.document, 'pointerup', 120, 250);
  const layout = window.document.querySelector('.sds-image-layout'); layout.getBoundingClientRect = () => rect(0, 0, 600, 300);
  window.document.querySelector('.sds-news-input p').getBoundingClientRect = () => rect(0, 320, 600, 100);
  fire(layout.querySelector('.sds-layout-move'), 'pointerdown', 570, 10); fire(window.document, 'pointermove', 560, 360);
  assert.equal(window.document.querySelector('.sds-image-drop-hint').textContent, 'Images right · text left');
  fire(window.document, 'pointerup', 560, 360);
  const attrs = editor.getJSON().content.find(n => n.type === 'imageRow').attrs;
  assert.equal(attrs.direction, 'column'); assert.equal(attrs.alignment, 'right'); assert.equal(attrs.wrap, true);
  assert.equal(attrs.widthPercent, 55);
  editor.destroy(); dom.window.close();
});
