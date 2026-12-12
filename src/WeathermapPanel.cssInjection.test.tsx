// Saved option values are written into Emotion `css` rules. A hand-edited,
// provisioned or API-saved value such as `red; } body { display: none } .x {`
// must never close the panel's rule and style the rest of the page; valid
// saved values must render exactly as before.
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import ColorScale from 'components/ColorScale';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';

const ESCAPE = (marker: string) => `red; } body { --wm-escaped: ${marker}; display: none } .x {`;
const ESCAPE_NUMBER = (marker: string) => `12; } body { --wm-escaped: ${marker}; display: none } .x {`;

const renderPanel = (mutate: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  // A node shows its tooltip only when it has tooltip metrics.
  wm.nodes[0].tooltipMetrics = [{ label: 'Traffic', query: 'out' }];
  mutate(wm);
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
    onOptionsChange: () => {},
  } as unknown as PanelProps<SimpleOptions>;
  render(<WeathermapPanel {...props} />);
  return wm;
};

const hoverLink = () => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  return screen.getByTestId('weathermap-link-tooltip');
};

const hoverNode = (wm: Weathermap) => {
  fireEvent.mouseMove(screen.getByText(wm.nodes[0].label!).closest('g')!, { clientX: 100, clientY: 150 });
  return screen.getByTestId('weathermap-node-tooltip');
};

// Every rule in the document's stylesheets.
const allRules = (): CSSStyleRule[] =>
  Array.from(document.styleSheets).flatMap((sheet) =>
    Array.from(sheet.cssRules).filter((r): r is CSSStyleRule => r instanceof CSSStyleRule)
  );

