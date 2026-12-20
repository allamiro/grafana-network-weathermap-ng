// The in-panel notice keeps clear of the color scale's title (#668). The notice
// is centred at the top of the map, up to about half its width; on a narrow
// panel that reached the title at the top left. There it moves beside the
// title. jsdom has no layout, so the boxes the browser would measure are given
// here: the notice centred on the map, or placed where its inline style puts
// it, and the title's and labels' text.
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

// A map with a scale of two bands, so the scale has labels under its title.
// Designed no wider than the panels here, so the map is never drawn shrunk
// and the legend is the full one: a narrow panel drawing the map shrunk
// shows the compact legend instead (#545).
const map = (): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.scale = [
    { percent: 0, color: '#73bf69' },
    { percent: 40, color: '#fade2a' },
  ];
  wm.settings.panel.panelSize = { width: 200, height: 200 };
  return wm;
};

const props = (width: number, { wm = map(), height = 400, message = ERROR } = {}) =>
  ({
    id: 1,
    data: { state: LoadingState.Error, series: [], error: { message }, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

type Box = { left: number; right: number; top: number; bottom: number };
// Screen pixels per CSS pixel, across and down: 1, or what a scaled ancestor
// makes it. Every box below is laid out in CSS pixels and measured on screen,
// times this.
type Scale = { x: number; y: number };
let SCREEN: Scale = { x: 1, y: 1 };
const rect = (box: Box) => {
  const [left, right] = [box.left, box.right].map((v) => v * SCREEN.x);
  const [top, bottom] = [box.top, box.bottom].map((v) => v * SCREEN.y);
  return {
    left,
    right,
    top,
    bottom,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    toJSON: () => ({}),
  } as DOMRect;
};

// A line of the notice: 12 px text at a line height of 1.5, as the panel
// takes it when the browser gives no size in px (jsdom gives none).
const LINE = 18;
const TITLE: Box = { left: 20, right: 90, top: 10, bottom: 32 };
// The page as the browser lays it out. `layout.map` is the map's width.
// Centred, the notice is `layout.notice` wide; its text on one line would be
// `layout.text` wide (by default, that width: one line). Moved beside the
// title, it is as wide as its text up to its max-width, its long words broken
// to fit. A line of it is `layout.line` tall. The title's text is
// `layout.title`, and the scale's labels are `layout.labels`, top down.
const layout = {
  map: 1090,
  notice: 545,
  text: undefined as number | undefined,
  line: LINE,
  title: TITLE,
  labels: [] as Box[],
};
let noticeReads = 0;
const noticeBox = (el: HTMLElement): Box => {
  const { left, right, transform, maxWidth } = el.style;
  const text = layout.text ?? layout.notice;
  const width = maxWidth ? Math.min(text, parseFloat(maxWidth)) : layout.notice;
  // Narrower means more lines: the same text over less width.
  const height = layout.line * Math.ceil(text / width);
  // Its class puts its left edge at the map's centre and shifts it back by
  // half its width; inline, a left, or a right with the left let go.
  let from = left.endsWith('px')
    ? parseFloat(left)
    : right.endsWith('px') && left === 'auto'
      ? layout.map - parseFloat(right) - width
      : layout.map / 2;
  if (transform !== 'none') {
    from -= width / 2;
  }
  return { left: from, right: from + width, top: 8, bottom: 8 + height };
};
// Where the notice is with no inline style.
const centred = () => noticeBox(document.createElement('div'));
// Well clear of the notice, for a scale label a test doesn't place.
const FAR: Box = { left: 0, right: 60, top: 900, bottom: 916 };

let elementRect: jest.SpyInstance;
beforeEach(() => {
  noticeReads = 0;
  SCREEN = { x: 1, y: 1 };
  // Each test starts from the same title, so one that fails early leaves
  // nothing behind for the next.
  Object.assign(layout, { text: undefined, line: LINE, title: TITLE, labels: [] });
  elementRect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.dataset.testid === 'weathermap-data-notice') {
      noticeReads++;
      return rect(noticeBox(this));
    }
    // The map the notice is placed in.
    if (this.querySelector(':scope > [data-testid="weathermap-data-notice"]')) {
      return rect({ left: 0, right: layout.map, top: 0, bottom: 400 });
    }
    // The title's row runs the scale's full width, wider than its text.
    if (this.parentElement?.dataset.testid === 'color-scale' && this === this.parentElement.firstElementChild) {
      return rect({ ...layout.title, right: layout.title.left + 126 });
    }
    return rect({ left: 0, right: 0, top: 0, bottom: 0 });
  });
  // A range is only ever measured over the title or a scale label: its text.
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      const el = this.startContainer as HTMLElement;
      const item = el.closest?.('[data-testid="scale-item"]');
      if (!item) {
        return rect(layout.title);
      }
      // The band's label is the row's text; its color swatch has none.
      if (el !== item.lastElementChild) {
        return rect({ left: 0, right: 0, top: 0, bottom: 0 });
      }
      const items = Array.from(item.parentElement!.querySelectorAll('[data-testid="scale-item"]'));
      return rect(layout.labels[items.indexOf(item)] ?? FAR);
    },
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

  test('on a narrow panel it moves to start 8 px past the title, at its own width', () => {
    // As measured at 420 px wide: the notice ran over the end of the title.
    Object.assign(layout, { map: 402, notice: 254 });
    expect(meets(centred(), layout.title)).toBe(true);
    render(<WeathermapPanel {...props(402)} />);
    // From the title's text (90) and 8 px, up to 8 px from the map's edge:
    // 402 − 98 − 8.
    expect(notice()).toHaveStyle({ left: '98px', right: 'auto', transform: 'none', maxWidth: '296px' });
    const box = noticeBox(notice());
    expect(meets(box, layout.title)).toBe(false);
    expect(box).toEqual({ ...centred(), left: 98, right: 98 + 254 });
  });

  test('a notice with more to say widens into the room beside the title rather than grow', () => {
    // As at 390 px: 5 lines centred, 4 once it may run to 8 px from the edge.
    Object.assign(layout, { map: 374, notice: 254, text: 1050 });
    render(<WeathermapPanel {...props(374)} />);
    expect(notice()).toHaveStyle({ left: '98px', maxWidth: '268px' });
    const box = noticeBox(notice());
    expect(box.right).toBe(374 - 8);
    expect([centred().bottom - 8, box.bottom - 8]).toEqual([5 * LINE, 4 * LINE]);
  });

  test('a notice wider than the room beside the title is narrowed to it, long words broken', () => {
    // As at 360 px: the query error's URL is a word wider than the room.
    Object.assign(layout, { map: 344, notice: 254, text: 1050 });
    render(<WeathermapPanel {...props(344)} />);
    expect(notice()).toHaveStyle({ left: '98px', maxWidth: '238px', overflowWrap: 'anywhere' });
    const box = noticeBox(notice());
    expect(meets(box, layout.title)).toBe(false);
    expect(box.right).toBe(344 - 8);
    expect(box.bottom).toBe(centred().bottom);
  });

  test('when the panel widens again it is measured again and gets its usual layout back', () => {
    Object.assign(layout, { map: 402, notice: 254 });
    const { rerender } = render(<WeathermapPanel {...props(402)} />);
    expect(notice()).toHaveStyle({ left: '98px' });
    Object.assign(layout, { map: 1090, notice: 545 });
    rerender(<WeathermapPanel {...props(1090)} />);
    expect(inlineStyle()).toBe('');
  });

  test('a title below the notice leaves it alone', () => {
    Object.assign(layout, { map: 402, notice: 254, title: { left: 20, right: 90, top: 200, bottom: 222 } });
    render(<WeathermapPanel {...props(402)} />);
    expect(inlineStyle()).toBe('');
  });

  test('a title at the top right: the notice moves beside it, on its left', () => {
    Object.assign(layout, { map: 402, notice: 254, title: { left: 320, right: 390, top: 10, bottom: 32 } });
    render(<WeathermapPanel {...props(402)} />);
    // Its right edge 8 px before the title (402 − 320 + 8 from the map's
    // right), with room to 8 px from the map's left: 402 − 90 − 8.
    expect(notice()).toHaveStyle({ left: 'auto', right: '90px', transform: 'none', maxWidth: '304px' });
    const box = noticeBox(notice());
    expect(meets(box, layout.title)).toBe(false);
    expect([box.left, box.right]).toEqual([312 - 254, 312]);
  });

  // The room from the title's text and 8 px to 8 px from the edge: 160 px on
  // a 266 px map, the narrowest it is narrowed to; 159 px on a 265 px one.
  test.each([
    [266, 'moved, 160 px wide', { left: '98px', maxWidth: '160px' }],
    [265, 'left as it is', null],
  ])('on a %i px map it is %s', (width, _, moved) => {
    Object.assign(layout, { map: width, notice: 230 });
    expect(meets(centred(), layout.title)).toBe(true);
    render(<WeathermapPanel {...props(width)} />);
    if (moved) {
      expect(notice()).toHaveStyle(moved);
    } else {
      expect(inlineStyle()).toBe('');
    }
  });

  test('a notice narrower than 160 px moves into less room than that, at its own width', () => {
    // 230 − 98 − 8 = 124 px of room for a 120 px notice.
    Object.assign(layout, { map: 230, notice: 120 });
    expect(meets(centred(), layout.title)).toBe(true);
    render(<WeathermapPanel {...props(230)} />);
    expect(notice()).toHaveStyle({ left: '98px', maxWidth: '124px' });
    expect(noticeBox(notice())).toEqual({ ...centred(), left: 98, right: 218 });
  });

  // A wide title leaves 236 px beside it on a 402 px map, so the 254 px
  // notice takes a second line there.
  const WIDE_TITLE: Box = { left: 20, right: 150, top: 10, bottom: 32 };

  test('a move that would put the notice over a scale label it was clear of is undone', () => {
    // The second line would run over the next label, which reaches further
    // right than the title.
    Object.assign(layout, { map: 402, notice: 254, title: WIDE_TITLE });
    layout.labels = [{ left: 20, right: 170, top: 34, bottom: 50 }];
    const moved = { left: 158, right: 158 + 236, top: 8, bottom: 8 + 2 * LINE };
    expect([meets(centred(), layout.labels[0]), meets(moved, layout.labels[0])]).toEqual([false, true]);
    render(<WeathermapPanel {...props(402)} />);
    expect(screen.getAllByTestId('scale-item')).toHaveLength(2);
    expect(inlineStyle()).toBe('');
    expect(meets(noticeBox(notice()), layout.labels[0])).toBe(false);
  });

  test('a scale label the notice already covered: it moves beside that label too (#722)', () => {
    Object.assign(layout, { map: 402, notice: 254 });
    layout.labels = [{ left: 60, right: 140, top: 12, bottom: 24 }];
    expect(meets(centred(), layout.labels[0])).toBe(true);
    render(<WeathermapPanel {...props(402)} />);
    // From the label's text (140) and 8 px, up to 8 px from the map's edge:
    // 402 − 148 − 8. A line taller, which is kept.
    expect(notice()).toHaveStyle({ left: '148px', maxWidth: '246px' });
    const box = noticeBox(notice());
    expect(meets(box, layout.title)).toBe(false);
    expect(meets(box, layout.labels[0])).toBe(false);
  });

  // As on the optical levels demo at 1440 px with its data source down: a
  // long query error, centred, clear of the title but over the scale's first
  // label, which runs further right than the title.
  test('a notice clear of the title but over a scale label moves beside the label (#722)', () => {
    Object.assign(layout, { map: 1090, notice: 980, text: 1900, title: { left: 20, right: 45, top: 10, bottom: 32 } });
    layout.labels = [{ left: 30, right: 150, top: 30, bottom: 44 }];
    const home = centred();
    expect([home.left - layout.title.right, meets(home, layout.labels[0])]).toEqual([10, true]);
    render(<WeathermapPanel {...props(1090)} />);
    // 150 + 8, and 1090 − 158 − 8 of room: a line taller, which is kept.
    expect(notice()).toHaveStyle({ left: '158px', right: 'auto', transform: 'none', maxWidth: '924px' });
    const box = noticeBox(notice());
    expect(meets(box, layout.labels[0])).toBe(false);
    expect(meets(box, layout.title)).toBe(false);
    expect(box.bottom - home.bottom).toBe(LINE);
  });

  test('control: the same notice clear of the label keeps its usual layout', () => {
    Object.assign(layout, { map: 1090, notice: 980, text: 1900, title: { left: 20, right: 45, top: 10, bottom: 32 } });
    layout.labels = [{ left: 30, right: 150, top: 46, bottom: 60 }];
    expect(meets(centred(), layout.labels[0])).toBe(false);
    render(<WeathermapPanel {...props(1090)} />);
    expect(inlineStyle()).toBe('');
  });

  test('a move that would make the notice more than a line taller is undone', () => {
    // A long query error beside a wide title on a 360 px map: from 3 lines
    // to 5, over the scale's labels and the map.
    Object.assign(layout, { map: 360, notice: 324, text: 900, title: { ...WIDE_TITLE, left: 12, right: 140 } });
    expect(meets(centred(), layout.title)).toBe(true);
    // 360 − 148 − 8 = 204 px of room.
    expect(Math.ceil(900 / 204) - Math.ceil(900 / 324)).toBe(2);
    render(<WeathermapPanel {...props(360)} />);
    expect(inlineStyle()).toBe('');
  });

  test('a move that adds one line is kept, though the browser draws the line a pixel taller', () => {
    // As measured live at 420 px: the notice grew 19 px, against the 18 px
    // line the panel takes. Up to a line and a half is kept.
    Object.assign(layout, { map: 402, notice: 254, line: 19, title: WIDE_TITLE });
    render(<WeathermapPanel {...props(402)} />);
    expect(notice()).toHaveStyle({ left: '158px', maxWidth: '236px' });
    expect(noticeBox(notice()).bottom - centred().bottom).toBe(19);
  });

  test('renders that change nothing (each hover renders the panel) do not measure again', () => {
    Object.assign(layout, { map: 402, notice: 254 });
    const wm = map();
    const { rerender } = render(<WeathermapPanel {...props(402, { wm })} />);
    const reads = noticeReads;
    expect(reads).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) {
      rerender(<WeathermapPanel {...props(402, { wm })} />);
    }
    expect(noticeReads).toBe(reads);
    expect(notice()).toHaveStyle({ left: '98px' });
  });

  // On a panel of the same width, each of these changes where the notice
  // goes. Each starts moved beside the title, or kept where it was, and must
  // be measured again.
  describe('it is measured again when only this changes', () => {
    const scale = (wm: Weathermap, change: Partial<Weathermap['settings']['scale']>): Weathermap => ({
      ...wm,
      settings: { ...wm.settings, scale: { ...wm.settings.scale, ...change } },
    });

    test("the panel's height", () => {
      Object.assign(layout, { map: 402, notice: 254 });
      const wm = map();
      const { rerender } = render(<WeathermapPanel {...props(402, { wm })} />);
      expect(notice()).toHaveStyle({ left: '98px' });
      // Taller, the map is laid out with the scale's title further down.
      layout.title = { ...TITLE, top: 200, bottom: 222 };
      rerender(<WeathermapPanel {...props(402, { wm, height: 800 })} />);
      expect(inlineStyle()).toBe('');
    });

    test("the notice's text", () => {
      Object.assign(layout, { map: 402, notice: 254 });
      const wm = map();
      const { rerender } = render(<WeathermapPanel {...props(402, { wm })} />);
      expect(notice()).toHaveStyle({ left: '98px' });
      // A short error is a narrow notice, clear of the title where it is.
      layout.notice = 80;
      rerender(<WeathermapPanel {...props(402, { wm, message: 'Bad gateway' })} />);
      expect(notice()).toHaveTextContent('Bad gateway');
      expect(inlineStyle()).toBe('');
    });

    test("the scale's title", () => {
      Object.assign(layout, { map: 402, notice: 254 });
      const wm = map();
      const { rerender } = render(<WeathermapPanel {...props(402, { wm })} />);
      expect(notice()).toHaveStyle({ left: '98px' });
      // A shorter title ends well before the notice.
      layout.title = { ...TITLE, right: 50 };
      rerender(<WeathermapPanel {...props(402, { wm: scale(wm, { title: 'Load' }) })} />);
      expect(screen.getByTestId('color-scale')).toHaveTextContent('Load');
      expect(inlineStyle()).toBe('');
    });

    test("the scale's position", () => {
      Object.assign(layout, { map: 402, notice: 254 });
      const wm = map();
      const { rerender } = render(<WeathermapPanel {...props(402, { wm })} />);
      expect(notice()).toHaveStyle({ left: '98px' });
      // Moved down, the title is below the notice. Its text is the same.
      layout.title = { ...TITLE, top: 200, bottom: 222 };
      rerender(<WeathermapPanel {...props(402, { wm: scale(wm, { position: { x: 0, y: 50 } }) })} />);
      expect(inlineStyle()).toBe('');
    });

    test("the scale's labels", () => {
      // As in the test above: the move would run over a long label.
      Object.assign(layout, { map: 402, notice: 254, title: WIDE_TITLE });
      layout.labels = [{ left: 20, right: 170, top: 34, bottom: 50 }];
      const wm = map();
      const { rerender } = render(<WeathermapPanel {...props(402, { wm })} />);
      expect(inlineStyle()).toBe('');
      // New bands, with shorter labels, ending before the moved notice. The
      // scale's settings are the same.
      layout.labels = [{ left: 20, right: 120, top: 34, bottom: 50 }];
      rerender(
        <WeathermapPanel
          {...props(402, {
            wm: {
              ...wm,
              scale: [
                { percent: 0, color: '#73bf69' },
                { percent: 50, color: '#fade2a' },
              ],
            },
          })}
        />
      );
      expect(notice()).toHaveStyle({ left: '158px' });
    });
  });
});

