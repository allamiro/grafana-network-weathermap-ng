// Grafana 13 draws a Collapse header as its label beside an expand
// IconButton; up to 12 the whole header is one button. After a profile is
// deleted, focus must reach the next profile's header control in both
// layouts (#528 review: focus fell to the page body). The jsdom tests in
// ScaleProfilesForm.test.tsx run Grafana 11's layout; this file swaps in the
// Grafana 13 one.
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { ScaleProfilesForm } from './ScaleProfilesForm';
import { ScaleProfile, Weathermap } from 'types';
import { getData2, theme } from '../testData';
import { handleVersionedStateUpdates } from 'utils';

jest.mock('@grafana/ui', () => {
  const actual = jest.requireActual('@grafana/ui');
  const react = jest.requireActual('react');
  // Grafana 13's Collapse: a header div holding an IconButton named by the
  // label next to it.
  const ControlledCollapse = ({ label, isOpen, children }: any) => {
    const [open, setOpen] = react.useState(!!isOpen);
    const labelId = react.useId();
    return react.createElement(
      'div',
      null,
      react.createElement(
        'div',
        { onClick: () => setOpen(!open) },
        react.createElement('button', { type: 'button', 'aria-labelledby': labelId, 'aria-expanded': open }),
        react.createElement('div', { id: labelId }, label)
      ),
      open ? react.createElement('div', null, children) : null
    );
  };
  return { ...actual, ControlledCollapse };
});

const Harness = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <ScaleProfilesForm {...props} />;
};

const profile = (id: string, name: string): ScaleProfile => ({
  id,
  name,
  thresholds: [{ percent: 0, color: '#00ff00' }],
});

test('Grafana 13 headers: deleting a profile moves focus to the next profile header, then to Add Scale Profile', () => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.scaleProfiles = [profile('a', 'Optical Rx'), profile('b', 'PON B+')];
  render(<Harness initial={wm} />);
  const header = (name: RegExp) => screen.getByRole('button', { name });

  fireEvent.click(header(/^Optical Rx/));
  const firstGroup = screen.getByTestId('scale-profile-a');
  fireEvent.click(within(firstGroup).getByRole('button', { name: 'Delete' }));
  expect(header(/^PON B\+/)).toHaveFocus();

  fireEvent.click(header(/^PON B\+/));
  fireEvent.click(within(screen.getByTestId('scale-profile-b')).getByRole('button', { name: 'Delete' }));
  expect(screen.getByRole('button', { name: 'Add Scale Profile' })).toHaveFocus();
});
