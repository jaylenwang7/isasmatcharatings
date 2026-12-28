import { useRef, useState } from 'react';
import { useGlide } from '../lib/motion';
import { describeGrade, hasPin } from '../lib/places';
import { TIERS } from '../tiers';
import { GradeText } from './Grade';
import { MapIcon } from './Icons';
import MatchaCup from './MatchaCup';
import { PenBox, PenCircle, PenFold } from './PenMarks';
import Photo from './Photo';
import './TierBoard.css';

// The tier list: one row per tier, best first. Each row's colored label holds the tier's
// letter and what Isa means by it, and a photo tile for each review follows.
// onHoverPlace reports the tile under the mouse, so the map can light up its bead. Clicking a tier's
// label shows that tier on the map (onPickTier): beside the map it's a toggle, circled while picked, and
// on phones, where the map is a separate view, it opens the map
export default function TierBoard({
  places,
  selectedSlug,
  hrefFor,
  onOpen,
  showCity,
  hideEmpty,
  onHoverPlace,
  pickedTiers,
  onPickTier,
  mapShowing,
}) {
  const boardRef = useRef(null);
  useGlide(boardRef, places);
  return (
    <div className="board" ref={boardRef}>
      {TIERS.map((tier) => {
        const tierPlaces = places.filter((place) => place.tier === tier.letter);
        if (hideEmpty && !tierPlaces.length) return null;
        return (
          <TierRow
            key={tier.letter}
            tier={tier}
            picked={mapShowing && pickedTiers.includes(tier.letter)}
            toggles={mapShowing}
            onPick={tierPlaces.some(hasPin) ? () => onPickTier(tier.letter) : null}
          >
            {tierPlaces.length ? (
              <TierPlaces places={tierPlaces} selectedSlug={selectedSlug}>
                {(place) => (
                  <li key={place.slug}>
                    <PlaceTile
                      place={place}
                      href={hrefFor(place)}
                      selected={place.slug === selectedSlug}
                      showCity={showCity}
                      onOpen={onOpen}
                      onHover={onHoverPlace}
                    />
                  </li>
                )}
              </TierPlaces>
            ) : (
              <p className="tier__empty">Nothing here yet</p>
            )}
          </TierRow>
        );
      })}
    </div>
  );
}

// A tier with more reviews than FOLD_OVER shows its best and newest first, and the rest on request, so a tier
// that keeps filling up doesn't push the ones below it out of reach
const FOLD_OVER = 32;
const FOLD_TO = 24;

function TierPlaces({ places, selectedSlug, children }) {
  const [unfolded, setUnfolded] = useState(false);
  // An open review is always in the list
  const open = unfolded || places.length <= FOLD_OVER || places.findIndex(({ slug }) => slug === selectedSlug) >= FOLD_TO;
  return (
    <>
      <ul className="tier__places">{(open ? places : places.slice(0, FOLD_TO)).map(children)}</ul>
      {places.length > FOLD_OVER && (!open || unfolded) && (
        <button type="button" className="tier__fold" aria-expanded={open} onClick={() => setUnfolded(!unfolded)}>
          {open ? 'Show fewer' : `Show all ${places.length}`}
          <PenFold />
        </button>
      )}
    </>
  );
}

function TierRow({ tier, picked, toggles, onPick, children }) {
  const label = `Show ${tier.letter} tier on the map`;
  return (
    <section className="tier" data-tier={tier.letter} aria-labelledby={`tier-${tier.letter}`}>
      <div className="tier__label">
        <div className="tier__label-inner">
          <h2 className="tier__letter" id={`tier-${tier.letter}`}>
            <span className="visually-hidden">Tier </span>
            {tier.letter}
            {picked && <PenCircle className="tier__ring" />}
          </h2>
          <p className="tier__description">{tier.description}</p>
          {onPick && <MapIcon size={18} className="tier__map-icon" />}
        </div>
        {/* Covers the label, so all of it is the button while the heading stays a heading */}
        {onPick && (
          <button
            type="button"
            className="tier__pick"
            aria-pressed={toggles ? !!picked : undefined}
            aria-label={label}
            title={picked ? undefined : label}
            onClick={onPick}
          />
        )}
      </div>
      <div className="tier__body">{children}</div>
    </section>
  );
}

function PlaceTile({ place, href, selected, showCity, onOpen, onHover }) {
  const handleClick = (event) => {
    // Let modified clicks open the review in a new tab
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(place);
  };

  return (
    <a
      className="tile"
      data-slug={place.slug}
      href={href}
      onClick={handleClick}
      aria-current={selected ? 'true' : undefined}
      // Mouse only: on touch screens a tap would leave the highlight stuck on
      onPointerEnter={(event) => event.pointerType === 'mouse' && onHover?.(place.slug)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && onHover?.(null)}
    >
      <span className="tile__photo">
        {place.thumb ? (
          <Photo src={place.thumb} />
        ) : (
          <MatchaCup className="tile__no-photo" strawberry={place.strawberry} />
        )}
        {selected && <PenBox className="tile__box" />}
        {(place.plus || place.was) && (
          <span className="tile__grade" title={place.was ? `Was ${place.was}, now ${place.grade}` : `${place.grade}: top of the ${place.tier} tier`}>
            <span aria-hidden="true">
              <GradeText place={place} />
            </span>
            <span className="visually-hidden">
              {describeGrade(place)}
              {place.plus && `, top of the ${place.tier} tier`}
            </span>
          </span>
        )}
      </span>
      <span className="tile__name">{place.shortName}</span>
      {showCity && place.city && <span className="tile__city">{place.city}</span>}
    </a>
  );
}

export function TierBoardSkeleton() {
  return (
    <div className="board" aria-busy="true" aria-label="Loading reviews">
      {TIERS.map((tier, index) => (
        <TierRow key={tier.letter} tier={tier}>
          <ul className="tier__places">
            {Array.from({ length: Math.max(1, 5 - index) }, (_, i) => (
              <li key={i}>
                <span className="tile tile--placeholder">
                  <span className="tile__photo" />
                </span>
              </li>
            ))}
          </ul>
        </TierRow>
      ))}
    </div>
  );
}
