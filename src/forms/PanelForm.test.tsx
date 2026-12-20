// Regression tests for numeric input handling (#200): blank numeric inputs
// report NaN via valueAsNumber, and NaN must never reach the saved options —
// it propagates into the panel viewBox and SVG geometry.
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTheme, StandardEditorProps } from '@grafana/data';
import { Button } from '@grafana/ui';
import { PanelForm } from './PanelForm';
import { Weathermap } from 'types';
import { contrastTextOn } from 'utils';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { richMap, sweepInParts, SWEEP_PART_TIMEOUT } from '../test/editorSweep';

const Harness = ({ initial, onChangeSpy }: { initial: Weathermap; onChangeSpy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    // Frozen: any in-place mutation of props.value throws (#233); handlers
    // must deliver new state.
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <PanelForm {...props} />;
};

const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

const containsNaN = (o: unknown): boolean => {
  if (typeof o === 'number') {
    return Number.isNaN(o);
  }
  if (Array.isArray(o)) {
    return o.some(containsNaN);
  }
  if (o && typeof o === 'object') {
    return Object.values(o).some(containsNaN);
  }
  return false;
};

describe('number inputs do not store NaN (#200)', () => {
  test('clearing the viewbox width keeps the previous value', () => {
    const initial = getData(theme);
    const startWidth = initial.settings.panel.panelSize.width;
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);

    const width = container.querySelector('input[name="panelWidth"]')!;
    fireEvent.change(width, { target: { value: '' } });

    expect(lastValue(spy).settings.panel.panelSize.width).toBe(startWidth);
    expect(Number.isNaN(lastValue(spy).settings.panel.panelSize.width)).toBe(false);
  });

  test('0 is stored as a valid value and typing resumes after a blank', () => {
    const spy = jest.fn();
    const { container } = render(<Harness initial={getData(theme)} onChangeSpy={spy} />);

    const width = container.querySelector('input[name="panelWidth"]')!;
    fireEvent.change(width, { target: { value: '0' } });
    expect(lastValue(spy).settings.panel.panelSize.width).toBe(0);

    fireEvent.change(width, { target: { value: '' } });
    fireEvent.change(width, { target: { value: '800' } });
    expect(lastValue(spy).settings.panel.panelSize.width).toBe(800);
  });

  test('zoom scale and offsets never store NaN when cleared', () => {
    const initial = getData(theme);
    const before = {
      zoom: initial.settings.panel.zoomScale,
      x: initial.settings.panel.offset.x,
      y: initial.settings.panel.offset.y,
    };
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);

    // The zoom/offset inputs carry no name attribute, so clear every number
    // input in the form — any unguarded handler then surfaces NaN in the
    // containsNaN sweep below.
    const numberInputs = Array.from(container.querySelectorAll('input[type="number"]'));
    for (const input of numberInputs) {
      fireEvent.change(input, { target: { value: '' } });
    }

    const updated = lastValue(spy);
    expect(updated.settings.panel.zoomScale).toBe(before.zoom);
    expect(updated.settings.panel.offset.x).toBe(before.x);
    expect(updated.settings.panel.offset.y).toBe(before.y);
    expect(containsNaN(updated)).toBe(false);
  });
});

// #225: panel-settings updates must deliver new object references.
test('viewbox width change delivers a new weathermap object (#225)', () => {
  const initial = getData(theme);
  const before = JSON.parse(JSON.stringify(initial));
  const spy = jest.fn();
  const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);

  fireEvent.change(container.querySelector('input[name="panelWidth"]')!, { target: { value: '850' } });

  const updated = lastValue(spy);
  expect(updated).not.toBe(initial);
  expect(updated.settings.panel).not.toBe(initial.settings.panel);
  expect(updated.settings.panel.panelSize.width).toBe(850);
  expect(initial).toEqual(before);
});

