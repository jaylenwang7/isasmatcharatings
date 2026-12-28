import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TIERS } from '../tiers';
import { prefersReducedMotion, useExit } from '../lib/motion';
import { drinksIn, sentencesIn } from '../lib/orders';
import Grade, { GradeBead } from './Grade';
import { makeDrink } from './LivingCup';
import MatchaCup from './MatchaCup';
import { PenCircle, PenCross, PenFold, PenUnderline } from './PenMarks';
import './Whisked.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Whisked: a year of Isa's matcha, told a screen at a time as you scroll. Each screen has one color out of the
// drink, one thing to say, and one thing that moves, once, when it comes into view: the photos land, the drink
// pours, the grades stack up, the receipt prints. Everything is worked out from her reviews (lib/whisked.js).
// By month at the closest, since some of the older visits are dated by when she wrote them up
export default function Whisked({ years, year: picked, hrefFor, onOpen, onYear, onClose, leaving, covered }) {
  const pageRef = useRef(null);
  const year = years.find((each) => each.year === picked) || years[0];
  useScenes(pageRef, year);

  useEffect(() => {
    pageRef.current.focus({ preventScroll: true });
  }, []);
  // Closing a review goes back to the link that opened it, where a keyboard user left off
  const lastFocused = useRef(null);
  const wasCovered = useRef(false);
  useEffect(() => {
    pageRef.current.inert = !!leaving || covered;
    if (wasCovered.current && !covered && !leaving) (lastFocused.current?.isConnected ? lastFocused.current : pageRef.current).focus({ preventScroll: true });
    wasCovered.current = covered;
  }, [leaving, covered]);
  useEffect(() => {
    if (leaving || covered) return;
    const onKeyDown = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leaving, covered, onClose]);

  const link = { hrefFor, onOpen };
  return (
    <div
      className={`whisked${leaving ? ' whisked--leaving' : ''}`}
      ref={pageRef}
      tabIndex={-1}
      onFocus={(event) => (lastFocused.current = event.target)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="whisked-title"
    >
      <header className="whisked__bar">
        <h1 id="whisked-title">Whisked</h1>
        <div className="whisked__years" role="group" aria-label="Year">
          {years.map((each) => (
            <button key={each.year} type="button" aria-pressed={each === year} onClick={() => onYear(each.year)}>
              {each.year}
              {each === year && <PenUnderline className="whisked__mark" />}
            </button>
          ))}
        </div>
        <button type="button" className="whisked__close" onClick={onClose} aria-label="Back to the tier list">
          <PenCross />
        </button>
      </header>
      {year && (
        <div key={year.year}>
          <Opening year={year} link={link} />
          <Cities year={year} link={link} />
          <Usual year={year} link={link} />
          <Grades year={year} link={link} />
          {year.words.length > 2 && <Words year={year} link={link} />}
          <Best year={year} link={link} />
          <Counter years={years} year={year} link={link} onYear={onYear} />
        </div>
      )}
    </div>
  );
}

// More than this and the pile takes too long to land
const MOST_PRINTS = 32;

// The year, as big as it goes, with its photos landing under it one after another, and counted as they do
function Opening({ year, link }) {
  const photos = year.matchas.filter(({ thumb }) => thumb).slice(-MOST_PRINTS);
  const pile = (
    <div className="opening__pile" aria-hidden="true">
      {photos.map((matcha, i) => (
        <MatchaLink key={matcha.key} matcha={matcha} {...link} tabIndex={-1} className="opening__print" style={scatter(i, photos.length)}>
          <img src={matcha.thumb} alt="" />
        </MatchaLink>
      ))}
    </div>
  );
  return (
    <Scene name="opening" tone="dark" label={year.year} below={pile}>
      <h2 className="opening__year">{year.year}</h2>
      <p className="opening__count">
        Isa rated <Tally count={year.count} photos={photos.length} /> matchas{year.unfinished ? ' so far' : ''}.
      </p>
    </Scene>
  );
}

// When each photo starts to land, as in Whisked.css, and how far into that it touches down
const LANDS = { first: 180, each: 62, down: 240 }; // ms

function Tally({ count, photos }) {
  const ref = useRef(null);
  const [counted, setCounted] = useState(() => (prefersReducedMotion() ? count : 0));
  useWhenSeen(ref, () => {
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const landed = Math.floor((now - start - LANDS.first - LANDS.down) / LANDS.each) + 1;
      setCounted(landed < photos ? Math.max(0, Math.round((landed / photos) * count)) : count);
      if (landed < photos) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });
  return (
    <span className="tally" ref={ref}>
      <span className="tally__total">{count}</span>
      <span className="tally__counted" aria-hidden="true">
        {counted}
      </span>
    </span>
  );
}

// The same loose pile every time, spread across the whole width. The steps skip around, so that prints lying
// side by side didn't land one after the other
function scatter(i, count) {
  const step = [7, 5, 3, 1].find((n) => count % n) || 1;
  const wobble = (n) => (Math.sin((i + 1) * n) * 10000) % 1;
  return {
    '--x': (((i * step) % count) + 0.5) / count,
    '--y': (wobble(12.9898) + 1) / 2,
    '--turn': `${(wobble(78.233) * 13).toFixed(1)}deg`,
    '--order': i,
    zIndex: i,
  };
}

// Where she went, the most visited biggest. One she hadn't rated anything in before is underlined, with the same
// stroke under "new to the list" as the key, except in her first year, when they all are. Pointing at a city lays out what she had there, under its postmark
const MOST_IN_CITY = 6;

function Cities({ year, link }) {
  const { cities } = year;
  const [picked, setPicked] = useState(cities[0].name);
  const list = useRef(null);
  const pile = useRef(null);
  useFit(list, Math.min(1, Math.sqrt(11 / cities.length)));
  const added = cities.filter(({ isNew }) => isNew).length;
  const fresh = added < cities.length ? added : 0;
  const most = cities[0].count;
  const pick = (name) => {
    setPicked(name);
    // On a phone the photos are under the list, maybe off the screen
    pile.current.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };
  return (
    <Scene name="travels" label="Cities">
      <div>
        <h2>
          {capital(spell(cities.length))} {cities.length === 1 ? 'city' : 'cities'}
          {fresh > 0 && (
            <>
              , {spell(fresh)}{' '}
              <span className="travels__key">
                new to the list
                <PenUnderline />
              </span>
            </>
          )}
          .
        </h2>
        <ul className="travels__list" ref={list}>
          {cities.map(({ name, count, isNew }, i) => (
            <li key={name} style={{ '--weight': Math.sqrt(count / most), '--order': i }}>
              <button
                type="button"
                aria-pressed={name === picked}
                onClick={() => pick(name)}
                {...restProps(() => setPicked(name))}
              >
                <span className="travels__name">
                  {name}
                  {fresh > 0 && isNew && <PenUnderline />}
                </span>
                {fresh > 0 && isNew && <span className="visually-hidden"> (new)</span>}
                {count > 1 && <span className="travels__count">{count}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="travels__pile" ref={pile}>
        <CityPile key={picked} year={year} city={cities.find(({ name }) => name === picked)} link={link} />
      </div>
    </Scene>
  );
}

function CityPile({ year, city, link }) {
  const matchas = year.matchas.filter(({ place }) => place.city === city.name);
  const shown = matchas.slice(-MOST_IN_CITY);
  const months = matchas.map(({ date }) => MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3));
  const [first, last] = [months[0], months[months.length - 1]];
  return (
    <div className="prints" data-count={shown.length}>
      <ul>
        {shown.map((matcha, i) => (
          <li key={matcha.key} style={{ '--turn': `${[-2.4, 1.8, -1, 2.6, -1.9, 1.2][i]}deg`, '--order': i }}>
            <MatchaLink matcha={matcha} {...link}>
              {matcha.thumb ? (
                <img src={matcha.thumb} alt="" />
              ) : (
                <span className="prints__none">
                  <MatchaCup strawberry={matcha.place.strawberry} />
                </span>
              )}
              <span className="prints__name">{matcha.name}</span>
            </MatchaLink>
          </li>
        ))}
      </ul>
      {matchas.length > shown.length && <p className="prints__more">And {spell(matchas.length - shown.length)} more</p>}
      <Postmark city={city.name} when={first === last ? first : `${first}–${last}`} year={year.year} />
    </div>
  );
}

// Made from the city's name and her dates, so a new city needs nothing drawn for it
const Postmark = ({ city, when, year }) => (
  <svg className="postmark" viewBox="0 0 190 96" aria-hidden="true">
    <path id="postmark-over" d="M14.5 48a33.5 33.5 0 0 1 67 0" fill="none" />
    <g className="postmark__lines">
      <circle cx="48" cy="48" r="46" />
      <circle cx="48" cy="48" r="28.5" />
      <path d="M97 27q11.5-7 23 0t23 0 23 0 23 0M99 41q11.5-7 23 0t23 0 23 0 23 0M99 55q11.5-7 23 0t23 0 23 0 23 0M97 69q11.5-7 23 0t23 0 23 0 23 0" />
    </g>
    <text fontSize={city.length > 13 ? 9.5 : city.length > 9 ? 12 : 15}>
      <textPath href="#postmark-over" startOffset="50%">
        {city}
      </textPath>
    </text>
    <text x="48" y="46" fontSize={when.length > 3 ? 11.5 : 15}>
      {when}
    </text>
    <text x="48" y="61" fontSize="15">
      {year}
    </text>
  </svg>
);

// Her usual order, as a drink with its parts labeled by how often she had them, and everything else she tried
const PARTS = [
  { part: 'cloud', label: 'Cloud or cold foam', at: 33 },
  { part: 'iced', label: 'Iced', at: 45 },
  { part: 'oat', label: 'Oat milk', at: 71 },
  { part: 'strawberry', label: 'Strawberry', at: 88 },
];
const MENU_LENGTH = 8;
// Had just once isn't part of the drink
const PART_OF_IT = 2;

function Usual({ year, link }) {
  const { usual, times, of, parts, others } = year.orders;
  const cup = useRef(null);
  const drink = useRef(null);
  useWhenSeen(cup, () => {
    drink.current = makeDrink(cup.current);
    drink.current.pour();
    return () => drink.current.stop();
  });
  // Stirs, like the one on the ticket
  const whisk = () => drink.current?.whisk();
  const rest = others.slice(0, MENU_LENGTH);
  return (
    <Scene name="usual" label="Orders">
      <div className="usual__drink">
        <h2>{usual ? `The usual: ${aOr(usual)} ${usual}.` : 'No usual order.'}</h2>
        {usual && (
          <p>
            She ordered it {times} times out of {of}.
          </p>
        )}
        <div className="usual__cup" ref={cup}>
          <span onClick={whisk} onPointerEnter={(event) => event.pointerType === 'mouse' && whisk()}>
            <MatchaCup strawberry={parts.strawberry >= PART_OF_IT} />
          </span>
          <p>In all {of}:</p>
          <ul>
            {PARTS.filter(({ part }) => parts[part] >= PART_OF_IT).map(({ part, label, at }) => (
              <li key={part} style={{ '--at': `${at}%` }}>
                {label} <b>{parts[part]}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {rest.length > 0 && (
        <div className="usual__menu">
          <h3>{usual ? 'Off the usual' : 'What she had'}</h3>
          <ul>
            {rest.map((matcha) => (
              <li key={matcha.key}>
                <MatchaLink matcha={matcha} {...link}>
                  <span className="usual__what">{matcha.drink}</span>
                  <span className="usual__where">{matcha.name}</span>
                  <GradeBead grade={matcha.grade} />
                </MatchaLink>
              </li>
            ))}
          </ul>
          {others.length > rest.length && <p>And {spell(others.length - rest.length)} more on the receipt.</p>}
        </div>
      )}
    </Scene>
  );
}

// Every matcha in its month, as the bead it has on the map. The headline is about the best ones, so they're
// named under it and circled in the chart
const MOST_NAMED = 4;

function Grades({ year, link }) {
  const tally = tallyOf(year);
  const s = tally.find(({ letter }) => letter === 'S')?.count || 0;
  const top = s ? year.matchas.filter(({ tier }) => tier === 'S') : year.best;
  const named = top.slice(0, top.length > MOST_NAMED ? MOST_NAMED - 1 : MOST_NAMED);
  const unnamed = top.length - named.length;
  const { grade } = top[0];
  const common = [...tally].sort((a, b) => b.count - a.count)[0];
  const tallest = Math.max(...year.months.map(({ matchas }) => matchas.length));
  let order = 0;
  return (
    <Scene name="grades" label="Grades">
      <h2>{s ? `${capital(spell(s))} made S tier.` : 'Nothing made S tier.'}</h2>
      <p className="grades__top">
        {named.map((matcha, i) => (
          <span key={matcha.key}>
            {i > 0 && (i === named.length - 1 && !unnamed ? ' and ' : ', ')}
            <MatchaLink matcha={matcha} {...link}>
              {matcha.name}
            </MatchaLink>
          </span>
        ))}
        {unnamed > 0 && ` and ${spell(unnamed)} more`}
        {!s && ` came closest, with ${/^[AF]/.test(grade) ? 'an' : 'a'} ${grade}`}.
      </p>
      <p>
        {common.letter} tier was the most common, with {common.count} of the {year.count}.
      </p>
      <ol style={{ '--tallest': tallest, '--count': year.count }}>
        {MONTHS.map((month, i) => (
          <li key={month}>
            <span className="grades__stack">
              {(year.months.find((each) => each.month === i + 1)?.matchas || []).map((matcha) => (
                <MatchaLink key={matcha.key} matcha={matcha} {...link} style={{ '--order': order++ }}>
                  <GradeBead grade={matcha.grade} />
                  <span className="grades__peek">
                    {matcha.thumb && <img src={matcha.thumb} alt="" />}
                    {matcha.name}
                  </span>
                  {top.includes(matcha) && <PenCircle className="grades__ring" />}
                </MatchaLink>
              ))}
            </span>
            <span className="grades__month">
              {month.slice(0, 3)}
              <span className="visually-hidden">{month.slice(3)}</span>
            </span>
          </li>
        ))}
      </ol>
    </Scene>
  );
}

// The words she kept using, in her handwriting, the most used biggest. Pointing at one shows a sentence she
// used it in, written out as she'd write it, and picking it again writes the next
function Words({ year, link }) {
  const [{ word: picked, at, asked }, setPicked] = useState({ word: year.words[0].word, at: 0 });
  const most = year.words[0].count;
  const { said } = year.words.find(({ word }) => word === picked);
  const point = (word) => word !== picked && setPicked({ word, at: 0, asked: true });
  const next = () => setPicked({ word: picked, at: (at + 1) % said.length, asked: true });
  // The first one waits for the words above it to be written, and the rest for the last one to fade
  const wait = asked ? QUOTE_FADES * 0.7 : year.words.length * 190 + 300;
  const quotes = useExit(<Quote key={`${picked}-${at}`} {...said[at]} link={link} wait={wait} />, QUOTE_FADES);
  return (
    <Scene name="words" label="Notes">
      <h2>What she kept writing down</h2>
      <ul>
        {year.words.map(({ word, count }, i) => (
          <li key={word} style={{ '--weight': Math.sqrt(count / most), '--order': i }}>
            <button
              type="button"
              aria-pressed={word === picked}
              onClick={() => (word === picked ? next() : point(word))}
              {...restProps(() => point(word))}
            >
              <span className="words__word">{word}</span>
              <span className="words__count">
                {count}
                <span className="visually-hidden"> reviews</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <figure className="words__said">
        <div className="words__lines" aria-live="polite">
          {quotes}
          {/* Unseen, to hold as many lines as this word's longest sentence needs, so the button below stays put */}
          {said.map((each) => (
            <span key={each.matcha.key} className="words__room" aria-hidden="true">
              {each.before + each.match + each.after} <span className="words__from">{each.matcha.name}</span>
            </span>
          ))}
        </div>
        <figcaption>
          <button type="button" onClick={next}>
            Show another
          </button>
          <span>
            {at + 1} of {said.length}
          </span>
        </figcaption>
      </figure>
    </Scene>
  );
}

// Her sentence, appearing in the order it's written: a word at a time, each from the left, with a breath after
// a comma or a full stop, and then the name of the place. A long one is written faster, so nobody waits for it
const PACE = 15; // ms a letter
const LONGEST = 1900; // ms
const BREATH = 90;
const QUOTE_FADES = 160;

function Quote({ matcha, before, match, after, link, wait, leaving }) {
  const text = before + match + after;
  const pace = Math.min(PACE, LONGEST / text.length);
  let at = wait;
  const words = [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => {
    const from = Math.max(before.length - index, 0);
    const to = Math.min(before.length + match.length - index, word.length);
    const style = { animationDelay: `${Math.round(at)}ms`, animationDuration: `${Math.round(word.length * pace)}ms` };
    at += word.length * pace + (/[,.;:!?]$/.test(word) ? BREATH : pace);
    return (
      <Fragment key={index}>
        <span className="written" style={style}>
          {word.slice(0, from)}
          {to > from && <mark>{word.slice(from, to)}</mark>}
          {word.slice(Math.max(from, to))}
        </span>{' '}
      </Fragment>
    );
  });
  return (
    <blockquote className={leaving ? 'is-leaving' : undefined} aria-hidden={leaving}>
      {words}
      <MatchaLink className="words__from" matcha={matcha} {...link} style={{ animationDelay: `${Math.round(at)}ms` }}>
        {matcha.name}
      </MatchaLink>
    </blockquote>
  );
}

function Best({ year, link }) {
  const best = year.best.slice(0, 3);
  const quote = best.length === 1 && firstSentence(best[0].notes);
  return (
    <Scene name="best" tone="dark" label="Best of the year">
      <h2>{year.best.length === 1 ? 'Best of the year' : `Best of the year, ${spell(year.best.length)} ways`}</h2>
      <ul className={best.length > 1 ? 'best__tied' : undefined}>
        {best.map((matcha) => (
          <li key={matcha.key} data-tier={matcha.tier}>
            <MatchaLink matcha={matcha} {...link}>
              <span className="best__print">
                <span className="best__tape" />
                {matcha.place.photo ? (
                  <img src={matcha.place.photo} alt="" style={{ backgroundImage: `url("${matcha.thumb}")` }} />
                ) : (
                  <span className="best__no-photo">
                    <MatchaCup strawberry={matcha.place.strawberry} />
                  </span>
                )}
                <span className="best__grade">
                  <Grade grade={matcha.grade} />
                </span>
              </span>
              <span className="best__name">{matcha.name}</span>
              {drinksIn(matcha.ordered)[0] && <span className="best__drink">{drinksIn(matcha.ordered)[0]}</span>}
              <span className="best__city">{matcha.place.city}</span>
            </MatchaLink>
          </li>
        ))}
      </ul>
      {quote && <blockquote>{quote}</blockquote>}
    </Scene>
  );
}

// The whole year on one receipt, lying on a tatami mat, with the other years' beside it
function Counter({ years, year, link, onYear }) {
  const others = years.filter((each) => each !== year);
  return (
    <Scene name="counter" tone="dark" label="Receipt" last>
      <Receipt year={year} link={link} />
      <div className="counter__side">
        <p className="counter__sum">{inShort(year)}</p>
        <Share year={year} />
        {others.map((each) => (
          <button key={each.year} type="button" className="counter__other" onClick={() => onYear(each.year)}>
            <span className="counter__stub">
              <b>{each.year}</b>
              {each.count} matchas
            </span>
          </button>
        ))}
      </div>
    </Scene>
  );
}

// Best grades get the widest bars
const BAR = { S: 9, A: 7, B: 5, C: 4, D: 3, F: 2 };

function Receipt({ year, link }) {
  const { count, months, cities, orders } = year;
  // A longer receipt takes longer to print, but never too long
  const seconds = Math.min(0.9 + count * 0.04, 1.8);
  const creases = months.length > 3 ? [Math.ceil(months.length / 3) - 1, Math.ceil((months.length * 2) / 3) - 1] : [];
  const totals = [
    ['Matchas', count],
    [cities.length === 1 ? 'City' : 'Cities', cities.length],
    ...[
      ['Iced', orders.parts.iced],
      ['With oat milk', orders.parts.oat],
      ['With strawberry', orders.parts.strawberry],
    ].filter(([, value]) => value >= PART_OF_IT),
  ];
  return (
    <article className="receipt" style={{ '--print': `${seconds}s` }} aria-label={`Receipt for ${year.year}`}>
      <div className="receipt__paper">
        <header className="receipt__head">
          <h3>Isa’s matcha</h3>
          <p>
            {MONTHS[months[0].month - 1]} to {MONTHS[months[months.length - 1].month - 1]} {year.year}
          </p>
        </header>

        {months.map(({ month, matchas }, i) => (
          <section key={month} className={`receipt__month${creases.includes(i) ? ' receipt__month--creased' : ''}`}>
            <h4>{MONTHS[month - 1]}</h4>
            <ul>
              {matchas.map((matcha) => (
                <li key={matcha.key}>
                  <MatchaLink className="receipt__line" matcha={matcha} {...link}>
                    <span className="receipt__name">{matcha.name}</span>
                    <GradeBead grade={matcha.grade} />
                    {matcha.ordered && <span className="receipt__order">{matcha.ordered}</span>}
                  </MatchaLink>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <dl className="receipt__totals">
          {totals.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <figure className="receipt__code">
          <div aria-hidden="true">
            {year.matchas.map((matcha) => (
              <i key={matcha.key} data-tier={matcha.tier} style={{ '--bar': BAR[matcha.tier] }} />
            ))}
          </div>
          <figcaption>One bar for each matcha, in order. The better the grade, the wider the bar.</figcaption>
        </figure>
        {year.unfinished && <p className="receipt__open">Tab still open until New Year’s</p>}
      </div>
    </article>
  );
}

function Share({ year }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    const url = `${window.location.href.split('#')[0]}#/whisked/${year.year}`;
    try {
      const text = `Isa’s ${year.year}: ${inShort(year)}`;
      if (navigator.share) await navigator.share({ title: `Isa’s matcha, ${year.year}`, text, url });
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        setCopied(true);
      }
    } catch {
      // The visitor closed the share sheet
    }
  };
  return (
    <button type="button" className="counter__share" onClick={share}>
      {/* Both are there, one unseen, so the button doesn't change size */}
      <span className={copied ? 'is-off' : undefined}>Share {year.year}</span>
      <span className={copied ? undefined : 'is-off'} aria-live="polite">
        {copied && 'Copied'}
      </span>
    </button>
  );
}

// Each scene but the last ends in an arrow down to the next one
const Scene = ({ name, tone = 'light', label, below, last, children }) => (
  <section className={`scene ${name}`} data-tone={tone} aria-label={label}>
    <div className="scene__top" aria-hidden="true" />
    <div className="scene__inner">{children}</div>
    {below}
    {!last && (
      <button type="button" className="scene__next" onClick={goToNext} aria-label="Next">
        <PenFold />
      </button>
    )}
  </section>
);

function goToNext(event) {
  const next = event.currentTarget.closest('.scene').nextElementSibling;
  next.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  // So pressing Enter again goes on to the one after
  next.querySelector('.scene__next')?.focus({ preventScroll: true });
}

function MatchaLink({ matcha, hrefFor, onOpen, children, ...props }) {
  return (
    <a
      href={hrefFor(matcha.place)}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        onOpen(matcha.place);
      }}
      {...props}
    >
      {children}
    </a>
  );
}

const tallyOf = (year) =>
  TIERS.map(({ letter }) => ({ letter, count: year.matchas.filter(({ tier }) => tier === letter).length })).filter(({ count }) => count);

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const spell = (n) => NUMBERS[n] || String(n);
const aOr = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);

// The year in a line or two, to take away
function inShort({ count, unfinished, cities, orders: { usual }, best }) {
  const where = cities.length === 1 ? cities[0].name : `${spell(cities.length)} cities`;
  const drink = best.length === 1 && drinksIn(best[0].ordered)[0]?.toLowerCase();
  const start = `${count} matchas in ${where}${unfinished ? ' so far' : ''}. ${usual ? `The usual was ${aOr(usual)} ${usual}, ` : ''}`;
  // The most telling thing about a year: her favorite wasn't what she always gets
  if (drink && drink !== usual) return `${start}${usual ? 'but the' : 'The'} best was ${aOr(drink)} ${drink} at ${best[0].name}.`;
  const names = best.length > 3 ? [...best.slice(0, 2).map(({ name }) => name), `${spell(best.length - 2)} more`] : best.map(({ name }) => name);
  const winner = `${best.length > 1 ? 'the best were' : 'the best was'} ${listed(names)}`;
  return `${start}${usual ? `and ${winner}` : capital(winner)}.`;
}

// What she wrote first, if it's short enough to read as a line on its own
function firstSentence(notes) {
  let text = '';
  for (const sentence of sentencesIn(notes)) {
    if (text && (text + sentence).length > 110) break;
    text += ` ${sentence}`;
  }
  return text && text.length <= 160 ? text.trim() : null;
}

// Marks each scene the first time it comes into view (is-seen), which plays its one animation, and tells the
// bar what color the scene behind it is
function useScenes(pageRef, year) {
  useEffect(() => {
    const page = pageRef.current;
    page.scrollTo(0, 0);
    const scenes = [...page.querySelectorAll('.scene')];
    const seen = new IntersectionObserver(
      (entries) =>
        entries.forEach(({ isIntersecting, target }) => {
          if (!isIntersecting) return;
          target.classList.add('is-seen');
          target.dispatchEvent(new CustomEvent('seen'));
          seen.unobserve(target);
        }),
      { root: page, rootMargin: '0px 0px -38% 0px' }
    );
    const behindBar = new IntersectionObserver(
      (entries) =>
        entries.forEach(({ isIntersecting, target }) => {
          if (isIntersecting) page.dataset.tone = target.dataset.tone;
        }),
      { root: page, rootMargin: '-30px 0px -95% 0px' }
    );
    scenes.forEach((scene) => {
      seen.observe(scene);
      behindBar.observe(scene);
    });
    return () => {
      seen.disconnect();
      behindBar.disconnect();
    };
  }, [pageRef, year]);
}

// Sets a list smaller (--fit) until its scene fits on the screen, but never too small to read
function useFit(ref, most) {
  useLayoutEffect(() => {
    const list = ref.current;
    const scene = list.closest('.scene');
    const page = list.closest('.whisked');
    const fit = () => {
      let size = most;
      list.style.setProperty('--fit', size);
      while (scene.offsetHeight > page.clientHeight + 1 && size > 0.6) {
        size -= 0.04;
        list.style.setProperty('--fit', size);
      }
    };
    fit();
    const resized = new ResizeObserver(fit);
    resized.observe(page);
    return () => resized.disconnect();
  }, [ref, most]);
}

// Pointing at something picks it once the pointer has come to rest there. Not on the way past to something
// else, and not when the page scrolls under it. Reaching it with the keyboard picks it right away
const REST = 120; // ms
let resting;
const restProps = (onRest) => ({
  onPointerMove: ({ pointerType, movementX, movementY }) => {
    if (pointerType !== 'mouse' || (!movementX && !movementY)) return;
    clearTimeout(resting);
    resting = setTimeout(onRest, REST);
  },
  onPointerLeave: () => clearTimeout(resting),
  onFocus: (event) => event.target.matches(':focus-visible') && onRest(),
});

function useWhenSeen(ref, start) {
  const latest = useRef(start);
  latest.current = start;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const scene = ref.current.closest('.scene');
    let stop;
    const begin = () => (stop = latest.current());
    scene.addEventListener('seen', begin, { once: true });
    return () => {
      scene.removeEventListener('seen', begin);
      stop?.();
    };
  }, [ref]);
}
