// Functions the panel keeps longer than one render, made without a closure.
//
// A function made in a component's render keeps that render's whole scope
// alive for as long as the function is kept: every variable any closure of
// the render reads, the render's data update included (#722). A listener, a
// stable callback or an effect's cleanup kept across data refreshes therefore
// kept the data update of the render that made it: 45 MB on a 500-node map.
// A bound function holds only its target and its arguments, so these are made
// with bind, from functions declared here.
//
// In a render they are made through the hooks below, once per component. The
// hooks take the ref as an argument, which a render may do with a ref; it
// may not hand one to any other function.
import { useState } from 'react';

function callCurrent(ref: { readonly current: (...args: unknown[]) => unknown }, ...args: unknown[]): unknown {
  return ref.current(...args);
}

/** A stable function that runs whatever `ref` holds when it is called. */
export const callsLatest = <A extends unknown[], R>(ref: {
  readonly current: (...args: A) => R;
}): ((...args: A) => R) =>
  callCurrent.bind(null, ref as { readonly current: (...args: unknown[]) => unknown }) as unknown as (...args: A) => R;

function callCurrentMethod(
  ref: { readonly current: Record<string, (...args: unknown[]) => unknown> | null },
  key: string,
  ...args: unknown[]
): unknown {
  return ref.current![key](...args);
}

/**
 * A stable function that runs the method `key` of whatever object `ref`
 * holds when it is called.
 */
export const callsLatestMethod = <T, K extends keyof T>(ref: { readonly current: T | null }, key: K): T[K] =>
  callCurrentMethod.bind(
    null,
    ref as unknown as { readonly current: Record<string, (...args: unknown[]) => unknown> | null },
    key as string
  ) as unknown as T[K];

function removeListener(
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | EventListenerOptions
) {
  target.removeEventListener(type, listener, options);
}

/**
 * An effect's cleanup that removes a listener. Returned from the effect as a
 * bound function, it keeps only the target and the listener, not the render
 * that ran the effect.
 */
export const listenerRemover = (
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | EventListenerOptions
): (() => void) => removeListener.bind(null, target, type, listener, options);

/**
 * `callsLatest(ref)`, made once: the same function for as long as the
 * component is mounted.
 */
export function useCallsLatest<A extends unknown[], R>(target: {
  readonly current: (...args: A) => R;
}): (...args: A) => R {
  const [stable] = useState(() => callsLatest(target));
  return stable;
}

/**
 * An object of `callsLatestMethod(ref, key)` for each of `keys`, made once:
 * the same object and functions for as long as the component is mounted.
 */
export function useCallsLatestMethods<T, K extends keyof T>(
  target: { readonly current: T | null },
  keys: readonly K[]
): Pick<T, K> {
  const [stable] = useState(() => {
    const methods = {} as Pick<T, K>;
    keys.forEach((key) => {
      methods[key] = callsLatestMethod(target, key);
    });
    return methods;
  });
  return stable;
}

/**
 * `fn` bound to `arg`, made once: the same function for as long as the
 * component is mounted. `fn` must be declared outside the component.
 */
export function useBound<T, A extends unknown[], R>(fn: (arg: T, ...args: A) => R, arg: T): (...args: A) => R {
  const [stable] = useState(() => fn.bind(null, arg) as (...args: A) => R);
  return stable;
}
