import { formatReviewed } from '../lib/places';
import { formatHash } from '../lib/useHashRoute';
import './Colophon.css';

// A short note at the bottom of the page about who made the site and how to read it
export default function Colophon({ newest, onOpenWhisked }) {
  return (
    <footer className="colophon">
      <p>
        Every rating, photo, and note is from Isa (yuh). Website maintained by Jaylen.
        <br />
        The tier colors are meant to fade the way matcha does.
        <br />
        For the receipts, see{' '}
        <a
          href={formatHash({ whisked: 'latest' })}
          onClick={(event) => {
            event.preventDefault();
            onOpenWhisked();
          }}
        >
          Isa’s matcha, year by year
        </a>
        .
      </p>
      {newest?.reviewed && <p className="colophon__updated">Last review added {formatReviewed(newest.reviewed)}</p>}
    </footer>
  );
}
