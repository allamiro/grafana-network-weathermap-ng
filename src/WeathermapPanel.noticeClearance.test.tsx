// The in-panel notice keeps clear of the color scale's title (#668). The notice
// is centred at the top of the map, up to about half its width; on a narrow
// panel that reached the title at the top left. jsdom has no layout, so the
// boxes the browser would measure are given here: the notice centred on the
// map at its natural width (or its inline max-width, when narrowed), and the
// title's text.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const ERROR =
  'Post "http://prometheus-stopped.invalid:9090/api/v1/query_range": dial tcp: lookup prometheus-stopped.invalid on 127.0.0.11:53: no such host';

const map = (): Weathermap => handleVersionedStateUpdates(getData(theme), theme);

const props = (width: number, wm: Weathermap = map()) =>
  ({
    id: 1,
    data: { state: LoadingState.Error, series: [], error: { message: ERROR }, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

type Box = { left: number; right: number; top: number; bottom: number };
const rect = ({ left, right, top, bottom }: Box) =>
  ({
    left,
    right,
    top,
    bottom,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    toJSON: () => ({}),
  }) as DOMRect;

// The page as the browser lays it out: `layout.map` is the map's width, the
// notice's natural width is `layout.notice`, and the title's text is `layout.title`.
const layout = { map: 1090, notice: 545, title: { left: 20, right: 90, top: 10, bottom: 32 } as Box };
let noticeReads = 0;
const noticeBox = (el: HTMLElement): Box => {
  const cap = el.style.maxWidth ? parseFloat(el.style.maxWidth) : Infinity;
  const width = Math.min(layout.notice, cap);
  // Narrower means more lines: the same text over less width.
  const height = 30 * Math.ceil(layout.notice / width);
  const centre = layout.map / 2;
  return { left: centre - width / 2, right: centre + width / 2, top: 8, bottom: 8 + height };
};

let elementRect: jest.SpyInstance;
beforeEach(() => {
  noticeReads = 0;
  elementRect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.dataset.testid === 'weathermap-data-notice') {
      noticeReads++;
      return rect(noticeBox(this));
    }
    // The title's row runs the scale's full width, wider than its text.
    if (this.parentElement?.dataset.testid === 'color-scale' && this === this.parentElement.firstElementChild) {
      return rect({ ...layout.title, right: layout.title.left + 126 });
    }
    return rect({ left: 0, right: 0, top: 0, bottom: 0 });
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect(layout.title),
  });
});
afterEach(() => {
  elementRect.mockRestore();
  delete (Range.prototype as Partial<Range>).getBoundingClientRect;
});

const notice = () => screen.getByTestId('weathermap-data-notice');
// No inline style, or an empty one once a narrowing is taken off: the
// notice's own class alone, as before #668.
const inlineStyle = () => notice().getAttribute('style') ?? '';
const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe('the notice keeps clear of the color scale title (#668)', () => {
  test('on a wide panel it is laid out exactly as before: no inline style, the usual 90% cap', () => {
    Object.assign(layout, { map: 1090, notice: 545 });
    render(<WeathermapPanel {...props(1090)} />);
    expect(notice()).toHaveTextContent(ERROR);
    expect(inlineStyle()).toBe('');
    expect(notice()).toHaveStyle({ maxWidth: '90%' });
    expect(meets(noticeBox(notice()), layout.title)).toBe(false);
  });

  test('on a narrow panel it is narrowed, still centred, until it clears the title', () => {
    // As measured at 420 px wide: the notice ran over the end of the title.
    Object.assign(layout, { map: 402, notice: 254 });
    expect(meets(noticeBox(document.createElement('div')), layout.title)).toBe(true);
    render(<WeathermapPanel {...props(402)} />);
    // Twice the room between the map's centre (201) and the title's text
    // (90), less the 8 px gap: 2 × (201 − 90 − 8).
    expect(notice()).toHaveStyle({ maxWidth: '206px', overflowWrap: 'anywhere' });
    const box = noticeBox(notice());
    expect(meets(box, layout.title)).toBe(false);
    expect(box.left).toBeGreaterThanOrEqual(layout.title.right + 8);
  });

  test('when the panel widens again it is measured again and gets its usual layout back', () => {
    Object.assign(layout, { map: 402, notice: 254 });
    const { rerender } = render(<WeathermapPanel {...props(402)} />);
    expect(notice()).toHaveStyle({ maxWidth: '206px' });
    Object.assign(layout, { map: 1090, notice: 545 });
    rerender(<WeathermapPanel {...props(1090)} />);
    expect(inlineStyle()).toBe('');
  });

  test('a title below the notice leaves it alone', () => {
    Object.assign(layout, { map: 402, notice: 254, title: { left: 20, right: 90, top: 200, bottom: 222 } });
    render(<WeathermapPanel {...props(402)} />);
    expect(inlineStyle()).toBe('');
    layout.title = { left: 20, right: 90, top: 10, bottom: 32 };
  });

  test('a title at the top right: the notice clears it on that side', () => {
    Object.assign(layout, { map: 402, notice: 254, title: { left: 320, right: 390, top: 10, bottom: 32 } });
    render(<WeathermapPanel {...props(402)} />);
    // 2 × (320 − 8 − 201)
    expect(notice()).toHaveStyle({ maxWidth: '222px' });
    expect(meets(noticeBox(notice()), layout.title)).toBe(false);
    layout.title = { left: 20, right: 90, top: 10, bottom: 32 };
  });

  test('on a panel too narrow to clear the title readably, it is left as it is', () => {
    // 2 × (150 − 90 − 8) = 104 px: too narrow to read.
    Object.assign(layout, { map: 300, notice: 230 });
    render(<WeathermapPanel {...props(300)} />);
    expect(inlineStyle()).toBe('');
  });

  test('renders that change nothing (each hover renders the panel) do not measure again', () => {
    Object.assign(layout, { map: 402, notice: 254 });
    const wm = map();
    const { rerender } = render(<WeathermapPanel {...props(402, wm)} />);
    const reads = noticeReads;
    expect(reads).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) {
      rerender(<WeathermapPanel {...props(402, wm)} />);
    }
    expect(noticeReads).toBe(reads);
    expect(notice()).toHaveStyle({ maxWidth: '206px' });
  });
});
