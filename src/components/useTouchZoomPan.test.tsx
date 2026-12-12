// useTouchZoomPan is the touch (and Safari trackpad) side of View Mode Zoom &
// Pan (#573). These pin the touch rules it shares with useNodeDrag: fingers
// are followed by identifier, every touchmove of a gesture is cancelled, and a
// finger lifting elsewhere neither ends nor jolts the gesture.
import React, { useRef } from 'react';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useTouchZoomPan, ZoomPanStep } from './useTouchZoomPan';

const Map = (props: { enabled: boolean; onStep: jest.Mock; onEnd: jest.Mock; onDoubleTap: jest.Mock }) => {
  const ref = useRef<SVGSVGElement>(null);
  useTouchZoomPan({ ref, ...props });
  return (
    <svg ref={ref} data-testid="map">
      <rect width={10} height={10} />
    </svg>
  );
};

const setup = (enabled = true, strict = false) => {
  const handlers = {
    onStep: jest.fn<void, [ZoomPanStep]>(),
    onEnd: jest.fn<void, []>(),
    onDoubleTap: jest.fn<void, []>(),
  };
  const ui = (on: boolean) => {
    const map = <Map enabled={on} {...handlers} />;
    return strict ? <React.StrictMode>{map}</React.StrictMode> : map;
  };
  const utils = render(ui(enabled));
  const rerender = (on: boolean) => utils.rerender(ui(on));
  return { ...handlers, ...utils, rerender, map: screen.getByTestId('map') };
};

const steps = (fn: jest.Mock) => fn.mock.calls.map(([s]) => s);

// A real browser lists the fingers that changed in changedTouches and every
// finger on the screen in touches, each with a stable identifier. The tests
// give both, so code that reads the wrong list fails.
const finger = (identifier: number, clientX: number, clientY: number) => ({ identifier, clientX, clientY });
type Finger = ReturnType<typeof finger>;
// The time each event happened at, as Event.timeStamp. jsdom stamps events with
// its own clock, which a test can't move, so the double-tap tests set it.
let clock: number | undefined;
const fire = (target: Element | Document, ev: Event) => {
  if (clock !== undefined) {
    Object.defineProperty(ev, 'timeStamp', { value: clock });
  }
  return fireEvent(target, ev);
};
const down = (target: Element, touches: Finger[], changed: Finger[]) =>
  fire(target, createEvent.touchStart(target, { touches, changedTouches: changed }));
const move = (touches: Finger[], changed: Finger[]) =>
  fire(document, createEvent.touchMove(document, { touches, changedTouches: changed }));
const up = (touches: Finger[], changed: Finger[]) =>
  fire(document, createEvent.touchEnd(document, { touches, changedTouches: changed }));

