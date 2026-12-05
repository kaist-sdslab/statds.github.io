(() => {
  const photos = new Map();
  const listeners = new Set();
  const entryKey = props => `${props.entry?.get('collection')}:${props.entry?.get('path') || props.entry?.get('slug') || 'new'}`;
  const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback;
  const frame = value => {
    const data = value?.toJS ? value.toJS() : value || {};
    return { x: clamp(data.position_x ?? data.x ?? 50, 0, 100, 50), y: clamp(data.position_y ?? data.y ?? 50, 0, 100, 50), zoom: clamp(data.zoom ?? 1, 1, 3, 1) };
  };
  const style = value => {
    const data = frame(value);
    return { objectPosition: `${data.x}% ${data.y}%`, transform: `scale(${data.zoom})`, transformOrigin: `${data.x}% ${data.y}%` };
  };
  const FrameEditor = createClass({
    getInitialState() { return { ratio: null }; },
    componentDidUpdate(previous) {
      if (previous.source !== this.props.source || this.props.disabled) this.drag = null;
    },
    focus() { this.host?.focus({ preventScroll: true }); },
    change(patch) { const next = { ...frame(this.props.value), ...patch }; this.props.onChange({ position_x: next.x, position_y: next.y, zoom: next.zoom }); },
    render() {
      const { source, value, aspectRatio = '4 / 5', disabled, id, renderPreview } = this.props;
      const data = frame(value);
      const ratio = aspectRatio === 'auto' ? this.state.ratio || '1.215' : aspectRatio;
      const slider = (name, label, min, max, step, suffix) => h('label', { className: 'cms-portrait-slider' },
        h('span', null, label), h('input', { type: 'range', min, max, step, value: data[name], disabled: disabled || !source,
          'aria-label': label, onChange: event => this.change({ [name]: Number(event.target.value) }) }),
        h('output', null, `${Math.round(data[name] * (name === 'zoom' ? 100 : 1))}${suffix}`));
      const interaction = {
        onPointerDown: event => {
          if (!source || disabled || event.button !== 0 || this.drag) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const image = event.currentTarget.querySelector('img');
          if (!image?.naturalWidth || !image.naturalHeight || !rect.width || !rect.height) return;
          const scale = Math.max(rect.width / image.naturalWidth, rect.height / image.naturalHeight) * data.zoom;
          this.drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, ...data,
            overflowX: Math.max(0, image.naturalWidth * scale - rect.width), overflowY: Math.max(0, image.naturalHeight * scale - rect.height) };
          event.currentTarget.setPointerCapture?.(event.pointerId);
          event.preventDefault();
        },
        onPointerMove: event => {
          if (!this.drag || this.drag.id !== event.pointerId) return;
          const drag = this.drag;
          this.change({ x: drag.overflowX > 0.5 ? clamp(drag.x - (event.clientX - drag.startX) / drag.overflowX * 100, 0, 100, 50) : drag.x,
            y: drag.overflowY > 0.5 ? clamp(drag.y - (event.clientY - drag.startY) / drag.overflowY * 100, 0, 100, 50) : drag.y });
        },
        onPointerUp: () => { this.drag = null; }, onPointerCancel: () => { this.drag = null; }, onLostPointerCapture: () => { this.drag = null; }
      };
      const picture = source ? h('img', { src: source, alt: 'Drag to position the photo', draggable: false, style: style(data),
        onLoad: ({ currentTarget: photo }) => {
          if (aspectRatio === 'auto' && photo.naturalWidth && photo.naturalHeight) {
            this.setState({ ratio: photo.naturalWidth / photo.naturalHeight });
          }
        } }) : h('span', null, 'Select a photo above.');
      return h('div', { id, tabIndex: -1, ref: element => { this.host = element; }, className: 'cms-portrait-control' },
        renderPreview ? renderPreview(interaction, picture) : h('div', { className: 'cms-portrait-frame', style: { aspectRatio: ratio }, ...interaction }, picture),
        h('p', { className: 'cms-tag-help' }, 'Drag the photo to position it. The original image is preserved.'),
        slider('x', 'Horizontal position', 0, 100, 1, '%'), slider('y', 'Vertical position', 0, 100, 1, '%'), slider('zoom', 'Zoom', 1, 3, 0.05, '%'),
        h('button', { type: 'button', className: 'cms-portrait-reset', disabled, onClick: () => this.props.onChange({ position_x: 50, position_y: 50, zoom: 1 }) }, 'Reset frame'));
    }
  });
  window.SDSCMSPortrait = {
    FrameEditor,
    style,
    update(props) {
      if (props.field.get('name') !== 'photo') return;
      const key = entryKey(props);
      if (photos.has(key) && photos.get(key) === props.value) return;
      photos.set(key, props.value || '');
      listeners.forEach(refresh => refresh());
    }
  };
  const Control = createClass({
    componentDidMount() { this.refresh = () => this.forceUpdate(); listeners.add(this.refresh); },
    componentWillUnmount() { listeners.delete(this.refresh); },
    focus() { this.frameEditor?.focus(); },
    isValid() {
      const value = this.props.value?.toJS ? this.props.value.toJS() : this.props.value || {};
      return ['position_x', 'position_y', 'zoom'].every(name => value[name] == null || Number.isFinite(Number(value[name]))) || { error: 'Enter valid photo frame values.' };
    },
    render() {
      const key = entryKey(this.props);
      const path = photos.has(key) ? photos.get(key) : this.props.entry?.getIn(['data', 'photo']);
      const source = path ? String(window.SDSCMSMedia.resolveAsset(this.props.getAsset, path)) : '';
      return h(FrameEditor, {
        id: this.props.forID,
        ref: editor => { this.frameEditor = editor; },
        source,
        value: this.props.value,
        onChange: this.props.onChange,
        aspectRatio: this.props.field.get('aspect_ratio') === 'original' ? 'auto' : '4 / 5',
        disabled: this.props.isDisabled
      });
    }
  });
  CMS.registerWidget({ name: 'portrait-frame', controlComponent: Control, allowMapValue: true });
})();
