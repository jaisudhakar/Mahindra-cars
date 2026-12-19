// A tiny shared store: the chosen paint per car, the sound switch and the car in focus.
// Every section reads the paint from here, so a colour picked once follows the car down the page.
import { CARS } from './data/cars.js';

const state = {
  paint: Object.fromEntries(CARS.map((c) => [c.id, 0])),
  sound: false,
  focus: 0,
};
const subs = new Set();

export const store = {
  get: () => state,
  paintOf(car) {
    const c = typeof car === 'string' ? CARS.find((x) => x.id === car) : car;
    return c.paints[state.paint[c.id]] || c.paints[0];
  },
  setPaint(id, index) {
    state.paint[id] = index;
    emit({ type: 'paint', id, index });
  },
  setSound(on) {
    state.sound = on;
    emit({ type: 'sound', on });
  },
  setFocus(i) {
    state.focus = i;
    emit({ type: 'focus', index: i });
  },
  on(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
};
function emit(e) {
  for (const fn of subs) fn(e, state);
}
