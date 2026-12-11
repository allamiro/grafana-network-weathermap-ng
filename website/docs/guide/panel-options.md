# Panel Options

Panel-level options apply to the whole weathermap. Open the panel options sidebar and look under **Panel** and **Link Options**.

---

## Background

!!! tip "Where do I put my floor plan / map image?"
    Either **embed it in the dashboard** with **Upload Image** — nothing to host, and it travels with exports — or **link it** and host it yourself:

    1. **Any `http://` or `https://` URL** your dashboard viewers' browsers can reach (an internal web server, a wiki attachment, an S3/object-storage link, Wikimedia Commons, ...). Prefer `https` where you have it — but plain `http` is accepted, which matters for lab and air-gapped intranets.
    2. **Grafana's own `public/` folder** — copy the file onto the Grafana server, e.g. `/usr/share/grafana/public/img/floorplan.png`, then use the relative URL `public/img/floorplan.png`. Works fully air-gapped and survives viewer networks that can't reach external hosts.
    3. **A provisioned sidecar** — the demo dashboards serve their floor-plan and world-map images from the `testing/` stack's exporter container on `:8080`; any tiny static file server works the same way.

    Uploading is the simplest choice for a one-off image; linking is better for large files or art shared across several dashboards. See [Linked vs embedded](#linked-vs-embedded-background-images).

!!! warning "Sources are validated"
    The **Image Source** field accepts only relative Grafana paths and `http`/`https` URLs. `data:`, `file:`, `javascript:` and other schemes are **rejected** — pasting a base64 data URL into that box will not work.

    To embed an image, use **Upload Image** instead. That is deliberate rather than an inconsistency: the upload path is where the type and [size limits](#size-limits-for-embedded-images) are enforced, so pasting cannot be used to slip an oversized or unsupported image past them.

- **Color** — the canvas background color.
- **Image** — set a background image (floor plan, geographic map, building outline, rack elevation). Choose an **Image Fit** (contain / cover / auto). You can either **link** it by URL or **upload** it to embed it in the dashboard — see [Linked vs embedded](#linked-vs-embedded-background-images) below.
- **Move With Map** — when enabled, the background image is drawn *inside* the map canvas so it **pans and zooms together** with the nodes and links. When off (default), the image stays fixed like a wallpaper.

### Zones: dashed boxes that group nodes

The dashed boxes in the [FTTx demo](use-cases.md#15-fttx-access-network-pon) that group each access scenario (FTTO, FTTH, FTTB…) aren't a separate map object. They're an SVG **background image** drawn in the map's own coordinates, with **Move With Map** on, so they pan and zoom with the nodes. You can draw zones the same way for sites, buildings, VLANs, racks or customers.

1. **Note the map's size.** In **Panel Options**, read **Viewbox Width (px)** and **Viewbox Height (px)**, for example `1250` × `870`. These are the map's coordinates: every node's position is measured in them.
2. **Find the nodes each zone should hold.** In the node editor, each node's **X** and **Y** are its centre in those coordinates. A zone around a group of nodes runs from the smallest X and Y minus a margin to the largest X and Y plus a margin. Leave room for the icon and label: about 40–60 px left and right, 40 px above and 50 px below.
3. **Write the SVG.** Give it the same `viewBox` as the map, one `<rect>` per zone, and a `<text>` label in each box's top-left corner:

    ```xml
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1250 870">
      <!-- the zones: no fill, a grey dashed outline, rounded corners -->
      <g fill="none" stroke="#5a6273" stroke-width="2" stroke-dasharray="8 6">
        <rect x="40" y="20" width="330" height="220" rx="6"/>
        <rect x="20" y="505" width="350" height="290" rx="6"/>
      </g>
      <!-- the zone names, just inside each box's top-left corner -->
      <g fill="#9aa3b5" font-family="sans-serif" font-size="16" font-weight="600">
        <text x="52" y="42">FTTO</text>
        <text x="32" y="527">FTTH</text>
      </g>
    </svg>
    ```

    * `stroke-dasharray="8 6"` draws dashes. Use `"2 4"` with `stroke-linecap="round"` for dots, or remove it for a solid line.
    * Leave out a background `<rect>`, so the panel's **Color** still shows behind the zones. The demo's version paints `#111217` itself, because it is always dark.
    * Pick a stroke and text colour that read on your map background. A mid grey such as `#5a6273` works on dark maps; on a light map, use something like `#8e96a6`.
4. **Add it to the panel.** Either use **Upload Image**, which embeds it in the dashboard (a zones SVG is a few hundred bytes, so this is usually the best choice), or host the file and paste its URL into **Image Source**. See [Linked vs embedded](#linked-vs-embedded-background-images).
5. **Set Image Fit = `contain` and turn on Move With Map.** With **Move With Map** on, the image is drawn at the map's origin at the Viewbox size, so a point at `x="40" y="20"` in the SVG sits exactly where a node at X `40`, Y `20` does. When you zoom or pan, the boxes stay under their nodes. With it off, the image is a wallpaper sized to the panel, and the boxes drift away from the nodes as the panel's shape changes.
6. **Check and adjust.** View the panel, nudge any box that clips a label, and re-upload or replace the file.

Keep in mind:

* **Moving nodes doesn't move the zones.** After you rearrange nodes, update the boxes in the SVG.
* **Viewbox changes:** if you change **Viewbox Width/Height**, change the SVG's `viewBox` to match.
* **Worked example:** the FTTx demo's zones are the `servePON` SVG in `testing/exporter/pon.go`.

### Linked vs embedded background images

There are two ways to give the panel a background, and the trade-off between them is worth understanding before you pick one.

| | **Linked** (Image Source URL) | **Embedded** (Upload Image) |
|---|---|---|
| Where the image lives | On a web server you control | Inside the dashboard JSON |
| Dashboard size | Unchanged | Grows by ~1.33× the file size |
| Sharing / export | Recipient must be able to reach the URL | Travels with the dashboard, works anywhere |
| Changing the image | Replace it on the server; every dashboard using it updates | Re-upload per dashboard |
| Breaks when… | The host moves, a port changes, or the viewer's network can't reach it | Never — there is nothing external to reach |

**Link** when the image is large, shared across several dashboards, or updated independently. **Embed** when you want the dashboard to be self-contained — exports, imports, and air-gapped installs all keep their background with no image hosting at all.

Both accept **PNG, JPEG, GIF, WebP, and SVG**.

#### Size limits for embedded images

An embedded image is stored as text inside the dashboard, which Grafana keeps in its database and re-serialises on **every save**. An oversized embed doesn't just bloat exports — it makes saving noticeably slower, in a way that's hard to trace back to the image. So:

| Size of the original file | What happens |
|---|---|
| Up to **1 MB** | Embedded silently — the normal case |
| **1 MB – 4 MB** | Embedded, with a warning suggesting SVG or a linked URL |
| Over **4 MB** | **Refused.** Link it by URL instead, or convert it to SVG |

Base64 encoding adds about 33%, so a 1 MB file becomes roughly 1.33 MB of dashboard JSON.

!!! tip "Prefer SVG"
    Vector art is dramatically smaller for exactly the kind of image this panel wants. The rack elevation used in the demo dashboards is a detailed multi-device drawing and it embeds in **53 KB** — a screenshot of the same rack would cost megabytes and look worse when zoomed. If your source is a photo or screenshot, consider linking it rather than embedding.

Whichever you choose, if the image can't be loaded the panel tells you: while **editing**, a broken or rejected background shows a notice naming the problem, rather than silently drawing your nodes on an empty canvas. The notice is edit-mode only, so a dashboard on a wall display is never interrupted by it.

---

## Canvas size, zoom, and offset

| Option | Purpose |
|---|---|
| **Viewbox Width / Height (px)** | The logical size of the drawing area. |
| **Zoom Scale** | Current zoom level (also controlled by scroll — see [Interactions](interactions.md)). |
| **View Offset X / Y** | Current pan offset. |
| **Display Timestamp** | Show the time-range end timestamp in the corner. |

---

## Layers (hide what you don't need right now)

A dense map carries more text than any one question needs. A rack rear-elevation has a port number on every jack, a throughput value on every cable, and an interface name on both ends of every run — all correct, all at once, and unreadable together.

**Layers** turn whole categories of label off for the panel. Nothing is deleted: the labels, the queries behind them, and the per-node settings all stay exactly as configured, and turning the layer back on restores them untouched.

### Where the options are

**Edit** the panel → in the options sidebar, scroll to **Layers**:

![The Layers section of the panel editor: Show Node Labels, Show Value Labels, and Show Port Labels](../img/getting-started/layers-options.png)

| Option | Hides |
|---|---|
| **Show Node Labels** | The name drawn on/under every node. |
| **Show Value Labels** | The throughput value on every link. |
| **Show Port Labels** | The per-side interface names alongside every link. |

All three are **on by default**, and a map saved before this option existed keeps every label — absent means visible.

### What it looks like

![A rack map with every label on: port numbers, throughput values, and interface names overlapping each other](../img/getting-started/layers-before.png)

*Everything on. Port numbers, interface names, and throughput pills compete for the same strip of canvas.*

![The same rack map with node labels and port labels hidden, leaving the throughput values](../img/getting-started/layers-after.png)

*Node labels and port labels off. Same map, same config — now you can read the traffic.*

![The same rack map with all three label layers hidden, leaving colored cables and port status](../img/getting-started/layers-cabling-only.png)

*All three off. A pure status-and-cabling view for the wall screen.*

Try it on the **WAN Demo — Layer Visibility** dashboard in the [demo set](use-cases.md).

!!! note "Hidden means gone, not transparent"
    A hidden layer is not drawn at all, so its labels cannot be hovered, clicked, or picked up by **Export SVG**. That is deliberate — an invisible element you can still bump into is worse than no element.

!!! tip "Related, but not the same thing"
    - **Hide Labels When Zoomed Out** (Link Options) hides value labels **only while zoomed out** past a threshold. **Show Value Labels** hides them at every zoom level.
    - A node's own **Show Label** hides that one node's name. The layer switch is the panel-wide version — and a node with **Show Label** off stays hidden either way.

---

## Grid (snapping and guide lines)

The grid makes node dragging snap to fixed steps, so a large map can be aligned cleanly instead of by eye. It is **off by default** — a new panel has no grid and no guide lines.

### Where the options are

**Edit** the panel → in the options sidebar, scroll to **Grid Options**:

![The Grid Options section of the panel editor: Enable Node Grid Snapping, Grid Size, and Grid Guides](../img/getting-started/grid-options.png)

| Option | What it does |
|---|---|
| **Enable Node Grid Snapping** | The master switch. Node drags snap to the grid. Turning this **off also clears Grid Guides** for you. |
| **Grid Size (px)** | The step that drags snap to. Only shown while snapping is on. |
| **Grid Guides** | Draws the grid lines so you can see what you are snapping to. |

### Turning the grid lines on

1. **Edit** the panel (hover it and press `e`).
2. Open **Grid Options** and turn on **Enable Node Grid Snapping**.
3. Set a **Grid Size** — 10–25 px suits most maps.
4. Turn on **Grid Guides** to see the lines.
5. **Back to dashboard → Save dashboard.**

### Turning the grid lines off

| Goal | Do this |
|---|---|
| Remove the lines, **keep** snapping | Turn off **Grid Guides** |
| Remove **both**, in one toggle | Turn off **Enable Node Grid Snapping** — it clears the guides for you |

![The same map in the panel editor with Grid Guides on and off](../img/getting-started/grid-guides-on-off.png)

*The same map while editing: **Grid Guides on** (left) and **off** (right). Snapping is on in both — the lines only change whether you can see the grid you are snapping to.*

!!! note "Guide lines are an editing aid only"
    Grid Guides are drawn **only while the panel editor is open**. A saved dashboard never shows them, because a viewer cannot drag anything and the lines would just be graph paper over the map. Snapping is unaffected, and the setting itself is preserved — reopen the editor and the guides come back.

---

## Value Display Mode

Controls how each metric is resolved from the data points **across the selected dashboard time range**:

| Mode | Meaning |
|---|---|
| **Last** | The most recent data point (default). |
| **Average** | Mean of all points in the range. |
| **Min** | Smallest value in the range. |
| **Max** | Largest value in the range. |
| **95th Percentile** | 95th percentile over the range. |

Use **Average / 95th Percentile** for capacity-planning views where a single-point snapshot is misleading; **Max** to catch peaks.

Node and link tooltip extra metrics, and a link's Status Query, can each override this in the node or link editor (**Metric N Value Display Mode**, **Status Value Display Mode**). The default, **Panel default**, follows this option. Node status has its own override too; its default preserves the historical Last-sample behavior. Use it when a metric's worst reading is at the other end of the range, such as span loss (worst = Max) on a map showing receive power at Min.

---

## Missing data shows as

A reading is **missing** when the query behind it failed, when it returned no series for the binding, or when the bound series has no real sample in the time range (all `null`). **Panel Options → Link Options → Missing Data Shows As** picks how the map draws it:

| Choice | A missing link value | A missing status (link or node) |
|---|---|---|
| **Unknown** (new maps) | Grey, short-dashed line with a **no data** label | **Unknown**: links grey and short-dashed; nodes get a grey dashed outline and a **?** badge |
| **Down** (maps saved before 1.8.0) | The color scale's color for `0`, with **n/a** (`0` for an all-null series) | **DOWN**: red dashed line and ✕ badges; the node's Status Down color and ✕ badge |
| **Lowest threshold** | The lowest threshold's color, with **n/a** | **Up**: no status color |

Unknown never relies on color alone. Next to DOWN it has a shorter dash (`4 4` against `8 4`), a **?** badge instead of ✕ on nodes, no ✕ badges on links, and **no data** instead of **DOWN** on the labels. Unknown links don't blink or animate. Screen readers hear "Edge, unknown" for a node and "Core to Edge, status unknown, no data" for a link. The grey is the theme's disabled text color, adjusted where needed so the line keeps at least 3:1 contrast against the map's background.

- **Status beats missing data.** A status query that reports down is DOWN in every choice. A link whose status is unknown but whose traffic query works keeps its values, drawn grey and dashed.
- **Tooltips.** Hovering an unknown link or node shows **No data since 14:32**, the time of the binding's last real sample, or **No data in the selected range** when there is none. If the data source goes down while the dashboard is open, the time is the last sample the panel received. A node tooltip appears for an unknown node even without tooltip metrics.
- **Status legend.** With **Show Status Legend** on, the legend gains an **Unknown** row while something on the map is unknown, and only then.
- **A series that stops reporting** part-way through the range is not missing: the map shows its last real sample, as it always has, and so does the timeline after the series' last sample. Telling a stopped series from a slow one needs the query interval, which some data sources don't report.
- **Down keeps the old behaviour exactly,** including reading the frames a failed query still returned. Use it where a series vanishing *is* the outage, as with Prometheus exporters that stop reporting when the device dies.
- **Overrides.** A link (in **Link Status**) and a node (in **Status**) can each set their own **Missing Data Shows As**. **Panel default** follows this option.

Saved maps don't change: a map saved before the option has no `missingData` key, which reads as **Down**, and nothing writes the key until someone picks a choice. The editor shows those maps a **Use Unknown** button under the option. New maps save `"missingData": "unknown"`.

---

## Timeline Slider

Enable **Timeline Slider** to add a scrubber at the bottom of the panel. Drag it to move through the selected time range and see **link values as they were at that moment** — the map's link values update retroactively.

- A **timestamp label** shows the selected time.
- The **Live** button returns to the latest/aggregate value.
- Off by default; enabling it changes nothing until you scrub.

Perfect for **incident retrospectives** (replay an outage), **trend analysis**, and comparing **peak vs. baseline** periods.

!!! note "Scope"
    The slider currently scrubs **link values**. Node status coloring follows the latest value.

With [Signed Values](#signed-values-optical-levels-dbm) on, scrubbed link values keep their sign, and a time with no sample yet shows **n/a** (not `0`).

---

## Animation (traffic flow)

The **Animation** section turns on metric-driven **moving dots** along links, showing traffic direction and intensity. It is **off by default** and changes nothing until enabled.

| Option | Default | What it does |
|---|---|---|
| **Enable Traffic Animation** | Off | Master switch for all link animation. |
| **Respect Reduced Motion** | On | AND-gated with the viewer's OS *prefers-reduced-motion* preference. |
| **Pause In Edit Mode** | On | Freezes animation while editing the panel. |
| **Show Animation Legend** | On | Built-in legend; only shown while animation is active. |
| **Max Animated Links** | 100 | Hard cap on simultaneously animated links (large-map safety). |

Individual links can also opt in or out via the link editor. See the full guide — data sources, PromQL, speed/density mapping, down-link behavior — in [Traffic Animation](animation.md).

---

## Default link units and decimals

- **Default Link Units** — the unit formatter used by links that don't set their own.
- **Link Value Decimal Places** — fixes decimal precision on link labels (blank = automatic).

---

## Signed values (optical levels, dBm)

By default, link values are treated as **throughput**: a negative reading (for example a counter reset in a rate query) shows as `0`, and a series with no usable data also resolves to `0`. That is right for traffic, wrong for readings that are naturally signed, such as optical receive power in **dBm** (usually negative, e.g. `-23 dBm`), temperatures, or deltas.

Turn on **Panel Options → Link Options → Signed Values** (off by default) for those maps:

| | Signed Values off (default) | Signed Values on |
|---|---|---|
| Negative reading `-23` | label `0`, colored as `0` | label `-23 dBm`, colored by its threshold |
| Real reading `0` | label `0`, colored as `0` | label `0 dBm`, colored by its threshold |
| Missing series, all-null data, or no sample yet (timeline) | label `n/a` (or `0` for all-null data), colored as `0` | label `n/a`, plain link color (no threshold) |
| Thresholds saved out of order | applied in saved order | applied low to high |

It applies to every value display mode (Last, Average, Min, Max, 95th Percentile) and to the [timeline slider](#timeline-slider). Pair it with:

- **Color Scale Mode = Absolute Value**, so thresholds are matched against the reading itself (negative thresholds are fine) rather than a percentage of bandwidth;
- **Link Units** (or **Default Link Units**) = `dBm` (*Energy → Decibel-milliwatt*), so labels read `-23 dBm`;
- **Scale Unit** = `dBm`, so the legend reads `-41 dBm to -36 dBm`.

!!! tip "Readings between -1 and 1 dBm"
    The panel shows `dBm` as a plain number, so `-0.5` reads `-0.5 dBm`, never `-500 mdBm` (Grafana's own `dBm` unit adds SI prefixes; the panel doesn't, since 1.6.28, [#466](https://github.com/allamiro/grafana-network-weathermap-ng/issues/466)). Set **Link Value Decimal Places** (e.g. `1`): with automatic decimals Grafana shows readings under 1 with three places (`-0.500 dBm`).

Bandwidth and link status queries are unaffected. Existing maps don't have the option, so they render exactly as before. See the [optical level map recipe](use-cases.md#14-optical-level-maps-dbm).

---

## Coloring behavior

| Option | Purpose |
|---|---|
| **Color Scale Mode** | Match thresholds by **percent** (current ÷ bandwidth) or by absolute **value**. |
| **Gradient Color** | Blend the link color between its A and Z endpoint colors. |
| **Dynamic Stroke** | Scale link stroke width with utilization (min/max width). |
| **Flow Animation** | Animate the link's dashes in the direction of flow (with a speed setting). |

---

## Color scale / thresholds

Define the **Color Scale** — a list of `threshold → color` stops. Depending on **Color Scale Mode**, thresholds are matched against utilization **percent** or the raw **value**. The legend at the bottom of the panel reflects these bands. Thresholds above 100% are supported for oversubscribed links.

Each threshold colors values **at or above** it, up to the next one; a value below the lowest threshold keeps the plain link color. Thresholds can be negative in Absolute Value mode, which is how optical maps work: `-100 → red`, `-41 → orange`, `-36 → green`, `0 → purple`. With [Signed Values](#signed-values-optical-levels-dbm) on, the legend lists the bands low to high and reads `-41 dBm to -36 dBm`, with the top band as `≥ 0 dBm`.

---

## Tooltip settings

Customize the hover tooltip: **font size**, **text/background colors**, **inbound/outbound line colors**, and whether the mini graph scales to bandwidth.