// #306: the view-mode zoom & pan opt-in writes immutably and defaults off.
test('view mode zoom & pan toggle writes the panel setting (#306)', () => {
  const spy = jest.fn();
  render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
  const toggle = screen.getByTestId('nwm-view-zoom-pan');
  expect((toggle as HTMLInputElement).checked).toBe(false);
  fireEvent.click(toggle);
  expect(lastValue(spy).settings.panel.viewZoomPan).toBe(true);
  fireEvent.click(screen.getByTestId('nwm-view-zoom-pan'));
  expect(lastValue(spy).settings.panel.viewZoomPan).toBe(false);
});

// #461: the signed-values opt-in writes immutably and defaults off, so maps
// saved before it existed keep the throughput behavior.
test('signed values toggle writes the link setting (#461)', () => {
  const spy = jest.fn();
  render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
  const toggle = screen.getByTestId('nwm-signed-values');
  expect((toggle as HTMLInputElement).checked).toBe(false);
  fireEvent.click(toggle);
  expect(lastValue(spy).settings.link.signedValues).toBe(true);
  fireEvent.click(screen.getByTestId('nwm-signed-values'));
  expect(lastValue(spy).settings.link.signedValues).toBe(false);
});

// #278: the scale legibility overrides render, write immutably, and clear
// back to the automatic behavior.
test('scale font color and background controls appear and clear (#278)', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={spy} />);

  expect(screen.getByText(/Scale Font Color/)).not.toBeNull();
  expect(screen.getByText(/Scale Background/)).not.toBeNull();
  // No override set: the clear buttons are absent (auto behavior active).
  expect(screen.queryByRole('button', { name: 'Reset to Auto' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'None' })).toBeNull();
});

test('clearing a configured scale font color restores auto contrast (#278)', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  initial.settings.scale.fontColor = '#ff00cc';
  initial.settings.scale.backgroundColor = '#181b1f';
  render(<Harness initial={initial} onChangeSpy={spy} />);

  fireEvent.click(screen.getByRole('button', { name: 'Reset to Auto' }));
  expect(lastValue(spy).settings.scale.fontColor).toBeUndefined();
  // The background override is untouched by the font clear.
  expect(lastValue(spy).settings.scale.backgroundColor).toBe('#181b1f');

  fireEvent.click(screen.getByRole('button', { name: 'None' }));
  expect(lastValue(spy).settings.scale.backgroundColor).toBeUndefined();
});

// Background image upload (#344). jsdom has a real FileReader, so the whole
// read -> sanitize -> store path runs for real here.
// The file input behind Upload Image's "Choose image" button.
const uploadInput = () => screen.getByLabelText('Choose image') as HTMLInputElement;

