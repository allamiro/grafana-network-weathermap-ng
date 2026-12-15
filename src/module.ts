import { PanelPlugin } from '@grafana/data';
import { SimpleOptions } from './types';
import { WeathermapPanel } from './WeathermapPanel';
import { WeathermapBuilder } from 'forms/WeathermapBuilder';
import { fitOptionsPane } from 'forms/fitOptionsPane';
import { ExportForm } from 'forms/ExportForm';
import { onPanelTypeChanged } from './panelChange';

import { preloadTooltipGraph } from './components/LinkTooltipGraph';

void preloadTooltipGraph();

// Wrapped once, here: Grafana runs the setPanelOptions callback again each
// time it rebuilds the options pane, and a new component type on every run
// would remount the editor, losing the selected node and link and the open
// sections after each edit.
const WeathermapEditor = fitOptionsPane(WeathermapBuilder);

export const plugin = new PanelPlugin<SimpleOptions>(WeathermapPanel)
  // Switching from the knightss27 weathermap in the visualization picker keeps
  // the map (#557).
  .setPanelChangeHandler(onPanelTypeChanged)
  .setPanelOptions((builder) => {
    return builder
      .addCustomEditor({
        id: 'weathermapEditor',
        path: 'weathermap',
        name: 'Edit Weathermap',
        description: 'Add, remove, and edit weathermap nodes and links.',
        editor: WeathermapEditor,
        settings: {
          placeholder: 'This is my placeholder.',
        },
      })
      .addCustomEditor({
        id: 'exportForm',
        path: 'weathermap',
        name: 'Export Weathermap',
        description: `Export an SVG snapshot of the weathermap. The SVG exports show only links and nodes, for the entire panel please use Grafana's image renderer plugin.`,
        editor: ExportForm,
      });
  });
