const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const script = name => fs.readFileSync(`assets/js/${name}.js`, 'utf8');

function carousel() {
  const dom = new JSDOM(`<div data-slideshow>
    <article data-slide><img></article>
    <article data-slide hidden inert aria-hidden="true"><img></article>
    <article data-slide hidden inert aria-hidden="true"><img></article>
    <div data-slide-controls hidden>
      <button data-slide-step="-1"><span>‹</span></button><button data-slide-step="1"><span>›</span></button>
      <button data-slide-to="0" aria-pressed="true"></button><button data-slide-to="1" aria-pressed="false"></button><button data-slide-to="2" aria-pressed="false"></button>
    </div></div><button id="outside"></button>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const motion = { matches: false, addEventListener() {} };
  window.matchMedia = () => motion;
  return { dom, window, motion, find: selector => window.document.querySelector(selector) };
}

test('the carousel fades in the chosen photo and handles rapid selections and reduced motion', t => {
  const { dom, window, motion, find } = carousel();
  t.after(() => dom.window.close());
  const fades = [];
  window.HTMLElement.prototype.animate = function (frames) {
    assert.deepEqual(JSON.parse(JSON.stringify(frames)), [{ opacity: 0 }, { opacity: 1 }]);
    const fade = { slide: this, cancel() { this.cancelled = true; } };
    fades.push(fade);
    return fade;
  };
  window.eval(script('slideshow'));
  const slides = [...window.document.querySelectorAll('[data-slide]')];
  const visible = () => slides.map(slide => !slide.hidden);

  assert.equal(find('[data-slide-controls]').hidden, false);
  find('[data-slide-step="1"] span').click();
  assert.deepEqual(visible(), [true, true, false]);
  assert(slides[0].hasAttribute('inert'));
  assert.equal(fades[0].slide, slides[1]);
  assert.equal(find('[data-slide-to="1"]').getAttribute('aria-pressed'), 'true');
  fades[0].onfinish();
  assert.deepEqual(visible(), [false, true, false]);

  find('[data-slide-step="-1"]').click();
  find('[data-slide-to="2"]').click();
  assert(fades[1].cancelled);
  assert.deepEqual(visible(), [true, false, true]);
  fades[2].onfinish();
  assert.deepEqual(visible(), [false, false, true]);
  find('[data-slide-to="2"]').click();
  assert.equal(fades.length, 3);

  motion.matches = true;
  find('[data-slide-step="1"]').click();
  assert.deepEqual(visible(), [true, false, false]);
  assert(!slides[0].hasAttribute('inert'));
  assert.equal(fades.length, 3);
});

test('automatic advance waits while the carousel is hovered or focused', async t => {
  const { dom, window, find } = carousel();
  t.after(() => dom.window.close());
  let timer;
  window.setInterval = callback => { timer = callback; return 1; };
  window.clearInterval = () => { timer = null; };
  window.eval(script('slideshow'));
  timer();
  assert.equal(find('[aria-pressed="true"]').dataset.slideTo, '1');

  const root = find('[data-slideshow]');
  root.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }));
  assert.equal(timer, null);
  find('[data-slide-to="0"]').focus();
  root.dispatchEvent(new window.PointerEvent('pointerleave', { pointerType: 'mouse' }));
  assert.equal(timer, null);
  find('#outside').focus();
  await Promise.resolve();
  assert.equal(typeof timer, 'function');
  window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
  assert.equal(timer, null);
});

test('the Home entrance finishes on interaction and restarts only on a restored Home visit', t => {
  const dom = new JSDOM('<html class="reveal-enabled"><div data-reveal><button>Slide</button></div><div data-reveal></div><button id="outside"></button></html>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const sections = [...window.document.querySelectorAll('[data-reveal]')];
  const [gallery, news] = sections;
  const observed = new Set();
  let intersect;
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.IntersectionObserver = class {
    constructor(callback) { intersect = () => callback(sections.map(target => ({ target, isIntersecting: true }))); }
    observe(section) { observed.add(section); }
    unobserve(section) { observed.delete(section); }
    takeRecords() { return []; }
    disconnect() { observed.clear(); }
  };
  window.eval(script('home'));
  intersect();
  assert.equal(gallery.dataset.reveal, 'visible');
  gallery.querySelector('button').focus();
  window.document.getElementById('outside').focus();
  intersect();
  assert.equal(gallery.dataset.reveal, 'shown');
  assert(!observed.has(gallery));

  const animationEnd = new window.Event('animationend', { bubbles: true });
  Object.defineProperty(animationEnd, 'animationName', { value: 'reveal-in' });
  news.dispatchEvent(animationEnd);
  assert.equal(news.dataset.reveal, 'shown');
  window.dispatchEvent(new window.PageTransitionEvent('pageshow'));
  assert.equal(gallery.dataset.reveal, 'shown');
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  assert(observed.has(gallery));
  assert.equal(gallery.dataset.reveal, '');
  intersect();
  assert.equal(gallery.dataset.reveal, 'visible');
});
