# Network Weathermap NG

Draw your network as a live map. Nodes are your sites and devices, links are the circuits between them, and every link is colored by its real traffic. You build and edit the map inside the Grafana panel editor, from any data source that returns time series.

Network Weathermap NG goes well beyond the classic weathermap. It animates traffic, flags links that are down, and replays an incident minute by minute. It can draw access networks, racks and floor plans, and it shows signed optical levels in dBm. It is actively maintained and checked against Grafana 11, 12 and 13 on every change.

![FTTx/PON access network with live traffic on every link](https://raw.githubusercontent.com/allamiro/grafana-network-weathermap-ng/main/src/img/fttx-pon-access-network.png)

## What sets it apart

- **Live traffic animation.** Dots flow along each link at a speed and density that follow utilization. Links that are down show a static ✕ and a DOWN badge, and can blink, driven by a per-link status query.
- **Incident replay.** Drag the timeline slider to see the whole map at any moment in the dashboard's time range, then return to live.
- **Rich link tooltips.** Hover a link to see both directions, bandwidth, utilization, a live in/out graph, and any extra rows you add: errors, discards, latency, packet loss.
- **Racks, floor plans and world maps.** Put the map on a background image (an uploaded file or a URL) that pans and zooms with it. Draw rack elevations with port status and power feeds, floor plans, or a backbone on a world map.
- **Optical networks.** 17 optical icons (OLT, ONT, splitter, ROADM, EDFA, OTDR and more), plus signed values, so Rx power such as −18.4 dBm colors correctly and never gets an SI prefix.
- **Layer switches.** Show or hide port labels, value labels and node labels separately, and hide labels automatically when the map is zoomed out, so dense maps stay readable.
- **Labels that keep out of the way.** Port and value labels are placed clear of nodes and of each other.
- **Polyline links and VIA points.** Route a link around other nodes, and run parallel links (LAG members) between the same pair.
- **1,084 icons in 13 sets, served locally.** Cisco, networking, optical, rack parts, vendors, cloud, databases, platforms and country flags. No internet access is needed.
- **View-mode zoom and pan,** with one-click SVG export of the map.

![Link tooltip: both directions, bandwidth, errors and a live graph](https://raw.githubusercontent.com/allamiro/grafana-network-weathermap-ng/main/src/img/link-tooltip-graph.png)

![Rack elevation: servers, SAN and NAS, port status, cabling load and power feeds](https://raw.githubusercontent.com/allamiro/grafana-network-weathermap-ng/main/src/img/rack-rear-elevation.png)

![Incident replay: scrub the timeline to see the map at any moment](https://raw.githubusercontent.com/allamiro/grafana-network-weathermap-ng/main/src/img/incident-replay-timeline.png)

![Building floor plan background with links on top](https://raw.githubusercontent.com/allamiro/grafana-network-weathermap-ng/main/src/img/building-floor-plan.png)

## What you can do with it

- **NOC wall displays.** One at-a-glance map of your backbone, WAN or campus, colored by live utilization and animated so problems stand out from across the room.
- **WAN and backbone monitoring.** See both directions of every circuit separately, so an asymmetric saturation is obvious.
- **Access and optical networks.** Map FTTx/PON trees and DWDM paths, colored by traffic or by optical power.
- **Data center and campus.** Rack elevations, cabling and floor plans, with port and device status.
- **Routing health.** Color BGP sessions or any other metric, and mark down sessions on the map.
- **Capacity planning.** Color links by percentage of provisioned bandwidth or by 95th percentile, and spot circuits trending toward saturation.
- **Incident review.** Replay the time range on the timeline, and jump from any node or link to its detailed dashboard.

## How it works

Each **link** has two sides, A and Z, and each side is driven by one query from the panel:

- the **A side** shows traffic flowing A → Z (for example, bits sent on the A device's interface);
- the **Z side** shows traffic flowing Z → A (for example, bits received on the A device's interface).

Each side gets a bandwidth (a fixed number or another query), and each half of the link is colored by the **color scale**: percentage of bandwidth, or absolute thresholds such as dBm levels.

**Nodes** are the endpoints. Label them, give them icons, and optionally color them from a status metric.

## Setting up a map

1. Add the panel to a dashboard and add one query per link direction. Give each query a clear name or legend: you pick queries by name in the editor.
2. Open the panel options and expand **Edit Weathermap**.
3. Under **Nodes**, add your nodes, then drag them into position on the canvas. A snapping grid with alignment guides helps.
4. Under **Links**, add a link, choose its A and Z nodes, and assign each side its query and bandwidth.
5. Under **Color Scale**, set your thresholds: green/yellow/red utilization bands, or absolute values.
6. Save the dashboard. The map updates on every refresh.

## Feature highlights

### Links

- Independent A and Z sides, each with its own query, bandwidth, label, and direction label (for example _Inbound_ / _Outbound_).
- Value modes over the dashboard time range: last, average, minimum, maximum or 95th percentile. Decimal places and units are configurable, and signed units such as dBm are supported.
- Traffic animation with adjustable speed, a cap on the number of animated links, and respect for the reduced-motion setting.
- A per-link status query that marks the link down, with an optional blink.
- Dynamic stroke width, gradient coloring, and adjustable arrows.
- Port/interface labels that show the physical circuit.
- Curved and polyline routing with VIA points: double-click a link on the canvas to add one, right-click to remove it.

### Nodes

- Icons from 13 bundled sets, or your own, with adjustable size and padding.
- Status coloring from a metric: color the border, the background, or both, with value-to-color mappings.
- Per-node dashboard links, opening in the same tab or a new one, for drill-down.

### Tooltips

- Link tooltips show both directions with an in/out graph.
- Add extra metric rows to link and node tooltips: errors, discards, latency, packet loss, or anything else you can query.

### Panel

- View-mode zoom and pan; pan, zoom and multi-select in the editor with a mouse or trackpad.
- Timeline slider to replay the selected time range.
- A background color or image (uploaded or by URL) that can move with the map.
- Adjustable fonts, a movable and resizable color-scale legend, and animation and status legends.
- One-click SVG export.

## Data sources

The panel reads standard Grafana data frames, so it works with any data source that returns time series. It is tested end to end with Prometheus, InfluxDB, Graphite, Elasticsearch, MySQL, PostgreSQL and Zabbix. Each link side expects a single numeric series.

## Requirements

Grafana **11.0.0 or later**.

## Learn more

- [Documentation](https://allamiro.github.io/grafana-network-weathermap-ng/)
- [Moving from the knightss27 weathermap panel](https://allamiro.github.io/grafana-network-weathermap-ng/guide/migrating/): your maps keep their data
- [Report an issue or request a feature](https://github.com/allamiro/grafana-network-weathermap-ng/issues)

Licensed under Apache-2.0.
