import { Node, Extension } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { share, resizeImageShares, snapImageShare, snapImageSize } from './image-resize.js';

const percent = value => Math.max(10, Math.min(100, Number(value) || 100));
const direction = value => value === 'column' ? 'column' : 'row';
const alignment = value => ['left', 'right'].includes(value) ? value : 'center';
export function layoutAttributes(attrs = {}) {
  const side = alignment(attrs.alignment), wrap = !!attrs.wrap && side !== 'center';
  return { class: `news-image-layout news-image-${direction(attrs.direction)} news-image-layout-${side}${wrap ? ' news-image-layout-wrap' : ''}`, style: `--image-weight:${share(attrs.widthPercent)};width:${percent(attrs.widthPercent)}%;`, 'data-news-image-layout': direction(attrs.direction) };
}
// Keep the stored name for compatibility with previously published articles.
export const ImageRow = Node.create({
  name: 'imageRow', group: 'block', content: '(image | imageRow)*', isolating: true,
  addAttributes() { return {
    direction: { default: 'row', parseHTML: el => direction(el.dataset.newsImageLayout) },
    alignment: { default: 'center', parseHTML: el => alignment(el.dataset.newsAlign) },
    wrap: { default: false, parseHTML: el => el.dataset.newsWrap === 'true' },
    widthPercent: { default: 100, parseHTML: el => share(el.dataset.newsWidth) },
    cover: { default: false, parseHTML: el => el.dataset.newsCover === 'true' }
  }; },
  parseHTML() { return [{ tag: 'div[data-news-image-layout]' }, { tag: 'div[data-news-image-row]' }]; },
  renderHTML({ node }) {
    return ['div', {
      ...layoutAttributes(node.attrs),
      'data-news-align': alignment(node.attrs.alignment),
      'data-news-wrap': !!node.attrs.wrap,
      'data-news-width': share(node.attrs.widthPercent),
      'data-news-cover': !!node.attrs.cover
    }, 0];
  },
  addNodeView() { return layoutView; }
});

function outline(doc) {
  const result = [];
  const walk = (parent, start, path) => parent.forEach((node, offset, index) => {
    const pos = start + offset, next = [...path, index]; result.push({ node, pos, path: next });
    if (node.childCount) walk(node, pos + 1, next);
  });
  walk(doc, 0, []); return result;
}
const isLayout = node => node?.type === 'imageRow';
const isRow = node => isLayout(node) && direction(node.attrs?.direction) === 'row';
const isImageItem = node => ['image', 'imageRow'].includes(node?.type);
const isWithin = (path, ancestor) => ancestor.length <= path.length && ancestor.every((index, depth) => index === path[depth]);
function at(doc, path) { return path.reduce((node, index) => node?.content?.[index], doc); }
function findPath(doc, target, path = []) {
  if (doc === target) return path;
  for (let i = 0; i < (doc.content || []).length; i++) { const found = findPath(doc.content[i], target, [...path, i]); if (found) return found; }
  return null;
}
function inheritLayout(attrs, childAttrs, row) {
  return { ...childAttrs, widthPercent: (row ? share : percent)(attrs?.widthPercent), alignment: alignment(attrs?.alignment), wrap: !!attrs?.wrap, cover: !!(attrs?.cover || childAttrs?.cover) };
}
function normalizeLayout(node) {
  if (!isRow(node)) return;
  const total = node.content.reduce((sum, item) => sum + share(item.attrs?.widthPercent), 0);
  node.content.forEach(item => { item.attrs = { ...item.attrs, widthPercent: share(item.attrs?.widthPercent) / total * 100 }; });
}
function cleanLayouts(node) {
  if (!node.content) return;
  node.content.forEach(cleanLayouts);
  node.content = node.content.flatMap(child => {
    if (!isLayout(child)) return [child];
    if (!child.content?.length) return [];
    if (child.content.length === 1) {
      const item = child.content[0]; item.attrs = inheritLayout(child.attrs, item.attrs, isRow(node)); return [item];
    }
    normalizeLayout(child); return [child];
  });
}
function remove(doc, target) {
  if (!doc.content) return;
  doc.content = doc.content.filter(node => node !== target); doc.content.forEach(node => remove(node, target));
}