describe('background image upload (#344)', () => {
  const withBackground = () => {
    const initial = getData(theme);
    initial.settings.panel.backgroundImage = { url: '', fit: 'contain' };
    return initial;
  };
  const svgFile = (name = 'rack.svg', bytes = 512) =>
    new File([new Uint8Array(bytes).fill(60)], name, { type: 'image/svg+xml' });

  test('uploading embeds the file as a data URI in the existing url field', async () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const input = uploadInput() as HTMLInputElement;
    fireEvent.change(input, { target: { files: [svgFile()] } });
    await screen.findByTestId('bg-image-upload-note');
    const saved = lastValue(spy).settings.panel.backgroundImage!.url;
    expect(saved.startsWith('data:image/svg+xml;base64,')).toBe(true);
    // No schema change: fit and attachToCanvas are untouched.
    expect(lastValue(spy).settings.panel.backgroundImage!.fit).toBe('contain');
  });

  test('a file over the hard cap is refused and nothing is saved', () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const huge = svgFile('huge.png');
    Object.defineProperty(huge, 'size', { value: 5 * 1024 * 1024 });
    fireEvent.change(uploadInput(), { target: { files: [huge] } });
    expect(screen.getByTestId('bg-image-upload-note').textContent).toMatch(/too large to embed/i);
    // The sizes in Grafana's bytes(IEC) unit, the unit the limit is set in.
    expect(screen.getByTestId('bg-image-upload-note')).toHaveTextContent('huge.png is 5 MiB');
    expect(screen.getByTestId('bg-image-upload-note')).toHaveTextContent('(limit 4 MiB)');
    expect(spy).not.toHaveBeenCalled();
  });

  test('a file over the warn threshold embeds but says so', async () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const big = svgFile('big.svg', 2048);
    Object.defineProperty(big, 'size', { value: 2 * 1024 * 1024 });
    fireEvent.change(uploadInput(), { target: { files: [big] } });
    await screen.findByTestId('bg-image-upload-note');
    expect(screen.getByTestId('bg-image-upload-note').textContent).toMatch(/slow every save|Large embeds/i);
    expect(lastValue(spy).settings.panel.backgroundImage!.url.startsWith('data:')).toBe(true);
  });

  test('an unsupported type is refused even if the picker is bypassed', async () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const bad = new File(['<script>'], 'evil.html', { type: 'text/html' });
    fireEvent.change(uploadInput(), { target: { files: [bad] } });
    await screen.findByTestId('bg-image-upload-note');
    expect(screen.getByTestId('bg-image-upload-note').textContent).toMatch(/not a supported image type/i);
    expect(spy).not.toHaveBeenCalled();
  });

  test('an embedded source shows as read-only summary, not a wall of base64', () => {
    const initial = withBackground();
    initial.settings.panel.backgroundImage!.url = 'data:image/svg+xml;base64,PHN2Zy8+';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    const field = document.querySelector('input[name="bgImageURL"]') as HTMLInputElement;
    expect(field.value).toMatch(/^Embedded image \(SVG, /);
    expect(field.readOnly).toBe(true);
  });

  test('an embedded source with stray whitespace is still shown as a summary', () => {
    // Imported dashboards can carry wrapped base64; classify the sanitized
    // form so they read the same as a freshly uploaded image.
    const initial = withBackground();
    initial.settings.panel.backgroundImage!.url = 'data:image/svg+xml;base64,PHN2\n Zy8+';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    const field = document.querySelector('input[name="bgImageURL"]') as HTMLInputElement;
    expect(field.value).toMatch(/^Embedded image \(SVG, /);
    expect(field.readOnly).toBe(true);
  });

  // Restored in afterEach, not inline: an inline restore is skipped when an
  // assertion throws, leaking a confirm() that always returns true into every
  // later test that branches on it.
  let confirmSpy: jest.SpyInstance | undefined;
  afterEach(() => {
    confirmSpy?.mockRestore();
    confirmSpy = undefined;
  });

  test('removing the background clears a previous upload note', async () => {
    const spy = jest.fn();
    confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    fireEvent.change(uploadInput(), { target: { files: [svgFile()] } });
    await screen.findByTestId('bg-image-upload-note');
    fireEvent.click(screen.getByTestId('bg-image-remove'));
    expect(screen.queryByTestId('bg-image-upload-note')).toBeNull();
  });

  test('a linked URL stays editable and is shown verbatim', () => {
    const initial = withBackground();
    initial.settings.panel.backgroundImage!.url = 'https://example.com/bg.png';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    const field = document.querySelector('input[name="bgImageURL"]') as HTMLInputElement;
    expect(field.value).toBe('https://example.com/bg.png');
    expect(field.readOnly).toBe(false);
  });

  // #133 (d8a582d), #722: a javascript: URL typed into the image source is
  // kept as typed and marked, and the panel draws it only through
  // sanitizeImageSource; a safe URL is stored verbatim.
  test('a typed unsafe URL is kept and marked, and a safe one is stored', () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const field = document.querySelector('input[name="bgImageURL"]')!;

    fireEvent.change(field, { target: { value: 'javascript:alert(1)' } });
    expect(lastValue(spy).settings.panel.backgroundImage!.url).toBe('javascript:alert(1)');
    expect(field).toHaveValue('javascript:alert(1)');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('Use an http(s) address or a path such as /public/img/background.png.');

    fireEvent.change(field, { target: { value: 'https://grafana.example/bg.png' } });
    expect(lastValue(spy).settings.panel.backgroundImage!.url).toBe('https://grafana.example/bg.png');
  });
});

