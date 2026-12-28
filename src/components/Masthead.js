import { farthestCity, HOME_CITY, newestPlace } from '../lib/places';
import WhiskedTicket from './WhiskedTicket';
import './Masthead.css';

export default function Masthead({ places, hrefFor, onOpen, whiskedYear, onOpenWhisked }) {
  const newest = places?.length ? newestPlace(places) : null;
  const farthest = newest && farthestCity(places);

  return (
    <header className="masthead">
      <h1 className="masthead__title">Isa’s matcha tier list</h1>
      <p className="masthead__intro">
        Ranked on the matcha itself and the whole experience.
        {newest && (
          <>
            {' '}
            {places.length} so far{farthest && `, from ${HOME_CITY} to ${farthest}`}. Newest:{' '}
            <a
              href={hrefFor(newest)}
              onClick={(event) => {
                event.preventDefault();
                onOpen(newest);
              }}
            >
              {newest.shortName}
            </a>
            {newest.city && ` in ${newest.city}`}.
          </>
        )}
      </p>
      <WhiskedTicket year={whiskedYear} onOpen={onOpenWhisked} />
    </header>
  );
}
