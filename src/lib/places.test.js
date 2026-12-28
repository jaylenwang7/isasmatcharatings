import {
  findPlace,
  formatDistance,
  nearestPlaces,
  preparePlaces,
  countCities,
  directionsUrl,
  farthestCity,
  formatReviewed,
  hasPin,
  loadPlaces,
  matchesQuery,
  newestPlace,
  placesInPage,
  shorten,
  sortPlaces,
  typeset,
} from './places';
import { addList, dateSitemap } from '../../scripts/prepare-page';

const review = (fields) => ({
  ordered: 'Iced matcha latte',
  notes: '',
  imagePath: null,
  lat: 40.44,
  lng: -79.99,
  address: '',
  city: 'Pittsburgh',
  ...fields,
});

// In sheet order, as fetch_data.py writes them
const RAW = [
  review({ id: 0, name: 'Starbucks', tier: 'D', reviewed: '2024-12-01', imagePath: 'images/a.jpg', thumbPath: 'images/a-thumb.jpg' }),
  review({ id: 1, name: 'Café Kitsuné', tier: 'B', reviewed: '2025-06-01', imagePath: 'images/b.jpg', city: 'New York' }),
  review({ id: 2, name: 'Starbucks', tier: 'B+', reviewed: '2025-02-01' }),
  review({ id: 3, name: 'Haan Coffee', tier: 'S', reviewed: '2025-01-09', city: 'Orlando', address: '1235 E Colonial Dr, Orlando, FL 32803' }),
  review({ id: 4, name: 'Old B', tier: 'B', reviewed: '2024-01-01' }),
  review({ id: 5, name: 'New B', tier: 'B', reviewed: '2026-01-01', city: 'New York' }),
];

const mockFetch = (body, ok = true) => {
  global.fetch = jest.fn().mockResolvedValue({ ok, status: ok ? 200 : 404, json: () => Promise.resolve(body) });
};

afterEach(() => {
  delete global.fetch;
  document.body.innerHTML = '';
});

describe('placesInPage', () => {
  const page = (places) => {
    document.body.innerHTML = addList('<div id="root"></div>', places);
    return document.body.innerHTML;
  };

  it('shows the same list, links, and newest review as the full reviews', async () => {
    mockFetch(RAW);
    const full = await loadPlaces();
    page(RAW);
    const short = placesInPage();
    const shown = ({ slug, name, grade, city, thumb, strawberry }) => ({ slug, name, grade, city, thumb, strawberry });
    expect(short.map(shown)).toEqual(full.map(shown));
    expect(newestPlace(short).slug).toBe(newestPlace(full).slug);
  });

  it('keeps notes, addresses, exact locations, and dates out of the page', () => {
    const html = page([review({ id: 0, name: 'Haan', tier: 'S', notes: 'went with Jo', address: '1 Main St', reviewed: '2025-01-09', visited: '2025-01-02' })]);
    ['Jo', 'Main St', '2025', '40.44'].forEach((text) => expect(html).not.toContain(text));
  });

  it('survives names that look like HTML', () => {
    page([review({ id: 0, name: '</script><b>Tea</b>', tier: 'S', reviewed: '2025-01-09' })]);
    expect(placesInPage()[0].name).toBe('</script><b>Tea</b>');
  });

  it('is null when the page has no list, as in development', () => {
    page([]);
    expect(placesInPage()).toBeNull();
  });
});

describe('typeset', () => {
  it.each([
    ["Nana's", 'Nana’s'],
    ['a "hidden gem." It had', 'a “hidden gem.” It had'],
    ["earn an 'A+' if", 'earn an ‘A+’ if'],
    ["summer of '26, get 'em", 'summer of ’26, get ’em'],
    ['unsweetened -- a sign', 'unsweetened — a sign'],
    [undefined, ''],
  ])('%s', (typed, printed) => expect(typeset(typed)).toBe(printed));

  it('leaves links and search as they were', async () => {
    mockFetch([review({ id: 0, name: "Nana's Green Tea", tier: 'A', notes: 'a "gem"' })]);
    const [nanas] = await loadPlaces();
    expect(nanas.slug).toBe('nana-s-green-tea');
    ["nana's", 'nana’s', '"gem"'].forEach((query) => expect(matchesQuery(nanas, query)).toBe(true));
  });
});

