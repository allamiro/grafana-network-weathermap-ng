import tooltipDashboard from './tooltip-dashboard.json';

// #631: the tooltip fixture, with tooltip rows wider than the tooltip's graph.
// A box can't shrink below its widest unbreakable part, the 250 px graph, so
// the narrow-column bug only shows when the rows are wider than that. Long
// direction labels and a larger font make the Usage row about twice as wide.
const dashboard = structuredClone(tooltipDashboard);
dashboard.uid = 'wm-e2e-tooltip-width';
dashboard.title = 'WM E2E Tooltip width';
const weathermap = dashboard.panels[0].options.weathermap;
weathermap.settings.tooltip.fontSize = 12;
Object.assign(weathermap.links[0].sides.A, { directionLabel: 'from Node A towards Node B' });
Object.assign(weathermap.links[0].sides.Z, { directionLabel: 'from Node B towards Node A' });

export default dashboard;
