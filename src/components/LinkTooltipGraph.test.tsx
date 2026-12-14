import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelData, toDataFrame } from '@grafana/data';
import * as runtime from '@grafana/runtime';
import { cleanup, render, screen } from '@testing-library/react';
import { LinkTooltipGraph } from './LinkTooltipGraph';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelRenderer: jest.fn(() => null),
}));

describe('LinkTooltipGraph', () => {
  test('repeated mount and unmount cycles preserve series matching and render graph without field state corruption', () => {
    const frame = toDataFrame({
      name: 'Traffic',
      refId: 'Traffic',
      fields: [
        { name: 'time', type: FieldType.time, values: [1000, 2000] },
        { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'router-a: 10104' } },
        { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'router-a: 10105' } },
      ],
    });

    const otherFrame = toDataFrame({
      name: 'Link Status',
      refId: 'Link Status',
      fields: [
        { name: 'time', type: FieldType.time, values: [1000, 2000] },
        { name: 'value', type: FieldType.number, values: [1, 1], labels: { metric: 'status' } },
      ],
    });

    const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
    const data: PanelData = {
      state: LoadingState.Done,
      series: [frame, otherFrame],
      timeRange,
    };

    const defaultProps = {
      data,
      queryA: 'Traffic value router-a: 10105',
      queryZ: 'Traffic value router-a: 10104',
      timeRange,
      timeZone: getTimeZone(),
      settings: {
        inboundColor: '#00ff00',
        outboundColor: '#0000ff',
        fontSize: 12,
        scaleToBandwidth: false,
      } as any,
      bandwidth: 1000000000,
      units: 'bps',
      inboundLabel: 'Inbound',
      outboundLabel: 'Outbound',
    };

    const expectedFrameStates = [
      undefined,
      { displayName: 'Traffic value router-a: 10104', multipleFrames: true },
      { displayName: 'Traffic value router-a: 10105', multipleFrames: true },
    ];
    const expectedOtherFrameStates = [undefined, { displayName: 'Link Status value status', multipleFrames: true }];

    const renderer = jest.mocked(runtime.PanelRenderer);

    try {
      for (let cycle = 1; cycle <= 5; cycle++) {
        const { unmount } = render(<LinkTooltipGraph {...defaultProps} />);

        expect(renderer).toHaveBeenCalledTimes(cycle);
        const props = renderer.mock.calls[cycle - 1][0];
        expect(props).toMatchObject({
          pluginId: 'timeseries',
          options: { legend: { showLegend: false }, tooltip: { mode: 'multi' } },
        });
        const frames = props.data!.series;
        for (const field of frames.flatMap((frame) => frame.fields)) {
          expect(field.state).toBeUndefined();
          field.state = { displayName: 'renderer-owned' };
        }
        expect(frames).toHaveLength(2);

        const inboundFrame = frames.find((f) => f.fields.some((field) => field.labels?.metric === 'router-a: 10104'));
        expect(inboundFrame).toBeDefined();
        const inboundValueField = inboundFrame?.fields.find((field) => field.name === 'value');
        expect(inboundValueField?.config?.color?.fixedColor).toBe(defaultProps.settings.inboundColor);

        const outboundFrame = frames.find((f) => f.fields.some((field) => field.labels?.metric === 'router-a: 10105'));
        expect(outboundFrame).toBeDefined();
        const outboundValueField = outboundFrame?.fields.find((field) => field.name === 'value');
        expect(outboundValueField?.config?.color?.fixedColor).toBe(defaultProps.settings.outboundColor);

        expect(outboundValueField?.config.custom.lineStyle).toEqual({ fill: 'dash', dash: [6, 3] });
        expect(inboundValueField?.config.custom.lineStyle).toEqual({ fill: 'solid' });

        // Verify that source fields in data.series remain unmodified without TimeSeries state corruption.
        expect(frame.fields.map((f) => f.state)).toEqual(expectedFrameStates);
        expect(otherFrame.fields.map((f) => f.state)).toEqual(expectedOtherFrameStates);

        unmount();
      }
    } finally {
      renderer.mockClear();
    }
  });
  describe('saved In and Out colours that are CSS names still draw their lines', () => {
    const renderGraph = (inboundColor: string, outboundColor: string) => {
      const frame = toDataFrame({
        name: 'Traffic',
        refId: 'Traffic',
        fields: [
          { name: 'time', type: FieldType.time, values: [1000, 2000] },
          { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'in' } },
          { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'out' } },
        ],
      });
      const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
      const data: PanelData = { state: LoadingState.Done, series: [frame], timeRange };
      render(
        <LinkTooltipGraph
          data={data}
          queryA="value out"
          queryZ="value in"
          timeRange={timeRange}
          timeZone={getTimeZone()}
          settings={{ inboundColor, outboundColor, fontSize: 10, scaleToBandwidth: false } as any}
          bandwidth={1000}
          units="bps"
          inboundLabel="In"
          outboundLabel="Out"
        />
      );
      const calls = jest.mocked(runtime.PanelRenderer).mock.calls;
      const strokes = calls[calls.length - 1][0].data!.series.map((frame) => frame.fields[1].config.color?.fixedColor);
      const key = (label: string) => screen.getByText(label).previousElementSibling as HTMLElement;
      // A colour as the browser spells it in a style, so the two keys compare
      // alike: rgb(r, g, b).
      const asStyled = (color: string) => {
        const probe = document.createElement('div');
        probe.style.color = color;
        return probe.style.color;
      };
      // The Out key is dashed (#685): its colour is the dash's, inside the gradient.
      const outDash = /^repeating-linear-gradient\(90deg,\s*(.+?)\s+0(?:px)?\s+4px/.exec(
        key('Out').style.backgroundImage
      );
      return { strokes, inKey: key('In').style.background, outKey: outDash ? asStyled(outDash[1]) : '' };
    };

    test.each([
      ['orange', '#ffa500', 'rgb(255, 165, 0)'],
      ['white', '#ffffff', 'rgb(255, 255, 255)'],
      ['rebeccapurple', '#663399', 'rgb(102, 51, 153)'],
      ['Orange', '#ffa500', 'rgb(255, 165, 0)'],
    ])('%s draws as %s, and the key shows the same colour', (saved, drawn, key) => {
      const inbound = renderGraph(saved, '#fade2a');
      expect(inbound.strokes).toEqual(expect.arrayContaining([drawn, '#fade2a']));
      expect(inbound.inKey).toBe(key);
      cleanup();
      const outbound = renderGraph('#00cf00', saved);
      expect(outbound.strokes).toEqual(expect.arrayContaining(['#00cf00', drawn]));
      expect(outbound.outKey).toBe(key);
    });

    test('transparent draws an invisible line, and nothing throws', () => {
      const { strokes } = renderGraph('transparent', '#fade2a');
      expect(strokes).toEqual(expect.arrayContaining(['rgba(0, 0, 0, 0)', '#fade2a']));
    });

    test('a value that is not a colour draws in the default colour, in the line and the key', () => {
      const { strokes, inKey, outKey } = renderGraph('not-a-colour', 'nope');
      expect(strokes).toEqual(expect.arrayContaining(['#00cf00', '#fade2a']));
      expect([inKey, outKey]).toEqual(['rgb(0, 207, 0)', 'rgb(250, 222, 42)']);
    });

    test('hex colours are drawn exactly as saved, as before', () => {
      const { strokes, inKey, outKey } = renderGraph('#00CF00', '#fade2a');
      expect(strokes).toEqual(expect.arrayContaining(['#00CF00', '#fade2a']));
      expect([inKey, outKey]).toEqual(['rgb(0, 207, 0)', 'rgb(250, 222, 42)']);
    });
  });
});
