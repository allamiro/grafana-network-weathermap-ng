// Panel options for link types (#268): Layers → Show Link Type Markers, and
// Status Legend → List Link Types. Each writes only its own key, and a map
// that never touched them saves neither.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { PanelForm } from './PanelForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';

const Harness = ({ initial, onChangeSpy }: { initial: Weathermap; onChangeSpy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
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
const markersSwitch = () => screen.getByTestId('layer-typeMarkers') as HTMLInputElement;
const listSwitch = () => screen.queryByTestId('status-legend-link-types-switch') as HTMLInputElement | null;

describe('Show Link Type Markers (#268)', () => {
  test('reads as on for a map with no layer settings, and writes only its own flag', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    expect(screen.getByText('Show Link Type Markers')).toBeInTheDocument();
    expect(markersSwitch().checked).toBe(true);
    fireEvent.click(markersSwitch());
    expect(lastValue(spy).settings.layers).toEqual({ typeMarkers: false });
    expect(markersSwitch().checked).toBe(false);
  });
});

describe('Status Legend → List Link Types (#268)', () => {
  test('shows only while the status legend is on, off by default', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    expect(listSwitch()).toBeNull();
    let field: HTMLElement | null = screen.getByText('Show Status Legend');
    while (field && !field.querySelector('input[type="checkbox"]')) {
      field = field.parentElement;
    }
    fireEvent.click(field!.querySelector('input[type="checkbox"]')!);
    expect(lastValue(spy).settings.statusLegend).not.toHaveProperty('linkTypes');
    expect(listSwitch()!.checked).toBe(false);
  });

  test('on saves linkTypes: true; off removes the key', () => {
    const spy = jest.fn();
    const initial = getData(theme);
    initial.settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items: [] };
    render(<Harness initial={initial} onChangeSpy={spy} />);
    fireEvent.click(listSwitch()!);
    expect(lastValue(spy).settings.statusLegend).toEqual({ ...initial.settings.statusLegend, linkTypes: true });
    expect(listSwitch()!.checked).toBe(true);
    fireEvent.click(listSwitch()!);
    expect(lastValue(spy).settings.statusLegend).toEqual(initial.settings.statusLegend);
    expect(lastValue(spy).settings.statusLegend).not.toHaveProperty('linkTypes');
  });
});
