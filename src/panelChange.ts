// Switching a panel from the original knightss27 weathermap to this one in the
// visualization picker (#557). Grafana resets a panel's options when its
// visualization changes, unless the new plugin carries them across. Both
// plugins keep the whole map in `options.weathermap`, in the same format, so
// that object comes across as this panel's options, and the migrations run on
// it as on any saved map. From any other visualization Grafana's default
// stands: a new, empty panel.
import { PanelTypeChangedHandler } from '@grafana/data';
import { SimpleOptions } from './types';

/** The original plugin's id, as Grafana passes it as the previous plugin. */
export const KNIGHTSS27_PLUGIN_ID = 'knightss27-weathermap-panel';

export const onPanelTypeChanged: PanelTypeChangedHandler<SimpleOptions> = (_panel, prevPluginId, prevOptions) => {
  const weathermap = prevPluginId === KNIGHTSS27_PLUGIN_ID ? prevOptions?.weathermap : undefined;
  if (!weathermap || typeof weathermap !== 'object' || Array.isArray(weathermap)) {
    return {};
  }
  // A copy: the old panel's options object must not be shared with this one.
  return { weathermap: JSON.parse(JSON.stringify(weathermap)) };
};
