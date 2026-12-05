const SDSCMS = (() => {
  const previewSettings = JSON.parse(document.getElementById('cms-preview-settings').textContent);
  const entryKey = ({ entry }) => `${entry?.get('collection')}:${entry?.get('path') || entry?.get('slug') || 'new'}`;
  const isTopicColor = value => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value || '');
  const topicColor = value => isTopicColor(value) ? value : '#285c9b';
  const topicStyle = value => {
    const color = topicColor(value);
    return {
      '--topic-color': color,
      '--topic-soft': `color-mix(in srgb, ${color} 9%, white)`,
      '--topic-line': `color-mix(in srgb, ${color} 25%, white)`
    };
  };
  return { previewSettings, entryKey, isTopicColor, topicColor, topicStyle };
})();
