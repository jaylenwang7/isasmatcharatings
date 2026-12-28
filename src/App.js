import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { countCities, findPlace, hasPin, HOME_CITY, loadPlaces, matchesQuery, newestPlace, placesInPage } from './lib/places';
import { linkPlaces } from './lib/links';
import { prefersReducedMotion, PUT_BACK, useExit } from './lib/motion';
import useHashRoute, { formatHash } from './lib/useHashRoute';
import useMediaQuery from './lib/useMediaQuery';
import { whiskedYears } from './lib/whisked';
import Masthead from './components/Masthead';
import Toolbar from './components/Toolbar';
import TierBoard, { TierBoardSkeleton } from './components/TierBoard';
import PlaceNote from './components/PlaceNote';
import { Backdrop } from './components/Backdrop';
import ViewSwitch from './components/ViewSwitch';
import Colophon from './components/Colophon';
import './App.css';

// If the map's code doesn't arrive, the list should still work without it
const loadMap = () => import('./components/MatchaMap').catch(() => ({ default: MapMissing }));
const MapMissing = () => <p className="page__map-missing">The map didn’t load. Reload the page to try again.</p>;
const SITE_TITLE = document.title;
const MatchaMap = lazy(loadMap);
const loadWhisked = () => import('./components/Whisked');
const Whisked = lazy(loadWhisked);
const loadPhotoViewer = () => import('./components/PhotoViewer');
const PhotoViewer = lazy(loadPhotoViewer);

