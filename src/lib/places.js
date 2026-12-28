import { TIER_RANK } from '../tiers';

// Isa's home city: the map opens here, and its city filter gets a little bridge
export const HOME_CITY = 'Pittsburgh';

// Set REACT_APP_DATA_URL to load another copy of the data during development, such as the
// live site's: https://jaylenwang.com/isasmatcharatings/data/places.json
const DATA_URL = process.env.REACT_APP_DATA_URL || `${process.env.PUBLIC_URL}/data/places.json`;

// Photo paths in places.json are relative to the folder above data/
const ASSET_BASE = new URL('..', new URL(DATA_URL, window.location.href));
const assetUrl = (path) => (path ? new URL(path, ASSET_BASE).href : null);

export async function loadPlaces() {
  const response = await fetch(DATA_URL);
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('places.json is not a list');
  return preparePlaces(data);
}

// The build puts a short version of the list into the page (scripts/prepare-page.js), so the photos
// and names show right away, without a loading state. It leaves out the notes, addresses, and visit dates
export function placesInPage() {
  try {
    return preparePlaces(JSON.parse(document.getElementById('places-list').textContent));
  } catch {
    // Not there in development, or before the first reviews
    return null;
  }
}

export const preparePlaces = (data) => sortPlaces(withSlugs(data.map(normalizePlace)));

// A place's own fields are from Isa's latest visit. `earlier` holds the visits before it, newest first,
// and `was` is the grade before her last change of heart (scripts/fetch_data.py groups them)
function normalizePlace(raw) {
  const name = typeset(raw.name);
  const earlier = (raw.earlier || []).map(normalizeVisit);
  return {
    ...raw,
    ...normalizeVisit(raw),
    name,
    shortName: shorten(name),
    earlier,
    was: raw.was || null,
    strawberry: /strawb/i.test(raw.ordered || ''),
    searchText: fold(
      [raw.city, raw.address, ...[raw, ...(raw.earlier || [])].flatMap((visit) => [visit.name, visit.ordered, visit.notes])].join(' ')
    ),
  };
}

// What each visit has of its own. An earlier visit can come without a grade, when Isa left it as it was
function normalizeVisit(raw) {
  return {
    ...raw,
    ordered: typeset(raw.ordered),
    notes: typeset(raw.notes),
    tier: raw.tier ? raw.tier.replace('+', '') : null,
    plus: !!raw.tier?.endsWith('+'),
    grade: raw.tier || null,
    photo: assetUrl(raw.imagePath),
    // Older builds have no thumbnails, so fall back to the full photo
    thumb: assetUrl(raw.thumbPath || raw.imagePath),
  };
}

// Curly apostrophes and quotes, and real dashes, for the straight ones a keyboard types
export const typeset = (text) =>
  (text || '')
    .replace(/(^|[\s([*—–-])"/g, '$1“')
    .replace(/"/g, '”')
    .replace(/(^|[\s([*—–“-])'(?!\d|em\b|til\b|cause\b)/g, '$1‘')
    .replace(/'/g, '’')
    .replace(/(\s)--(?=\s)/g, '$1—');

// Where there's little room, a long name drops what follows a bracket or dash instead of being cut off
// inside it: "Sip House - Seattle Vietnamese Coffee Shop" is "Sip House"
const LONG_NAME = 28;
export const shorten = (name) => (name.length > LONG_NAME ? name.replace(/\s+(\(|[-–—]\s).*$/, '') : name);

// Every visit has the slug it would have on its own, assigned in sheet order, so a link never changes when
// Isa adds a visit. A place goes by its first visit's slug, and its other visits' slugs open it too
function withSlugs(places) {
  const seen = new Map();
  const slugs = new Map(places.map((place) => [place, []]));
  places
    .flatMap((place) => [place, ...place.earlier].map((visit) => ({ place, id: visit.id, name: typeset(visit.name) })))
    .sort((a, b) => a.id - b.id)
    .forEach(({ place, id, name }) => {
      const base = slugify(name) || `review-${id}`;
      const count = (seen.get(base) || 0) + 1;
      seen.set(base, count);
      slugs.get(place).push(count === 1 ? base : `${base}-${count}`);
    });
  return places.map((place) => ({ ...place, slug: slugs.get(place)[0], slugs: slugs.get(place) }));
}

export const findPlace = (places, slug) => (slug && places.find((place) => place.slugs.includes(slug))) || null;

// "D→B", as the arrow reads aloud
export const describeGrade = ({ grade, was }) => (was ? `${grade}, regraded from ${was}` : grade);

const slugify = (text) => fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Lowercase, drop accents, and straighten quotes, so "cafe" finds "Café" and "nana's" finds "Nana’s"
const fold = (text) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase();

// Tier order, pluses first within a tier, then newest first
export function sortPlaces(places) {
  return [...places].sort(
    (a, b) =>
      TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
      Number(b.plus) - Number(a.plus) ||
      (b.reviewed || '').localeCompare(a.reviewed || '') ||
      b.id - a.id
  );
}

export function matchesQuery(place, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.every((word) => place.searchText.includes(word));
}

// Cities with the most reviews first
export function countCities(places) {
  const counts = new Map();
  places.forEach((place) => place.city && counts.set(place.city, (counts.get(place.city) || 0) + 1));
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// A review whose address couldn't be found is in the list without a pin on the map
export const hasPin = (place) => place.lat != null && place.lng != null;

// The city farthest from home, for "from Pittsburgh to Tokyo"
export function farthestCity(places) {
  const home = places.find((place) => place.city === HOME_CITY && hasPin(place));
  if (!home) return null;
  const away = places.filter((place) => place.city && place.city !== HOME_CITY && hasPin(place));
  return away.sort((a, b) => kmBetween(home, b) - kmBetween(home, a))[0]?.city || null;
}

export function kmBetween(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// The places closest to a point, each with its distance in km
export function nearestPlaces(here, places, count) {
  return places
    .filter(hasPin)
    .map((place) => ({ place, km: kmBetween(here, place) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}

// Miles where people use miles, else kilometers. Close by, "0.4 mi"; farther off, whole numbers
const USES_MILES = /-(US|GB|LR|MM)\b/i;
export function formatDistance(km, locale = navigator.language) {
  const miles = USES_MILES.test(locale) || locale === 'en';
  const distance = miles ? km / 1.609344 : km;
  const text = distance < 0.1 ? '0.1' : distance < 10 ? distance.toFixed(1) : Math.round(distance).toLocaleString(locale);
  return `${text} ${miles ? 'mi' : 'km'}`;
}

export function newestPlace(places) {
  return places.reduce(
    (newest, place) =>
      !newest || (place.reviewed || '') > (newest.reviewed || '') || (place.reviewed === newest.reviewed && place.id > newest.id)
        ? place
        : newest,
    null
  );
}

export function directionsUrl(place) {
  const query = !place.address && hasPin(place) ? `${place.lat},${place.lng}` : `${place.name}, ${place.address || place.city || ''}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function formatReviewed(isoDate) {
  if (!isoDate) return null;
  const date = new Date(`${isoDate}T12:00:00`);
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export const ordinal = (n) => `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;
