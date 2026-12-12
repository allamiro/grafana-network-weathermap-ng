import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { ColorForm } from './ColorForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { richMap, sweepEditor } from '../test/editorSweep';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';

// Stateful harness: the editor only re-renders when onChange delivers a new
// options object, which is exactly the behavior under test (#162).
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
  return <ColorForm {...props} />;
};

test('scale mode keeps its selected indicator after changing (#162)', () => {
  const spy = jest.fn();
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={spy} />);

  expect(screen.getByRole('radio', { name: 'Percentage' })).toBeChecked();

  const absolute = screen.getByRole('radio', { name: 'Absolute Value' });
  fireEvent.click(absolute);

  expect(absolute).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Percentage' })).not.toBeChecked();
  // The editor must receive a new object, not a mutation of the rendered one,
  // or the options pane can skip re-rendering on reference equality.
  expect(spy.mock.calls[0][0]).not.toBe(initial);
  expect(spy.mock.calls[0][0].settings.colorScaleMode).toBe('value');
});

test('scale mode radios have stable, deterministic ids', () => {
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);

  expect(screen.getByRole('radio', { name: 'Percentage' })).toHaveAttribute(
    'id',
    'option-percent-nwm-color-scale-mode'
  );
  expect(screen.getByRole('radio', { name: 'Absolute Value' })).toHaveAttribute(
    'id',
    'option-value-nwm-color-scale-mode'
  );
});

test('threshold inputs have explicit unique ids (#167)', () => {
  const initial = getData(theme);
  initial.scale = [
    { percent: 0, color: '#73BF69' },
    { percent: 50, color: '#C4162A' },
  ];
  render(<Harness initial={initial} onChangeSpy={jest.fn()} />);

  // Without explicit ids, Grafana 13's options-pane Field context assigns
  // every bare control the options-item id, producing duplicate ids.
  expect(document.getElementById('nwm-scale-threshold-0')).toBeInTheDocument();
  expect(document.getElementById('nwm-scale-threshold-1')).toBeInTheDocument();
});

// #200: clearing a threshold input and blurring must not save NaN into the
// scale; the previous threshold value is kept instead.
describe('number inputs do not store NaN (#200)', () => {
  test('clearing a threshold keeps the previous percent on blur', () => {
    const initial = getData(theme);
    initial.scale = [
      { percent: 10, color: '#111111' },
      { percent: 50, color: '#222222' },
    ];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);

    const threshold = screen.getByLabelText('Weathermap Threshold 10');
    fireEvent.change(threshold, { target: { value: '' } });
    fireEvent.blur(threshold);

    const updated: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(updated.scale.map((s) => s.percent)).toEqual([10, 50]);
    expect(updated.scale.some((s) => Number.isNaN(s.percent))).toBe(false);
  });

  test('0 is a valid threshold value', () => {
    const initial = getData(theme);
    initial.scale = [{ percent: 10, color: '#111111' }];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);

    const threshold = screen.getByLabelText('Weathermap Threshold 10');
    fireEvent.change(threshold, { target: { value: '0' } });
    fireEvent.blur(threshold);

    const updated: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(updated.scale[0].percent).toBe(0);
  });
});

// #225: the threshold commit must deliver a new weathermap/scale reference.
test('threshold commit delivers new object references (#225)', () => {
  const initial = getData(theme);
  initial.scale = [{ percent: 10, color: '#111111' }];
  const before = JSON.parse(JSON.stringify(initial));
  const spy = jest.fn();
  render(<Harness initial={initial} onChangeSpy={spy} />);

  const threshold = screen.getByLabelText('Weathermap Threshold 10');
  fireEvent.change(threshold, { target: { value: '35' } });
  fireEvent.blur(threshold);

  const updated: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
  expect(updated).not.toBe(initial);
  expect(updated.scale).not.toBe(initial.scale);
  expect(updated.scale[0].percent).toBe(35);
  expect(initial).toEqual(before);
});

// #226: a blanked threshold draft must render as an empty field, not a NaN
// value attribute (React logs "Received NaN for the value attribute").
test('clearing a threshold renders an empty field without React NaN warnings (#226)', () => {
  const initial = getData(theme);
  initial.scale = [{ percent: 10, color: '#111111' }];
  // Restored in finally: a failed step must not leave the spy in place for
  // the rest of the file (jest-console-guard.js).
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  let nanWarnings: unknown[][];
  try {
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);

    const threshold = screen.getByLabelText('Weathermap Threshold 10') as HTMLInputElement;
    fireEvent.change(threshold, { target: { value: '' } });

    expect(threshold.value).toBe('');
    // The rendered attribute is the reliable check. jsdom sanitizes the value
    // property of a number input to '' either way, and React logs the NaN
    // warning only once per process: after the #200 test above blanks a
    // threshold, this test saw no warning even with the bug back.
    expect(threshold.getAttribute('value')).toBe('');
    nanWarnings = errorSpy.mock.calls.filter((c) => String(c[0]).includes('Received NaN'));
  } finally {
    errorSpy.mockRestore();
  }
  expect(nanWarnings).toEqual([]);
});