// #233 (d96e5a6): the Display Timestamp switch wrote into the frozen
// props.value, which throws in the harness and never reaches onChange.
test('display timestamp toggle delivers a new weathermap (#233)', () => {
  const initial = getData(theme);
  const start = initial.settings.panel.showTimestamp;
  const spy = jest.fn();
  render(<Harness initial={initial} onChangeSpy={spy} />);

  let el: HTMLElement | null = screen.getByText('Display Timestamp');
  while (el && !el.querySelector('input[type="checkbox"]')) {
    el = el.parentElement;
  }
  fireEvent.click(el!.querySelector('input[type="checkbox"]')!);

  expect(spy).toHaveBeenCalledTimes(1);
  expect(lastValue(spy)).not.toBe(initial);
  expect(lastValue(spy).settings.panel.showTimestamp).toBe(!start);
});

// Missing data shows as (#568): one panel option, next to Value Display Mode.
// A map saved before it has no key, which reads as Down while its queries
// return data, and as Unknown when they return none (#722); the editor says
// so and offers Unknown in one click, and changes nothing until someone does.
describe('Missing Data Shows As (#568)', () => {
  const pick = async (option: string) => {
    fireEvent.keyDown(screen.getByLabelText('Missing Data Shows As'), { key: 'ArrowDown' });
    const menu = await screen.findByLabelText('Select options menu');
    fireEvent.click(within(menu).getByText(option));
  };

  test('a saved map without the setting shows Down, with a hint that offers Unknown', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    expect(screen.getByText('Down')).toBeInTheDocument();
    // What the map draws (drawnMissingData): Down only while data comes back.
    expect(screen.getByTestId('nwm-missing-data-hint')).toHaveTextContent(
      'Saved before this option: a missing reading shows as Down while the queries return data, and as Unknown when they return none.'
    );
    expect(screen.getByTestId('nwm-missing-data-hint')).not.toHaveTextContent(/failed or empty query shows as Down/);
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Use Unknown' }));
    expect(lastValue(spy).settings.missingData).toBe('unknown');
    expect(screen.queryByTestId('nwm-missing-data-hint')).toBeNull();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  test('each choice is saved as picked, Down included', async () => {
    const spy = jest.fn();
    const initial = getData(theme);
    initial.settings.missingData = 'unknown';
    render(<Harness initial={initial} onChangeSpy={spy} />);
    expect(screen.queryByTestId('nwm-missing-data-hint')).toBeNull();

    await pick('Lowest threshold');
    expect(lastValue(spy).settings.missingData).toBe('lowestThreshold');
    await pick('Down');
    // Saved explicitly: the hint is for maps that never chose.
    expect(lastValue(spy).settings.missingData).toBe('down');
    expect(screen.queryByTestId('nwm-missing-data-hint')).toBeNull();
  });
});

// Minimum Label Size (#545): under Link Font Size, in screen pixels, 0 = off.
// A map saved before it has no key, which reads as off; the editor says so
// and offers the new maps' 9 px in one click, and changes nothing until
// someone does.
describe('Minimum Label Size (#545)', () => {
  const handle = () => screen.getByRole('slider', { name: 'Minimum Label Size (px)' });

  test('a saved map without the setting shows 0 (off), with a hint that offers 9 px', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    expect(handle()).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByTestId('nwm-min-label-size-hint')).toHaveTextContent(/labels shrink with the map/);
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Use 9 px' }));
    expect(lastValue(spy).settings.fontSizing).toEqual({ node: 10, link: 7, minOnScreen: 9 });
    expect(screen.queryByTestId('nwm-min-label-size-hint')).toBeNull();
    expect(handle()).toHaveAttribute('aria-valuenow', '9');
  });

  test('the slider saves the size, and 0 is saved too: the hint is for maps that never chose', () => {
    const spy = jest.fn();
    const initial = getData(theme);
    initial.settings.fontSizing.minOnScreen = 9;
    render(<Harness initial={initial} onChangeSpy={spy} />);
    expect(screen.queryByTestId('nwm-min-label-size-hint')).toBeNull();

    fireEvent.keyDown(handle(), { key: 'ArrowRight', keyCode: 39 });
    expect(lastValue(spy).settings.fontSizing.minOnScreen).toBe(10);
    fireEvent.keyDown(handle(), { key: 'Home', keyCode: 36 });
    expect(lastValue(spy).settings.fontSizing.minOnScreen).toBe(0);
    expect(screen.queryByTestId('nwm-min-label-size-hint')).toBeNull();
    // The font sizes beside it are left as they were.
    expect(lastValue(spy).settings.fontSizing).toEqual({ node: 10, link: 7, minOnScreen: 0 });
  });

  test('a hand-edited value it cannot use shows as off, and is not rewritten', () => {
    const spy = jest.fn();
    const initial = getData(theme);
    initial.settings.fontSizing.minOnScreen = 'big' as unknown as number;
    render(<Harness initial={initial} onChangeSpy={spy} />);
    expect(handle()).toHaveAttribute('aria-valuenow', '0');
    expect(spy).not.toHaveBeenCalled();
  });
});

