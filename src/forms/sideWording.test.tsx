// The link tooltip names each side after its direction label or the end it
// was measured at ("at CORE-A", #596), and lists the A side first (#571). The
// editor still said "Inbound" and "Outbound" for the same sides: the A
// direction label's placeholder read "e.g. Outbound", a metric's A Side Query
// help said the tooltip shows it as "Inbound" (LinkForm.sideQueryHelp.test),
// and "Outbound Graph Color" coloured the A side's line and legend swatch.
// The editor now names the sides as the tooltip does.
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps, toDataFrame } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { PanelForm } from './PanelForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { pickOption } from '../test/editorSweep';

const frame = (refId: string, name: string) =>
  toDataFrame({
    refId,
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values: [10, 20], config: { displayNameFromDS: name } },
    ],
  });
const FRAMES = [frame('A', 'snr-at-a'), frame('B', 'snr-at-z')];

const harness = (Form: typeof LinkForm | typeof PanelForm) =>
  function Harness({ initial, onChangeSpy }: { initial: Weathermap; onChangeSpy: jest.Mock }) {
    const [wm, setWm] = useState(initial);
    const props = {
      value: deepFreeze(wm),
      onChange: (v: Weathermap) => {
        onChangeSpy(v);
        setWm(v);
      },
      context: { data: FRAMES },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    return <Form {...props} />;
  };
const LinkHarness = harness(LinkForm);
const PanelHarness = harness(PanelForm);

const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

const mapWithMetric = () => {
  const wm = getData(theme);
  wm.links[0].tooltipMetrics = [{ label: 'SNR' }];
  return wm;
};

const renderLinkForm = async (wm = mapWithMetric(), spy = jest.fn(), linkOption = /Node A/) => {
  const view = render(<LinkHarness initial={wm} onChangeSpy={spy} />);
  let control: HTMLElement | null = screen.getByText('Select a link').parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText(linkOption));
  return view;
};

describe('the link editor names the sides as the tooltip does', () => {
  test("a tooltip metric's A Side Query sets its A reading and its Z Side Query its Z reading", async () => {
    const spy = jest.fn();
    await renderLinkForm(mapWithMetric(), spy);

    await pickOption('Select A side query', /snr-at-a/);
    expect(lastValue(spy).links[0].tooltipMetrics![0]).toMatchObject({ queryA: 'snr-at-a' });
    expect(lastValue(spy).links[0].tooltipMetrics![0].queryZ).toBeUndefined();

    await pickOption('Select Z side query', /snr-at-z/);
    expect(lastValue(spy).links[0].tooltipMetrics![0]).toMatchObject({ queryA: 'snr-at-a', queryZ: 'snr-at-z' });
  });

  test("an empty direction label shows the tooltip's name for that side", async () => {
    const { container } = await renderLinkForm();
    const placeholder = (side: 'A' | 'Z') =>
      container.querySelector<HTMLInputElement>(`input[name="${side}directionLabel"]`)!.placeholder;
    expect(placeholder('A')).toBe('at Node A');
    expect(placeholder('Z')).toBe('at Node B');
  });

  test('an end without a label: the placeholder reads "A side", as the tooltip does', async () => {
    const wm = mapWithMetric();
    wm.links[0].nodes[0].label = '';
    wm.nodes[0].label = '';
    const { container } = await renderLinkForm(wm, jest.fn(), /Node B/);
    expect(container.querySelector<HTMLInputElement>('input[name="AdirectionLabel"]')!.placeholder).toBe('A side');
  });
});

describe('the panel editor names the graph colours after the sides', () => {
  const pickerLabelled = (text: string) => {
    const label = screen.getByText((_, el) => el?.tagName === 'LABEL' && el.textContent?.trim() === text);
    return { label, swatch: within(label).getByRole('button') };
  };

  test("A Side Graph Color shows and sets the A side's colour, Z Side Graph Color the Z side's, A first", async () => {
    const wm = getData(theme);
    wm.settings.tooltip.outboundColor = 'blue';
    wm.settings.tooltip.inboundColor = 'green';
    const spy = jest.fn();
    render(<PanelHarness initial={wm} onChangeSpy={spy} />);

    const a = pickerLabelled('A Side Graph Color:');
    const z = pickerLabelled('Z Side Graph Color:');
    // The A line and its legend swatch use outboundColor (LinkTooltipGraph).
    expect(a.swatch).toHaveAttribute('aria-label', 'blue color');
    expect(z.swatch).toHaveAttribute('aria-label', 'green color');
    expect(a.label.compareDocumentPosition(z.label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(a.swatch);
    const reds = await waitFor(() => {
      const found = document.querySelectorAll<HTMLElement>('button[aria-label="red color"]');
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    fireEvent.click(reds[reds.length - 1]);
    // Grafana's palette stores its red as a hex value.
    await waitFor(() => expect(lastValue(spy).settings.tooltip.outboundColor).toBe('#F2495C'));
    expect(lastValue(spy).settings.tooltip.inboundColor).toBe('green');
  });
});

// The rule, for both editors: no field names a side "Inbound" or "Outbound".
test.each([
  ['the link editor, with a tooltip metric', renderLinkForm],
  ['the panel editor', async () => render(<PanelHarness initial={getData(theme)} onChangeSpy={jest.fn()} />)],
])('no field label or placeholder says Inbound or Outbound: %s', async (_name, renderForm) => {
  const { container } = await renderForm();
  const placeholders = Array.from(container.querySelectorAll('[placeholder]')).map((el) =>
    el.getAttribute('placeholder')
  );
  expect(container.textContent).not.toMatch(/inbound|outbound/i);
  expect(placeholders.join(' | ')).not.toMatch(/inbound|outbound/i);
});
