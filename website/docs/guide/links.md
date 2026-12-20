# Links

A **link** connects two nodes and visualizes the traffic between them. Each link has two **sides** — **A** and **Z** — so it can show bidirectional flow (A → Z outbound, Z → A inbound).

Open **Panel options → Links**, select a link from the dropdown, or click **Add Link**.

**Add Link** needs two nodes on the map. It joins the node selected in the node editor (else the last node) to the nearest node it isn't linked to yet, along a line that passes no other node; change either end with **A Side** and **Z Side**. A [VIA](#vias-waypoints) takes one link in and one out, so a new link doesn't start or end at a VIA that already has them. **Delete Link** and the section's **Clear All** ask before they delete anything.

---

## Link name

Give a link a **Link Name** (at the top of its options, e.g. `VPN tunnel 1`) when its ends alone don't say which link it is, as with two tunnels or two circuits between the same pair of nodes. The tooltip's header then shows the name instead of `CORE-A → CORE-B`, the link's screen-reader name starts with it (`VPN tunnel 1, FW to TGW, …`), and the link list shows `VPN tunnel 1 (FW <> TGW)`. Leave it empty to name the link by its ends, as before. Template variables (`$site`) work in it. A link through [VIAs](#vias-waypoints) takes the name of its first segment.

---

## A / Z sides and endpoints

- **A Side** / **Z Side** — the two nodes the link connects.
- Each side has its own query, bandwidth, anchor, and labels, so inbound and outbound can be independent.

**Anchor Point** controls where the link attaches to a node (Center, Top, Bottom, Left, Right) — useful for routing links cleanly around a busy map.

![Link editor: A and Z side options with queries and bandwidth](../img/getting-started/06-link.png)

*The full per-side form: side node, side query, fixed bandwidth (10 Gbps here), label offset, anchor point, dashboard link, port label, and direction label.*

---

## Queries and bandwidth

For each side:

| Field | Purpose |
|---|---|
| **Side Query** | The series whose value drives this side's color/label (e.g. bits sent). |
| **Second reading** | Optional: a second series shown after the first on this side's label (see [Second reading](#second-reading-two-values-per-side)). |
| **Bandwidth #** | A fixed capacity (e.g. `20000000000` for 20 Gbps) so utilization can show as a percentage. |
| **Bandwidth Query** | Use a series for capacity instead of a fixed number (e.g. interface speed). |

With bandwidth set, the tooltip and coloring can express **throughput %** (current ÷ bandwidth), which is how the color scale bands are matched by default.

**A limit that isn't bandwidth.** The same fields work for any reading against a limit: a BGP session's prefixes against its max-prefix limit, sessions against a licence. Put the limit in **Bandwidth #** and name it in the link's **Capacity Label** (e.g. `Max-prefix limit`): the tooltip then calls the row by that name instead of **Bandwidth**, and the share **Used (%)** instead of **Throughput (%)**. The coloring is the same either way.

Type **Bandwidth #** in the same unit as the side's value, the link's [Link Units](#units-and-decimals). The field ends in that unit when it has a symbol, such as `bps`, `%` or `B/s`. Once you type a bandwidth, and the side has no **Bandwidth Query**, a hint under the field shows the number as the tooltip will, for example `= 20 Gb/s`. With Link Units set to *Percent (0.0-1.0)* the field says `fraction (0–1)`: type `1` for 100%.

![Hover tooltip showing usage, bandwidth and throughput percent](../img/getting-started/08-view-tooltip.png)

---

## Units and decimals

- **Link Units** — a per-link unit formatter (bps, Bps, packets/s, dBm, …). Falls back to the panel's **Default Link Units**.
- **Link Value Decimal Places** (panel option) — fixes the number of decimals on all link labels; leave blank for automatic precision.
- **Bandwidth Decimals** — the decimals of this link's tooltip **Bandwidth** row and of the bandwidth hint under its fields, e.g. `2` so a 1.25 Gb/s tunnel doesn't read `1.3 Gb/s`. Leave it empty to follow the panel's.

Link values are treated as throughput by default: a negative reading shows as `0`. For signed readings such as optical receive power in dBm, turn on the panel's [Signed Values](panel-options.md#signed-values-optical-levels-dbm) option **and** set **Color Scale Mode = Absolute Value** (otherwise thresholds are still matched against a percentage of bandwidth). Labels then keep the sign (`-23 dBm`), thresholds can be negative and are matched against the reading itself, and a side with no data shows `n/a` in the plain link color instead of looking like a reading of `0`.