// How much of the map each kind of note covers, so the map can keep the pin above it
const NOTE_COVER = { panel: 0.64, 'sheet-half': 0.56, sheet: 0 };
const FOLDED_COVER = 0.12;
// How long a note takes to leave, a little longer than its animations (PlaceNote.css)
const NOTE_LEAVES = 340;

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
  const [hoveredCity, setHoveredCity] = useState(null);
  // Whether the index of every city is open, which the map steps back for
  const [browsing, setBrowsing] = useState(false);
  // Whether the open note is folded down to a strip, to see the map
  const [folded, setFolded] = useState(false);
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
    if (places) (window.requestIdleCallback || setTimeout)(() => loadMap().then(loadPhotoViewer).then(loadWhisked).catch(() => {}));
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
  const selected = loaded ? findPlace(places, route.slug) : null;
  const years = useMemo(() => (loaded ? whiskedYears(places) : []), [places, loaded]);
  const whisked = route.whisked && (years.find(({ year }) => year === route.whisked) || years[0]);
  // With nothing filtered, the map opens on the home city rather than the whole world
  // (the map only uses this for its first view)
  const homePlaces = useMemo(
    () => (!city && !query && !pickedTiers.length ? visible.filter((place) => place.city === HOME_CITY) : null),
    [visible, city, query, pickedTiers]
  );

  // Previous and next follow the board's order, among the reviews showing. A review the filters
  // leave out still has neighbors, so its note keeps its shape and steps into what's showing.
  // From a year's receipt, they follow the receipt
  const { prev, next } = useMemo(() => {
    if (!selected) return {};
    if (whisked) {
      const lines = [...new Set(whisked.matchas.map(({ place }) => place))];
      const line = lines.indexOf(selected);
      return line < 0 ? {} : { prev: lines[line - 1], next: lines[line + 1] };
    }
    const at = places.indexOf(selected);
    return {
      prev: visible.filter((place) => places.indexOf(place) < at).pop(),
      next: visible.find((place) => places.indexOf(place) > at),
    };
  }, [places, visible, selected, whisked]);

  const noteVariant = route.whisked ? 'sheet' : isWide ? 'panel' : route.view === 'map' ? 'sheet-half' : 'sheet';
  const canFold = noteVariant !== 'sheet';
  const mapShowing = isWide || route.view === 'map';
  // Keep the map mounted once it has been shown, so switching back is instant
  const [mapMounted, setMapMounted] = useState(mapShowing);
  useEffect(() => {
    if (mapShowing) setMapMounted(true);
  }, [mapShowing]);

  const { view, whisked: receipts } = route;
  const hrefFor = useCallback((place) => formatHash({ view, whisked: receipts, slug: place.slug }), [view, receipts]);
  const openOnMap = useCallback(
    // Switching between reviews replaces the history entry, so Back closes the note
    (place) => navigate({ view, whisked: receipts, slug: place.slug }, { replace: !!route.slug }),
    [navigate, view, receipts, route.slug]
  );
  // A folded note stays folded from pin to pin, but picking a review anywhere else is asking to read it
  const open = useCallback(
    (place) => {
      setFolded(false);
      openOnMap(place);
    },
    [openOnMap]
  );
  const close = useCallback(() => goBack({ view, whisked: receipts, slug: null }), [goBack, view, receipts]);
  if (folded && (!route.slug || !canFold)) setFolded(false);

  const openPhoto = useCallback((photo) => navigate({ view, whisked: receipts, slug: route.slug, photo }), [navigate, view, receipts, route.slug]);
  const closePhoto = useCallback(() => goBack({ view, whisked: receipts, slug: route.slug }), [goBack, view, receipts, route.slug]);
  const whiskedOpener = useRef(null);
  const openWhisked = useCallback(() => {
    whiskedOpener.current = document.activeElement;
    navigate({ view, whisked: 'latest' });
  }, [navigate, view]);
  const closeWhisked = useCallback(() => goBack({ view: 'list', slug: null }), [goBack]);

  // The list keeps its scroll position on phones while the map is showing
  const listScroll = useRef(0);
  const firstView = useRef(view);
  const switched = useRef(false);
  if (view !== firstView.current) switched.current = true;
  const changeView = (nextView) => {
    if (nextView === view) return;
    if (view === 'list') listScroll.current = window.scrollY;
    navigate({ view: nextView, slug: route.slug }, { replace: true });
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
  const pageCovered = sheetOpen || !!route.whisked;
  useEffect(() => {
    if (!pageCovered) return;
    const page = pageRef.current;
    page.inert = true;
    return () => {
      page.inert = false;
    };
  }, [pageCovered]);
  // Closing Whisked goes back to what opened it
  useEffect(() => {
    if (route.whisked) return;
    whiskedOpener.current?.focus({ preventScroll: true });
    whiskedOpener.current = null;
  }, [route.whisked]);
  const scrollLocked = pageCovered || !!(selected && route.photo);
  useEffect(() => {
    if (!scrollLocked) return;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [scrollLocked]);

  // The open review names its browser tab, bookmark, and history entry
  useEffect(() => {
    const name = selected ? selected.name : route.whisked && 'Whisked';
    document.title = name ? `${name}, ${SITE_TITLE}` : SITE_TITLE;
  }, [selected, route.whisked]);

  // Closing a review puts focus back on its photo in the list, where a keyboard user left off
  const lastSlug = useRef(null);
  useEffect(() => {
    if (lastSlug.current && !route.slug) {
      const tile = [...boardRef.current.querySelectorAll('.tile')].find((each) => each.dataset.slug === lastSlug.current);
      if (tile?.offsetParent) tile.focus({ preventScroll: true });
    }
    lastSlug.current = route.slug;
  }, [route.slug]);

  // Turning to a neighbor moves like a page; any other review lands on top of the last one
  const turn = usePageTurn(selected, prev, next);
  const photos = selected ? [selected, ...selected.earlier].filter((visit) => visit.photo) : [];
  const photo = photos[route.photo - 1];
  const note = selected && (
    <PlaceNote
      key={selected.slug}
      place={selected}
      links={links.get(selected.slug)}
      hrefFor={hrefFor}
      variant={noteVariant}
      prev={prev}
      next={next}
      enter={turn}
      folded={canFold && folded}
      onFold={canFold ? setFolded : null}
      onNavigate={open}
      onClose={close}
      onShowOnMap={noteVariant === 'sheet' && hasPin(selected) ? () => navigate({ view: 'map', slug: selected.slug }, { replace: true }) : null}
      onOpenPhoto={openPhoto}
      photoOpen={!!photo}
    />
  );
  const notes = useExit(note, NOTE_LEAVES, { leavingFor: !selected ? 'close' : turn === 'next' ? 'next' : 'under' });
  const backdrop = useExit(sheetOpen && <Backdrop key="backdrop" onClick={close} />, 240);
  const viewer = useExit(
    photo && <PhotoViewer key={`${selected.slug}-${route.photo}`} place={selected} visit={photo} number={route.photo} onClose={closePhoto} />,
    PUT_BACK
  );
  const receiptsPage = useExit(
    route.whisked && loaded && (
      <Whisked
        key="whisked"
        years={years}
        year={whisked?.year}
        hrefFor={hrefFor}
        onOpen={open}
        onYear={(year) => navigate({ view, whisked: year }, { replace: true })}
        onClose={closeWhisked}
        covered={!!selected}
      />
    ),
    240
  );

  return (
    <>
      <div className={`page page--${view}${switched.current ? ' page--switched' : ''}`} ref={pageRef}>
        <div className="page__masthead">
          <Masthead places={places} hrefFor={hrefFor} onOpen={open} whiskedYear={years[0]?.year} onOpenWhisked={openWhisked} />
        </div>
        <Toolbar
          places={places}
          cities={cities}
          total={matches.length}
          city={city}
          onCityChange={setCity}
          query={query}
          onQueryChange={setQuery}
          onHoverCity={setHoveredCity}
          onBrowse={setBrowsing}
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
              selectedSlug={selected ? selected.slug : route.slug}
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
          {places && <Colophon newest={loaded ? newestPlace(places) : null} onOpenWhisked={openWhisked} />}
        </main>

        <aside className="page__panel" aria-label="Map">
          <div className="page__map">
            {mapMounted && loaded && (
              <MapGuard>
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
                    coverFraction={!selected ? 0 : folded ? FOLDED_COVER : NOTE_COVER[noteVariant]}
                    city={city}
                    onCityChange={setCity}
                    onShowAll={() => {
                      setCity(null);
                      setTiers([]);
                      if (selected && canFold) setFolded(true);
                    }}
                    litSlug={hoveredSlug}
                    litCity={hoveredCity}
                    browsing={browsing}
                    onSelect={openOnMap}
                    // With the note folded away, the map is for looking around, so a stray click leaves it be
                    onBackgroundClick={() => selected && !folded && close()}
                  />
                </Suspense>
              </MapGuard>
            )}
            {noteVariant === 'panel' && notes}
          </div>
        </aside>
      </div>

      <Suspense fallback={null}>{receiptsPage}</Suspense>
      {backdrop}
      {noteVariant !== 'panel' && notes}
      <Suspense fallback={null}>{viewer}</Suspense>
      {!route.whisked && <ViewSwitch view={route.view} onChange={changeView} hidden={!!selected} />}
    </>
  );
}

// If something goes wrong in the map, the list carries on without it
class MapGuard extends Component {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    return this.state.broken ? <MapMissing /> : this.props.children;
  }
}

// How the open review was reached from the last one: 'next' or 'prev' when it's a neighbor, however it was
// asked for (a button, a key, or the browser's Back), and 'land' otherwise
function usePageTurn(selected, prev, next) {
  const [page, setPage] = useState({ slug: null, turn: 'land' });
  const neighbors = useRef({});
  const slug = selected?.slug || null;
  if (page.slug !== slug) {
    const { prev: before, next: after } = neighbors.current;
    setPage({ slug, turn: !page.slug ? 'land' : after === slug ? 'next' : before === slug ? 'prev' : 'land' });
  }
  useLayoutEffect(() => {
    neighbors.current = { prev: prev?.slug, next: next?.slug };
  });
  return page.turn;
}
