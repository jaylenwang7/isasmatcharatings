import L from 'leaflet';
import { prefersReducedMotion } from './motion';

// How the map moves. Leaflet's own flights follow an arc, rising and falling even between two views that are
// nearly the same, and its scroll zoom goes in steps and drops scrolling that comes in while a step animates.
// Here nearby moves take the straight way, far ones dissolve, and scrolling zooms continuously.
//
// These use the same internal calls as Leaflet's flyTo (_moveStart, _move, _moveEnd), and keep the frame in
// _flyToFrame, so that dragging or pressing a key stops them as it would a flight

const FAR = 5; // zoom levels, or as many up and back down
const DISSOLVE = 170; // ms, as in MatchaMap.css
let trip = 0;

// Every programmed move goes through here. It heads for where the map will be allowed to rest: aimed past the
// edge of the world or between zoom steps, it would drift there and then be pulled back
export function goTo(map, target, targetZoom, ms = 520) {
  const zoom = map._limitZoom(targetZoom);
  const center = map._limitCenter(L.latLng(target), zoom, map.options.maxBounds);
  trip += 1;
  const container = map.getContainer();
  container.classList.remove('map--away');
  map._stop();
  if (prefersReducedMotion()) return map.setView(center, zoom, { animate: false });
  const from = map.getZoom();
  const both = map.getBoundsZoom(L.latLngBounds([map.getCenter(), center]));
  if (Math.max(from, zoom) - Math.min(from, zoom, both) <= FAR) return glide(map, center, zoom, ms);

  // A long way off, say Pittsburgh to Tokyo, a flight outruns its tiles and passes over a blank, so the map
  // dissolves to the new place once that's loaded
  const thisTrip = trip;
  const stillGoing = () => trip === thisTrip && container.isConnected;
  container.classList.add('map--away');
  setTimeout(() => {
    if (!stillGoing()) return;
    map.setView(center, zoom, { animate: false });
    const arrive = () => stillGoing() && container.classList.remove('map--away');
    let tiles;
    map.eachLayer((layer) => {
      if (layer instanceof L.TileLayer) tiles = layer;
    });
    if (!tiles?.isLoading()) return arrive();
    tiles.once('load', arrive);
    // A slow connection shouldn't keep the pins waiting
    setTimeout(arrive, 700);
  }, DISSOLVE);
}

// The view that fits some bounds, with room at the edges: [x, y] on every side, and any extra at the bottom
export function viewOf(map, bounds, { padding: [x, y], maxZoom, below = 0 }) {
  const zoom = map._limitZoom(Math.min(maxZoom, map.getBoundsZoom(bounds, false, L.point(2 * x, 2 * y + below))));
  const middle = map.project(bounds.getSouthWest(), zoom).add(map.project(bounds.getNorthEast(), zoom)).divideBy(2);
  return { zoom, center: map.unproject(middle.add([0, below / 2]), zoom) };
}

export function goToBounds(map, bounds, options) {
  const { center, zoom } = viewOf(map, bounds, options);
  goTo(map, center, zoom);
}

// Straight from one view to another: one point of the map holds still, and everything else moves directly
// toward or away from it
function glide(map, center, zoom, ms) {
  const from = map.getZoom();
  // In pixels at zoom 0, where both views share one plane
  const start = map.project(map.getCenter(), 0);
  const end = map.project(center, 0);
  const [startSize, endSize] = [2 ** -from, 2 ** -zoom];
  if (Math.abs(zoom - from) < 0.01) {
    // Leaflet moves its markers only when the zoom changes, so a sideways move is its own pan
    const by = map.latLngToContainerPoint(center).subtract(map.getSize().divideBy(2)).round();
    if (by.x || by.y) map.panBy(by, { animate: true, duration: ms / 1000, easeLinearity: 0.2 });
    return;
  }
  const began = performance.now();
  map._moveStart(true, false);
  const step = () => {
    const t = Math.min((performance.now() - began) / ms, 1);
    // Quick off the mark, gentle to stop
    const eased = 1 - (1 - t) ** 3.2;
    const now = from + (zoom - from) * eased;
    const along = (2 ** -now - startSize) / (endSize - startSize);
    if (t === 1) return map._move(center, zoom)._moveEnd(true);
    map._move(map.unproject(start.add(end.subtract(start).multiplyBy(along)), 0), now, { flyTo: true });
    map._flyToFrame = requestAnimationFrame(step);
  };
  step();
}

// Scrolling zooms around the pointer, following the fingers or the wheel instead of moving in steps
const PER_PIXEL = 0.0062; // zoom levels: a mouse notch is a bit over half a level
const PER_PINCH = 0.02; // a trackpad pinch arrives as a wheel with ctrlKey, in much smaller amounts
const CATCH_UP = 0.075; // seconds: how far the map trails the scrolling
export const SmoothWheelZoom = L.Handler.extend({
  addHooks() {
    this._onWheel = this._onWheel.bind(this);
    this._map.getContainer().addEventListener('wheel', this._onWheel, { passive: false });
  },
  removeHooks() {
    this._map.getContainer().removeEventListener('wheel', this._onWheel);
  },
  _onWheel(event) {
    event.preventDefault();
    const map = this._map;
    const pixels = event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 60 : 1);
    const change = -Math.max(-160, Math.min(160, pixels)) * (event.ctrlKey ? PER_PINCH : PER_PIXEL);
    const at = map.mouseEventToContainerPoint(event);
    const moving = this._frame && this._frame === map._flyToFrame;
    // What's under the pointer stays there. It's looked up once, not on every frame, where rounding to whole
    // pixels would add up and let the map creep
    if (!moving || !at.equals(this._at)) {
      this._at = at;
      this._under = map.containerPointToLatLng(at);
    }
    this._goal = clampZoom(map, (moving ? this._goal : map.getZoom()) + change);
    if (moving) return;
    if (prefersReducedMotion()) return map.setZoomAround(this._at, this._goal, { animate: false });
    trip += 1;
    map._stop();
    map.getContainer().classList.remove('map--away');
    map._moveStart(true, false);
    this._last = performance.now();
    this._follow();
  },
  _follow() {
    const map = this._map;
    const now = performance.now();
    const zoom = map.getZoom();
    const left = this._goal - zoom;
    const arrived = Math.abs(left) < 0.004;
    const next = arrived ? this._goal : zoom + left * (1 - Math.exp(-(now - this._last) / 1000 / CATCH_UP));
    this._last = now;
    const half = map.getSize().divideBy(2);
    const center = map.unproject(map.project(this._under, next).subtract(this._at.subtract(half)), next);
    map._move(map._limitCenter(center, next, map.options.maxBounds), next, arrived ? undefined : { flyTo: true });
    if (arrived) {
      this._frame = null;
      map._moveEnd(true);
      return;
    }
    this._frame = requestAnimationFrame(() => this._follow());
    map._flyToFrame = this._frame;
  },
});
const clampZoom = (map, zoom) => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