## Color scale (scale profiles)

**Link Options → Color Scale** picks the color scale this link is colored by. **Default (panel scale)** is the panel's Color Scale; any other choice is one of the map's [scale profiles](panel-options.md#scale-profiles-mixed-traffic-and-optical-maps), for example an `Optical Rx` profile in dBm on an otherwise traffic map. The select appears once the map has at least one profile.

The profile decides the link's side colors, whether its values keep their sign, and how a side with no data looks. Bandwidth, link status and the animation dot count don't change. Choosing **Default (panel scale)** removes the setting from the link. On a profile in Absolute Value mode the link always shows its value, so **Show Throughput as Percentage** is greyed out for it, and a link without its own **Link Units** reads in the profile's Scale Unit.

Each segment of a VIA chain is a link of its own with its own **Color Scale**. Adding or removing a VIA keeps the profile on every segment, but if you change it later, set it on each segment of the chain.

## Second reading (two values per side)

A side can show a second value after its first, on the same label: `-23.1 dBm, 4.20 Gb/s` for receive power and traffic, Tx and Rx power, or RSSI and SNR on a radio link.

1. Under **A Side Options** / **Z Side Options**, pick a series in the side's **Second reading** field, just below the side's query. The field is named by the side's **Direction Label**, else by its node: **Second reading at CORE-A**. A saved series the data no longer returns shows with a `(no data)` mark in front.
2. Under **Link Options**, set **Second reading units** (for example `bits/sec` next to a dBm link). Left empty, the second reading uses the link's own unit (**Link Units**, or its scale profile's unit), and the editor names that unit under the field.
3. Optionally, give it a **Second reading label**, such as `Traffic`. The tooltip row and screen readers use it; empty says *Second reading*.

The second reading is text only, drawn a little dimmer than the first (never below 4.5:1 contrast against the label). The color, the sign and the `n/a` look of a side all come from its first reading, through the link's [color scale](#color-scale-scale-profiles). The second reading always keeps its sign, is never shown as a percentage, and shows `n/a` on its own when its series has no data. The tooltip lists it in its own row (`Traffic - at CORE-A: 4.2 Gb/s, at CORE-B: 1.5 Gb/s`), and on the [timeline slider](panel-options.md#timeline-slider) both readings follow the scrubbed time. A down link still reads `DOWN`. Clear **Second reading** to go back to one value; clearing the last one also clears its unit and label.