// Every control in the form, driven once against a deep-frozen value: none may
// throw, and each onChange must carry a new object that differs from the one
// it replaced (#225, #233). The count is how many controls must deliver a
// change, so a handler that stops calling onChange fails too. Each sweep runs
// in parts so each fits its timeout (#621). See src/test/editorSweep.tsx.
describe('every PanelForm control delivers new state without mutating props.value', () => {
  describe('default sections', () => {
    const sweep = sweepInParts({ Form: PanelForm, initial: richMap }, 4);
    test.each(sweep.parts)(
      'controls, part %i of 4',
      async (n) => {
        expect(await sweep.run(n)).toEqual([]);
      },
      SWEEP_PART_TIMEOUT
    );

    test('each control delivers a change', () => {
      const { changed, silent } = sweep.totals();
      // Pinned exactly: a control that stops delivering moves into `silent`, a
      // removed one lowers the count, and a new one has to be classified here.
      expect(silent).toEqual([]);
      // 56: Show Zones (#530) joined the Layers switches, and the Respect
      // Reduced Motion switch is gone (#694). Missing Data Shows As and its
      // Use Unknown hint (#568) make 58, Minimum Label Size and its Use 9 px
      // hint (#545) 60, Port Labels Outside Parallel Links (#557) 61, and
      // Show Link Type Markers (#268) 62.
      expect(changed).toHaveLength(62);
    });
  });

  // Sections PanelForm only shows once their feature is in use.
  describe('every optional section shown', () => {
    const sweep = sweepInParts(
      {
        Form: PanelForm,
        initial: () => {
          const wm = richMap();
          const { settings } = wm;
          settings.panel.backgroundImage = { url: 'https://example.com/bg.png', fit: 'contain' };
          settings.panel.grid = { ...settings.panel.grid, enabled: true };
          settings.link.flowAnimation = { enabled: true, speed: 2 };
          settings.link.dynamicStroke = { enabled: true, minWidth: 1, maxWidth: 10 };
          settings.statusLegend = {
            enabled: true,
            position: { x: 1, y: 1 },
            items: [{ color: '#73BF69', label: 'up' }],
          };
          settings.scale = { ...settings.scale, fontColor: '#FFFFFF', backgroundColor: '#000000' };
          return wm;
        },
      },
      4
    );
    test.each(sweep.parts)(
      'controls, part %i of 4',
      async (n) => {
        expect(await sweep.run(n)).toEqual([]);
      },
      SWEEP_PART_TIMEOUT
    );

    test('each control delivers a change', () => {
      const { changed, silent } = sweep.totals();
      // Pinned exactly: a control that stops delivering moves into `silent`, a
      // removed one lowers the count, and a new one has to be classified here.
      expect(silent).toEqual([]);
      // Missing Data Shows As and its Use Unknown hint (#568) are two of them,
      // Minimum Label Size and its Use 9 px hint (#545) two more, Port
      // Labels Outside Parallel Links (#557) another, and Show Link Type
      // Markers and List Link Types (#268) two more.
      expect(changed).toHaveLength(79);
    });
  });
});

