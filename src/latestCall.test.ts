// The functions the panel keeps for longer than one render (#722): made
// without a closure, so they keep no render alive, and still run the latest
// implementation.
import { useLayoutEffect, useRef } from 'react';
import { renderHook } from '@testing-library/react';
import {
  callsLatest,
  callsLatestMethod,
  listenerRemover,
  useBound,
  useCallsLatest,
  useCallsLatestMethods,
} from './latestCall';

describe('callsLatest', () => {
  test('runs what the ref holds when it is called, with the arguments, and returns its result', () => {
    const ref = { current: (a: number, b: number) => a + b };
    const stable = callsLatest(ref);
    expect(stable(2, 3)).toBe(5);
    ref.current = (a, b) => a * b;
    expect(stable(2, 3)).toBe(6);
  });

  test('is a bound function, not a closure: it holds the ref and nothing else', () => {
    const stable = callsLatest({ current: () => undefined });
    // A bound function has no prototype and a name that says so.
    expect(stable.name).toBe('bound callCurrent');
    expect(Object.prototype.hasOwnProperty.call(stable, 'prototype')).toBe(false);
  });
});

describe('callsLatestMethod', () => {
  test('runs the named method of what the ref holds when it is called', () => {
    const ref: { current: { greet: (name: string) => string; other: () => string } | null } = {
      current: { greet: (name) => `hello ${name}`, other: () => 'other' },
    };
    const greet = callsLatestMethod(ref, 'greet');
    expect(greet('a')).toBe('hello a');
    ref.current = { greet: (name) => `bye ${name}`, other: () => 'other' };
    expect(greet('a')).toBe('bye a');
    expect(greet.name).toBe('bound callCurrentMethod');
  });
});

describe('listenerRemover', () => {
  test('gives a cleanup that removes that listener, with its options, and no other', () => {
    const el = document.createElement('div');
    const captured = jest.fn();
    const bubbling = jest.fn();
    el.addEventListener('scroll', captured, true);
    el.addEventListener('scroll', bubbling);
    const cleanup = listenerRemover(el, 'scroll', captured, true);
    el.dispatchEvent(new Event('scroll'));
    expect(captured).toHaveBeenCalledTimes(1);
    expect(bubbling).toHaveBeenCalledTimes(1);
    cleanup();
    el.dispatchEvent(new Event('scroll'));
    expect(captured).toHaveBeenCalledTimes(1);
    expect(bubbling).toHaveBeenCalledTimes(2);
    expect(cleanup.name).toBe('bound removeListener');
  });
});

describe('the hooks', () => {
  test('useCallsLatest gives the same function on every render, and it runs the latest', () => {
    const { result, rerender } = renderHook(
      ({ step }: { step: number }) => {
        const add = (n: number) => n + step;
        const ref = useRef(add);
        useLayoutEffect(() => {
          ref.current = add;
        });
        return useCallsLatest(ref);
      },
      { initialProps: { step: 1 } }
    );
    const first = result.current;
    expect(first(10)).toBe(11);
    rerender({ step: 5 });
    expect(result.current).toBe(first);
    expect(first(10)).toBe(15);
    expect(first.name).toBe('bound callCurrent');
  });

  test('useCallsLatestMethods gives the same object of the named methods, and they run the latest', () => {
    type Impl = { double: (n: number) => number; name: () => string; unused: () => void };
    const { result, rerender } = renderHook(
      ({ factor }: { factor: number }) => {
        const ref = useRef<Impl | null>(null);
        useLayoutEffect(() => {
          ref.current = { double: (n) => n * factor, name: () => `x${factor}`, unused: () => undefined };
        });
        return useCallsLatestMethods(ref, ['double', 'name'] as const);
      },
      { initialProps: { factor: 2 } }
    );
    const first = result.current;
    expect(Object.keys(first)).toEqual(['double', 'name']);
    expect(first.double(4)).toBe(8);
    expect(first.name()).toBe('x2');
    rerender({ factor: 3 });
    expect(result.current).toBe(first);
    expect(first.double(4)).toBe(12);
    expect(first.name()).toBe('x3');
    expect(first.double.name).toBe('bound callCurrentMethod');
  });

  test('useBound gives the same function on every render, bound to the argument it was first given', () => {
    const join = (prefix: { current: string }, a: string, b: string) => `${prefix.current}:${a}:${b}`;
    const { result, rerender } = renderHook(() => {
      const ref = useRef('p');
      return useBound(join, ref);
    });
    const first = result.current;
    expect(first('a', 'b')).toBe('p:a:b');
    rerender();
    expect(result.current).toBe(first);
    expect(first.name).toBe('bound join');
  });
});
