import { useId } from 'react';

// An iced strawberry matcha latte, the drink at the top of the S tier, drawn in ink. Standing in for a
// missing photo, it only has strawberry if she ordered it. The layers' points are absolute ("x y"), so
// LivingCup.js can move each one; the data-part names are for it too
export default function MatchaCup({ className = '', strawberry = true }) {
  const clipId = useId();
  const cup = 'M16 40h88l-11 104c-.6 5.4-4.6 9-10 9H37c-5.4 0-9.4-3.6-10-9L16 40z';
  return (
    <svg className={className} viewBox="0 0 120 160" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <path d={cup} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path fill="#fbfaf4" d="M0 40h120v120H0z" />
        <path fill="#9ab955" data-part="matcha" d="M0 50C14 46 26 53 40 50C54 47 68 45 82 50C96 55 108 52 120 49L120 95C108 99 96 92 83 96C70 100 57 103 42 97C27 91 14 95 0 98Z" />
        <path fill="#c6d79a" opacity="0.7" data-part="foam" d="M0 93C14 90 27 97 42 93C56 89 68 91 82 95C96 99 108 96 120 93L120 101C108 105 95 101 82 99C69 97 56 102 42 102C28 102 14 96 0 100Z" />
        {strawberry && <path fill="#ec8a9b" data-part="berry" d="M0 128C12 125 24 131 38 128C52 125 66 123 80 127C94 131 108 130 120 127L120 160L0 160Z" />}
        <g data-part="ice" fill="#ffffff" fillOpacity="0.5" stroke="#1f2b1d" strokeOpacity="0.55" strokeWidth="1.6">
          <rect x="30" y="52" width="22" height="20" rx="4" transform="rotate(-12 41 62)" />
          <rect x="58" y="60" width="20" height="19" rx="4" transform="rotate(10 68 70)" />
          <rect x="40" y="78" width="18" height="17" rx="4" transform="rotate(4 49 86)" />
        </g>
        <path fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="4" strokeLinecap="round" d="M27 52l7 86" />
      </g>
      <g data-part="straw">
        <path stroke="#1f2b1d" strokeWidth="9" strokeLinecap="round" d="M86 4L70 92" />
        <path stroke="#df4f68" strokeWidth="5" strokeLinecap="round" d="M86 4L70 92" />
      </g>
      <path fill="none" stroke="#1f2b1d" strokeWidth="2.6" strokeLinejoin="round" d={cup} />
      <path fill="none" stroke="#1f2b1d" strokeWidth="2.6" strokeLinecap="round" d="M12 40h96" />
    </svg>
  );
}
