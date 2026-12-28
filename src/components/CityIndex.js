import { useEffect, useMemo, useRef } from 'react';
import { prefersReducedMotion } from '../lib/motion';
import { HOME_CITY } from '../lib/places';
import { TIER_RANK } from '../tiers';
import { BridgeIcon } from './Icons';
import { PenUnderline } from './PenMarks';
import './CityIndex.css';

// Pointing at a city lights it up on the map, and so does reaching it with the keyboard. Mouse only: on touch
// screens a tap would leave it lit
export const hoverProps = (onHover) => ({
  onPointerEnter: (event) => event.pointerType === 'mouse' && onHover(true),
  onPointerLeave: (event) => event.pointerType === 'mouse' && onHover(false),
  onFocus: (event) => event.target.matches(':focus-visible') && onHover(true),
  onBlur: () => onHover(false),
});

// Every city, most visited first, with its reviews as beads in their tier colors, so it also shows where the
// good matcha is
export default function CityIndex({ places, cities, city, within, onPick, onHoverCity, onClose, leaving }) {
  const listRef = useRef(null);
  const tiers = useMemo(() => {
    const byCity = {};
    places.forEach((place) => (byCity[place.city] = byCity[place.city] || []).push(place.tier));
    Object.values(byCity).forEach((list) => list.sort((a, b) => TIER_RANK[a] - TIER_RANK[b]));
    return byCity;
  }, [places]);

  useEffect(() => {
    const list = listRef.current;
    (list.querySelector('[aria-pressed="true"]') || list.querySelector('button')).focus({ preventScroll: true });
    // Opened from partway down the screen, the end of it can be out of view
    const over = list.parentElement.getBoundingClientRect().bottom + 12 - window.innerHeight;
    const room = within.current.getBoundingClientRect().top;
    if (over > 0 && room > 0) window.scrollBy({ top: Math.min(over, room), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [within]);

  useEffect(() => {
    if (leaving) return;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose(true);
    };
    // The toolbar holds the button that opened this, which closes it too
    const onPointerDown = (event) => !within.current?.contains(event.target) && onClose(false);
    const onFocusIn = (event) => !within.current?.contains(event.target) && onClose(false);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, [onClose, within, leaving]);

  return (
    <div className={`city-index${leaving ? ' city-index--leaving' : ''}`} id="city-index" role="group" aria-label="All cities">
      <ul ref={listRef} style={{ '--rows': Math.ceil(cities.length / 3) }}>
        {cities.map(({ name, reviews }) => (
          <li key={name}>
            <button type="button" aria-pressed={name === city} onClick={() => onPick(name === city ? null : name)} {...hoverProps((on) => onHoverCity(on ? name : null))}>
              <span className="city-index__name">
                {name === HOME_CITY && <BridgeIcon size={17} />}
                <span>
                  {name}
                  {name === city && <PenUnderline />}
                </span>
              </span>
              <span className="city-index__beads" aria-hidden="true">
                {(tiers[name] || []).map((tier, i) => (
                  <i key={i} data-tier={tier} />
                ))}
              </span>
              <span className="city-index__count">{reviews}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
