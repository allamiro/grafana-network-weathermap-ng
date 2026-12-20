# FAQ

New to the plugin? See the **[Tutorial → Getting Started](guide/getting-started.md)** first. This page answers common questions.

## Installation & versions

- **Q: Is this the same plugin as `knightss27-weathermap-panel`?**
    - No. This is a separate, actively maintained plugin: `tamirsuliman-weathermap-panel`, display name **Network Weathermap NG**. `knightss27-weathermap-panel` was archived in 2023. Config exported from it is read directly — see the [migration guide](guide/migrating.md) for the step-by-step, including the panel-type change that must be made in the JSON rather than the UI.

- **Q: What is the minimum Grafana version?**
    - Grafana **11.0.0**. The plugin uses `@grafana/*` SDK v11 APIs. API compatibility is verified against Grafana 11.x and 12.x in CI.

- **Q: Why does Grafana say the plugin is "unsigned"?**
    - During the initial review a new plugin is unsigned — this is expected. Grafana signs it on approval. To allow an unsigned build in the meantime, add its ID to `allow_loading_unsigned_plugins` in `grafana.ini`. Every release is built via GitHub Actions with a verifiable **provenance attestation**.

## Data / Queries

- **Q: My links show `n/a` even though the query is returning data.**
    - Weathermap matches a series by its **display name**. Make sure the name in the dropdown exactly matches what Grafana shows. With Prometheus wildcard queries returning multiple series, each series gets a unique label-qualified name (e.g. `value {instance="host1"}`). Re-open the link editor and re-select the query from the dropdown.

- **Q: The map says *No data returned by the panel’s queries.* or *Data returned, but none for this map’s series.***
    - The panel shows one of these when none of the series the map is bound to (link sides and their second readings, bandwidth and status, tooltip metrics, node status) has a reading in the time range. A map with one empty query and others that work doesn't get it.
    - *No data returned by the panel’s queries.*: no query returned a reading. Check that the queries run in the query editor, that the data source is up, and that the dashboard time range covers data. Prometheus answers a query that matches nothing with an empty result, which counts as no data.
    - *Data returned, but none for this map’s series.*: the queries work, but the map's bindings name series they don't return, for example after a metric or label was renamed. Re-select them in the link and node editors, as in the question above.

- **Q: How should I pick the A-side and Z-side queries for a link?**
    - **A side = outbound (A→Z)**, **Z side = inbound (Z→A)**. For a link between two devices, use the A device's *bits sent* for the A side, and either the Z device's *bits sent* or the A device's *bits received* for the Z side (both represent Z→A). See [Links](guide/links.md).

