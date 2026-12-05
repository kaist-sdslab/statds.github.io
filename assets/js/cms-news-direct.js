(() => {
  let api = window.SDSNewsEditor;
  let loadState = api ? 'ready' : 'idle';
  const bundle = document.currentScript?.dataset;
  const subscribers = new Set();
  const updateLoadState = state => {
    loadState = state;
    subscribers.forEach(update => update());
  };
  const loadEditor = () => {
    if (loadState === 'ready' || loadState === 'loading') return;
    if (!bundle?.editorSrc) { updateLoadState('failed'); return; }
    const script = document.createElement('script');
    script.src = bundle.editorSrc;
    script.integrity = bundle.editorIntegrity;
    const fail = () => { script.remove(); updateLoadState('failed'); };
    script.addEventListener('error', fail, { once: true });
    script.addEventListener('load', () => {
      api = window.SDSNewsEditor;
      if (api) updateLoadState('ready');
      else fail();
    }, { once: true });
    updateLoadState('loading');
    document.head.append(script);
  };
  const subscribe = component => {
    const update = () => component.setState({ loadState });
    subscribers.add(update);
    if (component.state.loadState !== loadState) update();
    loadEditor();
    return () => subscribers.delete(update);
  };
  const loadError = 'Could not load the News editor.';
  const loadStatus = state => state === 'failed'
    ? h('div', { className: 'sds-editor-error' }, h('p', { role: 'alert' }, loadError), h('button', { type: 'button', onClick: loadEditor }, 'Retry'))
    : h('p', { role: 'status' }, 'Loading the News editor…');
  const resolve = (props, path) => String(window.SDSCMSMedia.resolveAsset(props.getAsset, path, props.field, props.entry));
  const placements = [['home', 'Home banner', '747 / 350'], ['list', 'News list', '4 / 3']];
  const centeredFrame = { position_x: 50, position_y: 50, zoom: 1 };
  const widthControls = ({ name, label, value, parent, change, disabled }) => {
    const row = parent?.type.name === 'imageRow' && parent.attrs.direction !== 'column' && parent.childCount > 1;
    const limits = { min: row ? 1 : 10, max: row ? Math.max(1, 101 - parent.childCount) : 100, step: row ? .1 : 1, disabled };
    return [
      h('label', { key: `${name}-range` }, `${label} ${row ? 'share' : 'width'} `, h('input', { ...limits, type: 'range', value, 'aria-label': `${name} width percent`, onChange: event => change(event.target.value) })),
      h('label', { key: `${name}-width` }, h('input', { ...limits, key: value, type: 'number', defaultValue: Number(Number(value).toFixed(1)), 'aria-label': `${name} width`, onBlur: event => change(event.target.value) }), ' %')
    ];
  };
  const previewHTML = (value, props) => {
    const doc = api.parseDocument(value);
    if (doc) return api.renderDocument(doc, path => resolve(props, path));
    const container = document.createElement('div'); container.innerHTML = api.legacyHTML(value);
    container.querySelectorAll('img').forEach(img => { img.src = resolve(props, img.getAttribute('src')); });
    return container.innerHTML;
  };
  const Control = createClass({
    getInitialState() { return { error: '', revision: 0, link: null, fontDraft: null, coverPhoto: 0, loadState }; },
    // Decap's wrapper otherwise ignores updates that only contain media results.
    shouldComponentUpdate(next, nextState) { return (nextState && nextState !== this.state) || this.props.value !== next.value || this.props.mediaPaths !== next.mediaPaths || this.props.getAsset !== next.getAsset || this.props.entry !== next.entry || this.props.hasActiveStyle !== next.hasActiveStyle; },
    componentDidMount() {
      this.mediaID = crypto.randomUUID();
      if (this.state.loadState === 'ready') this.mountEditor(this.props.value || '');
      else this.unsubscribe = subscribe(this);
    },
    componentDidUpdate(previous, previousState = this.state) {
      if (this.state.loadState !== 'ready') return;
      const changedEntry = previous.entry?.get('path') !== this.props.entry?.get('path');
      const changedSource = previous.value !== this.props.value && this.props.value !== this.lastSent;
      if (previousState.loadState !== 'ready' || changedEntry || changedSource) this.mountEditor(this.props.value || '');
      const path = this.props.mediaPaths?.get(this.mediaID);
      if (path && path !== previous.mediaPaths?.get(this.mediaID) && this.editor) {
        const position = Math.min(this.insertPosition ?? this.editor.state.selection.from, this.editor.state.doc.content.size);
        const src = Array.isArray(path) ? path[0] : path;
        this.editor.chain().focus().setTextSelection(position).setImage({ src, widthPercent: 100, alignment: 'center', wrap: false }).run();
        let inserted;
        this.editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'image' && node.attrs.src === src && (inserted == null || Math.abs(pos - position) < Math.abs(inserted - position))) inserted = pos;
        });
        if (inserted != null) this.editor.commands.setNodeSelection(inserted);
        (this.props.onRemoveInsertedMedia || this.props.onClearMediaControl)?.(this.mediaID);
      }
      if (this.editor) api.refreshImages(this.editor, path => resolve(this.props, path));
    },
    componentWillUnmount() { this.unsubscribe?.(); this.destroyEditor(); this.props.onRemoveMediaControl?.(this.mediaID); },
    destroyEditor() { this.editor?.destroy(); this.editor = null; this.activeEditor = null; },
    mountEditor(value) {
      this.destroyEditor();
      this.lastSent = undefined;
      this.insertPosition = undefined;
      this.linkRange = null;
      this.fontSelection = null;
      const freshState = { link: null, fontDraft: null, coverPhoto: 0 };
      try {
        this.editor = api.createEditor({ element: this.host, value, defaultAlignment: this.props.entry?.getIn(['data', 'body_alignment']) || 'left', coverImage: this.props.entry?.getIn(['data', 'image']) || '', coverAlt: this.props.entry?.getIn(['data', 'image_alt']) || '', resolveAsset: path => resolve(this.props, path),
          onUpdate: next => { this.lastSent = next; this.props.onChange(next); }, onSelection: editor => { this.activeEditor = editor; this.setState(state => ({ revision: state.revision + 1 })); } });
        this.activeEditor = this.editor; this.setState({ ...freshState, error: '' });
      } catch (error) { this.setState({ ...freshState, error: error.message }); }
    },
    focus() { this.editor?.commands.focus(); },
    getValidateValue() { return this.lastSent ?? this.props.value; },
    isValid() {
      if (this.state.loadState !== 'ready') return { error: { message: this.state.loadState === 'failed' ? loadError : 'The News editor is still loading.' } };
      return !this.state.error || { error: { message: this.state.error } };
    },
    command(name, ...args) { this.editor?.chain().focus()[name](...args).run(); },
    imageAttribute(name, value) { this.editor?.commands.updateAttributes('image', { [name]: value }); },
    typography(name, value) { this.command('setMark', 'textStyle', { [name]: value }); },
    beginFontSize(event) {
      if (!this.editor) return;
      this.fontSelection = { from: this.editor.state.selection.from, to: this.editor.state.selection.to };
      this.setState({ fontDraft: event.target.value });
    },
    updateFontSize(event) {
      if (!this.editor) return;
      const value = event.target.value; this.setState({ fontDraft: value });
      if (value === '' || (+value >= 10 && +value <= 72)) api.applyFontSize(this.editor, value === '' ? null : +value, this.fontSelection || this.editor.state.selection);
    },
    finishFontSize(event) {
      if (!this.editor) return;
      const value = event.target.value;
      api.applyFontSize(this.editor, value === '' ? null : api.fontSize(value), this.fontSelection || this.editor.state.selection);
      this.fontSelection = null; this.setState({ fontDraft: null });
    },
    openLink() {
      const editor = this.editor; if (!editor) return;
      if (editor.isActive('link')) editor.commands.extendMarkRange('link');
      const { from, to } = editor.state.selection;
      this.linkRange = { from, to };
      this.setState({ link: { url: editor.getAttributes('link').href || '', text: editor.state.doc.textBetween(from, to, ' ') } });
    },
    saveLink() {
      const value = this.state.link; if (!value) return;
      let url = value.url.trim();
      if (url && !/^(?:[a-z]+:|\/|#)/i.test(url)) url = `https://${url}`;
      if (url && !api.safeLink(url)) return;
      const chain = this.editor.chain().focus().setTextSelection(this.linkRange);
      if (!url) chain.extendMarkRange('link').unsetLink().run();
      else if (this.linkRange.from !== this.linkRange.to && value.text === this.editor.state.doc.textBetween(this.linkRange.from, this.linkRange.to, ' ')) chain.setLink({ href: url }).run();
      else chain.insertContent({ type: 'text', text: value.text || url, marks: [{ type: 'link', attrs: { href: url } }] }).command(({ tr }) => { tr.removeStoredMark(this.editor.schema.marks.link); return true; }).run();
      this.setState({ link: null });
    },
    openImage() {
      if (!this.editor) return;
      this.insertPosition = this.editor.state.selection.from;
      // Decap's GitHub media responses leave privateUpload unset for public files.
      this.props.onOpenMediaLibrary({ controlID: this.mediaID, forImage: true, allowMultiple: false, value: '', field: this.props.field });
    },
    renderCoverFraming(editor) {
      const coverView = api.getEditableCover(editor);
      if (!coverView) return null;
      const { cover, positions } = coverView;
      const coverRenderer = window.SDSCMSNewsCover;
      const photos = coverRenderer.photos(cover);
      const index = Math.min(this.state.coverPhoto, photos.length - 1);
      const photo = photos[index], source = path => resolve(this.props, path);
      const disabled = !!this.props.isDisabled;
      const renderPlacement = ([target, label, aspectRatio]) => {
        const frame = photo.cover_frames?.[target];
        const update = value => api.setCoverFrame(editor, target, value, positions[index]);
        const preview = active => h('div', { className: 'news-cover-preview', style: { aspectRatio } }, coverRenderer.render(cover, target, source, active));
        return h('section', { key: target, 'aria-label': label }, h('h4', null, label),
          h('label', null, h('input', { type: 'checkbox', checked: !!frame, disabled, onChange: event => update(event.target.checked ? centeredFrame : null) }), ' Use custom framing'),
          frame ? h(window.SDSCMSPortrait.FrameEditor, {
            key: `${positions[index]}-${photo.image}`, source: source(photo.image), value: frame, disabled, onChange: update,
            renderPreview: (interaction, picture) => preview({ photo, render: (weight, key) => h('div', { key, className: 'news-cover-crop sds-cover-adjustable', style: weight, ...interaction }, picture) })
          }) : preview());
      };
      return h('section', { className: 'sds-cover-framing', 'aria-label': 'Cover framing' }, h('h3', null, 'Cover framing'),
        photos.length > 1 && h('label', null, 'Photo', h('select', { value: index, onChange: event => this.setState({ coverPhoto: Number(event.target.value) }) },
          ...photos.map((item, position) => h('option', { key: position, value: position }, `${position + 1}. ${item.image_alt || item.image.split('/').at(-1)}`)))),
        h('div', { className: 'sds-cover-placements' }, ...placements.map(renderPlacement)));
    },
    render() {
      if (this.state.loadState !== 'ready') return loadStatus(this.state.loadState);
      const editor = this.editor || this.activeEditor, selected = editor?.state.selection.node;
      const selectedImage = selected?.type.name === 'image', selectedLayout = selected?.type.name === 'imageRow';
      const attrs = selectedImage ? selected.attrs : {}, mediaSelected = selectedImage || selectedLayout;
      const layout = selectedLayout ? selected : selectedImage && editor.state.selection.$from.parent.type.name === 'imageRow' ? editor.state.selection.$from.parent : null;
      const banner = selectedLayout ? layout.attrs.cover : attrs.cover;
      const layoutPos = layout ? selectedLayout ? editor.state.selection.from : editor.state.selection.$from.before() : null;
      const disabled = !editor || !!this.props.isDisabled;
      const textDisabled = disabled || mediaSelected;
      const button = (label, action, active = false, title = label) => h('button', { key: title, type: 'button', title, 'aria-label': title, 'aria-pressed': active, disabled: disabled || mediaSelected && ['Bold', 'Italic', 'Link', 'Bullet list', 'Numbered list'].includes(title),
        onMouseDown: event => event.preventDefault(), onClick: action }, label);
      const alignment = value => this.command('setTextAlign', value);
      const article = h('div', { className: 'sds-news-editor' },
        h('div', { className: 'sds-editor-toolbar', role: 'toolbar', 'aria-label': 'Article formatting' },
          button('B', () => this.command('toggleBold'), !!editor?.isActive('bold'), 'Bold'),
          button('I', () => this.command('toggleItalic'), !!editor?.isActive('italic'), 'Italic'),
          h('select', { 'aria-label': 'Paragraph or heading', disabled: textDisabled, value: editor?.isActive('heading') ? editor.getAttributes('heading').level : 'paragraph', onChange: event => event.target.value === 'paragraph' ? this.command('setParagraph') : this.command('setHeading', { level: Number(event.target.value) }) },
            h('option', { value: 'paragraph' }, 'Paragraph'), ...[1, 2, 3, 4, 5, 6].map(level => h('option', { key: level, value: level }, `Heading ${level}`))),
          h('label', null, 'Size ', h('input', { type: 'number', min: 10, max: 72, disabled: textDisabled, value: this.state.fontDraft ?? editor?.getAttributes('textStyle').fontSize ?? '', placeholder: 'Auto', 'aria-label': 'Font size in pixels', onFocus: event => this.beginFontSize(event), onChange: event => this.updateFontSize(event), onBlur: event => this.finishFontSize(event) })),
          h('input', { type: 'color', 'aria-label': 'Text color', disabled: textDisabled, value: editor?.getAttributes('textStyle').color || '#263442', onChange: event => this.typography('color', event.target.value) }),
          h('select', { 'aria-label': 'Line spacing', disabled: textDisabled, value: editor?.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph').lineHeight || '', onChange: event => this.command('updateAttributes', editor.isActive('heading') ? 'heading' : 'paragraph', { lineHeight: event.target.value || null }) }, h('option', { value: '' }, 'Line spacing'), ...['1.2', '1.5', '1.8', '2'].map(value => h('option', { key: value, value }, value))),
          button('• List', () => this.command('toggleBulletList'), !!editor?.isActive('bulletList'), 'Bullet list'),
          button('1. List', () => this.command('toggleOrderedList'), !!editor?.isActive('orderedList'), 'Numbered list'),
          ...(!mediaSelected ? ['left', 'center', 'right', 'justify'] : []).map(value => button(value[0].toUpperCase() + value.slice(1), () => alignment(value), !!editor?.isActive({ textAlign: value }), `Align ${value}`)),
          button('Link', () => this.openLink(), !!editor?.isActive('link')),
          button('Image', () => this.openImage(), false, 'Insert image from Media Library'),
          button('Undo', () => this.command('undo')), button('Redo', () => this.command('redo'))),
        this.state.link && h('div', { className: 'sds-link-toolbar', role: 'group', 'aria-label': 'Insert or edit link' },
          h('input', { type: 'url', placeholder: 'https://…', 'aria-label': 'Link URL', value: this.state.link.url, onChange: event => this.setState({ link: { ...this.state.link, url: event.target.value } }), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); this.saveLink(); } } }),
          h('input', { type: 'text', placeholder: 'Display text (optional)', 'aria-label': 'Link text', value: this.state.link.text, onChange: event => this.setState({ link: { ...this.state.link, text: event.target.value } }) }),
          button('Apply link', () => this.saveLink()), button('Cancel', () => this.setState({ link: null }))),
        mediaSelected && h('div', { className: 'sds-image-toolbar', role: 'group', 'aria-label': 'Selected image layout' },
          h('label', null, h('input', { type: 'checkbox', checked: !!banner, disabled, onChange: event => { this.setState({ coverPhoto: 0 }); api.selectCover(this.editor, event.target.checked); } }), selectedLayout ? ' Use group as banner' : ' Use as banner'),
          ...(selectedImage ? widthControls({ name: 'Image', label: 'Image', value: attrs.widthPercent, parent: layout, change: value => api.setImageWidth(this.editor, value), disabled }) : []),
          selectedImage && !layout && h('label', null, 'Max px ', h('input', { type: 'number', min: 0, max: 2400, disabled, key: `max-${attrs.maxWidth}`, defaultValue: attrs.maxWidth || '', placeholder: 'Auto', 'aria-label': 'Image maximum width in pixels', onBlur: event => this.imageAttribute('maxWidth', Math.max(0, Math.min(2400, Number(event.target.value) || 0))) })),
          ...(layout ? widthControls({ name: 'Image layout', label: layout.attrs.direction === 'column' ? 'Column' : 'Row', value: layout.attrs.widthPercent, parent: editor.state.doc.resolve(layoutPos).parent,
            change: value => api.setLayoutWidth(this.editor, layoutPos, value), disabled }) : []),
          h('span', { className: 'sds-image-help' }, 'Drop beside a photo or group for a row, or above or below it for a column.')),
        h('div', { ref: element => { this.host = element; }, className: 'sds-editor-surface', hidden: !!this.state.error }),
        this.state.error && h('div', { className: 'sds-editor-error' }, h('p', { role: 'alert' }, this.state.error), h('textarea', { 'aria-label': 'Original article source', value: this.props.value || '', onChange: event => this.props.onChange(event.target.value) })));
      return h('div', null, article, !this.state.error && this.renderCoverFraming(editor));
    }
  });
  const Preview = createClass({
    getInitialState() { return { loadState }; },
    componentDidMount() { if (this.state.loadState !== 'ready') this.unsubscribe = subscribe(this); },
    componentWillUnmount() { this.unsubscribe?.(); },
    render() {
      if (this.state.loadState !== 'ready') return loadStatus(this.state.loadState);
      try { return h('div', { className: 'sds-article-preview', dangerouslySetInnerHTML: { __html: previewHTML(this.props.value || '', this.props) } }); }
      catch { return h('p', null, 'The original article source is preserved.'); }
    }
  });
  CMS.registerWidget('news-body', Control, Preview);
})();