it('shortens only long names, at a bracket or dash', () => {
  expect(shorten('Sip House - Seattle Vietnamese Coffee Shop')).toBe('Sip House');
  expect(shorten('MATCHA Stand MAIKO (OG Matcha Cafe Maiko)')).toBe('MATCHA Stand MAIKO');
  expect(shorten('Starbucks (Walnut Street)')).toBe('Starbucks (Walnut Street)');
  expect(shorten('The Extremely Long-Winded Matcha Cafe')).toBe('The Extremely Long-Winded Matcha Cafe');
});

it('dates the sitemap by the newest review', () => {
  const xml = '<lastmod>2024-12-14</lastmod>';
  expect(dateSitemap(xml, RAW)).toBe('<lastmod>2026-01-01</lastmod>');
  expect(dateSitemap(xml, [])).toBe(xml);
});

describe('reviews without a pin', () => {
  const lost = review({ id: 9, name: 'Lost Cafe', tier: 'A', lat: null, lng: null, address: '1 Nowhere Rd', city: 'Austin' });

  it('are searched for by name and address', () => {
    expect(hasPin(lost)).toBe(false);
    expect(decodeURIComponent(directionsUrl(lost))).toContain('Lost Cafe, 1 Nowhere Rd');
  });

  it('are left out when finding the farthest city', () => {
    const tokyo = review({ id: 10, name: 'Uniqlo', tier: 'A', lat: 35.67, lng: 139.76, city: 'Tokyo' });
    const orlando = review({ id: 11, name: 'Haan', tier: 'S', lat: 28.55, lng: -81.36, city: 'Orlando' });
    expect(farthestCity([RAW[0], lost, orlando, tokyo])).toBe('Tokyo');
    expect(farthestCity([RAW[0], lost])).toBeNull();
  });
});

describe('loadPlaces', () => {
  it('sorts by tier, then pluses first, then newest first', async () => {
    mockFetch(RAW);
    const places = await loadPlaces();
    expect(places.map((place) => place.name)).toEqual([
      'Haan Coffee',
      'Starbucks', // B+
      'New B',
      'Café Kitsuné',
      'Old B',
      'Starbucks', // D
    ]);
  });

  it('gives duplicate names distinct slugs in sheet order, so re-rating one keeps both links', async () => {
    mockFetch(RAW);
    const places = await loadPlaces();
    const slugOf = (id) => places.find((place) => place.id === id).slug;
    expect(slugOf(0)).toBe('starbucks');
    expect(slugOf(2)).toBe('starbucks-2');
    expect(slugOf(1)).toBe('cafe-kitsune');
  });

  it('splits the grade into tier and plus', async () => {
    mockFetch(RAW);
    const plus = (await loadPlaces()).find((place) => place.id === 2);
    expect(plus).toMatchObject({ tier: 'B', plus: true, grade: 'B+' });
  });

  it('resolves photo paths and falls back to the full photo when there is no thumbnail', async () => {
    mockFetch(RAW);
    const places = await loadPlaces();
    const withThumb = places.find((place) => place.id === 0);
    const withoutThumb = places.find((place) => place.id === 1);
    const noPhoto = places.find((place) => place.id === 4);
    expect(withThumb.photo).toBe('http://localhost/images/a.jpg');
    expect(withThumb.thumb).toBe('http://localhost/images/a-thumb.jpg');
    expect(withoutThumb.thumb).toBe(withoutThumb.photo);
    expect(noPhoto.photo).toBeNull();
  });

  it('rejects a failed request or data that is not a list', async () => {
    mockFetch([], false);
    await expect(loadPlaces()).rejects.toThrow('404');
    mockFetch({ places: [] });
    await expect(loadPlaces()).rejects.toThrow('not a list');
  });
});

