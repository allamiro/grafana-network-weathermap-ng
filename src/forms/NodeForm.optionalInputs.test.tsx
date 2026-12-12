import React, { useEffect, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';

// Text inputs bound to optional node fields (#586). Bound as value={undefined},
// React treats the input as uncontrolled: typing the first value warns that it
// "is changing an uncontrolled input to be controlled", and when the field
// goes back to undefined React leaves the old text in the box, so the editor
// shows a value the saved map no longer has. React logs each of those
// warnings once per file, so this file holds nothing else.

// Holds the editor's map in state, like the options pane, and hands the test
// a setter so it can replace the saved map from outside.
const Harness = ({ initial, expose }: { initial: Weathermap; expose: (set: (wm: Weathermap) => void) => void }) => {
  const [wm, setWm] = useState(initial);
  useEffect(() => expose(setWm), [expose]);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <NodeForm {...props} />;
};

const selectNodeA = async () => {
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
};

const nodeA = (wm: Weathermap) => wm.nodes.find((n) => n.label === 'Node A')!;

const controlledWarnings = (spy: jest.SpyInstance) =>
  spy.mock.calls.map((args) => String(args[0])).filter((message) => /controlled/.test(message));

describe('node text inputs bound to optional fields (#586)', () => {
  // The spy only watches: every call still reaches the console guard
  // (jest-console-guard.js), so an act() warning or any other error here
  // fails the test instead of being swallowed.
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error');
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  test('Dashboard Link: empty for a node without one, and empty again when it is cleared', async () => {
    const initial = getData(theme);
    expect(nodeA(initial).dashboardLink).toBeUndefined();
    let replaceMap: (wm: Weathermap) => void = () => {};
    const { container } = render(<Harness initial={initial} expose={(set) => (replaceMap = set)} />);
    await selectNodeA();
    const input = container.querySelector('input[name="Dashboard link"]') as HTMLInputElement;
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '/d/abc' } });
    expect(input.value).toBe('/d/abc');

    // The saved map goes back to no link (a dashboard reload, or a map
    // imported without one): the field must follow it, not keep the old text.
    act(() => replaceMap(structuredClone(initial)));
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('');

    expect(controlledWarnings(errorSpy)).toEqual([]);
  });

  test('Label: empty again when the node loses its label', async () => {
    const initial = getData(theme);
    let replaceMap: (wm: Weathermap) => void = () => {};
    const { container } = render(<Harness initial={initial} expose={(set) => (replaceMap = set)} />);
    await selectNodeA();
    const input = container.querySelector('input[name="label"]') as HTMLInputElement;
    expect(input.value).toBe('Node A');

    const unlabelled = structuredClone(initial);
    nodeA(unlabelled).label = undefined;
    act(() => replaceMap(unlabelled));
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('');

    expect(controlledWarnings(errorSpy)).toEqual([]);
  });
});
