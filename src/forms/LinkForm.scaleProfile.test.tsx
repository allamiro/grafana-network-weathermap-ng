// The link editor's Color Scale select (#469): a link picks one of the map's
// scale profiles, or the default scale. Choosing Default removes the key, so
// a link back on the default is saved exactly as before profiles. The select
// shows only on maps with profiles, so other maps' editors don't change.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { Weathermap } from 'types';
import { getData2, theme } from '../testData';
import { handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';
import { emotionStyle } from '../test/renderSnapshot';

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
  return <LinkForm {...props} />;
};

const openSelectShowing = (text: string) => {
  const shown = screen.getByText(text);
  let control: HTMLElement | null = shown.parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  const combobox = control?.querySelector('[role="combobox"]');
  expect(combobox).toBeTruthy();
  fireEvent.keyDown(combobox!, { key: 'ArrowDown' });
};

const selectFirstLink = async () => {
  openSelectShowing('Select a link');
  fireEvent.click((await screen.findAllByText(/Node A/))[0]);
};

const withProfiles = () => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  (wm as unknown as Record<string, unknown>).scaleProfiles = [
    { id: 'rx', name: 'Optical Rx', mode: 'value', unit: 'dBm', signedValues: true, thresholds: [] },
    { id: 'pon', name: 'PON B+', thresholds: [] },
  ];
  return wm;
};

// Whether an ancestor of the control (its field) is drawn at reduced opacity.
const dimmed = (el: HTMLElement) => {
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    if (emotionStyle(p).opacity === '0.5') {
      return true;
    }
  }
  return false;
};

const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
const linkProfile = (wm: Weathermap, i: number) => (wm.links[i] as unknown as Record<string, unknown>).scaleProfile;

describe('link editor: Color Scale (#469)', () => {
  test('a map without profiles shows no Color Scale select', async () => {
    render(<Harness initial={handleVersionedStateUpdates(getData2(theme), theme)} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    expect(screen.queryByText('Color Scale')).toBeNull();
    expect(screen.queryByText('Default (panel scale)')).toBeNull();
  });

  test('picking a profile saves its id on that link only', async () => {
    const spy = jest.fn();
    const initial = withProfiles();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();
    expect(screen.getByText('Color Scale')).toBeInTheDocument();

    openSelectShowing('Default (panel scale)');
    fireEvent.click(await screen.findByText('Optical Rx'));
    const next = last(spy);
    expect(next).not.toBe(initial);
    expect(linkProfile(next, 0)).toBe('rx');
    expect('scaleProfile' in next.links[1]).toBe(false);
    expect(next.scaleProfiles).toEqual(initial.scaleProfiles);
    // The select now shows the profile.
    expect(screen.getByText('Optical Rx')).toBeInTheDocument();
  });

  test('picking Default removes the key', async () => {
    const spy = jest.fn();
    const initial = withProfiles();
    (initial.links[0] as unknown as Record<string, unknown>).scaleProfile = 'pon';
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();
    openSelectShowing('PON B+');
    fireEvent.click(await screen.findByText('Default (panel scale)'));
    expect('scaleProfile' in last(spy).links[0]).toBe(false);
  });

  test('on a value-mode profile, Show Throughput as Percentage is disabled, since the link shows its value', async () => {
    const spy = jest.fn();
    const initial = withProfiles();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();
    const percentSwitch = () => screen.getByLabelText('Show Throughput as Percentage');
    // On the default scale it works as before.
    expect(percentSwitch()).toBeEnabled();

    openSelectShowing('Default (panel scale)');
    fireEvent.click(await screen.findByText('Optical Rx'));
    expect(percentSwitch()).toBeDisabled();
    // It looks disabled too: the field (label and switch) is dimmed.
    expect(dimmed(percentSwitch())).toBe(true);

    // A percent-mode profile keeps the switch.
    openSelectShowing('Optical Rx');
    fireEvent.click(await screen.findByText('PON B+'));
    expect(percentSwitch()).toBeEnabled();
    expect(dimmed(percentSwitch())).toBe(false);
  });

  test('a link without Link Units on a value-mode profile says it reads in the profile unit', async () => {
    const initial = withProfiles();
    (initial.links[0] as unknown as Record<string, unknown>).scaleProfile = 'rx';
    initial.links[0].units = undefined;
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    expect(screen.getByTestId('nwm-link-units-from-profile')).toHaveTextContent(
      'From profile (dBm). Pick a unit to override it.'
    );
  });

  test('no profile-unit hint with Link Units set, or on the default scale', async () => {
    const initial = withProfiles();
    (initial.links[0] as unknown as Record<string, unknown>).scaleProfile = 'rx';
    initial.links[0].units = 'dBm';
    initial.links[1].units = undefined;
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    expect(screen.queryByTestId('nwm-link-units-from-profile')).toBeNull();
  });

  test('a link on a profile that no longer exists says so, and Default clears it', async () => {
    const spy = jest.fn();
    const initial = handleVersionedStateUpdates(getData2(theme), theme);
    (initial.links[0] as unknown as Record<string, unknown>).scaleProfile = 'gone';
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();
    openSelectShowing('Missing profile');
    fireEvent.click(await screen.findByText('Default (panel scale)'));
    expect('scaleProfile' in last(spy).links[0]).toBe(false);
  });
});
