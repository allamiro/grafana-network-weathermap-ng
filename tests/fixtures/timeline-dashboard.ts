import tooltipDashboard from './tooltip-dashboard.json';

// The tooltip fixture's map with the Timeline Slider on (#722). Its range is a
// fixed hour in the past, so the bar says "Latest in range" and its button
// "Latest".
const dashboard = structuredClone(tooltipDashboard);
dashboard.uid = 'wm-e2e-timeline';
dashboard.title = 'WM E2E Timeline';
const settings = dashboard.panels[0].options.weathermap.settings as { link: Record<string, unknown> };
settings.link.timeline = { enabled: true };

export default dashboard;
