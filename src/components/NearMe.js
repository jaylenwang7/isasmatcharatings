import { useEffect, useMemo, useState } from 'react';
import { Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import { goToBounds } from '../lib/mapMotion';
import { formatDistance, nearestPlaces } from '../lib/places';
import { GradeBead } from './Grade';
import { PenCross } from './PenMarks';
import './NearMe.css';

// "Which of these is close to me?" The button in the map's corner asks the browser where the visitor is,
// and a slip of paper lists the nearest few reviews. The location stays in this page's memory: nothing
// saves it or sends it anywhere, though the map does load OpenStreetMap's tiles for the area
const SHOWN = 3;
// Farther than this, "closest to you" would be a stretch
const FAR = 80; // km

export function useNearMe(places) {
  const [state, setState] = useState({ status: 'off' });
  const near = useMemo(() => (state.here ? nearestPlaces(state.here, places, SHOWN) : []), [state.here, places]);
  const stop = () => setState({ status: 'off' });
  const locate = () => {
    if (!navigator.geolocation) return setState({ status: 'unavailable' });
    setState({ status: 'asking' });
    // An answer that comes after the visitor has given up on it is ignored
    const answer = (next) => setState((now) => (now.status === 'asking' ? next : now));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => answer({ status: 'here', here: { lat: coords.latitude, lng: coords.longitude } }),
      (error) => answer({ status: error.code === error.PERMISSION_DENIED ? 'blocked' : 'unavailable' }),
      // A café is a few blocks away, so a quick rough answer beats a slow exact one
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 }
    );
  };
  return { ...state, near, locate, stop };
}

const youIcon = L.divIcon({ className: 'map-marker', iconSize: null, html: '<span class="you"></span>' });

// The visitor's dot, with the map moved to show it and the nearest reviews
export function You({ here, near, hold }) {
  const map = useMap();
  const key = near.map(({ place }) => place.slug).join(',');
  useEffect(() => {
    if (!near.length || hold) return;
    const bounds = L.latLngBounds([here, ...near.map(({ place }) => [place.lat, place.lng])]);
    // Clear of the slip along the bottom
    goToBounds(map, bounds, { padding: [60, 72], maxZoom: 15.5, below: document.querySelector('.near')?.offsetHeight || 150 });
    // Again only when the answer changes, not whenever a review closes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, here, key]);
  return <Marker position={here} icon={youIcon} interactive={false} keyboard={false} zIndexOffset={800} />;
}

const MESSAGES = {
  asking: 'Finding where you are…',
  blocked: 'Your browser is keeping your location from this site. You can allow it in the site settings, then try again.',
  unavailable: 'Your location isn’t available right now. Try again in a moment.',
};

export function NearSlip({ status, near, hidden, onOpen, onHover, onClose }) {
  if (status === 'off') return null;
  const far = near.length > 0 && near[0].km > FAR;
  return (
    <section className={`near${hidden ? ' near--hidden' : ''}`} aria-label="Closest to you" aria-live="polite">
      <button type="button" className="near__close" onClick={onClose} aria-label="Stop showing what’s near me">
        <PenCross />
      </button>
      {MESSAGES[status] || !near.length ? (
        <p className="near__message">{MESSAGES[status] || 'None of the reviews showing are on the map.'}</p>
      ) : (
        <>
          <h2 className="near__title">{far ? 'Nothing nearby yet. The closest:' : 'Closest to you'}</h2>
          <ol>
            {near.map(({ place, km }) => (
              <li key={place.slug}>
                <button
                  type="button"
                  onClick={() => onOpen(place)}
                  onPointerEnter={(event) => event.pointerType === 'mouse' && onHover(place.slug)}
                  onPointerLeave={() => onHover(null)}
                >
                  <span className="near__grade">
                    <GradeBead grade={place.grade} />
                  </span>
                  <span className="near__name">{place.shortName}</span>
                  <span className="near__distance">{formatDistance(km)}</span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
