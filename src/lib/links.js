// How reviews point at each other: two locations of one chain, and places Isa brings up in the
// notes of another review ("comes close to Kijitora"). Both are worked out from what she already
// writes, so there is nothing extra to fill in

import { hasPin, kmBetween } from './places';

const fold = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const wordsOf = (name) => fold(name).replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);

// Earlier visits' notes name places too
const allNotes = (place) => [place, ...(place.earlier || [])].map((visit) => visit.notes || '').join('\n');

// Same-named reviews closer than this are one café, not two locations
const SAME_CAFE_KM = 0.15;

// Words that say what kind of place it is, not which one
const GENERIC = new Set(
  'and bake bakery bar cafe coffee corner cream green house ice land matcha shop stand street tea the vanilla'.split(' ')
);

export function linkPlaces(places) {
  const links = new Map(places.map((place) => [place.slug, { siblings: [], mentions: [], mentionedIn: [] }]));
  places.forEach((place) => {
    links.get(place.slug).siblings = places.filter((other) => other !== place && isSibling(place, other));
  });

  const names = distinctiveWords(places);
  places.forEach((place) => {
    links.get(place.slug).mentions = findMentions(place, names);
    links.get(place.slug).mentions.forEach(({ place: other }) => {
      const { siblings, mentionedIn } = links.get(other.slug);
      if (!siblings.includes(place) && !mentionedIn.includes(place)) mentionedIn.push(place);
    });
  });
  return links;
}

// One name inside the other: "Matcha Cafe Maiko" and "MATCHA Stand MAIKO (OG Matcha Cafe Maiko)"
function isSibling(a, b) {
  const [short, long] = [wordsOf(a.name), wordsOf(b.name)].sort((x, y) => x.length - y.length);
  if (short.every((word) => GENERIC.has(word))) return false;
  if (!` ${long.join(' ')} `.includes(` ${short.join(' ')} `)) return false;
  // Without both locations, only different cities are surely two cafés
  return hasPin(a) && hasPin(b) ? kmBetween(a, b) > SAME_CAFE_KM : a.city !== b.city;
}

// The words that pick out a place, such as "kijitora" or "maiko". A word she also uses in lowercase
// is an ordinary word ("square", "spot"), and a city isn't a café
function distinctiveWords(places) {
  const ordinary = new Set(places.flatMap((place) => `${allNotes(place)} ${place.ordered}`.match(/\b[a-z]+\b/g) || []));
  const cities = new Set(places.flatMap((place) => wordsOf(`${place.city} ${place.address || ''}`)));
  const names = new Map();
  places.forEach((place) => {
    wordsOf(place.name.replace(/['’]s\b/g, '')).forEach((word) => {
      if (word.length < 4 || GENERIC.has(word) || ordinary.has(word) || cities.has(word)) return;
      names.set(word, [...new Set([...(names.get(word) || []), place])]);
    });
  });
  return names;
}

// Each mention is the text as she wrote it and the review it means. With two locations of a
// chain, the city she names before it says which ("the Orlando Maiko")
function findMentions(place, names) {
  const own = new Set(wordsOf(place.name.replace(/['’]s\b/g, '')));
  const found = new Map();
  const notes = allNotes(place);
  for (const match of notes.matchAll(/(\p{Lu}\p{L}+)(['’]s\b)?/gu)) {
    const [written, word] = match;
    const matches = names.get(fold(word));
    if (!matches) continue;
    const before = notes.slice(0, match.index).match(/(\p{L}+) $/u)?.[1];
    const inCity = matches.find((other) => other.city === before);
    const other = inCity || (own.has(fold(word)) ? null : matches[0]);
    if (!other || other === place || [...found.values()].includes(other)) continue;
    found.set(inCity ? `${before} ${written}` : written, other);
  }
  return [...found].map(([text, other]) => ({ text, place: other }));
}
