// Background image sources (#344): linked URLs, embedded data: URIs, the
// edit-mode failure notice, and the hostile-input boundary.
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const SVG_URI = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';

const renderPanel = (mutate?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  mutate?.(wm);
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    transparent: false,
    width: 600,
    height: 400,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  // `props` is handed back so a test can re-render the SAME instance with a
  // FRESH element — passing the identical element object back to rerender()
  // lets React bail out, and nothing re-reads the edit-mode flag.
  return { ...render(<WeathermapPanel {...props} />), props };
};

const withBackground = (url: string, attachToCanvas: boolean) => (wm: Weathermap) => {
  wm.settings.panel.backgroundImage = { url, fit: 'contain', attachToCanvas };
};

// The CSS (fixed) path sets background-image on the map's <svg>. Read it from
// the element and drop quotes: jsdom 26 serializes url("..."), jsdom 20 url(...).
const cssBackground = (container: HTMLElement) =>
  (container.querySelector('svg[id^="nw-"]') as SVGSVGElement).style.backgroundImage.replace(/["']/g, '');

describe('background image sources (#344)', () => {
  test('an embedded data URI renders on the canvas path', () => {
    const { container } = renderPanel(withBackground(SVG_URI, true));
    const image = container.querySelector('svg image');
    expect(image).not.toBeNull();
    expect(image!.getAttribute('href')).toBe(SVG_URI);
  });

  test('an embedded data URI renders on the CSS (fixed) path', () => {
    const { container } = renderPanel(withBackground(PNG, false));
    expect(cssBackground(container)).toBe(`url(${PNG})`);
  });

  test('a linked URL still works on both paths, unchanged', () => {
    const url = 'https://example.com/rack.svg';
    const canvas = renderPanel(withBackground(url, true));
    expect(canvas.container.querySelector('svg image')!.getAttribute('href')).toBe(url);
    const fixed = renderPanel(withBackground(url, false));
    expect(cssBackground(fixed.container)).toBe(`url(${url})`);
  });

  test.each([
    ['a script data URI', 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a non-base64 svg payload', 'data:image/svg+xml,<svg onload=alert(1)>'],
    ['an unsupported image type', 'data:image/tiff;base64,AAAA'],
  ])('%s is refused at render time, not just in the editor', (_name, hostile) => {
    // Defense in depth: a hand-edited dashboard never reaches the DOM with it.
    const canvas = renderPanel(withBackground(hostile, true));
    expect(canvas.container.querySelector('svg image')).toBeNull();
    const fixed = renderPanel(withBackground(hostile, false));
    expect(fixed.container.innerHTML).not.toContain('alert(1)');
    expect(fixed.container.innerHTML).not.toContain('data:text/html');
  });

  test('no background configured renders no image element', () => {
    const { container } = renderPanel();
    expect(container.querySelector('svg image')).toBeNull();
  });
});

// #722: a picture on the canvas that fails to load drew Chrome's
// broken-image icon, stretched over the whole map, in view mode too, where
// the notice above doesn't show. It isn't drawn once it fails; a new source
// is tried afresh. The fixed (CSS) path draws nothing for a failed picture.
describe('a background picture that fails to load (#722)', () => {
  test('is not drawn in view mode, and gives no notice there', async () => {
    const { container } = renderPanel(withBackground('https://example.com/missing.svg', true));
    const image = container.querySelector('svg image');
    expect(image).not.toBeNull();
    fireEvent.error(image!);
    expect(container.querySelector('svg image')).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
  });

  test('a new source is drawn again, and one that loads stays', () => {
    const { container, rerender, props } = renderPanel(withBackground('https://example.com/missing.svg', true));
    fireEvent.error(container.querySelector('svg image')!);
    expect(container.querySelector('svg image')).toBeNull();
    const fixed = handleVersionedStateUpdates(getData(theme), theme);
    withBackground(SVG_URI, true)(fixed);
    rerender(<WeathermapPanel {...props} options={{ weathermap: fixed }} />);
    const image = container.querySelector('svg image');
    expect(image!.getAttribute('href')).toBe(SVG_URI);
    fireEvent.load(image!);
    expect(container.querySelector('svg image')).not.toBeNull();
  });
});

describe('background image failure notice (#344)', () => {
  let spy: jest.SpyInstance | undefined;
  afterEach(() => {
    spy?.mockRestore();
    spy = undefined;
  });
  const enterEditMode = () => {
    spy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  };

  test('a source the sanitizer refuses is reported in edit mode', async () => {
    enterEditMode();
    renderPanel(withBackground('data:text/html;base64,PHNjcmlwdD4=', true));
    await waitFor(() => expect(screen.getByTestId('weathermap-data-notice')).toBeTruthy());
    expect(screen.getByTestId('weathermap-data-notice').textContent).toMatch(/rejected/i);
  });

  // Absence is asserted after the effects have actually been flushed, not
  // after an arbitrary sleep: a fixed delay neither proves the effect ran nor
  // catches a notice that appears later, and goes flaky on a slow machine.
  const settle = async () => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  test('the same bad source is silent in VIEW mode', async () => {
    renderPanel(withBackground('data:text/html;base64,PHNjcmlwdD4=', true));
    await settle();
    expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
  });

  test('a valid source produces no notice', async () => {
    enterEditMode();
    renderPanel(withBackground(SVG_URI, true));
    await settle();
    expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
  });

  test('no background configured produces no notice', async () => {
    enterEditMode();
    renderPanel();
    await settle();
    expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
  });

  test('a failure found in edit mode does not leak into view mode', async () => {
    // The probe state survives a mode switch until its effect re-runs, so the
    // notice is gated on isEditMode at render too.
    enterEditMode();
    const bad = 'data:text/html;base64,PHNjcmlwdD4=';
    const { rerender, props } = renderPanel(withBackground(bad, true));
    await waitFor(() => expect(screen.getByTestId('weathermap-data-notice')).toBeTruthy());
    // Re-render the SAME instance with the mode flipped, so the carried-over
    // failure state is what the view-mode render has to deal with.
    //
    // Honest limitation: this pins the OUTCOME (no banner in view mode), not
    // the render-time gate specifically. RTL wraps rerender in act(), which
    // flushes the effect that resets the status in the same tick, so the
    // intermediate render is not observable here — the test passes with the
    // `isEditMode &&` guards removed. The guards still matter in a real
    // browser, where React commits and paints a frame before effects run, and
    // that frame would otherwise show the stale banner over a dashboard.
    spy?.mockRestore();
    spy = undefined;
    rerender(<WeathermapPanel {...props} />);
    expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
  });
});