Two readings make each label's pill wider, so on a dense map neighbouring labels crowd each other. A label that lands on another one [moves to a clear spot on its own](#labels-that-move-clear-on-their-own), which can be further along the link than you want it. To spread the labels along their links first, turn on **Panel Options → Label Collision Avoidance**, or place them yourself with each side's [Label Offset](#labels-and-label-offset).

!!! tip "A reading worked out from two series (span loss = Tx at A − Rx at Z)"
    Build it as a query and pick the result as the second reading. Grafana's server-side Expressions (`$A - $B`) work with any backend data source, and the **Add field from calculation → Binary operation** transformation works with every data source. The result is an ordinary series, so it also follows the [Value Display Mode](panel-options.md#value-display-mode) and the timeline. Subtracting point by point before the panel reduces the series is what gives the true worst span loss under **Min**, **Max** or **95th Percentile**.

---

## Labels and label offset

- **Label Offset** — slide the value text along the link (0–100%). Handy when two labels overlap.
- **Port Label** — a per-side interface name (e.g. `ge-0/0/1`) rendered next to the link at 25% from each endpoint, rotated to follow the line.
- **Port Label Offset %** — slide a port label **along the link axis** (−50…50). `0` (default) keeps the position above; positive moves it toward the midpoint, negative toward the node.
- **Port Label Distance** — move a port label **perpendicular to the link line** (−30…60 px). `0` (default) keeps the current distance; positive pushes it further from the line, negative brings it closer or across. Between the two you can lift a label clear of a node icon, an arrow, or a parallel link.

Port labels on [parallel links](#parallel-links-link-offset) don't need a Port Label Distance when **Panel Options → Port Labels Outside Parallel Links** is on: see there.

**Positioning a port label:**

1. **Edit** the panel → open **Links** and select a link from the dropdown.
2. Under **A Side Options** / **Z Side Options**, set the **Port Label**, then use the two sliders: **Port Label Offset %** (along the link) and **Port Label Distance** (away from the link).

    ![The A Port Label Offset and Distance sliders in the link editor](../img/getting-started/port-label-offset-option.png)

3. **Save** the dashboard — the label sits where you placed it.

!!! tip "Label overlapping a node?"
    Port labels sit ~25% from each endpoint. A port or value label that would be drawn under its own node's box or icon is moved along the link where there's room, on bent [waypoint](#waypoints-polyline-links) links too, only as far as it takes to clear that node; a label already clear keeps its place. A label under another node, on another label or on another link's arrowhead or line [moves clear too](#labels-that-move-clear-on-their-own), where a clear spot is near. On a dense map with no such spot it can still overlap: nudge **Offset %** positive (toward the midpoint, away from the node) and/or **Distance** to lift it off.

!!! tip "Too many labels to place individually?"
    On a really dense map, positioning every label one by one is the wrong tool. **Panel Options → [Layers](panel-options.md#layers-hide-what-you-dont-need-right-now)** switches whole categories — port labels, value labels, node labels — off for the panel and back on again, without deleting anything.

![WAN map with port labels and direction labels on links](../img/use-cases/wm-wan-utilization.png)

*Port labels (interface names near each endpoint) and value labels on a live WAN map — from the [demo dashboards](use-cases.md).*

### Labels that move clear on their own

A label is drawn where its settings put it unless something there would hide it. Since 1.8.9 the panel looks at every value label and port label, and moves only the ones that are:

- under a node's box or icon;
- on another label;
- on another link's arrowhead;
- on another link's line. A value label is drawn over the lines, so for it only a line that runs alongside its own link counts, not one that crosses it.

Such a label moves the least distance to a clear spot, along its own link first and then beside it. A label that is clear stays exactly where it was. There is no setting for this, and it is separate from **Panel Options → Label Collision Avoidance**, which only spreads overlapping value labels along their links.

- **A moved value label stays by its own link (1.8.14).** The nearest clear spot can be well away from the line: on a short link it is often straight out from the node, where the value reads as a neighbour's. A value label that would end more than one label height from its own line, or nearer another link's line or arrowhead than its own, looks again for a clear spot within that distance and nearer its own line than any other. With no clear spot there it takes the spot it overlaps least, if that covers no node and no other label; otherwise it keeps the clear spot further off. So where a node, an icon and other labels take every spot beside a link, its value can still sit a little more than a label height from its line ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #781](https://github.com/allamiro/grafana-network-weathermap-ng/pull/781)).
- **A port label stays by its own line.** It is read as the label of the line it is nearest, so it never crosses another link's line to get clear and never takes a spot as near another link's line or arrowhead as its own. With no such spot it stays where it is.
- **After a bend (1.8.15).** On a link through [waypoints](#waypoints-polyline-links) or [VIAs](#vias-waypoints), the value label after the bend is laid out back from the link's own arrowhead, along its own piece of the link, where there is room.
- **A refresh that changes only digits moves no value label.** A value label's place is worked out with every digit taken as wide as a 0, so new digits leave it where it was, as long as there are as many of them. From 1.8.15 that also holds for a value label that was moved off its own node.
- **While you drag** a node or a waypoint in the editor the labels hold still. They are cleared when you drop it.

To put a label somewhere else, use its **Label Offset** or the port label sliders above: a label you place in a clear spot stays there.

---

<a id="direction-labels-inbound-outbound"></a>

## Direction labels

By default the tooltip names each value after the end it was measured at: the A side's reading is `at <A node>` and the Z side's is `at <Z node>`, for example `Usage - at CORE-A: 1.2 Gb/s, at CORE-B: 3.4 Gb/s`. Every row (Usage, Bandwidth, Throughput, the extra metrics) and the graph legend use the same names and list the A side first, then the Z side, whichever half of the link you hover. The tooltip's header names the two ends, `CORE-A → CORE-B` on the A half and `CORE-A ← CORE-B` on the Z half, or shows the link's [name](#link-name) when it has one. A link through [VIAs](#vias-waypoints) names its real end nodes, in the header too. In the rows, a node without a label reads `A side` or `Z side`.

Set an explicit **Direction Label** per side (e.g. `TX-UPLINK`, `RX-DOWNLINK`, `To WAN`) and the tooltip uses your wording instead. Leave a field blank to name that side after its end; the empty field shows that name. On a link through VIAs, set the A side's label on the chain's first segment and the Z side's on its last: those are the sides the tooltip reads. The help on a tooltip metric's **A Side Query** and **Z Side Query** shows the name the tooltip uses and where to change it.

---

## Arrow meeting point

The two directional arrows meet at the midpoint of a link by default. Use the **Arrow Meeting Point (%)** slider (Link Options) to shift where they meet — lower values move the junction toward the **A** side, higher toward **Z**. Great for asymmetric links and for maps that use VIAs.

---

## Waypoints (polyline links)

By default a link is a straight line. Add **waypoints** (Link Options → **Waypoints (Polyline)**) to draw it as a **polyline** — one logical link bent through any number of intermediate points, without splitting it into segments the way [VIAs](#vias-waypoints) do. Ideal for routing many links around each other or tracing a real geographic path on a map background.

![Three links routed through waypoints around the WAN map](../img/getting-started/polyline-waypoints.png)

*The WAN demo with three polyline links: the DFW site link curving out to the right so it stays clear of EDGE-1's other downlink, the NYC link arced through two bends tracing a geographic-style path, and the INET uplink routed around the top-right corner — each still one logical link with its own queries, labels, and arrows. The two CORE trunks alongside them use [Link Offset](#parallel-links-link-offset) rather than waypoints, which is usually the right tool for a pair that shares both endpoints. Try it locally with the `WAN Demo — Polyline Links` dashboard in the [testing environment](https://github.com/allamiro/grafana-network-weathermap-ng/tree/main/testing).*

- **Create on the canvas** (edit mode): **right-click anywhere on a link** to insert a waypoint at that exact spot. (Double-click still inserts a [VIA](#vias-waypoints) — the two gestures coexist.) Or use **Add Waypoint** in the link form, which seeds one halfway toward the Z node; each waypoint is an X/Y coordinate in panel space, ordered A → Z, editable numerically for precision.
- **Edit directly on the canvas** (edit mode): every waypoint shows a circular **drag handle** — drag it to reshape the link live (grid snapping applies; the drag keeps tracking even if your cursor leaves the panel), release to save. **Right-click** a handle to remove that waypoint. Keyboard: focus a handle with Tab, nudge with **arrow keys** (Shift = 10 px), remove with **Delete**.
- **Corner Radius** (shown once waypoints exist) rounds each bend with a smooth curve — `0` keeps sharp corners; the radius clamps automatically so neighboring bends never overlap.
- **Space your bends at least twice the Corner Radius apart.** Each bend's radius is capped at half the length of the shorter adjoining segment, so two waypoints 30 px apart can only round to 15 px however high the slider goes. If a corner looks squarer than you asked for, the neighbouring bend is too close — move it out rather than raising the radius.
- Everything follows the drawn path by **arc length**: both directional halves, the arrowheads (which rotate with the segment they sit on), the value labels, the [arrow meeting point](#arrow-meeting-point) percentage, port labels, and [traffic animation](animation.md) dots — which travel around the bends.
- **Link Offset (parallel links)** combines with waypoints: the whole polyline shifts sideways, keeping its shape. See [Parallel links](#parallel-links-link-offset).
- **Gradient link coloring** follows the bent path too: the A→Z color ramp is measured by distance *along the line as drawn*, so the halfway color sits at the halfway point of the route, not of the straight A→Z axis. A link that bows well off its axis no longer squashes most of its ramp into the ends.
- An empty waypoint list is exactly the old straight link, so existing maps are unchanged.

### Step by step: bend a link

Everything below happens in **edit mode** (open the panel editor). Click any screenshot to enlarge it.

**1. Open the link.** In the panel options, under **Network Weathermap NG → Links**, pick the link from **Select a link**. Scroll down to **Link Options**.

**2. Add the bend points.** Press **Add Waypoint** once per bend. Each one appears as an `#n X` / `Y` coordinate pair in panel space, ordered A → Z. Type exact numbers here, or place them roughly and drag them on the canvas in step 4.

![The link editor showing Link Offset, the Waypoints (Polyline) coordinate list, Add Waypoint, and the Corner Radius slider](../img/getting-started/polyline-offset-editor.png)

*The link form for one LAG member: **Link Offset** `-14`, two waypoints at `(290, 175)` and `(610, 175)`, and **Corner Radius** `26`. The two settings combine — this member follows the shared bent route, shifted 14 px off it.*

**3. Round the corners (optional).** The **Corner Radius** slider appears as soon as the link has a waypoint. `0` keeps sharp corners; higher values curve each bend. The radius is clamped to half of each adjacent segment automatically, so neighbouring bends can never overlap however high you push it — which also means **bends closer together than twice the radius round less than you asked for**. For a `26` px radius like the demo below, keep consecutive waypoints (and the first/last waypoint from its node) at least ~52 px apart; if a corner comes out squarer than expected, widen the spacing instead of raising the slider.

**4. Shape it on the canvas.** Each waypoint draws a circular **drag handle**. Drag one to reshape the link live — the whole path follows as you move, and the change is saved once when you release (so it is a single undo step). **Right-click** a handle to delete that waypoint, or focus it with Tab and use the arrow keys (Shift = 10 px) and Delete.

![Three parallel bent links in edit mode, each waypoint showing a circular drag handle at the bend](../img/getting-started/polyline-waypoint-handles.png)

*Edit mode on the demo bundle: three drag handles at each bend, one per member. The handles sit on the line as drawn — including the Link Offset shift — while the coordinates they write back stay unshifted, so changing the offset never moves your waypoints.*

**5. Spread parallel links (optional).** To run more than one link along the same route, give each a different **Link Offset**. See [Parallel links](#parallel-links-link-offset) below.

!!! tip "Adding a waypoint without the form"
    **Right-click anywhere on a link** in edit mode inserts a waypoint at that exact spot, in the right position along the path. It is the fastest way to add a bend where you want it — then drag the handle to fine-tune.

---

## Parallel links (link offset)

To draw **multiple links between the same two nodes** without overlap, set a different **Link Offset (parallel links)** on each. The offset shifts the line perpendicular to its A→Z axis; arrows, labels, and coloring all follow the offset line. Zero (default) keeps the straight line.

This works on [polyline links](#waypoints-polyline-links) too: the **entire path** — bends included — shifts along that one axis, so the link keeps its exact shape and its arc length. That matters in practice, because it means every member of a parallel bundle keeps its arrows, value labels, and animation in step with the others, and a bend can never fold in on itself no matter how large the offset or how tight the corner. Waypoint coordinates are stored unshifted, so changing the offset never rewrites them — the drag handles move with the drawn line and keep editing the underlying points.

![Three parallel LAG member links between the same two nodes](../img/use-cases/wm-parallel-lag.png)

*A three-member LAG drawn with per-link offsets — each member keeps its own query, port label, and utilization %.*

### Port labels on parallel links

A port label sits on one side of its line, the same side on every link. On a pair spread with **Link Offset** (`-13` and `13`), the second link's label would land on the first link's line. Turn on **Panel Options → Port Labels Outside Parallel Links** and each port label of a link with a Link Offset goes to the side its offset moved the link to, the **outer** side of the pair: above the upper link, below the lower one. A label keeps its distance from its line, and **Port Label Distance** still moves it further out (positive) or closer (negative) from there. Links without a Link Offset are unchanged.

New maps start with the option on. Maps saved before the option existed have it off, so their port labels stay exactly where they are: some moved a label across with a negative Port Label Distance, which the option would undo. To use it on such a map, turn it on and set those distances back to `0`.

### A bundle on a bent route

The same LAG, routed around an obstruction through two shared waypoints. Each member keeps its own offset, so the three stay evenly spaced through both corners instead of converging:

![A three-member LAG bundle routed around a firewall pair through shared waypoints, animated](../img/use-cases/wm-polyline-offset.gif)

*`Link Offset` `-14` / `0` / `+14` on three links that share the same two waypoints and a `26` px corner radius. [Traffic animation](animation.md) follows each bent path, and because shifting a polyline preserves its length, all three members animate in step — the dashes stay aligned across the bundle the whole way round.*

To build it: give each link the **same** waypoints and corner radius, then a **different** Link Offset. Because waypoints are stored unshifted, you can copy the same coordinates to every member and let the offsets do the spreading.

The demo above ships as the `WAN Demo — Polyline Links + Link Offset` dashboard in the [testing environment](https://github.com/allamiro/grafana-network-weathermap-ng/tree/main/testing).

---

## Link status (up / down)

Give a link a **Status Query** so it can render as *down*:

- When the status value is below `1`, the link uses a configurable **down color** and a **dashed** stroke.
- A status query that returns text reads the status words `up`, `ok`, `online`, `true` and `yes` as 1 and `down`, `offline`, `false`, `no`, `fail`, `failed`, `failure`, `error` and `critical` as 0, in any case, as node status does ([Text status](nodes.md#status-coloring-node-health)). Any other text is no reading, so the link follows **Missing Data Shows As** (below): down on maps saved before 1.8.0.
- Optional **blink** animation draws attention to down links.
- While down, status rendering overrides gradient/flow-animation.
- Both sides are labelled **DOWN** instead of a stale throughput, and three static **✕ badges** mark the link, with or without [traffic animation](animation.md#down-links). On an animated link they take the place of the moving dots.

When the status has **no reading** (the query failed, returned no series, or the series is all `null`), the link follows **Missing Data Shows As**. With **Unknown** it is grey with a short `4 4` dash, has no ✕ badges and doesn't blink or animate; with **Down** it is DOWN as above, as it is on maps saved before 1.8.0 unless the panel's queries return no data at all (then those maps draw it Unknown); with **Lowest threshold** it reads up. The same choice covers a side whose traffic query has no reading: **Unknown** draws that side grey and dashed with a **no data** label. A side with no query isn't missing data and keeps its `n/a`.

**Missing Data Shows As** in the link's **Link Status** section overrides the panel's choice for this link; **Panel default** follows it. See [Missing data shows as](panel-options.md#missing-data-shows-as).

### Degraded links (Status Mappings)

A link can be up but not as it should be: a LACP bundle running on 3 of its 4 members, or a VPN tunnel whose loss is out of SLA. **Status Mappings** in the link's **Link Status** section give its status a third state, **degraded**, the way a node's Threshold Mappings give it colors.

Each mapping is a **Threshold (≥)** and a **State** (*Up*, *Degraded* or *Down*). The highest threshold at or below the status value wins, and a value below every threshold is down. **Add Mapping** starts with the usual three:

| Threshold (≥) | State    |
| ------------- | -------- |
| `0`           | Down     |
| `0.5`         | Degraded |
| `1`           | Up       |

A degraded link:

- keeps its utilization color, its value labels and its traffic animation, because traffic still flows;
- gets three **! badges** where a down link has its ✕ badges, placed by the same rules (clear of the value labels, nodes and other badges), so it reads as degraded without relying on color;
- gets an outline along both edges of the line, set off from it by a thin gap. The outline is the link's **Degraded Color** (amber, `#FF9830`, by default), darkened or lightened until it has 3:1 contrast with the map background. Where that color is too close to the line's own (the default scale's orange, at 60–80 %), the outline is near-white on a dark map and near-black on a light one instead, so it never disappears into the line;
- has no dash, no ✕ badges, no DOWN labels and doesn't blink: those stay DOWN's;
- is named "degraded" to screen readers, and adds a **Degraded** row (with the ! badge) to the status legend (**Panel Options → Status Legend**) while the legend is on, as it adds an Unknown row for [unknown](panel-options.md#missing-data-shows-as) links.

A link with mappings has a status row in its tooltip, with the value it was mapped from: `Status: Degraded (0.75)`, `Status: Up (1)` or `Status: Down (0)`.

A link without mappings reads as it always has: any value under `1` is DOWN. A status with **no reading** follows **Missing Data Shows As** with or without mappings; mappings only apply to a value. Text status words still read as `1` or `0`.

The status value is usually a ratio your query works out. Two examples from the demo dashboards, in PromQL:

```promql
# A LACP bundle: the share of its 4 members up. 1 up, 0.75 or 0.5 degraded, below that down.
lacp_members_up / 4

# A path with an SLA: the link status (1/0), less a half while the loss is 1 % or more.
link_status - 0.5 * ((path_loss_pct >= bool 1) or (link_status * 0))
```

---

## Primary and backup links (Link Role)

An idle backup path, a VPN tunnel that only carries BGP keepalives until the primary fails, looks like any quiet link, and a failover shows only as traffic moving from one link to another. **Link Role** in the link's settings marks the link as **Primary** or **Backup**:

- **None** (the default): drawn as always. Nothing is saved.
- **Primary**: drawn as any link. Its tooltip and accessible name say "Primary".
- **Backup**: drawn **muted** (its line, arrows, value labels, traffic dots and type marker at 40 % opacity) while it is idle, and at full opacity with a **blue halo** along its path while it carries traffic. On a line that is blue itself (a scale profile can be), the halo is near-white on a dark map and near-black on a light one, so it still shows.

A backup **carries traffic** while either side's value, as the link reads it (its [Value Display Mode](panel-options.md#value-display-mode), or the moment the timeline shows) and in the link's own units, is **greater than** its **Active Above**. Empty means `0`: any traffic at all. A side with no reading carries nothing, and a single-direction link reads its A side only. For a tunnel that is never quite idle, set **Active Above** above its keepalives, for example `1000000` (1 Mb/s) on a `bps` link.

A backup whose [status](#link-status-up-down) is DOWN or Unknown is drawn as such, at full opacity and without the halo, and its tooltip says just "Backup".

The tooltip gets a role row: `Role: Primary`, `Role: Backup, idle` or `Role: Backup, carrying traffic`; screen readers hear the same after the link's status.

The role is per link. Nothing ties a backup to its primary: each one is drawn by its own traffic. On a link with [VIAs](#vias-waypoints), set it on each segment.

---

## Traffic animation (per-link override)

When [traffic animation](animation.md) is available, each link has a **Traffic Animation** control:

| Value | Behavior |
|---|---|
| **Inherit** (default) | Follows the panel-level **Enable Traffic Animation** switch. |
| **Enabled** | Animates this link even when the panel switch is off. |
| **Disabled** | Never animates this link, even when the panel switch is on. |

Animation uses this link's existing A/Z values and bandwidths — no extra queries. Dots move A→Z for the A-side value and Z→A for the Z-side value; speed and density scale with utilization. See [Traffic Animation](animation.md) for the full behavior.

---

## Tooltip extra metrics

Add extra rows to the link's hover tooltip (errors, discards, drops, latency, …). In the link's **Tooltip Extra Metrics** section, **Add Metric** with a **Label**, an optional **A Side Query** and **Z Side Query**, and a **Units** formatter. These rows name each reading like the rest of the tooltip: your [direction labels](#direction-labels) when set, otherwise the end it was measured at.

A metric's **Scope** says what it is about. **Per side** (the default) is a reading for each direction, as above: `Discards - at CORE-A: 3 pps, at CORE-B: 0 pps`. **Whole link** is one reading of the link itself, such as a path's latency, loss or jitter, a BGP session's state or the members up in a bundle: the metric then has one **Query** and shows one row with no side, `Latency: 27 ms`. A metric saved with only a Z side query keeps it when you switch it to Whole link. Each metric can also set its own **Value Display Mode**; the default follows the [panel's](panel-options.md#value-display-mode). **Decimals** sets the metric's decimal places, e.g. `0` for a count such as BGP prefixes, so it reads `18`, not `18.0`; empty follows the panel's **Link Value Decimal Places**.

For a metric that reports a code, such as a BGP state (`6` = Established) or an SLA class (`2` = voice), **Add Value Mapping** for each code: a **Value** and the text it **Shows**. A reading equal to a mapped value shows its text (`BGP state - at RS1: Established`); any other reading shows the number, and no reading still shows `n/a`. The value is matched after the metric's Value Display Mode, so keep **Last** for codes: an average of codes is rarely one of them. Node tooltip metrics have the same fields.

---

## Link types

A **Link Type** says what kind of connection a link is: a fiber trunk, a copper patch, a power feed, a management cable. It is optional, and it is for the eye only: the plugin checks no cabling, enforces no compatibility and keeps no cable inventory. A rack view drawn with types still shows live port, cable and power state; it doesn't replace NetBox or a DCIM tool ([scope boundaries](use-cases.md)).

Pick one at the top of the link's **Link Options**. Each type lends the link a few defaults, adds a small letter **marker** on the line, and can add a row to the status legend ([below](#markers-legend-tooltip-and-screen-readers)):

| Link Type | Line | Direction | Value labels | Marker |
|---|---|---|---|---|
| **Network** | solid | two-way | shown | `N` |
| **Fiber** | dashed | two-way | shown | `F` |
| **Copper** | solid | two-way | shown | `Cu` |
| **Power** | solid | **one way, A → Z** | shown | `P` |
| **Management** | solid | two-way | **hidden** | `M` |
| **Storage** | dash-dot | two-way | shown | `S` |
| **Logical** | dotted | two-way | shown | `L` |
| **Custom** | solid | two-way | shown | first letter of its **Type Name** |

**None** (the default) is a link without a type, drawn exactly as before. Maps saved before 1.8.3 have no types, so they don't change.

![A rack drawn with link types: dashed Fiber trunks, Copper server runs and one-way Power cords, each with its marker](../img/use-cases/wm-rack-interactive-link-types.png)

*The Interactive Rack View demo: Fiber trunks are dashed, Copper runs and Power cords solid, and each cable carries its marker. Power cords run one way from the outlet because of their type alone.*

### What wins: the link's own settings, then the type, then the plain default

A type lends defaults; it never overrides what the link sets itself, and it is never copied into the link. Change a link's type later and only the defaults move.

1. **The link's own setting** wins: **Line Style** (Solid, Dashed, Dotted, Dash-dot), **Value Labels** (Shown, Hidden) and **Single Direction (A → Z)**.
2. Otherwise the **type's default** from the table above applies.
3. Otherwise the link draws as a link without a type: solid, labels shown, two-way.

**Line Style** and **Value Labels** start on **Type default (…)**, which names what the type gives; picking that choice again removes the link's own setting. **Single Direction** shows the type's direction until you flip it. On a Power link that you turn two-way, the editor says *Two-way: overrides the Power type* with a **Use type default** button that puts it back.

Some things are never the type's:

- **Color** is the link's status and utilization, as always. A **down** link keeps its down color and `8 4` dash, and an **Unknown** one its grey `4 4` dash, whatever its line style. A down link shows its ✕ badges instead of its marker.
- **Width** and **arrow shape** are the link's own (**Stroke and Arrow**). Every link saves its own width, so a type can't tell a width you chose from the default; the dash scales with the width instead.
- **Units** stay the link's (**Link Units**, or its scale profile's). Power readings come in watts, amps or kVA, so the type doesn't guess.
- The panel's **Flow Animation** replaces the line style with its moving dash while it runs.

The line style also works without a type: give any link a **Line Style** of its own.

### Markers, legend, tooltip and screen readers

- **Marker.** One per link (on a [VIA](#vias-waypoints) chain, on its first segment), drawn in the value labels' colors where it covers no value label, port label, node, arrowhead or other marker. A link with no clear spot goes without. With a [Minimum label size](panel-options.md#minimum-label-size) set, the labels grow first and the markers then keep clear of them as drawn, so a grown label never covers a marker. **Panel options → Layers → Show Link Type Markers** hides them all.
- **Legend.** With **Status Legend → List Link Types** on, the status legend lists each type the map uses, with its line, marker and name, under your status rows. A custom type gets a row per name. Links without a type add none.
- **Tooltip.** Hovering a typed link shows a **Type: Fiber** row under its ends.
- **Screen readers.** The link's accessible name says its type after its ends: *PDU-A to SRV-1, type Power, 310 W*.

On a link through VIAs, the type, Type Name, Line Style and Value Labels apply to every segment at once.

---

## Stroke and arrows

Under **Stroke and Arrow**:

- **Link Stroke Width** — line thickness.
- **Arrow Width / Height / Offset** — arrow geometry.
- (Panel-level) **Dynamic Stroke** can scale stroke width with utilization, and **Flow Animation** can animate dashes in the direction of flow.

---

## VIAs (waypoints)

A **VIA** is an intermediate bend point on a link — useful to route a link around obstacles or to represent a multi-hop path. VIAs use lightweight *connection nodes* under the hood: the link **splits into real segments** at each VIA, which is what you want when the bend represents an actual intermediate hop. If you only want to bend the drawn line, prefer [waypoints](#waypoints-polyline-links) — they keep the link as one logical unit.

![A link routed through three VIA waypoints](../img/use-cases/wm-multihop.png)

*One DC interconnect routed through three VIAs — exactly what double-click VIA editing produces.*

**Edit a VIA directly on the canvas (edit mode):**

- **Add** — **double-click** a link. A VIA is inserted at the link midpoint (the link splits into A→C and C→Z, preserving each side's query data). Each segment gets its own copy of the link's settings, so editing one segment's tooltip metrics or arrows leaves the other alone.
- **Move** — **drag** the VIA like any node.
- **Delete** — **right-click** the VIA; the two segments merge back into one link. The merged link keeps the link settings of the segment before the VIA (units, status query, tooltip metrics, …) and takes any setting that segment leaves unset from the segment after it, so a Link Units set only on the segment after the VIA isn't lost. Its arrows, **Single Direction** and **Arrow Meeting Point** come from the segment after the VIA.

A link through VIAs draws its arrows on the last segment only, the one that ends at a real node. Set **Arrow Width**, **Arrow Height** and **Arrow Offset** there (the other segments don't show them), and **Single Direction** and **Arrow Meeting Point** too: the other segments show those two, but only the last segment's take effect.

See [Interactions & Editing](interactions.md) for the full gesture reference.
