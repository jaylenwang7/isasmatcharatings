import { useLayoutEffect, useRef } from 'react';
import { EASE_PAPER, prefersReducedMotion, PUT_BACK } from '../lib/motion';
import { formatReviewed } from '../lib/places';
import { PenCross } from './PenMarks';
import './PhotoViewer.css';

// A closer look at a photo: the print is picked up off the page, and put back when it closes. Tap or
// double-tap to zoom, pinch or scroll for any amount in between, drag to look around, and swipe down to put
// it back. Photos are published at 1600px, so past MAX_ZOOM there's nothing more to see
const MAX_ZOOM = 2.5;
const TAP_ZOOM = 2.2;

export default function PhotoViewer({ place, visit, number, leaving, onClose }) {
  const dialogRef = useRef(null);
  const printRef = useRef(null);
  const windowRef = useRef(null);
  const imgRef = useRef(null);
  const printOnPage = () => document.querySelector(`.note:not(.note--leaving) [data-photo="${number}"]`);

  // Picked up from its place on the page
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const source = printOnPage();
    dialog.showModal();
    windowRef.current.focus({ preventScroll: true });
    if (source && !prefersReducedMotion()) {
      printRef.current.animate([{ transform: placeOver(printRef.current, source) }, { transform: 'none' }], { duration: 400, easing: EASE_PAPER });
    }
    source?.classList.add('is-lifted');
    return () => {
      source?.classList.remove('is-lifted');
      // Closing the dialog, rather than only removing it, returns focus to the photo on the page
      dialog.close();
    };
    // Once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // And put back
  useLayoutEffect(() => {
    if (!leaving) return;
    const print = printRef.current;
    const source = printOnPage();
    dialogRef.current.classList.add('viewer--leaving');
    if (prefersReducedMotion()) return;
    const from = getComputedStyle(print).transform;
    imgRef.current.style.transition = `transform ${PUT_BACK}ms ${EASE_PAPER}`;
    imgRef.current.style.transform = '';
    print.animate(source ? [{ transform: from }, { transform: placeOver(print, source) }] : [{ opacity: 1 }, { opacity: 0 }], {
      duration: PUT_BACK,
      easing: EASE_PAPER,
      fill: 'forwards',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  useZoom({ windowRef, imgRef, printRef, onClose });

  const ratio = (visit.imageWidth || 3) / (visit.imageHeight || 4);
  const when = formatReviewed(visit.visited || visit.reviewed);
  return (
    <dialog
      ref={dialogRef}
      className="viewer"
      aria-label={`Photo from ${place.name}`}
      onCancel={(event) => {
        // Escape goes through the route, like Back, so the print can be put back first
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === dialogRef.current && onClose()}
    >
      <figure className="viewer__print" ref={printRef} style={{ '--ratio': ratio }}>
        <div className="viewer__window" ref={windowRef} tabIndex={0} role="group" aria-label="Photo. Plus and minus zoom, arrow keys look around">
          <img
            ref={imgRef}
            src={visit.photo}
            alt={`From Isa’s visit to ${place.name}`}
            style={{ backgroundImage: `url("${visit.thumb}")` }}
            draggable="false"
          />
        </div>
        <figcaption>
          <span className="viewer__name">{place.shortName}</span>
          {when && <span>{when}</span>}
        </figcaption>
      </figure>
      <button type="button" className="viewer__close" onClick={onClose} aria-label="Put the photo back">
        <PenCross />
      </button>
    </dialog>
  );
}

// The transform that lays the large print exactly over the small one
function placeOver(print, source) {
  const small = source.getBoundingClientRect();
  const large = print.getBoundingClientRect();
  // Any transform on the print now is part of its box, so work from its layout size and resting center
  const centerX = window.innerWidth / 2;
  const centerY = print.offsetTop + print.offsetHeight / 2;
  const x = small.left + small.width / 2 - (print.offsetParent ? centerX : large.left + large.width / 2);
  const y = small.top + small.height / 2 - centerY;
  return `translate(${x}px, ${y}px) rotate(1deg) scale(${source.offsetWidth / print.offsetWidth})`;
}

function useZoom({ windowRef, imgRef, printRef, onClose }) {
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const box = windowRef.current;
    const img = imgRef.current;
    const print = printRef.current;
    const pointers = new Map();
    let view = { scale: 1, x: 0, y: 0 };
    let gesture = null;

    const show = (next, smooth) => {
      const scale = Math.min(Math.max(next.scale, 1), MAX_ZOOM);
      // The photo always fills its window
      const x = Math.min(0, Math.max(next.x, box.clientWidth * (1 - scale)));
      const y = Math.min(0, Math.max(next.y, box.clientHeight * (1 - scale)));
      view = { scale, x, y };
      img.style.transition = smooth && !prefersReducedMotion() ? `transform 280ms ${EASE_PAPER}` : 'none';
      img.style.transform = scale === 1 ? '' : `translate(${x}px, ${y}px) scale(${scale})`;
      box.classList.toggle('viewer__window--zoomed', scale > 1.01);
    };
    // Zoom so that the point under the finger or pointer stays under it
    const zoomAt = (point, scale, smooth) => {
      const target = Math.min(Math.max(scale, 1), MAX_ZOOM);
      const by = target / view.scale;
      show({ scale: target, x: point.x - (point.x - view.x) * by, y: point.y - (point.y - view.y) * by }, smooth);
    };
    const at = (event) => {
      const { left, top } = box.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const middle = () => {
      const [a, b] = [...pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
    };

    const onDown = (event) => {
      if (event.button !== 0) return;
      box.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, at(event));
      if (pointers.size === 1) gesture = { kind: 'tap', from: at(event), start: view, clientY: event.clientY, time: event.timeStamp };
      else if (pointers.size === 2) {
        print.style.transform = '';
        gesture = { kind: 'pinch', from: middle(), start: view };
      }
    };
    const onMove = (event) => {
      if (!pointers.has(event.pointerId) || !gesture) return;
      pointers.set(event.pointerId, at(event));
      if (gesture.kind === 'pinch') {
        if (pointers.size < 2) return;
        const now = middle();
        const { from, start } = gesture;
        const scale = Math.min(Math.max((start.scale * now.apart) / from.apart, 1), MAX_ZOOM);
        const by = scale / start.scale;
        return show({ scale, x: now.x - (from.x - start.x) * by, y: now.y - (from.y - start.y) * by });
      }
      const dy = event.clientY - gesture.clientY;
      const point = at(event);
      if (gesture.kind === 'tap') {
        if (Math.hypot(point.x - gesture.from.x, dy) < 6) return;
        // Zoomed in, a drag looks around. At its own size, a finger can pull the print down to put it back
        gesture.kind = view.scale > 1.01 ? 'pan' : event.pointerType === 'mouse' ? 'none' : 'pull';
      }
      if (gesture.kind === 'pan') show({ scale: view.scale, x: gesture.start.x + point.x - gesture.from.x, y: gesture.start.y + point.y - gesture.from.y });
      if (gesture.kind === 'pull') print.style.transform = `translateY(${dy > 0 ? dy : dy * 0.2}px) rotate(${dy * 0.01}deg)`;
    };
    const onUp = (event) => {
      if (!pointers.delete(event.pointerId) || !gesture) return;
      const { kind, clientY, time, from } = gesture;
      if (pointers.size) {
        // One finger of a pinch is still down: carry on looking around with it
        const [point] = pointers.values();
        gesture = { kind: 'pan', from: point, start: view, clientY: event.clientY };
        return;
      }
      gesture = null;
      if (event.type === 'pointercancel') print.style.transform = '';
      else if (kind === 'tap') zoomAt(from, view.scale > 1.01 ? 1 : TAP_ZOOM, true);
      else if (kind === 'pull') {
        const dy = event.clientY - clientY;
        if (dy > 110 || dy / (event.timeStamp - time) > 0.6) return close.current();
        const back = print.style.transform;
        print.style.transform = '';
        print.animate([{ transform: back }, { transform: 'none' }], { duration: 260, easing: EASE_PAPER });
      }
    };
    const onWheel = (event) => {
      event.preventDefault();
      // A trackpad pinch arrives as a wheel with ctrlKey, in smaller steps
      zoomAt(at(event), view.scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : 0.0022)));
    };
    const onKeyDown = (event) => {
      const center = { x: box.clientWidth / 2, y: box.clientHeight / 2 };
      const nudge = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[event.key];
      if (event.key === '+' || event.key === '=') zoomAt(center, view.scale * 1.5, true);
      else if (event.key === '-') zoomAt(center, view.scale / 1.5, true);
      else if (nudge && view.scale > 1) show({ scale: view.scale, x: view.x + nudge[0], y: view.y + nudge[1] }, true);
      else return;
      event.preventDefault();
    };

    const listeners = { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: onUp, keydown: onKeyDown };
    Object.entries(listeners).forEach(([type, listener]) => box.addEventListener(type, listener));
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      Object.entries(listeners).forEach(([type, listener]) => box.removeEventListener(type, listener));
      box.removeEventListener('wheel', onWheel);
    };
  }, [windowRef, imgRef, printRef]);
}
