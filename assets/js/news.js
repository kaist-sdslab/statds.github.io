(() => {
  const root = document.querySelector('[data-news]');
  if (!root) return;
  const cards = [...root.querySelectorAll('[data-news-card]')];
  const count = root.querySelector('[data-news-count]');
  const size = Math.max(1, Number(root.dataset.pageSize) || 8);
  const params = new URLSearchParams(location.search);
  let page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const renderPages = SDSPagination.connect(root.querySelector('[data-pagination]'), number => {
    if (number === page) return;
    page = number;
    render(true);
    count.focus({ preventScroll: true });
    count.scrollIntoView({ block: 'start' });
  }, number => `${root.dataset.pageLabel} ${number}`);
  const render = (updateURL = false) => {
    const totalPages = Math.max(1, Math.ceil(cards.length / size));
    page = Math.min(Math.max(page, 1), totalPages);
    const visible = new Set(cards.slice((page - 1) * size, page * size));
    cards.forEach(card => { card.hidden = !visible.has(card); });
    renderPages(page, totalPages);
    if (updateURL) {
      const url = new URL(location.href);
      url.searchParams.delete('q');
      if (page > 1) url.searchParams.set('page', page); else url.searchParams.delete('page');
      history.replaceState(null, '', url);
    }
  };
  window.addEventListener('popstate', () => { const p = new URLSearchParams(location.search); page = Number.parseInt(p.get('page'), 10) || 1; render(); });
  render();
  count.hidden = false;
})();
