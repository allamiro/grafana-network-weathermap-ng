# Performance tools (#561)

Tools for measuring the panel on large maps. The numbers they produce are
published in `website/docs/performance.md`.

- `large-map.js` builds deterministic large maps and TestData dashboards. The
  same options always give the same bytes.
- `measure.js` drives a production build in a real Grafana with Playwright's
  Chromium and reads Chrome's own metrics over CDP.

The budgets that guard these numbers in CI are Jest tests:
`src/WeathermapPanel.scale.test.tsx` (500 nodes, 1000 links) and
`src/WeathermapPanel.memory.test.tsx`. They count operations, DOM nodes and
objects still alive after a forced GC, not wall-clock time, so they are stable
on a 2-core runner. They run in `npm run test:ci`.

**The browser measurements and the soak are manual or nightly tools, never
part of PR CI.** They need a running Grafana and take minutes (the soak an hour
or more), and wall-clock numbers depend on the machine.

## Running

```sh
npm run build
# A Grafana with dist/ mounted as the plugin and anonymous Admin access,
# for example the testing/ stack (http://localhost:3000).
export GRAFANA_URL=http://localhost:3000

node scripts/perf/measure.js setup                  # TestData source + the wm-perf-* dashboards
node scripts/perf/measure.js load wm-perf-500       # first render, longest task, heap, DOM nodes
node scripts/perf/measure.js refresh wm-perf-500 5s 40   # CPU and long tasks over 40 s of 5 s refreshes
node scripts/perf/measure.js hover wm-perf-500      # tooltip latency on entering and moving along a link
node scripts/perf/measure.js drag wm-perf-500       # edit mode: frames per second while dragging a node
node scripts/perf/measure.js idle wm-perf-500-anim  # CPU and frame rate with nothing happening
node scripts/perf/measure.js scrub wm-perf-500-30d  # timeline: time per step on a 30-day range

# Endurance: heap after GC, DOM nodes, listeners and CPU once a minute.
# Keep it under 2 hours.
node scripts/perf/measure.js soak 75 wm-perf-500@5s,wm-perf-500-anim@5s
```

Each result is one JSON line on stdout. Compare builds on the same machine,
run them alternately rather than one after the other, and record the load
average: a busy machine inflates wall times far more than it inflates counts.

To get a map without Grafana:

```sh
node scripts/perf/large-map.js --nodes 1000 --links 2000 > map.json
node scripts/perf/large-map.js --nodes 500 --links 1000 --dashboard --range 30d --timeline > dash.json
```
