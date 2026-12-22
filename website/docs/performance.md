# Performance

How the panel copes with large maps, long time ranges and a dashboard left
open on a wall for days. Use it to size a map, and to see what each feature
costs.

## Summary

- **Up to about 500 nodes and 1000 links** the panel is comfortable on a 5 s
  refresh. Hovering is immediate, dragging in edit mode is smooth enough to
  work with, and the browser tab's memory stays flat however long it runs.
- **At 1000 nodes and 2000 links** everything still works, but each refresh
  holds the browser's main thread for about a second, and dragging a node runs
  at a few frames per second. Refresh every 30 s or more, or split the map
  across panels.
- **Traffic animation** costs CPU even when nothing changes, because the
  browser repaints every animated link on every frame. On a wall display with
  hundreds of links, leave it off or use it on a smaller map.
- **The timeline over 30 days** loads every point of every series in the range.
  It is the slowest first render here; stepping through it is fast once loaded.
- **Port labels with Minimum Label Size** cost the most of the label options
  on a big map drawn small: Minimum Label Size grows every label, keeping it
  clear of all the others and, from 1.8.15, of the other links' lines,
  arrowheads and ends, which made the two together take about twice as long
  as in 1.8.14. 1.8.17 takes about a third off that (see
  [Label options](#label-options)).

Version 1.8.2 fixed three problems these measurements found (#722):

- A node looked up its status series by naming every series again, so render
  time grew with nodes × series.
- Link widths were found by scanning every link for each node and link end.
- On a refreshing dashboard each data update kept the previous one in memory:
  45 MB a refresh on a 500-node map, until the tab ran out of memory.

The tables compare 1.8.1 with 1.8.2. The 1.8.2 column was measured on 1.8.1
with these three fixes added, before the rest of 1.8.2 (keyboard access to
drill-downs, new demos) was merged.

## What was measured

The maps come from `scripts/perf/large-map.js`, a deterministic generator. The
same options always give the same map. Nodes sit on a grid and links join
neighbours, like a dense real topology. Every link reads an A-side and a
Z-side series and every node a status series, so a 500-node map is 2500 series.
The data is TestData random walks.

| Dashboard | Nodes | Links | Series | Extras |
|---|---|---|---|---|
| wm-perf-100 | 100 | 200 | 500 | |
| wm-perf-500 | 500 | 1000 | 2500 | |
| wm-perf-1000 | 1000 | 2000 | 5000 | |
| wm-perf-1000-wide | 1000 | 2000 | 5000 | one wide frame (Join by field) |
| wm-perf-500-zones | 500 | 1000 | 2500 | 24 fit zones with status |
| wm-perf-500-anim | 500 | 1000 | 2500 | traffic animation |
| wm-perf-500-30d | 500 | 1000 | 2500 | timeline, 30 days, 1000 points a series |
| wm-perf-1000-30d | 1000 | 2000 | 5000 | timeline, 30 days, 1000 points a series |

`scripts/perf/measure.js` opened each dashboard in Chromium (Playwright,
1600 × 1000) against a production build in Grafana 12.4.0. It read the
browser's own metrics over the Chrome DevTools Protocol:

- main-thread task time, for CPU;
- the JS heap after a forced garbage collection;
- DOM nodes;
- long tasks: main-thread tasks over 50 ms, during which the page cannot
  respond.

The two builds ran in two Grafana containers on the same machine, alternately.
Each figure is the median of 3 runs, or 2 for drag and scrub. The machine, an
Apple M5 Max with 18 cores, was shared with other heavy jobs (load average
20–80). So the **wall times are inflated and noisy, and the comparison between
columns matters more than the absolute numbers.** Long tasks, heap and DOM
counts are much steadier than wall times. See
[scripts/perf/README.md](https://github.com/allamiro/grafana-network-weathermap-ng/blob/main/scripts/perf/README.md)
to run them yourself.

## First render

Time from opening the dashboard until every link is drawn and the values are
showing. The longest task is how long the page froze in one go.

| Dashboard | First render 1.8.1 | First render 1.8.2 | Longest task 1.8.1 | Longest task 1.8.2 | Heap | DOM nodes |
|---|---|---|---|---|---|---|
| wm-perf-100 | 1.6 s | 2.5 s ¹ | 246 ms | 243 ms | 40 MB | 4,100 |
| wm-perf-500 | 4.1 s | 3.4 s | 1,215 ms | 662 ms | 76 MB | 17,800 |
| wm-perf-1000 | 8.2 s | 5.8 s | 4,231 ms | 1,708 ms | 117 MB | 35,400 |
| wm-perf-1000-wide | 13.6 s | 8.4 s | 3,238 ms | 1,200 ms | 118 MB | 35,400 |
| wm-perf-500-zones | 5.4 s | 4.2 s | 1,510 ms | 760 ms | 84 MB | 18,100 |
| wm-perf-500-30d | 13.6 s | 11.7 s | 1,388 ms | 691 ms | 121 MB | 18,200 |
| wm-perf-1000-30d | 25.0 s | 25.2 s ² | 5,167 ms | 2,595 ms | 210 MB | 36,000 |

¹ Machine noise: at 100 nodes the panel's own work is the same in both
builds, as the longest task shows.
² Most of this time is TestData producing 5 million points and Grafana
handling them. The panel's share is the long-task time, which halved.

## Refreshing

A 5 s refresh, measured over 40 s: the share of one CPU core the tab used, and
the longest freeze.

| Dashboard | CPU 1.8.1 | CPU 1.8.2 | Longest task 1.8.1 | Longest task 1.8.2 | Heap after 40 s 1.8.1 | Heap after 40 s 1.8.2 |
|---|---|---|---|---|---|---|
| wm-perf-100 | 2 % | 2 % | 51 ms | under 50 ms | 98 MB | 62 MB |
| wm-perf-500 | 24 % | 9 % | 722 ms | 324 ms | 491 MB | 162 MB |
| wm-perf-1000 | 74 % | 35 % | 2,396 ms | 1,223 ms | 940 MB | 288 MB |
| wm-perf-1000-wide | 63 % | 18 % | 1,956 ms | 381 ms | 492 MB | 220 MB |

The heap in 1.8.1 kept growing with each refresh (see below). In 1.8.2 it
is the same after 40 s as after an hour.

## Hover and drag

Hover is the time from the mouse move to the frame that shows or moves the
link tooltip. Drag is in edit mode, moving a node 60 times.

| Dashboard | Hover, entering a link: 1.8.1 | 1.8.2 | Moving along it: 1.8.1 | 1.8.2 | Drag: 1.8.1 | 1.8.2 |
|---|---|---|---|---|---|---|
| wm-perf-100 | 17 ms | 11 ms | 16 ms | 16 ms | 20 fps | 29 fps |
| wm-perf-500 | 268 ms | 45 ms | 148 ms | 28 ms | 2.7 fps | 12 fps |
| wm-perf-1000 | 535 ms | 56 ms | 515 ms | 39 ms | 0.9 fps | 7.5 fps |

## Label options

What the label and link options add to the 500-node map with zones: a
refresh, and one move of a node drag in edit mode, in 1.8.3, 1.8.14 and
1.8.15. These were timed in Jest (jsdom) rather than in a browser, so read
them against each other: the first row is a refresh whose longest task is
about 0.3 s in Chromium.

| Options on the 500-node map | Refresh: 1.8.3 | 1.8.14 | 1.8.15 | Drag move: 1.8.3 | 1.8.14 | 1.8.15 |
|---|---|---|---|---|---|---|
| none | 0.2 s | 0.25 s | 0.28 s | 0.16 s | 0.19 s | 0.19 s |
| link types (a marker on each link) | 0.26 s | 0.27 s | 0.27 s | 0.21 s | 0.21 s | 0.21 s |
| Minimum Label Size 9 px | 0.65 s | 0.99 s | 1.1 s | 0.63 s | 0.82 s | 0.87 s |
| port labels on every link end | 0.42 s | 0.45 s | 0.43 s | 0.35 s | 0.28 s | 0.25 s |
| port labels and Minimum Label Size 9 px | 2.2 s | 1.9 s | 3.5 s | 1.9 s | 1.6 s | 3.6 s |
| all of them, link names too | 2.0 s | 1.6 s | 2.8 s | 1.6 s | 1.3 s | 2.5 s |

The 1.8.14 and 1.8.15 columns were measured together: the two versions took
turns for ten rounds, and each figure is the median of the ten. The machine
was shared with other jobs (load average 8 to 30), and the same row's time
varied by a third or more from round to round. The 1.8.3 columns were
measured on 1.8.3, at another time and under another load. So compare 1.8.14
with 1.8.15, and read a small difference as noise.

**From 1.8.15, port labels with Minimum Label Size take about twice as long
as in 1.8.14.** With both on, a refresh of this map took 1.9 times as long
and a drag move 2.3 times as long (single rounds ran from 1.6 to 3.3 times),
and the first render twice as long. With every option on, a refresh and a
drag move took 1.8 and 1.9 times as long. Minimum Label Size without port
labels, and port labels without Minimum Label Size, cost what they did in
1.8.14: the differences in those rows are within the noise between rounds.

**1.8.17 takes about a third off that**, with every label the same size
and in the same place as in 1.8.16. On this map with port labels and Minimum
Label Size, growing the labels took 0.65 times as long as in 1.8.16, and a
whole refresh about 0.65 to 0.7 times (medians of six rounds in Jest, the two
versions taking turns; single rounds of a refresh ran from 0.56 to 1.0 times).
A size a label has no room for is no longer tried again until something near
the label has moved. The table above is not measured again for 1.8.17.

Before 1.8.3 each port label, and each ✕ badge, was checked against every
node and value label on the map: port labels alone took 0.85 s a refresh and
0.9 s a drag move. They are now checked only against what is near them
([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722)).

What changed in the label layout between the columns:

- **1.8.9** moves a link label that is under a node, on another label or on
  another link's arrowhead or line to a clear spot, on every map (see
  [Labels that move clear on their own](guide/links.md#labels-that-move-clear-on-their-own)).
  On a very large map that step costs time on each load and refresh.
- **1.8.11** keeps the port labels beside parallel links in the order of
  their lines. Where it placed a label again, it laid the labels out a second
  time to compare.
- **1.8.13** made the port label layout cheaper without moving a label: a
  port label's move is checked only against the labels in its way, and the
  comparison weighs only the labels that can differ. The gain is largest on a map with many pairs of
  parallel links a few pixels apart, and it shows on large maps in general
  ([PR #779](https://github.com/allamiro/grafana-network-weathermap-ng/pull/779)).
- **1.8.14** has a value label that was moved well off its line look once
  more for a spot beside it. Few labels need it: on a large generated test
  map the time it adds is within the noise between runs
  ([PR #781](https://github.com/allamiro/grafana-network-weathermap-ng/pull/781)).
- **1.8.15** keeps a label that Minimum Label Size grows clear of the other
  links' lines, arrowheads and ends as well, so each growing label has more
  to look at. With port labels on every link end there are twice as many
  labels on the links, and that is where the 1.8.15 columns are slower
  ([PR #761](https://github.com/allamiro/grafana-network-weathermap-ng/pull/761)).

Minimum Label Size grows labels only on a map drawn smaller than they can be
read. This map is 3,600 map units wide in a 1,600-pixel panel, so it is drawn
at 0.44, and every one of its 4,500 labels grows. On a map drawn at full size
it grows none and costs nothing. The time goes with the number of labels
that grow, so it is the large maps this matters for. On a big map shrunk to
fit, with port labels on its links, turn Minimum Label Size off for that
panel (set it to `0`) or give the map its own, larger panel: from 1.8.15 that
matters more than in 1.8.14, because each refresh holds the page longer.

## Animation and the timeline

| Measurement | 1.8.1 | 1.8.2 |
|---|---|---|
| wm-perf-500, idle, CPU | 0.6 % | 0.5 % |
| wm-perf-500-anim, idle, CPU | 35 % | 27 % |
| wm-perf-500-anim, frame rate | 60 fps | 60 fps |
| wm-perf-500-30d, one timeline step | 401 ms | 80 ms |
| wm-perf-1000-30d, one timeline step | 1,139 ms | 135 ms |

With animation on, the CPU goes to the browser's paint and compositing, not
to the panel's script (under 0.1 %). It grows with the number of animated
links on screen.

## Memory over time

A NOC wall dashboard refreshes all day. The heap after garbage collection,
sampled every 5 s with a 5 s refresh:

| Dashboard | 1.8.1 | 1.8.2 |
|---|---|---|
| wm-perf-100 | 98 MB after 40 s, growing | flat at 62 MB |
| wm-perf-500 | 96 → 670 MB in 60 s, 45 MB a refresh | flat at 162 MB |
| wm-perf-1000 | 940 MB after 40 s, growing | flat at 287 MB |
| A Time series panel on the same queries (control) | flat at 180 MB | |

A 75-minute soak on 1.8.2, two tabs refreshing every 5 s (900 refreshes
each), sampled once a minute:

| Dashboard | Heap after GC, minutes 1–10 (median) | Minutes 66–75 (median) | DOM nodes | Event listeners | CPU (median) |
|---|---|---|---|---|---|
| wm-perf-500 | 157.1 MB | 158.7 MB | 17,776–17,860 | 7,215–7,219 | 10 % |
| wm-perf-500-anim | 157.9 MB | 159.6 MB | 18,912–19,078 | 7,212–7,219 | 49 % |

The heap moved by 1.6 MB in an hour, within a minute's noise (142–163 MB).
The DOM node count follows the labels' changing text, and the listeners
stay put. Nothing grows.

## Budgets in CI

`src/WeathermapPanel.scale.test.tsx` renders a 500-node, 1000-link map with
zones in Jest on every pull request and fails on a regression. It counts work
rather than timing it, so it is stable on a slow CI runner:

- the panel runs once per refresh and once per drag move, and in that one
  pass links and nodes are generated once per refresh, and links once per
  drag move;
- the panel works out each series name a fixed number of times, however many
  nodes there are;
- zones are laid out once per refresh and per drag move, and with Minimum
  Label Size the labels are grown once per data update (on the same map with
  link types, names and port labels on every link);
- on that map, the labels are tested against fewer than 290 boxes per link
  (500 before 1.8.17): those near each label, not every node and value label
  of the map;
- on that map, the labels look up what is near them fewer than 34 times a
  label as they grow (48 before 1.8.17), on a first render and on a refresh;
- the DOM node count does not grow across refreshes;
- after a garbage collection, no earlier refresh's data is still in memory.

`src/WeathermapPanel.memory.test.tsx` does the same memory check on a small map.
