// Whisked: Isa's matcha, year by year. Each year is worked out from the day of every visit, so there's
// nothing extra to fill in, and the current year keeps growing until New Year's
import { TIER_RANK } from '../tiers';
import { summarizeOrders, tastingWords } from './orders';
import { countCities, shorten, typeset } from './places';

// A year with only a stray photo or two isn't worth a receipt
const ENOUGH = 5;

const rank = (visit) => TIER_RANK[visit.tier] * 2 - Number(visit.plus);

// Newest year first
export function whiskedYears(places, today = new Date()) {
  // An earlier visit is a matcha too, graded as it was then. Without a grade it kept the one before it
  const matchas = places.flatMap((place) => {
    const visits = [place, ...(place.earlier || [])];
    return visits.map((visit, i) => {
      const graded = visit.grade ? visit : visits.slice(i + 1).find((older) => older.grade) || place;
      return {
        place,
        key: `${place.slug}-${visit.id}`,
        // What she called it on that visit
        name: visit === place ? place.shortName : shorten(typeset(visit.name)),
        date: visit.visited || visit.reviewed || '',
        ordered: visit.ordered,
        notes: visit.notes,
        thumb: visit.thumb,
        tier: graded.tier,
        plus: graded.plus,
        grade: graded.grade,
      };
    });
  });
  const years = new Map();
  matchas.forEach((matcha) => {
    const year = matcha.date.slice(0, 4);
    if (year) years.set(year, [...(years.get(year) || []), matcha]);
  });
  const seenBefore = (year) => new Set(matchas.filter((matcha) => matcha.date.slice(0, 4) < year).map(({ place }) => place.city));

  return [...years]
    .filter(([, list]) => list.length >= ENOUGH)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, list]) => summarize(year, list, seenBefore(year), String(today.getFullYear()) === year));
}

function summarize(year, list, citiesBefore, unfinished) {
  const matchas = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.place.id - b.place.id);
  const months = [];
  matchas.forEach((matcha) => {
    const month = Number(matcha.date.slice(5, 7));
    if (months[months.length - 1]?.month !== month) months.push({ month, matchas: [] });
    months[months.length - 1].matchas.push(matcha);
  });
  const cities = countCities(matchas.map(({ place }) => place)).map(({ name, count }) => ({ name, count, isNew: !citiesBefore.has(name) }));
  // The best grade she gave all year, and every matcha that got it
  const top = Math.min(...matchas.map(rank));
  return {
    year,
    unfinished,
    count: matchas.length,
    matchas,
    months,
    cities,
    orders: summarizeOrders(matchas),
    words: tastingWords(matchas),
    best: matchas.filter((matcha) => rank(matcha) === top),
  };
}
