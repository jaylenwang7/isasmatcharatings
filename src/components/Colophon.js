import { formatReviewed } from '../lib/places';
import './Colophon.css';

// A short note at the bottom of the page about who made the site and how to read it
export default function Colophon({ newest }) {
  return (
    <footer className="colophon">
      <p>
        Every rating, photo, and note is from Isa (yuh). Website maintained by Jaylen.
        <br />
        The tier colors are meant to fade the way matcha does.
      </p>
      {newest?.reviewed && <p className="colophon__updated">Last review added {formatReviewed(newest.reviewed)}</p>}
    </footer>
  );
}