// The rules that style one element, by its Emotion class names.
const rulesFor = (el: Element): string[] => {
  const classes = Array.from(el.classList);
  return allRules()
    .filter((r) => classes.some((c) => r.selectorText.split(/[\s,:>+~[]/)[0] === `.${c}`))
    .map((r) => r.cssText);
};

const expectNoEscape = (marker: string) => {
  const css = allRules()
    .map((r) => r.cssText)
    .join('\n');
  expect(css).not.toContain(marker);
  // Nothing outside an Emotion class was styled.
  for (const rule of allRules()) {
    expect(rule.selectorText).toMatch(/^\.css-[\w-]+/);
  }
  expect(getComputedStyle(document.body).display).not.toBe('none');
};

describe('saved values cannot open a new css rule (S1)', () => {
  test.each<[string, (wm: Weathermap, marker: string) => void, 'link' | 'node' | 'none']>([
    ['tooltip background color (link tooltip)', (wm, m) => (wm.settings.tooltip.backgroundColor = ESCAPE(m)), 'link'],
    ['tooltip text color (link tooltip)', (wm, m) => (wm.settings.tooltip.textColor = ESCAPE(m)), 'link'],
    [
      'tooltip font size (link tooltip)',
      (wm, m) => (wm.settings.tooltip.fontSize = ESCAPE_NUMBER(m) as unknown as number),
      'link',
    ],
    ['tooltip background color (node tooltip)', (wm, m) => (wm.settings.tooltip.backgroundColor = ESCAPE(m)), 'node'],
    ['tooltip text color (node tooltip)', (wm, m) => (wm.settings.tooltip.textColor = ESCAPE(m)), 'node'],
    [
      'tooltip font size (node tooltip)',
      (wm, m) => (wm.settings.tooltip.fontSize = ESCAPE_NUMBER(m) as unknown as number),
      'node',
    ],
    ['threshold color (link tooltip border)', (wm, m) => (wm.scale = [{ percent: 0, color: ESCAPE(m) }]), 'link'],
    [
      'link stroke color (link tooltip border)',
      (wm, m) => (wm.settings.link.stroke.color = `rgb(1,2,3); } body { --wm-escaped: ${m}; display: none } .x {`),
      'link',
    ],
    [
      'status legend position',
      (wm, m) =>
        (wm.settings.statusLegend = {
          enabled: true,
          position: { x: ESCAPE_NUMBER(m) as unknown as number, y: 1 },
          items: [{ color: 'red', label: 'Down' }],
        }),
      'none',
    ],
  ])('%s', (name, mutate, hover) => {
    const marker = `m${name.replace(/\W+/g, '-')}`;
    const wm = renderPanel((w) => mutate(w, marker));
    if (hover === 'link') {
      hoverLink();
    } else if (hover === 'node') {
      hoverNode(wm);
    } else {
      expect(screen.getByTestId('status-legend')).toBeInTheDocument();
    }
    expectNoEscape(marker);
  });

  test.each<[string, (s: Weathermap['settings'], marker: string) => void]>([
    ['scale position', (s, m) => (s.scale.position.x = ESCAPE_NUMBER(m) as unknown as number)],
    ['scale background color', (s, m) => (s.scale.backgroundColor = ESCAPE(m))],
    ['scale font color', (s, m) => (s.scale.fontColor = ESCAPE(m))],
    ['scale title font size', (s, m) => (s.scale.fontSizing.title = ESCAPE_NUMBER(m) as unknown as number)],
    ['scale label font size', (s, m) => (s.scale.fontSizing.threshold = ESCAPE_NUMBER(m) as unknown as number)],
    ['scale box width', (s, m) => (s.scale.size.width = ESCAPE_NUMBER(m) as unknown as number)],
  ])('%s', (name, mutate) => {
    const marker = `m${name.replace(/\W+/g, '-')}`;
    const settings = handleVersionedStateUpdates(getData(theme), theme).settings;
    mutate(settings, marker);
    render(<ColorScale thresholds={[{ percent: 0, color: '#73BF69' }]} settings={settings} />);
    expect(screen.getByTestId('color-scale')).toBeInTheDocument();
    expectNoEscape(marker);
  });

  test('scale threshold color', () => {
    const settings = handleVersionedStateUpdates(getData(theme), theme).settings;
    render(<ColorScale thresholds={[{ percent: 0, color: ESCAPE('mscale-threshold') }]} settings={settings} />);
    expect(screen.getByTestId('color-scale')).toBeInTheDocument();
    expectNoEscape('mscale-threshold');
  });

  test('an invalid tooltip color falls back to the default, the rest of the rule still applies', () => {
    const wm = renderPanel((w) => (w.settings.tooltip.textColor = ESCAPE('mfallback')));
    const css = rulesFor(hoverNode(wm)).join('\n');
    expect(css).toContain('color: white !important');
    expect(css).toContain('background-color: black');
  });
});

// Valid saved values render exactly as before the check was added: same
// rules, same class names (Emotion derives them from the rule text).
describe('valid saved values render unchanged (S1 control)', () => {
  test('link and node tooltips', () => {
    const wm = renderPanel((w) => {
      w.settings.tooltip = {
        ...w.settings.tooltip,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        textColor: '#E0E0E0',
        fontSize: 11,
      };
      w.scale = [{ percent: 0, color: '#73BF69' }];
    });
    const link = hoverLink();
    expect(link.className).toMatchInlineSnapshot(`"css-1eqgja"`);
    expect(rulesFor(link)).toMatchInlineSnapshot(`
      [
        ".css-1eqgja {position: absolute; pointer-events: none; background-color: rgba(0, 0, 0, 0.8); color: #E0E0E0 !important; font-size: 11px !important; z-index: 1061; display: flex; -webkit-flex-direction: column; -ms-flex-direction: column; flex-direction: column; padding: 11px; border-radius: 2px; border: 1px solid #000000;}",
      ]
    `);
    fireEvent.mouseLeave(screen.getAllByTestId('link')[0].querySelector('polyline')!);
    const node = hoverNode(wm);
    expect(node.className).toMatchInlineSnapshot(`"css-ddzclb"`);
    expect(rulesFor(node)).toMatchInlineSnapshot(`
      [
        ".css-ddzclb {position: absolute; pointer-events: none; background-color: rgba(0, 0, 0, 0.8); color: #E0E0E0 !important; font-size: 11px !important; z-index: 1061; display: flex; -webkit-flex-direction: column; -ms-flex-direction: column; flex-direction: column; padding: 11px; border-radius: 2px; border: 1px solid rgba(204, 204, 220, 0.2);}",
      ]
    `);
  });

  test('status legend', () => {
    renderPanel((w) => {
      w.settings.statusLegend = { enabled: true, position: { x: 80, y: 5 }, items: [{ color: 'red', label: 'Down' }] };
    });
    const legend = screen.getByTestId('status-legend');
    expect(legend.className).toMatchInlineSnapshot(`"css-glqf8p"`);
    expect(rulesFor(legend)).toMatchInlineSnapshot(`
      [
        ".css-glqf8p {position: absolute; top: 5%; left: 80%; z-index: 2; padding: 6px 10px; border-radius: 2px; background-color: #22252b; border: 1px solid rgba(204, 204, 220, 0.12); font-size: 0.8571428571428571rem; pointer-events: none;}",
      ]
    `);
  });

  test('color scale', () => {
    const settings = handleVersionedStateUpdates(getData(theme), theme).settings;
    settings.scale = {
      ...settings.scale,
      position: { x: 2, y: 3 },
      backgroundColor: 'hsla(0, 0%, 10%, 0.6)',
      fontColor: 'dark-red',
      fontSizing: { title: 14, threshold: 10 },
      size: { width: 30, height: 120 },
    };
    render(
      <ColorScale
        thresholds={[
          { percent: 0, color: '#73BF69' },
          { percent: 50, color: 'transparent' },
          { percent: 80, color: 'red' },
        ]}
        settings={settings}
      />
    );
    const scale = screen.getByTestId('color-scale');
    const parts = [scale, ...Array.from(scale.querySelectorAll('div, span'))];
    expect(parts.map((p) => p.className)).toMatchInlineSnapshot(`
      [
        "css-1smlg6q",
        "css-zd56vb",
        "css-xhqy0o",
        "css-n6gnb",
        "css-c6n0vc",
        "css-xhqy0o",
        "css-1omubyl",
        "css-c6n0vc",
        "css-xhqy0o",
        "css-152ujgx",
        "css-c6n0vc",
      ]
    `);
    expect(parts.flatMap(rulesFor)).toMatchInlineSnapshot(`
      [
        ".css-1smlg6q {position: relative; padding: 10px; display: flex; -webkit-flex-direction: column; -ms-flex-direction: column; flex-direction: column; color: rgb(204, 204, 220); z-index: 2; width: fit-content; pointer-events: none; top: 3%; left: 2%; background: hsla(0, 0%, 10%, 0.6); border: 1px solid rgba(204, 204, 220, 0.12); border-radius: 2px;}",
        ".css-zd56vb {font-weight: bold; padding: 5px 0px; font-size: 14px; color: dark-red;}",
        ".css-xhqy0o {display: flex; -webkit-align-items: center; -webkit-box-align: center; -ms-flex-align: center; align-items: center;}",
        ".css-n6gnb {margin-right: 5px; background: #73BF69; height: 59.4059405940594px; width: 30px;}",
        ".css-c6n0vc {line-height: normal; white-space: nowrap; font-size: 10px; color: dark-red;}",
        ".css-xhqy0o {display: flex; -webkit-align-items: center; -webkit-box-align: center; -ms-flex-align: center; align-items: center;}",
        ".css-1omubyl {margin-right: 5px; background: transparent; height: 35.64356435643564px; width: 30px;}",
        ".css-c6n0vc {line-height: normal; white-space: nowrap; font-size: 10px; color: dark-red;}",
        ".css-xhqy0o {display: flex; -webkit-align-items: center; -webkit-box-align: center; -ms-flex-align: center; align-items: center;}",
        ".css-152ujgx {margin-right: 5px; background: red; height: 24.950495049504948px; width: 30px;}",
        ".css-c6n0vc {line-height: normal; white-space: nowrap; font-size: 10px; color: dark-red;}",
      ]
    `);
  });
});
