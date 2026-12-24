type Rect = { left: number; top: number; bottom: number; width: number };
type Viewport = { left: number; top: number; width: number; height: number; bottomLimit?: number };
const edge = 12, gap = 6;
export function selectMenuWidth(anchorWidth: number, viewportWidth: number) {
  return Math.min(Math.max(anchorWidth, 180), Math.max(1, viewportWidth - edge * 2));
}

/** Viewport coordinates; scroll upward once on opening to make room below the field. */
export function selectMenuPosition(anchor: Rect, viewport: Viewport, contentHeight: number, scrollRemaining = 0) {
  const safeTop = viewport.top + edge;
  const safeBottom = Math.max(safeTop, Math.min(viewport.top + viewport.height - edge, viewport.bottomLimit ?? Infinity));
  const desired = Math.min(300, Math.max(1, contentHeight));
  const below = Math.max(0, safeBottom - anchor.bottom - gap);
  const scrollBy = Math.max(0, Math.min(desired - below, scrollRemaining, anchor.top - safeTop));
  const top = anchor.top - scrollBy, bottom = anchor.bottom - scrollBy;
  const roomBelow = Math.max(0, safeBottom - bottom - gap), roomAbove = Math.max(0, top - safeTop - gap);
  // A short scrolling list below is preferable to unexpectedly opening above.
  const above = roomBelow < Math.min(desired, 88) && roomAbove > roomBelow;
  const maxHeight = Math.min(desired, above ? roomAbove : roomBelow);
  const width = selectMenuWidth(anchor.width, viewport.width);
  return {
    left: Math.max(viewport.left + edge, Math.min(anchor.left, viewport.left + viewport.width - edge - width)),
    top: above ? top - gap - maxHeight : bottom + gap,
    width, maxHeight, scrollBy, above,
    visible: bottom > safeTop && top < safeBottom && maxHeight > 0,
  };
}
