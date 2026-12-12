// The help text on a tooltip metric's side queries (UX review). It lives in
// an InlineField tooltip, opened from the label's info icon. The shared
// react-inlinesvg mock drops the icon's ref and event handlers, so this file
// keeps them (in its own file, so the mock cannot leak into other tests).
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { pickOption } from '../test/editorSweep';

jest.mock('react-inlinesvg', () => {
  const { createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ src, innerRef, loader, cacheRequests, ...rest }: Record<string, unknown>) =>
      createElement('svg', { ...rest, ref: innerRef, 'data-testid': String(src).replace(/(.+)\/(.+)\.svg$/, '$2') }),
  };
});

const Harness = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <LinkForm {...props} />;
};

const withMetric = (labels?: { A: string; Z: string }) => {
  const wm = getData(theme);
  wm.links[0].tooltipMetrics = [{ label: 'Errors', queryA: undefined, queryZ: undefined }];
  if (labels) {
    wm.links[0].sides.A.directionLabel = labels.A;
    wm.links[0].sides.Z.directionLabel = labels.Z;
  }
  return wm;
};

const helpOf = async (fieldLabel: string) => {
  const label = screen.getByText(fieldLabel).closest('label')!;
  fireEvent.mouseEnter(label.querySelector('[data-testid="info-circle"]')!);
  return (await screen.findByRole('tooltip')).textContent;
};

test.each([
  ['Metric 1 A Side Query', 'Shown in the tooltip as "Out", the A side\'s Direction Label.'],
  ['Metric 1 Z Side Query', 'Shown in the tooltip as "In", the Z side\'s Direction Label.'],
])('%s names the direction label the tooltip prints', async (field, help) => {
  render(<Harness initial={withMetric({ A: 'Out', Z: 'In' })} />);
  await pickOption('Select a link', /Node A <> Node B/);
  expect(await helpOf(field)).toBe(help);
});

test.each([
  ['Metric 1 A Side Query', 'Shown in the tooltip as "at Node A". Set the A side\'s Direction Label to rename it.'],
  ['Metric 1 Z Side Query', 'Shown in the tooltip as "at Node B". Set the Z side\'s Direction Label to rename it.'],
])('%s without a direction label names the default the tooltip prints', async (field, help) => {
  render(<Harness initial={withMetric()} />);
  await pickOption('Select a link', /Node A <> Node B/);
  expect(await helpOf(field)).toBe(help);
});
