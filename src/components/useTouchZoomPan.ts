import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { callsLatestMethod } from '../latestCall';

export type Point = { x: number; y: number };

/**
 * One step of a touch or trackpad gesture, since the previous step, in client
 * pixels. Steps compose: applying each in turn gives the whole gesture, so a
 * finger landing or lifting mid-gesture continues it without a jump.
 */
export interface ZoomPanStep {
  /** The gesture's centre at the previous step: the finger, or the midpoint of two. */
  from: Point;
  /** The gesture's centre now. */
  to: Point;
  /** How far the fingers spread since the previous step: above 1 is apart (zoom in). 1 for one finger. */
  scale: number;
}

interface Options {
  /** The element a gesture starts on; touchstart and Safari's gesture events are bound to it. */
  ref: RefObject<Element | null>;
  /** Off: nothing is bound, so touches scroll and zoom the page exactly as before. */
  enabled: boolean;
  onStep: (step: ZoomPanStep) => void;
  /** The last finger lifted, or a Safari trackpad pinch ended. */
  onEnd: () => void;
  onDoubleTap: () => void;
}

type Finger = { id: number; x: number; y: number };
type Tap = { x: number; y: number; at: number };

/** A tap moves less than this, in client pixels. */
const TAP_SLOP = 10;
/** A press held longer than this is not a tap. */
const TAP_MAX_MS = 500;
/** The second tap of a double tap starts within this of the first one ending. */
const DOUBLE_TAP_MS = 300;
/** ...and this close to it. */
const DOUBLE_TAP_SLOP = 30;
/** Fingers closer than this can't measure a pinch: the ratio would blow up. */
const MIN_SPREAD = 1;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The centre of the tracked fingers, and their spread (0 for one finger). */
const measure = (fingers: Finger[]) => {
  if (fingers.length < 2) {
    return { mid: { x: fingers[0].x, y: fingers[0].y }, spread: 0 };
  }
  const [a, b] = fingers;
  return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: distance(a, b) };
};

/** A finger from a TouchList, by identifier. */
const findTouch = (list: TouchList, id: number): Touch | undefined => Array.from(list).find((t) => t.identifier === id);

/**
 * Safari's GestureEvent (macOS trackpad pinch, and iOS alongside touch
 * events). Not in the DOM typings: only WebKit has it.
 */
type GestureEventLike = Event & { scale: number; clientX: number; clientY: number };

/**
 * Touch pan and pinch zoom for a view-mode map (#573), with the same rules as
 * useNodeDrag's touch drag:
 *
 * - a gesture starts on a touchstart on the element, and follows the fingers
 *   that started on it, by identifier (from changedTouches), never touches[0];
 * - one finger pans; a second finger on the element turns it into a pinch
 *   around the two fingers' midpoint; further fingers are ignored;
 * - a finger lifting (changedTouches of touchend/touchcancel) ends the gesture
 *   only when it was the last one; if one is left, it carries on panning from
 *   where it is, without a jump;
 * - every touchmove while a gesture runs is cancelled, whichever finger it is
 *   for, so no finger scrolls or pinch-zooms the page;
 * - a double tap calls onDoubleTap, like double-click with a mouse.
 *
 * Unlike a node drag, touchstart is not cancelled: a tap must still produce the
 * mouse events that open a link or node tooltip.
 *
 * Safari on a Mac reports a trackpad pinch as gesturestart/gesturechange
 * events rather than Ctrl+wheel; they go through the same onStep. On iOS those
 * events come alongside the touch events, so they are cancelled (to stop the
 * page zooming) but not applied twice.
 *
 * React registers touch listeners as passive, where preventDefault is ignored,
 * so every listener here is bound natively with passive: false.
 */
