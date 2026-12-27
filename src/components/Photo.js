import { useCallback } from 'react';

// A list photo that fades in once all of it has arrived, instead of filling in from a blurry strip.
// One that's already there (from the browser's cache) shows at once
export default function Photo({ src }) {
  const ref = useCallback((img) => {
    if (img?.complete) img.classList.add('photo--ready');
  }, []);
  const show = (event) => {
    event.currentTarget.classList.add('photo--ready', 'photo--fades');
  };
  return <img ref={ref} className="photo" src={src} alt="" loading="lazy" decoding="async" onLoad={show} onError={show} />;
}
