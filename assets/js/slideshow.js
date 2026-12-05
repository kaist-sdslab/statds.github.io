(() => {
  const root = document.querySelector('[data-slideshow]');
  const controls = root?.querySelector('[data-slide-controls]');
  if (!controls) return;
  const slides = [...root.querySelectorAll('[data-slide]')];
  const indicators = [...controls.querySelectorAll('[data-slide-to]')];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const interval = Math.max(3, Number(root.dataset.interval) || 5) * 1000;
  let index = 0, hovering = false, timer, fade;
  const warmNext = () => {
    slides[(index + 1) % slides.length].querySelectorAll('img[loading="lazy"]').forEach(img => { img.loading = 'eager'; });
  };
  const finishFade = () => {
    if (!fade) return;
    fade.animation.onfinish = null;
    fade.animation.cancel();
    fade.previous.hidden = true;
    fade = null;
  };
  const show = requested => {
    const next = (requested + slides.length) % slides.length;
    if (next === index) return;
    finishFade();
    const previous = slides[index];
    const current = slides[next];
    previous.setAttribute('aria-hidden', 'true');
    previous.setAttribute('inert', '');
    current.removeAttribute('aria-hidden');
    current.removeAttribute('inert');
    current.hidden = false;
    indicators[index].setAttribute('aria-pressed', 'false');
    indicators[next].setAttribute('aria-pressed', 'true');
    index = next;
    if (!motion.matches && current.animate) {
      const animation = current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
      fade = { animation, previous };
      animation.onfinish = finishFade;
    } else previous.hidden = true;
    warmNext();
  };
  const schedule = () => {
    clearInterval(timer);
    if (!motion.matches && !hovering && !document.hidden && !root.contains(document.activeElement)) {
      timer = setInterval(() => show(index + 1), interval);
    }
  };
  controls.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { slideTo, slideStep } = button.dataset;
    show(slideTo === undefined ? index + Number(slideStep) : Number(slideTo));
    schedule();
  });
  root.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') { hovering = true; schedule(); } });
  root.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') { hovering = false; schedule(); } });
  root.addEventListener('focusin', schedule);
  root.addEventListener('focusout', () => queueMicrotask(schedule));
  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener('change', () => { if (motion.matches) finishFade(); schedule(); });
  window.addEventListener('pagehide', () => { clearInterval(timer); finishFade(); });
  window.addEventListener('pageshow', () => { hovering = root.matches(':hover'); schedule(); });
  controls.hidden = false;
  const waitForImage = img => img.complete ? Promise.resolve() : new Promise(resolve => {
    img.addEventListener('load', resolve, { once: true });
    img.addEventListener('error', resolve, { once: true });
  });
  Promise.all([...slides[0].querySelectorAll('img')].map(waitForImage)).then(warmNext);
  schedule();
})();
