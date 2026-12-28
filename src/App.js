import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { countCities, hasPin, HOME_CITY, loadPlaces, matchesQuery, newestPlace, placesInPage } from './lib/places';
import { linkPlaces } from './lib/links';
import useHashRoute, { formatHash } from './lib/useHashRoute';
import useMediaQuery from './lib/useMediaQuery';
import Masthead from './components/Masthead';
import Toolbar from './components/Toolbar';
import TierBoard, { TierBoardSkeleton } from './components/TierBoard';
import PlaceNote from './components/PlaceNote';
import ViewSwitch from './components/ViewSwitch';
import Colophon from './components/Colophon';
import './App.css';

// If the map's code doesn't arrive, the list should still work without it
const loadMap = () => import('./components/MatchaMap').catch(() => ({ default: MapMissing }));
const MapMissing = () => <p className="page__map-missing">The map didn’t load. Reload the page to try again.</p>;
const SITE_TITLE = document.title;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const MatchaMap = lazy(loadMap);

// How much of the map each kind of note covers, so the map can keep the pin above it
const NOTE_COVER = { panel: 0.64, 'sheet-half': 0.56, sheet: 0 };

export default function App() {
  // The page arrives with a short version of the list in it, which shows until the full reviews load
  const [places, setPlaces] = useState(placesInPage);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [city, setCity] = useState(null);
  const [query, setQuery] = useState('');
  const [tiers, setTiers] = useState([]);
  // The review under the mouse in the list, which the map lights up
  const [hoveredSlug, setHoveredSlug] = useState(null);
  const { route, navigate, goBack } = useHashRoute();
  const isWide = useMediaQuery('(min-width: 960px)');

  useEffect(() => {
    loadPlaces().then((full) => {
      setPlaces(full);
      setLoaded(true);
    }, setLoadError);
  }, []);

  // Fetch the map's code once the list is showing, so the map is ready when it's wanted
  useEffect(() => {
    if (places) (window.requestIdleCallback || setTimeout)(() => loadMap());
  }, [places]);

  const links = useMemo(() => linkPlaces((loaded && places) || []), [places, loaded]);
  // The filter's cities keep their order while a search changes their counts
  const matches = useMemo(() => (places || []).filter((place) => matchesQuery(place, query)), [places, query]);
  const cities = useMemo(() => {
    const counts = new Map(countCities(matches).map(({ name, count }) => [name, count]));
    return countCities(places || []).map(({ name, count }) => ({ name, reviews: count, count: counts.get(name) || 0 }));
  }, [places, matches]);
  const visible = useMemo(() => matches.filter((place) => !city || place.city === city), [matches, city]);
  // Picking tiers is only for the map, since the list is already sorted by tier. A picked tier with no
  // pins in the chosen city is ignored until there's something of it to show
  const pickedTiers = useMemo(
    () => tiers.filter((tier) => visible.some((place) => place.tier === tier && hasPin(place))),
    [tiers, visible]
  );
  const { mapIds, mapCounts } = useMemo(() => {
    const inTiers = (place) => !pickedTiers.length || pickedTiers.includes(place.tier);
    return {
      mapIds: new Set(visible.filter(inTiers).map((place) => place.slug)),
      // Like the filter's counts, the numbers beside city names follow the search, but not the city
      mapCounts: new Map(countCities(matches.filter(inTiers).filter(hasPin)).map(({ name, count }) => [name, count])),
    };
  }, [visible, matches, pickedTiers]);
  const selected = (loaded && places.find((place) => place.slug === route.slug)) || null;
  // With nothing filtered, the map opens on the home city rather than the whole world
  // (the map only uses this for its first view)
  const homePlaces = useMemo(
    () => (!city && !query && !pickedTiers.length ? visible.filter((place) => place.city === HOME_CITY) : null),
    [visible, city, query, pickedTiers]
  );

  // Previous and next follow the board's order, among the reviews showing. A review the filters
  // leave out still has neighbors, so its note keeps its shape and steps into what's showing
  const { prev, next } = useMemo(() => {
    if (!selected) return {};
    const at = places.indexOf(selected);
    return {
      prev: visible.filter((place) => places.indexOf(place) < at).pop(),
      next: visible.find((place) => places.indexOf(place) > at),
    };
  }, [places, visible, selected]);

  const noteVariant = isWide ? 'panel' : route.view === 'map' ? 'sheet-half' : 'sheet';
  const mapShowing = isWide || route.view === 'map';
  // Keep the map mounted once it has been shown, so switching back is instant
  const [mapMounted, setMapMounted] = useState(mapShowing);
  useEffect(() => {
    if (mapShowing) setMapMounted(true);
  }, [mapShowing]);

  const hrefFor = useCallback((place) => formatHash({ view: route.view, slug: place.slug }), [route.view]);
  const open = useCallback(
    // Switching between reviews replaces the history entry, so Back closes the note
    (place) => navigate({ view: route.view, slug: place.slug }, { replace: !!route.slug }),
    [navigate, route.view, route.slug]
  );
  const close = useCallback(() => goBack({ view: route.view, slug: null }), [goBack, route.view]);

  // The list keeps its scroll position on phones while the map is showing
  const listScroll = useRef(0);
  const changeView = (view) => {
    if (view === route.view) return;
    if (route.view === 'list') listScroll.current = window.scrollY;
    navigate({ view, slug: route.slug }, { replace: true });
  };
  // Picking a tier shows where it is, so it closes an open review, whose note covers the map. On
  // phones the map is its own view: a tier in the list opens it, and Back returns to the list
  const toggleTier = (tier) => {
    const adding = !pickedTiers.includes(tier);
    setTiers(adding ? [...pickedTiers, tier] : pickedTiers.filter((each) => each !== tier));
    if (adding && selected) close();
  };
  const pickTierInList = (tier) => {
    if (isWide) return toggleTier(tier);
    setTiers([tier]);
    listScroll.current = window.scrollY;
    navigate({ view: 'map', slug: null });
  };
  useLayoutEffect(() => {
    if (isWide) return;
    window.scrollTo(0, route.view === 'map' ? 0 : listScroll.current);
  }, [route.view, isWide]);

  // The list follows the map: a review opened from the map scrolls its photo into view, and a new
  // city filter brings the top of the list back into view. Both skip a list that isn't showing
  const boardRef = useRef(null);
  const placedList = useRef(false);
  useEffect(() => {
    if (!places) return;
    // A shared link opens with the list already at its tile, without a long scroll
    const first = !placedList.current;
    placedList.current = true;
    const tile = boardRef.current?.querySelector('.tile[aria-current]');
    if (!tile?.offsetParent) return;
    const box = tile.getBoundingClientRect();
    if (box.top >= 0 && box.bottom <= window.innerHeight) return;
    tile.scrollIntoView({ block: 'center', behavior: first || prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [route.slug, places]);
  const firstCity = useRef(true);
  useEffect(() => {
    if (firstCity.current) {
      firstCity.current = false;
      return;
    }
    const board = boardRef.current;
    if (!board?.offsetParent) return;
    // On phones the toolbar sticks to the top, so stop just below it
    const stuck = isWide ? 0 : document.querySelector('.toolbar')?.offsetHeight || 0;
    const target = board.getBoundingClientRect().top + window.scrollY - stuck - 12;
    if (window.scrollY > target) window.scrollTo({ top: target, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    // Only for a new city, not for a resize
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city]);

  // The phone sheet covers the page, so the page shouldn't scroll or take focus behind it
  const pageRef = useRef(null);
  const sheetOpen = !!selected && noteVariant === 'sheet';
  useEffect(() => {
    if (!sheetOpen) return;
    const page = pageRef.current;
    page.inert = true;
    document.body.style.overflow = 'hidden';
    return () => {
      page.inert = false;
      document.body.style.overflow = '';
    };
  }, [sheetOpen]);

  // The open review names its browser tab, bookmark, and history entry
  useEffect(() => {
    document.title = selected ? `${selected.name}, ${SITE_TITLE}` : SITE_TITLE;
  }, [selected]);

  // Closing a review puts focus back on its photo in the list, where a keyboard user left off
  const lastSlug = useRef(null);
  useEffect(() => {
    if (lastSlug.current && !route.slug) {
      const tile = [...boardRef.current.querySelectorAll('.tile')].find((each) => each.dataset.slug === lastSlug.current);
      if (tile?.offsetParent) tile.focus({ preventScroll: true });
    }
    lastSlug.current = route.slug;
  }, [route.slug]);

  const note = selected && (
    <PlaceNote
      key={selected.slug}
      place={selected}
      links={links.get(selected.slug)}
      hrefFor={hrefFor}
      variant={noteVariant}
      prev={prev}
      next={next}
      onNavigate={open}
      onClose={close}
      onShowOnMap={noteVariant === 'sheet' && hasPin(selected) ? () => navigate({ view: 'map', slug: selected.slug }, { replace: true }) : null}
    />
  );

  return (
    <>
      <div className={`page page--${route.view}`} ref={pageRef}>
        <div className="page__masthead">
          <Masthead places={places} hrefFor={hrefFor} onOpen={open} />
        </div>
        <Toolbar
          cities={cities}
          total={matches.length}
          city={city}
          onCityChange={setCity}
          query={query}
          onQueryChange={setQuery}
        />

        <main className="page__board" ref={boardRef}>
          {/* The list that came with the page still shows, but its reviews can't open */}
          {loadError && (
            // Search engines can't load the reviews (robots.txt on jaylenwang.com keeps them out of data/), so
            // they always get this message; data-nosnippet keeps it out of their results
            <div className="message" data-nosnippet="">
              <p>The reviews didn’t load ({loadError.message}). Check your connection, then reload the page.</p>
              <button type="button" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          )}
          {!places ? (
            !loadError && <TierBoardSkeleton />
          ) : visible.length ? (
            <TierBoard
              places={visible}
              selectedSlug={route.slug}
              hrefFor={hrefFor}
              onOpen={open}
              showCity={!city}
              hideEmpty={!!query || !!city}
              onHoverPlace={setHoveredSlug}
              pickedTiers={pickedTiers}
              onPickTier={pickTierInList}
              mapShowing={isWide}
            />
          ) : (
            <div className="message">
              <p>
                No reviews match “{query}”{city && ` in ${city}`}.
              </p>
              <div className="message__actions">
                {city && (
                  <button type="button" onClick={() => setCity(null)}>
                    Search everywhere
                  </button>
                )}
                <button type="button" className={city ? 'message__secondary' : ''} onClick={() => setQuery('')}>
                  Clear search
                </button>
              </div>
            </div>
          )}
          {places && <Colophon newest={loaded ? newestPlace(places) : null} />}
        </main>

        <aside className="page__panel" aria-label="Map">
          <div className="page__map">
            {mapMounted && loaded && (
              <Suspense fallback={null}>
                <MatchaMap
                  places={places}
                  visibleIds={mapIds}
                  cityCounts={mapCounts}
                  listed={visible}
                  tiers={pickedTiers}
                  onToggleTier={toggleTier}
                  homePlaces={homePlaces}
                  selected={selected}
                  active={mapShowing}
                  coverFraction={selected ? NOTE_COVER[noteVariant] : 0}
                  city={city}
                  onCityChange={setCity}
                  onShowAll={() => {
                    setCity(null);
                    setTiers([]);
                  }}
                  litSlug={hoveredSlug}
                  onSelect={open}
                  onBackgroundClick={() => selected && close()}
                />
              </Suspense>
            )}
            {noteVariant === 'panel' && note}
          </div>
        </aside>
      </div>

      {noteVariant !== 'panel' && note}
      {noteVariant === 'sheet' && selected && <div className="sheet-backdrop" onClick={close} />}
      {!selected && <ViewSwitch view={route.view} onChange={changeView} />}
    </>
  );
}
