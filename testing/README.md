# Testing Environment

This docker-compose runs the network weathermap plugin end-to-end against simulated data.

The core services, enough for every Prometheus demo dashboard:

1. **Grafana** — Runs Grafana 12.x (configurable) with the plugin loaded from the local `dist/` build output
2. **Prometheus** — Scrapes the exporter for test metrics
3. **Exporter** — A Prometheus exporter that generates fake bandwidth data and a full simulated WAN

The data-source services, for the per-data-source dashboards (see [Data-source dashboards](#data-source-dashboards)):

- **Bridge** — Scrapes the exporter and writes the same samples, under the same series names, to every backend below, and serves them itself as a JSON and CSV API for the **Infinity** data source (inside the stack, `http://bridge:8090`)
- **InfluxDB** 2.7 (`:8086`), **Elasticsearch** 8.14 (`:9200`), **Zabbix** 7.0 (server, web UI on `:8081`, its own PostgreSQL), **PostgreSQL** 16 (`:5432`), **MySQL** 8.0 (`:3306`) and **Graphite** 1.1 (graphite-web on `:8180`)
- In the optional `extra` profile: **Loki** 3.7 (`:3100`), **VictoriaMetrics** 1.158 (`:8428`, scraping the exporter), **Mimir** 3.2 (`:9009`, fed by a Prometheus agent's remote write) and **InfluxDB 3** Core 3.12 (`:8181`, read with SQL)

## Prerequisites

Build the plugin first from the project root:

```bash
npm install
npm run build
```

## Running

```bash
cd testing
docker compose up --build grafana prometheus exporter   # Prometheus dashboards only
docker compose up --build                               # every data source except the extra profile's
docker compose --profile extra up --build               # everything: adds Loki, VictoriaMetrics, Mimir and InfluxDB 3
```

Memory, measured on a running stack: about 2.8 GB without the `extra` profile (Elasticsearch alone takes about 1.4 GB). The `extra` profile adds 0.5–0.8 GB in its first hour (InfluxDB 3 60–300 MB, Loki and VictoriaMetrics about 150 MB each, Mimir about 100 MB, the Prometheus agent about 40 MB), so give Docker at least 6 GB for everything.

All published ports bind to `127.0.0.1`, so the anonymous-Admin Grafana and
unauthenticated demo backends are reachable only from this machine. Container-to-container
connections still use service names on the Compose network. Commands and local URLs
stay the same. For access from another machine, use an SSH tunnel instead of exposing
the demo's ports to your network.

Grafana defaults to `12.4.0` in both Compose and standalone Docker builds;
Prometheus is pinned to `v3.16.0`, both Zabbix images to `alpine-7.0.32`, and
InfluxDB, Elasticsearch, both PostgreSQL databases, MySQL, Graphite, Loki,
VictoriaMetrics, Mimir, InfluxDB 3, the exporter's and bridge's base images and
the Zabbix and Infinity data source plugins to fixed releases too
(`src/demoStack.test.ts` checks them). Update fixed tags
deliberately when refreshing the demo. `GRAFANA_VERSION` still overrides the
Grafana version as shown below.

Grafana will be available at `http://localhost:3101` with anonymous Admin access. Every dashboard in `grafana/dashboards/` is provisioned, and every data source in `grafana/provisioning/datasources/`.

To try one data source without starting the rest, start the core services and that backend, then the bridge without its dependencies. It logs a retry for each backend that isn't running and keeps writing to the rest:

```bash
docker compose up -d --wait --build grafana prometheus exporter graphite
docker compose up -d --no-deps --build bridge
```

`--wait` holds until Graphite passes its health check. `--no-deps` skips the bridge's own wait for it, and if the bridge writes before graphite-web is up, some series stay missing from `seriesByTag()` for a long time.

Naming a service of the `extra` profile starts it without `--profile`, for example `docker compose up -d --build grafana prometheus exporter loki`, then the bridge as above.

To test against a specific Grafana version:

```bash
GRAFANA_VERSION=12.0.0 docker compose up --build
```

## Dashboards

| Dashboard | What it shows |
|---|---|
| **DEV** (`all_dashboards.json`) | Minimal two-node map saved in the **legacy pre-v14 options format** — the regression fixture for the options-schema migration. Do not modernize this file. |
| **WAN Demo — Utilization** | Live utilization on an 8-device WAN: parallel core links, VIA-curved long-haul to SITE-NYC, direction + port labels, percent color scale. Every link has a Status Query, here and on every WAN demo that draws this map: the second core link, Eth-Trunk2, is permanently down and reads DOWN, and EDGE-1 ↔ SITE-DFW reads DOWN while its site is down (~2 min every 10 min). SITE nodes drill down to the floor plan. |
| **WAN Demo — Device Health** | Node status coloring: devices are colored by packet-loss threshold mappings (green <1%, orange 1–50%, red above), named by the status legend under the Link Load scale. Hover nodes for latency/loss tooltips. |
| **WAN Demo — Capacity Planning (p95)** | Link values show the 95th percentile over the range. The EDGE-1↔SITE-ATL link saturates for ~90 s every 7 min — visible at p95 long after the burst passes. |
| **WAN Demo — Incident Replay (timeline)** | Timeline slider enabled: scrub the range to replay the SITE-DFW outage (for ~2 min every 10 min the site is down and its link, EDGE-1 ↔ SITE-DFW, reads DOWN, then both recover). |
| **WAN Demo — Global Backbone (map background)** | NYC/LON/FRA/DXB backbone over a world-map background (public-domain Wikimedia equirectangular map, served by the exporter at `:8080/worldmap.svg`). NYC drills into the WAN. |
| **WAN Demo — Building Floor Plan** | Firewall/core/ToR/storage devices with bundled icons over a server-room floor plan (`:8080/floorplan.svg`) that pans/zooms with the map. RACK1-TOR drills into the rack ports board. |
| **WAN Demo — Rack Port Status** | A switch faceplate (`:8080/rack.svg`) with one status-colored node per port: green up, red down (7/19 hard down, 13 flaps ~5 min), gray admin-disabled (23/24). The status legend names the colors; the board has no links, so it has no color scale. |
| **WAN Demo — Rack Cabling (28U elevation)** | A 28U rack elevation (`:8080/rack2.svg`) laid out like a company rack diagram: fiber patch panel, router, firewall and two switches with cable managers, console server, 1U/2U servers, KVM drawer, 2U SAN, 4U NAS, UPS, and redundant vertical PDU-A/PDU-B strips with 12 C13 outlets each. Port/NIC/PSU/outlet status nodes (the status legend names their colors: up / powered, down / off, admin-disabled), waypoint-routed network cables with live traffic, and one-way power cords carrying per-feed wattage. SW1 port 5 down; SRV-2 is single-supply; NAS-1's eth1 is unpatched; SRV-3's A cord sits in PDU-A's dead outlet 8 and shifts its draw to the B feed. Faceplate art comes from the reusable components in `testing/exporter/svg.js`. |
| **WAN Demo — Interactive Rack View** | The rack-cabling topology with the dense-map readability features on (plugin ≥ 1.5.12): hover highlight with VIA-chain tracing, one-way power cables, label collision avoidance, zoom-dependent labels, built-in status legend, bold PSU labels. |
| **WAN Demo — Multi-hop Path (VIAs)** | One DC interconnect routed through three VIA points, as double-click VIA editing produces. |
| **WAN Demo — Parallel Links (LAG members)** | Three-member LAG spread with Link Offset, each member with its own query, port label, and utilization %. |
| **WAN Demo — Polyline Links + Link Offset** | The same three-member LAG routed around a firewall pair through shared waypoints: Link Offset (-14 / 0 / +14) combined with a bent path and a 26 px corner radius, so the bundle keeps even spacing and in-step animation through both corners. |
| **WAN Demo — Animated Traffic Flow** | Metric-driven particle animation: dots flow per direction, speed/density scale with utilization, a permanently-down CORE trunk shows ✕ badges. |
| **WAN Demo — BGP Neighbor Map** | BGP sessions as links: session state = link status (dashed + ✕ + DOWN + blink on drop), prefixes as labels, max-prefix fullness as color. iBGP core + eBGP transits (Cisco/Juniper/F5), a permanently-down eBGP peer (EDGE2↔PEER-Y), parallel IPv4/IPv6. Click a router for session detail. |
| **WAN Demo — BGP Session Detail** | Per-router drill-down (state / prefixes / uptime / flaps), reached from the map; `node_name` variable. |
| **WAN Demo — BGP Fleet Overview** | Established / down / total counters, a session status table, and a prefixes-received bar gauge. |
| **WAN Demo — Drag & Arrange (editing playground)** | The WAN map with three nodes deliberately parked where they crowd their neighbours and drag their links across each other. Only the layout is wrong, so it is a safe place to practise node dragging and watch it commit; grid snapping and guides are on. |
| **FTTx Demo — PON access network (animated)** | A GPON access network after OptCore's PON application diagram: an OLT feeding a splitter, FTTO (SBU), base-station backhaul (CBU, E1), FTTH (home ONT), FTTB (MxU) and FTTC (curb unit), with voice uplinked over SDH and data over the packet network. Asymmetric GPON bandwidths, downstream/upstream direction labels, ONU status coloring and Rx power (dBm) in the node tooltip. Each access scenario is a zone (#530) with status roll-up. The home ONT loses signal for 90 s every 9 min, which turns the FTTH zone red with a ✕. |
| **Optical Demo — Receive power levels (dBm)** | Signed link values for optical levels: every fiber from the OLT, through the splitter, to six PON and point-to-point units, colored and labelled by the receive power at the unit (red below the GPON B+ sensitivity of -28 dBm, orange marginal, green normal, purple too hot). The home ONT drops to about -31.5 dBm for 90 s every 9 min. Uses the FTTx demo's metrics. |
| **DWDM Demo — Transport ring (span loss, OSNR, LOS)** | Six ROADMs in a ring with in-line amplifiers on the three longest hauls. Each span is colored and labelled by the worst per-channel receive power (dBm) at its far end over the window (Value Display Mode = Min), with the worst span loss, OSNR, pre-FEC BER and Q-factor in the tooltip and loss of signal as link status. ROADM-2 → ROADM-3 degrades in one fiber for 50 min of every hour (loss 17.5 → 28 dB); ROADM-6 ↔ ROADM-1 is cut for 3 min at minute 20 of every hour. Timeline slider on. |
| **SFP DOM Demo — DC and campus optics (Rx margin, DOM alarms, LOS)** | Two core switches, three leaves on 10GBASE-SR, and campus/DR links on 10GBASE-LR, -ER and -ZR. Each link is colored and labelled by the worst receive margin at each end over the window (Rx power minus the optic's own DOM low-warning threshold, so one scale fits every optic), with Rx/Tx power, the DOM thresholds, laser bias and temperature in the tooltip. A link goes DOWN when either end falls below its DOM low-alarm threshold. Every hour: a dirty connector takes CORE-2 → BLDG-B below its warning threshold over 45 min, CORE-2 ↔ LEAF-3 loses signal for 2 min at minute 40, and LEAF-2's optics run hot after a fan failure. The LEAF-1/LEAF-2 DAC peer link has no DOM and reads n/a. Timeline slider on. |
| **Wireless Demo — Microwave backhaul (RSL, SNR, rain fade)** | A fiber hub feeding five licensed microwave hops to cell sites (11, 15, 18 and 23 GHz, and an 80 GHz E-band hop). Each hop is colored and labelled by the worst received signal level (dBm) at each end over the window, with the worst SNR, adaptive modulation and air capacity and the highest ATPC transmit power in the tooltip, and loss of frame sync as link status. Every hour a rain cell crosses the south-east: the E-band hop SITE-C ↔ SITE-D steps down to QPSK and loses sync for about 2 min (minutes 10–20), HUB ↔ SITE-C is held by ATPC (12–22), and TOWER-1 ↔ SITE-B steps down to 256QAM (16–26). TOWER-1 ↔ SITE-E is misaligned and never gets past 256QAM. Timeline slider on. |
| **Leaf-spine Demo — DC fabric, ECMP and LACP** and **… (static)** | A data-centre leaf-spine fabric: four spines, three MLAG pairs of server leaves and a pair of border leaves, every leaf with a 400G uplink to every spine (ECMP), firewalls on 4 x 100G LACP bundles whose bandwidth is a query on the live members, and two 100G transit links. Links show utilization, with CRC errors, discards and the bundle members in the tooltip, and each switch's fabric BGP sessions in its own. Every hour: a bundle member is down (minutes 5–13: BORDER-2 ↔ FW-2 runs on 300G and is drawn degraded, with an amber outline), SPINE-3 reloads and ECMP moves its traffic to the other three spines (17–23), LEAF-4 ↔ SPINE-2 flaps (28–36), and a backup job congests BORDER-1's transit link (42–54). Two dashboards, the same map with traffic animation on and off. Timeline slider on. |
| **SD-WAN Demo — Hub and branches over MPLS, internet and LTE**, and the same map with traffic animation off, **(static)** | A hub data centre (a core switch and two SD-WAN edges) and eight branches over an MPLS L3VPN, broadband and LTE. Each branch link is its circuit and the IPsec tunnel over it: colored by the circuit's utilization, labelled with the tunnel's traffic each way, with one-way latency, jitter, loss and the SLA class it meets in the tooltip and BFD as link status. One hour is one business day. Every hour BR-CHI's broadband tunnel goes down (minutes 14–19), a brownout on the carrier's east PE degrades four branches' MPLS tunnels and app-aware routing steers their voice and business traffic to broadband (24–36), and a fiber cut leaves BR-SEA on LTE alone (38–45). Timeline slider on. |
| **MPLS Demo — Core with RSVP-TE LSPs, fast reroute and a PE outage**, and the same map with traffic animation off, **(static)** | A service provider's core: four P routers on 100G links (two in parallel between P-ATL and P-DAL), four PE routers and six sites of three L3VPN customers, each VPN on an RSVP-TE LSP per direction with a hot-standby backup path. Links are colored by utilization, with the RSVP-TE LSPs and discards in the core tooltips and each VPN's primary and backup LSP traffic on its customer links. One hour is one day. Every hour the P-NYC ↔ P-CHI fiber is cut (minutes 30–37): a minute on the fast-reroute bypass, then the head ends switch to their backup LSPs and the primary path empties; PE-MIA reloads (42–46); and a live stream fills P-CHI → P-DAL at the evening peak (49–57). Timeline slider on. |
| **IX Demo — Peering edge with route servers, PNIs and transit**, and the same map with traffic animation off, **(static)** | Northwind (AS64500), a regional ISP, at an internet exchange: its core and two border routers, the IX's switches and route servers RS1 and RS2, ten other members at their port speeds (10G to 400G), PNIs to STREAMCO (two parallel 100G links) and CLOUDNINE, and two transit providers. Traffic links are colored by utilization; Northwind's four route-server sessions are links labelled with prefixes each way and colored by how full the max-prefix limit is, with the session state as link status. One hour is one day. Every hour GAMEHOST's port goes down (minutes 12–17), a route leak trips max-prefix on all four sessions and Northwind's route-server traffic moves to transit (28–34), and METRO-ISP's port runs full at the evening peak (49–57). Timeline slider on. |
| **Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs**, and the same map with traffic animation off, **(static)** | An on-prem data centre (core, firewall, colocation router) connected to an AWS transit gateway over a 10G Direct Connect and a two-tunnel site-to-site VPN drawn through the internet, four VPCs, and an egress VPC (NAT gateway, internet gateway, SaaS). Links show throughput colored by utilization, with the tunnels' and Direct Connect's latency, loss, jitter and BGP prefixes in the tooltip; the internet node is colored by the loss on the path to AWS, and the status legend names its three colors. Every hour: VPN tunnel 1 is down and BGP fails over to tunnel 2 (minutes 5–13; tunnel 2 has the Backup role, muted while idle and highlighted blue while it carries traffic), the internet path browns out (20–32: loss up to about 4.5%, latency up to about 105 ms; the tunnels are drawn degraded while their loss is 1% or more), and the data VPC's attachment is down (40–46). Timeline slider on. |
| **WAN Demo — Layer Visibility** | The rack rear elevation deliberately over-labelled — port numbers on every jack, live throughput on every cable, interface names on both ends of every network run. Ships with every layer visible; Panel Options → **Layers** turns node, value, and port labels off and back on without deleting any of them. |
| **WAN Demo — Port Label Positioning** | The WAN map with per-side **Port Label Offset %** (along the link axis) and **Port Label Distance** (perpendicular) set on every interface label, lifting each one clear of its node icon. |

## Data-source dashboards

The same *WAN Demo — Utilization* map, once per data source. The bridge writes identical samples under identical series names to each backend, so every one of these renders the same map with the same numbers, and only the panel's query differs. The [Data Sources guide](../website/docs/guide/datasources.md) explains each query.

| Dashboard | Data source | Query |
|---|---|---|
| **WAN Demo — Utilization** | Prometheus | `wm_link_bps` etc., one query per metric with a legend format |
| **WAN Demo — Utilization (InfluxDB)** | InfluxDB 2 (Flux) | One Flux query on measurement `wm`, plus a *Rename by regex* transformation |
| **WAN Demo — Utilization (Elasticsearch)** | Elasticsearch | Average of `value`, terms on `series.keyword`, date histogram; Max data points 250 |
| **WAN Demo — Utilization (Zabbix)** | Zabbix | Group `WM`, host `wm-sim`, item `/.*/`; data alignment disabled |
| **WAN Demo — Utilization (PostgreSQL)** | PostgreSQL | `SELECT "time", value, series AS metric FROM wm_metrics …` in Time series format |
| **WAN Demo — Utilization (MySQL)** | MySQL | The same query with backtick identifiers |
| **WAN Demo — Utilization (Graphite)** | Graphite | `aliasSub(aliasByTags(seriesByTag('name=wm'), 'series'), '__', ' ')` |
| **WAN Demo — Utilization (Infinity JSON)** / **(Infinity CSV)** | Infinity | The bridge's `/api/v1/history` (or `history.csv`) with `scenario=wan`; typed columns, Time series format, value column titled `Value` |
| **WAN Demo — Utilization (Loki)** | Loki (`extra`) | `avg_over_time({job="wm-bridge", scenario="wan"} \| logfmt \| unwrap value \| __error__="" [$__auto]) by (series)`, legend `{{series}}` |
| **WAN Demo — Utilization (VictoriaMetrics)** / **(Mimir)** | Prometheus data source on VictoriaMetrics / Mimir (`extra`) | The Prometheus dashboard's queries, unchanged |
| **WAN Demo — Utilization (InfluxDB 3 SQL)** | InfluxDB 3 (`extra`) | `SELECT $__dateBin(time) AS time, series, avg(value) AS "Value" FROM wm …` in Time series format; Min interval 5s, Max data points 300 |

They are generated from the Prometheus dashboard by `scripts/generate-datasource-dashboards.py` (run it from `testing/`).

The optical demos have the same six copies: **FTTx Demo — PON access network (animated)**, **Optical Demo — Receive power levels (dBm)**, **DWDM Demo — Transport ring (span loss, OSNR, LOS)**, **SFP DOM Demo — DC and campus optics (Rx margin, DOM alarms, LOS)** and **Wireless Demo — Microwave backhaul (RSL, SNR, rain fade)**, and so do the animated **Leaf-spine Demo — DC fabric, ECMP and LACP**, **SD-WAN Demo — Hub and branches over MPLS, internet and LTE**, **MPLS Demo — Core with RSVP-TE LSPs, fast reroute and a PE outage**, **IX Demo — Peering edge with route servers, PNIs and transit** and **Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs** (their static twins read the same series), each titled with the data source first (`InfluxDB · `, `Elasticsearch · `, `Zabbix · `, `PostgreSQL · `, `MySQL · ` or `Graphite · `) and tagged with it. The bridge writes their series to a sink of their own in each backend, tagged with the scenario (`pon`, `dwdm`, `sfp`, `wireless`, `leafspine`, `sdwan`, `mpls`, `ix` or `cloud`), so the WAN copies' queries above read exactly what they did before:

| Data source | Where the optical series are | Query |
|---|---|---|
| InfluxDB 2 (Flux) | Measurement `wm_optical`, tags `scenario` and `series` | Filter on both, `drop(columns: ["scenario"])`, plus the *Rename by regex* transformation |
| Elasticsearch | Index `wm-optical` (data source *Elasticsearch (optical)*) | Lucene `scenario:dwdm`, then the WAN copy's terms and date histogram; the leaf-spine and SD-WAN copies ask for 120 data points, since their 210 and 212 series at 250 would pass the 65,536-bucket search limit |
| Zabbix | One host per scenario: `wm-pon`, `wm-dwdm`, `wm-sfp`, `wm-wireless`, `wm-leafspine`, `wm-sdwan`, `wm-mpls`, `wm-ix`, `wm-cloud` | Group `WM`, that host, item `/.*/` |
| PostgreSQL / MySQL | Table `wm_optical(time, scenario, series, value)` | The WAN query on `wm_optical` with `AND scenario = 'dwdm'` |
| Graphite | `wm_optical;scenario=<scenario>;series=<name>` | `aliasSub(aliasByTags(seriesByTag('name=wm_optical', 'scenario=dwdm'), 'series'), '__', ' ')` |

The SFP DOM copies also compute the receive margin (Rx minus the DOM low warning) and the out-of-DOM link status (Rx against the DOM low alarm), which the Prometheus dashboard computes in PromQL, each in its own query language: extra queries on InfluxDB (Flux `pivot()`), PostgreSQL and MySQL (a self-join and `CASE`), Graphite (`groupByNodes` and `removeAboveValue`) and Elasticsearch (bucket scripts over one document per transceiver and poll, which the bridge also writes to `wm-optical`), and calculated items the bridge creates on the Zabbix host `wm-sfp`. Use case 17 of the guide lists them.

The data sources added in #556 (Infinity JSON and CSV, Loki, VictoriaMetrics, Mimir and InfluxDB 3) have a copy of the optical levels demo only, with their WAN copy's query on the `pon` scenario (VictoriaMetrics and Mimir keep the Prometheus queries).

They are generated by `scripts/generate-optical-datasource-dashboards.py` (run it from `testing/` after the optical Prometheus generators).

The **Data-source demos** workflow (`.github/workflows/datasources.yml`) starts this whole stack with the built plugin and opens every dashboard above with Playwright (`tests/datasources.live.ts`). It first waits (up to 7 minutes) for each data source's WAN demo to show every value, then gives each dashboard a short poll: it must render, show at least one non-zero value, have no link reading `n/a` (apart from an allow-list of links that are `n/a` on purpose, by name), and have no failing panel query. It runs nightly, on demand, and on pull requests that change `testing/`, the data-handling code or the check itself. To run it locally against your stack:

```bash
npm run build
(cd testing && docker compose -f docker-compose.yml -f docker-compose.ci.yml --profile extra up -d --build)
npx playwright install chromium
npx playwright test -c tests/datasources.config.ts      # GRAFANA_URL=http://host:port for another Grafana
```

The WAN dashboards are generated — do not hand-edit them. To change the topology
or scenarios, edit and re-run:

```bash
node testing/scripts/generate-scenario-dashboards.js       # core WAN demos
(cd testing && python3 scripts/generate-datasource-dashboards.py)  # per-data-source copies of the WAN demo; run after the line above
python3 testing/scripts/generate-animated-dashboard.py     # animated traffic
python3 testing/scripts/generate-bgp-dashboards.py         # BGP neighbor map + detail + overview
python3 testing/scripts/generate-port-label-demo.py        # port label offset + distance
python3 testing/scripts/generate-drag-demo.py             # drag & arrange playground
python3 testing/scripts/generate-polyline-demo.py          # polyline waypoints
node testing/scripts/generate-fttx-demo.js                 # FTTx/PON access network; run after the animated demo
node testing/scripts/generate-optical-levels-demo.js       # optical receive power levels (dBm); run after the FTTx demo
node testing/scripts/generate-dwdm-demo.js                 # DWDM transport ring; run after the animated demo
node testing/scripts/generate-sfp-dom-demo.js              # SFP DOM data-center and campus optics; run after the animated demo
node testing/scripts/generate-wireless-backhaul-demo.js    # microwave backhaul with rain fade; run after the animated demo
node testing/scripts/generate-leaf-spine-demo.js           # leaf-spine fabric, animated and static; run after the animated demo
node testing/scripts/generate-sdwan-demo.js                # SD-WAN overlay, animated and static; run after the animated demo
node testing/scripts/generate-mpls-demo.js                 # MPLS core with RSVP-TE LSPs, animated and static; run after the animated demo
node testing/scripts/generate-ix-demo.js                   # internet exchange peering edge, animated and static; run after the animated demo
node testing/scripts/generate-cloud-hybrid-demo.js         # hybrid cloud, animated and static; run after the animated demo
python3 testing/scripts/generate-polyline-offset-demo.py   # polyline waypoints + Link Offset
(cd testing && python3 scripts/generate-layers-demo.py)    # layer visibility (dense rack); run after the core WAN demos
(cd testing && python3 scripts/generate-optical-datasource-dashboards.py)  # per-data-source copies of the optical and scenario demos; run after the FTTx, optical-levels, DWDM, SFP DOM, wireless backhaul, leaf-spine, SD-WAN, MPLS, IX and cloud lines
```

Every demo references its data sources by uid and type, for example
`{"type": "prometheus", "uid": "prometheus-wm"}`, with the uids fixed in
`grafana/provisioning/datasources/`, never by name: a public dashboard runs its
queries on the server, which can't look a name up (#578).
`src/demoDatasourceRefs.test.ts` fails on any dashboard that doesn't.

Run each line as written, from the repo root; `src/demoGenerators.test.ts` runs
them all and fails if any errors or a dashboard comes out different from the
committed one. Dashboards are baked into the Grafana image, so after regenerating:
`docker compose --project-directory testing up -d --build grafana`.

The world-map background is `BlankMap-World-Equirectangular.svg` from Wikimedia
Commons (public domain), recolored for dark dashboards and embedded in the
exporter (`testing/exporter/assets/worldmap.svg`).

## Test Data

The exporter (`testing/exporter/exporter.js`, plain Node with no dependencies; each demo's simulation is in `testing/exporter/sim/`) produces:

- `wm_bandwidth_data{type="varied|constant"}` — the original Perlin-noise series used by the legacy DEV dashboard.
- `wm_link_bps{link, device, peer, interface, direction}` — simulated WAN link throughput: a compressed diurnal cycle (one "day" ≈ 40 min) plus Perlin noise, asymmetric per direction, scaled to each link's capacity (1G edge / 10G core).
- `wm_device_status{device}` — 1 = up, 0 = down. **SITE-DFW flaps**: down for ~2 min out of every 10 (aligned to the Unix epoch), and its link traffic collapses during the outage.
- `wm_link_status{link}` — link operational status, like `ifOperStatus`: 1 = up, 0 = down. **`core-a<->core-b/2` (Eth-Trunk2) is permanently down** (failed optics): status 0 and counters frozen, so its `wm_link_bps` is 0. The WAN demos bind it as that link's Status Query (legend `LINK {{link}}`), so the trunk reads DOWN, not 0.0 b/s. `edge-1<->site-dfw` is 0 while SITE-DFW is down.
- `wm_link_errors` / `wm_link_discards{link}` — near zero until a link runs above ~85% utilization. **EDGE-1↔SITE-ATL saturates** to ~97% for ~90 s every 7 min.
- `wm_latency_ms` / `wm_packet_loss_pct{device}` — node tooltip metrics; loss jumps to 100% while a device is down.
- `wm_port_status{device, port}` — per-port status for the rack boards (0 = down, 1 = up, 2 = admin-disabled); covers switch ports, server NICs/iLO/PSU inlets, and PDU outlets.
- `wm_power_watts{device, feed}` — per-feed server power draw for the rack-cabling demo (feed `a`/`b`; SRV-2 is single-supply, SRV-3's dead A feed reads 0 with the full draw on `b`).
- `bgp_session_up` / `bgp_session_state` / `bgp_prefixes_received` / `bgp_prefixes_advertised` / `bgp_prefix_limit` / `bgp_session_uptime_seconds` / `bgp_peer_flaps_total` `{node_name, peer, peer_ip, peer_as, afi, session_type, vendor}` — normalized BGP neighbor telemetry (`testing/exporter/sim/bgp.js`): a dual-stack AS65001 with Cisco RRs, Juniper borders, and an F5, peering eBGP to two transits + an IX peer. **EDGE2↔TRANSIT-B flaps** (down ~90 s every 8 min) and **EDGE2↔PEER-Y is permanently down**. In production these names come from recording rules over the vendor's raw metric — see [`tools/bgp/`](../tools/bgp/).
- `wm_pon_bps{link, direction}` / `wm_pon_link_status{link}` / `wm_pon_rx_dbm{onu}` / `wm_pon_onu_status{onu}` — the FTTx/PON demo (`testing/exporter/sim/pon.js`). Branch traffic is the sum of each unit's subscribers plus GEM overhead, and the OLT's PON port is the sum of its branches. Rx power sits within the GPON class B+ budget; **the home ONT (`ONT-H`) drops to about -31.5 dBm and loses signal for 90 s every 9 min**.
- `wm_dwdm_tx_dbm` / `wm_dwdm_rx_dbm` / `wm_dwdm_span_loss_db` / `wm_dwdm_osnr_db` / `wm_dwdm_prefec_ber` / `wm_dwdm_q_db{span, direction}` and `wm_dwdm_span_status{span}` — the DWDM ring demo (`testing/exporter/sim/dwdm.js`). `direction` is `a-z` (light A sends, read at Z) or `z-a`. Per-channel launch +2 to +3.5 dBm, span loss 15.5–23.5 dB, Rx about -13 to -20 dBm, OSNR 22–28 dB, Q 9–11 dB, pre-FEC BER about 1e-4 to 3e-3. **`roadm-2<->roadm-3` `a-z` degrades for 50 min of every hour** (loss up to 28 dB, Rx down to about -25.5 dBm, BER past 1e-2), and **`roadm-6<->roadm-1` loses signal for 3 min at minute 20 of every hour**: status 0, Rx at the -40 dBm receiver floor, and the loss/OSNR/BER/Q series absent.
- `wm_sfp_rx_dbm` / `wm_sfp_tx_dbm` / `wm_sfp_bias_ma` / `wm_sfp_temp_c` / `wm_sfp_rx_low_warn_dbm` / `wm_sfp_rx_low_alarm_dbm{link, device, interface, optic}` — the SFP DOM demo (`testing/exporter/sim/sfp.js`): one set per transceiver, with the module's own receive power thresholds (low warning = rated sensitivity: SR `-11.1`, LR `-14.4`, ER `-15.8`, ZR `-24 dBm`; low alarm 4 dB below). Margins sit between 6 and 10 dB, except CORE-1 ↔ LEAF-3 at about 2.3 dB. **`core-2<->bldg-b` loses up to 8.2 dB more at BLDG-B over the first 45 min of every hour** (Rx down to about -17.5 dBm, below warning, above alarm), **`core-2<->leaf-3` loses signal for 2 min at minute 40 of every hour** (both ends at the -40 dBm floor), and **LEAF-2's optics warm to about 72 °C** over 40 min (bias up to about 10.5 mA). The LEAF-1/LEAF-2 DAC has no DOM and no series.
- `wm_mw_rsl_dbm` / `wm_mw_snr_db` / `wm_mw_modulation_qam` / `wm_mw_capacity_mbps` / `wm_mw_tx_dbm{link, device}` and `wm_mw_link_status{link}` — the wireless backhaul demo (`testing/exporter/sim/microwave.js`). `device` is the receiving radio; `wm_mw_tx_dbm` is the transmit power of the radio sending to it (ATPC). Modulation is the QAM order (4 = QPSK … 4096), chosen from the SNR; capacity follows it (about 500 Mb/s at 4096QAM in 56 MHz, 3.7 Gb/s at 1024QAM in the E-band hop's 500 MHz). Clear-sky RSL is -38 to -47 dBm, except **`tower-1<->site-e`, misaligned at about -63 dBm (256QAM)**. **Every hour a rain cell fades `site-c<->site-d` (E-band) by up to 42 dB at minutes 10–20**, losing frame sync for about 2 min (status 0, SNR and modulation absent, capacity 0), **`hub<->site-c` by up to 7 dB at 12–22** (all made up by ATPC) and **`tower-1<->site-b` by up to 28 dB at 16–26** (down to 256QAM).
- `wm_ls_link_bps{link, device, peer, interface, direction}` / `wm_ls_link_status{link}` / `wm_ls_link_errors{link}` / `wm_ls_link_discards{link, direction}` / `wm_ls_lag_capacity_bps` / `wm_ls_lag_members_up{link}` / `wm_ls_lag_status{link}` / `wm_ls_lag_member_bps{link, member, direction}` / `wm_ls_device_status` / `wm_ls_bgp_peers_up{device}` — the leaf-spine demo (`testing/exporter/sim/leafspine.js`). Fabric links are `leaf<->spine` (`tx` upstream, `rx` downstream); every leaf splits its traffic over the spines it has a live uplink to, with a few percent of hash imbalance, and a LACP bundle over its live members. **BORDER-2 ↔ FW-2 loses member Ethernet1/43 at minutes 5–13 of every hour** (capacity 400G → 300G, `wm_ls_lag_status` 1 → 0.75), **SPINE-3 is down at minutes 17–23** (its uplinks status 0, the rest carry a third more), **`leaf-4<->spine-2` flaps at minutes 28–36** (down for the first 45 s of every 2 minutes, CRC errors while up), and **a backup job fills `border-1<->internet` at minutes 42–54** (egress 95–98.5%, output discards up to about 150k/s).
- `wm_cloud_link_bps{link, device, peer, interface, direction}` / `wm_cloud_link_status{link}` / `wm_cloud_path_latency_ms` / `wm_cloud_path_loss_pct` / `wm_cloud_path_jitter_ms` / `wm_cloud_path_sla_status{link}` / `wm_cloud_bgp_prefixes{link}` / `wm_cloud_tgw_noroute_drops_pps` / `wm_cloud_nat_active_connections` / `wm_cloud_nat_port_alloc_errors{device}` — the hybrid cloud demo (`testing/exporter/sim/cloud.js`). The prod and data VPCs reach on-prem over Direct Connect (`dx-rtr<->tgw`), staging and shared services over the VPN (`fw<->tgw/tun1`, with `fw<->tgw/tun2` as the backup); the path metrics also carry `link="internet"`, the internet path to the AWS VPN endpoints. `wm_cloud_path_sla_status` is 1 for a tunnel or Direct Connect that is up within SLA, 0.5 while its loss is 1% or more, and 0 while it is down. **`fw<->tgw/tun1` is down at minutes 5–13 of every hour** (its traffic moves to tun2, its path metrics are absent), **the internet path browns out at minutes 20–32** (loss up to about 4.5% and latency up to about 105 ms at minute 26; the tunnels' throughput sags by up to a third), and **`tgw<->vpc-data` is down at minutes 40–46** (on-prem keeps sending to it over Direct Connect, which still advertises its CIDR; the TGW drops that traffic, shown as its no-route drops, and the tunnels' prefixes fall from 18 to 13).
- Every link also gets staggered ~45 s micro-bursts every 13 minutes so the maps keep changing like a real enterprise network.

The exporter also serves the demo background images over HTTP (port 8080,
published by the compose file): `/floorplan.svg`, `/worldmap.svg`, `/rack.svg`, `/rack2.svg`, `/pon.svg`.

### If port 8080 is already taken

Those URLs are absolute (`http://localhost:8080/...`) because the **browser**
resolves them, not Grafana — a compose service name would not work. 8080 is a
commonly occupied port, and when it is, the background art simply never loads:
the rack/floor-plan/world-map maps render their nodes on an empty canvas with
no error to explain it.

Publish the exporter somewhere else and regenerate the dashboards to match:

```bash
# docker-compose.override.yml (untracked, local only)
#   exporter:
#     ports: !override ["8082:8080"]

WM_EXPORTER_URL=http://localhost:8082 node testing/scripts/generate-scenario-dashboards.js
# Recreate the exporter (it is what binds the new port) as well as Grafana:
docker compose --project-directory testing up -d --build exporter grafana
```

`WM_EXPORTER_URL` defaults to `http://localhost:8080`, so the committed
dashboards are unchanged unless you set it — don't commit dashboards
regenerated with a custom URL.

## E2E tests

Playwright E2E tests (`tests/panel.spec.ts`, via `@grafana/plugin-e2e`) run in CI
weekly and on demand (Actions → E2E → Run workflow). Locally:

```bash
npm run build
docker run -d --name grafana-e2e -p 3000:3000 \
  -v "$PWD/dist:/var/lib/grafana/plugins/tamirsuliman-weathermap-panel" \
  -e GF_DEFAULT_APP_MODE=development \
  -e GF_AUTH_ANONYMOUS_ENABLED=true \
  -e GF_AUTH_ANONYMOUS_ORG_ROLE=Admin \
  grafana/grafana:latest
npx playwright install chromium   # first time only
npm run e2e
docker rm -f grafana-e2e
```
