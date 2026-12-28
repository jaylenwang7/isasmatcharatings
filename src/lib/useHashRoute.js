import { useCallback, useEffect, useState } from 'react';

// Where the page is lives in the URL hash, so anything can be shared as a link and Back closes it:
//   #/map/haan-coffee            the map or the list, and the open review
//   #/list/haan-coffee/photo     its photo, up close (photo-2 is the one before, and so on)
//   #/whisked/2026/haan-coffee   a year's receipt, and a review opened from it

export function parseHash(hash) {
  const [first, ...rest] = hash.replace(/^#\/?/, '').split('/');
  const whisked = first === 'whisked' ? { whisked: (/^(\d{4}|latest)$/.test(rest[0]) && rest.shift()) || 'latest' } : null;
  const [slug, photo] = rest;
  const number = slug && photo?.match(/^photo(?:-(\d+))?$/);
  return {
    view: first === 'map' ? 'map' : 'list',
    slug: slug ? decode(slug) : null,
    ...(number && { photo: Number(number[1] || 1) }),
    ...whisked,
  };
}

// A mangled link ("#/list/100%") should open the list, not crash the page
function decode(slug) {
  try {
    return decodeURIComponent(slug);
  } catch {
    return null;
  }
}

export function formatHash({ view, slug, photo, whisked }) {
  const base = whisked ? `whisked/${whisked}` : view;
  if (slug) return `#/${base}/${encodeURIComponent(slug)}${photo ? `/photo${photo > 1 ? `-${photo}` : ''}` : ''}`;
  if (whisked) return `#/${base}`;
  return view === 'map' ? '#/map' : '#/';
}

export default function useHashRoute() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));

  useEffect(() => {
    const sync = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const navigate = useCallback((next, { replace = false } = {}) => {
    const hash = formatHash(next);
    if (replace) {
      window.history.replaceState(window.history.state, '', hash);
    } else {
      window.history.pushState({ pushedByApp: true, view: next.view }, '', hash);
    }
    setRoute(parseHash(hash));
  }, []);

  // Step back if this page pushed the current entry from the same view, so Back doesn't reopen
  // what was just closed. A review moved to the map ("Show on map") closes in place instead
  const goBack = useCallback(
    (fallback) => {
      const { state } = window.history;
      if (state?.pushedByApp && state.view === fallback.view) window.history.back();
      else navigate(fallback, { replace: true });
    },
    [navigate]
  );

  return { route, navigate, goBack };
}