// The viewer's reduced-motion setting always applies, so the editor has no
// switch to override it. A map saved with the old option keeps it: the editor
// neither shows nor drops it.
describe('reduced motion in the Animation options', () => {
  test('there is no Respect Reduced Motion switch', () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
    expect(screen.queryByText('Respect Reduced Motion')).toBeNull();
    expect(screen.getByText('Pause In Edit Mode')).toBeInTheDocument();
  });

  test('a saved respectReducedMotion is kept through other animation edits', () => {
    const initial = getData(theme);
    initial.settings.animation = { enabled: false, respectReducedMotion: false };
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    fireEvent.click(screen.getByTestId('nwm-animation-enabled'));
    expect(lastValue(spy).settings.animation).toEqual({ enabled: true, respectReducedMotion: false });
  });
});

describe('layer visibility switches (#269)', () => {
  // Targeted by test id rather than by walking up from the label text: the
  // E2E suite needs a locator that survives Grafana's own markup changing, so
  // the switches carry ids and both suites use them.
  const switchFor = (layer: string) => screen.getByTestId(`layer-${layer}`) as HTMLInputElement;

  test('all four read as on for a map with no layer settings', () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
    expect(switchFor('nodeLabels').checked).toBe(true);
    expect(switchFor('valueLabels').checked).toBe(true);
    expect(switchFor('portLabels').checked).toBe(true);
    expect(switchFor('zones').checked).toBe(true);
    // The visible labels are what the docs and the issue name.
    expect(screen.getByText('Show Node Labels')).toBeInTheDocument();
    expect(screen.getByText('Show Value Labels')).toBeInTheDocument();
    expect(screen.getByText('Show Port Labels')).toBeInTheDocument();
    expect(screen.getByText('Show Zones')).toBeInTheDocument();
  });

  test.each([['nodeLabels'], ['valueLabels'], ['portLabels'], ['zones']])('%s writes only its own flag', (key) => {
    const label = key;
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    fireEvent.click(switchFor(label));
    expect(lastValue(spy).settings.layers).toEqual({ [key]: false });
    expect(switchFor(label).checked).toBe(false);
  });

  test('toggling one layer leaves the others untouched', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    fireEvent.click(switchFor('nodeLabels'));
    fireEvent.click(switchFor('portLabels'));
    expect(lastValue(spy).settings.layers).toEqual({ nodeLabels: false, portLabels: false });
    expect(switchFor('valueLabels').checked).toBe(true);
  });

  test('turning a layer back on records it rather than dropping the key', () => {
    // Explicit true and absent both mean visible, so either is correct — this
    // pins the round trip so a later refactor cannot flip the read-time default.
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    fireEvent.click(switchFor('valueLabels'));
    fireEvent.click(switchFor('valueLabels'));
    expect(lastValue(spy).settings.layers!.valueLabels).toBe(true);
    expect(switchFor('valueLabels').checked).toBe(true);
  });

  test('the switches never touch anything outside settings.layers', () => {
    const before = JSON.parse(JSON.stringify(getData(theme)));
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    fireEvent.click(switchFor('nodeLabels'));
    const after = JSON.parse(JSON.stringify(lastValue(spy)));
    delete after.settings.layers;
    expect(after).toEqual(before);
  });
});