// A drop edits the layout in one transaction without changing text or cover data.
export function arrangeDocument(original, sourcePath, targetPath, mode) {
  const doc = JSON.parse(JSON.stringify(original)), source = at(doc, sourcePath), target = at(doc, targetPath);
  const arranging = /^(row|column)-(before|after)$/.test(mode);
  if (!isImageItem(source) || !target || isWithin(targetPath, sourcePath)) return null;
  if (arranging ? !isImageItem(target) : !['before', 'after', 'wrap-left', 'wrap-right'].includes(mode)) return null;
  const originalParent = at(doc, sourcePath.slice(0, -1)), targetParent = at(doc, targetPath.slice(0, -1));
  const pairingGroups = isLayout(source) && isLayout(target);
  if (pairingGroups && isWithin(sourcePath, targetPath)) return null;
  const container = isLayout(target) ? target : isLayout(targetParent) ? targetParent : null;
  const row = mode.startsWith('row-');
  const sameRow = row && originalParent === container && isRow(container);
  const originalShares = new Map(sameRow ? container.content.map(node => [node, node.attrs?.widthPercent]) : []);
  remove(doc, source);
  let path = findPath(doc, target);
  let focus = source;
  if (arranging) {
    const parent = at(doc, path.slice(0, -1)), after = mode.endsWith('-after') ? 1 : 0;
    const targetAttrs = (container || target).attrs;
    const newGroup = !container || pairingGroups;
    const retainPairWidths = pairingGroups && originalParent === parent && isRow(parent);
    let layout = container, index;
    if (newGroup) {
      const width = isRow(parent) ? share : percent;
      const groupedWidth = retainPairWidths
        ? share(source.attrs?.widthPercent) + share(targetAttrs?.widthPercent) : targetAttrs?.widthPercent;
      layout = { type: 'imageRow', attrs: { direction: row ? 'row' : 'column', alignment: alignment(targetAttrs?.alignment), wrap: !!targetAttrs?.wrap, widthPercent: width(groupedWidth), cover: false }, content: [target] };
      parent.content.splice(path.at(-1), 1, layout); index = after;
    } else if (isLayout(target)) index = after ? layout.content.length : 0;
    else index = path.at(-1) + after;
    const flattenSource = isLayout(source) && !container;
    layout.attrs = { ...layout.attrs, direction: row ? 'row' : 'column', cover: !!(layout.attrs?.cover || (flattenSource && source.attrs?.cover)) };
    layout.content.splice(index, 0, ...(flattenSource ? source.content : [source]));
    layout.content.forEach(item => {
      item.attrs = {
        ...item.attrs, alignment: 'center', wrap: false,
        cover: !layout.attrs.cover && !!item.attrs?.cover,
        widthPercent: !row ? 100 : retainPairWidths ? item.attrs?.widthPercent : originalShares.size ? originalShares.get(item) : 100 / layout.content.length
      };
      if (!isLayout(item)) item.attrs.maxWidth = 0;
    });
    if (flattenSource) focus = layout;
  } else {
    while (isLayout(at(doc, path.slice(0, -1)))) path = path.slice(0, -1);
    const parent = at(doc, path.slice(0, -1)), index = path.at(-1), wrapping = mode.startsWith('wrap-');
    const previousWidth = source.type === 'image' && isLayout(originalParent) ? originalParent.attrs?.widthPercent : source.attrs?.widthPercent;
    source.attrs = { ...source.attrs, alignment: wrapping ? mode.slice(5) : 'center', wrap: wrapping, widthPercent: percent(wrapping ? Math.min(55, percent(previousWidth)) : previousWidth) };
    if (wrapping && target.attrs?.clear) target.attrs = { ...target.attrs, clear: null };
    parent.content.splice(index + (mode === 'after' ? 1 : 0), 0, source);
  }
  cleanLayouts(doc); return { doc, path: findPath(doc, focus) };
}
export function dropImage(editor, sourcePos, targetPos, mode) {
  const nodes = outline(editor.state.doc), source = nodes.find(item => item.pos === sourcePos && ['image', 'imageRow'].includes(item.node.type.name)), target = nodes.find(item => item.pos === targetPos);
  if (!source || !target) return false;
  const result = arrangeDocument(editor.getJSON(), source.path, target.path, mode); if (!result) return false;
  let content; try { content = editor.schema.nodeFromJSON(result.doc); content.check(); } catch { return false; }
  const targetNode = outline(content).find(item => JSON.stringify(item.path) === JSON.stringify(result.path)); if (!targetNode) return false;
  const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, content.content); tr.setSelection(NodeSelection.create(tr.doc, targetNode.pos));
  editor.view.dispatch(closeHistory(tr).scrollIntoView()); editor.view.dispatch(closeHistory(editor.state.tr)); return true;
}
export function setLayoutWidth(editor, pos, value) {
  if (typeof pos === 'number' && editor.state.doc.nodeAt(pos)?.type.name === 'imageRow') setItemWidth(editor, pos, value);
}
export function setImageWidth(editor, value) {
  const { selection } = editor.state;
  if (selection.node?.type.name === 'image') setItemWidth(editor, selection.from, value);
}
function setItemWidth(editor, pos, value) {
  const { doc, tr } = editor.state, $from = doc.resolve(pos), parent = $from.parent;
  if (parent.type.name === 'imageRow' && direction(parent.attrs.direction) === 'row' && parent.childCount > 1) {
    const widths = resizeImageShares(parent.content.content.map(node => share(node.attrs.widthPercent)), $from.index(), value);
    parent.forEach((node, offset, index) => tr.setNodeMarkup($from.start() + offset, undefined, { ...node.attrs, widthPercent: widths[index] }));
  } else tr.setNodeMarkup(pos, undefined, { ...$from.nodeAfter.attrs, widthPercent: percent(value) });
  editor.view.dispatch(tr);
}
export function moveImageWithKey(editor, sourcePos, key) {
  const nodes = outline(editor.state.doc), source = nodes.find(item => item.pos === sourcePos && ['image', 'imageRow'].includes(item.node.type.name)); if (!source) return false;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const left = key === 'ArrowLeft';
    const images = nodes.filter(item => item.node.type.name === 'image');
    const neighbor = left ? images.filter(item => item.pos < sourcePos).at(-1) : images.find(item => item.pos >= sourcePos + source.node.nodeSize);
    if (!neighbor) return false;
    const neighboringLayout = source.node.type.name === 'imageRow' && nodes.find(item => item.node.type.name === 'imageRow' && isWithin(neighbor.path, item.path) && !isWithin(source.path, item.path));
    return dropImage(editor, sourcePos, (neighboringLayout || neighbor).pos, left ? 'row-before' : 'row-after');
  }
  const blocks = nodes.filter(item => item.path.length === 1), target = blocks[source.path[0] + (key === 'ArrowUp' ? -1 : 1)];
  return !!target && dropImage(editor, sourcePos, target.pos, key === 'ArrowUp' ? 'before' : 'after');
}
export const NormalizeImageRows = Extension.create({
  name: 'normalizeImageRows',
  addProseMirrorPlugins() { return [new Plugin({ appendTransaction(transactions, oldState, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    const tr = state.tr;
    for (const { pos } of outline(state.doc).filter(item => item.node.type.name === 'imageRow').reverse()) {
      const start = tr.mapping.map(pos), $start = tr.doc.resolve(start), node = $start.nodeAfter;
      if (node?.type.name !== 'imageRow') continue;
      if (node.childCount >= 2) {
        if (direction(node.attrs.direction) === 'column') continue;
        const total = node.content.content.reduce((sum, item) => sum + share(item.attrs.widthPercent), 0);
        if (Math.abs(total - 100) < .001) continue;
        node.forEach((item, offset) => tr.setNodeMarkup(start + 1 + offset, undefined, { ...item.attrs, widthPercent: share(item.attrs.widthPercent) / total * 100 }));
      } else if (node.childCount) {
        const child = node.firstChild, parent = $start.parent;
        const attrs = inheritLayout(node.attrs, child.attrs, parent.type.name === 'imageRow' && direction(parent.attrs.direction) === 'row');
        tr.replaceWith(start, start + node.nodeSize, child.type.create(attrs, child.content, child.marks));
      } else tr.delete(start, start + node.nodeSize);
    }
    return tr.docChanged ? tr : null;
  } })]; }
});

