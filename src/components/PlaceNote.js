import { useEffect, useId, useRef, useState } from 'react';
import { directionsUrl, formatReviewed, ordinal } from '../lib/places';
import { prefersReducedMotion } from '../lib/motion';
import Grade from './Grade';
import MatchaCup from './MatchaCup';
import Notes from './Notes';
import { MapIcon, NextIcon, PinIcon, PrevIcon } from './Icons';
import { PenArrow, PenCross, PenFold } from './PenMarks';
import './PlaceNote.css';

// One review as a page in Isa's matcha journal: the photo taped in, the café's name, the
// receipt for what she ordered, and her handwritten notes. It lands on the map on wide screens,
// or slides up as a sheet on phones. Give it key={place.slug}, so each review is its own page.
//
// enter is how it arrives: 'land' on opening, or 'next' and 'prev' when turning to a neighbor. leaving is
// how it goes. Over the map it can be folded down to a strip (folded, onFold), which leaves the map clear
export default function PlaceNote({
  place,
  links,
  hrefFor,
  variant,
  prev,
  next,
  enter,
  leaving,
  leavingFor,
  folded,
  onFold,
  onNavigate,
  onClose,
  onShowOnMap,
  onOpenPhoto,
  photoOpen,
}) {
  const noteRef = useRef(null);
  const scrollRef = useRef(null);
  const hasMore = useHasMoreBelow(scrollRef);
  const fold = useFoldDrag({ noteRef, folded, onFold, onClose });

  // Move focus into the note, so keyboard and screen reader users land on the review
  useEffect(() => {
    noteRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    // The photo has its own keys while it's open
    if (leaving || photoOpen) return;
    const onKeyDown = (event) => {
      if (event.target.closest?.('input, textarea')) return;
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowLeft' && prev) onNavigate(prev);
      else if (event.key === 'ArrowRight' && next) onNavigate(next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onNavigate, prev, next, leaving, photoOpen]);

  // Folded away or on its way out, the page can't be reached; the strip can
  useEffect(() => {
    if (noteRef.current) noteRef.current.inert = !!leaving;
  }, [leaving]);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.inert = !!folded;
  }, [folded]);

  // The day Isa went: when her photo was taken, or else when she submitted the review
  const reviewed = formatReviewed(place.visited || place.reviewed);
  const visits = 1 + place.earlier.length;
  const withPhotos = [place, ...place.earlier].filter((visit) => visit.photo);
  const photoProps = (visit) => {
    const number = withPhotos.indexOf(visit) + 1;
    return { 'data-photo': number, onClick: () => onOpenPhoto(number) };
  };

  const classes = [
    'note',
    `note--${variant}`,
    leaving ? `note--leaving note--leave-${leavingFor || 'close'}` : `note--enter-${enter || 'land'}`,
    folded && 'note--folded',
    fold.dragging && 'note--dragging',
  ];

  return (
    <div
      ref={noteRef}
      tabIndex={-1}
      className={classes.filter(Boolean).join(' ')}
      data-tier={place.tier}
      role="dialog"
      aria-modal={variant === 'sheet' ? 'true' : undefined}
      aria-labelledby="note-title"
      aria-hidden={leaving ? 'true' : undefined}
    >
      <div className="note__paper">
        {onFold && <div className="note__grip" {...fold.grip} aria-hidden="true" />}
        {onFold && (
          <button
            type="button"
            className="note__strip"
            {...fold.grip}
            onClick={fold.tap}
            tabIndex={folded ? 0 : -1}
            aria-hidden={!folded}
            aria-label={`Read the review of ${place.name}`}
          >
            <Grade grade={place.grade} small />
            <span className="note__strip-name">{place.shortName}</span>
            {place.city && <span className="note__strip-city">{place.city}</span>}
          </button>
        )}
        <div className="note__buttons">
          {onFold && (
            <button
              type="button"
              className="note__button note__fold"
              onClick={() => onFold(!folded)}
              aria-expanded={!folded}
              aria-label={folded ? 'Open the review' : 'Fold the review away to see the map'}
              title={folded ? 'Open the review' : 'See the map'}
            >
              <PenFold />
            </button>
          )}
          <button type="button" className="note__button" onClick={onClose} aria-label="Close review">
            <PenCross />
          </button>
        </div>

        <div className={`note__scroll${hasMore ? ' note__scroll--more' : ''}`} ref={scrollRef}>
          <div className="note__ticket">
            <figure className="note__photo">
              <span className="note__tape" aria-hidden="true" />
              {place.photo ? (
                <button type="button" className="note__photo-open" aria-label="Look closer at the photo" {...photoProps(place)}>
                  <img
                    src={place.photo}
                    alt={`From Isa’s visit to ${place.name}`}
                    width={place.imageWidth}
                    height={place.imageHeight}
                    // The list's small copy shows until the full photo arrives
                    style={{ backgroundImage: `url("${place.thumb}")` }}
                  />
                </button>
              ) : (
                <span className="note__no-photo">
                  <MatchaCup strawberry={place.strawberry} />
                </span>
              )}
              <span className="note__grade">
                {place.was && (
                  <span className="note__was" aria-hidden="true">
                    {place.was}
                    <PenArrow />
                  </span>
                )}
                <Grade grade={place.grade} was={place.was} />
              </span>
            </figure>

            <div className="note__info">
              <h2 id="note-title" className="note__name">
                {place.name}
              </h2>
              {/* The address doubles as the link to directions */}
              <p className="note__where">
                {(place.address || place.city) && (
                  <a href={directionsUrl(place)} target="_blank" rel="noreferrer" title="Directions in Google Maps">
                    <PinIcon size={14} />
                    <span>
                      <span className="visually-hidden">Directions to </span>
                      {place.address || place.city}
                    </span>
                  </a>
                )}
                {onShowOnMap && (
                  <button type="button" onClick={onShowOnMap}>
                    <MapIcon size={14} />
                    Show on map
                  </button>
                )}
              </p>
              {(place.ordered || reviewed) && (
                <div className="note__receipt">
                  <span className="note__receipt-tape" aria-hidden="true" />
                  <div className="note__receipt-paper">
                    {place.ordered && (
                      <>
                        <p className="note__label">Ordered</p>
                        <p className="note__drink">{place.ordered}</p>
                      </>
                    )}
                    {reviewed && (
                      <p className="note__date">
                        {reviewed}
                        {visits > 1 && <span className="note__visit">{ordinal(visits)} visit</span>}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {place.notes && (
            <div className="note__writing">
              <CupRing turn={(place.id * 47) % 360} />
              <HandNotes text={place.notes} links={links} hrefFor={hrefFor} onOpen={onNavigate} />
            </div>
          )}

          {place.earlier.length > 0 && (
            <section className="note__earlier">
              <h3 className="note__divider">{visits > 2 ? 'Earlier visits' : 'Earlier visit'}</h3>
              {place.earlier.map((visit) => (
                <article className="visit" key={visit.id}>
                  {visit.photo && (
                    <button type="button" className="visit__photo" aria-label="Look closer at this visit’s photo" {...photoProps(visit)}>
                      <img src={visit.thumb} alt={`From an earlier visit to ${place.name}`} />
                    </button>
                  )}
                  <h4 className="visit__date">
                    {formatReviewed(visit.visited || visit.reviewed)}
                    {visit.grade && <Grade grade={visit.grade} small />}
                  </h4>
                  {visit.ordered && (
                    <p className="visit__ordered">
                      <span className="note__label">Ordered</span> {visit.ordered}
                    </p>
                  )}
                  {visit.notes && <HandNotes text={visit.notes} links={links} hrefFor={hrefFor} onOpen={onNavigate} />}
                </article>
              ))}
            </section>
          )}

          <Prints label="Also tried in" places={links.siblings} byCity hrefFor={hrefFor} onOpen={onNavigate} />
          <Prints label="Comes up again in" places={links.mentionedIn} hrefFor={hrefFor} onOpen={onNavigate} />

          {(prev || next) && (
            <nav className="note__nav" aria-label="Other reviews">
              {prev ? (
                <button type="button" onClick={() => onNavigate(prev)}>
                  <PrevIcon size={18} />
                  <span>
                    <span className="note__nav-hint">Previous</span>
                    <span className="note__nav-name">{prev.shortName}</span>
                  </span>
                </button>
              ) : (
                <span />
              )}
              {next && (
                <button type="button" className="note__nav-next" onClick={() => onNavigate(next)}>
                  <span>
                    <span className="note__nav-hint">Next</span>
                    <span className="note__nav-name">{next.shortName}</span>
                  </span>
                  <NextIcon size={18} />
                </button>
              )}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}

const HandNotes = ({ text, links, hrefFor, onOpen }) => (
  <Notes
    text={text}
    mentions={links.mentions}
    renderMention={({ text: written, place: other }) => (
      <PlaceLink className="note__mention" place={other} hrefFor={hrefFor} onOpen={onOpen}>
        {written}
        <Grade grade={other.grade} small />
      </PlaceLink>
    )}
  />
);

// Small prints of related reviews, tucked in at the bottom of the page. The chain's other locations
// go by city, since the name is already at the top of the note
function Prints({ label, places, byCity, hrefFor, onOpen }) {
  if (!places.length) return null;
  return (
    <section className="note__prints">
      <h3 className="note__label">{label}</h3>
      <ul>
        {places.map((other) => (
          <li key={other.slug} data-tier={other.tier}>
            <PlaceLink className="print" place={other} hrefFor={hrefFor} onOpen={onOpen}>
              <span className="print__photo">
                {other.thumb ? <img src={other.thumb} alt="" /> : <MatchaCup strawberry={other.strawberry} />}
                <Grade grade={other.grade} small />
              </span>
              <span className="print__name">{byCity ? other.city : other.shortName}</span>
            </PlaceLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlaceLink({ place, hrefFor, onOpen, className, children }) {
  const handleClick = (event) => {
    // Let modified clicks open the review in a new tab
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(place);
  };
  return (
    <a className={className} href={hrefFor(place)} onClick={handleClick}>
      {children}
    </a>
  );
}

// The note's top edge can be dragged, as map sheets on phones are: down to fold it into a strip, up to
// open it, and down again from the strip to close it. The buttons do the same without dragging
const FLICK = 0.5; // px per ms
function useFoldDrag({ noteRef, folded, onFold, onClose }) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef(null);
  const moved = useRef(false);

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    moved.current = false;
    drag.current = { id: event.pointerId, y: event.clientY, height: noteRef.current.offsetHeight, last: event.clientY, at: event.timeStamp, speed: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    const dy = event.clientY - start.y;
    if (!moved.current && Math.abs(dy) < 5) return;
    if (!moved.current) setDragging(true);
    moved.current = true;
    const elapsed = event.timeStamp - start.at;
    if (elapsed > 0) start.speed = (event.clientY - start.last) / elapsed;
    start.last = event.clientY;
    start.at = event.timeStamp;
    noteRef.current.style.setProperty('--drag', `${dy}px`);
  };
  const onPointerUp = (event) => {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    drag.current = null;
    if (!moved.current) return;
    const dy = event.clientY - start.y;
    const down = start.speed > FLICK || (start.speed > -FLICK && dy > (folded ? 28 : start.height * 0.3));
    const up = start.speed < -FLICK || (start.speed < FLICK && dy < -60);
    setDragging(false);
    noteRef.current.style.removeProperty('--drag');
    if (event.type === 'pointercancel') return;
    if (folded && down) onClose();
    else if (!folded && down) onFold(true);
    else if (folded && up) onFold(false);
  };
  // A drag ends with a click on the strip, which isn't a tap on it
  const tap = () => {
    if (!moved.current) onFold(false);
    moved.current = false;
  };
  return { dragging, tap, grip: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}

// The ring a matcha cup left when it was set down on the notes, turned differently on each review. The first
// one to come into view on a visit to the site is still wet, and soaks into the paper while you watch
const SOAK_AFTER = 950; // ms: once the note has landed and the grade is circled
let soaked = false;

function CupRing({ turn }) {
  const ref = useRef(null);
  const [state, setState] = useState(() => (soaked || prefersReducedMotion() ? 'dry' : 'waiting'));
  useEffect(() => {
    if (state !== 'waiting') return;
    let timer;
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (!entry.isIntersecting) return;
        timer = setTimeout(() => {
          soaked = true;
          setState('soaking');
        }, SOAK_AFTER);
      },
      { threshold: 0.35 }
    );
    observer.observe(ref.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [state]);
  return (
    <span ref={ref} className={`note__ring note__ring--${state}`} style={{ rotate: `${turn}deg` }} aria-hidden="true">
      {state === 'soaking' && <Ring className="note__ring-wet" />}
      <Ring className="note__ring-dry" />
    </span>
  );
}

function Ring({ className }) {
  const id = useId();
  return (
    <svg className={className} viewBox="0 0 200 200">
      <defs>
        <filter id={`${id}-wobble`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="6" />
        </filter>
        <radialGradient id={`${id}-fill`}>
          <stop offset="0.72" stopColor="currentColor" stopOpacity="0.05" />
          <stop offset="0.93" stopColor="currentColor" stopOpacity="0.2" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g filter={`url(#${id}-wobble)`} fill="none" stroke="currentColor">
        <circle cx="100" cy="100" r="78" fill={`url(#${id}-fill)`} stroke="none" />
        <circle cx="100" cy="100" r="77" strokeWidth="3.4" strokeOpacity="0.6" strokeDasharray="150 6 90 4 170 10" />
        <circle cx="103" cy="98" r="74" strokeWidth="1.4" strokeOpacity="0.3" strokeDasharray="60 20 140 30" />
      </g>
    </svg>
  );
}

// Whether a scroll box has more below its visible part, so the note can fade its bottom edge
// instead of cutting handwriting off mid-line
function useHasMoreBelow(ref) {
  const [hasMore, setHasMore] = useState(false);
  useEffect(() => {
    const box = ref.current;
    const update = () => setHasMore(box.scrollTop + box.clientHeight < box.scrollHeight - 4);
    const observer = new ResizeObserver(update);
    // Watch the contents too: the photo loading in makes the note taller
    [box, ...box.children].forEach((element) => observer.observe(element));
    box.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', update);
    };
  }, [ref]);
  return hasMore;
}
