# Nodes (Devices)

A **node** represents a device on your map — a switch, router, firewall, server, site, or any logical entity. This page covers every node option.

Open **Panel options → Nodes** to manage nodes. Select a node from the dropdown to edit it, or click **Add Node**.

---

## Add, position, duplicate, and remove

- **Add Node** — creates `Node 3`, `Node 4`, … (the next number no node uses) one step from the node selected in the dropdown, else from the last node, on the side with the most room, in view and clear of other nodes. Near the edge of the view, as above and below the starter nodes of a new map, the step stops at the edge, if that still leaves the 60-unit gap from the node it is placed from. Clicking it again spreads the new nodes round the same node. The first node of an empty map goes in the middle of the view.
- **Move** — in edit mode, click and drag the node on the canvas.
- **Duplicate** — copies a node (including its colors and icon) next to the original.
- **Delete Node** — deletes the node and any links attached to it. It asks first, and says what goes: *Delete CORE-A and its 3 links?* **Clear All**, under **Add Node**, deletes every node and link, also after asking. A delete has no undo of its own: discarding the panel's changes brings it back, but drops your other unsaved edits to the panel too.

!!! tip "Snap to a grid"
    Enable **Panel Options → Grid** to make dragging snap to a fixed grid for tidy alignment.

!!! tip "Many nodes at once"
    **Generate Port Grid**, under **Add Node**, adds a whole switch faceplate, patch panel or PDU strip of port nodes in one step, and **Generate Rack Elevation** a rack of devices placed by U. See [Port Grids and Racks](generators.md).

---

## Label

The **Label** is the text shown on/under the node. Leave it blank (and use an icon) for an icon-only node. You can also hide the label with **Show Label** while keeping the node interactive.

---

## Icons

Under a node's options you can choose an **icon**:

- **Preset icons** — 13 bundled sets: Cisco, networking, optical, rack parts, cloud, vendors, aerospace, platforms, programming languages, computers & monitors, databases, and country flags (circle and square). See the [Icon Reference](../icons.md).
- **Custom Icon** — choose *Custom Icon* and paste an image URL.

The picker shows a small preview and a readable name for each icon. Type to search by that name or by the icon's file name; a search that names a vendor (`cisco`, `juniper`) lists the **Vendors** set first.

!!! warning "Custom icon URLs are validated"
    Only safe relative Grafana paths (e.g. `public/img/...`) and `http`/`https` URLs are allowed. `javascript:`, `data:`, `file:`, and similar schemes are rejected for security.

Icon options:

| Option | Purpose |
|---|---|
| **Size (W×H)** | Icon dimensions. Toggle **lock aspect ratio** to scale proportionally. |
| **Padding** | Space between the icon and the label/box. |
| **Draw Inside** | Draw the icon inside the node rectangle instead of above the label. |
| **Use Icon Boundary For Links** | Attach links to the icon edge rather than the text box. |

---

## Dashboard link

Give a node a **Dashboard Link** to make it clickable in view mode — clicking navigates to that URL (e.g. a device detail dashboard `/d/abc/switch-detail`).

- **Open Link in Same Tab** — navigate in the current tab (`_self`) instead of a new one.

!!! warning "URLs are validated and opened safely"
    Node dashboard links are sanitized (relative Grafana paths and `http`/`https` only) and opened with `noopener,noreferrer`.

---

## Status coloring (node health)

Color a node based on a metric to show device health.

Open the node's **Status** section:

1. **Query** — pick the series whose value drives the color (e.g. `up`, CPU %, temperature).
2. **Down Color** — the color used when the value indicates "down".
3. **Color Target** — apply the status color to the **Border**, **Background**, or **Both**.
4. **Threshold Mappings** — add `value ≥ threshold → color` rules. The **highest matching threshold wins**. This overrides the default "value < 1 = down" rule and lets you color by CPU utilization, temperature, availability score, etc.

**Status Value Display Mode** can override the status query with Last, Average, Min, Max, or 95th Percentile. Panel default reads the last sample (see below); selecting it removes the saved override. During timeline scrubbing, status uses the selected sample instead.

**Which sample is read:** without an override, status uses the last sample in the time range that is not empty. An empty bucket at the end of the range is skipped rather than read as down: Elasticsearch date histograms often end with a bucket that is still filling, and Graphite with a null for the interval not yet written. `NaN` and `Infinity` (a status query that divides by zero, say) are skipped the same way, as link status skips them. A series with only empty buckets, `NaN` and `Infinity` in the range has no reading, and neither has a status query that returns no series (see **No reading** below). One consequence: a device that stops reporting keeps showing its last value until that sample leaves the time range, as links already do.