function imageHeight(element, rect, row) {
  const image = element.matches('.news-figure') && element.firstElementChild;
  if (image?.naturalWidth && image.naturalHeight) return { scale: image.naturalHeight / image.naturalWidth, offset: 0 };
  const scale = rect.width > 0 ? rect.height / rect.width : 0;
  if (scale && element.classList.contains('sds-image-layout')) {
    // A group's gaps and editor controls don't scale with the width of its photos.
    const property = row ? 'flex' : 'width', width = `${rect.width * .9}px`;
    const previous = element.style.getPropertyValue(property);
    element.style.setProperty(property, row ? `0 0 ${width}` : width);
    const smaller = element.getBoundingClientRect();
    element.style.setProperty(property, previous);
    if (smaller.width < rect.width && smaller.height < rect.height) {
      const scale = (rect.height - smaller.height) / (rect.width - smaller.width);
      return { scale, offset: rect.height - scale * rect.width };
    }
  }
  return { scale, offset: 0 };
}

export function beginImageResize(dom, event, parent, attrs, commit, draw) {
  const doc = dom.ownerDocument, win = doc.defaultView, container = dom.parentElement;
  const initial = dom.getBoundingClientRect();
  const vertical = parent?.attrs.direction === 'column', row = !!parent && !vertical;
  const available = Math.max(1, (vertical && container.getBoundingClientRect().width) || container.clientWidth || initial.width);
  const factor = row ? 1 : attrs.alignment === 'right' ? -1 : attrs.alignment === 'center' ? 2 : 1;
  const siblings = parent ? [...container.children].filter(element => element.matches('.news-figure, .sds-image-layout')).map((element, index) => ({
    element, rect: element.getBoundingClientRect(), weight: parent.child(index).attrs.widthPercent,
    originalWeight: element.style.getPropertyValue('--image-weight')
  })) : [];
  const selected = siblings.findIndex(item => item.element === dom), weights = siblings.map(item => item.weight);
  const track = Math.max(1, siblings.reduce((sum, item) => sum + item.rect.width, 0));
  const heights = row ? siblings.map(item => imageHeight(item.element, item.rect, true)) : [];
  const { scale, offset } = row ? heights[selected] ?? {} : (vertical ? imageHeight(dom, initial, false) : {});
  const peerHeights = siblings.filter(item => item.element !== dom).map(item => item.rect.height).filter(height => height > 0);
  let next = Number(attrs.widthPercent) || 100, stopped = false, heightAxis;
  const matches = e => typeof event.pointerId !== 'number' || typeof e.pointerId !== 'number' || e.pointerId === event.pointerId;
  const move = e => {
    if (!matches(e)) return;
    const dx = e.clientX - event.clientX, dy = e.clientY - event.clientY;
    if (row) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (!distance && heightAxis == null) return;
      const verticalMotion = scale > 0 && Math.abs(dy) > Math.abs(dx);
      if (heightAxis == null && distance >= 3) heightAxis = verticalMotion;
      const useHeight = heightAxis ?? verticalMotion;
      const width = initial.width + (useHeight ? dy / scale : dx);
      next = snapImageShare(width / track * 100, weights, selected, track, { heights, heightAxis: useHeight });
      const shares = resizeImageShares(weights, selected, next);
      next = shares[selected];
      siblings.forEach((item, index) => item.element.style.setProperty('--image-weight', shares[index]));
    } else {
      if (vertical && scale > 0) {
        const height = snapImageSize(initial.height + dy, peerHeights, {
          min: offset + available * .1 * scale,
          max: offset + available * scale
        });
        next = (height - offset) / scale / available * 100;
      } else next = percent((initial.width + dx * factor) / available * 100);
      dom.style.width = `${next}%`;
    }
  };
  const remove = () => {
    doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', finish); doc.removeEventListener('pointercancel', cancel);
    doc.removeEventListener('keydown', key); win?.removeEventListener('blur', cancel);
  };
  const finish = e => { if (stopped || !matches(e)) return; stopped = true; remove(); commit(next); };
  const cancel = e => {
    if (stopped || (e?.type === 'pointercancel' && !matches(e))) return;
    stopped = true; remove();
    siblings.forEach(item => item.originalWeight ? item.element.style.setProperty('--image-weight', item.originalWeight) : item.element.style.removeProperty('--image-weight'));
    draw();
  };
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } };
  doc.addEventListener('pointermove', move); doc.addEventListener('pointerup', finish); doc.addEventListener('pointercancel', cancel);
  doc.addEventListener('keydown', key); win?.addEventListener('blur', cancel);
  return cancel;
}

