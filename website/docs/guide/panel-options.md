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
    The panel loads an **Image Source** only when it is a relative Grafana path or an `http`/`https` URL. `data:`, `file:`, `javascript:` and other schemes are **rejected**, and the panel draws no image from them. The field keeps what you typed and says under it to use an `http(s)` address or a path. Pasting a base64 data URL into that box will not work.

    To embed an image, use **Upload Image** instead. That is deliberate rather than an inconsistency: the upload path is where the type and [size limits](#size-limits-for-embedded-images) are enforced, so pasting cannot be used to slip an oversized or unsupported image past them.

- **Background Color** — the canvas background color.
- **Background Image** — set a background image (floor plan, geographic map, building outline, rack elevation). Choose an **Image Fit** (contain / cover / auto). You can either **link** it by URL or **upload** it to embed it in the dashboard — see [Linked vs embedded](#linked-vs-embedded-background-images) below.
- **Move With Map** — when enabled, the background image is drawn *inside* the map canvas so it **pans and zooms together** with the nodes and links. When off (default), the image stays fixed like a wallpaper.

### Zones: dashed boxes that group nodes

!!! tip "The panel now draws zones itself"
    To group nodes, use [Zones](zones.md). A zone knows its nodes, so it moves with them, can turn red when something in it is down, and can open a dashboard. No SVG is needed. The picture method below is still useful for decoration with no nodes behind it: a campus outline, a floor's walls, a cable route.

A background picture can also draw boxes. Before zones, the [FTTx demo](use-cases.md#15-fttx-access-network-pon) grouped its access scenarios (FTTO, FTTH, FTTB…) this way: an SVG **background image** drawn in the map's own coordinates, with **Move With Map** on, so the boxes pan and zoom with the nodes.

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
* **Worked example:** the FTTx demo's original boxes, the `ponSVG` picture in `testing/exporter/svg.js`. The exporter still serves it as `/pon.svg`; the demo itself now draws [zones](zones.md).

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
| Up to **1 MiB** | Embedded silently — the normal case |
| **1 MiB – 4 MiB** | Embedded, with a warning suggesting SVG or a linked URL |
| Over **4 MiB** | **Refused.** Link it by URL instead, or convert it to SVG |

Base64 encoding adds about 33%, so a 1 MiB file becomes roughly 1.33 MiB of dashboard JSON.

!!! tip "Prefer SVG"
    Vector art is dramatically smaller for exactly the kind of image this panel wants. The rack elevation used in the demo dashboards is a detailed multi-device drawing and it embeds in **53 KiB** — a screenshot of the same rack would cost megabytes and look worse when zoomed. If your source is a photo or screenshot, consider linking it rather than embedding.

Whichever you choose, if the image can't be loaded the panel tells you: while **editing**, a broken or rejected background shows a notice naming the problem, rather than silently drawing your nodes on an empty canvas. The notice is edit-mode only, so a dashboard on a wall display is never interrupted by it.

---

## Canvas size, zoom, and offset

| Option | Purpose |
|---|---|
| **Viewbox Width / Height (px)** | The logical size of the drawing area. A new map starts at 450 × 220, the shape of a new panel, so it is drawn at full size or larger; a saved map keeps its own. |
| **Zoom Scale** | Current zoom level (also controlled by scroll — see [Interactions](interactions.md)). |
| **View Offset X / Y** | Current pan offset. |
| **Display Timestamp** | Show the time-range end timestamp in the corner. If a node, link or value label is too close, it slides along the bottom edge to the nearest clear spot. If the bottom edge has no clear spot, it tries the top edge. From 1.8.21, if neither edge has room to spare and it lies over the map, it moves to the nearest spot where its text alone is clear of the map, still keeping its full distance from the legends. Otherwise it stays. |

---

## Minimum label size

The map is drawn to fit the panel, so its labels shrink with it. A map with a 600 × 600 Viewbox in a new 12 × 8 panel is drawn at 0.4 of its size: 10 px node labels come out 4 px high, too small to read. **Panel Options → Font Options → Minimum Label Size (px)** sets the smallest size node labels, link value labels and port labels are drawn at on screen.

- **What changes.** When the map is drawn so small that a label would come out below the minimum, the label is drawn in a larger font, up to the one that makes it the minimum size on screen (to within a fraction of a pixel). A node's box grows with its label, and a value label's pill with its text. A label that is already the minimum size or larger is not changed, so a map drawn at full size looks exactly as it does without the option. With the default sizes (node 10, link 7) and a minimum of 9 px, node labels change only when the map is drawn below 0.9 of its size, and link labels below 1.29.
- **It never covers anything.** The map is laid out as without the option, every label at its own size; then each label grows only where it has room. A label that grows keeps clear of every other label, node and ✕ badge, by at least a screen pixel, and stays inside the panel. From 1.8.15 it also keeps clear of the other links: their lines, their arrowheads, the point where their two colors meet, and their ends. To make room, a value label moves along its half of its link, and a port label moves along its link by up to its own length, away from its node; a node's labels move out of the way as its box grows. A label with room for part of the way grows as far as it fits; one with no room at all is drawn at its own size, where it is without the option. So the option never adds an overlap, or a label cut off at the panel's edge, that the map doesn't have without it.
- **Each link stays readable (1.8.15).** A link's two value labels are drawn at one size: they grow together, and when one has no room left, the other grows on to no more than 1.18 times that one's size, so the two still read as one size. A value label may still grow over its own link's arrowheads and the point where its two colors meet, so it isn't drawn smaller for them. The one arrowhead of a one-way link is different (1.8.18): a label that grows or moves keeps off its tip, because without the tip you can't see which way the traffic runs. Where it can, the label moves back along the link and grows there. A label that Label Offset already puts over the arrowhead still grows where it is. And a link's value labels together leave a piece of its line showing between its nodes, at least 6 px long, or one arrowhead long where that is more, so the link's color can still be read; a node that grows beside them stops where the line would show less. A link too short to show that much with its labels at their own size is drawn as before. Since 1.8.18 this also holds where a label covers a sharp bend, where a port label pushes a value label along the link, and where Label Offset puts a value label far past the end of its link. A port label keeps to its own line: as it grows it keeps clear of the other pieces of its own link past a [VIA](links.md#vias-waypoints), a grown value label doesn't come between it and its line, and where it would stray toward another link it stays on its line and moves the value label at its end along the link instead. Before 1.8.15 a grown value label could sit on a neighbouring link's arrowhead, and the two values of one link could come out at two sizes ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #761](https://github.com/allamiro/grafana-network-weathermap-ng/pull/761)).
- **Tight panels.** On a panel much smaller than its map, there isn't room for every label to reach the minimum, and some stay smaller: usually the labels in the busiest spots, such as two value labels where two links leave the same node, a node whose port and value labels sit right beside it, or a short link whose value labels would cover its line. Labels of one kind are kept to about the same size: a node label, value label or port label is held to 1.25 times the size of the smallest of its kind that grew, so a label with room isn't drawn beside a neighbour half its size. Port labels can end a little outside that from 1.8.15: one that sits as near another link's line as its own has almost no room and no longer holds the others back, and one that grows on last, after everything else has stopped, can come out slightly over. In a default 12 × 8 panel, a 600 × 600 tree of six switches draws its node labels at 6.6 or 8 px on screen in 1.8.15, its value labels between 4 and 5 px and its port labels between 2.8 and 3.7 px, up from 4 (node labels) and 2.8 (link labels); one port label there has no room and stays at 2.8 px. 1.8.14 drew the same map's labels a little larger (node labels 7.7 px, value labels 4.4 to 5.3 px, port labels 3.8 to 4.5 px), before the labels kept clear of the other links and left each link's line showing. To give them room, make the panel taller, make the Viewbox smaller, or hide labels you don't need in [Layers](#layers-hide-what-you-dont-need-right-now).
- **What it follows.** The panel's size, the Viewbox, the timeline bar's height and the zoom, including a viewer's own zoom: zoomed out, the labels stay readable while the map gets smaller. Resizing the panel back up returns every label to its own size. The sizes are worked out once for each view of the map, not on every hover.
- **Placement.** The ✕ badges of a down link are placed as without the option, and labels grow round them. The [compact legend](#the-legend-on-narrow-panels) docks clear of the larger node boxes, and zone labels keep clear of the larger labels. A label that [moved clear on its own](links.md#labels-that-move-clear-on-their-own) grows from the spot it moved to, and from 1.8.15 it isn't grown back onto the line or arrowhead it moved off. Value labels that **Label Collision Avoidance** placed keep their spots.
- **What it doesn't change.** The saved font sizes, which stay as set (Node Font Size, Link Font Size, a node's own font size). A label you hide stays hidden, and a node with a hidden or empty label keeps its box. Zone labels, the legend and the tooltips have their own sizes. **Export SVG** saves the labels as the editor preview draws them.
- **Off.** `0` turns it off: labels shrink with the map.

Saved maps don't change: a map saved before the option has no `minOnScreen` key, which reads as off, and nothing writes the key until someone sets it. The editor shows those maps a **Use 9 px** button under the option. New maps save `"minOnScreen": 9`.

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
| **Show Zones** | The boxes drawn around groups of nodes, and their labels. See [Zones](zones.md). |
| **Show Link Type Markers** | The letter marker on each link that has a [link type](links.md#link-types). Their line style and legend row stay. |

All five are **on by default**, and a map saved before this option existed keeps every label — absent means visible.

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

A reading is **missing** when the query behind it failed, when it returned no series for the binding, or when the bound series has no real sample in the time range (all `null`). **Panel Options → Link Options → Missing Data Shows As** picks how the map draws it. It sits with the link options, but it governs node status too:

| Choice | A missing link value | A missing status (link or node) |
|---|---|---|
| **Unknown** (new maps) | Grey, short-dashed line with a **no data** label | **Unknown**: links grey and short-dashed; nodes get a grey dashed outline and a **?** badge |
| **Down** (maps saved before 1.8.0, while the queries return data) | The color scale's color for `0`, with **n/a** (`0` for an all-null series) | **DOWN**: red dashed line and ✕ badges; the node's Status Down color and ✕ badge |
| **Lowest threshold** | The lowest threshold's color in the link's color scale (its [scale profile](#scale-profiles-mixed-traffic-and-optical-maps), if it has one), with **n/a** | **Up**: no status color |

Unknown never relies on color alone. Next to DOWN it has a shorter dash (`4 4` against `8 4`), a **?** badge instead of ✕ on nodes, no ✕ badges on links, and **no data** instead of **DOWN** on the labels. Unknown links don't blink or animate. Screen readers hear "Edge, unknown" for a node and "Core to Edge, status unknown, no data" for a link. The grey is the theme's disabled text color, adjusted where needed so the line keeps at least 3:1 contrast against the map's background.

- **Status beats missing data.** A status query that reports down is DOWN in every choice. A link whose status is unknown but whose traffic query works keeps its values, drawn grey and dashed.
- **Tooltips.** Hovering an unknown link or node shows a row for each reading that is unknown, named after it: **Status: No data since 14:32** for a node's or link's status, or **at Edge: No data since 14:32** for a link side (its direction label, when it has one). The time is that of the binding's last real sample; the row says **No data in the selected range** when there is none. If the data source goes down while the dashboard is open, the time is the last sample the panel received. A status series that came back with text that is no [status word](links.md#link-status-up-down) says what it holds instead, such as **Status: unrecognized value "degraded"**. A node tooltip appears for an unknown node even without tooltip metrics.
- **Status legend.** With **Show Status Legend** on, the legend gains an **Unknown** row while something on the map is unknown, and only then. It gains a **Degraded** row the same way while a link is [degraded](links.md#degraded-links-status-mappings).
- **A series that stops reporting** part-way through the range is not missing: the map shows its last real sample, as it always has, and so does the timeline after the series' last sample. Telling a stopped series from a slow one needs the query interval, which some data sources don't report.
- **Before a series starts.** With the [timeline](#timeline-slider) scrubbed to a time before a series' first sample, **Unknown** has no reading there: the node, the link's status or the link side is unknown, and the tooltip says **No data before 14:16**, when the series starts. **Down** and **Lowest threshold** show the series' first sample there, as maps did before 1.8.0.
- **A second reading from a failed query** (see [Second reading](links.md#second-reading-two-values-per-side)) reads **n/a**, except under **Down**.
- **Down keeps the old behaviour exactly,** including reading the frames a failed query still returned. Use it where a series vanishing *is* the outage, as with Prometheus exporters that stop reporting when the device dies.
- **Overrides.** A link (in **Link Status**) and a node (in **Status**) can each set their own **Missing Data Shows As**. **Panel default** follows this option.

Saved maps don't change while their queries return data: a map saved before the option has no `missingData` key, which reads as **Down** whenever the panel's queries return any data, nulls and text included. Only when they return no data at all (every query failed, or came back with no frames or only empty ones) does such a map draw its missing readings as **Unknown**: nothing came back to say the network is down. A map that picked **Down** stays Down then too. Nothing writes the key until someone picks a choice. The editor says this under the option on those maps, with a **Use Unknown** button. New maps save `"missingData": "unknown"`.

---

## Timeline Slider

Enable **Timeline Slider** to add a scrubber at the bottom of the panel. Drag it to move through the selected time range and see **the map as it was at that moment**: link values, node status and tooltip metrics.

- A **timestamp label** shows the selected time.
- The **Live** button returns to the latest/aggregate value.
- When the time range ended in the past (an absolute range, or one like `now-2h` to `now-1h`), nothing on the map is live: at rest the label reads **Latest in range**, and the button is called **Latest**.
- A table with no time column, such as a Table-format SQL query or an Infinity table, has no history: it shows the same value at every moment as it does at rest.
- A first column of whole numbers counts as a time column only when it holds two or more epoch-millisecond timestamps in order, oldest or newest first (as Infinity can return them). An ID column first, such as `ifIndex` in an SNMP table, is not one, so that table also shows its value at rest.
- Off by default; enabling it changes nothing until you scrub.

Perfect for **incident retrospectives** (replay an outage), **trend analysis**, and comparing **peak vs. baseline** periods.

With [Signed Values](#signed-values-optical-levels-dbm) on, scrubbed link values keep their sign, and a time with no sample yet shows **n/a** (not `0`). On a map that shows [missing data as Unknown](#missing-data-shows-as), a time before a series' first sample is no reading for every link and node: it shows as unknown, with **No data before** the first sample in the tooltip.

The map is drawn in the space above the bar, so the bar never covers the nodes and links at the bottom of the map. Without the slider, the map fills the whole panel.

---

## Animation (traffic flow)

The **Animation** section turns on metric-driven **moving dots** along links, showing traffic direction and intensity. It is **off by default** and changes nothing until enabled.

| Option | Default | What it does |
|---|---|---|
| **Enable Traffic Animation** | Off | Master switch for all link animation. |
| **Pause In Edit Mode** | On | Freezes animation while editing the panel. |
| **Show Animation Legend** | On | Built-in legend, on a panel with animation on. While animation is paused for reduced motion or the timeline, it shows only the ✕ row. |
| **Max Animated Links** | 100 | Hard cap on simultaneously animated links (large-map safety). |

Viewers whose system asks for reduced motion see no movement, whatever these options say. Individual links can also opt in or out via the link editor. See the full guide — data sources, PromQL, speed/density mapping, down-link behavior — in [Traffic Animation](animation.md).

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

This switch applies to links on the default Color Scale. To mix signed optical links into a traffic map, leave it off and put the optical links on a [scale profile](#scale-profiles-mixed-traffic-and-optical-maps) with its own Signed Values switch.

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

Define the **Color Scale** — a list of `threshold → color` stops. Depending on **Color Scale Mode**, thresholds are matched against utilization **percent** or the raw **value**. The legend reflects these bands; it sits at the top left unless you move it with **Scale Position X/Y** (**Scale Options**). Where it doesn't fit, on a smaller panel for example, it is drawn the least distance away that keeps it inside the panel and above the timeline bar; the saved position doesn't change. Thresholds above 100% are supported for oversubscribed links.

A new map starts with the five thresholds the demo dashboards use (`0` green, `40` yellow, `60` orange, `80` red, `95` dark red) in a smaller legend, 30 × 120 px. Maps saved before keep their own scale. **Clear All** in the **Color Scale** section asks before it removes every threshold. A scale with no thresholds draws only its **Scale Title**; with the title empty too, no legend is drawn. With **Scale Font Color** on *Auto*, the legend text takes a color that reads on the panel background, and the swatch shows that color; pick one to override it, and **Reset to Auto** to go back.

Each threshold colors values **at or above** it, up to the next one; a value below the lowest threshold keeps the plain link color. Thresholds can be negative in Absolute Value mode, which is how optical maps work: `-100 → red`, `-41 → orange`, `-36 → green`, `0 → purple`. With [Signed Values](#signed-values-optical-levels-dbm) on, the legend lists the bands low to high and reads `-41 dBm to -36 dBm`, with the top band as `≥ 0 dBm`.

### Hiding the legend

Turn **Show Scale Legend** off, at the top of the **Color Scale** section, to take the legend off the map and give its room back, on a small screen for example. The links keep their colors: the thresholds are not touched. It hides the whole color legend, the compact one on a narrow panel and the blocks of any [scale profiles](#scale-profiles-mixed-traffic-and-optical-maps) included. To hide one profile's block only, turn off that profile's **Show in Legend**. The legend's title, size, position and fonts (**Scale Options**) are kept for when you turn it on again.

The status legend (**Panel Options → Status Legend**) and the [animation legend](#animation-traffic-flow) have their own switches.

### The legend on narrow panels

The legend keeps a fixed size while the map shrinks to fit its panel. On a narrow panel, it would cover much of the map. When the panel is **narrower than 700 px** and **narrower than the map's Viewbox Width**, the legend turns compact:

- Each legend block is one horizontal bar of its bands. Under the bar, each band's start value marks where it begins, and in percentage mode `100%` marks the end. A unit every value shares is written once, on the last label (`-100  -41  -36  0 dBm`). A label that would run into another is left out. A screen reader reads each band's full range, as the full legend writes it. A mouse pointer resting on a band shows it too. On a touch screen, widen the panel or open it with **View** to see the full legend with every range.
- The legend sits at the corner or edge of the panel nearest its **Scale Position** where it covers no node. It doesn't push another overlay onto a node either, when it can. It stays above the timeline bar, and keeps clear of the animation legend, the status legend and the timestamp when it can. On a map drawn with empty space above and below it, it goes there rather than over the map.
- Outside edit mode, a status or animation legend that would cover a node moves to a spot clear of the nodes and their labels, or failing that, of the nodes alone. These legends also keep off the places where a link turns: a waypoint bend or a VIA point. When there is no such spot, the legend folds behind a **Legend** button, placed where the button covers no link or label if it can. Select the button to show the legend. Select it again, or press **Escape**, to hide it. The color scale folds only when every spot it could take covers a node; over a link's bend it still shows. In edit mode every legend stays shown, so you can arrange it.
- The legend has the panel's background color behind it, so its labels read over links and icons. A **Scale Background** color, where set, is used instead.
- [Scale profile](#scale-profiles-mixed-traffic-and-optical-maps) blocks stack below the default block, in the same place. A stack that would cover the animation legend, the status legend or the timestamp ends above it instead, when its first block fits there. A stack too tall for its room scrolls with the mouse wheel or by touch. Once **Tab** has moved to it, the arrow or Page keys scroll it too.

The size, font and position settings apply to the full legend. A wide panel, and a map shown at (or wider than) its Viewbox Width, keeps the legend exactly as set. Edit mode follows the same rule, so a narrow edit preview shows the compact legend; widen the preview to see the full one.

---

## Scale profiles (mixed traffic and optical maps)

The Color Scale, Color Scale Mode, Scale Unit and Signed Values above apply to the whole panel. A **scale profile** is an extra, named color scale that individual links can use instead, so one map can show:

- traffic links colored by utilization **and** optical links colored by receive power in dBm;
- optics with different budgets side by side, each with its own thresholds: LR and ZR, or PON class B+ and C+.

Each profile has its own **Scale Mode** (Percentage or Absolute Value), **Scale Unit**, **Signed Values** switch and thresholds, plus a **Legend Title** (its name if blank) and a **Show in Legend** switch.

**Set one up:**

1. Under **Scale Profiles** (below Color Scale), click **Add Scale Profile**, or **Duplicate Default** to start from the panel scale. Open the profile and give it a name such as `Optical Rx`.
2. For receive power: **Scale Mode** = Absolute Value, **Scale Unit** = `dBm`, **Signed Values** on, and thresholds such as `-100` red, `-41` orange, `-36` green, `0` purple. A profile always applies its thresholds low to high.
3. In **Links**, pick an optical link and set **Link Options → Color Scale** to the profile. Set its **Link Units** to `dBm` too. The select appears once the map has a profile.

A link on a profile takes its side colors, its label sign and its no-data handling (`n/a` in the plain link color on a signed profile) from the profile. Its bandwidth, its status (**DOWN**), the number and speed of its animation dots, and the dynamic stroke work as before; the dots take the profile's colors. On a profile in Absolute Value mode, a link shows its value even with **Toggle all as Percentage** on, since a percentage of an optical level means nothing; the link editor greys out its **Show Throughput as Percentage** switch. A signed profile's link shows no Bandwidth or Throughput rows in its tooltip, like a link on a signed panel.

**Legend:** the legend shows the scales the links use. The default block stays where it is while at least one link uses the default scale; when every link is on a profile, it is left out, since its colors would match no link. Each profile that at least one link uses gets its own block below it, in one column, with the same width, fonts and colors, its own title and its own unit. Profile blocks are compact: every band is one label high. While profiles are in use, the column has a backing in the panel background color, so links under it don't cross its text. A profile no link uses, or with **Show in Legend** off, adds no block, and with [**Show Scale Legend**](#hiding-the-legend) off there is no legend at all. The column stays inside the panel and above the timeline bar and the animation legend: when it doesn't fit below the legend position, it scrolls, with a thin scrollbar, and its top or bottom edge fades while blocks are hidden past it. A column that scrolls can be reached with **Tab** and scrolled with the arrow or Page keys. If the legend is placed so close to the bottom or right edge that not even one block fits, the column moves up or left until the first block does. A long profile title is cut with an ellipsis; hover over it to read it in full. The legend is an overlay outside the map's SVG, so **Export SVG** doesn't include it (for the default block either).

**Units:** a link on a profile in Absolute Value mode that has no **Link Units** of its own reads in the profile's **Scale Unit**, then the panel's Default Link Units: its value labels, its tooltip rows (including extra metrics without units of their own) and the tooltip graph. So an optical link on a `dBm` profile reads `-26.4 dBm` without setting its units; the link editor says so under **Link Units** (*From profile (dBm)*).

**Deleting a profile** that links use asks first in a dialog (*Delete "Optical Rx"? 4 links go back to the Default scale.*), then puts those links back on the default scale. Each segment of a VIA chain has its own Color Scale setting, so set a profile on every segment. A link whose profile is missing, for example after editing the JSON by hand, also uses the default scale, and its Color Scale select reads **Missing profile**.

**Not per profile:** **Value Display Mode** (Last, Min, …) still applies to every link on the panel.

Maps without profiles are unchanged: every link uses the default scale, which is the Color Scale, Color Scale Mode, Scale Unit and Signed Values above. Nothing is migrated or rewritten.

---

## Tooltip settings

Customize the hover tooltip: **font size**, **text/background colors**, **A and Z side line colors**, and whether the mini graph scales to bandwidth.
