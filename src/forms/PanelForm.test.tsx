// Regression tests for numeric input handling (#200): blank numeric inputs
// report NaN via valueAsNumber, and NaN must never reach the saved options —
// it propagates into the panel viewBox and SVG geometry.
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { PanelForm } from './PanelForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { richMap, sweepEditor } from '../test/editorSweep';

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
  expect(screen.queryByRole('button', { name: 'Auto' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'None' })).toBeNull();
});

test('clearing a configured scale font color restores auto contrast (#278)', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  initial.settings.scale.fontColor = '#ff00cc';
  initial.settings.scale.backgroundColor = '#181b1f';
  render(<Harness initial={initial} onChangeSpy={spy} />);

  fireEvent.click(screen.getByRole('button', { name: 'Auto' }));
  expect(lastValue(spy).settings.scale.fontColor).toBeUndefined();
  // The background override is untouched by the font clear.
  expect(lastValue(spy).settings.scale.backgroundColor).toBe('#181b1f');

  fireEvent.click(screen.getByRole('button', { name: 'None' }));
  expect(lastValue(spy).settings.scale.backgroundColor).toBeUndefined();
});

// Background image upload (#344). jsdom has a real FileReader, so the whole
// read -> sanitize -> store path runs for real here.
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
    const input = screen.getByTestId('bg-image-upload') as HTMLInputElement;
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
    fireEvent.change(screen.getByTestId('bg-image-upload'), { target: { files: [huge] } });
    expect(screen.getByTestId('bg-image-upload-note').textContent).toMatch(/too large to embed/i);
    expect(spy).not.toHaveBeenCalled();
  });

  test('a file over the warn threshold embeds but says so', async () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const big = svgFile('big.svg', 2048);
    Object.defineProperty(big, 'size', { value: 2 * 1024 * 1024 });
    fireEvent.change(screen.getByTestId('bg-image-upload'), { target: { files: [big] } });
    await screen.findByTestId('bg-image-upload-note');
    expect(screen.getByTestId('bg-image-upload-note').textContent).toMatch(/slow every save|Large embeds/i);
    expect(lastValue(spy).settings.panel.backgroundImage!.url.startsWith('data:')).toBe(true);
  });

  test('an unsupported type is refused even if the picker is bypassed', async () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const bad = new File(['<script>'], 'evil.html', { type: 'text/html' });
    fireEvent.change(screen.getByTestId('bg-image-upload'), { target: { files: [bad] } });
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
    fireEvent.change(screen.getByTestId('bg-image-upload'), { target: { files: [svgFile()] } });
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

  // #133 (d8a582d): a javascript: URL typed into the image source is dropped
  // at input; a safe URL is stored verbatim.
  test('a typed unsafe URL is refused and a safe one is stored', () => {
    const spy = jest.fn();
    render(<Harness initial={withBackground()} onChangeSpy={spy} />);
    const field = document.querySelector('input[name="bgImageURL"]')!;

    fireEvent.change(field, { target: { value: 'javascript:alert(1)' } });
    expect(lastValue(spy).settings.panel.backgroundImage!.url).toBe('');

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
// A map saved before it has no key, which reads as Down; the editor says so
// and offers Unknown in one click, and changes nothing until someone does.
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
    expect(screen.getByTestId('nwm-missing-data-hint')).toHaveTextContent(/shows as Down/);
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

// Every control in the form, driven once against a deep-frozen value: none may
// throw, and each onChange must carry a new object that differs from the one
// it replaced (#225, #233). The count is how many controls must deliver a
// change, so a handler that stops calling onChange fails too. See
// src/test/editorSweep.tsx.
describe('every PanelForm control delivers new state without mutating props.value', () => {
  test('default sections', async () => {
    const { problems, changed, silent } = await sweepEditor({ Form: PanelForm, initial: richMap });
    expect(problems).toEqual([]);
    // Pinned exactly: a control that stops delivering moves into `silent`, a
    // removed one lowers the count, and a new one has to be classified here.
    expect(silent).toEqual([]);
    // Missing Data Shows As and its Use Unknown hint (#568) are two of them.
    expect(changed).toHaveLength(58);
  }, 30000);

  // Sections PanelForm only shows once their feature is in use.
  test('every optional section shown', async () => {
    const { problems, changed, silent } = await sweepEditor({
      Form: PanelForm,
      initial: () => {
        const wm = richMap();
        const { settings } = wm;
        settings.panel.backgroundImage = { url: 'https://example.com/bg.png', fit: 'contain' };
        settings.panel.grid = { ...settings.panel.grid, enabled: true };
        settings.link.flowAnimation = { enabled: true, speed: 2 };
        settings.link.dynamicStroke = { enabled: true, minWidth: 1, maxWidth: 10 };
        settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items: [{ color: '#73BF69', label: 'up' }] };
        settings.scale = { ...settings.scale, fontColor: '#FFFFFF', backgroundColor: '#000000' };
        return wm;
      },
    });
    expect(problems).toEqual([]);
    // Pinned exactly: a control that stops delivering moves into `silent`, a
    // removed one lowers the count, and a new one has to be classified here.
    expect(silent).toEqual([]);
    // Missing Data Shows As and its Use Unknown hint (#568) are two of them.
    expect(changed).toHaveLength(74);
  }, 30000);
});

describe('layer visibility switches (#269)', () => {
  // Targeted by test id rather than by walking up from the label text: the
  // E2E suite needs a locator that survives Grafana's own markup changing, so
  // the switches carry ids and both suites use them.
  const switchFor = (layer: string) => screen.getByTestId(`layer-${layer}`) as HTMLInputElement;

  test('all three read as on for a map with no layer settings', () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
    expect(switchFor('nodeLabels').checked).toBe(true);
    expect(switchFor('valueLabels').checked).toBe(true);
    expect(switchFor('portLabels').checked).toBe(true);
    // The visible labels are what the docs and the issue name.
    expect(screen.getByText('Show Node Labels')).toBeInTheDocument();
    expect(screen.getByText('Show Value Labels')).toBeInTheDocument();
    expect(screen.getByText('Show Port Labels')).toBeInTheDocument();
  });

  test.each([['nodeLabels'], ['valueLabels'], ['portLabels']])('%s writes only its own flag', (key) => {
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