// Under an ancestor that scales the panel (transform: scale(), or zoom, as
// kiosk and TV setups use), the boxes are measured on screen, `k` times their
// CSS size, while the notice is placed in CSS pixels. Read as CSS pixels, at
// 0.8 the move put the notice over the end of the title and the scale's first
// label, so it was undone and the notice stayed over the title; at zoom 1.1
// it left twice the gap. The notice is placed as it is unscaled.
describe('under a scaled panel, the notice keeps clear of the title as it does unscaled (#668)', () => {
  let sizes: jest.SpyInstance[] = [];
  beforeEach(() => {
    // The map's layout size, before any ancestor scales it: the panel's scale
    // on screen is its box over this.
    const isMap = (el: HTMLElement) => el.querySelector(':scope > [data-testid="weathermap-data-notice"]') !== null;
    sizes = [
      jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return isMap(this) ? layout.map : 0;
      }),
      jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isMap(this) ? 400 : 0;
      }),
    ];
  });
  afterEach(() => sizes.forEach((spy) => spy.mockRestore()));

  const k = (x: number, y = x): Scale => ({ x, y });
  // Down (0.5, 0.8), up (1.1, as zoom: 1.1 does), and squeezed one way only
  // (scale(0.8, 1), scale(0.5, 0.8)), so neither axis can be worked out with
  // the other's scale.
  const SCALES: Array<[string, Scale]> = [
    ['0.5', k(0.5)],
    ['0.8', k(0.8)],
    ['1.1', k(1.1)],
    ['0.8 across, 1 down', k(0.8, 1)],
    ['0.5 across, 0.8 down', k(0.5, 0.8)],
  ];

  test.each(SCALES)('at %s it moves to start 8 px past the title, at its own width', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 402, notice: 254 });
    render(<WeathermapPanel {...props(402)} />);
    expect(notice()).toHaveStyle({ left: '98px', right: 'auto', transform: 'none', maxWidth: '296px' });
    expect(meets(noticeBox(notice()), layout.title)).toBe(false);
  });

  test.each(SCALES)('at %s a notice with more to say widens into the room, no taller than unscaled', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 374, notice: 254, text: 1050 });
    render(<WeathermapPanel {...props(374)} />);
    expect(notice()).toHaveStyle({ left: '98px', maxWidth: '268px' });
    expect(noticeBox(notice()).bottom - 8).toBe(4 * LINE);
  });

  test.each(SCALES)('at %s a notice clear of the title keeps its usual layout', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 1090, notice: 545 });
    render(<WeathermapPanel {...props(1090)} />);
    expect(inlineStyle()).toBe('');
  });

  // How much taller the move made the notice is measured on screen too, down
  // the panel: one line more is kept at 2 (a TV at 200%), two lines more are
  // undone at 0.5.
  test.each([
    ['1.5', k(1.5)],
    ['2', k(2)],
    ['1 across, 2 down', k(1, 2)],
  ])('at %s a move that adds one line is kept', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 402, notice: 254, line: 19, title: { left: 20, right: 150, top: 10, bottom: 32 } });
    render(<WeathermapPanel {...props(402)} />);
    expect(notice()).toHaveStyle({ left: '158px', maxWidth: '236px' });
  });

  test.each([
    ['0.5', k(0.5)],
    ['0.8', k(0.8)],
    ['1 across, 0.5 down', k(1, 0.5)],
  ])('at %s a move that would make the notice two lines taller is undone', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 360, notice: 324, text: 900, title: { left: 12, right: 140, top: 10, bottom: 32 } });
    render(<WeathermapPanel {...props(360)} />);
    expect(inlineStyle()).toBe('');
  });

  // Whether the notice comes within 8 px of the title is told on screen, where
  // 8 CSS px are 8 × scale. Centred on a 402 px map, the notice starts at 74.
  test.each([
    ['1 (control)', k(1)],
    ['0.5', k(0.5)],
    ['0.5 across, 1 down', k(0.5, 1)],
  ])('at %s a notice 10 px clear of the title is left where it is', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 402, notice: 254, title: { left: 20, right: 64, top: 10, bottom: 32 } });
    render(<WeathermapPanel {...props(402)} />);
    expect(inlineStyle()).toBe('');
  });

  test.each([
    ['1 (control)', k(1)],
    ['2', k(2)],
    ['2 across, 1 down', k(2, 1)],
  ])('at %s a notice 6 px from the title moves beside it', (_, scale) => {
    SCREEN = scale;
    Object.assign(layout, { map: 402, notice: 254, title: { left: 20, right: 68, top: 10, bottom: 32 } });
    render(<WeathermapPanel {...props(402)} />);
    // 68 + 8, and 402 − 76 − 8 of room.
    expect(notice()).toHaveStyle({ left: '76px', maxWidth: '318px' });
  });

  // A notice narrower than 160 px moves only into room for its own width,
  // which is in CSS pixels too: 120 px here, beside the title from 98 px.
  test.each([
    ['1 (control)', k(1)],
    ['0.5', k(0.5)],
    ['0.5 across, 1 down', k(0.5, 1)],
  ])('at %s a 120 px notice with 100 px of room stays where it is', (_, scale) => {
    SCREEN = scale;
    // 206 − 98 − 8 = 100.
    Object.assign(layout, { map: 206, notice: 120 });
    render(<WeathermapPanel {...props(206)} />);
    expect(inlineStyle()).toBe('');
  });

  test.each([
    ['1 (control)', k(1)],
    ['2', k(2)],
    ['2 across, 1 down', k(2, 1)],
  ])('at %s a 120 px notice with 140 px of room moves into it', (_, scale) => {
    SCREEN = scale;
    // 246 − 98 − 8 = 140.
    Object.assign(layout, { map: 246, notice: 120 });
    render(<WeathermapPanel {...props(246)} />);
    expect(notice()).toHaveStyle({ left: '98px', maxWidth: '140px' });
  });
});