function layoutView({ node: initial, editor, getPos }) {
  let node = initial, cancelDrag, cancelResize;
  const dom = document.createElement('div'), contentDOM = document.createElement('div'), grip = document.createElement('button'), resize = document.createElement('button');
  contentDOM.className = 'sds-image-layout-content'; dom.append(contentDOM, grip, resize);
  for (const control of [grip, resize]) { control.type = 'button'; control.contentEditable = 'false'; }
  grip.className = 'sds-layout-move'; grip.textContent = '⠿ Images'; grip.setAttribute('aria-label', 'Move image group beside another group or paragraph');
  resize.className = 'sds-layout-resize'; resize.textContent = '↘'; resize.setAttribute('aria-label', 'Resize image group; use arrow keys to change its size');
  const draw = () => {
    const attrs = layoutAttributes(node.attrs), selected = dom.classList.contains('ProseMirror-selectednode');
    dom.className = `${attrs.class} sds-image-layout${selected ? ' ProseMirror-selectednode' : ''}`;
    dom.style.cssText = attrs.style;
    dom.dataset.newsImageLayout = attrs['data-news-image-layout'];
  };
  const select = () => { if (typeof getPos() === 'number') editor.commands.setNodeSelection(getPos()); };
  const parentLayout = () => {
    const pos = getPos(), parent = typeof pos === 'number' && editor.state.doc.resolve(pos).parent;
    return parent && parent.type.name === 'imageRow' ? parent : null;
  };
  dom.addEventListener('click', event => { if (event.target === dom || event.target === contentDOM || event.target === grip) select(); });
  grip.addEventListener('pointerdown', event => { if (event.button !== 0) return; event.preventDefault(); event.stopPropagation(); select(); cancelDrag?.(); cancelDrag = beginImageDrag(editor, getPos, event); });
  grip.addEventListener('keydown', event => { if (!event.key.startsWith('Arrow')) return; event.preventDefault(); event.stopPropagation(); if (moveImageWithKey(editor, getPos(), event.key)) editor.view.nodeDOM(editor.state.selection.from)?.querySelector(':scope > .sds-layout-move')?.focus(); });
  resize.addEventListener('keydown', event => {
    const keys = parentLayout()?.attrs.direction === 'column' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (!keys.includes(event.key)) return;
    event.preventDefault(); event.stopPropagation(); select();
    setLayoutWidth(editor, getPos(), share(node.attrs.widthPercent) + (event.key === keys[1] ? 5 : -5));
  });
  resize.addEventListener('pointerdown', event => {
    if (event.button !== 0 || typeof getPos() !== 'number') return;
    event.preventDefault(); event.stopPropagation(); cancelResize?.(); select();
    cancelResize = beginImageResize(dom, event, parentLayout(), node.attrs, next => setLayoutWidth(editor, getPos(), next), draw);
  });
  draw(); return { dom, contentDOM, update(next) { if (next.type !== node.type) return false; node = next; draw(); return true; },
    selectNode() { dom.classList.add('ProseMirror-selectednode'); }, deselectNode() { dom.classList.remove('ProseMirror-selectednode'); },
    stopEvent: event => event.target === grip || event.target === resize, ignoreMutation: record => record.type !== 'selection' && (record.target === dom || record.target === grip || record.target === resize), destroy() { cancelDrag?.(); cancelResize?.(); } };
}

