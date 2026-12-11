# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [1.7.3](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.7.3) (2026-12-11)

Bug fixes: removing a node no longer crashes the panel, nodes no longer show DOWN on Elasticsearch and Graphite when the last time bucket is still empty, values from untyped data sources read correctly in every mode and on the timeline, and the editor's slider boxes show their whole value. No dashboard migration or new setting is needed.

### Fixed

* **Removing a node no longer crashes the panel** ([#540](https://github.com/allamiro/grafana-network-weathermap-ng/issues/540), [PR #547](https://github.com/allamiro/grafana-network-weathermap-ng/pull/547)). On the WAN demo, picking CORE-A in the node editor and pressing **Remove Node** showed "An unexpected error happened" (`Cannot read properties of undefined (reading 'isConnection')`). The links were rebuilt against the old node list, so every link after the removed node pointed one node off. The panel now builds the links from the nodes it has just rebuilt, in the same render. Removing the last node and Clear All, which never crashed, behave as before. Right-click removal of a VIA node had the same crash and is fixed too.
* **Nodes no longer show DOWN on Elasticsearch and Graphite when the last time bucket is empty** ([#539](https://github.com/allamiro/grafana-network-weathermap-ng/issues/539), [PR #546](https://github.com/allamiro/grafana-network-weathermap-ng/pull/546)). A date histogram runs to the end of the time range, and Graphite returns a null for the interval it hasn't written yet. Live node status read that empty last sample as "no data", so nodes flickered DOWN. On the WAN demo's Elasticsearch copy, every node showed DOWN on about a third of loads. Node status now skips empty samples at the end of the series, as link status already did. Every other last sample reads exactly as before: text, NaN, ±Infinity and booleans are unchanged, and Prometheus maps are unchanged. A series with only empty buckets, or no series at all, is still DOWN. As with links, a device that stops reporting keeps its last value until that sample leaves the time range.
* **Untyped and legacy data sources read correctly in every Value Display Mode** ([#554](https://github.com/allamiro/grafana-network-weathermap-ng/issues/554), [PR #563](https://github.com/allamiro/grafana-network-weathermap-ng/pull/563)). Some sources send readings as numeric strings (`"-26"`) or booleans. A Value Display Mode override (Last, Average, Min, Max or 95th Percentile) counted only number-typed samples, so a node status set to Max showed DOWN, a link status override went down, and a tooltip metric read n/a. Numeric strings now count as their number and booleans as 1 and 0. Plain numeric series give exactly the same results as before.
* **Scrubbing the timeline reads the same values** ([#564](https://github.com/allamiro/grafana-network-weathermap-ng/issues/564), [PR #579](https://github.com/allamiro/grafana-network-weathermap-ng/pull/579)). While the timeline was scrubbed, the same series read as missing: link values showed 0, signed (dBm) values showed n/a, and nodes went DOWN. Scrubbed and live readings now agree for every value type.
* **Editor slider boxes show their whole value** ([#543](https://github.com/allamiro/grafana-network-weathermap-ng/issues/543), [PR #549](https://github.com/allamiro/grafana-network-weathermap-ng/pull/549)). Grafana's slider number box shrank with the track beside it, so on Grafana 12.4 at 1440 and 1728 px, 24 of the editor's 34 sliders cut their value: Scale Height 220 read "22(". The box now never gets narrower than its longest possible value. With room to spare it keeps Grafana's usual width.
* **The node editor's Label and Dashboard Link fields no longer show stale text** ([#586](https://github.com/allamiro/grafana-network-weathermap-ng/issues/586), [PR #603](https://github.com/allamiro/grafana-network-weathermap-ng/pull/603)). When the saved map was reloaded or replaced while a node's editor was open, a link or label the map no longer had could stay in the box. Typing the first dashboard link also logged a React warning. Both fields now always show the saved value, empty when there is none.
* **A panel with no map says what to do, and tooltip wording is clearer** ([PR #537](https://github.com/allamiro/grafana-network-weathermap-ng/pull/537)):
  * A panel added before any map was saved showed only its title. It now says "No map yet. Edit the panel to add nodes and links."
  * The link tooltip header reads "CORE-A → CORE-B" instead of "CORE-A ---> CORE-B".
  * A side with a bandwidth but no reading shows "n/a" in the Throughput (%) row, not "n/a%".
  * The "Click to see more." row appears only when the hovered side has a drill-down link.

  Configured maps render exactly as before; map labels in percentage mode still read "n/a%".

### Chores

* **The panel builds its nodes and links once, not on every render** ([#553](https://github.com/allamiro/grafana-network-weathermap-ng/issues/553), [PR #562](https://github.com/allamiro/grafana-network-weathermap-ng/pull/562)). Every render, including each mouse move of a node drag, rebuilt every node and link and threw them away. Ten mouse moves of a drag now rebuild the links 10 times instead of 31 and the nodes not at all, instead of 21 times. Nothing changes on screen.

### Documentation

* **Optical demos on more data sources** ([#541](https://github.com/allamiro/grafana-network-weathermap-ng/issues/541), [PR #531](https://github.com/allamiro/grafana-network-weathermap-ng/pull/531)). The FTTx, receive-power and DWDM demos now also run on InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite. The WAN demo's Elasticsearch copy, which failed at almost every time range with Elasticsearch's 65,536-bucket limit, now loads.
* **SFP DOM demo** ([PR #526](https://github.com/allamiro/grafana-network-weathermap-ng/pull/526)): data-centre and campus optics with Rx/Tx power, laser bias and temperature, each receiver coloured by its margin over its own DOM warning threshold, and DOWN below the alarm threshold.
* **Wireless backhaul demo** ([PR #527](https://github.com/allamiro/grafana-network-weathermap-ng/pull/527), [PR #548](https://github.com/allamiro/grafana-network-weathermap-ng/pull/548), closes [#542](https://github.com/allamiro/grafana-network-weathermap-ng/issues/542)): microwave links with RSL, SNR and a rain fade, plus a re-captured docs screenshot.
* **Dashed zone boxes that group nodes** ([PR #529](https://github.com/allamiro/grafana-network-weathermap-ng/pull/529)): a step-by-step guide to drawing them with a background image.

### Tests

* **E2E runs reliably with parallel workers** ([#551](https://github.com/allamiro/grafana-network-weathermap-ng/issues/551), [PR #555](https://github.com/allamiro/grafana-network-weathermap-ng/pull/555)). The shared tooltip dashboard is now provisioned once per run, instead of by each test (which failed with 409 or 500 when two workers created it at once).

## [1.7.2](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.7.2) (2026-12-10)

Keyboard access, a ✕ badge on down nodes, per-metric Value Display Mode overrides, clearer down states and tooltip fixes, plus safer local demos and a dependency inventory for releases. No dashboard migration or new setting is needed. Saved maps keep their settings; the visible changes are described below.

### Features

* **Reach nodes and links from the keyboard** ([PR #509](https://github.com/allamiro/grafana-network-weathermap-ng/pull/509)):
  * In view mode, Tab visits the nodes in saved order, then the links.
  * Each one has an accessible name, such as "Core, up" or "Edge to Site, DOWN".
  * Focus opens its tooltip, Escape dismisses it, and Enter or Space opens its drill-down link.
  * A focus ring appears only for keyboard navigation. Mouse use and exported SVGs are unchanged.
* **Down nodes have a shape cue as well as a colour** ([PR #513](https://github.com/allamiro/grafana-network-weathermap-ng/pull/513)). A small ✕ badge at a down node's top-right corner marks it down. Nodes that are up, or have no status query, look exactly as before.
* **Per-metric Value Display Mode** ([PR #524](https://github.com/allamiro/grafana-network-weathermap-ng/pull/524)):
  * **Overrides:** a link's or node's tooltip metrics and status query can each override the panel's Value Display Mode with Last, Average, Min, Max or 95th Percentile. Use this when a metric's worst reading is at the other end of the range, such as span loss (worst = Max) on an optical map shown at Min.
  * **Default:** "Panel default" saves nothing, so existing maps are unchanged. Node status still reads the last sample by default.
  * **While scrubbing the timeline:** every metric reads the sample at the selected time, whatever its mode.

### Fixed

* **Down links show their down state without traffic animation** ([PR #506](https://github.com/allamiro/grafana-network-weathermap-ng/pull/506)):
  * A status query reporting down now shows DOWN labels, the dashed line and static ✕ badges even when traffic animation is off.
  * Blinking is still an animation effect.
  * Links without a status query are unchanged.
* **The timeline no longer covers the corner timestamp** ([PR #505](https://github.com/allamiro/grafana-network-weathermap-ng/pull/505)). With the timeline on, the timestamp sits above it. With the timeline off, it doesn't move.
* **Optical and one-sided links drop meaningless tooltip rows** ([PR #508](https://github.com/allamiro/grafana-network-weathermap-ng/pull/508)):
  * Signed (dBm) links no longer show "Bandwidth 0 dBm" or "Throughput (%) n/a%".
  * A link lists Bandwidth and Throughput (%) only for directions that have a bandwidth.
  * Links with a bandwidth on both sides keep their exact text.
* **Saved maps with no tooltip text colour get readable text** ([PR #514](https://github.com/allamiro/grafana-network-weathermap-ng/pull/514)):
  * The text colour is worked out from the tooltip background when the map is drawn, and is never saved.
  * Named, transparent and modern CSS background colours are handled.
  * A text colour you saved yourself is kept.
* **Tooltip graph grid lines follow the tooltip background** ([PR #522](https://github.com/allamiro/grafana-network-weathermap-ng/pull/522)). The grid followed the dashboard theme and could vanish, for example on a dark tooltip on a light dashboard. It is now a subtle stroke that contrasts with the tooltip itself.
* **Labels are measured in the font they're drawn in** ([PR #521](https://github.com/allamiro/grafana-network-weathermap-ng/pull/521)):
  * **The cause:** label widths were measured in Roboto, but drawn in sans-serif. Value pills, auto-width node boxes and the spacing between overlapping labels could be sized wrong.
  * **The fix:** measurement now uses the drawn font family and size.
  * **On saved maps:** some boxes and labels may shift by a few pixels.
* **Older blink and flow effects respect reduced motion** ([PR #520](https://github.com/allamiro/grafana-network-weathermap-ng/pull/520)). They now follow the existing **Respect Reduced Motion** option, as the flow particles already did. The down colour and dashed line stay visible.
* **A viewer's pan and zoom stay local** ([PR #510](https://github.com/allamiro/grafana-network-weathermap-ng/pull/510)). In view mode, panning and zooming no longer write the viewer's position into the dashboard or mark it as changed. Edit mode still saves the default view.
* **SVG export keeps PNG, JPEG and Unicode icons** ([PR #511](https://github.com/allamiro/grafana-network-weathermap-ng/pull/511)):
  * **Icon types:** PNG and JPEG icons used to be embedded as if they were SVG text, and Unicode SVGs could fail to embed. Each icon now keeps its real type and bytes.
  * **Fetching:** each icon URL is fetched once per export.
  * **Under a Grafana sub-path:** icons now resolve, where before they were left out of the export.
  * **Background images:** a PNG or JPEG background is now embedded too, so such exports are larger.
* **A broken VIA chain warns once** ([PR #512](https://github.com/allamiro/grafana-network-weathermap-ng/pull/512)). The console warning now appears once per node and direction instead of on every render and hover.
* **Drill-down links to Grafana pages work under a Grafana sub-path** ([PR #515](https://github.com/allamiro/grafana-network-weathermap-ng/pull/515)):
  * **Gets the sub-path:** links to Grafana pages, such as `/d/…`, `/explore` and `/a/…` (app plugins), get the configured sub-path. A link that already includes it isn't changed.
  * **Opens exactly as saved:**
    * any other path, such as `/netbox/…` for another app on the same host;
    * absolute URLs;
    * query-only and fragment-only links.

### Security

* **Local demo services listen on 127.0.0.1 only** ([PR #517](https://github.com/allamiro/grafana-network-weathermap-ng/pull/517)):
  * The demo stack's published ports no longer listen on every network interface.
  * Container-to-container networking and the port numbers are unchanged; Grafana is still on 3101.
  * The Prometheus and Zabbix images are pinned to fixed versions.

### Tests

* **The accessibility test expects DOWN labels on a down link without animation** ([PR #525](https://github.com/allamiro/grafana-network-weathermap-ng/pull/525)). It had been written before #506 landed.

### Documentation

* **The saved map JSON is documented** ([PR #519](https://github.com/allamiro/grafana-network-weathermap-ng/pull/519)). The reference covers every saved field (version 14), with its defaults, and includes a complete example.

### Chores

* **Releases include a software bill of materials** ([PR #518](https://github.com/allamiro/grafana-network-weathermap-ng/pull/518)):
  * A CycloneDX inventory generated from the lockfile is attached to each release, next to the signed zip and its checksums.
  * It is generated last and can't fail a release.
* **Stale files and tooling are removed** ([PR #516](https://github.com/allamiro/grafana-network-weathermap-ng/pull/516)):
  * **Removed:** the unused CircleCI config, committed coverage output and the coverage-badge script, and a stray Python bytecode file.
  * **Permissions:** the docs deploy's token permissions are limited to its deploy job.

## [1.7.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.7.1) (2026-12-10)

Hardening and correctness fixes for larger installations: saved colours and sizes can no longer inject CSS, times follow the dashboard's time zone, repeated panels keep their own variables and colours, and a map saved by a newer plugin version is never converted back to an older format. No dashboard migration or new setting is needed. Existing maps render the same, apart from the fixes described below.

### Security

* **Saved colours and sizes are checked before they reach the panel's CSS** ([PR #500](https://github.com/allamiro/grafana-network-weathermap-ng/pull/500)). Tooltip, legend, colour-scale and threshold colours, sizes and positions were written into the panel's style rules as saved. A dashboard editor could save a value that restyled the whole Grafana page or loaded external resources for every viewer; no script could run. Each of these 16 settings is now accepted only if it is a plain colour (hex, `rgb()`/`hsl()`, a colour name or a Grafana palette name) or a plain number, and otherwise falls back to its default. Valid saved values render exactly as before. Exploiting it required dashboard edit rights.

### Fixed

* **Repeated and duplicated panels keep their own variables and colours** ([PR #503](https://github.com/allamiro/grafana-network-weathermap-ng/pull/503)). A panel repeated per variable value (for example one per site) resolved node and link variables against the dashboard's global value, so every repeat showed the same names and `n/a`. Two panels with the same link ids also shared their gradients and grid pattern, so a duplicated panel could draw its links in the other panel's colours. Variables now resolve through each panel's own values, and each panel's SVG ids are unique.
* **Times follow the dashboard's time zone** ([PR #501](https://github.com/allamiro/grafana-network-weathermap-ng/pull/501)). The link tooltip graph, the timeline label and the corner timestamp used the browser's time zone, so on a dashboard set to UTC (or any other zone) they disagreed with Grafana's own panels. They now use the dashboard's time zone. Dashboards set to the browser's time zone look the same as before.
* **A map saved by a newer plugin version is no longer converted back** ([PR #504](https://github.com/allamiro/grafana-network-weathermap-ng/pull/504)). Opening a dashboard whose map was saved by a newer release of the plugin converted it to this release's format and queued that change for saving, losing settings this release doesn't know. Such a map is now left exactly as saved: it renders, nothing is written back, and edit mode shows a notice that the map was saved by a newer version. A plain click on the map in view mode also no longer writes the panel's options.
* **The link tooltip graph's axis labels are readable** ([#492](https://github.com/allamiro/grafana-network-weathermap-ng/issues/492), [PR #497](https://github.com/allamiro/grafana-network-weathermap-ng/pull/497)). The time and value labels were drawn in the dashboard theme's text colour on the tooltip's own background, so on the light theme they were dark gray on black and nearly invisible. Both axes now use the tooltip's text colour. Ranges of a day or less show hours; longer ranges show dates.
* **New maps get readable tooltip text on the light theme** ([PR #502](https://github.com/allamiro/grafana-network-weathermap-ng/pull/502)). A new map's tooltip text defaulted to white, which on the light theme sat on a near-white tooltip. New maps now get the theme's readable text colour; saved maps keep their colours. The tooltip's saved font size is now also emitted with its `px` unit.
* **✕ badges on parallel down links no longer land on each other** ([PR #495](https://github.com/allamiro/grafana-network-weathermap-ng/pull/495)). When several links between the same two nodes were down, their ✕ badges could sit on top of one another. Each link now keeps all three badges clear of the other links' badges; well-separated links keep their exact positions.

### Tests

* **Render-control tests** ([PR #496](https://github.com/allamiro/grafana-network-weathermap-ng/pull/496)) pin how existing maps draw today (colours, labels, connection-node links, gradients, the timeline) ahead of per-link colour profiles ([#469](https://github.com/allamiro/grafana-network-weathermap-ng/issues/469)).

### Documentation

* **DWDM transport ring demo and use case** ([#468](https://github.com/allamiro/grafana-network-weathermap-ng/issues/468), [PR #498](https://github.com/allamiro/grafana-network-weathermap-ng/pull/498)). A new demo, *DWDM Demo — Transport ring (span loss, OSNR, LOS)*: six ROADMs with in-line amplifiers, receive power in dBm on every fiber, a span that degrades slowly in one direction and a fiber cut every hour, with span loss, OSNR, pre-FEC BER and Q-factor in the tooltips. Use case 16 in the guide walks through it.

### Chores

* **CI skips the test and API jobs on docs-only pull requests** ([PR #493](https://github.com/allamiro/grafana-network-weathermap-ng/pull/493)).
* **Local agent worktrees are kept out of ESLint and Jest** ([PR #499](https://github.com/allamiro/grafana-network-weathermap-ng/pull/499)).

## [1.7.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.7.0) (2026-12-09)

Busy maps can now hide whole kinds of label with one switch, and the ✕ badges on a down link no longer cover its DOWN labels. No dashboard migration is needed: the new layer switches default to on, so existing maps look the same until someone turns one off.

### Features

* **Layer switches for labels** ([#269](https://github.com/allamiro/grafana-network-weathermap-ng/issues/269), [PR #352](https://github.com/allamiro/grafana-network-weathermap-ng/pull/352)). A dense map, such as a rack elevation, can carry a port number on every jack, a rate on every cable and an interface name at both ends of every run. Each label is right, but together they are unreadable, and until now the only way to quiet the map was to delete labels and add them back later. **Panel Options → Layers** has three switches: **Show Node Labels**, **Show Value Labels** and **Show Port Labels**. Turning one off hides that kind of label everywhere; the labels' settings stay as they were, so turning it back on restores them exactly.
  * All three default to on. A node's own **Show Label** still applies while node labels are on, and **Hide Labels When Zoomed Out** keeps working as before.
  * Hidden labels are not drawn at all, so they don't respond to hover and are left out of **Export SVG**.
  * A tooltip open on a label that gets hidden closes, instead of staying stuck on screen.

### Fixed

* **Down-link ✕ badges no longer cover the DOWN labels** ([#486](https://github.com/allamiro/grafana-network-weathermap-ng/issues/486), [PR #487](https://github.com/allamiro/grafana-network-weathermap-ng/pull/487)). With traffic animation on, a down link gets three ✕ badges at 25 %, 50 % and 75 % of its length. Value labels sit at 25 % and 75 % by default, so two badges landed on the DOWN pills, which read "D✕WN", and on a short link a badge could land on a node. Seen on the WAN animated traffic demo (CORE-A ↔ CORE-B, EDGE-1 → SITE-DFW) and the BGP neighbor map. A badge with nothing in the way stays exactly where it was. Otherwise it moves along the link, within its own third, to the nearest spot clear of every value label and node. An outer badge with no clear spot is left out, but every down link keeps its middle badge. With value labels hidden, nothing changes.

### Chores

* **Lint warnings cleared** ([PR #490](https://github.com/allamiro/grafana-network-weathermap-ng/pull/490)). `npm run lint` reported 12 warnings from the newer React hooks rules; it now reports none. Node and link positions now update in the same render as the options or data that changed them, rather than one frame later.
* **The plugin presents itself as Network Weathermap NG** ([PR #485](https://github.com/allamiro/grafana-network-weathermap-ng/pull/485)). The catalog page has a new overview and a captioned screenshot for each major feature: FTTx/PON access network, link tooltip graph, rack elevation, incident replay and building floor plan.

### Documentation

* **The docs present Network Weathermap NG as its own project** ([PR #484](https://github.com/allamiro/grafana-network-weathermap-ng/pull/484)), listing every demo data source, Graphite, MySQL and PostgreSQL included.
* **Readable demos and an optical levels demo** ([PR #488](https://github.com/allamiro/grafana-network-weathermap-ng/pull/488)). The BGP neighbor map is re-laid out so every label can be read. The backbone's EIG-1 cable follows its real route by sea, through the Mediterranean, Suez and the Red Sea. A new *Optical Demo — Receive power levels (dBm)* colors six fibers from a GPON OLT by receive power, using the signed dBm link values from 1.6.28.
* **Rack elevation demo** ([PR #489](https://github.com/allamiro/grafana-network-weathermap-ng/pull/489)). The rack-cabling demos now draw a 28U rack the way a company rack diagram does: patch panel, router, firewall and switches with cable managers, a console server, 1U and 2U servers, a KVM drawer, SAN and NAS storage and a UPS, fed by two 12-outlet PDUs. Cables run through the managers and the cable channel instead of over ports.

## [1.6.30](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.30) (2026-12-09)

Port labels no longer run into the value label on the same link. No dashboard migration or new setting is needed. Port labels that were already clear keep their exact position.

### Fixed

* **Port labels no longer cover the value label on their link** ([#480](https://github.com/allamiro/grafana-network-weathermap-ng/issues/480), [PR #482](https://github.com/allamiro/grafana-network-weathermap-ng/pull/482)). An interface name drawn beside a link could cross the rate pill on the same link. On the WAN demo, `HundredGigE0/0/1`, `Eth-Trunk2` and the `GigabitEthernet0/x` labels crossed their `Gb/s` pills. The two labels were placed independently: a port label sits just beside the line and the pill sits on it, so with a small link font or a thin line the glyphs reached into the pill. A port label that covers a value label now takes the first of these moves that clears every value label, every node and every other port label:
  * a lift further from the line, on its own side, keeping its point on the link;
  * a lift to the other side of the line;
  * a slide along the link, away from its node, staying on the link: never past its far end, and never round a polyline's bend.

  Where no move clears everything, the label stays where it was. Labels on parallel links avoid each other, so trunk pairs don't stack their names. Polyline links are covered too. On the 27 demo dashboards, port labels covering a value label went from 106 to 3, and port labels covering a node from 77 to 4. The 3 left are on links whose value labels already cover each other.

### Documentation

* **FTTx/PON demo and use case** ([#468](https://github.com/allamiro/grafana-network-weathermap-ng/issues/468), [PR #481](https://github.com/allamiro/grafana-network-weathermap-ng/pull/481)). A new demo dashboard, *FTTx Demo — PON access network (animated)*, built with the optical icon set from 1.6.29. One OLT port feeds a splitter that serves FTTO, base-station backhaul, FTTH and FTTB, with traffic that adds up the way a real PON does, Rx power in dBm in the node tooltips, and a recurring loss-of-signal on the home ONT. Use case 15 in the guide walks through it.
* **WAN demo layout** ([PR #479](https://github.com/allamiro/grafana-network-weathermap-ng/pull/479)). INET moves up and to the right of CORE-B on the 13 dashboards that share the WAN layout, so the CORE-B → INET link has room for its port label.

## [1.6.29](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.29) (2026-12-09)

Link labels that were hidden under their own node now show, and optical networks get their own icon set. No dashboard migration or new setting is needed. Labels that were already clear of their node keep their exact position.

### Fixed

* **Link labels hidden under their own node now show** ([#476](https://github.com/allamiro/grafana-network-weathermap-ng/issues/476), [PR #477](https://github.com/allamiro/grafana-network-weathermap-ng/pull/477)). Nodes are drawn over links, so a label placed inside its node's box disappeared. Port labels sat at most 30 px from where the link leaves the node: with center anchors that is the node's center, so they were always hidden, and with side anchors long names were cut off (`HundredG…`, `…Ethernet0/3`). Value labels on short links, or on links reaching a node from its icon side, slid under the icon. This happened with every data source. Each label now moves along its own link only as far as it takes to clear its node's rectangle and icon:
  * labels already clear keep their exact position;
  * value labels stop at the link's midpoint; a port label may pass it on a link too short to clear the node within its own half;
  * a port label set off the link with **Port Label Distance** is judged where it is drawn, and stays put when it is already clear;
  * a port label moves only to a spot where the whole name can be read. On a link with no room for it (for example one passing under another node) it stays where it was, rather than lose the end of its name or sit at another node;
  * while a node is dragged with the grid on, its labels clear it at its snapped position.

  With **Label Collision Avoidance** on, labels also start clear of their node, and the solver now measures straight links from each label's own end. Before, it checked the mirror-image spot on the link and could leave overlapping labels on top of each other.

### Features

* **Optical icon set** ([#467](https://github.com/allamiro/grafana-network-weathermap-ng/issues/467), [PR #475](https://github.com/allamiro/grafana-network-weathermap-ng/pull/475)). 17 icons for optical and PON maps, in a new **Optical Icons** group in the node icon picker: amplifier, Raman amplifier, MDU, mux/demux, muxponder, OADM, ODF, OLT, ONT, ONU, optical switch, OTDR, ROADM, splice closure, splitter, transceiver and transponder. They are plain SVG (no scripts, styles or external references), drawn to match the existing sets. The Icons page lists all 1084 icons in 13 sets.

### Documentation

* **Contributing: one commit per pull request** ([PR #474](https://github.com/allamiro/grafana-network-weathermap-ng/pull/474)). Pull requests are squash-merged, and CONTRIBUTING.md now says so.
* **Issue templates** ([PR #473](https://github.com/allamiro/grafana-network-weathermap-ng/pull/473)). New issues are no longer auto-assigned, and the forms ask reporters whether they would like to contribute a fix or support the project.

## [1.6.28](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.28) (2026-12-08)

Optical level maps, dBm readings without SI prefixes, and Graphite tested end to end. No dashboard migration is needed, and the new option is off by default. The one visible change to existing maps is in dBm readings near 0, which now show as plain numbers (`-0.5 dBm` instead of `-500 mdBm`).

### Features

* **Optical level maps: signed link values in dBm** ([#461](https://github.com/allamiro/grafana-network-weathermap-ng/issues/461), [PR #463](https://github.com/allamiro/grafana-network-weathermap-ng/pull/463)). A link showed a negative reading such as −23 dBm as `0 dBm` and colored it as 0, because link values went through the traffic path, which clamps negatives to 0. The new **Signed Values** switch (Panel options → Link Options, off by default) keeps the sign, live and on the timeline. Used with Color Scale Mode = Absolute Value:
  * thresholds apply low to high, even when the saved scale isn't sorted;
  * the legend reads `-41 dBm to -36 dBm`, and the top band `≥ 0 dBm`;
  * a side with no reading shows `n/a` in the plain link color, while a real 0 dBm shows its threshold color;
  * scrubbing to a time before a series' first sample shows `n/a`, not a later reading.

  Bandwidth, link status and animation are unchanged. The panel options guide and a new "Optical level maps (dBm)" use case cover the setup. Thanks @xenofree for the detailed request.

### Fixed

* **dBm readings near 0 no longer read `-500 mdBm`** ([#466](https://github.com/allamiro/grafana-network-weathermap-ng/issues/466), [PR #471](https://github.com/allamiro/grafana-network-weathermap-ng/pull/471)). Grafana's built-in dBm unit adds SI prefixes as it does for watts, so −0.5 dBm showed as `-500 mdBm` and −1200 dBm as `-1.20 kdBm` on link labels, tooltips, the legend and the tooltip graph's axis. The panel now formats dBm as a plain number everywhere. Labels that were already right are unchanged, and every other unit still uses Grafana's formatting. Set **Link Value Decimal Places** (e.g. `1`): with automatic decimals Grafana shows readings under 1 with three places (`-0.500 dBm`), as for any unit.

### Documentation

* **Graphite is tested end to end** ([#462](https://github.com/allamiro/grafana-network-weathermap-ng/issues/462), [PR #464](https://github.com/allamiro/grafana-network-weathermap-ng/pull/464)). The catalog README and the bug form listed Graphite, but nothing had run the panel against it. The test stack now runs Graphite, fed the same series as every other backend, with a "WAN Demo — Utilization (Graphite)" dashboard; all 40 series the map binds to resolve. The Data Sources guide has a Graphite section (data source settings, a tagged-series query, `aliasByNode`/`alias` for dotted paths, the whitespace limit and carbon's create rate) with a screenshot. The Zabbix note now says data alignment works either way since 1.5.15, the testing README lists every data-source dashboard, and the bug form says each named source has a demo dashboard.

## [1.6.27](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.27) (2026-12-08)

A security and dependency release. The plugin's behaviour is unchanged: the bundle still contains only `uuid` and `lodash.merge` from npm, at the same versions as 1.6.26.

### Security

* **Every open advisory is cleared** ([PR #457](https://github.com/allamiro/grafana-network-weathermap-ng/pull/457)). `npm audit` reports 0 vulnerabilities, and the 17 Dependabot alerts it covered (1 critical, 10 high, 5 moderate, 1 low) are closed. None of these packages is in the plugin bundle: `dompurify` and `i18next` come from Grafana's own `@grafana/data` and `@grafana/ui` at runtime, and the rest are build and test tools. Most patched releases sit outside the ranges their parents ask for, so they're applied as overrides; eslint's and glob's ranges already allowed the patched `minimatch` and only needed the lockfile to move:
  * `websocket-driver` 0.8.3 (the development live-reload server): [GHSA-v36f-rjg3-3v46](https://github.com/advisories/GHSA-v36f-rjg3-3v46) (critical) and seven high advisories.
  * `ws` 8.23.1 (jsdom, tests only): [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).
  * `dompurify` 3.5.1: [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j), [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q).
  * `i18next` 26.7.2: [GHSA-6jcc-5g8w-32mx](https://github.com/advisories/GHSA-6jcc-5g8w-32mx).
  * `minimatch` 11.0.10 or later (lint and test tooling): [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), [GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75), [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w).

### Dependencies

* **TypeScript 5.9 to 6.0** ([PR #459](https://github.com/allamiro/grafana-network-weathermap-ng/pull/459)): development only. TypeScript 6 no longer loads every `@types` package by default and deprecates `baseUrl`, which the scaffolded `.config/tsconfig.json` sets. The root `tsconfig.json` now names the `node` and `jest` types and sets `ignoreDeprecations: "6.0"`. TypeScript 7 is held back until typescript-eslint supports it.
* **@grafana/tsconfig 1.2.0-rc1 to 2.2.0** ([PR #457](https://github.com/allamiro/grafana-network-weathermap-ng/pull/457)): development only. The root `tsconfig.json` gives ts-node `moduleResolution: "node"`, which the webpack config needs to load.
* **Build and test tooling** ([PR #439](https://github.com/allamiro/grafana-network-weathermap-ng/pull/439), [PR #441](https://github.com/allamiro/grafana-network-weathermap-ng/pull/441), [PR #444](https://github.com/allamiro/grafana-network-weathermap-ng/pull/444), [PR #446](https://github.com/allamiro/grafana-network-weathermap-ng/pull/446), [PR #449](https://github.com/allamiro/grafana-network-weathermap-ng/pull/449), [PR #453](https://github.com/allamiro/grafana-network-weathermap-ng/pull/453), [PR #454](https://github.com/allamiro/grafana-network-weathermap-ng/pull/454), [PR #458](https://github.com/allamiro/grafana-network-weathermap-ng/pull/458) and others): Babel 8, jest-dom 8, copy-webpack-plugin 14, style-loader 4, glob 15, @stylistic/eslint-plugin 6, webpack 5.113, ESLint 10.16 and typescript-eslint 8.74, plus routine patch and minor updates. `@types/uuid` is removed because uuid ships its own types.
* **CI**: `grafana/plugin-actions/build-plugin` 2.0.3 ([PR #452](https://github.com/allamiro/grafana-network-weathermap-ng/pull/452)).

No dashboard migration or new setting is needed.

## [1.6.26](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.26) (2026-11-19)

### Dependencies

* **uuid 11 to 14** ([PR #432](https://github.com/allamiro/grafana-network-weathermap-ng/pull/432)): the only runtime change. The panel uses `v4()` for new node and link ids, which works the same; uuid 12 and later ship ES modules only, which the bundled plugin handles.
* **prettier 2 to 3** ([PR #429](https://github.com/allamiro/grafana-network-weathermap-ng/pull/429)): development only. The scaffolded `.config/.prettierrc.js` pins `trailingComma: 'es5'`, so formatting is unchanged.
* **@testing-library/react 14 to 16** ([PR #427](https://github.com/allamiro/grafana-network-weathermap-ng/pull/427)): development only. Version 16 moved `@testing-library/dom` to a peer dependency, so it is now a dev dependency (10.4.2).
* **ESLint 9 to 10** ([PR #431](https://github.com/allamiro/grafana-network-weathermap-ng/pull/431)): development only. `eslint-plugin-react` 7.37.5, its newest release, still calls `context.getFilename()`, which ESLint 10 removed. `eslint.config.mjs` wraps that one plugin with `@eslint/compat` `fixupPluginRules` until it supports ESLint 10. Lint results are unchanged and the React rules still report.

No dashboard migration or new setting is needed.

## [1.6.25](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.25) (2026-11-19)

### Added

* **VMware vendor icons** ([#434](https://github.com/allamiro/grafana-network-weathermap-ng/issues/434), [PR #435](https://github.com/allamiro/grafana-network-weathermap-ng/pull/435)): `vendors/vmware` is the VMware logo from Simple Icons (CC0) in the brand colour, and `vendors/vmware-server` is the Networking virtual server with a VMware corner badge, for vCenter and ESXi nodes. The VMware wordmark is grey and wide, so its badge has a light background and a larger logo than the other vendor badges to stay readable at node size. Both are in the node editor's Vendors list and the icon reference (1066 icons, 51 vendors).

No dashboard migration or new setting is needed.

## [1.6.24](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.24) (2026-11-13)

### Fixed

* **Export SVG no longer searches the whole Grafana page for the map** ([PR #422](https://github.com/allamiro/grafana-network-weathermap-ng/pull/422)): the editor's Export SVG button found the panel's map with `document.getElementById()`. That lookup could pick up another panel's map (a copied panel keeps the same map id) or an element of Grafana's own, and Grafana's plugin review doesn't allow plugins to query the global document. While in edit mode, the panel now hands the `<svg>` it renders to the export editor through a ref. The exported file is the same as before.

### Changed

* **Panel overlays use Grafana theme spacing and typography** ([PR #422](https://github.com/allamiro/grafana-network-weathermap-ng/pull/422)): the timeline bar, the animation and status legends, and the timestamp now take their padding, gaps, font sizes and swatch sizes from the Grafana theme instead of fixed pixel values. Each value maps to the theme token of the same size, so nothing should look different. The map's label font is unchanged.

No dashboard migration or new setting is needed.

### Tests

* The export takes the registered element even when a decoy with the old id is in the document, and never calls `getElementById`/`querySelector`. The panel registers its own `<svg>` only in edit mode and removes it on unmount. A source scan fails if any plugin file queries the global document again ([PR #422](https://github.com/allamiro/grafana-network-weathermap-ng/pull/422)).

## [1.6.23](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.23) (2026-11-10)

### Changed

* **Node dragging no longer uses react-draggable** ([PR #419](https://github.com/allamiro/grafana-network-weathermap-ng/pull/419)): Grafana's plugin validator flagged the library for React 19 because it assigns `propTypes` and `defaultProps`. Those are class components, where React 19 keeps `defaultProps` and silently ignores `propTypes`, so nothing was broken, but the warnings appeared on every submission. Dragging now uses a small local hook, and the library is gone from the bundle. Dragging works the same: primary mouse button or touch, Ctrl/⌘-drag still pans, text selection is blocked while dragging, touch drags don't scroll the page, and multi-node selection and grid snapping are unchanged. A touch drag follows only the finger that started it, so other fingers on the screen can't move the node or end the drag. The hook never calls `findDOMNode`, which React 19 removed.

No dashboard migration or new setting is needed.

### Tests

* 11 tests pin the drag hook's contract: per-move deltas, the native event for Ctrl/⌘, release with no movement, primary button only, disabled in view mode, text-selection restore, touch dragging without page scroll, multi-touch (only the starting finger drags; a second finger neither moves, ends nor restarts the drag), `touchcancel`, and cleanup when a node unmounts mid-drag ([PR #419](https://github.com/allamiro/grafana-network-weathermap-ng/pull/419)).

## [1.6.22](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.22) (2026-11-09)

A dependency and tooling release. There are no behaviour changes, no dashboard migration, and no new settings.

### Dependencies

* **Bundled in the plugin** ([PR #417](https://github.com/allamiro/grafana-network-weathermap-ng/pull/417)): Grafana SDK 11.6.16 (`@grafana/data`, `@grafana/runtime`, `@grafana/ui`), react-draggable 4.7.2 (node and waypoint dragging) and tslib 2.9.1. The minimum Grafana version (>= 11.0.0) is unchanged.
* **Build and test tooling** ([PR #416](https://github.com/allamiro/grafana-network-weathermap-ng/pull/416), [PR #417](https://github.com/allamiro/grafana-network-weathermap-ng/pull/417)): SWC 1.16, webpack 5.112, webpack-cli 7, css-loader 7, fork-ts-checker 9, Jest 30 (with jest-environment-jsdom 30), jest-dom 7, Playwright 1.65 and typescript-eslint 8.72. Newer SWC requires an absolute `baseUrl`, which the webpack config now passes.
* **ESLint 9** ([PR #417](https://github.com/allamiro/grafana-network-weathermap-ng/pull/417)): `@grafana/eslint-config` 10 only ships a flat config, so linting moves from ESLint 8 and `.eslintrc` to ESLint 9 with `eslint.config.mjs`, covering the same files. `eslint-plugin-react-hooks` 7 adds React Compiler rules; three of them flag existing panel patterns and warn for now.
* **Building from source now needs Node 22 (22.22.2 or later) or Node 24 (24.15 or later)** ([PR #417](https://github.com/allamiro/grafana-network-weathermap-ng/pull/417)): the new lint and build tooling requires it, and Node 20 is end-of-life. Node 25 and later aren't supported yet. This doesn't affect Grafana or the installed plugin.
* `npm audit` reports no vulnerabilities. Jest 30 brought back older `glob` and `minimatch` versions, which are lifted to the patched releases.

### CI

* **Dependency updates merge themselves once every check passes** ([PR #403](https://github.com/allamiro/grafana-network-weathermap-ng/pull/403), [PR #416](https://github.com/allamiro/grafana-network-weathermap-ng/pull/416)). Dependabot runs weekly for npm, GitHub Actions and the test exporter. Patch and minor updates, security fixes and development-tool majors auto-merge after Test, the Grafana API checks and E2E pass. Majors of shipped dependencies and GitHub Actions still wait for review. A weekly `npm audit` flags advisories Dependabot can't fix.
* The E2E workflow reports a single **E2E result** check on every pull request, so it can be required.
* GitHub Actions updated to their current majors: checkout, setup-node and setup-python 7, Pages 5, and Grafana's build-plugin 2.0.0 ([PR #417](https://github.com/allamiro/grafana-network-weathermap-ng/pull/417)).

## [1.6.21](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.21) (2026-11-09)

### Fixed

* **a saved link with a missing endpoint no longer crashes the panel or the link editor** ([#392](https://github.com/allamiro/grafana-network-weathermap-ng/issues/392), [PR #393](https://github.com/allamiro/grafana-network-weathermap-ng/pull/393)): hand-edited or partially provisioned dashboards can save links with no endpoints, only one, a `null` one, or a missing or out-of-range anchor side. The panel threw a `TypeError` while drawing them, and the link editor threw on render, so the dashboard couldn't even be repaired from the UI. Such links are now skipped when drawing and sizing nodes, and when an undrawable link came first it no longer shifts the position of every other bundled link. In the editor, picking an endpoint repairs the link. Nothing is removed from the saved options, so the next edit can't silently drop these links.
* **removing a node no longer leaves the remaining links spaced for links that are gone** ([#390](https://github.com/allamiro/grafana-network-weathermap-ng/issues/390), [PR #391](https://github.com/allamiro/grafana-network-weathermap-ng/pull/391)): **Remove Node** deleted the node's links but kept counting them on the anchors of the nodes at their other ends, and links are spread across an anchor by that count. Removing a node now frees those anchor slots, never going below zero, and maps with missing anchors or partial links can still be edited.

No dashboard migration or new setting is needed.

### Security

* **DOMPurify 3.4.17** ([PR #394](https://github.com/allamiro/grafana-network-weathermap-ng/pull/394)): fixes `IN_PLACE` sanitization edge cases and hardens several smaller ones.
* **serialize-javascript 7.1.4** (GHSA-m5mm-p8h7-m29v), **glob 14.0.4** (GHSA-3g3m-2fjr-6pw4) and **minimatch 11.0.5** (GHSA-g3hv-75wg-m249) ([PR #398](https://github.com/allamiro/grafana-network-weathermap-ng/pull/398)): all development-only build and lint tooling, pinned because the plugin catalog review reads the lockfile. Building from source now needs Node 20, or 22 – 24: glob 14 and minimatch 11 don't support Node 21.
* **deepmerge replaced with a patched local 4.3.2** (GHSA-gcqx-w48m-w2h4 / CVE-2026-93753, [PR #401](https://github.com/allamiro/grafana-network-weathermap-ng/pull/401)): releases 4.2.0 through 4.3.1, the latest, let a `__proto__` key give the merged object an attacker-chosen prototype, and there is no fixed release on npm. Jest and the webpack type checker still need the package, so the lockfile now points at `vendor/deepmerge`: the 4.3.1 sources with `mergeObject` skipping the `__proto__` key in both copy loops, as the upstream fix proposals do. It is development-only and never shipped in the plugin. `npm audit` reports no vulnerabilities.

### Release assets

* Releases now include a **SHA-256 checksum** (`.zip.sha256`) alongside the SHA1 ([PR #388](https://github.com/allamiro/grafana-network-weathermap-ng/pull/388)). Verify a download from the folder that holds both files with `sha256sum -c tamirsuliman-weathermap-panel-1.6.21.zip.sha256` (on macOS: `shasum -a 256 -c tamirsuliman-weathermap-panel-1.6.21.zip.sha256`).

### Tests and CI

* Regression tests for past fixes that no test caught when the fix was undone ([PR #385](https://github.com/allamiro/grafana-network-weathermap-ng/pull/385), [PR #389](https://github.com/allamiro/grafana-network-weathermap-ng/pull/389)), browser tests for tooltips on Grafana latest ([PR #386](https://github.com/allamiro/grafana-network-weathermap-ng/pull/386)), and a type check against each supported Grafana SDK version ([PR #387](https://github.com/allamiro/grafana-network-weathermap-ng/pull/387)).
* The weekly E2E run works again after GitHub moved `ubuntu-latest` to Ubuntu 26.04, where the Playwright version in use can't install Chromium ([PR #398](https://github.com/allamiro/grafana-network-weathermap-ng/pull/398)).
* The waypoint save-and-reload browser test no longer flakes when Grafana saves slowly ([PR #400](https://github.com/allamiro/grafana-network-weathermap-ng/pull/400)).

## [1.6.20](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.20) (2026-10-18)

### Fixed

* **hovering a link no longer corrupts series names, node status or link values** ([#375](https://github.com/allamiro/grafana-network-weathermap-ng/issues/375), [#377](https://github.com/allamiro/grafana-network-weathermap-ng/issues/377), [PR #376](https://github.com/allamiro/grafana-network-weathermap-ng/pull/376)): with two or more datasources, or more than one named query, the link tooltip graph disappeared on the second hover. The field copies handed to Grafana's `<TimeSeries>` still shared `field.state` with the panel's data, and Grafana recomputed the cached display name against only the tooltip's frames, dropping the frame-name prefix (`Traffic value router-a` became `value router-a`). Until the next data refresh, every lookup by name then missed: the tooltip graph, node status (an up node drawn in the down colour), link values (`n/a`), tooltip extra metrics, and the editor's query dropdowns, which could save a binding that stopped resolving. The copies now drop `state`, so nothing a hover renders reaches `data.series`. Thanks to [@alifankebima](https://github.com/alifankebima) for the report and fix.
* **values with no unit suffix no longer show `undefined`** ([#380](https://github.com/allamiro/grafana-network-weathermap-ng/issues/380), [PR #381](https://github.com/allamiro/grafana-network-weathermap-ng/pull/381), [PR #382](https://github.com/allamiro/grafana-network-weathermap-ng/pull/382)): node tooltip metrics (whose default unit is `none`), link tooltip extra metrics, link value and bandwidth labels, and the link tooltip graph's y axis printed `5 undefined` for unit-less values, and currency units lost their symbol. Every formatted value now goes through one helper that joins prefix, value and suffix. Units with a suffix keep their exact output, e.g. `5  b/s`.
* **tooltip extra metrics with no finite sample show `n/a`, not `0`** ([#373](https://github.com/allamiro/grafana-network-weathermap-ng/issues/373), [PR #374](https://github.com/allamiro/grafana-network-weathermap-ng/pull/374)): a series whose points were all `null`, `NaN` or infinite was drawn as a real `0` reading (e.g. `0 dbm`), live and while scrubbing the timeline. A genuine `0` or negative reading is still shown ([#370](https://github.com/allamiro/grafana-network-weathermap-ng/issues/370)). Throughput, bandwidth and link status keep their `0` fallback.

### Tests

* **hover regression coverage** ([PR #378](https://github.com/allamiro/grafana-network-weathermap-ng/pull/378)): panel-level tests hover links and nodes with Grafana's real `<TimeSeries>` and check the graph, node status, link values, extra metrics and editor query options after each hover. A further invariant hovers every link and node across four data shapes and asserts `data.series` is unchanged afterwards, so any future write into the shared frames (cached names, field config, display processors or values) fails CI.

### Chores

* CI no longer fails fork pull requests on the Grafana API compatibility comment step, which a fork's token cannot post ([PR #379](https://github.com/allamiro/grafana-network-weathermap-ng/pull/379)), and eslint skips the vendored `braces` sources.

## [1.6.19](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.19) (2026-10-06)

### Fixed

* **tooltip extra metrics keep every finite value** ([#370](https://github.com/allamiro/grafana-network-weathermap-ng/issues/370)): a signed reading such as RSSI in dBm, optical Tx/Rx power, or a calculated delta was drawn as `0` because extra metrics shared the throughput value map, which floors every sample at 0. Link and node extra metrics now keep the sample when it is a finite number, including negatives, zero, and values that cross zero. `null`, `undefined`, `NaN`, `Infinity`, and `-Infinity` are still skipped. Throughput, bandwidth, and link status still floor negatives at 0. This is the first published release that contains the fix; 1.6.17 and 1.6.18 were tagged but never became GitHub releases.

### Security

* **braces replaced with a depth-limited local 3.0.4** (GHSA-vfj7-8cjw-p6xm / CVE-2026-93687): nested brace expansion recurses until the process stack overflows, and every published release through 3.0.3 is inside the advisory. There is no 3.0.4 on npm. `micromatch` and `chokidar` still need the package, so the lockfile now points at `vendor/braces`, which is the 3.0.3 sources plus a hard stop at 100 levels of nesting in parse, expand, and compile. The advisory's last affected version is 3.0.3, which is what failed plugin validation on the 1.6.17 and 1.6.18 tags.
* **fast-uri pinned to 3.1.8**: the previous `^3.1.7` pin is inside a new moderate advisory for inconsistent host case normalization via percent-encoded octets. 3.1.8 is the first 3.x release outside that range. It stays on the 3.x line `ajv` asks for.

The lockfile pins from the unpublished 1.6.17 and 1.6.18 tags are in this release as well: DOMPurify 3.4.16, moment 2.31.0, source-map-js 1.2.2, brace-expansion 5.0.12, postcss-selector-parser 7.1.6, and the removal of sprintf-js via a js-yaml 4.3.2 override. `npm audit` reports no vulnerabilities.

## [1.6.18](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.18) (2026-10-06)

### Security

* **source-map-js pinned to 1.2.2** (GHSA-68fv-2mgg-jv7q): indexed source-map section offsets could block the event loop. Fixed in 1.2.2. It arrives through `postcss`, a direct dependency, and through `sass`.
* **brace-expansion pinned to 5.0.12** (GHSA-q2hr-2g5m-vwhr, plus the earlier high recursion advisories CVE-2026-102276 and CVE-2026-102278): the `{a},b}` rewrite was quadratic. 5.0.9, the previous pin, is inside the vulnerable range. The CJS callable-default shim moves with it, so minimatch 3 and 9 keep working.
* **postcss-selector-parser pinned to 7.1.6** (GHSA-rj75-hqrm-r3gf): flat selector parsing was quadratic. Every 6.x release is inside the advisory, and 7.1.6 is the first patched version. It is a dev dependency of `css-loader`.
* **sprintf-js removed from the lockfile** (GHSA-hp3w-g68c-fv3c): every published release through 1.1.3 is affected, and 1.1.3 is still the latest, so there is no version to upgrade to. The only copy was dev-only, through Jest → `@istanbuljs/load-nyc-config` → `js-yaml` 3 → `argparse` 1. That loader calls `js-yaml.load()`, which exists on js-yaml 4, so the `js-yaml@3` pin is replaced by a single `js-yaml` 4.3.2 override. `sprintf-js` is no longer in the tree.

## [1.6.17](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.17) (2026-10-06)

### Fixed

* **tooltip extra metrics keep negative values** ([#370](https://github.com/allamiro/grafana-network-weathermap-ng/issues/370)): a signed reading such as RSSI in dBm was drawn as `0` because extra metrics shared the throughput value map, which floors every sample at 0. Link and node extra metrics now keep the signed value, including while the timeline is scrubbed. Throughput, bandwidth, and link status still floor negatives at 0, so a counter dip does not paint a negative rate on the link.

### Security

* **DOMPurify raised to 3.4.16** (GHSA-p98j-92pf-mc4p): the `IN_PLACE` node-removing hook advisory that 3.4.13 through 3.4.15 are still inside. The override now requires `^3.4.16`. It reaches the tree through `@grafana/data`, which Grafana supplies at runtime, and is pinned because catalog review reads the lockfile.
* **moment pinned to 2.31.0** (GHSA-4p3w-j4w9-5jqw / CVE-2026-17495): path traversal via a crafted non-string locale name, fixed in 2.31.0. The copy in the lockfile was 2.30.1, pulled in by `@grafana/data`. The override replaces that copy without moving the Grafana packages off the 11.x line the panel builds against.

## [1.6.16](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.16) (2026-09-16)

### Fixed

* **smoother link and node hover tooltips** ([#365](https://github.com/allamiro/grafana-network-weathermap-ng/issues/365), [PR #366](https://github.com/allamiro/grafana-network-weathermap-ng/pull/366)): moving the pointer within a link no longer rebuilds its history chart on every mouse event. The existing chart and direction legend now live in a memoized component, while tooltip positions and edge flipping use inline styles instead of generating a CSS rule for every cursor location. The regression scenario goes from 21 chart renders to one for an initial hover followed by 20 pointer moves. Incoming data, time-range changes, query bindings, units, bandwidth scaling, colors, and custom direction labels still update the chart. Wide-frame support and the numeric-time/no-time safeguards from 1.6.15 are preserved. No dashboard migration or new setting is required.

### Documentation

* Added hover-tooltip guidance to the interactions guide, including link history graphs, node metric tooltips, and the existing display settings.


## [1.6.15](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.15) (2026-09-15)

### Fixed

* **hovering a link no longer crashes the panel when the time column is a plain number field** ([#364](https://github.com/allamiro/grafana-network-weathermap-ng/issues/364)): Grafana's `<TimeSeries>` locates its x axis by looking for a field of type `time` and dereferences the match unconditionally, so a tooltip frame without one took the whole panel down with `TypeError: Cannot read properties of undefined (reading 'name')` the moment a link was hovered. Datasources that build frames from tables — Infinity's JSONata and UQL parsers among them — return epoch-ms timestamps as plain `number` fields, and the tooltip graph passed them straight through. The slim tooltip frame now retypes the epoch-ms fallback field to `time` before handing it to Grafana — dropping the number-built display processor it inherited, so the graph readout shows a date rather than an SI-abbreviated epoch — and when a frame has no usable time axis at all (or the only numeric field is the value itself) the text tooltip still opens and simply skips the graph instead of crashing. The map itself was never affected — throughput colors, labels and animations read the number-typed column fine — which is why the break only surfaced on hover

## [1.6.14](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.14) (2026-09-14)

### Security

* **a new high `js-yaml` advisory cleared on both lines**: GHSA-2883-xcg3-v3hh / CVE-2026-84375 — `maxTotalMergeKeys` does not limit CPU use for empty merge sources, so the cap meant to bound merge-key expansion can be sidestepped and a crafted document burns CPU unbounded. It was published on 2026-09-08, two days *after* 1.6.13 shipped, which is why the 3.15.1 / 4.3.1 pins that release carried do not cover it. Fixed in 3.15.2 and 4.3.2, and the `js-yaml@3` / `js-yaml@4` overrides now name those exactly. Both copies are development-only: the 3.x line arrives through `jest` (`@istanbuljs/load-nyc-config`) and the 4.x through `eslint` (`@eslint/eslintrc`), so neither is reachable from a running panel — they are pinned because the marketplace review reads the lockfile, which is what blocked the 1.6.5 submission
* `npm audit` reports **0 vulnerabilities of any severity**, holding the clean state 1.6.13 reached

### Notes

* no panel behaviour changes — 1.6.14 is 1.6.13 with the new advisory patched
* the exporter's Go module was re-checked rather than assumed: every current stdlib advisory (through GO-2026-6218) is fixed in 1.25.13 / 1.26.6, which is what `go.mod` already pins, and every dependency is at or above its fixed version — `logrus` 1.8.3 (GO-2025-4188), `golang.org/x/sys` 0.44.0 (GO-2026-5024), `client_golang` 1.23.2 (GO-2022-0322) and `protobuf` 1.36.8 (GO-2024-2611). The toolchain is deliberately left at 1.26.6 rather than chased to 1.26.8: it clears every known advisory, and raising the `go` directive is what hard-failed the validator's `GOTOOLCHAIN=local` scan in #298

## [1.6.13](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.13) (2026-09-06)

### Security

* **four high `fast-uri` advisories cleared**: GHSA host-confusion via percent-encoded scheme normalization and via skipped IDN canonicalization, plus SSRF via malformed IPv6 normalization and via repeated hostname percent-decoding, all fixed in 3.1.6. The dependency arrives through `copy-webpack-plugin` → `schema-utils` → `ajv`, and the reason it sat on the vulnerable 3.1.5 was our own `overrides` entry pinning `^3.1.5` — `ajv` itself asks for `^3.0.1` and would have taken the fix on its own. The override is now `^3.1.7`
* **two high `browserslist` advisories cleared**: unbounded memory growth from missing cache eviction, and an uncaught crash / prototype write via an untrusted `browserslist-stats.json`. Both fixed in 4.28.7; overridden to `^4.28.9`. It reaches the tree twice, through `webpack` and through `@babel/core`
* **two moderate `qs` advisories cleared**: array-limit bypass via bracket-key comma parsing, and denial of service via attacker-controlled `isBuffer`. Fixed in 6.16.0, overridden to `^6.16.0`, reached through `webpack-livereload-plugin` → `tiny-lr`
* **the two moderate `react-router` advisories are now resolved too** — open redirect via backslash in `<Link>`/`useNavigate` (the CVE-2025-68470 bypass) and arbitrary constructor injection via `deserializeErrors()`. The 1.6.10 notes said these could not be fixed without a breaking `@grafana/ui` change; that turned out to be avoidable. The vulnerable copy is the one nested under `react-router-dom-v5-compat`, so the override is scoped to that package alone (`react-router-dom-v5-compat` → `react-router: ^7.18.0`) and leaves `react-router-dom@5`'s own `react-router@5.3.4` untouched. Verified rather than assumed: the shim still loads and exports all 75 names under 7.18.3, and `@grafana/ui` imports exactly one of them (`Link`), which is present

None of these packages ship in the plugin. The bundle externalizes `react`, `react-router`, `react-router-dom` and every `@grafana/*` package, and `grep` finds no trace of `react-router`, `fast-uri`, `browserslist` or `qs` in `dist/module.js`; the first three are build-time only. They are pinned because the marketplace review reads the lockfile — dev-only findings of exactly this kind blocked the 1.6.5 submission.

`npm audit` now reports **0 vulnerabilities of any severity**, down from 4 high and 4 moderate.

## [1.6.12](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.12) (2026-08-17)

### Fixed

* **link animations can no longer collide with another plugin's**: the flow and blink animations were emitted as raw `<style>` tags declaring `@keyframes link-flow-forward` and `@keyframes link-blink`. Animation names are global to the page, not scoped to the element that uses them, so any other panel on the same dashboard declaring an animation by either of those names would silently redefine ours — or have ours redefine theirs — with the winner decided by mount order. Both are now built with Emotion's `keyframes()` helper, which hashes the rule body into a unique `animation-<hash>` name, so a collision is impossible regardless of what else is on the dashboard. The animations themselves are unchanged
* **the export anchor is rendered by React instead of being spliced into the document**: SVG and JSON export created an `<a>`, appended it to `document.body`, clicked it and removed it. That mutates the document outside the component's own subtree, and an unmount or a throw between the append and the remove would leave the node stranded in the DOM. The anchor is now part of the form's JSX and is driven through a `useRef`, so React owns its lifetime and it disappears with the component

### Chores

* **panel styling uses Grafana's theme tokens instead of literal values**: the data-notice banner, both hover tooltips, the animation and status legends, and the colour scale carried hard-coded pixel sizes, `z-index: 9999` / `10000`, and in one case a literal `rgba(204, 204, 220, 0.25)` border that could not follow a light/dark switch at all. These now read from `theme.spacing()`, `theme.shape.radius.default`, `theme.typography.bodySmall.fontSize`, `theme.zIndex` and `theme.colors`. The notice maps to `theme.zIndex.tooltip` and the hover tooltips to `theme.zIndex.portal`, preserving the stacking order the old 9999/10000 pair produced. Two `z-index: 2` values are deliberately left as-is: they stack an element directly above the map SVG rather than acting as an overlay layer, and no theme token expresses that. One visual nuance worth noting — `theme.shape.radius.default` is 2px where the literals were 4px, so those corners are slightly less rounded, which is the point of deferring to the theme

## [1.6.11](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.11) (2026-08-17)

### Chores

* **the release pipeline now produces a build-provenance attestation the catalog recognizes** ([#305](https://github.com/allamiro/grafana-network-weathermap-ng/pull/305)): the 1.6.10 submission came back with `no-provenance-attestation` — "this plugin was built without build verification" — even though the workflow already ran `actions/attest-build-provenance`. The validator checks for an attestation in the specific shape Grafana's own tooling emits, so a hand-rolled step does not count no matter how correct the SLSA statement is. Building through `grafana/plugin-actions/build-plugin` produces it in the expected form. Tests, the `verify-dist.js` packaging check and the community-signature assertion all still gate the release — `build-plugin` runs none of them itself, so they now sit in a `test` job the release job depends on, and the packaged zip is still rejected if it carries no community `MANIFEST.txt`. Two consequences worth knowing: the checksum published alongside the zip is now **SHA1** rather than MD5, and the GitHub release is created as a **draft** to be published after review
* **exporter Go toolchain raised to 1.26.6** ([#298](https://github.com/allamiro/grafana-network-weathermap-ng/issues/298)): the catalog's `govulncheck` source scan reported three reachable stdlib advisories — GO-2026-5972 / CVE-2026-33818 (`encoding/asn1` recursion depth), GO-2026-6089 / CVE-2026-56853 (`net/http` not applying `ReadHeaderTimeout` to the unencrypted HTTP/2 check) and GO-2026-6090 / CVE-2026-56862 (`crypto/tls` post-handshake message limits), all fixed in 1.25.13 and 1.26.6. The `go` directive moves only to **1.25.13**, the patched release on the line it was already on, rather than to 1.26.6: the validator's runner uses `GOTOOLCHAIN=local`, and a directive above its own version turns the scan from a warning into a hard failure, which is exactly what happened when this was last set to 1.26.5. The `toolchain` directive carries the 1.26.6 recommendation. None of this reaches a Grafana instance — the module is the simulated-WAN Prometheus exporter behind the demo dashboards and is not part of the panel

## [1.6.10](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.10) (2026-08-17)

### Security

* **three high-severity advisories cleared from the lockfile.** None of the three reach a Grafana instance — `nanoid` arrives through `postcss`, and both `js-yaml` lines through `eslint` and `jest`, so all of them are build- and test-time tooling that the webpack bundle never includes; the shipped `module.js` contains no code from any of them. They are pinned anyway because the marketplace review reads the lockfile, and the equivalent dev-only findings in **brace-expansion** and **fast-uri** are what blocked the 1.6.5 submission. Pinned: **nanoid** 3.3.18 (GHSA-2v37-7h3g-55p8 / CVE-2026-67213 — custom generators can loop indefinitely when `size` is zero), and **js-yaml** 3.15.1 and 4.3.1 (GHSA-5p4m-2wfm-xmqj — quadratic CPU consumption resolving `!!omap`, where the CVE-2026-59870 fix was never backported to either line). `npm audit` now reports **0 high and 0 critical** findings
* **dompurify** raised to 3.4.13 (GHSA-55q2-fjhq-7xh7 — an `IN_PLACE` hook removal leaves a detached subtree executable, causing XSS). It reaches the plugin only as a transitive dependency of `@grafana/data`, which Grafana supplies at runtime rather than bundling, so this pin hardens the dependency graph the reviewer inspects rather than the panel itself ([#354](https://github.com/allamiro/grafana-network-weathermap-ng/pull/354))
* four moderate advisories remain, all in `react-router` by way of `@grafana/ui`. They are externalized at runtime for the same reason as `dompurify` and cannot be resolved without a breaking `@grafana/ui` upgrade, so they are carried forward unchanged

### Notes

* no panel behaviour changes in this release — 1.6.10 is 1.6.9 with a clean lockfile. Maps, dashboards and saved options are untouched

## [1.6.9](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.9) (2026-08-06)

### Features

* **links can be drawn as polylines** ([#332](https://github.com/allamiro/grafana-network-weathermap-ng/issues/332)): a link was always a straight line, so on a dense map the only way to stop links crossing each other was to move the devices. Each link now takes an optional list of **waypoints** and bends through them as ONE logical link — not split into segments the way a VIA is — keeping its own A/Z queries, bandwidths, port labels and tooltip. Everything follows the drawn path by arc length: both directional halves, the arrowheads (which rotate with the segment they sit on), value labels, the arrow meeting point, port labels, and traffic-animation dots, which travel around the bends. Add a bend by **right-clicking a link** in edit mode, then drag its handle; **Corner Radius** rounds each bend into a smooth curve. An empty waypoint list is exactly the old straight link, so existing maps are untouched and no migration is needed ([#334](https://github.com/allamiro/grafana-network-weathermap-ng/pull/334))
* **Link Offset now works on bent links** ([#336](https://github.com/allamiro/grafana-network-weathermap-ng/issues/336)): parallel-link spreading used to be ignored the moment a link had waypoints, so a bundle sharing a route could not be separated. The whole polyline is now translated along its A→Z axis. That choice is deliberate rather than convenient — offsetting each segment instead would fold the path in on itself wherever the offset exceeds the corner radius (an 18 px radius with an 18 px offset self-intersects, with no safe side to pick), and would stretch the path so arrows, labels and animation drift apart across a bundle. A translation cannot self-intersect and preserves length exactly, so every member of a bundle stays in step. Waypoints are stored unshifted, so changing the offset never rewrites saved coordinates ([#338](https://github.com/allamiro/grafana-network-weathermap-ng/pull/338))
* **gradient link colouring follows the drawn path** ([#336](https://github.com/allamiro/grafana-network-weathermap-ng/issues/336)): gradients shaded along the straight A→Z axis, so on a bent link the colour ramp did not match the line you see — a route bowing off its axis squashed most of its range into the ends. Colours are now placed by distance *along the path*. One exception, by nature rather than oversight: a segment running perpendicular to the A→Z axis has no room on the gradient axis and renders a single flat colour there

### Fixed

* **double-clicking a link to add a VIA now works where the value label sits** ([#336](https://github.com/allamiro/grafana-network-weathermap-ng/issues/336)): value labels are drawn on top of the link and swallow its pointer events, so a double-click aimed at the middle of a link — the spot most people go for — landed on the label and did nothing at all, while right-click on the same pixel worked. Both gestures now behave identically anywhere on a link

### Documentation

* the Links guide gains a step-by-step for bending a link, with screenshots of the editor and the canvas drag handles, guidance on spacing bends relative to the corner radius, and a worked example of a parallel bundle routed around an obstruction

### Testing

* a Playwright suite covering the canvas gestures runs in CI against Grafana 11.0.0 and latest: right-click creation, cursor-locked dragging (including at the panel's bottom edge, while zoomed, and released outside the panel), removal, Link Offset translating the path rigidly, a no-creep drag round-trip, and waypoint persistence across a dashboard save and reload
* two demo dashboards — `WAN Demo — Polyline Links` and `WAN Demo — Polyline Links + Link Offset`

## [1.6.8](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.8) (2026-08-05)

### Features

* **background images can be embedded in the dashboard** ([#344](https://github.com/allamiro/grafana-network-weathermap-ng/issues/344)): the background image was a URL and nothing else, so every dashboard depended on an external host staying reachable at the same address — and when it moved, the map lost the floor plan or rack elevation the nodes are positioned against, with nothing on screen explaining why. An **Upload Image** control now embeds the file directly in the dashboard, which travels with exports and needs no image hosting at all. It reuses the existing source field, so nothing about linking by URL changes and no saved map is touched. PNG, JPEG, GIF, WebP and SVG are accepted; uploads warn past 1 MB and are refused past 4 MB, because an embedded image lives in the dashboard JSON that Grafana re-serializes on every save. SVG is worth preferring — the demo rack elevation embeds in 53 KB ([#345](https://github.com/allamiro/grafana-network-weathermap-ng/pull/345))

### Fixed

* **grid guides no longer appear on saved dashboards** ([#347](https://github.com/allamiro/grafana-network-weathermap-ng/issues/347)): with **Grid Guides** enabled the grid was painted in view mode as well as edit mode, so every viewer got graph paper behind the map. The guides show what node dragging snaps to and a viewer cannot drag anything, so they are now drawn only while the panel editor is open. Snapping and the saved setting are unchanged ([#348](https://github.com/allamiro/grafana-network-weathermap-ng/pull/348))
* **a malformed node position no longer breaks the panel** ([#339](https://github.com/allamiro/grafana-network-weathermap-ng/issues/339)): a `position` that was missing or `null` in hand-edited, copy-pasted or truncated dashboard JSON threw and took down the *entire* panel, not just the offending node; non-finite, short, empty or non-array values instead seeded `NaN` through every derived coordinate, leaving the map blank or half-drawn with no error at all. Positions are now coerced at the render boundary — a node whose position cannot be read draws at the origin, visible and fixable — and the saved value is never rewritten ([#340](https://github.com/allamiro/grafana-network-weathermap-ng/pull/340))
* **a background image that fails to load now says so** ([#344](https://github.com/allamiro/grafana-network-weathermap-ng/issues/344)): a 404, a refused connection or a source rejected by the URL sanitizer previously rendered as nothing, leaving nodes on an empty canvas with no indication the art was missing. While **editing**, the panel now names the cause. Edit mode only, so a wall display is never interrupted by a transient failure

### Security

* no new advisories in this release. The two high-severity findings that blocked the marketplace submission remain patched — **brace-expansion** 5.0.9 (GHSA-rgw5-rvv9-x895 / CVE-2026-69152) and **fast-uri** 3.1.5 (GHSA-7p8r-x3mc-p8w7 / CVE-2026-18446), both verified clean against OSV at release time. `npm audit` reports 0 high/critical findings

### Documentation

* **screenshots can be enlarged on the documentation site** ([#341](https://github.com/allamiro/grafana-network-weathermap-ng/issues/341)): clicking a screenshot opens it full width, and clicking again zooms to 1:1 with drag-to-pan — the map and link-editor captures carry per-link labels and small form fields that are unreadable at body-text width. The page keeps its exact scroll position, so enlarging an image never costs the reader their place. The light colour scheme was dropped at the same time, since every screenshot here is a dark Grafana capture ([#342](https://github.com/allamiro/grafana-network-weathermap-ng/pull/342))
* **dragging nodes is documented as an edit-mode gesture** ([#346](https://github.com/allamiro/grafana-network-weathermap-ng/pull/346)): the gesture table listed "Move a node — click-drag the node" with no mode column, reading as something possible on any dashboard. It is not: a saved dashboard is deliberately inert. Adds a step-by-step with screenshots of the panel menu and the editor canvas, a Mode column on every gesture, and a `WAN Demo — Drag & Arrange` playground dashboard to practise on
* **turning the grid on and off is documented with screenshots** ([#347](https://github.com/allamiro/grafana-network-weathermap-ng/issues/347)): where the Grid Options live, and which toggle to use — **Grid Guides** removes the lines and keeps snapping, **Enable Node Grid Snapping** removes both at once
* the background image section now covers linked versus embedded images as a trade-off, with the size thresholds and why SVG is worth preferring

### Testing

* **the demo exporter URL is configurable** ([#343](https://github.com/allamiro/grafana-network-weathermap-ng/pull/343)): five demo dashboards hardcoded `http://localhost:8080` for their background art, and 8080 is commonly occupied — when it is, the art silently never loads and those maps look broken for a reason nothing on screen explains. `WM_EXPORTER_URL` now overrides it, defaulting to the same address so committed dashboards are unchanged

## [1.6.7](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.7) (2026-08-02)

### Security

* patched two newly-disclosed high-severity advisories flagged by the Grafana plugin validator's osv-scanner (both dev/build-only, not shipped in the plugin). **brace-expansion** 5.0.8 → 5.0.9 (GHSA-rgw5-rvv9-x895 / CVE-2026-69152; still pinned tree-wide and kept callable in CommonJS via the existing `patch-package` shim so the older `minimatch` build/test consumers work). **fast-uri** pinned to 3.1.5 (GHSA-7p8r-x3mc-p8w7 / CVE-2026-18446). `npm audit` reports 0 high/critical findings; no shipped or runtime code change

### Fixed

* **automatic query re-binding for dashboards imported from the original `knightss27-weathermap-panel`** ([#331](https://github.com/allamiro/grafana-network-weathermap-ng/issues/331)): imported maps kept their nodes and links but every link's A/Z side, bandwidth, and status query dropdowns appeared empty — the bindings were still in the JSON, stored under display names the original plugin computed differently. The panel now recognizes those legacy names and rewrites them to the current ones automatically on first data load, so old-plugin dashboards bind their queries out of the box. The rewrite is deliberately conservative: it only touches names that currently resolve to nothing, only on an unambiguous match, and only from a complete data snapshot — working bindings, template-variable queries, and ambiguous cases are never altered ([#333](https://github.com/allamiro/grafana-network-weathermap-ng/pull/333))
* the FAQ now documents the old-plugin import path accurately (JSON `"type"` edit vs. the UI panel-type picker, which resets options)

## [1.6.6](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.6) (2026-07-26)

### Features

* **unit-aware Absolute Value scale labels** ([#327](https://github.com/allamiro/grafana-network-weathermap-ng/issues/327)): Absolute Value mode gains an optional **Scale Unit** setting (a Grafana unit picker shown only in that mode, e.g. *bits/sec (SI)*). When set, the scale legend labels are formatted through Grafana's `getValueFormat` — the same automatic Kb/s / Mb/s / Gb/s prefixing the link labels already use — so `500000000 – 750000000` renders as `500 Mb/s – 750 Mb/s`, a standby link reads `70 Kb/s`, and a busy one `1.8 Gb/s`. Unset keeps raw numbers, so existing maps are unchanged; ignored in Percentage mode ([#328](https://github.com/allamiro/grafana-network-weathermap-ng/pull/328))

### Security

* patched the high-severity advisories flagged by the Grafana plugin validator's osv-scanner (both dev/build-only, not shipped in the plugin). **postcss** 8.5.15 → 8.5.23 (GHSA-r28c-9q8g-f849 — path traversal in previous-source-map auto-loading). **brace-expansion** pinned to 5.0.8 across the whole tree (GHSA-mh99-v99m-4gvg — DoS via unbounded expansion; OSV marks every version below 5.0.8 affected). Because 5.x drops the callable CommonJS export the older `minimatch` build/test consumers rely on, a small `patch-package` shim restores it — no shipped or runtime code change. `npm audit` reports 0 high/critical findings

### Dependencies

* **dompurify** 3.4.11 → 3.4.12 (Dependabot, low-severity alert; sanitizer hardening) ([#324](https://github.com/allamiro/grafana-network-weathermap-ng/pull/324))

## [1.6.5](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.5) (2026-07-21)

### Security

* patched the high-severity advisories that blocked the v1.6.4 marketplace submission ([#323](https://github.com/allamiro/grafana-network-weathermap-ng/issues/323)) — **fast-uri** 3.1.2 → 3.1.4 (CVE-2026-13676, host confusion via failed IDN canonicalization; flagged by the Grafana plugin validator's osv-scanner) and **immutable** 4.3.8 → 4.3.9 / 5.1.5 → 5.1.9 (CVE-2026-59879, CVE-2026-59880, DoS in `List`/`Map`/`Set`; the 5.x copy is pinned exactly by @grafana/ui, remapped with a version-scoped override). `npm audit` reports 0 high/critical findings; no code or runtime behavior change ([#322](https://github.com/allamiro/grafana-network-weathermap-ng/pull/322))

## [1.6.4](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.4) (2026-07-21)

### Features

* **port label positioning**: each link side gets two sliders to place its port label clear of node icons, arrows, or parallel links — **Port Label Offset %** (−50…50, slides along the link axis: positive toward the midpoint, negative toward the node) and **Port Label Distance** (−30…60 px, moves perpendicular to the link: positive further from the line, negative closer/across). Both default 0, so saved maps are unchanged ([#309](https://github.com/allamiro/grafana-network-weathermap-ng/issues/309))

### Fixed

* **duplicate port label on VIA links**: a port label set on a VIA-routed (waypointed) link rendered again at every intermediate bend, because the origin side data is copied onto each downstream segment for value/color propagation. Port labels now render only at their real node endpoint, never at a VIA connection node — value/color propagation is unchanged ([#317](https://github.com/allamiro/grafana-network-weathermap-ng/issues/317))

## [1.6.3](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.3) (2026-07-21)

### Security

* completed the **brace-expansion** advisory fix — pinned the remaining **1.x** line (1.1.15 → 1.1.16, CVE-2026-13149) that the 1.6.2 override missed; `npm audit` now reports **0 vulnerabilities**. Dev-only tooling, not shipped in the plugin; no code or runtime behavior change

## [1.6.2](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.2) (2026-07-21)

### Security

* cleared development-dependency advisories via `overrides` — **websocket-driver** 0.7.4 → 0.7.5 (Critical, GHSA-xv26-6w52-cph6), **brace-expansion** 2.1.1 → 2.1.2 and 5.0.6 → 5.0.7 (High, CVE-2026-13149), **protobufjs** 7.6.4 → 7.6.5 (Moderate). All are build/lint/test tooling — **not shipped in the plugin** — but pinned so the dependency scan stays clean; no code or runtime behavior change ([#314](https://github.com/allamiro/grafana-network-weathermap-ng/pull/314))

## [1.6.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.1) (2026-07-21)

### Features

* **view-mode zoom & pan** ([#306](https://github.com/allamiro/grafana-network-weathermap-ng/issues/306)): an opt-in panel setting (**Panel Options → Interaction & Labels → View Mode Zoom & Pan**) that lets dashboard viewers zoom with the mouse wheel and pan by dragging without opening the editor. The viewer's zoom/pan stays local to their browser (never written into the saved panel options) and double-click resets to the saved view. Off by default — existing panels keep the current behavior (Shift+wheel / Shift+drag in view mode) ([#307](https://github.com/allamiro/grafana-network-weathermap-ng/pull/307))

## [1.6.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.6.0) (2026-07-09)

### Features

* **metric-driven traffic animation** — links can animate small moving dots showing traffic **direction** and **intensity**, derived entirely from the A/Z values and bandwidths you already query (no new queries, no packet capture). Utilization drives dot **speed** (`20 + √u·100` px/s) and **density** (`1 + round(u·7)` dots); dots inherit the link's threshold color. Dots are native SVG `animateMotion` (compositor-only — no per-frame React re-render, no `requestAnimationFrame`). **Off by default.** Panel-level controls: master switch, respect OS reduced-motion (on), pause in edit mode (on), max animated links (100), and a built-in legend shown only while animation is active. Per-link **Traffic Animation** override (inherit / enabled / disabled). Timeline scrubbing pauses animation (live = animated). A **down** link (via its Status Query) replaces dots with static **✕** badges. New [Traffic Animation](https://allamiro.github.io/grafana-network-weathermap-ng/guide/animation/) guide, demo dashboard (*WAN Demo — Animated Traffic Flow*), and E2E coverage ([#264](https://github.com/allamiro/grafana-network-weathermap-ng/issues/264), [#273](https://github.com/allamiro/grafana-network-weathermap-ng/issues/273), PR [#291](https://github.com/allamiro/grafana-network-weathermap-ng/pull/291))

### Changed

* **down-link labels (only when animation is enabled)** — when traffic animation is active for a link, a down status now labels both sides **DOWN** instead of showing a stale throughput number (the hover tooltip still exposes the real series and its history). This is scoped to the animation feature: maps that never enable animation render down links exactly as before (dashed line + last value), so existing status-query dashboards upgrade with no visible change ([#273](https://github.com/allamiro/grafana-network-weathermap-ng/issues/273), PR [#291](https://github.com/allamiro/grafana-network-weathermap-ng/pull/291))

### Tooling

* **Grafana dashboard backup/restore utility** (`tools/grafana-backup.py`) — a dependency-free (Python stdlib only) safety net for **backing up your existing dashboards before installing this plugin or upgrading Grafana**. Exports every dashboard as JSON with its **queries and datasource references** preserved, plus all data sources and folders and a manifest; idempotent `restore` writes them back. Works with token, basic-auth, or open/anonymous Grafana, and handles dashboards across mixed data sources (Prometheus/InfluxDB/Elasticsearch/Zabbix) ([#293](https://github.com/allamiro/grafana-network-weathermap-ng/issues/293), PR [#292](https://github.com/allamiro/grafana-network-weathermap-ng/pull/292))

### Chores (not part of the plugin archive)

* **plugin-catalog validation** — the demo exporter's Go directive is pinned to `go 1.25.12` (patched `crypto/tls` line for GO-2026-5856) so the Grafana plugin validator's Go 1.26.4 / `GOTOOLCHAIN=local` scanner can load and scan the module; the Docker build uses `golang:1.26-alpine` (≥1.26.5, also patched). Note: the validator may still warn about GO-2026-5856 because its own scan toolchain (1.26.4) predates the 1.26-line fix (1.26.5) — that finding clears when Grafana updates their runner ([#297](https://github.com/allamiro/grafana-network-weathermap-ng/pull/297), [#298](https://github.com/allamiro/grafana-network-weathermap-ng/pull/298))

## [1.5.15](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.15) (2026-07-08)

### Features

* **scale legibility**: the utilization scale gets an optional explicit **font color** and an optional **background box** (subtle border, rounded corners) so it stays readable over background images or light map content; both unset by default, keeping the previous automatic contrast behavior ([#278](https://github.com/allamiro/grafana-network-weathermap-ng/issues/278), PR [#290](https://github.com/allamiro/grafana-network-weathermap-ng/pull/290))
* **larger nodes**: the node padding sliders now go up to 200 (previously 50, which also snapped back typed values), so nodes can be sized for faceplate/background layouts ([#279](https://github.com/allamiro/grafana-network-weathermap-ng/issues/279), PR [#289](https://github.com/allamiro/grafana-network-weathermap-ng/pull/289))
* **node-z-index**: each node now has an optional **Z-Index** field (next to X/Y) to control stacking order — higher values paint on top; blank keeps the default creation order, so existing maps are unchanged ([#280](https://github.com/allamiro/grafana-network-weathermap-ng/issues/280), PR [#287](https://github.com/allamiro/grafana-network-weathermap-ng/pull/287))

### Bug Fixes

* **wide data frames bind every value field** — Zabbix data alignment, Grafana join transformations, and SQL wide mode pack many named value fields into one frame; the panel previously bound only the first, leaving the rest unresolvable (n/a values, status stuck at down, missing dropdown entries). Every numeric field is now independently bindable across link values, query dropdowns, node status, and the tooltip graph; narrow frames behave byte-identically ([#260](https://github.com/allamiro/grafana-network-weathermap-ng/issues/260), PR [#263](https://github.com/allamiro/grafana-network-weathermap-ng/pull/263))
* **timeline-timestamp**: the timeline slider no longer shows a cut-off unix timestamp — the slider is driven by a small position index and the readable, timezone-aware timestamp is shown in the label ([#277](https://github.com/allamiro/grafana-network-weathermap-ng/issues/277), PR [#285](https://github.com/allamiro/grafana-network-weathermap-ng/pull/285))
* **connection-label**: toggling **Use As Connection (BETA)** no longer overwrites the node's label with `C<n>` — the label is preserved ([#282](https://github.com/allamiro/grafana-network-weathermap-ng/issues/282), PR [#286](https://github.com/allamiro/grafana-network-weathermap-ng/pull/286))
* **node-colors**: a newly added node now gets its own colors object instead of sharing the first node's by reference, hardening against cross-node color edits ([#281](https://github.com/allamiro/grafana-network-weathermap-ng/issues/281), PR [#286](https://github.com/allamiro/grafana-network-weathermap-ng/pull/286))
* **gradient-arrow-tips**: link gradient coloring now spans the full A→Z path and paints the arrow heads, removing the color break at the tips ([#283](https://github.com/allamiro/grafana-network-weathermap-ng/issues/283), PR [#284](https://github.com/allamiro/grafana-network-weathermap-ng/pull/284))

## [1.5.14](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.14) (2026-07-04)

### Features

* **cloud provider icon set — 18 bundled icons** ([#215](https://github.com/allamiro/grafana-network-weathermap-ng/issues/215), PR [#219](https://github.com/allamiro/grafana-network-weathermap-ng/pull/219)): AWS, Azure, and GCP brand logos (Simple Icons, CC0) plus provider-badged device composites (`cloud/aws-router`, `cloud/azure-firewall`, ...) in a new **Cloud** picker group. The official architecture icon packs are not bundled for licensing reasons — `scripts/fetch-cloud-icons.sh` installs them onto your own Grafana, usable via a node's Custom icon URL
* **vendor icon set — 49 bundled icons** (PR [#190](https://github.com/allamiro/grafana-network-weathermap-ng/pull/190)): 19 brand logos from the Simple Icons project (CC0) — Juniper, F5, Fortinet, Palo Alto Networks, MikroTik, Ubiquiti, Netgear, TP-Link, Huawei, SonicWall, Nokia, Ericsson, OPNsense, pfSense, OpenWrt, Dell, HP, Lenovo, Supermicro — plus 30 composite device icons (e.g. `vendors/juniper-router`, `vendors/f5-load-balancer`) combining Networking shapes with vendor corner badges. New **Vendors** group in the node icon picker; Icon Reference regenerated (1046 icons, 11 sets)

### Bug Fixes

* **panel crash resilience for malformed or partial weathermap options** — missing/partial `options.weathermap`, links referencing deleted nodes, and overlapping nodes (zero-length arrow vectors) no longer crash the panel; options are normalized before any dereference, malformed links are skipped, and SVG geometry can no longer contain `NaN` ([#198](https://github.com/allamiro/grafana-network-weathermap-ng/issues/198), PR [#206](https://github.com/allamiro/grafana-network-weathermap-ng/pull/206))
* **render purity** — the options-schema migration no longer mutates the incoming saved options object, and neither the panel nor the editor calls `onOptionsChange`/`onChange` during render; migrated options are persisted from guarded effects after commit ([#199](https://github.com/allamiro/grafana-network-weathermap-ng/issues/199), PR [#210](https://github.com/allamiro/grafana-network-weathermap-ng/pull/210))
* **numeric inputs never store `NaN`** — blank or mid-edit numeric fields (positions, panel size, zoom, offsets, icon sizes, thresholds, bandwidth) keep the previous valid value instead of writing `NaN` into saved options; `0` remains valid; the color-scale editor no longer leaks `NaN` into options through shared local edit state ([#200](https://github.com/allamiro/grafana-network-weathermap-ng/issues/200), PR [#211](https://github.com/allamiro/grafana-network-weathermap-ng/pull/211))
* **timeline and state synchronization** — the pan offset resyncs when saved options change externally (dashboard reload, another session); VIA-chain data resolution no longer mutates rendered link state (multi-VIA chains included); node status now replays the timeline scrub position with raw step-hold sampling, matching link values during incident replay ([#201](https://github.com/allamiro/grafana-network-weathermap-ng/issues/201), PR [#212](https://github.com/allamiro/grafana-network-weathermap-ng/pull/212))
* **self-link anchor accounting** — removing a self-link now decrements its shared anchor by 2 (mirroring add) and clamps at 0, so link spacing no longer drifts on affected nodes ([#202](https://github.com/allamiro/grafana-network-weathermap-ng/issues/202), PR [#209](https://github.com/allamiro/grafana-network-weathermap-ng/pull/209))
* **SVG export hardening** — relative, root-relative, and absolute icon URLs resolve correctly; `data:`/`blob:` hrefs (any scheme casing) are left untouched; a failed or CORS-blocked icon fetch keeps the original href instead of aborting the whole export ([#203](https://github.com/allamiro/grafana-network-weathermap-ng/issues/203), PR [#207](https://github.com/allamiro/grafana-network-weathermap-ng/pull/207))
* **current-version partial configs no longer crash** — a hand-edited or provisioned map with `version: 14` but missing nested settings (or missing renderer-required leaves like `panel.backgroundColor`, `panel.zoomScale`, stroke/label colors) now repairs through the defaults deep-merge in both the panel and the editor ([#224](https://github.com/allamiro/grafana-network-weathermap-ng/issues/224), [#232](https://github.com/allamiro/grafana-network-weathermap-ng/issues/232), PRs [#228](https://github.com/allamiro/grafana-network-weathermap-ng/pull/228), [#234](https://github.com/allamiro/grafana-network-weathermap-ng/pull/234))
* **all editor and interaction updates are immutable** — pan/drag persistence, node selection state, VIA insert/remove, and every form handler (116 sites) now deliver new object references instead of mutating the saved options in place; the form test harnesses deep-freeze `props.value` so the class stays closed ([#238](https://github.com/allamiro/grafana-network-weathermap-ng/issues/238), PR [#239](https://github.com/allamiro/grafana-network-weathermap-ng/pull/239)) ([#225](https://github.com/allamiro/grafana-network-weathermap-ng/issues/225), [#233](https://github.com/allamiro/grafana-network-weathermap-ng/issues/233), PRs [#229](https://github.com/allamiro/grafana-network-weathermap-ng/pull/229), [#235](https://github.com/allamiro/grafana-network-weathermap-ng/pull/235))
* **no more React NaN warnings from blanked threshold fields** — non-finite drafts render as an empty input ([#226](https://github.com/allamiro/grafana-network-weathermap-ng/issues/226), PR [#230](https://github.com/allamiro/grafana-network-weathermap-ng/pull/230))
* **deterministic mapping for duplicate display names** — when two series share a display name, link values now resolve from the first frame, consistently with the query dropdown and node status, instead of silently taking whichever duplicate arrived last ([#204](https://github.com/allamiro/grafana-network-weathermap-ng/issues/204), PR [#213](https://github.com/allamiro/grafana-network-weathermap-ng/pull/213))

### Chores (not part of the plugin archive)

* E2E now also runs on pull requests that touch the E2E surface (`tests/**`, Playwright config, the workflow) while staying weekly/manual for ordinary PRs ([#227](https://github.com/allamiro/grafana-network-weathermap-ng/issues/227), PR [#231](https://github.com/allamiro/grafana-network-weathermap-ng/pull/231))
* **E2E baseline tests** ([#38](https://github.com/allamiro/grafana-network-weathermap-ng/issues/38), PR [#216](https://github.com/allamiro/grafana-network-weathermap-ng/pull/216)): Playwright/@grafana/plugin-e2e coverage for the core editor workflow — panel renders, add node, add link between two nodes, threshold change updates the color-scale legend — verified in CI against Grafana 11.0.0 and latest; version-tolerant visualization-picker driving, `GRAFANA_URL`/`PW_CHANNEL` targeting, and `npm run e2e:local` for the anonymous-admin testing stack. Includes stable `inputId`s on the link editor side selects (#167 pattern)
* **multi-datasource demo & docs** — the `testing/` stack now runs the same simulated WAN metrics through **Prometheus, InfluxDB, Elasticsearch, and a full Zabbix 7.0 server simultaneously** (one bridge, identical series names), with per-source *WAN Demo — Utilization* dashboards rendering the byte-identical map; a new [Data Sources](https://allamiro.github.io/grafana-network-weathermap-ng/guide/datasources/) docs page covers per-source queries, the display-name binding rule, every deviation discovered (Influx `value <series>` naming, the Elasticsearch 65536-bucket limit, Zabbix data alignment and API memory/trends), and a live screenshot per source; frame-shape unit tests lock value/name resolution for each source's real frames ([#253](https://github.com/allamiro/grafana-network-weathermap-ng/issues/253), [#256](https://github.com/allamiro/grafana-network-weathermap-ng/issues/256), PRs [#254](https://github.com/allamiro/grafana-network-weathermap-ng/pull/254), [#255](https://github.com/allamiro/grafana-network-weathermap-ng/pull/255), [#257](https://github.com/allamiro/grafana-network-weathermap-ng/pull/257), [#258](https://github.com/allamiro/grafana-network-weathermap-ng/pull/258), [#259](https://github.com/allamiro/grafana-network-weathermap-ng/pull/259), [#261](https://github.com/allamiro/grafana-network-weathermap-ng/pull/261))
* dependency security — `npm audit` is clean: the dompurify override tracks the patched `^3.4.11` line, js-yaml DoS advisories resolved in both dependency paths, and the transitive `@opentelemetry/core`/`protobufjs` advisories fixed without bumping the `@grafana/*` packages (PRs [#237](https://github.com/allamiro/grafana-network-weathermap-ng/pull/237), [#242](https://github.com/allamiro/grafana-network-weathermap-ng/pull/242))
* CI hardening — dedicated E2E workflow (weekly + manual) against Grafana 11 and latest, broader push path filters (including `.config/**`), consistent dependency installs between test and release, and a PR-time plugin archive layout check that reads the plugin id from `dist/plugin.json` ([#205](https://github.com/allamiro/grafana-network-weathermap-ng/issues/205), PR [#208](https://github.com/allamiro/grafana-network-weathermap-ng/pull/208))

## [1.5.13](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.13) (2026-07-04)

### Bug Fixes

* **query dropdown entries were indistinguishable** when a single query returned many series — the concise `refId: fieldName` labels introduced for [#49](https://github.com/allamiro/grafana-network-weathermap-ng/issues/49) collapsed to identical `A: Value` entries for multi-series Prometheus responses. Labels now show short display names (custom legends, label sets) verbatim, keep long unique names concise, and expand to the full label set whenever concise labels would collide; stored selections are unchanged ([#191](https://github.com/allamiro/grafana-network-weathermap-ng/issues/191), PR [#195](https://github.com/allamiro/grafana-network-weathermap-ng/pull/195))

### Chores (not part of the plugin archive)

* regression-hardening test suite — editor dropdown component tests, a duplicate-DOM-id guard, options-migration round-trip guarantees, a hostile-data render matrix, and a dist packaging verification step in CI and the signed release pipeline (PR [#196](https://github.com/allamiro/grafana-network-weathermap-ng/pull/196))
* least-privilege `GITHUB_TOKEN` permissions across CI workflows, resolving the open CodeQL alerts (PR [#194](https://github.com/allamiro/grafana-network-weathermap-ng/pull/194))
* docs site: step-by-step Getting Started/Links screenshots and the Dracula color scheme (PRs [#192](https://github.com/allamiro/grafana-network-weathermap-ng/pull/192), [#193](https://github.com/allamiro/grafana-network-weathermap-ng/pull/193))

## [1.5.12](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.12) (2026-07-03)

### Features

* **dense-map rendering/UX** ([#179](https://github.com/allamiro/grafana-network-weathermap-ng/issues/179), PR [#184](https://github.com/allamiro/grafana-network-weathermap-ng/pull/184)): six opt-in, default-off options — **single-direction links** (one full-length line and a single arrow for one-way flows like power feeds), **hover highlight** (the hovered link's whole VIA chain stays bright while unrelated links fade), **label collision avoidance**, **zoom-dependent value labels**, a built-in **status legend**, and **per-node font size/bold overrides**
* **icon library — 997 bundled icons across 10 sets** (PRs [#181](https://github.com/allamiro/grafana-network-weathermap-ng/pull/181), [#183](https://github.com/allamiro/grafana-network-weathermap-ng/pull/183)): country flags in circle (265) and square (257) styles, rack construction parts incl. fiber LC/SC ports and panels (18), Kubernetes + Apache project logos (9), programming languages (22), aerospace symbols (5) — with a generated [Icon Reference](https://allamiro.github.io/grafana-network-weathermap-ng/icons/) docs page listing every icon

### Bug Fixes

* **empty data frame crashed the panel** on maps with node status queries — the status-color lookup resolved frame names unguarded; one transient empty series (fresh exporter, scrape gap, regex matching nothing) latched the error boundary until reload. Status values now also read via the value-field helper instead of assuming field order ([#178](https://github.com/allamiro/grafana-network-weathermap-ng/issues/178), PR [#186](https://github.com/allamiro/grafana-network-weathermap-ng/pull/186))
* **status-legend overlay was painted over by the map SVG** — missing z-index (PR [#185](https://github.com/allamiro/grafana-network-weathermap-ng/pull/185))

### Chores (not part of the plugin archive)

* demo/testing: multi-device rack cabling with redundant power feeds ([#177](https://github.com/allamiro/grafana-network-weathermap-ng/issues/177)), the Interactive Rack View showcase for the new rendering features, docs use-cases 11–12, and the icon reference page

## [1.5.11](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.11) (2026-07-03)

### Chores

* **plugin-metadata**: the description shown in Grafana's visualization picker now credits the author — "Next-generation, actively maintained network weathermap by Tamir Suliman…" (PR [#172](https://github.com/allamiro/grafana-network-weathermap-ng/pull/172))
* **attribution**: added a NOTICE file (fork copyright, preserved upstream credit to Seth Knights, demo world-map asset provenance) that now ships inside the plugin archive per Apache-2.0 §4(d), the fork's copyright line in the LICENSE appendix, and a CITATION.cff enabling GitHub's "Cite this repository" button (PR [#173](https://github.com/allamiro/grafana-network-weathermap-ng/pull/173))
* **testing/docs** (not part of the plugin archive): simulated-WAN exporter and nine scenario demo dashboards with a step-by-step use-cases guide ([#170](https://github.com/allamiro/grafana-network-weathermap-ng/issues/170), PR [#171](https://github.com/allamiro/grafana-network-weathermap-ng/pull/171))

## [1.5.10](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.10) (2026-07-02)

### Bug Fixes

* **editor-form-ids**: explicit unique ids on the node/link picker Selects, the per-node icon Select, and the color-scale threshold inputs. Grafana 13's options pane assigns the options-item id to bare controls, which produced duplicate form field ids on Grafana 13; no behavior change on Grafana 11/12. Verified in-editor on Grafana 11.0.0, 12.0.0, 12.3.8, and 13.1.0 ([#167](https://github.com/allamiro/grafana-network-weathermap-ng/issues/167), PR [#168](https://github.com/allamiro/grafana-network-weathermap-ng/pull/168))

## [1.5.9](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.9) (2026-07-02)

Addresses all required changes from the Grafana plugin catalog review of v1.5.6 ([#162](https://github.com/allamiro/grafana-network-weathermap-ng/issues/162)).

### Bug Fixes

* **panel-editor**: opening the panel editor on dashboards saved before options schema v14 no longer throws `Cannot read properties of undefined (reading 'backgroundColor')` on Grafana 11.0.0 — the editor forms now render the migrated options directly instead of waiting for the migration to round-trip through `onChange` ([#162](https://github.com/allamiro/grafana-network-weathermap-ng/issues/162), PR [#163](https://github.com/allamiro/grafana-network-weathermap-ng/pull/163))
* **node-editor**: the Status Color Target control keeps its selected indicator when switching between Border, Background, and Both, and the browser no longer reports duplicate form field ids — radio groups now use stable deterministic ids and immutable option updates ([#162](https://github.com/allamiro/grafana-network-weathermap-ng/issues/162), PR [#164](https://github.com/allamiro/grafana-network-weathermap-ng/pull/164))

### Documentation

* **catalog-readme**: new user-focused README at `src/README.md` shown in the Grafana plugin catalog — what the plugin does, use cases, setup walkthrough, and screenshots; the root README remains the GitHub-facing document ([#162](https://github.com/allamiro/grafana-network-weathermap-ng/issues/162), PR [#165](https://github.com/allamiro/grafana-network-weathermap-ng/pull/165))

## [1.5.8](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.8) (2026-07-02)

### Features

* **timeline-slider**: an optional timeline slider (Panel Options → Link Options → "Timeline Slider") lets viewers scrub through the selected dashboard time range and see link values as they were at that moment — for incident retrospectives, trend analysis, and capacity planning. Off by default; a "Live" button returns to the latest/aggregate value ([#158](https://github.com/allamiro/grafana-network-weathermap-ng/issues/158), PR [#159](https://github.com/allamiro/grafana-network-weathermap-ng/pull/159))

## [1.5.7](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.7) (2026-07-02)

### Bug Fixes

* **macos-interactions**: pan, zoom, and multi-select now work on macOS. The Cmd (⌘) key is accepted everywhere Ctrl was used (viewport pan, node-drag suppression, multi-select), and zoom uses the dominant scroll axis so macOS Shift+scroll (remapped to horizontal) and trackpad gestures still zoom. Linux/Windows behaviour (Ctrl/Shift/middle-mouse, vertical scroll) is unchanged ([#57](https://github.com/allamiro/grafana-network-weathermap-ng/issues/57), PR [#156](https://github.com/allamiro/grafana-network-weathermap-ng/pull/156))

## [1.5.6](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.6) (2026-07-02)

### Features

* **via-canvas-editing**: manage VIA (intermediate waypoint) points directly on the canvas in edit mode — double-click a link to insert a VIA (splitting the link and preserving each side's query data), drag the VIA like any node to reposition it, and right-click a VIA to remove it and merge the segments back together. No change to the underlying connection-node model ([#67](https://github.com/allamiro/grafana-network-weathermap-ng/issues/67), PR [#153](https://github.com/allamiro/grafana-network-weathermap-ng/pull/153))

### Bug Fixes

* **tooltip-consistency**: custom link tooltip metric rows now use the per-side direction labels instead of hardcoded "Inbound"/"Outbound" wording, and a node tooltip no longer lingers with stale data if a drag begins while it is shown; the link dashboard-link click no longer fires while inserting a VIA in edit mode ([#146](https://github.com/allamiro/grafana-network-weathermap-ng/issues/146), [#147](https://github.com/allamiro/grafana-network-weathermap-ng/issues/147), PR [#154](https://github.com/allamiro/grafana-network-weathermap-ng/pull/154))

## [1.5.5](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.5) (2026-07-02)

### Features

* **value-display-modes**: the panel's "Value Display Mode" can now resolve each metric as an aggregate across the selected dashboard time range — **Average**, **Min**, **Max**, and **95th Percentile** are available alongside the existing **Last** (most recent point). Useful for capacity-planning views where a single-point snapshot is misleading ([#58](https://github.com/allamiro/grafana-network-weathermap-ng/issues/58), PR [#151](https://github.com/allamiro/grafana-network-weathermap-ng/pull/151))

## [1.5.4](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.4) (2026-07-02)

### Features

* **node-tooltips**: nodes now support hover tooltips showing additional metric values (latency, packet loss, CPU, or any bound query) — configure per-node metrics (label, query, units) in the node editor's Tooltip section ([#72](https://github.com/allamiro/grafana-network-weathermap-ng/issues/72), PR [#146](https://github.com/allamiro/grafana-network-weathermap-ng/pull/146))
* **link-direction-labels**: optional per-side "Direction Label" lets you explicitly name which side of a link is inbound vs outbound; the label is used in the hover tooltip, removing the implicit A/Z ambiguity ([#70](https://github.com/allamiro/grafana-network-weathermap-ng/issues/70), PR [#147](https://github.com/allamiro/grafana-network-weathermap-ng/pull/147))
* **arrow-meeting-point**: new per-link "Arrow Meeting Point (%)" slider shifts where the two directional arrows meet along a link, instead of the fixed 50% midpoint — useful for asymmetric links and vias ([#62](https://github.com/allamiro/grafana-network-weathermap-ng/issues/62), PR [#148](https://github.com/allamiro/grafana-network-weathermap-ng/pull/148))
* **background-follow-map**: new "Move With Map" toggle attaches the panel background image to the map canvas so it pans and zooms with the nodes and links, for backgrounds depicting buildings, zones, or floor plans ([#64](https://github.com/allamiro/grafana-network-weathermap-ng/issues/64), PR [#149](https://github.com/allamiro/grafana-network-weathermap-ng/pull/149))

## [1.5.3](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.3) (2026-07-02)

### Bug Fixes

* **security**: pin the transitive `form-data` dependency to `4.0.6` via an npm `overrides` entry, resolving the HIGH-severity CRLF-injection advisory GHSA-hmw2-7cc7-3qxx (affecting `>=4.0.0 <4.0.6`) that osv-scanner flagged in `package-lock.json`. `form-data` is a dev-only transitive dependency (via `jest-environment-jsdom` → `jsdom`) and is not part of the shipped plugin bundle; `npm audit` now reports 0 high/critical vulnerabilities. No plugin runtime changes from 1.5.2.

## [1.5.2](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.2) (2026-07-01)

### Features

* **node-link-tab**: new per-node **Open Link in Same Tab** toggle (`Node.openInSameTab`) in the node editor — when enabled, clicking a node's dashboard link navigates in the current tab (`_self`) instead of opening a new one (`_blank`); URL sanitization is unchanged and the default (off) preserves the existing new-tab behavior ([#61](https://github.com/allamiro/grafana-network-weathermap-ng/issues/61), PR [#136](https://github.com/allamiro/grafana-network-weathermap-ng/pull/136))

## [1.5.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.1) (2026-07-01)

### Bug Fixes

* **testing**: repair the `testing/` docker-compose stack — bump the exporter build image to `golang:1.25-alpine` to match its `go.mod` (the previous `1.21` image failed the build and prevented the stack from starting), and ensure the Grafana provisioning and dashboard files are readable inside the container regardless of the host checkout umask. `docker compose up --build` now starts Grafana with the plugin pre-loaded and sample data provisioned. No plugin runtime changes from 1.5.0.

## [1.5.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.5.0) (2026-07-01)

### Features

* **react-19**: replace the `react-draggable` `findDOMNode` fallback with an explicit `nodeRef`, fixing a `TypeError: ReactDOM.findDOMNode is not a function` crash on Grafana builds running React 19 while keeping node dragging fully functional on older versions.

### Bug Fixes

* **security**: validate and sanitize all user-provided URLs before use — dashboard links, custom node icon URLs, and the panel background image URL. Only safe relative Grafana paths and `http://`/`https://` absolute URLs are accepted; unsafe schemes (`javascript:`, `data:`, `file:`, `vbscript:`, `blob:`, protocol-relative `//`, and any other scheme) are rejected at input time and again at navigation/render time, preventing script execution via `window.open` or image sources.
* **export**: guard against a missing SVG element in the SVG export path so the panel editor no longer crashes when the expected element is not present.

### Metadata

* rename the plugin display name to **Network Weathermap NG** and clarify the description as the actively maintained next-generation continuation, distinguishing it from the deprecated `knightss27-weathermap-panel` plugin.

## [1.4.7](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.7) (2026-06-10)

### Features

* **node-color-metric**: nodes can now be colored dynamically based on a metric query value — threshold mappings in the node Status section assign colors when the query value meets or exceeds a threshold (highest matching threshold wins), replacing the previous exact-value match; a new **Color Target** toggle (Border / Background / Both) controls which part of the node is colored, enabling full background fill coloring for CPU utilization, temperature, availability score, and similar metrics; all changes are backward compatible (existing status queries and StatusDown color behavior unchanged) ([#68](https://github.com/allamiro/grafana-network-weathermap-ng/issues/68))

## [1.4.6](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.6) (2026-06-10)

### Features

* **tooltip-metrics**: link tooltip now supports additional metric rows (errors, discards, drops, latency, or any metric) — a new "Tooltip Extra Metrics" section in the link editor lets operators add any number of named metrics, each with an optional inbound query, outbound query, and independent unit formatter; added metrics appear as extra rows in the hover tooltip below the throughput section, resolved live from the panel's data frames ([#73](https://github.com/allamiro/grafana-network-weathermap-ng/issues/73))

## [1.4.5](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.5) (2026-06-10)

### Features

* **parallel-links**: support multiple links between the same two nodes with independent visual paths — a per-link "Link Offset" field (in the link editor, Link Options section) shifts the line perpendicularly to the A→Z direction; set positive/negative values on each parallel link to spread them apart; arrows, labels, and gradient coloring all follow the offset line correctly; zero or blank offset (default) preserves current straight-line behavior ([#63](https://github.com/allamiro/grafana-network-weathermap-ng/issues/63))

## [1.4.4](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.4) (2026-06-10)

### Features

* **link-decimals**: new global "Link Value Decimal Places" setting in Panel Options → Link Options — sets the number of decimal places for all link throughput labels (value text, bandwidth text, and percentage text); leave blank for automatic precision (existing behavior unchanged) ([#66](https://github.com/allamiro/grafana-network-weathermap-ng/issues/66), PR [#127](https://github.com/allamiro/grafana-network-weathermap-ng/pull/127))

## [1.4.3](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.3) (2026-06-10)

### Features

* **oversubscribed-scale**: color scale thresholds above 100% now work correctly for oversubscribed links — legend band sizing uses a dynamic ceiling (`max(101, highest_threshold + 1)`) instead of a hardcoded 101, fixing broken proportions when any threshold exceeds 100%; top-band label now shows `X%+` to indicate the color applies at or above that threshold ([#65](https://github.com/allamiro/grafana-network-weathermap-ng/issues/65), PR [#125](https://github.com/allamiro/grafana-network-weathermap-ng/pull/125))

## [1.4.2](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.2) (2026-06-10)

### Features

* **template-variables**: Grafana dashboard variables (`$var`, `${var}`) are now resolved at draw time across all user-entered string fields — node labels, node/link status queries, node/link dashboard links, link A/Z throughput queries, and link A/Z bandwidth queries; enables dynamic multi-site maps, variable-driven queries, and variable-based dashboard links without duplicating panels ([#77](https://github.com/allamiro/grafana-network-weathermap-ng/issues/77), PR [#123](https://github.com/allamiro/grafana-network-weathermap-ng/pull/123))

## [1.4.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.1) (2026-06-10)

### Features

* **link-port-labels**: configurable A-side and Z-side port/interface labels on links — enter interface names (e.g. `ge-0/0/0`) per side in the link editor; labels render adjacent to the link line at 25% from each endpoint, rotated to follow the link direction ([#71](https://github.com/allamiro/grafana-network-weathermap-ng/issues/71), PR [#119](https://github.com/allamiro/grafana-network-weathermap-ng/pull/119))
* **link-status**: per-link up/down status indicator — assign a status query to any link; when the value is 0 or absent the link renders in a configurable down color with a dashed stroke; optional blink animation draws attention to down links; overrides gradient/flow-animation rendering while down ([#56](https://github.com/allamiro/grafana-network-weathermap-ng/issues/56), PR [#120](https://github.com/allamiro/grafana-network-weathermap-ng/pull/120))
* **absolute-scale**: color scale mode toggle (Percentage / Absolute Value) — in absolute mode, threshold values are compared directly against raw metric values instead of percentage of max bandwidth, enabling dBm, SNR, latency, and other non-percentage scales; the color scale legend adapts to show value ranges; backward-compatible (existing configs default to percentage mode) ([#60](https://github.com/allamiro/grafana-network-weathermap-ng/issues/60), PR [#121](https://github.com/allamiro/grafana-network-weathermap-ng/pull/121))

## [1.4.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.4.0) (2026-06-10)

### Features

* **node-status**: configurable status value mappings per node — map any query value to a border color (e.g. Mikrotik: 1=UP/green, 2=DOWN/red, 3=Testing/yellow); replaces the binary `<1 = down` rule when mappings are configured; existing nodes with no mappings are unaffected ([#75](https://github.com/allamiro/grafana-network-weathermap-ng/issues/75), PR [#116](https://github.com/allamiro/grafana-network-weathermap-ng/pull/116))
* **link-icon-boundary**: new per-node "Attach Links to Icon Boundary" toggle (`useIconBoundaryForLinks`) — when enabled, link attachment points shift to the icon edge instead of the label-rectangle edge for nodes with external icons (`drawInside: false`), eliminating visual pass-through on large icons ([#78](https://github.com/allamiro/grafana-network-weathermap-ng/issues/78), PR [#115](https://github.com/allamiro/grafana-network-weathermap-ng/pull/115))
* **link-visualization**: three new link display options — dynamic stroke width (scales with bandwidth utilization), flow animation (animated dashes showing traffic direction), and gradient coloring (per-link SVG gradient blending A-side and Z-side scale colors) ([#79](https://github.com/allamiro/grafana-network-weathermap-ng/issues/79), PR [#114](https://github.com/allamiro/grafana-network-weathermap-ng/pull/114))
* **node-enhancements**: label visibility toggle (show/hide node label independently of node), duplicate node button (copies node with offset position and cleared anchors), icon aspect-ratio lock toggle in node editor ([#80](https://github.com/allamiro/grafana-network-weathermap-ng/issues/80), PR [#113](https://github.com/allamiro/grafana-network-weathermap-ng/pull/113))

## [1.3.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.3.1) (2026-06-10)

### Bug Fixes

* **plugin.json**: lower minimum Grafana dependency from `>=12.0.0` to `>=11.0.0` — levitate API compatibility checks pass for Grafana 11.0.0 and above; the `>=12.0.0` restriction was overly conservative

## [1.3.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.3.0) (2026-06-10)

### Chores

* **ci**: switch release workflow to `grafana/plugin-actions/build-plugin` with provenance attestation (`attestation: true`) and `GRAFANA_ACCESS_POLICY_TOKEN`; drop deprecated `GRAFANA_API_KEY`; fixes `no-provenance-attestation` Grafana validator warning
* **plugin.json**: add sponsor link; fixes `sponsorshiplink` Grafana validator warning
* **testing/exporter**: upgrade `golang.org/x/sys` to `v0.44.0`; fixes `GO-2026-5024` (`govulncheck` module-level finding, Windows integer overflow)

## [1.2.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.2.0) (2026-06-09)

### Bug Fixes

* **query-matching**: links intermittently showed `n/a` despite valid query data — `getDataFrameName` was not passing `allFrames` to `getFieldDisplayName`, so Grafana could not disambiguate multiple series sharing the same field name; frame ordering (non-deterministic between refreshes) determined which series matched ([#54](https://github.com/allamiro/grafana-network-weathermap-ng/issues/54), PR [#102](https://github.com/allamiro/grafana-network-weathermap-ng/pull/102))
* **performance**: panel editor lag and slow re-render on large weathermaps — `generateDrawnLink` rebuilt the full data-frame value array from scratch for every link, O(links × frames) per refresh; replaced with a `useMemo`-cached `Map<name, value>` computed once per data change, reducing to O(frames) total ([#47](https://github.com/allamiro/grafana-network-weathermap-ng/issues/47), [#48](https://github.com/allamiro/grafana-network-weathermap-ng/issues/48), PR [#103](https://github.com/allamiro/grafana-network-weathermap-ng/pull/103))
* **tooltip-graph**: mini graph in link tooltip showed flat line or incorrect time axis — two root causes: (1) `let copy = frame` was a reference copy that permanently mutated field configs in `data.series`; (2) `tweakScale`/`tweakAxis` ran on the time field as well as value fields, distorting the x-axis range and applying the bps formatter to time labels ([#55](https://github.com/allamiro/grafana-network-weathermap-ng/issues/55), PR [#104](https://github.com/allamiro/grafana-network-weathermap-ng/pull/104))

## [1.1.3](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.1.3) (2026-06-09)

### Chores

* replace `nodejs.org` badge link in `README.md` with `CONTRIBUTING.md` link
* upgrade `testing/exporter` Go dependencies to resolve `govulncheck` CVEs (GO-2022-0322, GO-2026-5037, GO-2026-5039)

## [1.1.2](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.1.2) (2026-06-09)

### Bug Fixes

* **security**: add `noopener,noreferrer` to all `window.open()` calls — prevents tab-nabbing vulnerability on dashboard link clicks ([#98](https://github.com/allamiro/grafana-network-weathermap-ng/pull/98))
* **api**: replace direct `window.location` access with `locationService.getSearch()` from `@grafana/runtime` ([#98](https://github.com/allamiro/grafana-network-weathermap-ng/pull/98))

### Chores

* remove debug `console.log` calls from `utils.ts` and `WeathermapBuilder.tsx`
* move developer setup docs to `CONTRIBUTING.md`; fix relative LICENSE link in `README.md`

## [1.1.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.1.1) (2026-06-09)

### Security

* resolve all npm audit CVEs — 0 vulnerabilities remaining ([#96](https://github.com/allamiro/grafana-network-weathermap-ng/pull/96))
  * `form-data` critical — resolved via `npm audit fix`
  * `protobufjs` critical — resolved via `npm audit fix`
  * `serialize-javascript` high (build-time) — pinned to 7.0.5 via npm overrides
  * `dompurify` high (Grafana peer dep) — pinned to 3.4.8 via npm overrides
  * `js-cookie` high (Grafana peer dep) — pinned to 3.0.8 via npm overrides
  * `uuid` moderate — bumped direct dep to ^11.1.1; scoped override for @grafana/ui

## [1.1.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.1.0) (2026-06-09)

### Bug Fixes

* **color-scale**: threshold labels overlapped when thresholds were close together due to hardcoded `line-height: 0px` — now uses `line-height: normal` with `white-space: nowrap` ([#44](https://github.com/allamiro/grafana-network-weathermap-ng/issues/44))
* **export**: JSON export button was commented out and unavailable — restored with full-config export using `JSON.stringify` ([#52](https://github.com/allamiro/grafana-network-weathermap-ng/issues/52))
* **link-editor**: query dropdown showed only 2 entries due to missing `fields.length < 2` guard causing frames to be silently skipped; added deduplication and `menuShouldPortal` ([#42](https://github.com/allamiro/grafana-network-weathermap-ng/issues/42), [#46](https://github.com/allamiro/grafana-network-weathermap-ng/issues/46))
* **link-editor**: query dropdown labels showed full Grafana metadata strings (refId + frame name + all labels) — now displays concise `refId: fieldName` format while preserving the full name as the stored value ([#49](https://github.com/allamiro/grafana-network-weathermap-ng/issues/49))
* **value-extraction**: Prometheus `rate()` and `increase()` queries produced NaN or negative values — added backwards scan for last valid value and clamped negatives to 0 in both last-value and average modes ([#51](https://github.com/allamiro/grafana-network-weathermap-ng/issues/51))
* **tooltip**: tooltip appeared directly on top of hovered link with no cursor offset and could overflow panel edges — now offsets 14px right/10px up from cursor and flips direction near panel edges ([#43](https://github.com/allamiro/grafana-network-weathermap-ng/issues/43))
* **strokes**: link stroke lines randomly disappeared after zoom, pan, or time range change — two root causes fixed: `Math.max(...[])` returning `-Infinity` for empty anchor arrays (producing non-finite SVG coordinates), and zoom handler mutating `options.weathermap` in-place bypassing React change detection ([#45](https://github.com/allamiro/grafana-network-weathermap-ng/issues/45), [#50](https://github.com/allamiro/grafana-network-weathermap-ng/issues/50))
* **datasource-compat**: metrics from Check MK and other non-standard datasources showed n/a because the plugin hardcoded `fields[1]` for value extraction; now finds the first `FieldType.number` field with fallback to index 1 ([#53](https://github.com/allamiro/grafana-network-weathermap-ng/issues/53))

### CI / Infrastructure

* upgraded all GitHub Actions workflows from Node.js 20 to Node.js 24 ahead of the GitHub Actions forced cutover on 2026-06-16
* switched GitHub Pages deployment from `peaceiris/actions-gh-pages` to official `actions/deploy-pages` — surfaces live site URL in the repo sidebar Deployments section
* added `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true` to all four workflows

## [1.0.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.0.0) (2025-02-25)

Modernized fork of the original knightss27-weathermap-panel, now maintained by Tamir Suliman.

### Features

* **Grafana 10–12.x support**: upgraded all `@grafana/*` dependencies to v11, tested on Grafana 12.0.0
* **React 18**: migrated from React 17 to React 18
* **TypeScript 5.x**: upgraded from TypeScript 4.x
* **Node 20+**: minimum Node.js version raised from 14 to 20
* **Playwright E2E**: replaced Cypress with `@grafana/plugin-e2e` + Playwright
* **Provisioned test environment**: docker-compose setup with Prometheus + exporter for reviewers

### Code Modernization

* migrated `emotion` → `@emotion/css` across all components
* replaced deprecated `stylesFactory` → `useStyles2` in all 8 component files
* replaced deprecated `Vector.get()` API → direct array indexing
* removed all `@ts-ignore` comments, added proper type assertions
* updated plugin identity to `tamirsuliman-weathermap-panel`
* modernized GitHub Actions release workflow

### [0.4.3](https://github.com/knightss27/grafana-network-weathermap/compare/v0.4.2...v0.4.3) (2023-07-18)


### Bug Fixes

* add try-catch calls to get series names ([#46](https://github.com/knightss27/grafana-network-weathermap/issues/46)) ([192dc26](https://github.com/knightss27/grafana-network-weathermap/commit/192dc265550fffe8fb8eb0c6a65911f1fd75c7de))

### [0.4.2](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.6...v0.4.2) (2023-07-05)

### Features

- background images (from urls!) ([#5](https://github.com/knightss27/grafana-network-weathermap/issues/5)) ([b00ad48](https://github.com/knightss27/grafana-network-weathermap/commit/b00ad48dd91911bc7a990212eb428bf5ebbb92c2))
- custom node icons ([#60](https://github.com/knightss27/grafana-network-weathermap/issues/60)) ([68d9b71](https://github.com/knightss27/grafana-network-weathermap/commit/68d9b717f2090ba632219ee8a0e9e6e3ef5a7f72))
- select and drag multipl nodes ([03c8d9c](https://github.com/knightss27/grafana-network-weathermap/commit/03c8d9c368d83fe136d2aaa7e10b1a4d71cd80f9))

### Bug Fixes

- display all data on connection links ([580206b](https://github.com/knightss27/grafana-network-weathermap/commit/580206b408260b3bee17a3e53054a96388c02d3c))
- link labels now hoverable ([f6d1ea3](https://github.com/knightss27/grafana-network-weathermap/commit/f6d1ea3550ebca76c40650361bc3ecdbf9033f5f))
- temp changes no longer written to state ([#61](https://github.com/knightss27/grafana-network-weathermap/issues/61)) ([cb6d3e3](https://github.com/knightss27/grafana-network-weathermap/commit/cb6d3e32876175ed32ea6c6ac934252d65f01e74))
- update grafana dependency ([323eaec](https://github.com/knightss27/grafana-network-weathermap/commit/323eaecbc8a7bf7d9f984d7dbc5ccb3234dfbe62))

### [0.4.1](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.6...v0.4.1) (2023-07-05)

### Features

- background images (from urls!) ([#5](https://github.com/knightss27/grafana-network-weathermap/issues/5)) ([b00ad48](https://github.com/knightss27/grafana-network-weathermap/commit/b00ad48dd91911bc7a990212eb428bf5ebbb92c2))
- custom node icons ([#60](https://github.com/knightss27/grafana-network-weathermap/issues/60)) ([68d9b71](https://github.com/knightss27/grafana-network-weathermap/commit/68d9b717f2090ba632219ee8a0e9e6e3ef5a7f72))
- select and drag multipl nodes ([03c8d9c](https://github.com/knightss27/grafana-network-weathermap/commit/03c8d9c368d83fe136d2aaa7e10b1a4d71cd80f9))

### Bug Fixes

- display all data on connection links ([580206b](https://github.com/knightss27/grafana-network-weathermap/commit/580206b408260b3bee17a3e53054a96388c02d3c))
- link labels now hoverable ([f6d1ea3](https://github.com/knightss27/grafana-network-weathermap/commit/f6d1ea3550ebca76c40650361bc3ecdbf9033f5f))
- temp changes no longer written to state ([#61](https://github.com/knightss27/grafana-network-weathermap/issues/61)) ([cb6d3e3](https://github.com/knightss27/grafana-network-weathermap/commit/cb6d3e32876175ed32ea6c6ac934252d65f01e74))

### [0.3.6](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.5...v0.3.6) (2023-03-26)

### Features

- customizable tooltip graph scaling ([#50](https://github.com/knightss27/grafana-network-weathermap/issues/50)) ([979868b](https://github.com/knightss27/grafana-network-weathermap/commit/979868b3d6b265c518a855d042ba50350d083962))

### Bug Fixes

- 0 values no longer treated as null ([#51](https://github.com/knightss27/grafana-network-weathermap/issues/51)) ([56481a3](https://github.com/knightss27/grafana-network-weathermap/commit/56481a38a1441dd749e7ee9ab8f26b5fd0f1cf38))
- do not assume field existence ([#46](https://github.com/knightss27/grafana-network-weathermap/issues/46)) ([f895bea](https://github.com/knightss27/grafana-network-weathermap/commit/f895bea898e859348130959b59bc2bec6a82eaf6))
- missing bandwidth queries default back to 0 ([612973e](https://github.com/knightss27/grafana-network-weathermap/commit/612973e5341dfdd9540a809f633ffcaf8732d844))
- overwrite last values when query is null ([#47](https://github.com/knightss27/grafana-network-weathermap/issues/47)) ([f34afd2](https://github.com/knightss27/grafana-network-weathermap/commit/f34afd2e641b081265565712d0fb10eab461670e))
- timestamp uses correct end of timerange ([56b8d34](https://github.com/knightss27/grafana-network-weathermap/commit/56b8d34f3fec5015733c84ba0f767b3c38fced39))

### [0.3.5](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.4...v0.3.5) (2023-01-25)

### Features

- dashboard links open in new tab ([2f45eba](https://github.com/knightss27/grafana-network-weathermap/commit/2f45eba0744a724412a77a1dea30add4ea9a124a))
- graphs ([#41](https://github.com/knightss27/grafana-network-weathermap/issues/41), [#11](https://github.com/knightss27/grafana-network-weathermap/issues/11)) ([297b980](https://github.com/knightss27/grafana-network-weathermap/commit/297b98084d0dc04ab9b87030cba0bdf240400271))
- node-specific dashboard links ([#36](https://github.com/knightss27/grafana-network-weathermap/issues/36)) ([5a9f51f](https://github.com/knightss27/grafana-network-weathermap/commit/5a9f51fad90d3f2a5431bb4de8a45f378de1d77b))

### [0.3.4](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.3...v0.3.4) (2022-12-13)

### Features

- configurable default link units ([#34](https://github.com/knightss27/grafana-network-weathermap/issues/34)) ([7a2acf7](https://github.com/knightss27/grafana-network-weathermap/commit/7a2acf7a635fd4df659f79f92599732cc8442342))
- expose zoom level and offsets ([#32](https://github.com/knightss27/grafana-network-weathermap/issues/32)) ([d9d3645](https://github.com/knightss27/grafana-network-weathermap/commit/d9d36450bb1c11031fd6ce6f3189b75fbd19a120))
- zoom outside of edit mode with shift key ([#32](https://github.com/knightss27/grafana-network-weathermap/issues/32)) ([78f0aa7](https://github.com/knightss27/grafana-network-weathermap/commit/78f0aa76aea072362dfcf9b1fed9ee2c426c89ca))

### Bug Fixes

- clearable select fields ([#31](https://github.com/knightss27/grafana-network-weathermap/issues/31)) ([3bdb782](https://github.com/knightss27/grafana-network-weathermap/commit/3bdb7823b061ea783a9b895d0b3fe09011e8d5f7))
- defaults data rate back to SI bits/sec ([#34](https://github.com/knightss27/grafana-network-weathermap/issues/34)) ([790a624](https://github.com/knightss27/grafana-network-weathermap/commit/790a62421dc8d34823f7e974fbfc46bb28df65f1))

### [0.3.3](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.2...v0.3.3) (2022-10-24)

### Bug Fixes

- use Grafana's dataframe display method ([fecbf17](https://github.com/knightss27/grafana-network-weathermap/commit/fecbf174ab36a49ec4234f60cbe99284f5bb6843))

### [0.3.2](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.1...v0.3.2) (2022-10-23)

### Features

- node DOWN status borders ([#17](https://github.com/knightss27/grafana-network-weathermap/issues/17)) ([aa7986a](https://github.com/knightss27/grafana-network-weathermap/commit/aa7986a50812441e43151e0416a9c9fa0cbaaa4b))
- percentage throughput on labels ([#24](https://github.com/knightss27/grafana-network-weathermap/issues/24)) ([68d8079](https://github.com/knightss27/grafana-network-weathermap/commit/68d8079b9c175fd1f3d04c31d972c2f69821d840))
- show all as percentage toggle ([#24](https://github.com/knightss27/grafana-network-weathermap/issues/24)) ([618b9e1](https://github.com/knightss27/grafana-network-weathermap/commit/618b9e10b00ba2cf775c5ecfd70a90fbd439ccf3))
- timestamp toggling ([#23](https://github.com/knightss27/grafana-network-weathermap/issues/23)) ([6ada467](https://github.com/knightss27/grafana-network-weathermap/commit/6ada467f7697fe8abfccb51b25865e04aedc0630))
- variable link/arrow widths ([#4](https://github.com/knightss27/grafana-network-weathermap/issues/4)) ([0563f96](https://github.com/knightss27/grafana-network-weathermap/commit/0563f96948e5e17fdaf36ac628f32771fbe02f8d))

### Bug Fixes

- handle expressions, unlabeled queries ([#12](https://github.com/knightss27/grafana-network-weathermap/issues/12)) ([09f5c32](https://github.com/knightss27/grafana-network-weathermap/commit/09f5c32771ceb91b655dd4b1543faa5c4c75b48c))
- outline invisible color pickers ([#19](https://github.com/knightss27/grafana-network-weathermap/issues/19)) ([7bdc5f0](https://github.com/knightss27/grafana-network-weathermap/commit/7bdc5f02b078c9fcf487c2a1bd946ffad023ece7))
- use field names where possible ([#29](https://github.com/knightss27/grafana-network-weathermap/issues/29)) ([11d1b12](https://github.com/knightss27/grafana-network-weathermap/commit/11d1b125a9322e5fc1344ea86c4e93d8326206cb))

### [0.3.1](https://github.com/knightss27/grafana-network-weathermap/compare/v0.3.0...v0.3.1) (2022-08-20)

### Bug Fixes

- sliders are the proper width ([#16](https://github.com/knightss27/grafana-network-weathermap/issues/16)) ([d320f0e](https://github.com/knightss27/grafana-network-weathermap/commit/d320f0ed01b78d2b2188f46df122e1572799840d))

## [0.3.0](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.8...v0.3.0) (2022-08-19)

### Features

- customizable tooltips ([#15](https://github.com/knightss27/grafana-network-weathermap/issues/15)) ([a5e2440](https://github.com/knightss27/grafana-network-weathermap/commit/a5e2440889389a5c41d2f098809a4ccdb98d0b0c))
- decimal percentages in color scale ([#6](https://github.com/knightss27/grafana-network-weathermap/issues/6)) ([0ce987c](https://github.com/knightss27/grafana-network-weathermap/commit/0ce987c6b19f4f1a08abd2681d8ab60b34b31ae6))
- link turns/connections ([#10](https://github.com/knightss27/grafana-network-weathermap/issues/10)) ([ea4abfc](https://github.com/knightss27/grafana-network-weathermap/commit/ea4abfcd538e3dd4003b9c83a68338be786a556f))
- link-specific units ([8373e2a](https://github.com/knightss27/grafana-network-weathermap/commit/8373e2af609432938b97d14bf988f19df5dcc81a))
- load scale customization ([#10](https://github.com/knightss27/grafana-network-weathermap/issues/10)) ([6b636b2](https://github.com/knightss27/grafana-network-weathermap/commit/6b636b270630ce2d098eece8e1dc95f91bbff4fb))

### Bug Fixes

- basic setup correctly adds link ([d3fabd7](https://github.com/knightss27/grafana-network-weathermap/commit/d3fabd7a529f3cec59fbce14ab7de39f27a849d7))
- clearing all links resets node height/width ([809b914](https://github.com/knightss27/grafana-network-weathermap/commit/809b914568168f89f6b8be0241d012f6d75b63e1))

### [0.2.8](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.7...v0.2.8) (2022-06-16)

### Features

- dashboard linking on link click ([#9](https://github.com/knightss27/grafana-network-weathermap/issues/9)) ([74005ed](https://github.com/knightss27/grafana-network-weathermap/commit/74005ed234498d44fcc7d5f510fd59e452a425f9))

### Bug Fixes

- file upload limits ([d1f5d48](https://github.com/knightss27/grafana-network-weathermap/commit/d1f5d48ae4a8c1f4bf6bd81d816eeb53c811837a))
- image upload error handling ([a26ce9b](https://github.com/knightss27/grafana-network-weathermap/commit/a26ce9bf57951d2db12877ca83a56b5de4cbd33b))
- state changes merged for backwards compatability ([cdc8957](https://github.com/knightss27/grafana-network-weathermap/commit/cdc89578fb91d2f53c231bbb02155ba91c7c5d65))
- stop zooming outside of edit mode ([29a7439](https://github.com/knightss27/grafana-network-weathermap/commit/29a7439960f9c1d7dc2ea722fad7dbc4777bd730))

### [0.2.7](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.6...v0.2.7) (2022-05-28)

### Features

- ability to set background images ([b21185f](https://github.com/knightss27/grafana-network-weathermap/commit/b21185fe98d5e6dd17418646a67062b8cd4785ac))
- add issue templates ([b134495](https://github.com/knightss27/grafana-network-weathermap/commit/b1344959b3e4e396d766bac7366a66d23d4b74b6))
- custom node images ([a72cd31](https://github.com/knightss27/grafana-network-weathermap/commit/a72cd316995a522f6e15ec8481be3d5a56986d6f))

### Bug Fixes

- update bug report template ([9729460](https://github.com/knightss27/grafana-network-weathermap/commit/9729460085f0d44196c7486915da9ca74c417537))

### [0.2.6](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.5...v0.2.6) (2022-05-10)

### Bug Fixes

- JSON export no longer breaks map state ([35eac8d](https://github.com/knightss27/grafana-network-weathermap/commit/35eac8df211c3f8264f18d7becd9e9ff1dea812c))

### [0.2.5](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.4...v0.2.5) (2022-05-04)

### Bug Fixes

- update plugin.json grafanaDependency ([6c3505e](https://github.com/knightss27/grafana-network-weathermap/commit/6c3505efc271f41c3f6394cdb8505b7df810344e))

### [0.2.4](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.3...v0.2.4) (2022-04-23)

### Features

- basic layout on creation ([c1716f9](https://github.com/knightss27/grafana-network-weathermap/commit/c1716f9791ab675c287ac4e0794360a86f40c286))

### Bug Fixes

- assume last node color for new nodes ([4369bd0](https://github.com/knightss27/grafana-network-weathermap/commit/4369bd0fbfbe02531c6c9841029a9e5f522ccbae))
- grid guides consistently viewable ([ab8ae51](https://github.com/knightss27/grafana-network-weathermap/commit/ab8ae51500506ae696564eb470bf848a263b887e))
- place new nodes at center of view ([94d702e](https://github.com/knightss27/grafana-network-weathermap/commit/94d702e4b8f682e8e42a0d52d945bee97c7a3142))

### [0.2.3](https://github.com/knightss27/grafana-network-weathermap/compare/v0.2.2...v0.2.3) (2022-03-12)

### Bug Fixes

- clean up ([02b6df0](https://github.com/knightss27/grafana-network-weathermap/commit/02b6df0323eeb69ce02bcf81147edf458f134a5d))

### [0.2.2](https://github.com/knightss27/grafana-network-weathermap/compare/v0.1.0...v0.2.2) (2022-02-27)

### Features

- data frame documentation ([1126718](https://github.com/knightss27/grafana-network-weathermap/commit/1126718a7155a7fea04315955b7e654f86359a1c))

### Bug Fixes

- re-work testing environment for earlier version ([3367c1b](https://github.com/knightss27/grafana-network-weathermap/commit/3367c1b5ae7293369d2bafdca9b15935ccb9c855))
- run npm audit ([5cadc0e](https://github.com/knightss27/grafana-network-weathermap/commit/5cadc0e46c9ad916befb8c8b2aeaea89d8d44784))
- typing errors ([55ba0fe](https://github.com/knightss27/grafana-network-weathermap/commit/55ba0fec13207619605e42dec61c7a33e618ae84))
