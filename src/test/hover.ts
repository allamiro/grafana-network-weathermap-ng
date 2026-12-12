import { act, fireEvent } from '@testing-library/react';

// Hovers like fireEvent.mouseMove, then lets the work the hover scheduled in
// microtasks finish inside act(). The link tooltip draws a uPlot graph, and
// uPlot sets the graph's cursor state in a microtask after it mounts; a plain
// fireEvent leaves that update to land after act() and React warns (#577).
export const hover = (target: Parameters<typeof fireEvent.mouseMove>[0], init?: MouseEventInit) =>
  act(async () => {
    fireEvent.mouseMove(target, init);
  });