export function locateDrop(editor, sourcePos, x, y) {
  const surface = editor.view.dom, bounds = surface.getBoundingClientRect(); if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  const own = editor.view.nodeDOM(sourcePos)?.getBoundingClientRect(); if (own && x >= own.left && x <= own.right && y >= own.top && y <= own.bottom) return null;
  const nodes = outline(editor.state.doc), source = nodes.find(item => item.pos === sourcePos);
  if (!source) return null;
  const images = nodes.filter(item => item.node.type.name === 'image' && !isWithin(item.path, source.path));
  const groups = source.node.type.name === 'imageRow' ? nodes.filter(item => item.node.type.name === 'imageRow' && !isWithin(item.path, source.path) && !isWithin(source.path, item.path)).reverse() : [];
  for (const item of [...groups, ...images]) {
    const rect = editor.view.nodeDOM(item.pos)?.getBoundingClientRect(); if (!rect?.width || !rect.height || x < rect.left - 8 || x > rect.right + 8 || y < rect.top - 6 || y > rect.bottom + 6) continue;
    const vertical = (y - rect.top) / Math.max(1, rect.height), horizontal = (x - rect.left) / Math.max(1, rect.width);
    const mode = vertical < .23 ? 'column-before' : vertical > .77 ? 'column-after' : horizontal < .5 ? 'row-before' : 'row-after';
    return { pos: item.pos, mode, rect, label: mode.startsWith('row-') ? 'Images side by side' : 'Images stacked vertically' };
  }
  const blocks = nodes.filter(item => item.node.isTextblock && item.node.type.name !== 'codeBlock');
  let closest, distance = Infinity;
  for (const item of blocks) {
    const rect = editor.view.nodeDOM(item.pos)?.getBoundingClientRect(); if (!rect) continue;
    const next = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0; if (next < distance) { distance = next; closest = { ...item, rect }; }
  }
  if (!closest) return null;
  const ratio = (x - bounds.left) / Math.max(1, bounds.width), { rect } = closest;
  const mode = ratio < .28 ? 'wrap-left' : ratio > .72 ? 'wrap-right' : y < rect.top + rect.height / 2 ? 'before' : 'after';
  return { pos: closest.pos, mode, rect, label: mode === 'wrap-left' ? 'Images left · text right' : mode === 'wrap-right' ? 'Images right · text left' : mode === 'before' ? 'Above paragraph' : 'Below paragraph' };
}
export function beginImageDrag(editor, getPos, event) {
  const source = getPos(); if (typeof source !== 'number') return () => {};
  const doc = editor.view.dom.ownerDocument, win = doc.defaultView, startX = event.clientX, startY = event.clientY;
  const original = editor.state.doc;
  let scrollSurface = editor.view.dom.parentElement;
  while (scrollSurface && scrollSurface !== doc.body && !(/auto|scroll/.test(win.getComputedStyle(scrollSurface).overflowY) && scrollSurface.scrollHeight > scrollSurface.clientHeight)) scrollSurface = scrollSurface.parentElement;
  if (!scrollSurface || scrollSurface === doc.body) scrollSurface = doc.scrollingElement;
  let active = false, target, stopped = false;
  const indicator = doc.createElement('div'); indicator.className = 'sds-image-drop-indicator'; indicator.setAttribute('aria-hidden', 'true');
  const hint = doc.createElement('div'); hint.className = 'sds-image-drop-hint'; hint.setAttribute('role', 'status');
  const move = e => {
    if (editor.state.doc !== original) { cleanup(); return; }
    if (!active && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
    if (!active) { active = true; doc.body.append(indicator, hint); doc.body.classList.add('sds-image-dragging'); }
    e.preventDefault(); target = locateDrop(editor, source, e.clientX, e.clientY);
    hint.textContent = target?.label || 'Drop inside the article'; hint.style.left = `${Math.min(e.clientX + 14, Math.max(0, win.innerWidth - 200))}px`; hint.style.top = `${Math.max(8, Math.min(e.clientY + 14, win.innerHeight - 40))}px`;
    indicator.hidden = !target;
    if (target) {
      const { rect, mode } = target, edge = mode.startsWith('row-');
      const left = edge ? mode === 'row-before' ? rect.left : rect.right : mode === 'wrap-right' ? rect.right - rect.width * .44 : rect.left;
      const top = edge || mode.startsWith('wrap-') ? rect.top : mode === 'after' || mode === 'column-after' ? rect.bottom : rect.top;
      Object.assign(indicator.style, { left: `${left}px`, top: `${top}px`, width: `${edge ? 4 : mode.startsWith('wrap-') ? rect.width * .44 : rect.width}px`, height: `${edge || mode.startsWith('wrap-') ? Math.max(24, rect.height) : 4}px` });
    }
    const viewport = scrollSurface && scrollSurface !== doc.scrollingElement ? scrollSurface.getBoundingClientRect() : { top: 0, bottom: win.innerHeight };
    if (scrollSurface && e.clientY > viewport.bottom - 50) scrollSurface.scrollTop += 12;
    else if (scrollSurface && e.clientY < viewport.top + 50) scrollSurface.scrollTop -= 12;
  };
  const cleanup = () => { if (stopped) return; stopped = true; doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', finish); doc.removeEventListener('pointercancel', cancel); doc.removeEventListener('keydown', key); win.removeEventListener('blur', cancel); indicator.remove(); hint.remove(); doc.body.classList.remove('sds-image-dragging'); };
  const finish = () => { cleanup(); if (active && target && editor.state.doc === original) dropImage(editor, source, target.pos, target.mode); };
  const cancel = () => cleanup();
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); cleanup(); } };
  doc.addEventListener('pointermove', move, { passive: false }); doc.addEventListener('pointerup', finish); doc.addEventListener('pointercancel', cancel); doc.addEventListener('keydown', key);
  win.addEventListener('blur', cancel);
  return cleanup;
}
