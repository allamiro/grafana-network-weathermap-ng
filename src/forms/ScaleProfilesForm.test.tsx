// The Scale Profiles editor (#469): add, edit, duplicate and delete the extra
// color scales of a map. Every change must arrive as a new options object
// (the harness deep-freezes what it renders, so an in-place write throws),
// and deleting a profile that links use must leave those links on the
// default scale with no dangling id.
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { ScaleProfilesForm } from './ScaleProfilesForm';
import { ScaleProfile, Weathermap } from 'types';
import { getData2, theme } from '../testData';
import { handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';
import { sweepEditor } from '../test/editorSweep';
import { emotionStyle } from '../test/renderSnapshot';
import { applyGrafanaOptionsChange } from '../test/grafanaOptions';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';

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
  return <ScaleProfilesForm {...props} />;
};

// The same editor behind Grafana's own options handling: each change is
// merged into the previous panel options, as Grafana does, and the editor is
// rendered again from what Grafana kept. `kept` receives those options.
const GrafanaHarness = ({ initial, kept }: { initial: Weathermap; kept: jest.Mock }) => {
  const [options, setOptions] = useState({ weathermap: initial });
  const props = {
    value: deepFreeze(options.weathermap),
    onChange: (v: Weathermap) => {
      const next = applyGrafanaOptionsChange(options, { ...options, weathermap: v });
      kept(next);
      setOptions(next);
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <ScaleProfilesForm {...props} />;
};

const optical = (): ScaleProfile => ({
  id: 'rx',
  name: 'Optical Rx',
  mode: 'value',
  unit: 'dBm',
  signedValues: true,
  thresholds: [
    { percent: -100, color: '#ff0000' },
    { percent: -36, color: '#00ff00' },
  ],
});
const pon = (): ScaleProfile => ({
  id: 'pon',
  name: 'PON B+',
  thresholds: [{ percent: 0, color: '#00ff00' }],
});

// Two links; the second one uses "rx" when asked.
const baseMap = (profiles?: ScaleProfile[], linkProfiles: Array<string | undefined> = []) => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  if (profiles) {
    wm.scaleProfiles = profiles;
  }
  linkProfiles.forEach((id, i) => {
    if (id !== undefined) {
      wm.links[i].scaleProfile = id;
    }
  });
  return wm;
};

const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
// A profile's group header: its name, then a one-line summary.
const header = (name: string) => screen.getByRole('button', { name: (n) => n.startsWith(`${name} `) });
const openProfile = (name: string) => fireEvent.click(header(name));

describe('Scale Profiles editor (#469)', () => {
  test('a map without profiles shows the add buttons and writes nothing', () => {
    const spy = jest.fn();
    render(<Harness initial={baseMap()} onChangeSpy={spy} />);
    expect(screen.getByRole('button', { name: 'Add Scale Profile' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Duplicate Default' })).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  test('Add Scale Profile adds an open profile with a unique name', () => {
    const spy = jest.fn();
    const initial = baseMap([{ ...pon(), name: 'Scale profile 1' }]);
    render(<Harness initial={initial} onChangeSpy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Scale Profile' }));

    const next = last(spy);
    expect(next).not.toBe(initial);
    expect(next.scaleProfiles).toHaveLength(2);
    const added = next.scaleProfiles![1];
    expect(added.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(added.name).toBe('Scale profile 2');
    expect(added.mode).toBe('value');
    expect(added.thresholds.length).toBeGreaterThan(0);
    // The rest of the map is untouched.
    expect(next.links).toBe(initial.links);
    expect(next.scale).toBe(initial.scale);
    // Opened, so its name can be typed straight away.
    expect(screen.getByDisplayValue('Scale profile 2')).toBeInTheDocument();
  });

  test('Show in Legend says no block is drawn while Show Scale Legend is off (#800)', () => {
    const helpWith = (showLegend?: boolean) => {
      const map = baseMap([optical()]);
      map.settings.scale.showLegend = showLegend;
      const { unmount } = render(<Harness initial={map} onChangeSpy={jest.fn()} />);
      openProfile('Optical Rx');
      const hidden = screen.queryByText(/^Not drawn while Show Scale Legend/) !== null;
      const drawn = screen.queryByText(/^A legend block below the default one/) !== null;
      unmount();
      return { hidden, drawn };
    };
    expect(helpWith(false)).toEqual({ hidden: true, drawn: false });
    expect(helpWith(undefined)).toEqual({ hidden: false, drawn: true });
  });

  test('edits the name, mode, unit switch, signed values, legend and thresholds of a profile', () => {
    const spy = jest.fn();
    const initial = baseMap([optical(), pon()]);
    render(<Harness initial={initial} onChangeSpy={spy} />);
    openProfile('Optical Rx');
    const group = () => screen.getByTestId('scale-profile-rx');

    fireEvent.change(within(group()).getByLabelText('Name'), { target: { value: 'ZR optics' } });
    expect(last(spy).scaleProfiles![0].name).toBe('ZR optics');
    expect(last(spy).scaleProfiles![1]).toEqual(pon());

    fireEvent.change(within(group()).getByLabelText('Legend Title'), { target: { value: 'Rx power (ZR)' } });
    expect(last(spy).scaleProfiles![0].legend).toEqual({ title: 'Rx power (ZR)' });

    fireEvent.click(within(group()).getByRole('switch', { name: /^Show in Legend/ }));
    expect(last(spy).scaleProfiles![0].legend).toEqual({ title: 'Rx power (ZR)', show: false });

    fireEvent.click(within(group()).getByRole('switch', { name: /^Signed Values/ }));
    expect(last(spy).scaleProfiles![0]).not.toHaveProperty('signedValues');

    fireEvent.click(within(group()).getByRole('radio', { name: 'Percentage' }));
    expect(last(spy).scaleProfiles![0].mode).toBe('percent');
    expect(within(group()).getByRole('radio', { name: 'Percentage' })).toBeChecked();

    // Thresholds: edit one (kept sorted), add one, delete one.
    const input = within(group()).getByLabelText('ZR optics threshold -36');
    fireEvent.change(input, { target: { value: '-120' } });
    fireEvent.blur(input);
    expect(last(spy).scaleProfiles![0].thresholds).toEqual([
      { percent: -120, color: '#00ff00' },
      { percent: -100, color: '#ff0000' },
    ]);
    fireEvent.click(within(group()).getByRole('button', { name: 'Add Scale Value' }));
    expect(last(spy).scaleProfiles![0].thresholds).toHaveLength(3);
    fireEvent.click(within(group()).getByRole('button', { name: 'Delete scale value -100%' }));
    expect(last(spy).scaleProfiles![0].thresholds).toEqual([
      { percent: -120, color: '#00ff00' },
      // Between its neighbours' green and red (#722).
      { percent: -110, color: '#D0A800' },
    ]);
    // The default scale and the links never change.
    expect(last(spy).scale).toBe(initial.scale);
    expect(last(spy).links).toBe(initial.links);
  });

  // A profile's scale values are deleted with the same named buttons as the
  // default scale's (#690): a real button the keyboard reaches, named after
  // the value as its box shows it, with no percent sign in value mode.
  test("each profile scale value has a delete button named after it, as the default scale's do", () => {
    const spy = jest.fn();
    render(
      <Harness
        initial={baseMap([
          optical(),
          { ...pon(), thresholds: [...pon().thresholds, { percent: 70, color: '#ff0000' }] },
        ])}
        onChangeSpy={spy}
      />
    );
    openProfile('Optical Rx');
    openProfile('PON B+');
    const names = (id: string) =>
      within(screen.getByTestId(`scale-profile-${id}`))
        .getAllByRole('button', { name: /^Delete scale value/ })
        .map((b) => b.getAttribute('aria-label'));
    expect(names('rx')).toEqual(['Delete scale value -100', 'Delete scale value -36']);
    expect(names('pon')).toEqual(['Delete scale value 0%', 'Delete scale value 70%']);

    const button = within(screen.getByTestId('scale-profile-pon')).getByRole('button', {
      name: 'Delete scale value 70%',
    });
    expect(button.tagName).toBe('BUTTON');
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(last(spy).scaleProfiles![1].thresholds).toEqual([{ percent: 0, color: '#00ff00' }]);
    expect(last(spy).scaleProfiles![0]).toEqual(optical());
    expect(names('pon')).toEqual(['Delete scale value 0%']);
  });

  // Clearing a scale asks first (#552), a profile's as the default's does.
  test('Clear All in a profile asks first, naming the profile, and Cancel keeps its values', async () => {
    const spy = jest.fn();
    render(<Harness initial={baseMap([optical(), pon()])} onChangeSpy={spy} />);
    openProfile('Optical Rx');
    const group = () => screen.getByTestId('scale-profile-rx');

    fireEvent.click(within(group()).getByRole('button', { name: /Clear All/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Clear Optical Rx scale')).toBeInTheDocument();
    expect(within(dialog).getByText('Clear 2 scale values?')).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(within(group()).getByRole('button', { name: /Clear All/ }));
    await confirmDelete();
    expect(last(spy).scaleProfiles![0].thresholds).toEqual([]);
    expect(last(spy).scaleProfiles![1]).toEqual(pon());
    await waitFor(() => expect(within(group()).getByRole('button', { name: 'Add Scale Value' })).toHaveFocus());
    expect(within(group()).getByRole('button', { name: /Clear All/ })).toBeDisabled();
  });

  test('a collapsed profile says how many links use it, then what it is, with no middots', () => {
    const wm = baseMap([optical(), { ...pon(), legend: { show: false } }], ['rx', 'rx']);
    const { container } = render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
    expect(header('Optical Rx')).toHaveTextContent('Optical Rx 2 links Absolute Value in dBm, signed');
    expect(header('PON B+')).toHaveTextContent('PON B+ No links Percentage, not in legend');
    // The link count leads, in an element of its own; the rest is muted.
    const usage = within(header('Optical Rx')).getByText('2 links');
    const details = within(header('Optical Rx')).getByText('Absolute Value in dBm, signed');
    expect(usage).not.toBe(details);
    expect(emotionStyle(usage).color).not.toBe(emotionStyle(details).color);
    expect(container.textContent).not.toContain('·');
  });

  test('a collapsed profile names its unit by symbol, not by id', () => {
    const temp = { id: 'temp', name: 'Chassis', mode: 'value' as const, unit: 'celsius', thresholds: [] };
    render(<Harness initial={baseMap([temp])} onChangeSpy={jest.fn()} />);
    expect(header('Chassis')).toHaveTextContent('Chassis No links Absolute Value in °C');
    // The section explains itself in one line; the rest is in a tooltip.
    expect(screen.getByText(/^Extra color scales that links can use\./)).toBeInTheDocument();
    expect(screen.getByLabelText('About scale profiles')).toBeInTheDocument();
  });

  test('the About scale profiles trigger is a named button with a 24 px target', () => {
    render(<Harness initial={baseMap([optical()])} onChangeSpy={jest.fn()} />);
    const trigger = screen.getByRole('button', { name: 'About scale profiles' });
    expect(emotionStyle(trigger)).toEqual(expect.objectContaining({ width: '24px', height: '24px' }));
  });

  test('Delete stands apart from the other actions, as an outline destructive button', () => {
    render(<Harness initial={baseMap([optical()])} onChangeSpy={jest.fn()} />);
    openProfile('Optical Rx');
    const group = screen.getByTestId('scale-profile-rx');
    const remove = within(group).getByRole('button', { name: 'Delete' });
    const duplicate = within(group).getByRole('button', { name: 'Duplicate' });
    // Same row, Duplicate first and Delete pushed to the far end; never next
    // to an Add button.
    expect(remove.parentElement).toBe(duplicate.parentElement);
    expect(remove.parentElement!.lastElementChild).toBe(remove);
    expect(emotionStyle(remove.parentElement!)['justify-content']).toBe('space-between');
    expect(within(remove.parentElement!).queryByRole('button', { name: /Add/ })).toBeNull();
  });

  test('a duplicate name shows a warning beside the name field', () => {
    render(<Harness initial={baseMap([optical(), { ...pon(), name: 'Optical Rx' }])} onChangeSpy={jest.fn()} />);
    const headers = screen.getAllByRole('button', { name: (n) => n.startsWith('Optical Rx ') });
    fireEvent.click(headers[0]);
    expect(
      within(screen.getByTestId('scale-profile-rx')).getByText(/Another profile has this name/)
    ).toBeInTheDocument();
  });

  test('Duplicate copies a profile under a new id and name', () => {
    const spy = jest.fn();
    render(<Harness initial={baseMap([optical()])} onChangeSpy={spy} />);
    openProfile('Optical Rx');
    fireEvent.click(within(screen.getByTestId('scale-profile-rx')).getByRole('button', { name: 'Duplicate' }));
    const [original, copy] = last(spy).scaleProfiles!;
    expect(original).toEqual(optical());
    expect(copy).toEqual({ ...optical(), id: copy.id, name: 'Optical Rx copy' });
    expect(copy.id).not.toBe('rx');
  });

  test('Duplicate Default copies the panel scale into a new profile', () => {
    const spy = jest.fn();
    const initial = baseMap();
    initial.settings.colorScaleMode = 'value';
    initial.settings.scale.scaleUnit = 'dBm';
    initial.settings.link.signedValues = true;
    initial.scale = [
      { percent: 0, color: '#aa0000' },
      { percent: -40, color: '#00aa00' },
    ];
    render(<Harness initial={initial} onChangeSpy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Default' }));
    const [copy] = last(spy).scaleProfiles!;
    expect(copy).toEqual({
      id: copy.id,
      name: 'Traffic Load copy',
      mode: 'value',
      unit: 'dBm',
      signedValues: true,
      thresholds: [
        { percent: -40, color: '#00aa00' },
        { percent: 0, color: '#aa0000' },
      ],
    });
    // The default itself is unchanged.
    expect(last(spy).scale).toBe(initial.scale);
    expect(last(spy).settings).toBe(initial.settings);
  });

  test('deleting a profile no link uses asks nothing; removing the last one removes the list', () => {
    const spy = jest.fn();
    render(<Harness initial={baseMap([pon()])} onChangeSpy={spy} />);
    openProfile('PON B+');
    fireEvent.click(within(screen.getByTestId('scale-profile-pon')).getByRole('button', { name: 'Delete' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(last(spy).scaleProfiles).toBeUndefined();
    // Saved, the map has no scaleProfiles key at all.
    expect(JSON.parse(JSON.stringify(last(spy)))).not.toHaveProperty('scaleProfiles');
  });

  test('deleting the last profile clears it from the options Grafana keeps, which merge the change into the old ones (#528 review)', async () => {
    const kept = jest.fn();
    const initial = baseMap([optical()], [undefined, 'rx']);
    render(<GrafanaHarness initial={initial} kept={kept} />);
    openProfile('Optical Rx');
    fireEvent.click(within(screen.getByTestId('scale-profile-rx')).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const options = kept.mock.calls[kept.mock.calls.length - 1][0] as { weathermap: Weathermap };
    // Gone from the options, from the saved JSON and from the editor.
    expect(options.weathermap.scaleProfiles).toBeUndefined();
    expect(JSON.parse(JSON.stringify(options)).weathermap).not.toHaveProperty('scaleProfiles');
    expect(screen.queryByRole('button', { name: (n) => n.startsWith('Optical Rx ') })).toBeNull();
    // The link that used it is back on the default: links are replaced whole.
    expect(options.weathermap.links[1]).not.toHaveProperty('scaleProfile');
  });

  test('deleting one of two profiles through Grafana keeps the other, and a profile edit can clear a field', () => {
    const kept = jest.fn();
    render(<GrafanaHarness initial={baseMap([optical(), pon()])} kept={kept} />);
    openProfile('Optical Rx');
    // Signed Values off removes the field from the profile (profiles are an array, replaced whole).
    fireEvent.click(within(screen.getByTestId('scale-profile-rx')).getByRole('switch', { name: /^Signed Values/ }));
    let options = kept.mock.calls[kept.mock.calls.length - 1][0] as { weathermap: Weathermap };
    expect(options.weathermap.scaleProfiles![0]).not.toHaveProperty('signedValues');

    fireEvent.click(within(screen.getByTestId('scale-profile-rx')).getByRole('button', { name: 'Delete' }));
    options = kept.mock.calls[kept.mock.calls.length - 1][0] as { weathermap: Weathermap };
    expect(options.weathermap.scaleProfiles!.map((p) => p.id)).toEqual(['pon']);
    expect(screen.queryByRole('button', { name: (n) => n.startsWith('Optical Rx ') })).toBeNull();
    expect(header('PON B+')).toBeInTheDocument();
  });

  test('deleting a profile links use asks first, then moves those links back to the default', async () => {
    const spy = jest.fn();
    const initial = baseMap([optical(), pon()], ['rx', 'rx']);
    initial.links.push({ ...structuredClone(initial.links[0]), id: 'pon-link', scaleProfile: 'pon' });
    render(<Harness initial={initial} onChangeSpy={spy} />);
    openProfile('Optical Rx');
    const remove = () =>
      fireEvent.click(within(screen.getByTestId('scale-profile-rx')).getByRole('button', { name: 'Delete' }));

    // Asked in Grafana's confirm dialog, which names what happens to the links.
    remove();
    let dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete scale profile');
    expect(dialog).toHaveTextContent('Delete "Optical Rx"? 2 links go back to the Default scale.');
    // Cancelled: nothing changes.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    remove();
    dialog = await screen.findByRole('dialog');
    // Grafana's dialog confirms through an async form submit.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(spy).toHaveBeenCalledTimes(1);
    const next = last(spy);
    expect(next.scaleProfiles).toEqual([pon()]);
    // The key is removed, not left empty or dangling.
    expect('scaleProfile' in next.links[0]).toBe(false);
    expect('scaleProfile' in next.links[1]).toBe(false);
    expect(next.links[2].scaleProfile).toBe('pon');
  });

  test('deleting a profile moves focus to the next profile, or to Add Scale Profile after the last one', () => {
    render(<Harness initial={baseMap([optical(), pon()])} onChangeSpy={jest.fn()} />);
    openProfile('Optical Rx');
    fireEvent.click(within(screen.getByTestId('scale-profile-rx')).getByRole('button', { name: 'Delete' }));
    expect(header('PON B+')).toHaveFocus();

    openProfile('PON B+');
    fireEvent.click(within(screen.getByTestId('scale-profile-pon')).getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('button', { name: 'Add Scale Profile' })).toHaveFocus();
  });

  test('the delete dialog hands focus back: to Delete on Cancel, to the next profile once deleted', async () => {
    render(<Harness initial={baseMap([optical(), pon()], ['rx'])} onChangeSpy={jest.fn()} />);
    openProfile('Optical Rx');
    const deleteButton = () => within(screen.getByTestId('scale-profile-rx')).getByRole('button', { name: 'Delete' });

    // A click that doesn't focus the button (as in Safari) leaves the dialog
    // nothing to hand focus back to; the editor still puts it on Delete.
    fireEvent.click(deleteButton());
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(deleteButton()).toHaveFocus());

    fireEvent.click(deleteButton());
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(header('PON B+')).toHaveFocus());
  });

  test('the Scale Unit picker sits in a labelled field, and only in value mode', () => {
    render(<Harness initial={baseMap([optical(), pon()])} onChangeSpy={jest.fn()} />);
    openProfile('Optical Rx');
    openProfile('PON B+');
    // The nearest element holding both the "Scale Unit" <label> and an input.
    const field = (id: string) => {
      const label = within(screen.getByTestId(`scale-profile-${id}`)).queryByText('Scale Unit');
      let el = label?.closest('label')?.parentElement ?? null;
      while (el && !el.querySelector('input')) {
        el = el.parentElement;
      }
      return el;
    };
    // The value-mode profile: a <label> beside the picker, in one field.
    expect(field('rx')!.querySelector('input[placeholder="Choose"]')).not.toBeNull();
    // The percent-mode profile has no unit.
    expect(field('pon')).toBeNull();
  });

  test('the Scale Unit picker is named "Scale Unit", closed and while searching, not by its placeholder (#528 review)', async () => {
    render(<Harness initial={baseMap([optical()])} onChangeSpy={jest.fn()} />);
    openProfile('Optical Rx');
    const rx = screen.getByTestId('scale-profile-rx');
    // Closed: the input that shows the current unit.
    const input = await within(rx).findByRole('textbox', { name: 'Scale Unit' });
    expect(within(rx).queryByRole('textbox', { name: 'Choose' })).toBeNull();
    // Typing swaps it for Grafana's search box, a new input that needs the name too.
    fireEvent.keyDown(input, { key: 'd' });
    expect(await within(rx).findByRole('combobox', { name: 'Scale Unit' })).toBeInTheDocument();
  });

  test('two open profiles: every control id on the page is unique', () => {
    const { container } = render(<Harness initial={baseMap([optical(), pon()])} onChangeSpy={jest.fn()} />);
    openProfile('Optical Rx');
    openProfile('PON B+');
    const ids = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(container.querySelector('#nwm-scale-profile-rx-threshold-0')).not.toBeNull();
    expect(container.querySelector('#nwm-scale-profile-pon-threshold-0')).not.toBeNull();
    // The default scale's ids belong to the Color Scale section, never here.
    expect(container.querySelector('#nwm-scale-threshold-0')).toBeNull();
  });

  test('malformed saved profiles still open the editor', () => {
    const wm = baseMap();
    (wm as unknown as Record<string, unknown>).scaleProfiles = [null, 'x', { name: 'no id' }, { ...pon(), legend: 7 }];
    render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
    openProfile('PON B+');
    expect(screen.getByTestId('scale-profile-pon')).toBeInTheDocument();
  });

  test('every control delivers a new options object and never writes into props.value', async () => {
    const { problems, silent } = await sweepEditor({
      Form: ScaleProfilesForm,
      initial: () => baseMap([optical(), pon()], [undefined, 'rx']),
      setup: async () => {
        openProfile('Optical Rx');
        openProfile('PON B+');
      },
    });
    expect(problems).toEqual([]);
    // The About trigger only shows its tooltip and the two group headers only
    // change what is open. The sweep confirms each dialog a control opens, so
    // Delete and Clear All deliver.
    expect(silent).toEqual([
      'button "About scale profiles"',
      'button "Optical Rx 1 link Absolute Value in dBm, signed"',
      'button "PON B+ No links Percentage"',
    ]);
  }, 60000);
});