// #233 (d96e5a6): the threshold color handler wrote into the frozen
// props.value, which throws in the harness and never reaches onChange.
test('threshold color change delivers a new weathermap (#233)', async () => {
  const initial = getData(theme);
  initial.scale = [{ percent: 10, color: '#111111' }];
  const spy = jest.fn();
  render(<Harness initial={initial} onChangeSpy={spy} />);

  // The swatch opens Grafana's real ColorPicker popover; pick a named color.
  fireEvent.click(screen.getByRole('button', { name: '#111111 color' }));
  fireEvent.click(await screen.findByRole('button', { name: 'red color' }));

  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0][0]).not.toBe(initial);
  expect(spy.mock.calls[0][0].scale[0].color).toBe('#F2495C');
});

// UX review: Clear All deleted the whole color scale on one click. It now
// asks first, with the count, and Cancel deletes nothing.
describe('Clear All scale values asks first', () => {
  test('it names how many scale values go, and Cancel keeps them', async () => {
    const initial = getData(theme);
    initial.scale = [
      { percent: 0, color: '#73BF69' },
      { percent: 50, color: '#FADE2A' },
      { percent: 80, color: '#F2495C' },
    ];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Clear color scale')).toBeInTheDocument();
    expect(within(dialog).getByText('Clear 3 scale values?')).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].scale).toEqual([]);
  });

  test('after the delete, focus moves to Add Scale Value', async () => {
    const initial = getData(theme);
    initial.scale = [{ percent: 0, color: '#73BF69' }];
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();
    await waitFor(() => expect(screen.getByRole('button', { name: /Add Scale Value/ })).toHaveFocus());
  });

  test('it has nothing to delete on an empty scale', () => {
    const initial = getData(theme);
    initial.scale = [];
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    expect(screen.getByRole('button', { name: /Clear All/ })).toBeDisabled();
  });
});

// Deleting a scale value was a bare 16 px <Icon onClick>: no role, no name,
// and Tab never reached it. Each is now a button named after the value it
// deletes.
describe('the scale value delete buttons', () => {
  const threeValues = () => {
    const wm = getData(theme);
    wm.scale = [
      { percent: 0, color: '#73BF69' },
      { percent: 50, color: '#C4162A' },
      { percent: 80, color: '#F2495C' },
    ];
    return wm;
  };
  const deleteButtons = () =>
    screen.getAllByRole('button', { name: /^Delete scale value/ }).map((b) => b.getAttribute('aria-label'));

  test('each scale value has a button named after it, which deletes that value', () => {
    const spy = jest.fn();
    render(<Harness initial={threeValues()} onChangeSpy={spy} />);
    expect(deleteButtons()).toEqual(['Delete scale value 0%', 'Delete scale value 50%', 'Delete scale value 80%']);

    fireEvent.click(screen.getByRole('button', { name: 'Delete scale value 50%' }));
    expect(spy.mock.calls[0][0].scale.map((t: { percent: number }) => t.percent)).toEqual([0, 80]);
    expect(deleteButtons()).toEqual(['Delete scale value 0%', 'Delete scale value 80%']);
  });

  test('they are real buttons, so Tab reaches them and Enter or Space presses them', () => {
    render(<Harness initial={threeValues()} onChangeSpy={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Delete scale value 80%' });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).not.toBeDisabled();
    button.focus();
    expect(button).toHaveFocus();
  });

  test('absolute value mode names the value without a percent sign', () => {
    const wm = threeValues();
    wm.settings.colorScaleMode = 'value';
    render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
    expect(deleteButtons()).toEqual(['Delete scale value 0', 'Delete scale value 50', 'Delete scale value 80']);
  });

  test('a blanked value still has a named button', () => {
    render(<Harness initial={threeValues()} onChangeSpy={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Weathermap Threshold 50'), { target: { value: '' } });
    expect(deleteButtons()).toEqual(['Delete scale value 0%', 'Delete scale value', 'Delete scale value 80%']);
  });
});

// Every control in the form, driven once against a deep-frozen value: none may
// throw, and each onChange must carry a new object that differs from the one
// it replaced (#225, #233). The count is how many controls must deliver a
// change, so a handler that stops calling onChange fails too. See
// src/test/editorSweep.tsx.
describe('every ColorForm control delivers new state without mutating props.value', () => {
  test('percentage mode', async () => {
    const { problems, changed, silent } = await sweepEditor({ Form: ColorForm, initial: richMap });
    expect(problems).toEqual([]);
    // Pinned exactly: a control that stops delivering moves into `silent`, a
    // removed one lowers the count, and a new one has to be classified here.
    expect(silent).toEqual([]);
    expect(changed).toHaveLength(9);
  }, 30000);

  // Absolute value mode adds the scale unit picker.
  test('absolute value mode', async () => {
    const { problems, changed, silent } = await sweepEditor({
      Form: ColorForm,
      initial: () => {
        const wm = richMap();
        wm.settings.colorScaleMode = 'value';
        return wm;
      },
    });
    expect(problems).toEqual([]);
    // Pinned exactly: a control that stops delivering moves into `silent`, a
    // removed one lowers the count, and a new one has to be classified here.
    expect(silent).toEqual([]);
    expect(changed).toHaveLength(10);
  }, 30000);
});

// Grafana's UnitPicker gives its input no id or name up to 12.x, so a label
// beside it doesn't name it and screen readers read its placeholder, "Choose".
test('the Scale Unit picker is named by its label, not by its placeholder', () => {
  const wm = getData(theme);
  wm.settings.colorScaleMode = 'value';
  render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
  expect(screen.getByRole('textbox', { name: 'Scale Unit' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Choose' })).toBeNull();
});
