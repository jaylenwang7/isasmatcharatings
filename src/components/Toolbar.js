import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { useExit } from '../lib/motion';
import { HOME_CITY } from '../lib/places';
import CityIndex, { hoverProps } from './CityIndex';
import { BridgeIcon, CloseIcon, SearchIcon } from './Icons';
import { PenFold, PenUnderline } from './PenMarks';
import './Toolbar.css';

// Only the most visited cities can be on the line, so there's no need to lay out the rest
const MOST_ON_LINE = 16;

// Search and the city filter. However many cities Isa gets to, the filter stays one line: the most visited
// that fit, and a button for all of them (CityIndex.js). The map lights up the city under the pointer
// (onHoverCity), and shows them all while the index is open (onBrowse)
export default function Toolbar({ places, cities, total, city, onCityChange, query, onQueryChange, onHoverCity, onBrowse }) {
  const [open, setOpen] = useState(false);
  const toolbarRef = useRef(null);
  const allRef = useRef(null);

  // A search lists only the cities it finds something in
  const found = query ? cities.filter(({ name, count }) => count || name === city) : cities;
  const { rowRef, line, shown } = useLine(found, city);

  // On phones the line scrolls sideways; a city picked on the map should scroll into view
  useEffect(() => {
    const row = rowRef.current;
    const button = row?.querySelector('.city[aria-pressed="true"]');
    if (!row || !button || row.scrollWidth <= row.clientWidth) return;
    const rowBox = row.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    if (box.left < rowBox.left || box.right > rowBox.right - 24) {
      row.scrollBy({ left: box.left - rowBox.left - 16, behavior: 'smooth' });
    }
  }, [city, rowRef]);

  const browse = (next) => {
    setOpen(next);
    onBrowse(next);
    onHoverCity(null);
  };
  const close = (refocus) => {
    browse(false);
    if (refocus) allRef.current?.focus({ preventScroll: true });
  };
  const pick = (name) => {
    onCityChange(name);
    close(true);
  };
  const [leavingIndex, index] = useExit(
    open && <CityIndex
        key="index"
        places={places}
        cities={cities}
        city={city}
        within={toolbarRef}
        onPick={pick}
        onHoverCity={onHoverCity}
        onClose={close}
      />,
    160
  );

  return (
    <div className="toolbar" ref={toolbarRef}>
      <label className={`search${query ? ' search--filled' : ''}`}>
        <SearchIcon size={17} />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search reviews"
          aria-label="Search reviews"
          enterKeyHint="search"
        />
        {query && (
          <button type="button" className="search__clear" onClick={() => onQueryChange('')} aria-label="Clear search">
            <CloseIcon size={15} />
          </button>
        )}
      </label>
      {cities.length > 1 && (
        <>
          <div className="cities" role="group" aria-label="Filter by city" ref={rowRef}>
            <CityButton label="Everywhere" count={total} pressed={!city} onClick={() => onCityChange(null)} />
            {line.map(({ name, count }, i) => (
              <CityButton
                key={name}
                label={name}
                count={count}
                icon={name === HOME_CITY && <BridgeIcon size={17} />}
                pressed={city === name}
                past={i >= shown}
                onHover={(on) => onHoverCity(on ? name : null)}
                onClick={() => onCityChange(city === name ? null : name)}
              />
            ))}
          </div>
          <button
            type="button"
            className="city city--all"
            aria-expanded={open}
            aria-controls="city-index"
            onClick={() => browse(!open)}
            ref={allRef}
          >
            All {cities.length} cities
            <PenFold className="city__fold" />
          </button>
          {leavingIndex}
          {index}
        </>
      )}
    </div>
  );
}

// The cities to put on the line, and how many of them fit. The picked one is always among them, right after
// Everywhere if it wouldn't have fit in its own place
function useLine(cities, city) {
  const rowRef = useRef(null);
  const [{ room, widths }, setSizes] = useState({ room: Infinity, widths: {} });
  const names = cities.map(({ name, count }) => `${name}${count}`).join();
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const [everywhere, ...buttons] = [...row.children];
      setSizes((sizes) => ({
        room: row.clientWidth - everywhere.offsetWidth,
        widths: { ...sizes.widths, ...Object.fromEntries(buttons.map((button) => [button.dataset.city, button.offsetWidth])) },
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    // The buttons are narrower or wider once the site's font arrives
    document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [names, city]);

  const fitting = (list) => {
    let left = room;
    const over = list.findIndex(({ name }) => (left -= widths[name] ?? 0) < 0);
    return over < 0 ? list.length : over;
  };
  const inOrder = cities.slice(0, MOST_ON_LINE);
  const at = cities.findIndex(({ name }) => name === city);
  const line = at >= fitting(inOrder) ? [cities[at], ...inOrder.filter(({ name }) => name !== city)] : inOrder;
  return { rowRef, line, shown: fitting(line) };
}

function CityButton({ label, count, icon, pressed, past, onClick, onHover }) {
  return (
    <button
      type="button"
      className={`city${count ? '' : ' city--none'}${past ? ' city--past' : ''}`}
      data-city={label}
      aria-pressed={pressed}
      onClick={onClick}
      {...(onHover && hoverProps(onHover))}
    >
      {icon}
      {label}
      <span className="city__count">{count}</span>
      {pressed && <PenUnderline className="city__mark" />}
    </button>
  );
}
