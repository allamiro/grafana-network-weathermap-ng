import touchDashboard from './touch-dashboard.json';

// The touch fixture's map with View Mode Zoom & Pan off and the grid off, so
// a drop saves exactly where the pointer lets go (#722). The query is a
// random walk, which TestData answers on the server, so a refresh is a
// request the test can wait for (a raw frame is answered in the browser).
// The links show n/a: their values don't matter here.
const source = structuredClone(touchDashboard);
const testData = source.panels[1].datasource;
const map = {
  ...source.panels[1],
  id: 1,
  targets: [{ refId: 'A', datasource: testData, scenarioId: 'random_walk', seriesCount: 1 }],
};

const dashboard = {
  ...source,
  uid: 'wm-e2e-node-drag',
  title: 'WM E2E Node Drag',
  time: { from: 'now-15m', to: 'now' },
  panels: [map],
};

export default dashboard;