// UX review: the tooltip section heading read "Tootlip Options", an "Arrow
// Options" heading had nothing under it, and the background confirm was
// missing a word.
describe('editor copy', () => {
  test('the tooltip heading is spelt right and no empty Arrow Options heading is left', () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
    expect(screen.getByText('Tooltip Options')).toBeInTheDocument();
    expect(screen.queryByText('Tootlip Options')).toBeNull();
    expect(screen.queryByText('Arrow Options')).toBeNull();
    // The section that followed it is still there.
    expect(screen.getByText('Link Visualization')).toBeInTheDocument();
  });

  test('removing the background image asks a whole sentence', () => {
    const initial = getData(theme);
    initial.settings.panel.backgroundImage = { url: 'https://example.com/bg.png', fit: 'contain' };
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
      fireEvent.click(screen.getByTestId('bg-image-remove'));
      expect(confirmSpy).toHaveBeenCalledWith('Are you sure you want to remove the background image?');
    } finally {
      confirmSpy.mockRestore();
    }
  });
});

// UX review: with Scale Font Color on Auto the swatch showed #ffffff, but on
// a light background the scale draws dark text. The swatch now shows the
// color the scale draws with, and an "Auto" chip says it is automatic.
describe('Scale Font Color on Auto', () => {
  const scaleFontColor = () => within(screen.getByText(/Scale Font Color/).closest('label')!);
  const swatch = (color: string) => scaleFontColor().queryByRole('button', { name: `${color} color` });

  test.each([
    ['a light background', '#ffffff'],
    ['a dark background', '#111217'],
    ['a background image over a light color', 'image|#f4f5f5|https://example.com/bg.png'],
  ])('on %s it shows the color the scale draws with', (_, background) => {
    const initial = getData(theme);
    initial.settings.panel.backgroundColor = background;
    delete initial.settings.scale.fontColor;
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);

    const base = background.startsWith('image') ? background.split('|')[1] : background;
    // The editor renders with Grafana's default theme, as ColorScale does.
    const drawn = createTheme().colors.getContrastText(base);
    expect(swatch(drawn)).toBeInTheDocument();
    // Plain text, not a button: it is already automatic.
    expect(scaleFontColor().getByText('Auto').closest('button')).toBeNull();
    expect(scaleFontColor().queryByRole('button', { name: 'Reset to Auto' })).toBeNull();
    if (drawn.toLowerCase() !== '#ffffff') {
      expect(swatch('#ffffff')).toBeNull();
    }
  });

  // A saved background Grafana's colour parser rejects (a named colour,
  // `transparent`) went straight to getContrastText, which threw while the
  // editor rendered. The swatch reads it as the legend does (#574).
  test.each([
    ['white', '#ffffff'],
    ['black', '#000000'],
    ['transparent', undefined],
    ['image|white|https://example.com/bg.png', '#ffffff'],
  ])('on a saved %s background it shows the color the legend draws with', (background, sameAs) => {
    const initial = getData(theme);
    initial.settings.panel.backgroundColor = background;
    delete initial.settings.scale.fontColor;
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);

    const drawn = contrastTextOn(background, createTheme());
    if (sameAs) {
      expect(drawn).toBe(createTheme().colors.getContrastText(sameAs));
    }
    expect(swatch(drawn)).toBeInTheDocument();
    expect(scaleFontColor().getByText('Auto')).toBeInTheDocument();
  });

  test('a chosen color is shown as chosen, with Reset to Auto to go back (control)', () => {
    const initial = getData(theme);
    initial.settings.scale.fontColor = '#ff00cc';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    expect(swatch('#ff00cc')).toBeInTheDocument();
    // The way back, and no "Auto" state text.
    expect(scaleFontColor().getByRole('button', { name: 'Reset to Auto' })).toBeInTheDocument();
    expect(scaleFontColor().queryByText('Auto')).toBeNull();
  });
});