describe('matchesQuery', () => {
  let places;
  beforeAll(async () => {
    mockFetch(RAW);
    places = await loadPlaces();
  });
  const kitsune = () => places.find((place) => place.id === 1);

  it('ignores case and accents', () => {
    expect(matchesQuery(kitsune(), 'cafe kitsune')).toBe(true);
    expect(matchesQuery(kitsune(), 'CAFÉ')).toBe(true);
  });

  it('needs every word to match somewhere', () => {
    expect(matchesQuery(kitsune(), 'kitsune york')).toBe(true);
    expect(matchesQuery(kitsune(), 'kitsune pittsburgh')).toBe(false);
  });

  it('matches everything for an empty query', () => {
    expect(matchesQuery(kitsune(), '  ')).toBe(true);
  });
});

it('counts cities with the most reviews first, then by name', () => {
  expect(countCities(RAW)).toEqual([
    { name: 'Pittsburgh', count: 3 },
    { name: 'New York', count: 2 },
    { name: 'Orlando', count: 1 },
  ]);
});

it('finds the newest review, breaking ties by sheet order', () => {
  expect(newestPlace(RAW).name).toBe('New B');
  const tied = [review({ id: 7, name: 'Later row', reviewed: '2026-01-01' }), review({ id: 6, name: 'Earlier row', reviewed: '2026-01-01' })];
  expect(newestPlace(tied).name).toBe('Later row');
});

it('sorts without changing the original list', () => {
  const original = [...RAW];
  sortPlaces(RAW.map((place) => ({ ...place, tier: place.tier[0], plus: place.tier.endsWith('+') })));
  expect(RAW).toEqual(original);
});

it('links directions to the address when there is one, or else the coordinates', () => {
  expect(directionsUrl(RAW[3])).toBe(
    'https://www.google.com/maps/search/?api=1&query=Haan%20Coffee%2C%201235%20E%20Colonial%20Dr%2C%20Orlando%2C%20FL%2032803'
  );
  expect(directionsUrl(RAW[4])).toBe('https://www.google.com/maps/search/?api=1&query=40.44%2C-79.99');
});

it('formats review dates for people', () => {
  expect(formatReviewed('2025-01-09')).toBe('January 9, 2025');
  expect(formatReviewed(null)).toBeNull();
});

it('finds a straight apostrophe with the curly one phones type', () => {
  expect(matchesQuery({ searchText: "nana's green tea" }, 'nana’s')).toBe(true);
});

describe('repeat visits', () => {
  const places = preparePlaces([
    { id: 7, name: 'Starbucks', tier: 'B', was: 'D', notes: '', earlier: [{ id: 2, name: 'Starbucks (Walnut Street)', tier: 'D', notes: '' }] },
    { id: 3, name: 'Haan Coffee', tier: 'S', notes: '' },
  ]);
  it('keeps the link from the first visit, and opens from any of them', () => {
    expect(findPlace(places, 'starbucks-walnut-street').id).toBe(7);
    expect(findPlace(places, 'starbucks').id).toBe(7);
    expect(places.find(({ id }) => id === 7).slug).toBe('starbucks-walnut-street');
    expect(findPlace(places, 'nowhere')).toBeNull();
  });
});

describe('near me', () => {
  it('lists the closest places with a pin first', () => {
    const at = (name, lat, lng) => ({ name, lat, lng });
    const near = nearestPlaces({ lat: 40.44, lng: -79.95 }, [at('far', 40.7, -74), at('none', null, null), at('close', 40.45, -79.95)], 2);
    expect(near.map(({ place }) => place.name)).toEqual(['close', 'far']);
    expect(near[0].km).toBeCloseTo(1.11, 1);
  });
  it('writes distances the way people nearby do', () => {
    expect(formatDistance(1.609344, 'en-US')).toBe('1.0 mi');
    expect(formatDistance(0.02, 'sv-SE')).toBe('0.1 km');
    expect(formatDistance(1234.4, 'en-SE')).toMatch(/^1.?234 km$/);
  });
});
