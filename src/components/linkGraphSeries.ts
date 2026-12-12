import { DataFrame, Field, FieldType } from '@grafana/data';
import { getTimeField, getValueSeries } from '../utils';

export interface LinkGraphSeries {
  frame: DataFrame;
  isInbound: boolean;
}

// A frame the graph can't read is reported once per query and error for this
// page, as broken connection nodes are (#512): the tooltip renders again on
// every hover, and repeating the warning buries real errors (#570).
const warnedFrames = new Set<string>();
const warnUnreadableFrame = (frame: DataFrame, e: unknown) => {
  const query = frame.refId ?? frame.name ?? '';
  const key = `${query}: ${e instanceof Error ? e.message : String(e)}`;
  if (!warnedFrames.has(key)) {
    warnedFrames.add(key);
    console.warn(
      `Network Weathermap: Error while attempting to access query data${query ? ` (query ${query})` : ''}.`,
      e
    );
  }
};

// The series a link's tooltip graph draws: one slim frame (time + value field)
// per value series bound to the link. Wide frames (#260) can carry both bound
// series, or unrelated ones, inside a single frame, so matching happens per
// value field rather than per frame, and only the matching field is graphed.
// An empty result means no graph. The panel asks too, before the tooltip is
// first measured, because a tooltip with a graph is sized by it (#631).
export const getLinkGraphSeries = (series: DataFrame[], queryA?: string, queryZ?: string): LinkGraphSeries[] => {
  const graphSeries: LinkGraphSeries[] = [];
  if (!queryA && !queryZ) {
    return graphSeries;
  }
  for (const frame of series) {
    // A query that matches nothing comes back as a frame with no fields
    // (Prometheus), and a frame may hold a time column alone. Neither has a
    // series to graph, and neither is an error: skipped, as the panel's
    // other readers of the query data skip them (#570).
    if (frame.fields.length < 2) {
      continue;
    }
    let valueSeries: Array<{ name: string; field: Field }> = [];
    try {
      valueSeries = getValueSeries(frame, series);
    } catch (e) {
      warnUnreadableFrame(frame, e);
      continue;
    }
    const timeField = getTimeField(frame);
    for (const { name, field } of valueSeries) {
      if (name !== queryA && name !== queryZ) {
        continue;
      }
      // Grafana's <TimeSeries> requires an x field of FieldType.time and
      // crashes on hover when none exists (#364). getTimeField's epoch-ms
      // fallback returns a number-typed field (e.g. Infinity's table parser
      // leaves "Time" as a plain number), so the slim copy retypes it to
      // time — dropping the inherited display processor, which was built for
      // a number field and would render the graph-tooltip timestamp as an
      // SI-abbreviated number. Frames with no usable time axis — or where
      // the fallback is the value field itself — keep the text tooltip but
      // skip the graph.
      if (!timeField || timeField === field) {
        continue;
      }
      graphSeries.push({
        frame: {
          ...frame,
          fields: [
            timeField.type === FieldType.time ? timeField : { ...timeField, type: FieldType.time, display: undefined },
            field,
          ],
        },
        isInbound: name === queryZ,
      });
    }
  }
  return graphSeries;
};