// Grafana's UnitPicker gives its input no id or name up to 12.x, so a label
// beside it doesn't name it and screen readers read its placeholder, "Choose".
test('the Default Link Units picker is named by its label, not by its placeholder, also while searching', async () => {
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
  const input = screen.getByRole('textbox', { name: 'Default Link Units' });
  expect(screen.queryByRole('textbox', { name: 'Choose' })).toBeNull();
  // Typing swaps it for Grafana's search box, a new input that needs the name too.
  fireEvent.keyDown(input, { key: 'b' });
  expect(await screen.findByRole('combobox', { name: 'Default Link Units' })).toBeInTheDocument();
});

// Upload Image was the browser's raw <input type="file">: its own "Choose
// File / No file chosen" look in every browser, unlike every other control in
// the editor. It is now Grafana's FileUpload: a button (a label for the
// hidden input) that Tab reaches through the input.
describe('Upload Image is a Grafana file picker, not the raw browser input', () => {
  const withBackground = () => {
    const initial = getData(theme);
    initial.settings.panel.backgroundImage = { url: '', fit: 'contain' };
    return initial;
  };

  test('the visible control is a button-styled label for a hidden file input', () => {
    render(
      <>
        <Harness initial={withBackground()} onChangeSpy={jest.fn()} />
        <Button>Reference</Button>
      </>
    );
    const input = uploadInput();
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml');
    // The browser's own control is hidden; the label draws the button.
    expect(getComputedStyle(input).opacity).toBe('0');
    const label = screen.getByText('Choose image').closest('label')!;
    expect(label).toHaveAttribute('for', input.id);
    expect(getComputedStyle(label).backgroundColor).toBe(
      getComputedStyle(screen.getByRole('button', { name: 'Reference' })).backgroundColor
    );
    // Tab reaches it: the input itself stays in the tab order.
    expect(input.tabIndex).toBe(0);
  });

  // The small size was 24 px tall in a 32 px row, so the button sat off the
  // Upload Image label's line.
  test('the button is as tall as its row, level with the Upload Image label', () => {
    render(<Harness initial={withBackground()} onChangeSpy={jest.fn()} />);
    const button = screen.getByText('Choose image').closest('label')!;
    const rowLabel = screen.getByText('Upload Image').closest('label')!;
    expect(getComputedStyle(rowLabel).height).toBe('32px');
    expect(getComputedStyle(button).height).toBe(getComputedStyle(rowLabel).height);
  });

  // A browser fires no change event when the file picked is the one already
  // chosen. The handler clears the input after each pick, so picking the same
  // image again (after removing it, say) still uploads it.
  test('the input is cleared after each pick, so the same file can be picked again', async () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const input = uploadInput();
    // Count what is written to this input's value. React keeps its own value
    // property on the element, so wrap that one when it is there.
    const own =
      Object.getOwnPropertyDescriptor(input, 'value') ??
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    const written: string[] = [];
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: own.get,
      set(this: HTMLInputElement, v: string) {
        written.push(v);
        own.set!.call(this, v);
      },
    });
    const file = new File([new Uint8Array(512).fill(60)], 'rack.svg', { type: 'image/svg+xml' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(written).toEqual(['']);
    // The pick itself still lands.
    await screen.findByTestId('bg-image-upload-note');
    expect(lastValue(spy).settings.panel.backgroundImage!.url.startsWith('data:image/svg+xml;base64,')).toBe(true);
  });
});

// Port Labels Outside Parallel Links (#557): the switch shows the saved
// setting, absent reads off, on saves true and off removes the key, so a map
// that turns it off again is saved as it was.
describe('Port Labels Outside Parallel Links switch (#557)', () => {
  test('on saves true; off removes the key', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    const toggle = screen.getByLabelText('Port Labels Outside Parallel Links') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(lastValue(spy).settings.link.portLabelsOutside).toBe(true);
    expect((screen.getByLabelText('Port Labels Outside Parallel Links') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Port Labels Outside Parallel Links'));
    expect(lastValue(spy).settings.link).not.toHaveProperty('portLabelsOutside');
  });
});
