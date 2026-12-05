export const share = value => Math.max(.001, Math.min(100, Number(value) || 100));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const snapDistance = 8;

// Match nearby rendered edges, so the snap feels the same at any editor width.
export function snapImageSize(value, siblings, { min = 0, max = Infinity, threshold = snapDistance } = {}) {
  const lower = Math.max(0, Number(min) || 0);
  const upper = Math.max(lower, Number.isFinite(Number(max)) ? Number(max) : Infinity);
  const bounded = clamp(Number.isFinite(Number(value)) ? Number(value) : lower, lower, upper);
  const distance = Math.max(0, Number(threshold) || 0);
  let result = bounded, nearest = Infinity;
  for (const sibling of siblings) {
    const candidate = Number(sibling);
    if (!Number.isFinite(candidate) || candidate < lower || candidate > upper) continue;
    const delta = Math.abs(candidate - bounded);
    if (delta <= distance && delta < nearest) { result = candidate; nearest = delta; }
  }
  return result;
}

export function resizeImageShares(weights, selectedIndex, nextPercent) {
  const shares = weights.map(share);
  if (!shares.length) return [];
  if (shares.length === 1) return [100];
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= shares.length) {
    const total = shares.reduce((sum, value) => sum + value, 0);
    return shares.map(value => value / total * 100);
  }
  const selected = clamp(Number(nextPercent) || 1, 1, Math.max(1, 101 - shares.length));
  const others = shares.reduce((sum, value, index) => sum + (index === selectedIndex ? 0 : value), 0);
  return shares.map((value, index) => index === selectedIndex ? selected : (100 - selected) * value / others);
}

export function snapImageShare(value, weights, selectedIndex, availablePixels, { heights, heightAxis = false } = {}) {
  const shares = weights.map(share);
  if (shares.length < 2 || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= shares.length) return value;
  const others = shares.reduce((sum, item, index) => sum + (index === selectedIndex ? 0 : item), 0);
  const track = Math.max(1, availablePixels);
  const own = heights?.[selectedIndex];
  const matchHeight = heightAxis && own?.scale > 0;
  const targets = [];
  shares.forEach((peer, index) => {
    if (index === selectedIndex) return;
    const proportion = peer / others;
    if (!matchHeight) targets.push(100 * proportion / (1 + proportion));
    const size = heights?.[index];
    if (!own?.scale || !size?.scale) return;
    // Both photos resize. Compare their heights after the remaining width is redistributed.
    const peerScale = size.scale * proportion;
    targets.push(100 * (peerScale + (size.offset - own.offset) / track) / (own.scale + peerScale));
  });
  return snapImageSize(value, targets, {
    min: 1, max: Math.max(1, 101 - shares.length),
    threshold: snapDistance * 100 / (track * (matchHeight ? own.scale : 1))
  });
}
