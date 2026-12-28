import { useRef } from 'react';
import { formatHash } from '../lib/useHashRoute';
import LivingCup from './LivingCup';
import './WhiskedTicket.css';

// The way into Whisked, and the first thing the eye lands on after the title: a matcha-green ticket with the
// drink standing on it. Pointing at it whisks the drink
export default function WhiskedTicket({ year, onOpen }) {
  const cup = useRef(null);
  const whisk = () => cup.current?.whisk();
  return (
    <a
      className="ticket"
      href={formatHash({ whisked: 'latest' })}
      onPointerEnter={(event) => event.pointerType === 'mouse' && whisk()}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && whisk()}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        onOpen();
      }}
    >
      <span className="ticket__paper" aria-hidden="true" />
      <span className="ticket__title">Whisked {year}</span>
      <span className="ticket__text">Isa’s year in matcha</span>
      <LivingCup className="ticket__cup" cupRef={cup} />
    </a>
  );
}
