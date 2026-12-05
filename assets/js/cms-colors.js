(() => {
  const original = CMS.getWidget('color');
  const hex = value => {
    const color = SDSCMS.topicColor(value);
    return color.length === 4 ? '#' + [...color.slice(1)].map(char => char + char).join('') : color;
  };
  CMS.registerWidget({
    name: 'color', schema: original.schema, previewComponent: original.preview,
    controlComponent: createClass({
      render() {
        return h('div', { className: 'cms-color-control' },
          h('input', {
            type: 'color', value: hex(this.props.value), 'aria-label': 'Choose color',
            onChange: event => this.props.onChange(event.target.value)
          }),
          h('input', {
            type: 'text', id: this.props.forID, className: this.props.classNameWrapper,
            value: this.props.value || '', placeholder: '#285c9b', spellCheck: false,
            onChange: event => this.props.onChange(event.target.value)
          })
        );
      }
    })
  });
})();
