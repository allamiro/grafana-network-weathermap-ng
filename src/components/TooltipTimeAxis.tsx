import React, { RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TimeRange } from '@grafana/data';
import { timeTicks } from './timeTicks';

interface Props {
  // The element the chart is drawn in.
  chart: RefObject<HTMLDivElement | null>;
  timeRange: TimeRange;
  timeZone: string;
  gridColor: string;
}

// The plot inside the chart, in the chart element's own px.
interface Plot {
  left: number;
  top: number;
  width: number;
  height: number;
}

// The least room between two time labels, in px.
const LABEL_GAP = 6;

const samePlot = (a: Plot, b: Plot) =>
  (['left', 'top', 'width', 'height'] as const).every((side) => Math.abs(a[side] - b[side]) < 0.5);

/**
 * The link tooltip graph's time axis (#450). The chart is Grafana's time
 * series panel, whose own time axis cuts its last label in half when a tick
 * falls on the plot's right edge, as it does whenever the range ends on the
 * hour ("01:0" for 01:00): the panel leaves 8 px there, and nothing a plugin
 * hands it changes that. So the panel's time axis is hidden, and this draws
 * the ticks in its place: a grid line over the plot and a label under it for
 * each, the label centred on its tick and moved in from the edge where it
 * would not fit whole.
 *
 * The plot's place inside the chart depends on the width of the value axis
 * labels, which Grafana works out as it draws. It is read from the chart
 * (uPlot's `.u-over` element covers exactly the plot) whenever the chart
 * changes; until then, and where there is no chart, nothing is shown.
 */
export function TooltipTimeAxis({ chart, timeRange, timeZone, gridColor }: Props) {
  const [plot, setPlot] = useState<Plot | null>(null);
  const measured = useRef<Plot | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const from = timeRange.from.valueOf();
  const to = timeRange.to.valueOf();
  const ticks = useMemo(() => timeTicks(from, to, timeZone), [from, to, timeZone]);

  // An effect, not a layout effect: this component is drawn inside the chart
  // element, and a parent's ref is not set yet when a child's layout effects
  // run.
  useEffect(() => {
    const el = chart.current;
    if (!el) {
      return;
    }
    const measure = () => {
      const over = el.querySelector('.u-over');
      if (!over) {
        return;
      }
      const outer = el.getBoundingClientRect();
      const inner = over.getBoundingClientRect();
      // Screen px to the element's own, should an ancestor be scaled.
      const scale = el.offsetWidth > 0 ? outer.width / el.offsetWidth : 1;
      if (!(scale > 0) || inner.width <= 0) {
        return;
      }
      const next = {
        left: (inner.left - outer.left) / scale,
        top: (inner.top - outer.top) / scale,
        width: inner.width / scale,
        height: inner.height / scale,
      };
      // Its own grid lines are drawn inside the chart, so drawing them is
      // reported here too: only a plot that moved is a change.
      if (!measured.current || !samePlot(measured.current, next)) {
        measured.current = next;
        setPlot(next);
      }
    };
    measure();
    // The panel draws after it mounts, and again when its data changes.
    const observer = new MutationObserver(measure);
    observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, [chart]);

  const x = (time: number) => (plot ? plot.left + ((time - from) / (to - from)) * plot.width : 0);

  // Each label centred on its tick, kept whole inside the row. One that would
  // run into the label before it is left out.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || !plot) {
      return;
    }
    const width = el.offsetWidth;
    let lastRight = -Infinity;
    Array.from(el.children).forEach((child, i) => {
      const label = child as HTMLElement;
      const labelWidth = label.offsetWidth;
      const left = Math.max(0, Math.min(x(ticks[i].time) - labelWidth / 2, width - labelWidth));
      const fits = left >= lastRight + LABEL_GAP;
      label.style.left = `${left}px`;
      label.style.visibility = fits ? 'visible' : 'hidden';
      if (fits) {
        lastRight = left + labelWidth;
      }
    });
  });

  return (
    <>
      {plot &&
        ticks.map(({ time }) => (
          <div
            key={time}
            data-testid="tooltip-graph-gridline"
            style={{
              position: 'absolute',
              left: Math.round(x(time)),
              top: plot.top,
              width: 1,
              height: plot.height,
              background: gridColor,
              pointerEvents: 'none',
            }}
          />
        ))}
      <div
        ref={row}
        data-testid="tooltip-graph-times"
        style={{
          position: 'relative',
          height: 16,
          lineHeight: '16px',
          fontSize: 12,
          visibility: plot ? 'visible' : 'hidden',
        }}
      >
        {ticks.map(({ time, label }) => (
          <span key={time} style={{ position: 'absolute', top: 0, whiteSpace: 'nowrap' }}>
            {label}
          </span>
        ))}
      </div>
    </>
  );
}
