import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '../lib/motion';
import MatchaCup from './MatchaCup';

// The Whisked ticket's drink, with some life in it. It's poured as the page opens: strawberry, then matcha over
// the ice, then the straw. Point at the ticket and the straw whisks it to one
// green, which then settles back into layers. At rest it's exactly MatchaCup's drawing, and nothing runs
const BOTTOM = 153;
const POUR = 1500; // ms
const WHISK = 1150;
const SETTLE = 2600;

const clamp = (value) => Math.min(Math.max(value, 0), 1);
const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
const easeInOut = (t) => (clamp(t) < 0.5 ? 4 * clamp(t) ** 3 : 1 - (-2 * clamp(t) + 2) ** 3 / 2);

export default function LivingCup({ className, cupRef }) {
  const holder = useRef(null);
  const drink = useRef(null);

  // Before the first paint, so the full cup never flashes ahead of the empty one
  useLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    drink.current = makeDrink(holder.current);
    // Not worth pouring where nobody sees it: behind a linked review, or in a background tab
    if (holder.current.offsetParent && !document.hidden) drink.current.pour();
    return () => drink.current.stop();
  }, []);

  useImperativeHandle(cupRef, () => ({ whisk: () => drink.current?.whisk() }), []);
  useEffect(() => {
    const cup = holder.current;
    const whisk = () => drink.current?.whisk();
    cup.addEventListener('click', whisk);
    return () => cup.removeEventListener('click', whisk);
  }, []);

  return (
    <span className={className} ref={holder}>
      <MatchaCup />
    </span>
  );
}

// Also poured in Whisked, where it's labeled
export function makeDrink(holder) {
  const part = (name) => holder.querySelector(`[data-part="${name}"]`);
  // Not every drink has strawberry
  const layers = ['matcha', 'foam', 'berry'].filter(part).map((name) => ({ name, path: part(name), rest: part(name).getAttribute('d') }));
  // Once it's whisked there are no layers, only this, from the matcha's surface to the bottom of the cup
  const blend = part('matcha').cloneNode();
  blend.removeAttribute('data-part');
  blend.setAttribute('fill', '#aec472');
  blend.setAttribute('opacity', '0');
  layers[layers.length - 1].path.after(blend);
  const ice = part('ice');
  const straw = part('straw');

  // The surface rocks like a real one: a slope and a ripple, each a spring that loses its swing
  const slope = { at: 0, speed: 0, pull: 95, drag: 2.6 };
  const ripple = { at: 0, speed: 0, pull: 260, drag: 4.2 };
  let pouredAt = null;
  let whiskedAt = null;
  let frame = null;
  let last = 0;

  const step = (spring, push, seconds) => {
    spring.speed += (push - spring.pull * spring.at - spring.drag * spring.speed) * seconds;
    spring.at += spring.speed * seconds;
  };

  const draw = (now) => {
    const seconds = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    const pour = pouredAt === null ? 1 : (now - pouredAt) / POUR;
    const sinceWhisk = whiskedAt === null ? Infinity : now - whiskedAt;
    const whisking = sinceWhisk < WHISK ? Math.sin((Math.PI * sinceWhisk) / WHISK) : 0;
    const turn = whisking && Math.sin((sinceWhisk / 1000) * 2 * Math.PI * 2.9);

    // The stream lands off center, so pouring sets the surface rocking too
    const stream = pour > 0.3 && pour < 0.8 ? 3.5 * Math.sin(pour * 26) : 0;
    step(slope, whisking * turn * 24 + stream, seconds);
    step(ripple, whisking * turn * 300 + stream * 24, seconds);

    // How far the layers are mixed: quickly under the whisk, slowly apart again
    const mixed = sinceWhisk < WHISK ? easeInOut(sinceWhisk / (WHISK * 0.8)) : 1 - easeInOut((sinceWhisk - WHISK) / SETTLE);
    const level = { berry: easeOut(pour / 0.45), matcha: easeOut((pour - 0.28) / 0.5), foam: easeOut((pour - 0.36) / 0.5) };
    const lift = (x, y) => {
      // The top moves the most, and the bottom hardly at all
      const loose = clamp((BOTTOM - y) / 100);
      return (slope.at * (x - 60) + ripple.at * Math.sin((x / 120) * Math.PI * 3)) * loose;
    };
    layers.forEach(({ name, path, rest }) => {
      path.setAttribute(
        'd',
        rest.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, px, py) => {
          const x = Number(px);
          const y = Number(py);
          // Matcha is poured from the top, so it pools on what's below before it rises
          const floor = name === 'berry' ? BOTTOM + 8 : 97;
          return `${x} ${(floor + (y - floor) * level[name] + lift(x, y)).toFixed(2)}`;
        })
      );
    });
    blend.setAttribute('d', `${part('matcha').getAttribute('d').split('L')[0]}L120 161L0 161Z`);
    blend.setAttribute('opacity', mixed.toFixed(3));

    const float = easeOut((pour - 0.3) / 0.55);
    ice.setAttribute('transform', `translate(0 ${((1 - float) * 58 + lift(48, 60) * 0.8).toFixed(2)}) rotate(${(slope.at * 40).toFixed(2)} 54 74)`);
    // The straw drops in last, and leans on the rim as it stirs
    const drop = pouredAt === null ? 1 : easeOut((pour - 0.72) / 0.28);
    straw.setAttribute('transform', `translate(${((1 - drop) * 6).toFixed(2)} ${((1 - drop) * -34).toFixed(2)}) rotate(${(whisking * turn * 9).toFixed(2)} 80 38)`);
    straw.setAttribute('opacity', clamp(drop * 3).toFixed(2));

    const still = [slope, ripple].every(({ at, speed }) => Math.abs(at) < 0.002 && Math.abs(speed) < 0.02);
    if (pour >= 1 && sinceWhisk > WHISK + SETTLE && still) return rest();
    frame = requestAnimationFrame(draw);
  };

  const rest = () => {
    frame = null;
    pouredAt = null;
    whiskedAt = null;
    [slope, ripple].forEach((spring) => Object.assign(spring, { at: 0, speed: 0 }));
    layers.forEach(({ path, rest: d }) => path.setAttribute('d', d));
    blend.setAttribute('opacity', '0');
    [ice, straw].forEach((element) => element.removeAttribute('transform'));
    straw.removeAttribute('opacity');
  };
  const start = () => {
    if (frame !== null) return;
    last = performance.now();
    draw(last);
  };

  return {
    pour() {
      pouredAt = performance.now();
      start();
    },
    whisk() {
      // One whisk at a time, and not before it's poured
      if (pouredAt !== null && performance.now() - pouredAt < POUR) return;
      if (whiskedAt !== null && performance.now() - whiskedAt < WHISK) return;
      whiskedAt = performance.now();
      start();
    },
    stop() {
      if (frame !== null) cancelAnimationFrame(frame);
      rest();
      blend.remove();
    },
  };
}
