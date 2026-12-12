import tooltipDashboard from './tooltip-dashboard.json';

// The tooltip fixture with node labels that have no spaces and are wider than
// a phone-sized panel. A tooltip is capped at the panel's width, so these
// words must break inside it: before, they ran past the box, and the centred
// headers cut off both of their ends. The nodes are stacked, so the labels
// don't cover the link between them.
export const LONG_LABEL_A = 'EDGE_ROUTER_01_NYC1_DATACENTER_EAST_BACKBONE_EXAMPLECORP';
export const LONG_LABEL_B = 'CORE_ROUTER_NEWYORK_DATACENTER_EAST_RACK12_UNIT40';

const dashboard = structuredClone(tooltipDashboard);
dashboard.uid = 'wm-e2e-tooltip-long-label';
dashboard.title = 'WM E2E Tooltip long label';
const weathermap = dashboard.panels[0].options.weathermap;
weathermap.nodes[0].label = LONG_LABEL_A;
weathermap.nodes[1].label = LONG_LABEL_B;
weathermap.links[0].nodes[0].label = LONG_LABEL_A;
weathermap.links[0].nodes[1].label = LONG_LABEL_B;
for (const [i, position] of [
  [300, 60],
  [300, 540],
].entries()) {
  weathermap.nodes[i].position = position;
  weathermap.links[0].nodes[i].position = position;
}

export default dashboard;
