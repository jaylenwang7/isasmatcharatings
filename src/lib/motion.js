import { cloneElement, useEffect, useLayoutEffect, useRef, useState } from 'react';

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The same curves as --ease-out and --ease-paper in index.css, for movement worked out in JavaScript
export const EASE_OUT = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
export const EASE_PAPER = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
// How long a photo takes to go back on the page (PhotoViewer.js)
export const PUT_BACK = 260; // ms

// Keeps an element on the page for a moment after it's gone, so it can animate out. element needs a key,
// and gets leaving={true}, plus exitProps, on its way out. When one key replaces another, both show together
export function useExit(element, ms, exitProps) {
  const [{ shown, leaving }, setState] = useState({ shown: null, leaving: null });
  const latest = useRef(null);
  const current = element || null;
  // Decided while rendering, not in an effect, so the old element is never taken off and put back,
  // which would lose its scroll position and replay its entrance
  if ((current?.key ?? null) !== (shown?.key ?? null)) setState({ shown: current, leaving: latest.current });
  useLayoutEffect(() => {
    latest.current = current;
  });
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setState((state) => ({ ...state, leaving: null })), prefersReducedMotion() ? 0 : ms);
    return () => clearTimeout(timer);
  }, [leaving, ms]);
  return [leaving && leaving.key !== current?.key && cloneElement(leaving, { ...exitProps, leaving: true }), current];
}

// When a filter changes the list, tiles that stay glide to their new places and new ones fade in. ref is
// the board, and change is anything that's new when the list is
export function useGlide(ref, change) {
  const before = useRef(null);
  const last = useRef(change);
  // Rendering hasn't touched the page yet, so this is where everything was, mid-glide or not
  if (last.current !== change) {
    last.current = change;
    before.current = ref.current && !prefersReducedMotion() ? measure(ref.current) : null;
  }
  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    if (!from || !ref.current) return;
    glides(ref.current).forEach((animation) => animation.cancel());
    const to = measure(ref.current);
    const near = (box) => box.bottom > -200 && box.top < window.innerHeight + 200;
    const rowShift = new Map();
    to.forEach(({ element, box, row }, key) => {
      const old = from.get(key);
      const moved = old && { x: old.box.left - box.left, y: old.box.top - box.top };
      if (!row) return rowShift.set(element, moved?.y || 0) && moved && near(box) && slide(element, 0, moved.y);
      if (!near(box) && !(old && near(old.box))) return;
      // A tile already travels with its row, so it only covers the rest of the way itself
      const y = moved && moved.y - (rowShift.get(row) || 0);
      if (moved && Math.hypot(moved.x, moved.y) < window.innerHeight * 0.8) slide(element, moved.x, y);
      else element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out', id: 'glide' });
    });
  }, [ref, change]);
}

const slide = (element, x, y) => {
  if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
  element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 380, easing: EASE_OUT, id: 'glide' });
};
const glides = (board) => (board.getAnimations?.({ subtree: true }) || []).filter(({ id }) => id === 'glide');

// Rows come before their tiles, in page order
function measure(board) {
  const boxes = new Map();
  board.querySelectorAll('.tier').forEach((row) => {
    boxes.set(row.dataset.tier, { element: row, box: row.getBoundingClientRect() });
    row.querySelectorAll('.tile[data-slug]').forEach((tile) => {
      boxes.set(tile.dataset.slug, { element: tile, box: tile.getBoundingClientRect(), row });
    });
  });
  return boxes;
}
