import {containsPointer} from './window-state.mjs';

export function createHoverGate(setInteractive, showReveal) {
  let active;
  let reveal=null;

  function activate(value) {
    if (value===active) return;
    active=value;
    setInteractive(value);
  }
  function revealAt(point) {
    if (reveal?.x===point?.x && reveal?.y===point?.y) return;
    reveal=point;
    showReveal(point);
  }
  function reset() {
    activate(false);
    revealAt(null);
  }
  reset();
  return {
    get active(){return active;},
    reset,
    sample(bounds,point,{expanded=false,dragging=false,spacePressed=false}={}) {
      if (expanded || (active && dragging)) {
        activate(true);
        revealAt(null);
      } else if (!containsPointer(bounds,point)) {
        reset();
      } else {
        if (spacePressed) activate(true);
        revealAt(active ? null : {x:point.x-bounds.x,y:point.y-bounds.y});
      }
    },
  };
}
