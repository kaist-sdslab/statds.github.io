const SDSPagination = (() => {
  const slots = (page, total) => {
    if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
    if (page <= 4) return [1, 2, 3, 4, 5, '…', total];
    if (page >= total - 3) return [1, '…', total - 4, total - 3, total - 2, total - 1, total];
    return [1, '…', page - 1, page, page + 1, '…', total];
  };

  const connect = (pager, move, label) => {
    const numbers = pager.querySelector('[data-page-numbers]');
    const previous = pager.querySelector('[data-page-prev]');
    const next = pager.querySelector('[data-page-next]');
    pager.addEventListener('click', event => {
      const button = event.target.closest('button[data-page]');
      if (!button || button.disabled) return;
      const page = Number(button.dataset.page);
      if (Number.isSafeInteger(page) && page > 0) move(page);
    });

    return (page, total) => {
      pager.hidden = total <= 1;
      previous.disabled = page === 1;
      previous.dataset.page = String(page - 1);
      next.disabled = page === total;
      next.dataset.page = String(page + 1);
      const items = slots(page, total).map(value => {
        const item = document.createElement(value === '…' ? 'span' : 'button');
        item.textContent = String(value);
        if (value === '…') item.setAttribute('aria-hidden', 'true');
        else {
          item.type = 'button';
          item.dataset.page = String(value);
          item.setAttribute('aria-label', label(value));
          if (value === page) item.setAttribute('aria-current', 'page');
        }
        return item;
      });
      numbers.replaceChildren(...items);
    };
  };

  return { slots, connect };
})();