describe('one finger', () => {
  test('pans: each move reports where the finger was and where it is now', () => {
    const { onStep, onEnd, map } = setup();
    // Not cancelled: a tap must still make the mouse events that open a tooltip.
    expect(down(map, [finger(7, 10, 10)], [finger(7, 10, 10)])).toBe(true);
    // Cancelled: the page doesn't scroll under the finger.
    expect(move([finger(7, 25, 4)], [finger(7, 25, 4)])).toBe(false);
    move([finger(7, 30, 10)], [finger(7, 30, 10)]);
    up([], [finger(7, 30, 10)]);

    expect(steps(onStep)).toEqual([
      { from: { x: 10, y: 10 }, to: { x: 25, y: 4 }, scale: 1 },
      { from: { x: 25, y: 4 }, to: { x: 30, y: 10 }, scale: 1 },
    ]);
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Ended: later moves are the page's again.
    expect(move([finger(7, 50, 50)], [finger(7, 50, 50)])).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(2);
  });

  test('follows the finger that touched the map, not touches[0]', () => {
    const { onStep, onEnd, map } = setup();
    // Finger 1 is already down off the map, so it is touches[0]; finger 2
    // starts the gesture on the map.
    down(map, [finger(1, 500, 500), finger(2, 10, 10)], [finger(2, 10, 10)]);

    // Both move: the map follows finger 2 only, and it is a pan, not a pinch.
    move([finger(1, 600, 650), finger(2, 30, 20)], [finger(1, 600, 650), finger(2, 30, 20)]);
    // Only finger 1 moves: no step, but the page doesn't scroll or zoom either.
    expect(move([finger(1, 700, 700), finger(2, 30, 20)], [finger(1, 700, 700)])).toBe(false);
    expect(steps(onStep)).toEqual([{ from: { x: 10, y: 10 }, to: { x: 30, y: 20 }, scale: 1 }]);

    // Finger 1 lifting doesn't end the gesture.
    up([finger(2, 30, 20)], [finger(1, 700, 700)]);
    expect(onEnd).not.toHaveBeenCalled();
    move([finger(2, 35, 20)], [finger(2, 35, 20)]);
    expect(onStep).toHaveBeenCalledTimes(2);

    up([], [finger(2, 35, 20)]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  test('touchcancel ends the gesture', () => {
    const { onStep, onEnd, map } = setup();
    down(map, [finger(3, 10, 10)], [finger(3, 10, 10)]);
    fireEvent.touchCancel(document, { touches: [], changedTouches: [finger(3, 10, 10)] });
    expect(onEnd).toHaveBeenCalledTimes(1);
    move([finger(3, 40, 40)], [finger(3, 40, 40)]);
    expect(onStep).not.toHaveBeenCalled();
  });
});

describe('two fingers', () => {
  const pinchStart = (map: Element) => {
    down(map, [finger(1, 100, 100)], [finger(1, 100, 100)]);
    down(map, [finger(1, 100, 100), finger(2, 200, 100)], [finger(2, 200, 100)]);
  };

  test('pinch around their midpoint, and the landing finger moves nothing', () => {
    const { onStep, map } = setup();
    pinchStart(map);
    expect(onStep).not.toHaveBeenCalled();

    // Spread from 100 to 200 px apart, around the same midpoint.
    const spread = [finger(1, 50, 100), finger(2, 250, 100)];
    expect(move(spread, spread)).toBe(false);
    // Only finger 2 moves on: the midpoint follows it, and the spread grows by half.
    move([finger(1, 50, 100), finger(2, 350, 100)], [finger(2, 350, 100)]);

    expect(steps(onStep)).toEqual([
      { from: { x: 150, y: 100 }, to: { x: 150, y: 100 }, scale: 2 },
      { from: { x: 150, y: 100 }, to: { x: 200, y: 100 }, scale: 1.5 },
    ]);
  });

  test('a finger lifting mid-pinch leaves the other panning from where it is', () => {
    const { onStep, onEnd, map } = setup();
    pinchStart(map);
    const spread = [finger(1, 50, 100), finger(2, 250, 100)];
    move(spread, spread);

    // Finger 1 lifts: the gesture goes on with finger 2.
    up([finger(2, 250, 100)], [finger(1, 50, 100)]);
    expect(onEnd).not.toHaveBeenCalled();

    // The next step starts at finger 2, not at the old midpoint, so the map
    // doesn't jump; one finger can't zoom.
    move([finger(2, 280, 130)], [finger(2, 280, 130)]);
    expect(steps(onStep).slice(1)).toEqual([{ from: { x: 250, y: 100 }, to: { x: 280, y: 130 }, scale: 1 }]);

    // Finger 1 coming back down on the map pinches again, from here.
    down(map, [finger(2, 280, 130), finger(1, 180, 130)], [finger(1, 180, 130)]);
    move([finger(2, 330, 130), finger(1, 130, 130)], [finger(2, 330, 130), finger(1, 130, 130)]);
    expect(steps(onStep).slice(2)).toEqual([{ from: { x: 230, y: 130 }, to: { x: 230, y: 130 }, scale: 2 }]);

    up([finger(1, 130, 130)], [finger(2, 330, 130)]);
    up([], [finger(1, 130, 130)]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  test('both fingers lifting together end the gesture once', () => {
    const { onEnd, map } = setup();
    pinchStart(map);
    up([], [finger(1, 100, 100), finger(2, 200, 100)]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  test('a third finger neither joins the pinch nor ends it', () => {
    const { onStep, onEnd, map } = setup();
    pinchStart(map);
    down(map, [finger(1, 100, 100), finger(2, 200, 100), finger(3, 300, 300)], [finger(3, 300, 300)]);
    expect(move([finger(1, 100, 100), finger(2, 200, 100), finger(3, 400, 400)], [finger(3, 400, 400)])).toBe(false);
    up([finger(1, 100, 100), finger(2, 200, 100)], [finger(3, 400, 400)]);
    expect(onStep).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });
});

describe('double tap', () => {
  beforeEach(() => (clock = 1000));
  afterEach(() => (clock = undefined));
  const wait = (ms: number) => (clock! += ms);

  const tap = (map: Element, x: number, y: number, id = 1, holdMs = 50) => {
    down(map, [finger(id, x, y)], [finger(id, x, y)]);
    wait(holdMs);
    up([], [finger(id, x, y)]);
  };

  test('two quick taps in one place reset the view', () => {
    const { onDoubleTap, map } = setup();
    tap(map, 100, 100);
    wait(150);
    tap(map, 110, 95, 2);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);

    // A third tap starts a new pair rather than completing another.
    wait(150);
    tap(map, 110, 95, 3);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['too far apart in time', 400, { x: 100, y: 100 }],
    ['too far apart on the map', 150, { x: 200, y: 100 }],
  ])('taps %s are two taps', (_, gap, second) => {
    const { onDoubleTap, map } = setup();
    tap(map, 100, 100);
    wait(gap);
    tap(map, second.x, second.y, 2);
    expect(onDoubleTap).not.toHaveBeenCalled();
  });

  test('a drag or a long press is not a tap', () => {
    const { onDoubleTap, map } = setup();
    down(map, [finger(1, 100, 100)], [finger(1, 100, 100)]);
    move([finger(1, 140, 100)], [finger(1, 140, 100)]);
    move([finger(1, 100, 100)], [finger(1, 100, 100)]);
    up([], [finger(1, 100, 100)]);
    wait(100);
    tap(map, 100, 100, 2);
    expect(onDoubleTap).not.toHaveBeenCalled();

    wait(100);
    tap(map, 100, 100, 3, 800);
    wait(100);
    tap(map, 100, 100, 4);
    expect(onDoubleTap).not.toHaveBeenCalled();
  });
});

// Safari reports a trackpad pinch as GestureEvents: scale is the total since
// gesturestart, and clientX/Y the pinch centre. jsdom has no GestureEvent.
const gesture = (target: Element, type: string, scale: number, clientX = 0, clientY = 0) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { scale, clientX, clientY });
  return target.dispatchEvent(e);
};

describe('Safari trackpad pinch', () => {
  test('zooms through the same steps, and the page doesn’t zoom', () => {
    const { onStep, onEnd, map } = setup();
    expect(gesture(map, 'gesturestart', 1, 100, 80)).toBe(false);
    expect(gesture(map, 'gesturechange', 1.5, 100, 80)).toBe(false);
    expect(gesture(map, 'gesturechange', 3, 120, 80)).toBe(false);
    expect(gesture(map, 'gestureend', 3, 120, 80)).toBe(false);

    expect(steps(onStep)).toEqual([
      { from: { x: 100, y: 80 }, to: { x: 100, y: 80 }, scale: 1.5 },
      { from: { x: 100, y: 80 }, to: { x: 120, y: 80 }, scale: 2 },
    ]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  // iOS sends gesture events alongside the touch events of a two-finger
  // touch: touchstart for the first finger, gesturestart, then touchstart for
  // the second. The touches drive the pinch; the gesture events only stop the
  // page zooming.
  test.each([
    ['in the order iOS sends them', ['touch 1', 'gesturestart', 'touch 2']],
    ['when the gesture starts before the touches reach the map', ['gesturestart', 'touch 1', 'touch 2']],
  ])('on iOS, a pinch zooms once, %s', (_, order) => {
    const { onStep, map } = setup();
    for (const event of order) {
      if (event === 'gesturestart') {
        expect(gesture(map, 'gesturestart', 1, 150, 100)).toBe(false);
      } else if (event === 'touch 1') {
        down(map, [finger(1, 100, 100)], [finger(1, 100, 100)]);
      } else {
        down(map, [finger(1, 100, 100), finger(2, 200, 100)], [finger(2, 200, 100)]);
      }
    }
    const spread = [finger(1, 50, 100), finger(2, 250, 100)];
    move(spread, spread);
    expect(gesture(map, 'gesturechange', 2, 150, 100)).toBe(false);

    // One step, from the touches: the gesture event didn't zoom a second time.
    expect(steps(onStep)).toEqual([{ from: { x: 150, y: 100 }, to: { x: 150, y: 100 }, scale: 2 }]);
  });
});

describe('when off', () => {
  test('nothing is bound, so touches and pinches belong to the page', () => {
    const { onStep, map } = setup(false);
    expect(down(map, [finger(1, 10, 10)], [finger(1, 10, 10)])).toBe(true);
    expect(move([finger(1, 40, 40)], [finger(1, 40, 40)])).toBe(true);
    up([], [finger(1, 40, 40)]);
    expect(gesture(map, 'gesturestart', 1)).toBe(true);
    expect(gesture(map, 'gesturechange', 2)).toBe(true);
    expect(onStep).not.toHaveBeenCalled();
  });

  test('turning it off mid-gesture lets the page have the fingers again', () => {
    const { onStep, onEnd, map, rerender } = setup();
    down(map, [finger(1, 10, 10)], [finger(1, 10, 10)]);
    rerender(false);
    // Ended, so the next gesture doesn't carry on from this one.
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(move([finger(1, 40, 40)], [finger(1, 40, 40)])).toBe(true);
    expect(onStep).not.toHaveBeenCalled();

    rerender(true);
    down(map, [finger(2, 10, 10)], [finger(2, 10, 10)]);
    expect(move([finger(2, 20, 10)], [finger(2, 20, 10)])).toBe(false);
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  test('unmounting mid-gesture removes its document listeners', () => {
    const { onStep, map, unmount } = setup();
    down(map, [finger(1, 10, 10)], [finger(1, 10, 10)]);
    unmount();
    expect(move([finger(1, 40, 40)], [finger(1, 40, 40)])).toBe(true);
    expect(onStep).not.toHaveBeenCalled();
  });
});

// StrictMode (React's development mode) mounts every component, unmounts it
// and mounts it again on the same element. The second mount must bind again.
describe('in React StrictMode', () => {
  test('touch and trackpad gestures still work after the remount', () => {
    const { onStep, onEnd, map, rerender } = setup(true, true);
    down(map, [finger(1, 10, 10)], [finger(1, 10, 10)]);
    expect(move([finger(1, 30, 10)], [finger(1, 30, 10)])).toBe(false);
    up([], [finger(1, 30, 10)]);
    expect(gesture(map, 'gesturestart', 1, 100, 80)).toBe(false);
    expect(gesture(map, 'gesturechange', 2, 100, 80)).toBe(false);
    gesture(map, 'gestureend', 2, 100, 80);

    expect(steps(onStep)).toEqual([
      { from: { x: 10, y: 10 }, to: { x: 30, y: 10 }, scale: 1 },
      { from: { x: 100, y: 80 }, to: { x: 100, y: 80 }, scale: 2 },
    ]);
    expect(onEnd).toHaveBeenCalledTimes(2);

    // Off and on again, still in StrictMode: bound once, so one step a move.
    rerender(false);
    rerender(true);
    down(map, [finger(2, 10, 10)], [finger(2, 10, 10)]);
    expect(move([finger(2, 20, 10)], [finger(2, 20, 10)])).toBe(false);
    expect(onStep).toHaveBeenCalledTimes(3);
  });
});