export function useTouchZoomPan({ ref, enabled, onStep, onEnd, onDoubleTap }: Options) {
  // Latest handlers without re-binding listeners mid-gesture.
  const handlers = useRef({ onStep, onEnd, onDoubleTap });
  useLayoutEffect(() => {
    handlers.current = { onStep, onEnd, onDoubleTap };
  });

  // The running touch gesture, and how to remove its document listeners.
  const gesture = useRef<{
    fingers: Finger[];
    last: { mid: Point; spread: number };
    tap: Tap | null;
    stop: () => void;
  } | null>(null);
  const lastTap = useRef<Tap | null>(null);
  // A Safari trackpad pinch: the scale and centre at its previous event.
  const trackpad = useRef<{ scale: number; at: Point } | null>(null);
  // The element the listeners are on now, and how to take them off.
  const bound = useRef<{ el: Element; unbind: () => void } | null>(null);

  const startTouch = (e: TouchEvent) => {
    let g = gesture.current;
    if (!g) {
      const first = e.changedTouches[0];
      if (!first) {
        return;
      }
      const doc = (e.target as Node | null)?.ownerDocument ?? document;
      const move = (ev: Event) => moveTouch(ev as TouchEvent);
      const end = (ev: Event) => endTouch(ev as TouchEvent);
      doc.addEventListener('touchmove', move, { passive: false });
      doc.addEventListener('touchend', end);
      doc.addEventListener('touchcancel', end);
      g = {
        fingers: [],
        last: { mid: { x: first.clientX, y: first.clientY }, spread: 0 },
        // Where and when a possible tap started.
        tap: { x: first.clientX, y: first.clientY, at: e.timeStamp },
        stop: () => {
          doc.removeEventListener('touchmove', move);
          doc.removeEventListener('touchend', end);
          doc.removeEventListener('touchcancel', end);
        },
      };
      gesture.current = g;
    }
    for (const t of Array.from(e.changedTouches)) {
      if (g.fingers.length < 2 && !g.fingers.some((f) => f.id === t.identifier)) {
        g.fingers.push({ id: t.identifier, x: t.clientX, y: t.clientY });
      }
    }
    // A new finger set: the next step measures from here, so the map doesn't
    // jump to account for where the new finger landed.
    g.last = measure(g.fingers);
    if (g.fingers.length > 1) {
      g.tap = null;
    }
  };

  const moveTouch = (e: TouchEvent) => {
    const g = gesture.current;
    if (!g) {
      return;
    }
    // No finger may scroll or pinch-zoom the page while the gesture runs, so
    // cancel every touchmove before deciding whether it moves the map.
    e.preventDefault();
    let moved = false;
    for (const f of g.fingers) {
      const t = findTouch(e.changedTouches, f.id);
      if (t) {
        f.x = t.clientX;
        f.y = t.clientY;
        moved = true;
      }
    }
    if (!moved) {
      return;
    }
    if (g.tap && distance(g.fingers[0], g.tap) > TAP_SLOP) {
      g.tap = null;
    }
    const next = measure(g.fingers);
    const scale =
      g.fingers.length > 1 && g.last.spread >= MIN_SPREAD && next.spread >= MIN_SPREAD
        ? next.spread / g.last.spread
        : 1;
    const step = { from: g.last.mid, to: next.mid, scale };
    g.last = next;
    handlers.current.onStep(step);
  };

  const endTouch = (e: TouchEvent) => {
    const g = gesture.current;
    if (!g) {
      return;
    }
    // Only the gesture's own fingers lifting count, read from changedTouches:
    // a finger lifting elsewhere doesn't end it.
    const remaining = g.fingers.filter((f) => !findTouch(e.changedTouches, f.id));
    if (remaining.length === g.fingers.length) {
      return;
    }
    g.fingers = remaining;
    if (remaining.length > 0) {
      // One finger left: it carries on panning from where it is now.
      g.last = measure(remaining);
      return;
    }
    g.stop();
    gesture.current = null;
    handlers.current.onEnd();

    const tap = g.tap;
    const now = e.timeStamp;
    if (e.type !== 'touchend' || !tap || now - tap.at > TAP_MAX_MS) {
      lastTap.current = null;
      return;
    }
    const prev = lastTap.current;
    if (prev && tap.at - prev.at <= DOUBLE_TAP_MS && distance(prev, tap) <= DOUBLE_TAP_SLOP) {
      lastTap.current = null;
      handlers.current.onDoubleTap();
      return;
    }
    // Remember when this tap ended: the next one has to start soon after.
    lastTap.current = { x: tap.x, y: tap.y, at: now };
  };

  const gestureStart = (e: GestureEventLike) => {
    e.preventDefault();
    if (gesture.current) {
      // iOS: the fingers' own touch events drive this pinch.
      return;
    }
    trackpad.current = { scale: 1, at: gesturePoint(e) };
  };

  const gestureChange = (e: GestureEventLike) => {
    e.preventDefault();
    const prev = trackpad.current;
    if (gesture.current || !prev || !(e.scale > 0)) {
      return;
    }
    const to = gesturePoint(e, prev.at);
    trackpad.current = { scale: e.scale, at: to };
    handlers.current.onStep({ from: prev.at, to, scale: e.scale / prev.scale });
  };

  const gestureEnd = (e: GestureEventLike) => {
    e.preventDefault();
    if (trackpad.current) {
      trackpad.current = null;
      handlers.current.onEnd();
    }
  };

  // What the element's listeners run: this render's implementation.
  type TouchImpl = {
    startTouch: (e: TouchEvent) => void;
    gestureStart: (e: GestureEventLike) => void;
    gestureChange: (e: GestureEventLike) => void;
    gestureEnd: (e: GestureEventLike) => void;
  };
  const impl = useRef<TouchImpl | null>(null);
  useLayoutEffect(() => {
    impl.current = { startTouch, gestureStart, gestureChange, gestureEnd };
  });

  const release = () => {
    bound.current?.unbind();
    bound.current = null;
    const running = gesture.current || trackpad.current;
    gesture.current?.stop();
    gesture.current = null;
    trackpad.current = null;
    lastTap.current = null;
    // Turned off mid-gesture: end it, so the next one starts from the view
    // as it is rather than from where this one left off.
    if (running) {
      handlers.current.onEnd();
    }
  };

  // Bind to the element while enabled, re-binding if the element is replaced.
  // Checked after every render, which costs a comparison when nothing changed.
  useEffect(() => {
    const el = enabled ? ref.current : null;
    if (bound.current?.el === el) {
      return;
    }
    release();
    if (!el) {
      return;
    }
    // The listeners stay on the element across renders, so they are bound
    // functions that run the latest implementation, not closures made here:
    // a closure would keep the render that bound it, and through its handlers
    // the panel's data update of that render (#722).
    const listener = (key: keyof TouchImpl) => callsLatestMethod(impl, key) as unknown as (e: Event) => void;
    const listeners: Listeners = [
      ['touchstart', listener('startTouch')],
      ['gesturestart', listener('gestureStart')],
      ['gesturechange', listener('gestureChange')],
      ['gestureend', listener('gestureEnd')],
    ];
    listeners.forEach(([type, fn]) => el.addEventListener(type, fn, { passive: false }));
    bound.current = { el, unbind: removeListeners.bind(null, el, listeners) };
  });
  // Unmounting mid-gesture must not leave document listeners behind. The refs
  // are cleared too: StrictMode unmounts and mounts again on the same element,
  // and the binding effect must then bind afresh, not find it "already bound".
  // Bound, like the listeners: it is kept until the panel unmounts.
  useEffect(() => releaseAll.bind(null, bound, gesture, trackpad), []);
}

type Listeners = Array<[string, (e: Event) => void]>;

function removeListeners(el: Element, listeners: Listeners) {
  listeners.forEach(([type, fn]) => el.removeEventListener(type, fn));
}

function releaseAll(
  bound: { current: { el: Element; unbind: () => void } | null },
  gesture: { current: { stop: () => void } | null },
  trackpad: { current: unknown }
) {
  bound.current?.unbind();
  bound.current = null;
  gesture.current?.stop();
  gesture.current = null;
  trackpad.current = null;
}

/** A gesture event's centre, or the previous one if Safari didn't give one. */
function gesturePoint(e: GestureEventLike, fallback: Point = { x: 0, y: 0 }): Point {
  return Number.isFinite(e.clientX) && Number.isFinite(e.clientY) ? { x: e.clientX, y: e.clientY } : fallback;
}