- **Q: The link tooltip shows the same value for the A and Z side.**
    - That usually means both sides point at the same series/direction. Give each side the correct directional counter (see above), and optionally set per-side **[Direction Labels](guide/links.md#direction-labels)** so the tooltip clearly names each direction.

- **Q: I can't select one of my queries, even though it's in the dropdown.**
    - Queries with identical display names are deduplicated. If two queries share the same field name and label set, only one entry appears — give them distinct names.

- **Q: I'm using the Zabbix datasource and the only option is "wide".**
    - In the Zabbix datasource settings, turn off the **data alignment** property (or disable it per-query under the query's **Options** section).

- **Q: Zabbix — I can only select one of my queries (but it's labeled properly).**
    - Select multiple Zabbix **Items** through one Grafana query using Regex in the **Item** area of the query editor.

- **Q: Prometheus `rate()` / `increase()` shows 0 or n/a on the first point.**
    - Expected — those functions return `NaN` on the first sample and can go negative on counter resets. The plugin walks back to the last valid non-NaN, non-negative value automatically.

## Features & how-to

- **Q: Can I show the average, peak, or 95th percentile instead of just the latest value?**
    - Yes — **Panel Options → Value Display Mode**: choose **Last, Average, Min, Max, or 95th Percentile** across the selected time range. See [Panel Options](guide/panel-options.md#value-display-mode).

- **Q: Can I replay how the network looked in the past?**
    - Enable **Panel Options → Timeline Slider**, then drag the scrubber at the bottom of the panel to move through the time range. Link values, node status and tooltip metrics update to that moment; press **Live** to return (for a time range that ended in the past, the button reads **Latest**). See [Timeline Slider](guide/panel-options.md#timeline-slider).

- **Q: How do I draw a link with bends (polyline) instead of a straight line?**
    - Add **waypoints** in the link's editor (Link Options → **Waypoints (Polyline)**): the link bends through each X/Y point as one logical polyline — arrows, labels, and traffic animation follow the path. See [Links → Waypoints](guide/links.md#waypoints-polyline-links).

- **Q: How do I add a bend/waypoint (VIA) to a link?**
    - In edit mode, **double-click** a link to insert a VIA, **drag** it to position, and **right-click** it to remove. A VIA splits the link into real segments (useful for actual intermediate hops); for a pure visual bend, prefer waypoints (above). See [Interactions](guide/interactions.md#editing-vias-on-the-canvas).

- **Q: I can't drag my nodes around — is there a setting to turn that on?**
    - No setting: **dragging works in the panel editor and nowhere else**, so viewers can't nudge the topology by accident on a saved dashboard. Hover the panel and press **`e`** (or panel menu **⋮ → Edit**), drag the nodes, then **Back to dashboard → Save dashboard** — positions live in the panel options, so nothing sticks until you save. Step-by-step with screenshots: [Moving things around the map](guide/interactions.md#moving-things-around-the-map); every gesture in one table: [Gesture reference](guide/interactions.md#gesture-reference).

- **Q: Two links overlap and dragging the nodes doesn't help — what else can I do?**
    - Moving a node often just moves the problem. For two links between the **same pair of nodes**, give each a different **Link Offset**; to route **one** link around something, add waypoints and drag their handles. See [Links](guide/links.md#parallel-links-link-offset).

- **Q: My rack/topology map has so many labels I can't read it. Do I have to delete them?**
    - No. **Panel Options → Layers** turns off **node labels**, **value labels**, or **port labels** for the whole panel without touching the configuration behind them — flip the switch back and every label returns exactly as it was. See [Panel Options → Layers](guide/panel-options.md#layers-hide-what-you-dont-need-right-now), and try the **WAN Demo — Layer Visibility** dashboard.

- **Q: There are grid lines all over my map — how do I turn them off?**
    - Those are **Grid Guides** (Panel Options → **Grid Options**). Turn off **Grid Guides** to remove the lines while keeping drag snapping, or turn off **Enable Node Grid Snapping** to remove both in one toggle — it clears the guides for you. Note the lines only ever appear **while editing the panel**; a saved dashboard never shows them. See [Panel Options → Grid](guide/panel-options.md#grid-snapping-and-guide-lines).

- **Q: Can the background image move and zoom with the map?**
    - Yes — set a background image, then enable **Move With Map**. See [Panel Options → Background](guide/panel-options.md#background).

- **Q: How do I color a node by health (CPU, temperature, up/down)?**
    - Use the node's **Status** section: set a query, add threshold mappings, and pick a Color Target (Border/Background/Both). See [Nodes → Status coloring](guide/nodes.md#status-coloring-node-health).

- **Q: How do I show extra metrics (latency, packet loss) when hovering a node?**
    - Add them in the node's **Tooltip** section. See [Nodes → Node tooltips](guide/nodes.md#node-tooltips-extra-metrics).

- **Q: How do I draw multiple links between the same two devices?**
    - Give each link a different **Link Offset (parallel links)** value so they spread apart. See [Links → Parallel links](guide/links.md#parallel-links-link-offset).

- **Q: How do I make a node clickable to another dashboard?**
    - Set the node's **Dashboard Link** (and optionally **Open Link in Same Tab**). URLs are validated and opened with `noopener,noreferrer`.

- **Q: Can I use dashboard/template variables?**
    - Yes — `$var` / `${var}` are resolved at draw time in node labels, queries, status queries, dashboard links, bandwidth queries, port labels, direction labels, link units, tooltip metrics (label, query and units), the legend title and status legend labels. The map redraws when you change a variable. Build one reusable, multi-site panel.

- **Q: My thresholds go above 100% (oversubscribed links). Is that supported?**
    - Yes — color-scale thresholds above 100% are supported and the legend scales accordingly.

- **Q: How do I export or share a map?**
    - Use **Panel Options → Export**: **Export SVG** (image for docs) or **Export JSON** (portable config). See [Interactions → Exporting](guide/interactions.md#exporting-a-map).

## Interactions

- **Q: Pan/zoom/select don't work on my Mac.**
    - Fixed in v1.5.7+. On macOS use **⌘ Cmd** where Linux/Windows use **Ctrl** (Cmd+drag to pan, Cmd+click to multi-select); Shift+scroll zooms. Full gesture table: [Interactions](guide/interactions.md#gesture-reference).

- **Q: How do I zoom in view mode without scrolling the dashboard?**
    - Hold **Shift** and scroll over the panel. In edit mode, plain scroll zooms.

## Appearance

- **Q: Can I upload an image as a background or node icon?**
    - A background, yes: **Upload Image** (Panel Options → Background) embeds the image in the dashboard, so there is nothing to host and it travels with exports. You can also link it by URL. See [Linked vs embedded](guide/panel-options.md#linked-vs-embedded-background-images). A node icon can't be uploaded: host it at a URL your viewers' browsers can reach, pick **Custom Icon** and paste the URL into **Custom Icon Source**.

- **Q: Are the URLs I paste safe?**
    - User-provided URLs (dashboard links, icon URLs, background images) are sanitized — only relative Grafana paths and `http`/`https` are allowed; `javascript:`, `data:`, `file:`, and similar schemes are rejected.

- **Q: The tooltip mini graph shows a flat line or the time axis looks wrong.**
    - A known bug fixed in v1.2.0. Upgrade to the latest release.

## Troubleshooting & migrating

- **Q: Plugin is throwing `toReturn.source is undefined`.**
    - Reload the page. This can occur immediately after saving config changes.

- **Q: On the latest Grafana it crashed with `ReactDOM.findDOMNode is not a function`.**
    - Fixed in v1.5.0+ (React 19 compatibility). Upgrade to the latest release.

- **Q: I exported my config from the original `knightss27-weathermap-panel`. Will it import here?**
    - Yes — the JSON config format is backward-compatible. Use **Export / Import** in the panel editor, or change the panel's `"type"` to `tamirsuliman-weathermap-panel` in the dashboard JSON before importing. Since v1.8.3 you can also pick **Network Weathermap NG** for the old panel in the panel editor's visualization picker, with or without the old plugin installed: the map comes across. Switch straight to it; going through another visualization first loses the map. Older releases lose it in the picker. See [Switching in the visualization picker](guide/migrating.md#switching-in-the-visualization-picker).
    - Link query bindings (A/Z side and bandwidth queries, link and node status queries, and tooltip metrics) are stored by their query display name, which this plugin computes slightly differently than the original in some setups (multiple queries returning a same-named column, table-style results). Since v1.6.7 unambiguous old-style names are re-bound automatically as soon as the panel receives data. The map draws with them straight away; they're saved into the dashboard when you open the panel editor and save it. If a binding stays empty after import (it can be ambiguous — e.g. two queries whose results are indistinguishable by name), re-select it once in the link editor and re-save. Full walkthrough: [migration guide](guide/migrating.md).

- **Q: Shared as a public dashboard ("Share externally"), my map shows no data.**
    - A public dashboard runs the panel's queries on the Grafana server, from the saved dashboard JSON, and the server can't look a data source up by its name. A panel saved with `"datasource": "Prometheus"` shows a query error or no data there: the links are grey and read **no data**, and the nodes get a **?** badge and read "unknown" (on a map that picked **Down** for missing data, every link reads `n/a` and every node is DOWN instead), though the same map works on the normal dashboard page.
    - Reference the data source by uid instead. In **Dashboard settings > JSON Model**, replace the name with `{"type": "prometheus", "uid": "<uid>"}` on the panel and on any query that names a data source, then save. The uid is the last part of the data source's address under **Connections > Data sources**.
    - Queries that use template variables get no data on a public dashboard either: Grafana doesn't support variables there.

- **Q: The panel says *No map yet. Edit the panel to add nodes and links.***
    - The panel has no map saved, which happens to a panel added through the API or by provisioning without one. If you can edit the dashboard, click **Edit panel** under the message: the editor opens with a starter map. Viewers see the message only.

- **Q: Grafana asks me to save changes to a dashboard I only looked at.**
    - Fixed in v1.8.0. The panel converts a map saved by an older version to the current format, and on Grafana 11.0 its write-back counted as an edit on every visit. It still draws the converted map, but now writes it into the dashboard only from the panel editor, so viewing changes nothing. To store the converted form, open the panel editor once and save the dashboard. See [Compatibility](reference.md#compatibility-and-fields-that-are-not-saved).

---

Other problems? [Open a new issue](https://github.com/allamiro/grafana-network-weathermap-ng/issues) on GitHub.
