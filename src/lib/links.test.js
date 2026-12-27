import { linkPlaces } from './links';

const place = (slug, name, city, lat, lng, notes = '') => ({ slug, name, city, lat, lng, notes, ordered: 'Iced matcha latte', address: '' });
const orlando = place('orlando', 'Matcha Cafe Maiko', 'Orlando', 28.55, -81.36);
const hawaii = place('hawaii', 'MATCHA Stand MAIKO (OG Matcha Cafe Maiko)', 'Hawaii', 21.28, -157.82, 'The Orlando Maiko sits a little higher.');
const nanas = place('nanas', "Nana's Green Tea", 'New York', 40.75, -73.99);
const kijitora = place('kijitora', 'Kijitora', 'New York', 40.72, -73.96, 'Kijitora is UNMATCHA-ED');
const links = (...places) => linkPlaces(places);
const mentions = (notes) => {
  const from = place('from', 'Haan Coffee', 'Orlando', 28.55, -81.37, notes);
  return links(orlando, hawaii, nanas, kijitora, from).get('from').mentions.map(({ text, place: to }) => [text, to.slug]);
};

it('links two locations of a chain, even when one name wraps the other', () => {
  const found = links(orlando, hawaii);
  expect(found.get('orlando').siblings).toEqual([hawaii]);
  expect(found.get('hawaii').siblings).toEqual([orlando]);
});

it('does not call two entries at one address two locations', () => {
  const first = place('a', 'Starbucks', 'Pittsburgh', 40.4517, -79.932);
  const second = place('b', 'Starbucks (Walnut Street)', 'Pittsburgh', 40.4517, -79.932);
  expect(links(first, second).get('a').siblings).toEqual([]);
});

it('does not link cafés that only share an ordinary word', () => {
  const vanilla = place('v', 'Vanilla', 'Miami', 25.77, -80.19);
  const other = place('o', 'Vanilla Bean Cafe', 'Boston', 42.36, -71.06);
  expect(links(vanilla, other).get('v').siblings).toEqual([]);
});

it('finds the places she names, with the possessive', () => {
  expect(mentions('Dare I say it comes close to Kijitora. Very close.')).toEqual([['Kijitora', 'kijitora']]);
  expect(mentions("Reminds me of the cold brew hojicha from Nana's")).toEqual([["Nana's", 'nanas']]);
});

it('uses the city she names to tell locations apart', () => {
  expect(links(orlando, hawaii).get('hawaii').mentions).toEqual([{ text: 'Orlando Maiko', place: orlando }]);
});

it('skips cities, generic words, and a review naming its own place', () => {
  expect(mentions('Orlando has good Matcha and Green Tea at Haan')).toEqual([]);
  expect(links(kijitora, nanas).get('kijitora').mentions).toEqual([]);
});

it('lists where a place comes up, but not twice for a sibling', () => {
  const haan = place('haan', 'Haan Coffee', 'Orlando', 28.55, -81.37, 'close to Kijitora');
  expect(links(kijitora, haan).get('kijitora').mentionedIn).toEqual([haan]);
  expect(links(orlando, hawaii).get('orlando').mentionedIn).toEqual([]);
});
