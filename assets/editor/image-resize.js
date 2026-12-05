export const share = value => Math.max(.001, Math.min(100, Number(value) || 100));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Match nearby rendered edges, so the snap feels the same at any editor width.
export function snapImageSize(value, siblings, { min = 0, max = Infinity, threshold = 8 } = {}) {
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

export function snapImageShare(value, weights, selectedIndex, availablePixels, thresholdPixels = 8) {
  const shares = weights.map(share);
  if (shares.length < 2 || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= shares.length) return value;
  const others = shares.reduce((sum, item, index) => sum + (index === selectedIndex ? 0 : item), 0);
  // Peers also resize. Solve s = (100 - s) * peer / sum(peers), rather
  // than snapping to the peer's size before the resize started.
  const targets = shares.filter((_, index) => index !== selectedIndex).map(peer => 100 * peer / (others + peer));
  return snapImageSize(value, targets, {
    min: 1, max: Math.max(1, 101 - shares.length),
    threshold: Math.max(0, Number(thresholdPixels) || 0) / Math.max(1, Number(availablePixels) || 1) * 100
  });
}