**Text status:** some sources report status as text (an SQL `VARCHAR` column, InfluxDB string fields, untyped Infinity columns, Zabbix Text items, Elasticsearch keywords). These words read as numbers, trimmed and in any case: `up`, `ok`, `online`, `true` and `yes` read 1 (up), and `down`, `offline`, `false`, `no`, `fail`, `failed`, `failure`, `error` and `critical` read 0 (down). They read the same way with Threshold Mappings (a `down` matches the mapping for 0), with a Value Display Mode override, while scrubbing, with every **Missing Data Shows As** choice, and in a link's status query, so a node and a link on the same series agree. With **Down**, any other text reads as it always has: up, with no mapping applying, and down with an override or while scrubbing. With **Unknown** or **Lowest threshold** it is no reading (below). To color other text, turn it into a number in the query (an SQL `CASE`, say).

**No reading.** When the status query failed, returned no series, or the series has only empty buckets, `NaN` and `Infinity` in the range, the node follows **Missing Data Shows As**: with **Unknown** it gets a grey dashed outline and a small **?** badge where the ✕ goes, and reads "unknown" to screen readers; with **Down** it takes its StatusDown color and the ✕ badge, as it does on maps saved before 1.8.0 unless the panel's queries return no data at all (then those maps draw it Unknown); with **Lowest threshold** it reads up. A value that is reported, even `0` or `down`, is never missing. With **Unknown** or **Lowest threshold**, a sample that isn't a number or a status word (`NaN`, `Infinity`, other text) isn't a reading either: status reads the last sample that is one, as link values do. The node's own **Missing Data Shows As** in the Status section overrides the panel's; **Panel default** follows it. See [Missing data shows as](panel-options.md#missing-data-shows-as).

**Example — CPU heat:** `0 → green`, `60 → yellow`, `85 → red`, Color Target = *Background*.

---

## Node tooltips (extra metrics)

Show additional values when hovering a node (latency, packet loss, CPU, or any bound query).

Open the node's **Tooltip** section and **Add Metric**. For each metric set:

- **Label** — e.g. `Latency`, `Packet Loss`, `CPU`
- **Query** — the series to read
- **Units** — a unit formatter (e.g. seconds, percent, bytes)
- **Value Display Mode** — Panel default, Last, Average, Min, Max, or 95th Percentile. Panel default follows the panel setting and saves no override.
- **Decimals** — the metric's decimal places, e.g. `0` for a count such as tunnels up, so it reads `3`, not `3.0`. Empty follows the panel's **Link Value Decimal Places**.
- **Value Mappings** — text shown instead of a coded reading: **Add Value Mapping**, then a **Value** and the text it **Shows** (`6` → `Established`). Other readings show the number.

On hover, the node shows its label plus each metric and value. Values follow the panel's [Value Display Mode](panel-options.md#value-display-mode) and the [timeline slider](panel-options.md#timeline-slider).

---

## Advanced

| Option | Purpose |
|---|---|
| **Constant Spacing** | Keep uniform spacing between multiple links on a side. |
| **Compact Vertical Links** | Tighten vertically stacked links. |
| **Use As Connection (BETA)** | Turn the node into a **VIA / waypoint** (a bend point on a link rather than a device). See [Links → VIAs](links.md#vias-waypoints). |

---

## Colors

Each node has **Font**, **Background**, **Border**, and **StatusDown** colors. Use **Apply to All** to copy one node's colors to every node for a consistent theme.

Links to Grafana pages such as `/d/router-details?var-router=$router` (or
`d/router-details?var-router=$router`) resolve from Grafana's configured base
URL, including a sub-path such as `/grafana`. You do not need to save that
sub-path in each link, and an already-prefixed path is not prefixed again.
This applies to paths starting with a Grafana page: `/d/`, `/d-solo/`,
`/dashboard/`, `/dashboards`, `/explore`, `/goto/`, `/a/` (app plugins),
`/alerting`, `/playlists` and the other Grafana sections. Any other path, such
as `/netbox/dcim/devices/1` for another app on the same host, opens exactly as
saved. Absolute `https://` and `http://` links stay unchanged. Query-only and
fragment-only links remain relative to the current page. The same rules apply
to link-side dashboard links.
