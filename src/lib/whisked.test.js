import { drinksIn, sentencesIn, summarizeOrders, tastingWords } from './orders';
import { preparePlaces } from './places';
import { whiskedYears } from './whisked';

const review = (id, visited, more = {}) => ({
  id,
  name: `Cafe ${id}`,
  tier: 'B',
  ordered: 'Iced matcha latte',
  notes: '',
  city: 'Pittsburgh',
  address: '1 Main St, Pittsburgh, PA 15213',
  lat: 40.44,
  lng: -79.95,
  reviewed: visited,
  visited,
  visitedFrom: 'entered',
  ...more,
});

describe('drinksIn', () => {
  test('reads one drink however it was typed', () => {
    expect(drinksIn('Iced Matcha Latte (oat milk)')).toEqual(['Iced Matcha Latte']);
    expect(drinksIn('Iced matcha latte with oat milk')).toEqual(['Iced matcha latte']);
  });
  test('splits several drinks', () => {
    expect(drinksIn('Iced Matcha Latte/Hojicha Cold Brew')).toEqual(['Iced Matcha Latte', 'Hojicha Cold Brew']);
    expect(drinksIn('1. Matcha cloud 2. Hojicha latte')).toEqual(['Matcha cloud', 'Hojicha latte']);
  });
  test('copes with nothing', () => expect(drinksIn(undefined)).toEqual([]));
});

describe('summarizeOrders', () => {
  const orders = (...list) => list.map((ordered, i) => ({ key: i, ordered }));
  test('finds the usual, and everything off it', () => {
    const summary = summarizeOrders(orders('Iced matcha latte', 'Iced Matcha Latte (oat milk)', 'iced matcha latte', 'Matcha lemonade', ''));
    expect(summary).toMatchObject({ usual: 'iced matcha latte', times: 3, of: 4 });
    expect(summary.others.map(({ drink }) => drink)).toEqual(['Matcha lemonade']);
    expect(summary.parts).toMatchObject({ iced: 3, oat: 1, strawberry: 0 });
  });
  test('has no usual when nothing repeats', () => {
    const summary = summarizeOrders(orders('Matcha lemonade', 'Hot matcha latte'));
    expect(summary.usual).toBeNull();
    expect(summary.others).toHaveLength(2);
  });
});

test('sentencesIn tells emphasis from the points of a list', () => {
  expect(sentencesIn('Really *dark* green. It was *so good*!')).toEqual(['Really dark green.', 'It was so good!']);
  expect(sentencesIn('*Oat milk tasted fire *The matcha was subtle')).toEqual(['Oat milk tasted fire', 'The matcha was subtle']);
  expect(sentencesIn('* Light, floral tea\n* Tasted like a blend')).toEqual(['Light, floral tea', 'Tasted like a blend']);
  expect(sentencesIn(undefined)).toEqual([]);
});

test('tastingWords counts a word once per review, in any form, and drops one-offs', () => {
  const words = tastingWords([{ notes: 'Thick. So THICC' }, { notes: 'good thickness, a bit grassy' }, { notes: undefined }]);
  expect(words).toMatchObject([{ word: 'thick', count: 2 }]);
});

test('tastingWords quotes the sentence each word is in, the ones that read well first', () => {
  const short = { notes: 'Thick.' };
  const full = { notes: 'Cost $7.50.\nI got 2.5 oz of *really* thick matcha! Would go back.' };
  const [{ said }] = tastingWords([short, full]);
  expect(said.map(({ matcha }) => matcha)).toEqual([full, short]);
  expect(said[0]).toMatchObject({ before: 'I got 2.5 oz of really ', match: 'thick', after: ' matcha!' });
  expect(said[1]).toMatchObject({ before: '', match: 'Thick', after: '.' });
});

describe('whiskedYears', () => {
  const list = [
    review(0, '2025-02-01', { city: 'Boston' }),
    ...[1, 2, 3, 4].map((id) => review(id, `2025-0${id + 2}-10`)),
    ...[5, 6, 7, 8].map((id) => review(id, `2026-0${id - 3}-10`)),
    review(9, '2026-09-01', { tier: 'A+', city: 'Boston' }),
    review(10, '2026-09-20', { city: 'Austin' }),
    review(11, '2023-01-01'),
  ];
  const years = whiskedYears(preparePlaces(list), new Date('2026-12-28T12:00:00'));
  test('newest first, without years that have too few', () => {
    expect(years.map(({ year }) => year)).toEqual(['2026', '2025']);
    expect(years.map(({ unfinished }) => unfinished)).toEqual([true, false]);
  });
  test('groups by month, and marks new cities', () => {
    const [latest] = years;
    expect(latest.count).toBe(6);
    expect(latest.months.map(({ month }) => month)).toEqual([2, 3, 4, 5, 9]);
    expect(latest.cities).toEqual([
      { name: 'Pittsburgh', count: 4, isNew: false },
      { name: 'Austin', count: 1, isNew: true },
      { name: 'Boston', count: 1, isNew: false },
    ]);
    expect(latest.best.map(({ name }) => name)).toEqual(['Cafe 9']);
  });
  test('counts each visit to a place in its own year', () => {
    const place = { ...review(20, '2026-06-01', { tier: 'B', was: 'D' }), earlier: [review(1, '2025-06-01', { tier: 'D' })] };
    const both = whiskedYears(preparePlaces([place, ...list.filter(({ id }) => id !== 1)]), new Date('2026-12-28T12:00:00'));
    expect(both.map(({ count }) => count)).toEqual([7, 5]);
    const gradeIn = (year) => year.matchas.find(({ place: { id } }) => id === 20).grade;
    expect(both.map(gradeIn)).toEqual(['B', 'D']);
  });
});
