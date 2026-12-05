// Content remains visible without JavaScript or animation support.
(() => {
  const sections = document.querySelectorAll('[data-reveal]');
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let observer;
  const finish = section => {
    section.dataset.reveal = 'shown';
    section.style.removeProperty('--reveal-delay');
    observer?.unobserve(section);
  };
  const showAll = () => {
    root.classList.remove('reveal-enabled', 'reveal-initialized');
    sections.forEach(finish);
  };
  if (!('IntersectionObserver' in window)) { showAll(); return; }

  try {
    observer = new IntersectionObserver(entries => {
      let visibleIndex = 0;
      entries.forEach(entry => {
        if (!entry.isIntersecting || entry.target.dataset.reveal !== '') return;
        entry.target.style.setProperty('--reveal-delay', `${Math.min(visibleIndex++, 3) * 55}ms`);
        entry.target.dataset.reveal = 'visible';
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });

    const start = () => {
      if (motion.matches) { showAll(); return; }
      root.classList.add('reveal-enabled', 'reveal-initialized');
      sections.forEach(section => {
        section.dataset.reveal = '';
        observer.observe(section);
      });
    };
    if (root.classList.contains('reveal-enabled')) start();

    document.addEventListener('animationend', event => {
      if (event.animationName === 'reveal-in' && event.target.dataset.reveal === 'visible') finish(event.target);
    });
    document.addEventListener('focusin', event => {
      const section = event.target.closest('[data-reveal]:not([data-reveal="shown"])');
      if (section) finish(section);
    });
    motion.addEventListener('change', event => {
      if (event.matches) showAll();
    });
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      observer.takeRecords();
      observer.disconnect();
      start();
    });
  } catch {
    showAll();
  }
})();
