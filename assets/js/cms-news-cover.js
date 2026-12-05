(() => {
  const photos = cover => cover?.cover_group ? cover.cover_group.images.flatMap(photos) : cover?.image ? [cover] : [];

  function render(cover, target, resolve, active, key) {
    const group = cover.cover_group;
    const weight = cover.weight ? { '--cover-share': cover.weight } : undefined;
    if (group) {
      return h('div', { key, className: `news-cover-group${group.direction === 'column' ? ' news-cover-group-column' : ''}`, style: weight },
        ...group.images.map((child, index) => render(child, target, resolve, active, index)));
    }
    if (active?.photo === cover) return active.render(weight, key);

    const source = resolve(cover.image);
    const picture = props => h('img', { src: source, alt: cover.image_alt || '', decoding: 'async', ...props });
    const frame = cover.cover_frames?.[target];
    if (frame) return h('div', { key, className: 'news-cover-crop', style: weight }, picture({ style: window.SDSCMSPortrait.style(frame) }));
    if (target !== 'home' || weight) return picture({ key, style: weight });

    return h('div', { key: cover.image, className: 'news-cover-frame' },
      picture({ alt: '', className: 'news-cover-backdrop', 'aria-hidden': true }),
      picture({ className: 'news-cover-image', onLoad: ({ currentTarget: photo }) => {
        photo.parentElement?.classList.toggle('news-cover-portrait', photo.naturalHeight > photo.naturalWidth);
      } }));
  }

  window.SDSCMSNewsCover = { photos, render };
})();
