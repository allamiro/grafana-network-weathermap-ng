# Use Cases & Scenarios

End-to-end recipes that combine the options into real dashboards. Each assumes you've completed [Getting Started](getting-started.md).

!!! tip "Try every scenario live"
    Each recipe below has a ready-made **demo dashboard** with simulated enterprise traffic. From a checkout of the repo:

    ```bash
    npm install && npm run build
    cd testing && docker compose up --build
    ```

    then open `http://localhost:3101` → **Dashboards**. The data generator keeps producing realistic traffic (diurnal cycles, bursts, a periodically saturating link, a flapping device) for as long as the stack runs. The screenshots on this page are captured from those dashboards.

---

## 1. WAN link utilization (two sites)

**Goal:** show a core uplink between two sites, colored by utilization, with clear inbound/outbound labels.

![WAN utilization demo](../img/use-cases/wm-wan-utilization.png)

1. A new panel starts with two nodes and a link between them. Rename the nodes `SW-CORE` and `BKB-CARPINA` (or **Add Node**) and move them apart, by dragging or with **X** = `60` and `390`: the starter nodes sit 150 px apart, and two long labels leave no room between them for the value and port labels.
2. Use the starter link (or **Add Link**) with A=`SW-CORE`, Z=`BKB-CARPINA`.
   - **A Side Query** = the outbound direction A→Z — `SW-CORE`'s interface *bits sent*; **A Bandwidth #** = link capacity (e.g. `20000000000`).
   - **Z Side Query** = the reverse direction Z→A. Use either `BKB-CARPINA`'s *bits sent* **or** `SW-CORE`'s *bits received* (both represent Z→A) — not `BKB-CARPINA`'s *bits received*, which is the same A→Z direction as the A side; **Z Bandwidth #** = same capacity.
3. Set **A Direction Label** = `Outbound`, **Z Direction Label** = `Inbound`.
4. Add **Port Labels** (e.g. `Eth-Trunk12`) so the physical interface is visible.
5. Give each node an **Icon** — the plugin bundles 1133 icons in 13 sets, including Cisco, networking, **optical** (ROADM, amplifier, transponder, OLT, ONU, splitter and more), vendors, cloud, database, computer, **country flags** (ISO 3166, circle and square) and **rack parts** (faceplates, PSU, fans, PDU, ports), plus custom icon URLs. Pick one in the node's **Icon** section; search by set and name, e.g. `cisco/router`. See the [Icon Reference](../icons.md).
6. Color scale: **Color Scale → Scale Mode** = *Percentage* (the default), with `0→green, 50→yellow, 80→orange, 95→red`. A new panel has five stops (`0`, `40`, `60`, `80`, `95`): edit four and delete the fifth.

Hovering the link shows usage, bandwidth, throughput %, and a mini graph.

**Demo:** *WAN Demo — Utilization* — 8 devices, parallel core links, a VIA-curved long-haul, and click-through from the SITE nodes to the floor-plan dashboard. Every link has a **Status Query**: one core link is down for good and reads **DOWN**, and so does the link to `SITE-DFW` while that site is down.

---

## 2. Capacity planning (avg / 95th percentile)

**Goal:** compare typical vs. peak load over a period, not just the instantaneous value.

![Capacity planning demo](../img/use-cases/wm-capacity-planning.png)

1. Build the map as in scenario 1.
2. Set the dashboard time range to the period of interest (e.g. *last 30 days*).
3. **Panel Options → Value Display Mode:**
   - Choose **95th Percentile** to size links for sustained peaks, or **Average** for typical load.
   - Switch to **Max** to spot the worst-case moment.
4. Compare against your color-scale bands to find links that are hot at p95.

**Demo:** *WAN Demo — Capacity Planning (p95)* — the `EDGE-1 ↔ SITE-ATL` link saturates for ~90 s every 7 minutes; at p95 that stays visible long after each burst passes.

---

## 3. Incident retrospective (timeline replay)

**Goal:** replay how the network looked during an outage window.

![Incident replay demo](../img/use-cases/wm-incident-replay.png)

1. Enable **Panel Options → Timeline Slider**.
2. Set the dashboard time range to span the incident.
3. In view mode, **drag the slider** to the moment the incident began and step forward — link colors and values update to that time.
4. Use the timestamp label to correlate with alerts/logs. Press **Live** to return to now; for a time range that ended in the past, the button reads **Latest** and returns to the latest values in the range.

**Demo:** *WAN Demo — Incident Replay (timeline)* — `SITE-DFW` goes down for ~2 minutes every 10; scrub back to watch the site turn red and its link read **DOWN** (from its **Status Query**: a down link carries no traffic, and without one it would read a healthy `0.0 b/s`), then both recover.

---

## 4. Data-center floor plan (background follows the map)

**Goal:** overlay devices on a floor plan or rack layout that zooms/pans with the map.

![Building floor plan demo](../img/use-cases/wm-floorplan.png)

!!! tip "Background image hosting"
    **Upload Image** embeds the picture in the dashboard: nothing to host, and it travels with exports. Or link it: any `http://` or `https://` URL works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). The **Image Source** field rejects `data:` URLs; upload the file instead. Details: [Panel Options → Background](panel-options.md#background).

1. **Panel Options → Background Image**: **Upload Image**, or paste the floor-plan image URL into **Image Source**; set **Image Fit** to `contain`.
2. Enable **Move With Map** so the image scales and pans with the nodes.
3. Place nodes on top of the plan at their physical locations; turn on **Grid Options → Enable Node Grid Snapping** to align them.
4. Add links to show inter-rack or inter-room traffic: select a node and **Add Link** starts a link from it.

**Demo:** *WAN Demo — Building Floor Plan* — firewall, core switch, top-of-rack switches, and storage placed over a server-room plan; clicking `RACK1-TOR` drills into its rack port diagram (scenario 10).

---

## 5. Multi-hop path with VIAs

**Goal:** draw a link that routes around other elements or represents a multi-hop path.

![Multi-hop VIA demo](../img/use-cases/wm-multihop.png)

1. Create the A and Z nodes and a direct link.
2. In edit mode, **double-click** the link to drop a VIA, then **drag** it to the bend point. The VIA is a small node (`C0`, `C1`, …) and the link becomes one link per segment.
3. Repeat to add more bends. The A-side value shows on every segment; the Z-side value, the direction arrows and **Arrow Meeting Point (%)** apply to the last segment, the one that ends at Z. Select that segment's link to move where its arrows meet.
4. **Right-click** any VIA to remove it later.

**Demo:** *WAN Demo — Multi-hop Path (VIAs)* — one DC interconnect routed through three VIA points; the A-side value rides each segment and the Z-side value and arrows the last, exactly as VIA editing produces.

---

## 6. Device health overview (status coloring)

**Goal:** at-a-glance device health without reading numbers.

![Device health demo](../img/use-cases/wm-device-health.png)

1. For each node, open **Status** and set a **Query** (e.g. `up`, CPU %, temperature).
2. Add **Threshold Mappings** (`value ≥ threshold → color`) and pick a **Color Target** (Border / Background / Both). With *Background* or *Both*, set the node's **Colors → Font Color** so the label stays readable on the status color. To give another node the same query and mappings, open the node you configured and press **Duplicate**: the copy keeps its query and mappings, so only its label, position and series change.
3. Say what the colors mean: **Panel Options → Status Legend** → **Show Status Legend**, with a row per mapped color (`loss < 1%`, `loss 1–50%`, `loss ≥ 50%`). The **Color Scale** legend is about link load and says nothing of the nodes' colors.
4. Optionally add **node Tooltip** metrics (latency, packet loss, CPU) so hovering shows the detail behind the color. The tooltip already lists the status reading as **Status**: in the words of the legend row of the node's color when there is one, the number otherwise.

**Demo:** *WAN Demo — Device Health* — every device is colored by packet-loss mappings (green &lt;1%, orange 1–50%, red above), which the status legend under the Link Load scale names; hover any node for its latency/loss tooltip.

---

## 7. Parallel links between the same nodes

**Goal:** show a LAG/port-channel or redundant paths as separate lines.

![Parallel LAG links demo](../img/use-cases/wm-parallel-lag.png)

1. Add multiple links between the same two nodes.
2. Give each a different **Link Offset (parallel links)** value (e.g. `-14`, `0`, `14`, as the demo uses) so they spread apart. Smaller offsets such as `-8`/`8` let the value labels of neighbouring members overlap. The link dropdown tells members with the same name apart by their **Port Label** (`AGG-A <> AGG-B (TenGigE0/0/1)`), or numbers them (`#1`, `#2`) until each member has a different one.
3. Set each link's own query so the members are individually visible.

**Demo:** *WAN Demo — Parallel Links (LAG members)* — a three-member LAG with per-member queries, port labels, and utilization percentages; unequal hashing shows one member running hot.

---

## 8. Clickable drill-down map

**Goal:** click a device to open its detailed dashboard.

1. Give each node a **Dashboard Link** (e.g. `/d/abc/switch-detail?var-host=$host`).
2. Use `${var}` template variables in labels, queries, and links for dynamic, reusable maps. The side-query dropdowns list the series the panel has now, so put the variable in the data source query (e.g. `wm_link_bps{link=~"$link.*"}`) and keep the **Legend** free of it: the series names, and the bindings that pick them, then stay the same whichever value is selected.
3. In view mode, clicking the node navigates to the target (safely, in a new tab by default).

**Demo:** the demo dashboards form a drill-down chain — *Global Backbone* → click `NYC` → *WAN Utilization* → click a `SITE` → *Building Floor Plan* → click `RACK1-TOR` → *Rack Port Status*.

---

## 9. Global backbone on a world map

**Goal:** intercontinental links (e.g. USA ↔ Europe ↔ Middle East) drawn over real geography.

![Global backbone demo](../img/use-cases/wm-global-backbone.png)

!!! tip "Background image hosting"
    **Upload Image** embeds the picture in the dashboard: nothing to host, and it travels with exports. Or link it: any `http://` or `https://` URL works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). The **Image Source** field rejects `data:` URLs; upload the file instead. Details: [Panel Options → Background](panel-options.md#background).

1. Use a world-map image as the **Background** (public-domain equirectangular SVGs are available on [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:SVG_blank_maps_of_the_world)); set **Image Fit** to `contain` and enable **Move With Map**.
2. Place a node per PoP/city at its location on the map; the bundled **Country Flags** icon set (ISO two-letter codes) marks each PoP's country. Search the icon picker for the country's name (`united states`, `germany`), or for `flags/us`, `flags/gb` and so on (a bare `us` matches other sets first), and set the icon's **Width** and **Height** to about `26`: the default `40` covers a world map's detail.
3. Add the submarine/backbone links between them with per-direction queries and capacities; use **Port Labels** for the cable/system names.

**Demo:** *WAN Demo — Global Backbone (map background)* — NYC, London, Frankfurt, and Dubai over a recolored public-domain world map; clicking `NYC` drills into the regional WAN. The London–Dubai cable (EIG-1) follows its sea route as a polyline, which keeps it and its labels apart from the overland Frankfurt–Dubai link. Cities that sit close together on a world map leave no room for a link's labels, so the demo links only distant PoPs.

---

## 10. Rack / switch port status board

**Goal:** a faceplate-style board showing every switch port's status at a glance.

![Rack port status demo](../img/use-cases/wm-rack-ports.png)

!!! tip "Background image hosting"
    **Upload Image** embeds the picture in the dashboard: nothing to host, and it travels with exports. Or link it: any `http://` or `https://` URL works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). The **Image Source** field rejects `data:` URLs; upload the file instead. Details: [Panel Options → Background](panel-options.md#background).

1. Use a rack/faceplate drawing as the **Background** image.
2. Add one small node per port (label = port number) positioned over the faceplate; no links needed, so select the starter link and **Delete Link**. **Generate Port Grid** adds them all in one step, numbered, spaced and bound to their status series ([Port Grids and Racks](generators.md#generate-a-port-grid)).
3. Ports generated with a status query template already have their status series and `0 → red`, `1 → green` mappings with **Color Target = Background**; add the admin-disabled mapping to them. For ports added by hand, set each node's **Status → Query** to that port's status series and add **Threshold Mappings** — e.g. `0 → red` (down), `1 → green` (up), `2 → gray` (admin-disabled; gray isn't a named swatch, so enter it on the color picker's **Custom** tab, e.g. `#55575c`) — with **Color Target = Background**. When you add ports by hand, configure one port, then **Duplicate** it for the next: the copy keeps the query and mappings, so only its label, position and series change.
4. Say what the colors mean: **Panel Options → Status Legend** → **Show Status Legend**, with a row per status color (`up`, `down`, `admin-disabled`). The **Color Scale** legend is about link load, and a board without links has none: **Clear All** in the **Color Scale** section and an empty **Scale Title** leave no scale on the board.

**Demo:** *WAN Demo — Rack Port Status* — 24 access ports plus two 10G uplinks; ports 7/19 are hard down, port 13 flaps every ~5 minutes, 23/24 are admin-disabled. The status legend in the top-left corner names the three colors.

---

## 11. Rack cabling & power redundancy (multi-device rear view)

**Goal:** one rack's elevation drawn the way a company rack diagram is — patch panel, router, firewall, switches with cable managers, console server, 1U and 2U servers, KVM drawer, SAN and NAS storage, UPS — with the actual cable runs between ports **and** the A/B power feeds, so a failed feed or unpatched port is visible at a glance.

![Rack cabling demo](../img/use-cases/wm-rack-cabling.png)

!!! tip "Background image hosting"
    **Upload Image** embeds the picture in the dashboard: nothing to host, and it travels with exports. Or link it: any `http://` or `https://` URL works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). The **Image Source** field rejects `data:` URLs; upload the file instead. Details: [Panel Options → Background](panel-options.md#background).

1. Draw the rack elevation (U-numbered rails, device faceplates at their real heights, cable managers, a cable channel, vertical PDU strips) as the **Background** image with **Move With Map** enabled. Blank panels between the network, compute and storage groups keep the drawing readable. Without a drawing, **Generate Rack Elevation** lays the devices out as nodes by U, with their ports and 0U PDU strips beside them ([Port Grids and Racks](generators.md#generate-a-rack-elevation)); this demo's drawing is hand-made.
2. Add one small node per port/NIC/PSU-inlet/PDU-outlet, placed over the drawn openings, each with a **Status Query** and threshold mappings (`0 → red`, `1 → green`, `2 → gray`). Name the three colors in the **Status Legend** (`up / powered`, `down / off`, `admin-disabled`): the Load % scale is about the cables.
3. Draw each network cable as a link between the two port nodes it patches and route it with **waypoints**: down into the cable manager under the device, along the channel, and along the server's row into the NIC, so it never crosses another port. Give each cable its live traffic query and its port speed as **Bandwidth #** (a cable without one stays the plain link color), and set each side's label offset so the value pills sit on the cable's last straight run.
4. Draw power cables from the PDU outlet at each device's height to its PSU inlet, with the PDU outlet as the **A side** and **Single Direction (A → Z)** on, so one arrow leads feed → server; set **Link Units** to `watt` (*Energy → Watt (W)*) and **Bandwidth #** to the PSU's rating (e.g. `1100`) and use each PSU's **per-feed** power-draw series on both sides of its cable (e.g. `power{feed="A"}` on the A-feed cable, `{feed="B"}` on the B-feed cable) — that way a dead outlet shows 0 W on its own cable while the surviving feed carries the full draw.
5. Mix dual- and single-supply servers as your rack really is — a dual-fed server survives a dead outlet (its full draw shifts to the B feed and the wattage labels show it); a single-supply server visibly does not have that safety net.

!!! note "Where power metrics come from"
    Smart/metered PDUs (APC, Raritan, Vertiv, …) expose per-outlet state, voltage, current, and power over **SNMP** — scrape them with the Prometheus `snmp_exporter`. If your PDU is dumb (no metrics), get the wattage from the **server side** instead: BMC interfaces via `ipmi_exporter` or Redfish (iDRAC/iLO), or the OS's power sensors via `node_exporter`'s hwmon collectors. The map doesn't care which — it just needs one series per feed.

**Demo:** *WAN Demo — Rack Cabling (28U elevation)* — a 28U rack with 1U, 2U and 4U devices: SW1 port 5 down, SRV-2's standby NIC down, NAS-1's second port unpatched (gray), and SRV-3's A cord plugged into PDU-A's dead outlet 8: its A cable reads 0 W while the B feed carries the full draw.

---

## 12. Dense-map readability & interaction

**Goal:** keep a busy map (dozens of cables, ports, and labels) readable and explorable — highlight what you're looking at, cut label clutter, and explain your colors on the map itself. *Requires plugin 1.5.12+.*

![Interactive rack view](../img/use-cases/wm-rack-interactive.png)

1. **Panel Options → Hover Highlight** — hovering a link keeps its whole path (including every VIA segment) at full opacity and fades all other links and value labels, so a single cable can be traced through the densest map:

    ![Hover highlight tracing one cable](../img/use-cases/wm-rack-interactive-hover.png)

2. **Panel Options → Label Collision Avoidance** — overlapping value labels nudge themselves apart along their own links automatically, replacing hand-tuned label offsets. With or without it, a label under a node, on another label or on another link's arrowhead [moves to a clear spot beside its own link](links.md#labels-that-move-clear-on-their-own).
3. **Panel Options → Hide Labels When Zoomed Out** — value labels disappear once you zoom out past the configured number of scroll steps and return as you zoom in, keeping the overview clean.
4. **Panel Options → Status Legend** — turn on **Show Status Legend** and use **Add Legend Item**: a built-in legend with your own color+label rows (it starts with *up* and *down*) (visible top-left in the screenshots), positioned in panel percent coordinates.
5. **Per link: Single Direction (A → Z)** — flows that physically go one way (power feeds, one-way replication) render as one full-length line with a single arrow into the destination and one value label, instead of the two-sided default.
6. **Per node: Label Font Size (override) / Bold Label** (under the node's Advanced section) — emphasize important labels (here the PSU inlet `A`/`B` markers) while structural labels stay muted.
7. **Per link: [Link Type](links.md#link-types)** (1.8.3+) — say what each cable is: the demo's 10G trunks are **Fiber** (dashed), the server runs **Copper** and the cords **Power**, which run one way from the outlet by their type alone. Each carries a letter marker, and **Status Legend → List Link Types** adds them to the legend. It is a visual label only: no cabling rules, no inventory.
8. **Panel Options → [Layers](panel-options.md#layers-hide-what-you-dont-need-right-now)** — when a map carries more text than any one question needs, switch a whole category off: node labels, value labels, or port labels. The configuration stays put; only the drawing changes, so the same dashboard can be a traffic view, a cabling view, and a status wall in turn.

    ![The same rack map with node and port labels hidden](../img/getting-started/layers-after.png)

**Demo:** *WAN Demo — Interactive Rack View* — the rack-cabling topology with the first seven features enabled: hover any cable to trace it, note the one-way power feeds carrying live wattage into each PSU inlet, and zoom out two steps to watch the labels declutter. *WAN Demo — Layer Visibility* is the same rack deliberately over-labelled, for practising the layer switches.

---

## 13. Animated traffic flow (moving dots)

**Goal:** make traffic *direction* and *intensity* readable at a glance — a link streams dots the way it's carrying traffic, faster and denser as it fills, while a down link visibly stops. *Requires plugin 1.6.0+.*

![Animated traffic flow across a WAN map](../img/use-cases/wm-animated-traffic.gif)

1. **Panel Options → Animation → Enable Traffic Animation** — the master switch (off by default).
2. Make sure each animated link has a **side query** and a **bandwidth** (fixed or query) — animation reuses the values that already color the link; **no extra queries are needed**. Utilization = value ÷ bandwidth drives dot **speed** (`20 + √u·100` px/s) and **density** (`1 + round(u·7)` dots); dot color inherits the link's threshold color.
3. **Per link → Traffic Animation** — leave *Inherit* to follow the panel switch, or set *Enabled* to spotlight one flow / *Disabled* to keep a link static.
4. Add a **Status Query** so a failed link swaps its dots for static **✕ badges** and reads **DOWN** — traffic can't flow on a broken link.
5. Safety is built in: reduced-motion is honored, edit-mode pauses, and **Max Animated Links** caps large maps. Dots are native SVG animation (compositor-only) so the panel never re-renders per frame.

This is a **visualization of metrics you already query — not packet capture**. See the full reference (SNMP/Prometheus data flow, PromQL, timeline behavior, accessibility) in [Traffic Animation](animation.md).

### It reacts to real data, not a canned animation

The dots, colors, and down-state all follow the live time series. In the demo, forcing the operational status of the **CORE-A ↔ EDGE-1** link to `0` (a real interface-down event) makes the plugin drop its dots, dash the line, blink it, stamp both ends **DOWN**, and draw static ✕ badges — while every healthy link keeps flowing. Restore the feed and it animates again on the next scrape.

![Live down-link reaction: CORE-A ↔ EDGE-1 down while healthy links keep flowing](../img/use-cases/wm-animated-down.gif)

### Data source setup (Prometheus)

The demo dashboard is fed by the [testing stack](https://github.com/allamiro/grafana-network-weathermap-ng/tree/main/testing#readme): a small exporter simulates SNMP interface counters and operational status, Prometheus scrapes them, and the panel binds the resulting series. This is the same shape as a production SNMP path — swap the simulator for `snmp_exporter`:

```
  Network device (switch / router / firewall)
     │  interface counters + ifOperStatus  (SNMP)
     ▼
  snmp_exporter (if_mib)          ← demo: a metrics exporter simulating the same series
     │  /metrics  (wm_link_bps, wm_link_status …)
     ▼
  Prometheus  ── scrape ──▶ stores the time series
     │  PromQL:  rate(ifHCOutOctets[2m]) * 8   /   ifOperStatus
     ▼
  Grafana query (per link side + status)
     │  display name = legend
     ▼
  Network Weathermap NG
     • A/Z side value → dot direction, speed, density
     • bandwidth      → utilization → color + dot count
     • status query   → down: dashed line, DOWN, static ✕
```

Bind it in the link editor: **A/Z Side Query** = the direction's bits/sec, **A/Z Bandwidth** = the interface capacity, **Status Query** = the operational status (`wm_link_status{link="…"}`, or `ifOperStatus{…}` in production). See [Data Sources → Prometheus](datasources.md#prometheus) for the query/legend details.

**Demo:** *WAN Demo — Animated Traffic Flow* — low/medium/high/bidirectional/idle links plus a permanently-down trunk showing ✕ badges next to an animated one, with the built-in legend explaining the glyphs.

---

## 14. Optical level maps (dBm)

**Goal:** see the receive power of every fiber direction at a glance on a WDM or DWDM network, and spot links that are degrading or out of range. Optical power is a signed reading in dBm, usually negative (e.g. `-23 dBm`), occasionally `0` or positive.

1. Build the topology as in scenario 1, with icons from the **Optical** set (`optical/roadm` and `optical/oadm` for add/drop sites, `optical/amplifier` for amplifier huts, `optical/transponder` at the ends). For each link, bind **A Side Query** to the receive power measured at the **Z** end (the light that traveled A→Z) and **Z Side Query** to the receive power at the **A** end. Bandwidth isn't used; leave it at `0`.
2. **Panel Options → Link Options → Signed Values** = on. Without it, negative readings show as `0` because link values are treated as throughput.
3. **Default Link Units** (or each link's **Link Units**) = `dBm` (*Energy → Decibel-milliwatt*). Labels read `-23 dBm`, and readings near 0 dBm read `-0.5 dBm`, never `-500 mdBm`. Set **Link Value Decimal Places** = `1`.
4. **Color Scale Mode = Absolute Value**, **Scale Unit** = `dBm`, and thresholds such as:

    | Threshold | Color | Meaning |
    |---|---|---|
    | `-100` | red | `-100` to `-41 dBm`: too weak (readings below the lowest stop keep the plain link color, so put it under any real reading) |
    | `-41` | orange | `-41` to `-36 dBm`: degrading |
    | `-36` | green | `-36` to `0 dBm`: normal |
    | `0` | purple | `0 dBm` and above: too hot |

    The legend reads `-100 dBm to -41 dBm` … `≥ 0 dBm`. Rename it with **Scale Options → Scale Title** (e.g. *Rx power*).
5. Optional: turn on the **Timeline Slider** to replay levels during a fiber cut or an amplifier fault. Scrubbed values keep their sign too.

**No data vs 0 dBm:** a direction whose series is missing, all-null, or has no sample yet at the scrubbed time shows **n/a** in the plain link color. A real reading of `0 dBm` shows **0 dBm** in its threshold color (purple above). A reading below the lowest threshold also keeps the plain link color, so keep the lowest stop well below the receiver floor.

See [Signed values](panel-options.md#signed-values-optical-levels-dbm) for the full behavior.

![Optical levels demo: receive power on every fiber from the OLT](../img/use-cases/wm-optical-levels.png)

**Demo:** *Optical Demo — Receive power levels (dBm)* — fibers from a GPON OLT to six units: four PON units behind its splitter and two point-to-point units straight from the OLT, colored and labelled by the receive power at the unit. The thresholds follow GPON class B+ optics: below `-28 dBm` red, `-28` to `-25 dBm` orange, `-25` to `-8 dBm` green, `-8 dBm` and above purple. The home ONT's drop fiber is bent for 90 seconds every 9 minutes and falls to about `-31.5 dBm`.

---

## 15. FTTx access network (PON)

**Goal:** one map of a passive optical network: an OLT whose GPON port feeds a splitter, the subscriber units behind it, and the uplinks to the core. It shows what each access scenario carries, which unit has lost its light, and the unit's receive power.

![FTTx access network demo](../img/use-cases/wm-fttx-pon.png)

The layout follows the PON application diagram in OptCore's [Passive Optical Network (PON) Knowledge Introduction](https://www.optcore.net/passive-optical-network-knowledge-introduction/) (2017-12-08). One GPON port serves FTTO (a business on an SBU), base-station backhaul (E1s from a BTS and a Node B to a CBU), FTTH (a home ONT) and FTTB (an MxU in a building). A VIP ONT and an FTTC curb unit have their own GE links. The OLT hands voice to SDH (E1/STM-1) and data to the packet network (FE/GE).

1. Use the **Optical** icons: `optical/olt`, `optical/splitter`, `optical/onu` (SBU, CBU), `optical/ont` and `optical/mdu` (MxU, curb unit). See the [Icon Reference](../icons.md).
2. Point every access link from the network side to the subscriber side (**A** = OLT or splitter), so the A side is downstream. Set **Direction Label** = `Downstream` on A and `Upstream` on Z. On the uplinks toward the core the A side (the OLT) sends the subscribers' upstream traffic, so swap the two labels there.
3. GPON is asymmetric: give the PON links **Bandwidth #** = `2488320000` on the A side and `1244160000` on the Z side. Utilization is then measured against each direction's real line rate.
4. Add **Port Labels** where the interface matters (`GPON`, `GE`, `E1`, `VDSL2`) and set **Port Label Distance** = `10` so each one sits beside the link, clear of the value label.
5. On each ONU/ONT node, set the **Status → Query** to the unit's status series (`1` = up, `0` = loss of signal). A unit that loses its light turns red. Give its links a **Status Query** too, so they read **DOWN**, dashed, with ✕ badges (and stop animating) instead of showing `0 b/s`.
6. Add a node **Tooltip** metric for **Rx power** with **Units** = `dBm`. Hovering a unit shows its receive power (e.g. `-23.8 dBm`). Compare the units behind the splitter (SBU, CBU, the home ONT, MxU) with the GPON class B+ budget (about `-28 dBm`), and the VIP ONT and curb unit with the budget of their point-to-point GE optics. To color fibers by receive power on this traffic map, put those links on a [scale profile](panel-options.md#scale-profiles-mixed-traffic-and-optical-maps) in dBm; class B+ and the GE optics can each have their own profile and thresholds.
7. Optional: group the access scenarios in dashed boxes, drawn as an SVG background image in the map's own coordinates with **Move With Map** on, so the boxes stay under their nodes when you pan or zoom. Step by step: [Panel Options → Zones](panel-options.md#zones-dashed-boxes-that-group-nodes).
8. Or let the panel draw those boxes, with status, as [zones](zones.md); the demo does. Make one zone per access scenario: **FTTO** (router, PBX, switch, SBU), **Base station access** (BTS, Node B, CBU), **FTTH** (PC, phone, home ONT, STB), **FTTB** (MxU, building) and **FTTC** (curb unit, two subscribers). In **Zones**, **Add Zone**, name it, and pick its nodes in **Nodes in this zone**; the box fits them and follows them when they move. Turn on **Status → Show Status** so a zone turns red, with a ✕ by its name, when one of its units or a link between two of its nodes is down.

The Prometheus queries, each with its **Legend** so the link and node fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_pon_bps` | `{{link}} {{direction}}` | A/Z Side Query |
| `wm_pon_link_status` | `LINK {{link}}` | Link Status Query |
| `wm_pon_onu_status` | `STATUS {{onu}}` | Node Status → Query |
| `wm_pon_rx_dbm` | `RX {{onu}}` | Node Tooltip: Rx power |

To check a unit against its power budget rather than read its dBm, compute its **margin**: the receive power minus the receiver's sensitivity, `-28 dBm` for GPON class B+, so `Rx + 28`. Above `3 dB` the unit has room to spare; below `0 dB` it is out of budget. In Prometheus, `wm_pon_rx_dbm{onu=~"SBU|CBU|ONT-H|MXU"} + 28` with the legend `MARGIN {{onu}}`, for the units behind the splitter; the VIP ONT and the curb unit have point-to-point GE optics with a budget of their own. Bind it to a node tooltip metric (**Units** = `dB`), or color the unit's drop fiber by it with a [scale profile](panel-options.md#scale-profiles-mixed-traffic-and-optical-maps).

**Demo:** *FTTx Demo — PON access network (animated)*. The traffic adds up the way a real PON does. Each branch carries its subscribers' traffic plus GEM framing overhead, and the OLT's PON port carries the sum of the branches. The voice trunks (PBX, BTS, Node B) go out over SDH, and the rest goes over the packet network. Every 9 minutes the home ONT's drop fiber is bent for 90 seconds: its receive power falls to about `-31.5 dBm`, below the class B+ sensitivity, so the ONT loses signal, turns red, and its links go **DOWN**. The FTTH zone turns red with a ✕ until the light comes back; the other zones stay grey.

### PON on other data sources

The demo has a copy on each of InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, titled with the data source first, such as *InfluxDB · FTTx Demo — PON access network (animated)*. Each copy reads every series of the `pon` scenario with one query, set out in [Data Sources → Optical demos](datasources.md#optical-demos-on-every-data-source), and names them as the Prometheus legends do, so the map's bindings are the same.

??? example "The class B+ margin on each data source"

    Each data source adds the constant its own way. Every query here was run against the demo stack and returns `MARGIN SBU`, `MARGIN CBU`, `MARGIN ONT-H` and `MARGIN MXU`, equal to the Prometheus query's.

    **InfluxDB (Flux).** With the copies' *Rename by regex* transformation (`^value (.*)$` → `$1`):

    ```flux
    import "strings"

    from(bucket: "wm")
      |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
      |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "pon")
      |> filter(fn: (r) => r.series =~ /^RX (SBU|CBU|ONT-H|MXU)$/)
      |> drop(columns: ["scenario"])
      |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
      |> map(fn: (r) => ({r with _value: r._value + 28.0, series: "MARGIN " + strings.trimPrefix(v: r.series, prefix: "RX ")}))
    ```

    **Elasticsearch.** Query `scenario:pon AND series.keyword:/RX (SBU|CBU|ONT-H|MXU)/`. Metrics: **Average** of `value` (hidden) and a **Bucket Script** `params.rx + 28` with the variable `rx` on it. Group by **Terms** on `series.keyword`, then **Date Histogram** on `@timestamp`. **Alias** `MARGIN {{term series.keyword}}` names the series `MARGIN RX SBU` and so on; a *Rename by regex* transformation, `^MARGIN RX (.*)$` → `MARGIN $1`, makes that `MARGIN SBU`.

    **Zabbix.** Host `wm-pon`, item `/^RX (SBU|CBU|ONT-H|MXU)$/`, with the functions `offset(28)` (*Transform*) and `replaceAlias(/^RX (.*)$/, MARGIN $1)` (*Alias*).

    **PostgreSQL.** In *Time series* format:

    ```sql
    SELECT "time", value + 28 AS value, 'MARGIN ' || substr(series, 4) AS metric
    FROM wm_optical
    WHERE $__timeFilter("time") AND scenario = 'pon'
      AND series IN ('RX SBU', 'RX CBU', 'RX ONT-H', 'RX MXU')
    ORDER BY 1
    ```

    **MySQL.** The same, with `CONCAT('MARGIN ', SUBSTRING(series, 4))` and backticks around `time`.

    **Graphite.**

    ```text
    aliasSub(offset(seriesByTag('name=wm_optical', 'scenario=pon', 'series=~^RX__(SBU|CBU|ONT-H|MXU)$'), 28), '^.*series=RX__([^,]*),.*$', 'MARGIN \1')
    ```

---

## 16. DWDM transport ring (span loss, OSNR, LOS)

**Goal:** one map of a DWDM line system: ROADMs in a ring with in-line amplifiers between them, every fiber span colored by its worst receive power over the window. It shows which span is losing light and how fast, which one has lost it entirely, and each span's loss, OSNR, pre-FEC BER and Q-factor.

![DWDM ring demo](../img/use-cases/wm-dwdm-ring.png)

Each link is one span, the fiber pair between two amplifier sites (a ROADM or an in-line amplifier hut). Operators watch the span rather than the lightpath because that is where the fiber is: a bend, a dirty connector or a cut shows up first as a change in span loss, long before the channels running over it start to fail.

1. Use the **Optical** icons: `optical/roadm` for the add/drop sites and `optical/amplifier` for the in-line amplifier (ILA) huts. See the [Icon Reference](../icons.md).
2. Point every span the same way round the ring (**A** sends to **Z**). Bind **A Side Query** to the per-channel receive power at **Z** (the light A sent) and **Z Side Query** to the receive power at **A**. Name the sides after where the light is read: **Direction Label** = `Rx at ILA-1` on A and `Rx at ROADM-1` on Z. Bandwidth isn't used; leave it at `0`.
3. **Signed Values** = on, **Default Link Units** = `dBm`, **Link Value Decimal Places** = `1`, and **Color Scale Mode = Absolute Value** with **Scale Unit** = `dBm`, **Scale Title** = *Rx power*, and thresholds for an amplifier's input: below `-25 dBm` red (out of OSNR margin), `-25` to `-22 dBm` orange (low margin), `-22` to `-8 dBm` green, `-8 dBm` and above purple (preamplifier overload). See [use case 14](#14-optical-level-maps-dbm) for how signed values and the thresholds behave. If the ring shares a map with traffic links, put these settings in a [scale profile](panel-options.md#scale-profiles-mixed-traffic-and-optical-maps) and pick it on each span instead.
4. **Value Display Mode** = `Min`. Each span then shows the lowest receive power it had in the window, not the last sample, so a span that sagged for a minute an hour ago is still orange when you look. The mode applies to every series on the panel that has no mode of its own, status included: a span that lost its light at any time in the window reads **DOWN** until the event leaves the window. Turn on the **Timeline Slider** to scrub to the moment it happened.
5. Give each span a **Status Query** on the line system's loss-of-signal state (`1` = light on both fibers, `0` = LOS). A span in LOS reads **DOWN**, dashed, with ✕ badges, which is not the same as **n/a** (no reading collected). The status query does this on its own, with or without traffic animation. The ✕ badges are hidden only in edit mode, where **DOWN** still shows; a viewer whose system asks for reduced motion sees them too. The spans have no bandwidth, so no dots move; if you turn **Enable Traffic Animation** on anyway, turn **Show Animation Legend** off, since there is no traffic for it to explain.
6. Add four **Tooltip Extra Metrics** per span, one series per direction: span loss (Tx at A minus Rx at Z, **Units** = `dB`, listed as *Misc → Decibel*), OSNR (`dB`), pre-FEC BER (`sci`, scientific notation, so it reads `1.6e-3`) and Q-factor (`dB`). For OSNR and Q the worst is the lowest value, which the panel's **Value Display Mode = Min** already gives. For span loss and BER the worst is the highest, so set those two metrics' own **Metric N Value Display Mode** to `Max` in the link editor, and label them that way, e.g. *Span loss (max)*. All four are plain range queries, so they follow the timeline when you scrub it. A range query is sampled once per panel step, so a peak shorter than one step can be missed; if you need the exact worst value in the window, use an instant `max_over_time(…[$__range])` query instead, which doesn't follow the timeline.
7. Hover a span: the mini graph under the tooltip plots both directions' receive power over the window. Launch power is held constant, so a falling line is the span loss rising, and its slope tells you how long until it crosses the red threshold.

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_dwdm_rx_dbm` | `RX {{span}} {{direction}}` | A/Z Side Query |
| `wm_dwdm_span_status` | `LOS {{span}}` | Status Query |
| `wm_dwdm_span_loss_db` | `LOSS {{span}} {{direction}}` | Tooltip: Span loss (max), metric mode Max |
| `wm_dwdm_osnr_db` | `OSNR {{span}} {{direction}}` | Tooltip: OSNR (min) |
| `wm_dwdm_prefec_ber` | `BER {{span}} {{direction}}` | Tooltip: Pre-FEC BER (max), metric mode Max |
| `wm_dwdm_q_db` | `Q {{span}} {{direction}}` | Tooltip: Q-factor (min) |

In production the span loss is usually a recording rule over the line system's own Tx and Rx readings, e.g. `wm_dwdm_tx_dbm - on(span, direction) wm_dwdm_rx_dbm`, and loss of signal comes from the amplifier's LOS alarm.

**Demo:** *DWDM Demo — Transport ring (span loss, OSNR, LOS)*. Six ROADMs in a ring, with in-line amplifiers on the three longest hauls. Spans lose 15.5 to 23.5 dB, so the per-channel receive power sits between about `-13` and `-20 dBm`, with OSNR 22 to 28 dB, Q-factor 9 to 11 dB and pre-FEC BER around `1e-4` to `3e-3`. Every hour, two faults repeat:

- ROADM-2 → ROADM-3 degrades in one fiber only, as a bend or a dirty connector would, compressed from weeks into 50 minutes. Its loss climbs from 17.5 to 28 dB, the receive power at ROADM-3 falls from about `-15` to `-25.5 dBm` (green, then orange, then red), OSNR drops to about 17.5 dB and BER rises past `1e-2`. Then the fiber is repaired and the span returns to normal.
- At minute 20, ROADM-6 ↔ ROADM-1 is cut for 3 minutes. Both receivers read their `-40 dBm` floor and the span reads **DOWN** with ✕ badges, not `-40 dBm` and not **n/a**. Its loss, OSNR, BER and Q series stop, because without light there is nothing to measure, so the tooltip keeps the worst values from before the cut and the graph drops to the floor.

### DWDM on other data sources

The demo has a copy on each of InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, titled with the data source first, such as *InfluxDB · DWDM Demo — Transport ring (span loss, OSNR, LOS)*. Each copy reads every series of the `dwdm` scenario with one query, set out in [Data Sources → Optical demos](datasources.md#optical-demos-on-every-data-source). The exporter publishes span loss as a series of its own, so the copies forward it as it is.

When your own data has only the two readings, each data source subtracts them its own way: span loss is the Tx at A minus the Rx at Z, for the same span and direction. Every query below was run against the demo stack, from its `TX <span> <direction>` and `RX <span> <direction>` series, and returns `LOSS <span> <direction>` equal to the exporter's span loss.

??? example "Span loss on each data source"

    **InfluxDB (Flux).** Split each name into the reading (`TX`, `RX`) and the rest, pivot the two readings into one row per time, and subtract. Add the copies' *Rename by regex* transformation (`^value (.*)$` → `$1`).

    ```flux
    import "strings"

    from(bucket: "wm")
      |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
      |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "dwdm")
      |> filter(fn: (r) => strings.hasPrefix(v: r.series, prefix: "TX ") or strings.hasPrefix(v: r.series, prefix: "RX "))
      |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
      |> map(fn: (r) => ({_time: r._time, _value: r._value, reading: strings.split(v: r.series, t: " ")[0],
          key: strings.trimPrefix(v: strings.trimPrefix(v: r.series, prefix: "TX "), prefix: "RX ")}))
      |> group(columns: ["key"])
      |> pivot(rowKey: ["_time"], columnKey: ["reading"], valueColumn: "_value")
      |> filter(fn: (r) => exists r.TX and exists r.RX)
      |> map(fn: (r) => ({_time: r._time, _field: "value", _value: r.TX - r.RX, series: "LOSS " + r.key}))
      |> group(columns: ["_field", "series"])
    ```

    InfluxQL has no joins, so it can't subtract two series, which is how the demo stores the readings. It works when both readings are fields of the same series, as a collector that writes one point per port with `tx` and `rx` fields stores them: `SELECT mean("tx") - mean("rx") FROM "dom" WHERE $timeFilter GROUP BY time($__interval), "port"`.

    **Elasticsearch.** A **Bucket Script** subtracts two metrics of the same bucket, so both readings must be in the same document: one per span direction and poll, as Metricbeat or Logstash would write them per interface. The demo's bridge writes such documents too, `{"@timestamp": …, "scenario": "dwdm", "span": "roadm-2<->roadm-3", "direction": "a-z", "tx_dbm": 2.5, "rx_dbm": -24.2}`. Query `scenario:dwdm AND _exists_:tx_dbm`. Metrics: **Average** of `tx_dbm` and **Average** of `rx_dbm` (both hidden), and a **Bucket Script** `params.tx - params.rx` with the variables `tx` and `rx` on them. Group by **Terms** on `span.keyword`, **Terms** on `direction.keyword`, then **Date Histogram** on `@timestamp`. **Alias** `LOSS {{term span.keyword}} {{term direction.keyword}}`.

    **Zabbix.** A **calculated item** on the host, which the Zabbix server evaluates on its own schedule; Grafana reads it like any other item. The Grafana Zabbix data source has no function that subtracts one item from another. The formula refers to the two items by key, for example, for `LOSS roadm-2<->roadm-3 a-z`:

    ```text
    last(//wm.metric[107])-last(//wm.metric[089])
    ```

    `wm.metric[107]` is `TX roadm-2<->roadm-3 a-z` and `wm.metric[089]` its `RX`. The demo's keys are opaque, so look them up in the host's item list.

    **PostgreSQL.** A self-join on the time and the rest of the name, in *Time series* format. The bridge writes both readings of a cycle with the same timestamp; with a collector that stamps each reading separately, join on a time bucket (`$__timeGroup`) instead.

    ```sql
    SELECT tx."time", tx.value - rx.value AS value, 'LOSS ' || substr(tx.series, 4) AS metric
    FROM wm_optical tx
    JOIN wm_optical rx ON rx."time" = tx."time" AND rx.scenario = tx.scenario
      AND rx.series = 'RX ' || substr(tx.series, 4)
    WHERE $__timeFilter(tx."time") AND tx.scenario = 'dwdm' AND tx.series LIKE 'TX %'
    ORDER BY 1
    ```

    **MySQL.** The same, with `CONCAT('LOSS ', SUBSTRING(tx.series, 4))` and `CONCAT('RX ', SUBSTRING(tx.series, 4))`, and backticks around `time`.

    **Graphite.** Rename each reading to `<span>.<direction>`, negate the Rx, and add each pair with `groupByNodes`, which pairs the two series by name. A second `groupByNodes` counts the readings in each point, `2` where both are in: `removeBelowValue(…, 2)` and `offset(…, -1)` make that `1`, and empty where it is less, and the sum is divided by it (`divideSeriesLists`). So a point is empty unless both readings are in it, also when the Rx series is missing altogether, during a loss of signal, which would otherwise read as the bare Tx power. An xFilesFactor of `1` only catches a reading missing at a point of a series that exists. (`diffSeries` subtracts too, but only one named pair per target.)

    ```text
    aliasSub(divideSeriesLists(groupByNodes(group(aliasSub(seriesByTag('name=wm_optical', 'scenario=dwdm', 'series=~^TX__'), '^.*series=TX__(.*)__(.*)$', '\1.\2'), aliasSub(scale(seriesByTag('name=wm_optical', 'scenario=dwdm', 'series=~^RX__'), -1), '^.*series=RX__([^,]*)__([^,]*),.*$', '\1.\2')), 'sum', 0, 1), offset(removeBelowValue(groupByNodes(group(aliasSub(seriesByTag('name=wm_optical', 'scenario=dwdm', 'series=~^TX__'), '^.*series=TX__(.*)__(.*)$', '\1.\2'), aliasSub(scale(seriesByTag('name=wm_optical', 'scenario=dwdm', 'series=~^RX__'), -1), '^.*series=RX__([^,]*)__([^,]*),.*$', '\1.\2')), 'count', 0, 1), 2), -1)), '^divideSeries\(([^.]*)\.([^,]*),.*$', 'LOSS \1 \2')
    ```

---

## 17. Data-center and campus optics (SFP DOM)

**Goal:** one map of the switch-to-switch fiber in a data center and across a campus, colored by how much light each receiver has to spare. It shows which links are running out of margin, which one has lost its light, and each transceiver's own readings: receive and transmit power, laser bias and temperature.

![SFP DOM demo](../img/use-cases/wm-sfp-dom.png)

Every SFP, SFP+ and QSFP optic with digital optical monitoring (DOM, SFF-8472) reports these readings, and also carries its own alarm and warning thresholds. Switches expose both, over SNMP (vendor MIBs such as Cisco's `CISCO-ENTITY-SENSOR-MIB` or Juniper's `JUNIPER-DOM-MIB`; the standard `ENTITY-SENSOR-MIB` carries the readings but no thresholds), gNMI/OpenConfig (`/components/component/transceiver`) or the CLI (`show interfaces transceiver detail`). The thresholds differ by optic: a 10GBASE-SR receiver is in trouble at `-11 dBm`, a 10GBASE-ZR receiver is fine at `-20 dBm`. So color each receiver by its **margin**, the receive power minus the optic's own low-warning threshold, and one color scale fits every optic on the map.

1. Point every link from the core out (**A** = the core switch). Each side is one transceiver: bind **A Side Query** to the margin at the **Z** end (the light A sent) and **Z Side Query** to the margin at the **A** end. Name the sides after the transceiver: **Direction Label** = `at LEAF-1` on A and `at CORE-1` on Z. Bandwidth isn't used; leave it at `0`.
2. **Signed Values** = on, **Default Link Units** = `dB`, **Link Value Decimal Places** = `1`, and **Color Scale Mode = Absolute Value** with **Scale Unit** = `dB` and thresholds on the margin: below `0 dB` red (under the optic's rated sensitivity: DOM warning, errors likely), `0` to `3 dB` orange (no room for one more dirty connector or patch panel), `3 dB` and above green. Set the legend's **Scale Title** (e.g. *Rx margin*). The low-warning threshold is usually the optic's rated receiver sensitivity (`-11.1 dBm` for 10GBASE-SR, `-14.4` for LR, `-15.8` for ER, about `-24` for ZR).
3. **Value Display Mode** = `Min`, so each receiver shows the least margin it had in the window, and the **Timeline Slider** to scrub back to when it happened (see [use case 16](#16-dwdm-transport-ring-span-loss-osnr-los)).
4. Give each link a **Status Query** that compares the receive power at both ends with each optic's DOM **low-alarm** threshold: `1` while both are above it, `0` once either falls below. Loss of signal (the receiver reads its `-40 dBm` floor) is the extreme case. The link then reads **DOWN**, dashed, with ✕ badges. A margin below `0 dB` is a warning; below the alarm threshold the link is down. With **Enable Traffic Animation** on, turn **Show Animation Legend** off, since there is no traffic for it to explain.
5. Add **Tooltip Extra Metrics**, one series per transceiver: **Rx power (min)** and **Tx power (min)** (`dBm`), the DOM **Rx low warning** and **Rx low alarm** thresholds (`dBm`), **Laser bias (max)** (`mamp`, *Milliampere*) and **Temperature (max)** (`celsius`). For bias and temperature the worst is the highest value, so, as for span loss in use case 16, set their **Metric N Value Display Mode** to `Max`.
6. A link without DOM, such as a passive copper DAC, has no readings: it shows **n/a** in the plain link color. Leave its **Status Query** empty, since no reading is not a fault. A **Status Query** whose series is missing follows **Missing Data Shows As**. On new maps that draws the link grey and dashed as **Unknown**; set it to **Down** to read **DOWN** ([Link status](links.md#link-status-up-down)).

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_sfp_rx_dbm - wm_sfp_rx_low_warn_dbm` | `MARGIN {{link}} {{device}}` | A/Z Side Query |
| `min by (link) (wm_sfp_rx_dbm > bool wm_sfp_rx_low_alarm_dbm)` | `DOM {{link}}` | Status Query |
| `wm_sfp_rx_dbm` | `RX {{link}} {{device}}` | Tooltip: Rx power (min) |
| `wm_sfp_rx_low_warn_dbm` | `WARN {{link}} {{device}}` | Tooltip: Rx low warning (DOM) |
| `wm_sfp_rx_low_alarm_dbm` | `ALARM {{link}} {{device}}` | Tooltip: Rx low alarm (DOM) |
| `wm_sfp_tx_dbm` | `TX {{link}} {{device}}` | Tooltip: Tx power (min) |
| `wm_sfp_bias_ma` | `BIAS {{link}} {{device}}` | Tooltip: Laser bias (max), metric mode Max |
| `wm_sfp_temp_c` | `TEMP {{link}} {{device}}` | Tooltip: Temperature (max), metric mode Max |

Each threshold series carries the same labels as the reading it belongs to, so the subtraction and the `> bool` comparison match them one to one. `> bool` returns `1` or `0` instead of dropping the series, and `min by (link)` takes the worse of the two ends. With other exporters, rename the metrics and labels: the SNMP exporter's `entSensorValue` and `entSensorThresholdValue` from `CISCO-ENTITY-SENSOR-MIB`, for instance, after a recording rule that joins them by sensor (`entPhysicalIndex`).

**Demo:** *SFP DOM Demo — DC and campus optics (Rx margin, DOM alarms, LOS)*. Two core switches uplink three leaves over 10GBASE-SR multimode fiber, and reach a campus building over 10GBASE-LR (6 km), a second building over 10GBASE-ER (38 km) and the DR site over 10GBASE-ZR (72 km). Most receivers have 6 to 10 dB of margin. CORE-1 to LEAF-3 runs through old patch cords and keeps only about 2.3 dB (orange). The LEAF-1/LEAF-2 MLAG peer link is a copper DAC and reads **n/a**. Every hour:

- A contaminated connector at BLDG-B adds up to 8.2 dB of loss over 45 minutes. The ER receiver there falls from about `-9.3` to `-17.5 dBm`, its margin from `6.5` to about `-1.7 dB` (green, orange, then red), but it stays above its `-19.8 dBm` alarm threshold, so the link stays up. Then the connector is cleaned.
- At minute 40, the CORE-2 to LEAF-3 fiber is pulled during patch-panel work for 2 minutes. Both receivers read their `-40 dBm` floor, below the `-15.1 dBm` alarm threshold, and the link reads **DOWN**.
- A fan fails in LEAF-2's rack. Its optics warm from about 38 to 72 °C over 40 minutes, past the usual 70 °C warning. Their laser bias climbs from about 7 to 10.5 mA to hold the output power, and the transmit power still sags about 0.7 dB. Hover a LEAF-2 uplink to see it. Then the fan is replaced and they cool down.

### SFP DOM on other data sources

The demo has a copy on each of InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, titled with the data source first, such as *InfluxDB · SFP DOM Demo — DC and campus optics (Rx margin, DOM alarms, LOS)*. Each copy reads the transceivers' readings and thresholds (`RX`, `TX`, `BIAS`, `TEMP`, `WARN` and `ALARM` series of the `sfp` scenario) with one query, set out in [Data Sources → Optical demos](datasources.md#optical-demos-on-every-data-source). The margin and the out-of-DOM status are not exporter series: as the Prometheus dashboard computes them in PromQL, each copy computes them in its own query language, with the queries below. They return `MARGIN <link> <device>` and `DOM <link>`, the names the map binds, and read the same as Prometheus, `0` during the pulled fiber included.

??? example "Margin and out-of-DOM status on each data source"

    **InfluxDB (Flux).** Pivot each transceiver's Rx and threshold into one row per time, then subtract (margin) or compare (status). The status takes the lower of each link's two ends at each time, grouping by the time as well and taking `min()`. Both need the copies' *Rename by regex* transformation (`^value (.*)$` → `$1`).

    ```flux
    import "strings"

    from(bucket: "wm")
      |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
      |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "sfp")
      |> filter(fn: (r) => strings.hasPrefix(v: r.series, prefix: "RX ") or strings.hasPrefix(v: r.series, prefix: "WARN "))
      |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
      |> map(fn: (r) => ({_time: r._time, _value: r._value, reading: strings.split(v: r.series, t: " ")[0],
          transceiver: strings.trimPrefix(v: strings.trimPrefix(v: r.series, prefix: "RX "), prefix: "WARN ")}))
      |> group(columns: ["transceiver"])
      |> pivot(rowKey: ["_time"], columnKey: ["reading"], valueColumn: "_value")
      |> filter(fn: (r) => exists r.RX and exists r.WARN)
      |> map(fn: (r) => ({_time: r._time, _field: "value", _value: r.RX - r.WARN, series: "MARGIN " + r.transceiver}))
      |> group(columns: ["_field", "series"])
    ```

    ```flux
    import "strings"

    from(bucket: "wm")
      |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
      |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "sfp")
      |> filter(fn: (r) => strings.hasPrefix(v: r.series, prefix: "RX ") or strings.hasPrefix(v: r.series, prefix: "ALARM "))
      |> aggregateWindow(every: v.windowPeriod, fn: min, createEmpty: false)
      |> map(fn: (r) => ({_time: r._time, _value: r._value, reading: strings.split(v: r.series, t: " ")[0],
          transceiver: strings.trimPrefix(v: strings.trimPrefix(v: r.series, prefix: "RX "), prefix: "ALARM ")}))
      |> group(columns: ["transceiver"])
      |> pivot(rowKey: ["_time"], columnKey: ["reading"], valueColumn: "_value")
      |> filter(fn: (r) => exists r.RX and exists r.ALARM)
      |> map(fn: (r) => ({_time: r._time, _field: "value", _value: if r.RX > r.ALARM then 1.0 else 0.0, series: "DOM " + strings.split(v: r.transceiver, t: " ")[0]}))
      |> group(columns: ["_field", "series", "_time"])
      |> min()
      |> group(columns: ["_field", "series"])
      |> sort(columns: ["_time"])
    ```

    **Elasticsearch.** A bucket script works within one bucket, so both readings must be in the same document: one per transceiver and poll, as Metricbeat or Logstash would write them. The demo's bridge writes such documents to `wm-optical` too, `{"@timestamp": …, "scenario": "sfp", "link": "core-2<->leaf-3", "device": "LEAF-3", "rx_dbm": -4.2, "rx_low_warn_dbm": -11.1, "rx_low_alarm_dbm": -15.1, …}`. Both queries are `scenario:sfp AND _exists_:rx_dbm`.

    - Margin: **Average** of `rx_dbm` and **Average** of `rx_low_warn_dbm` (both hidden), and a **Bucket Script** `params.rx - params.warn` with the variables `rx` and `warn` on them. Group by **Terms** on `link.keyword`, **Terms** on `device.keyword`, then **Date Histogram** on `@timestamp`. **Alias** `MARGIN {{term link.keyword}} {{term device.keyword}}`.
    - Status: **Min** of `rx_dbm` with the **Script** `doc['rx_dbm'].value - doc['rx_low_alarm_dbm'].value` (hidden), the lowest Rx-over-alarm of either end, and a **Bucket Script** `params.over > 0 ? 1 : 0` with the variable `over` on it. Group by **Terms** on `link.keyword`, then **Date Histogram** on `@timestamp`. **Alias** `DOM {{term link.keyword}}`.

    **Zabbix.** **Calculated items** on the host, which the Zabbix server evaluates every 5 s from the trapper items; the copy's every-item query (`/.*/` on host `wm-sfp`) reads them with the rest. The demo's bridge creates them. For CORE-2 to LEAF-3:

    | Item | Formula |
    |---|---|
    | `MARGIN core-2<->leaf-3 LEAF-3` | `last(//wm.metric[053])-last(//wm.metric[107])` |
    | `DOM core-2<->leaf-3` | `min(last(//wm.metric[052])>last(//wm.metric[016]),last(//wm.metric[053])>last(//wm.metric[017]))` |

    `wm.metric[053]` is `RX core-2<->leaf-3 LEAF-3`, `[107]` its `WARN`, `[052]` and `[016]` CORE-2's `RX` and `ALARM`, `[017]` LEAF-3's `ALARM`. A comparison in a Zabbix formula returns `1` or `0`, as `> bool` does in PromQL.

    **PostgreSQL.** Self-joins of each `RX` row with its threshold's row of the same time, in *Time series* format. The status takes the lower of the two ends with `min()` grouped by link.

    ```sql
    SELECT rx."time", rx.value - warn.value AS value, 'MARGIN ' || substr(rx.series, 4) AS metric
    FROM wm_optical rx
    JOIN wm_optical warn ON warn."time" = rx."time" AND warn.scenario = rx.scenario
      AND warn.series = 'WARN ' || substr(rx.series, 4)
    WHERE $__timeFilter(rx."time") AND rx.scenario = 'sfp' AND rx.series LIKE 'RX %'
    ORDER BY 1
    ```

    ```sql
    SELECT rx."time", min(CASE WHEN rx.value > alarm.value THEN 1 ELSE 0 END) AS value,
      'DOM ' || split_part(rx.series, ' ', 2) AS metric
    FROM wm_optical rx
    JOIN wm_optical alarm ON alarm."time" = rx."time" AND alarm.scenario = rx.scenario
      AND alarm.series = 'ALARM ' || substr(rx.series, 4)
    WHERE $__timeFilter(rx."time") AND rx.scenario = 'sfp' AND rx.series LIKE 'RX %'
    GROUP BY 1, 3
    ORDER BY 1
    ```

    With a wide table, one row per transceiver and poll with `rx_dbm`, `rx_low_warn_dbm` and `rx_low_alarm_dbm` columns, no join is needed: `rx_dbm - rx_low_warn_dbm` and `CASE WHEN rx_dbm > rx_low_alarm_dbm THEN 1 ELSE 0 END`.

    **MySQL.** The same, with `CONCAT()` in place of `||`, `SUBSTRING(rx.series, 4)` in place of `substr`, `SUBSTRING_INDEX(SUBSTRING_INDEX(rx.series, ' ', 2), ' ', -1)` in place of `split_part`, and backticks around `time`.

    **Graphite.** The margin renames each Rx and each negated low warning to `<link>.<device>` and adds each pair with `groupByNodes`. As for span loss (use case 16), a second `groupByNodes` counts the readings in each point, and dividing by `1` where both are in and by an empty point elsewhere leaves a point empty unless both readings are in it, also when one of the two series is missing altogether.

    ```text
    aliasSub(divideSeriesLists(groupByNodes(group(aliasSub(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^RX__'), '^.*series=RX__(.*)__(.*)$', '\1.\2'), aliasSub(scale(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^WARN__'), -1), '^.*series=WARN__([^,]*)__([^,]*),.*$', '\1.\2')), 'sum', 0, 1), offset(removeBelowValue(groupByNodes(group(aliasSub(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^RX__'), '^.*series=RX__(.*)__(.*)$', '\1.\2'), aliasSub(scale(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^WARN__'), -1), '^.*series=WARN__([^,]*)__([^,]*),.*$', '\1.\2')), 'count', 0, 1), 2), -1)), '^divideSeries\(([^.]*)\.([^,]*),.*$', 'MARGIN \1 \2')
    ```

    The status takes two queries. Query C, hidden, is each link's lowest Rx minus the low alarm: the same pairing with `ALARM`, then `groupByNode(…, 0, 'min')` over the two ends, with an xFilesFactor of `1` so that a link with one end's reading missing has none.

    ```text
    groupByNode(setXFilesFactor(aliasSub(divideSeriesLists(groupByNodes(group(aliasSub(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^RX__'), '^.*series=RX__(.*)__(.*)$', '\1.\2'), aliasSub(scale(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^ALARM__'), -1), '^.*series=ALARM__([^,]*)__([^,]*),.*$', '\1.\2')), 'sum', 0, 1), offset(removeBelowValue(groupByNodes(group(aliasSub(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^RX__'), '^.*series=RX__(.*)__(.*)$', '\1.\2'), aliasSub(scale(seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^ALARM__'), -1), '^.*series=ALARM__([^,]*)__([^,]*),.*$', '\1.\2')), 'count', 0, 1), 2), -1)), '^divideSeries\(([^.]*)\.([^,]*),.*$', '\1.\2'), 1), 0, 'min')
    ```

    Query D turns it into `1` or `0`, referring to C as `#C`. `isNonNull(removeAboveValue(#C, 0))` is `1` at or below 0 (alarm) and `0` above it, so `offset(scale(…, -1), 1)` turns it round. `isNonNull` also reads an empty point as `0`, so dividing by `isNonNull(#C)` empties those points again (Graphite divides by zero as empty), and a link with no reading has no status rather than an up one.

    ```text
    aliasSub(divideSeriesLists(offset(scale(isNonNull(removeAboveValue(#C, 0)), -1), 1), isNonNull(#C)), '^.*isNonNull\(([^)]*)\)\)$', 'DOM \1')
    ```

---

## 18. Wireless backhaul (RSL, SNR, rain fade)

**Goal:** one map of a microwave backhaul network: a fiber hub feeding point-to-point radio hops to cell sites, every hop colored by its worst received signal level over the window. It shows which hops are fading and which have lost frame sync, and for each hop its SNR, the modulation adaptive modulation has stepped down to, the capacity left, and how hard the transmitters are working to hold it.

![Wireless backhaul demo](../img/use-cases/wm-wireless-backhaul.png)

Licensed microwave (6 to 42 GHz) and E-band (70/80 GHz) radios report the received signal level (RSL, the radio's RSSI) and the demodulator's SNR or MSE at each end. As rain attenuates the path, automatic transmit power control (ATPC) raises the far end's transmit power first. Once it runs out of headroom, adaptive modulation (ACM) steps down, for example from 4096QAM to 1024QAM to QPSK, trading capacity for a link that stays up. Below the lowest step the hop loses frame sync. The higher the band, the more rain it feels: an E-band hop fades many times deeper than an 11 GHz one in the same storm.

1. Point every hop away from the hub (**A** = the hub side). Bind **A Side Query** to the RSL at **Z** (what A sends) and **Z Side Query** to the RSL at **A**, with **Direction Label** = `at SITE-B` on A and `at TOWER-1` on Z. Put the band in the Z side's **Port Label** (`18 GHz`), with **Port Label Distance** = `10`. Bandwidth isn't used; leave it at `0`.
2. **Signed Values** = on, **Default Link Units** = `dBm`, **Link Value Decimal Places** = `0`, and **Color Scale Mode = Absolute Value** with **Scale Unit** = `dBm`, **Scale Title** = *RSL*, and thresholds on the RSL: below `-75 dBm` red (near the bottom of the modulation ladder, about to lose sync), `-75` to `-52.5 dBm` orange (stepped down from the top modulation), `-52.5` to `-30 dBm` green (4096QAM needs 38 dB SNR, and a 56 MHz channel's noise floor is about `-90.5 dBm`), `-30 dBm` and above purple (receiver overload: the hop needs less power). The bands depend on the radio and channel width; take them from the radio's threshold table (the RSL each modulation needs).
3. **Value Display Mode** = `Min`, so each hop shows the lowest RSL it had in the window, and turn on the **Timeline Slider** to scrub through a storm as it crosses the network.
4. Give each hop a **Status Query** on the radio's link state (`1` = frame sync both ways, `0` = unavailable). A hop that lost sync reads **DOWN**, dashed, with ✕ badges, not its last RSL. With **Enable Traffic Animation** on, turn **Show Animation Legend** off, since there is no traffic for it to explain.
5. Add **Tooltip Extra Metrics**, one series per receiving end: **SNR (min)** (`dB`), **Modulation (min)** with **Units** = `suffix:QAM` on the radio's current QAM order (`4096`, `1024`, … `4`, so it reads `4096 QAM`; `4 QAM` is QPSK), **Air capacity (min)** (`suffix:Mb/s` on capacity in Mb/s, so a 3.7 Gb/s E-band hop reads `3740 Mb/s` rather than rounding to `4 Gb/s` at no decimals), and **Far-end Tx power (max)** (`dBm`). For transmit power the worst is the highest, so set that metric's own **Metric N Value Display Mode** to `Max`.
6. Hover a hop: the mini graph under the tooltip plots both directions' RSL over the window, so the shape of the fade (and the flat top where ATPC held it) shows at a glance.

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_mw_rsl_dbm` | `RSL {{link}} {{device}}` | A/Z Side Query |
| `wm_mw_link_status` | `SYNC {{link}}` | Status Query |
| `wm_mw_snr_db` | `SNR {{link}} {{device}}` | Tooltip: SNR (min) |
| `wm_mw_modulation_qam` | `MOD {{link}} {{device}}` | Tooltip: Modulation (min) |
| `wm_mw_capacity_mbps` | `CAP {{link}} {{device}}` | Tooltip: Air capacity (min) |
| `wm_mw_tx_dbm` | `TX {{link}} {{device}}` | Tooltip: Far-end Tx power (max), metric mode Max |

In the demo, `wm_mw_tx_dbm` is the far end's transmit power, labelled with the receiving radio (`device`), so it sits next to the RSL it explains. Real radios report their own transmit power, labelled with the radio that sends. Move it to the receiving end with a join on a static peer table, for example a `radio_peer_info{link, device, peer}` series with value 1:

```promql
label_replace(
  radio_tx_power_dbm * on (link, device) group_left (peer) radio_peer_info,
  "device", "$1", "peer", "(.*)"
)
```

Many radio MIBs report the modulation as an enumeration (`qpsk(1)`, `qam16(2)`, …) rather than the QAM order. Map it to the order first, for example with a recording rule, because a tooltip metric shows the number it is given.

**Demo:** *Wireless Demo — Microwave backhaul (RSL, SNR, rain fade)*. A fiber hub feeds an 11 GHz hop (23 km) to TOWER-1, which feeds SITE-B at 18 GHz and SITE-E at 15 GHz, and a 23 GHz hop (5 km) to SITE-C, which feeds SITE-D over an 80 GHz E-band hop (2.8 km, 500 MHz channel). In clear sky the 56 MHz hops run 4096QAM (about 500 Mb/s) at `-40` to `-47 dBm`, and the E-band hop 1024QAM (about 3.7 Gb/s) at `-38 dBm`. TOWER-1 to SITE-E was knocked out of alignment in a storm: it receives about `-63 dBm`, 17 dB below plan, and never gets past 256QAM (orange). Every hour a rain cell crosses the south-east:

- Minutes 10 to 20: the E-band hop SITE-C ↔ SITE-D fades by up to 42 dB. ATPC makes up the first 5 dB, then the modulation steps down from 1024QAM to QPSK, and for about 2 minutes at the peak the hop loses frame sync and reads **DOWN**.
- Minutes 12 to 22: HUB ↔ SITE-C fades by up to 7 dB. ATPC makes it all up: the RSL stays put and only the far-end transmit power in the tooltip shows the rain.
- Minutes 16 to 26: TOWER-1 ↔ SITE-B fades by up to 28 dB. After 8 dB of ATPC the RSL falls about 20 dB to `-62 dBm` (orange) and the modulation steps down from 4096QAM to 256QAM.

### Wireless backhaul on other data sources

The demo has a copy on each of InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, titled with the data source first, such as *InfluxDB · Wireless Demo — Microwave backhaul (RSL, SNR, rain fade)*. Every value it shows is a reading the radios report, so nothing has to be computed: each copy reads every series of the `wireless` scenario with one query and names them as the Prometheus legends do (`RSL`, `SYNC`, `SNR`, `MOD`, `CAP` and `TX`).

??? example "The copy's query on each data source"

    | Data source | Query |
    |---|---|
    | InfluxDB (Flux) | The query below, with the *Rename by regex* transformation (`^value (.*)$` → `$1`) |
    | Elasticsearch | Data source *Elasticsearch (optical)*, query `scenario:wireless`; **Average** of `value`, **Terms** on `series.keyword` (size 300), **Date Histogram** on `@timestamp` |
    | Zabbix | Group `WM`, host `wm-wireless`, item `/.*/`, data alignment off |
    | PostgreSQL / MySQL | The query below, in *Time series* format (MySQL quotes `time` with backticks) |
    | Graphite | `aliasSub(aliasByTags(seriesByTag('name=wm_optical', 'scenario=wireless'), 'series'), '__', ' ')` |

    ```flux
    from(bucket: "wm")
      |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
      |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "wireless")
      |> drop(columns: ["scenario"])
      |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
    ```

    ```sql
    SELECT "time", value, series AS metric
    FROM wm_optical
    WHERE $__timeFilter("time") AND scenario = 'wireless'
    ORDER BY "time"
    ```

    While a hop has no frame sync, its radios report no SNR and no modulation, so those series have a gap on every data source, as they do in Prometheus. The tooltip shows the worst value from the rest of the window, and the hop reads **DOWN** from its `SYNC` series. The RSL keeps reading through the fade, so the link's value label never reads **n/a**.

---

## 19. Data-centre leaf-spine fabric (ECMP, MLAG, LACP)

**Goal:** one map of a data-centre fabric, every leaf-to-spine uplink colored by its utilization. It shows whether ECMP is spreading the load evenly, which spine is out, which uplink is flapping, which bundle has lost a member, and which border link is running out of room.

![Leaf-spine demo](../img/use-cases/wm-leaf-spine.png)

In a leaf-spine (Clos) fabric every leaf has one uplink to every spine and runs a routing protocol over each, usually eBGP. So every leaf has as many equal-cost paths to every other leaf as there are spines, and hashes each flow onto one of them (ECMP). When a spine fails, the leaves spread its share over the others: with four spines, each remaining uplink carries a third more. The two leaves of a rack pair up as an MLAG (vPC) pair, joined by a peer link, so a server's bundle can span both. Heavy links outside the fabric, such as border leaf to firewall, are LACP bundles of several ports. A bundle that loses a member stays up with less capacity, so the same traffic fills it further.

1. Use the **Cisco** icons `cisco/nexus-7000` for the spines, `cisco/nexus-5000` for the leaves and `cisco/layer-3-switch` for the border leaves, with `vendors/paloalto-firewall` and `networking/cloud` for the firewalls and the internet. See the [Icon Reference](../icons.md). Put the spines in a row at the top and the leaves in a row below, each MLAG pair side by side.
2. Point every uplink from the leaf (**A**) to the spine (**Z**). **A Side Query** = what the leaf sends up (the leaf interface's transmit rate), **Z Side Query** = what comes down (its receive rate), **Bandwidth** = `400000000000` on both sides. Set **A Side Anchor Point** = *Top* and **Z Side Anchor Point** = *Bottom*, so the uplinks spread along each node's edge instead of meeting in its center. Put both interfaces in the **Direction Label**s, e.g. `Upstream (LEAF-1 Ethernet1/49)` and `Downstream (SPINE-1 Ethernet1/1)`, so the tooltip names them.
3. Keep 64 value labels readable. Turn on **Toggle all as Percentage Throughput**, set **Link Value Decimal Places** = `0` and **Link Font Size** = `9`. Then give each spine's uplinks their own **Label Offset %**, the same on both sides: `40` for SPINE-1's, `54`, `68` and `82` for SPINE-4's. The labels then stand in one row per spine, four rows near the spines (downstream) and four near the leaves (upstream). Leave **Port Label** off the uplinks: four of them meet at every leaf and eight at every spine, too many for labels. The direction labels carry the interfaces instead.
4. MLAG peer links: **A Side Anchor Point** = *Right*, **Z Side Anchor Point** = *Left*, **Bandwidth** = `200000000000` (2 x 100G) and **Port Label** = `Po1`.
5. For each LACP bundle, set **A Bandwidth Query** and **Z Bandwidth Query** to the bundle's live capacity: the members that are up times the member speed. Its utilization then follows the members. A 4 x 100G bundle that loses one is a 300G bundle, and the same 200 Gb/s reads 67% instead of 50%. Without the series, the side has no bandwidth and reads `n/a`. Add **Tooltip Extra Metrics** for the members up and the bundle capacity, with **Scope** = *Whole link* (they belong to the bundle, not to a direction), and one row per member, with **Metric N A Side Query** on the member's transmit and **Metric N Z Side Query** on its receive.
6. Give every link a **Status Query** on its operational status (`1` = up, `0` = down; a bundle is up while any member is), and every switch a node **Status Query**. With **Enable Traffic Animation** on, a link that goes down reads **DOWN**, dashed, with ✕ badges, and **Blink when down** makes it blink. The demo has a second dashboard with animation off: the down links read **DOWN**, dashed, with ✕ badges just the same, but no dots move and nothing blinks.
7. Add a node tooltip metric for the established fabric BGP sessions. On a leaf that is its number of ECMP paths, `4` until a spine or an uplink goes down. Add **CRC errors** to every link's tooltip and **Output discards** to the transit links'.
8. **Value Display Mode** = `Last`, and turn on the **Timeline Slider** to replay a spine reload or a flapping uplink.

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_ls_link_bps` | `{{link}} {{direction}}` | A/Z Side Query (`tx` = A to Z, `rx` = Z to A) |
| `wm_ls_link_status` | `LINK {{link}}` | Status Query |
| `wm_ls_device_status` | `STATUS {{device}}` | Node Status Query |
| `wm_ls_lag_capacity_bps` | `CAP {{link}}` | A/Z Bandwidth Query (bundles); tooltip: Bundle capacity |
| `wm_ls_lag_members_up` | `MEMBERS {{link}}` | Tooltip: LACP members up |
| `wm_ls_lag_member_bps` | `MEMBER {{link}} {{member}} {{direction}}` | Tooltip: one row per member |
| `wm_ls_link_errors` | `ERR {{link}}` | Tooltip: CRC errors |
| `wm_ls_link_discards` | `DISC {{link}} {{direction}}` | Tooltip: Output discards (transit links) |
| `wm_ls_bgp_peers_up` | `BGP {{device}}` | Node tooltip: BGP peers up / ECMP uplinks |

In production the rates come from the interface counters, e.g. `rate(ifHCOutOctets{ifName="Ethernet1/49"}[2m]) * 8` from `snmp_exporter`'s `if_mib`, the status from `ifOperStatus`, and a bundle's capacity from `ifHighSpeed` on the port-channel (in Mb/s, so `* 1e6`), which most switches lower as members drop out. Use the same legends and the links find their series.

**Demo:** *Leaf-spine Demo — DC fabric, ECMP and LACP*, and the same map with animation off, *Leaf-spine Demo — DC fabric, ECMP and LACP (static)*. Four spines and eight leaves: three MLAG pairs of server leaves (LEAF-3 and LEAF-4 are the storage pair) and a pair of border leaves. Every uplink is 400G and runs at about 10 to 50% through the compressed day, with a 40-second microburst on each leaf every 11 minutes. The border leaves hairpin traffic through a firewall each over a 4 x 100G bundle (Po10) and reach the internet over two 100G transit links. Every hour:

- Minutes 5 to 13: BORDER-2 ↔ FW-2's Po10 loses Ethernet1/43. The bundle stays up on 300G and its utilization rises by a third, for example from 50% to 67% (yellow to orange). The tooltip shows 3 members up, a 300 Gb/s capacity and 0 b/s on Ethernet1/43.
- Minutes 17 to 23: SPINE-3 reloads. The node turns red and its eight uplinks read **DOWN**. Every leaf moves SPINE-3's share to the other three spines, so their uplinks rise by a third (30% becomes 40%), and every leaf's BGP count drops to 3.
- Minutes 28 to 36: LEAF-4's uplink to SPINE-2 flaps on a failing optic: down for 45 seconds of every 2 minutes, with 120 to 380 CRC errors a second while it is up. Each time it drops, LEAF-4's other three uplinks rise by a third. Scrub the timeline to watch it go down and come back.
- Minutes 42 to 54: a backup job from the storage leaves fills BORDER-1's transit link. Its egress sits at 95 to 98.5% (dark red) and the output discards climb to about 150,000 packets a second. LEAF-3's uplinks and BORDER-1's downstream carry the extra.

The map draws a bundle as one link, so its members are only in the tooltip, and the four uplinks of a leaf are four separate links. Nothing on the map groups them as one ECMP set.

---

## 20. SD-WAN overlay (tunnels over MPLS, internet and LTE)

**Goal:** one map of an SD-WAN: the hub data centre, every branch, and each branch's circuits with the overlay tunnel that runs over them. It shows how full each circuit is, which tunnels are down, and each tunnel's latency, jitter, loss and SLA class, so a carrier brownout, traffic steered to broadband, a branch running on LTE and a dead tunnel all show at a glance.

![SD-WAN overlay demo](../img/use-cases/wm-sdwan-overlay.png)

An SD-WAN edge builds an IPsec tunnel to the hub over each of its circuits and probes every tunnel (BFD) for latency, jitter and loss in each direction. App-aware routing places each application on a tunnel that meets its SLA class, and moves it when the tunnel stops meeting it. In a hub-and-spoke design each branch has one tunnel per circuit, so draw each branch's circuit to its transport (a cloud for the MPLS carrier, the internet and the LTE carrier) and bind that tunnel's metrics to it: the link is the circuit and the tunnel over it. The plugin draws a link between two nodes; it can't draw the tunnel as a path of its own over the circuits.

1. Use `cisco/branch-office` for the branches, `cisco/router` for the hub's SD-WAN edges, `cisco/layer-3-switch` for the data centre's core, and `networking/mpls`, `networking/cloud` and `cisco/radio-tower` for the transports. See the [Icon Reference](../icons.md).
2. Draw one link per branch and transport, with **A** = the branch. Bind **A Side Query** to the tunnel's traffic toward the hub and **Z Side Query** to its traffic toward the branch, and set each side's **Bandwidth** to the circuit's rate in that direction. Broadband is asymmetric (`500M/50M`), so its upload side fills long before its download side. Name the sides with **Direction Label** = `to the hub` on A and `to BR-NYC` on Z, and put the circuit's rate in A's **Port Label**.
3. Leave **Color Scale Mode** on **Percentage**, so a link is colored by how full its circuit is, and keep **Value Display Mode** = `Last` to see the current state. Turn on the **Timeline Slider** to replay an hour, and **Panel Options → Label Collision Avoidance**, since eight links meet at each transport.
4. Give each link a **Status Query** on the tunnel's BFD state (`1` = up). A tunnel that is down reads **DOWN**, dashed, with ✕ badges, whether its circuit failed or only the tunnel did (an IPsec rekey failure, a BFD timeout). Set **Down Color** to a color that isn't on the utilization scale (the demo uses purple, `#8F3BB8`), so a dead tunnel never looks like a full one.
5. Add four **Tooltip Extra Metrics**, each with **A** = the reading toward the hub and **Z** = the reading toward the branch: **Latency** (`ms`), **Jitter** (`ms`), **Loss** (`percent`) and the **SLA class** the tunnel meets that way (`none`, listed as *Misc → Number*). The demo codes the class as a number, `2` = voice, `1` = business, `0` = default only: give the SLA class metric **Value Mappings** `2 → voice`, `1 → business` and `0 → default`, and the tooltip shows the class's name instead of its number.
6. Draw the hub's own circuits (its MPLS port, internet port and the LTE carrier's private APN) and its LAN links the same way, each bound to the sum of the tunnels over it. Route a circuit around a node in its way with waypoints, as the demo does for the LTE circuit under the INTERNET cloud (see [Polyline links](links.md)).
7. On each branch and hub edge add a node **Tooltip Extra Metric** with how many of its tunnels are up (**Decimals** `0`, so it reads `3`, not `3.0`).

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_sdwan_tunnel_bps` | `{{tunnel}} {{direction}}` | A/Z Side Query of a branch link (`br-nyc/mpls to-hub`, `br-nyc/mpls to-branch`) |
| `wm_sdwan_tunnel_up` | `BFD {{tunnel}}` | Status Query of a branch link |
| `wm_sdwan_tunnel_latency_ms` | `LAT {{tunnel}} {{direction}}` | Tooltip: Latency |
| `wm_sdwan_tunnel_jitter_ms` | `JIT {{tunnel}} {{direction}}` | Tooltip: Jitter |
| `wm_sdwan_tunnel_loss_pct` | `LOSS {{tunnel}} {{direction}}` | Tooltip: Loss |
| `wm_sdwan_tunnel_sla_class` | `SLA {{tunnel}} {{direction}}` | Tooltip: SLA class |
| `wm_sdwan_link_bps` | `{{link}} {{direction}}` | A/Z Side Query of the hub's circuits and LAN links |
| `wm_sdwan_link_up` | `LINK {{link}}` | Status Query of the hub's circuits and LAN links |
| `wm_sdwan_tunnels_up` | `TUNNELS {{device}}` | Node tooltip: Tunnels up |

In production these come from the SD-WAN controller's API (per-tunnel BFD state and the probes' latency, jitter and loss, as Cisco Catalyst SD-WAN Manager reports them in its app-route statistics) through an exporter, and from the edges' tunnel interface counters over SNMP or gNMI. A down tunnel reports 100 % loss and no latency or jitter, as the demo's do.

**Demo:** *SD-WAN Demo — Hub and branches over MPLS, internet and LTE*, and the same map with traffic animation off, *(static)*. The hub's DC-EDGE-1 terminates the MPLS L3VPN and DC-EDGE-2 the internet and the LTE carrier's private APN. Eight branches have an MPLS circuit (50 to 200 Mb/s) and, all but BR-PHX, broadband (300 Mb/s to 1 Gb/s down); BR-SEA and BR-PHX also have an LTE router as a last resort, whose tunnel carries only probes while it waits. Voice, video and ERP (45 % of a branch's traffic) prefer MPLS and the rest goes over broadband. A tunnel meets the voice SLA class with at most 100 ms latency, 1 % loss and 30 ms jitter one way, and the business class with 200 ms, 3 % and 50 ms. Internet traffic is backhauled through the hub's firewalls, so a branch circuit carries only its tunnel. One hour is one business day: branches are quiet at night, back up to the hub over MPLS between 01:00 and 03:00, and are busy from 08:00 to 17:00. Every hour:

- Minutes 14 to 19: BR-CHI's broadband tunnel fails an IPsec rekey and goes down while the circuit stays up. Its link reads **DOWN** with 100 % loss in the tooltip, and BR-CHI's MPLS link carries all its traffic.
- Minutes 24 to 34: a brownout on the MPLS carrier's east PE. The MPLS tunnels of BR-NYC, BR-BOS, BR-PHL and BR-ATL lose up to 4.5 % of their packets and gain up to 140 ms of latency and 38 ms of jitter; their SLA class drops to `0`. From minute 25.5 app-aware routing steers their voice and business traffic to broadband: the four MPLS links empty to a trickle, their broadband links fill, and so does the hub's internet port. The traffic moves back at minute 36.5, once the MPLS tunnels have met their SLA for a while.
- Minutes 38 to 45: a backhoe cuts the fiber into BR-SEA's building, and its MPLS and broadband circuits, which share the conduit, both go down. BR-SEA runs on LTE alone: its MPLS and broadband links read **DOWN**, and its LTE link fills to its 100 Mb/s, red at first, with higher latency and jitter and only the business SLA class.

---

## 21. MPLS core with RSVP-TE LSPs (fast reroute, a PE outage)

**Goal:** one map of a service provider's MPLS backbone: P routers on 100G links, the PE routers on its edge and the customer sites behind them. It shows how full each link is, which links and routers are down, the RSVP-TE LSPs riding each link, and, for each customer VPN, whether its traffic is on the primary or the backup LSP, so a fiber cut and the reroute it causes show at a glance.

![MPLS core demo](../img/use-cases/wm-mpls-core.png)

Each VPN service rides an RSVP-TE LSP per direction from its head-end PE to its tail-end PE, signalled over a primary path with a backup path that avoids it. When a link on the primary path fails, fast reroute (FRR) first sends the traffic around the failed link over a bypass, within milliseconds; then the head end switches the LSP to its backup path, and the links of the primary path empty. The map draws the physical links, so the reroute shows as traffic leaving one set of links and filling another. The plugin can't draw an LSP's path over the links or highlight it, so each customer access link shows its LSPs' traffic in the tooltip instead.

1. Use `cisco/carrier-routing-system` for the P routers, `cisco/router` for the PE routers and `cisco/router-in-building` for the customer sites (CE routers). See the [Icon Reference](../icons.md).
2. Bind **A Side Query** and **Z Side Query** of every link to its traffic each way, with each side's **Bandwidth** at the interface's speed (100G in the core). Name the sides with **Direction Label** = `to P-CHI` on A and `to P-NYC` on Z, and put the interface names in **Port Label** on the core links (`Hu0/0/0/0`).
3. Two links between the same pair of routers (here the two 100G links between P-ATL and P-DAL, which share their traffic equally) need a **Link Offset** each, e.g. `-14` and `14`, so they are drawn side by side with their own labels.
4. Give each link a **Status Query** on its operational status and each router a node **Status Query** on whether it is up. A link that is down reads **DOWN**, dashed, with ✕ badges; set **Down Color** off the utilization scale (the demo uses purple, `#8F3BB8`) so a cut link never looks like a full one. A router that is down turns red.
5. On core and PE links, add **Tooltip Extra Metrics** for the number of RSVP-TE LSPs riding each direction (`none`, **Decimals** `0`) and the discards at each sending end (`pps`), so a reroute shows as LSPs moving and congestion as discards.
6. On each customer access link add two **Tooltip Extra Metrics**, **Primary LSP** and **Backup LSP** (`bps`), each with **A** = the LSP that carries what this site sends and **Z** = the LSP that brings what it receives. Name the access link's sides after the VPN's other site (`to ACME-DC`, `from ACME-DC`). After a reroute, the primary reads `0 b/s` and the backup carries the traffic.
7. Keep **Value Display Mode** = `Last` and turn on the **Timeline Slider** to replay an hour.

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_mpls_link_bps` | `{{link}} {{direction}}` | A/Z Side Query (`p-nyc<->p-chi a-z`, `p-nyc<->p-chi z-a`) |
| `wm_mpls_link_up` | `LINK {{link}}` | Status Query |
| `wm_mpls_device_up` | `STATUS {{device}}` | Node Status Query |
| `wm_mpls_link_lsps` | `LSPS {{link}} {{direction}}` | Tooltip: RSVP-TE LSPs |
| `wm_mpls_link_discards_pps` | `DISC {{link}} {{direction}}` | Tooltip: Discards |
| `wm_mpls_lsp_bps` | `LSP {{lsp}} {{path}}` | Tooltip on access links: Primary LSP, Backup LSP (`LSP acme:nyc->dal primary`) |

In production the link series are interface counters and `ifOperStatus` over SNMP, or gNMI. LSP traffic comes from the head end: `mplsTunnelPerfHCOctets` in the MPLS-TE-STD-MIB (RFC 3812), or the OpenConfig MPLS tunnel counters over gNMI, one series per LSP and path.

**Demo:** *MPLS Demo — Core with RSVP-TE LSPs, fast reroute and a PE outage*, and the same map with traffic animation off, *(static)*. Four P routers, P-NYC, P-CHI, P-ATL and P-DAL, in a square of 100G links, with two between P-ATL and P-DAL. PE-NYC and PE-DAL are dual-homed to two P routers each; PE-CHI and PE-MIA have one uplink. Three L3VPN customers, ACME (New York HQ and Dallas data centre), GLOBEX (New York and Chicago) and INITECH (Miami plant and Dallas office), each have an LSP per direction with a hot-standby backup path. The rest of the network's traffic crosses the core between the P routers over LDP. One hour is one day: the VPNs follow the business day and the rest of the traffic the residential one, busiest in the evening. Every hour:

- Minutes 30 to 37: the P-NYC ↔ P-CHI fiber is cut and the link reads **DOWN**. For the first minute fast reroute carries the ACME and GLOBEX LSPs around the cut over P-NYC, P-ATL, P-DAL and P-CHI, so P-NYC ↔ P-ATL fills. Then PE-NYC, PE-DAL and PE-CHI switch them to their backup paths: PE-NYC's uplink to P-NYC and PE-DAL's to P-CHI empty, PE-NYC's uplink to P-ATL and PE-DAL's to P-DAL fill, and the ACME and GLOBEX access links show their traffic on the backup LSP. The IGP moves the rest of the traffic onto the same detour, so P-ATL ↔ P-DAL and P-DAL → P-CHI run hotter.
- Minutes 42 to 46: PE-MIA reloads after a line-card crash. It turns red, its uplink and INITECH-MIA's access link read **DOWN**, and INITECH's LSPs carry nothing, on either path: a single-homed site has no way round its PE.
- Minutes 49 to 57: a live sports stream from the CDN cache behind P-CHI peaks with the evening, and P-CHI → P-DAL runs out of capacity. It carries 97 to 99 % (dark red), and the tooltip shows the discards climbing.

---

## 22. Internet exchange peering (route servers, PNIs, transit)

**Goal:** one map of a network's peering edge at an internet exchange (IX): its border routers, the IX's switches and route servers, the other members' ports, its private interconnects (PNIs) and its transit. It shows how full each port is, which ports and BGP sessions are down, how close each route-server session is to its max-prefix limit, and where the traffic goes when peering fails, so a dead member port, lost route-server sessions and a congested port show at a glance.

![IX peering demo](../img/use-cases/wm-ix-peering.png)

At an IX, members connect a port to the exchange's switches and exchange routes over BGP: with most members through the IX's route servers (multilateral peering), with a few in sessions of their own (bilateral), and with the biggest over a PNI, a cross-connect of their own. What no peer offers comes from transit. Traffic follows the routes, so when sessions go down their traffic moves to transit. Many IXs publish their members' port traffic and port speeds to their members, so one map can show the exchange next to your own edge. BGP sessions are links too: see [BGP neighbor maps](bgp.md).

1. Use `cisco/router` for your border routers, `cisco/nexus-7000` for the IX's switches, `networking/server` for the route servers, `networking/cloud` for transit providers and cloud members, and an icon per kind of member (`networking/web-service` and `cisco/web-cluster` for content and CDNs, `cisco/university` for a research network, `cisco/radio-tower` for a mobile operator). Put each member's ASN in its node label (`STREAMCO AS64501`). See the [Icon Reference](../icons.md).
2. Draw every port as a link from the IX switch (**A**) to the member (**Z**). Bind **A Side Query** to the traffic the switch sends to the member and **Z Side Query** to what the member sends, set **Bandwidth** to the port speed, and put the speed in Z's **Port Label** (`4×100G`, `2×10G`). Name the sides `to STREAMCO` and `to IX-SW-1` with **Direction Label**. Add the port's discards each way as a **Tooltip Extra Metric** (`pps`).
3. Draw your own IX ports, PNIs, transit and core links the same way. A PNI of two links needs a **Link Offset** each (`-13`, `13`). Turn on **Panel Options → Port Labels Outside Parallel Links**, so each link's port labels go on the outer side of the pair instead of the second link's landing on the first link (see [Port labels on parallel links](links.md#port-labels-on-parallel-links)). A PNI that would cross the exchange can go round it through waypoints, as the demo's do (see [Polyline links](links.md)).
4. Draw each of your route-server sessions as a link from your router (**A**) to the route server (**Z**): **A Side Query** = the prefixes you advertise, **Z Side Query** = the prefixes you receive, **Units** = `short`. Set Z's **Bandwidth** to your max-prefix limit for the session and A's to the route server's limit for you: the color then shows how close the session is to tearing down. Set the link's **Capacity Label** to `Max-prefix limit`, so the tooltip calls the limits that, and the share `Used (%)`, not **Bandwidth** and **Throughput (%)**. Set the link's **Traffic Animation** to `Disabled`, since prefixes aren't traffic, and add the raw BGP state as a **Tooltip Extra Metric** with **Scope** = *Whole link* (a session has one state) and **Value Mappings** for the state's numbers (`1 → Idle` … `6 → Established`), so the tooltip reads `BGP state: Established`.
5. Give every link a **Status Query**: the port's operational status, or the session's state (`1` = Established). A link that is down reads **DOWN**, dashed, with ✕ badges; set **Down Color** off the utilization scale (the demo uses purple, `#8F3BB8`).
6. Keep **Value Display Mode** = `Last`, turn on the **Timeline Slider** to replay an hour, and **Panel Options → Label Collision Avoidance**, since five ports meet at each switch.

The Prometheus queries, each with its **Legend** so the link fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_ix_link_bps` | `{{link}} {{direction}}` | A/Z Side Query of ports, PNIs, transit and core links (`ix-sw-1<->streamco a-z`) |
| `wm_ix_link_up` | `LINK {{link}}` | Status Query of those links |
| `wm_ix_link_discards_pps` | `DISC {{link}} {{direction}}` | Tooltip: Discards |
| `wm_ix_bgp_prefixes` | `PFX {{session}} {{direction}}` | A/Z Side Query of a session (`PFX nw-br1<->rs1 advertised`, `… received`) |
| `wm_ix_bgp_up` | `BGP {{session}}` | Status Query of a session |
| `wm_ix_bgp_state` | `STATE {{session}}` | Tooltip: BGP state |

In production your own links come from SNMP or gNMI and your sessions from the router: `bgpPeerState` in the BGP4-MIB, or the OpenConfig BGP neighbor state and received-prefix counters over gNMI. The other members' port traffic comes from the IX's member portal or API, where it publishes it.

**Demo:** *IX Demo — Peering edge with route servers, PNIs and transit*, and the same map with traffic animation off, *(static)*. Northwind (AS64500), a regional ISP, has two border routers behind its core: NW-BR1 with a 100G port on IX-SW-1, a 2×100G PNI to STREAMCO and 100G of transit from TRANSIT-A, and NW-BR2 with a 100G port on IX-SW-2, a 100G PNI to CLOUDNINE and 100G of transit from TRANSIT-B. Each border router has a session with both route servers, receiving about 112k prefixes against a max-prefix limit of 200k. Ten other members are on the exchange, at 10G to 400G: content networks mostly send, eyeball networks (METRO-ISP, MOBILE-ONE) mostly receive. Northwind peers bilaterally over the IX with METRO-ISP and MOBILE-ONE, and through the route servers with the rest. One hour is one day, busiest from 20:00 to 22:00. Every hour:

- Minutes 12 to 17: GAMEHOST's 2×10G port goes down with a failed line card. Its link reads **DOWN**, and what Northwind exchanged with GAMEHOST moves to transit.
- Minutes 28 to 34: a member leaks a full table to the route servers, which pass it on. Northwind's four route-server sessions turn red as the prefixes climb past 190k, and at minute 28.4 max-prefix tears them all down: they read **DOWN**. Northwind's IX ports drop to its two bilateral peers' traffic, both transit links fill, and the ports of the members it reached through the route servers dip. At minute 34 the IX has filtered the leak, the sessions come back, the full table loads again within half a minute and the traffic returns.
- METRO-ISP's 100G port is too small for its evenings: it runs above 80 % (red) from about 18:00, and at the peak (about minutes 49 to 57) it can't take what the content networks send it. It runs at 98.5 % (dark red), and the tooltip shows the switch discarding what it can't send.

---

## 23. Hybrid cloud: Direct Connect, VPN and VPCs

**Goal:** one map from the on-prem data centre to the cloud: the Direct Connect and VPN paths into an AWS transit gateway, the VPCs behind it, and the way out to the internet and SaaS. It shows which path carries the traffic, when the VPN fails over to its backup tunnel, when the internet path to AWS degrades, and when a VPC drops off the transit gateway.

![Hybrid cloud demo](../img/use-cases/wm-cloud-hybrid.png)

A transit gateway (TGW) is the cloud side's router: on-prem reaches it over Direct Connect (a private circuit from a colocation facility, through a Direct Connect gateway) and over a site-to-site IPsec VPN across the internet, and every VPC joins it with an attachment. An AWS VPN connection has two tunnels, to two AWS endpoints, each good for up to 1.25 Gb/s. With BGP over both, one tunnel is usually preferred and the other is the backup. Traffic from the VPCs to the internet and to SaaS leaves through an egress VPC: its NAT gateway translates the private addresses and its internet gateway (IGW) sends the traffic out. Azure (ExpressRoute and a virtual WAN hub) and Google Cloud (Interconnect and Cloud Router) map the same way.

1. Icons: `cisco/layer-3-switch` for the on-prem core, `vendors/fortinet-firewall` for the firewall that terminates the VPN, `cisco/router` for the router in the colocation facility, `networking/cloud` for the internet, and from the **Cloud** set `cloud/aws-router` for the TGW, `cloud/aws-cloud` for the VPCs, `cloud/aws-firewall` for the NAT gateway and `cloud/aws-switch` for the IGW, with `networking/web-service` for SaaS. See the [Icon Reference](../icons.md). On-prem on the left, the cloud on the right.
2. Point every link away from on-prem (**A** = the on-prem end; the TGW for its attachments). **A Side Query** = what A sends, **Z Side Query** = what comes back. **Bandwidth**: `10000000000` for the on-prem links and Direct Connect, `1250000000` per VPN tunnel (AWS's per-tunnel maximum), and `100000000000` for each TGW attachment (its maximum per Availability Zone, each way). The labels show throughput, colored by utilization, so a tunnel near its 1.25 Gb/s turns red long before the 10G Direct Connect does.
3. Draw the two VPN tunnels as two links between the firewall and the TGW, with **Link Offset** = `-10` and `10` to put them side by side, and the same two **waypoints** to route both past the internet node: the tunnels run over the internet, and the map shows it. Both tunnels join the same two nodes, so give each a **Link Name** (`VPN tunnel 1 (primary)`, `VPN tunnel 2 (backup)`): the tooltip's header and screen readers then tell them apart, and the sides can keep plain **Direction Label**s (`to AWS`, `from AWS`). Put the tunnel's short name in its **Port Label** (`tun1`, `tun2`), and turn on **Panel Options → Port Labels Outside Parallel Links**: the upper tunnel's label goes above it and the lower one's below, with no Port Label Distance.
4. Give every link a **Status Query**: a tunnel's IPsec state, the Direct Connect's BGP state, an attachment's state (`1` = up, `0` = down). With **Enable Traffic Animation** on, a tunnel or attachment that goes down reads **DOWN**, dashed, with ✕ badges. The demo has a second dashboard with animation off, which shows the same down state without moving dots or blinking.
5. Add **Tooltip Extra Metrics** to the tunnels and the Direct Connect: latency (`ms`), packet loss (`percent`), jitter (`ms`) and the BGP prefixes received from AWS (**Decimals** `0`: a count). Give each tunnel **Bandwidth Decimals** `2`, so its tooltip reads `1.25 Gb/s` at the panel's one decimal place. These are measured on the path, not per direction, so set each one's **Scope** to *Whole link*: it gets one **Query** and one row with no side, `Latency: 27 ms`.
6. Color the internet node by the loss on the path to AWS: its **Status Query** on the loss, with **Threshold Mappings** `0 → green`, `1 → orange` (voice and interactive traffic suffer) and `2.5 → red` (TCP throughput collapses), and **Color Target** = *Border*. Name the three colors in the **Status Legend** (`internet loss < 1%`, `internet loss 1–2.5%`, `internet loss ≥ 2.5%`): the Utilization scale is about the links. The node's tooltip shows the loss, latency and jitter, and reads its **Status** in the legend row's words. The tunnels' own values don't change color when the path degrades; the node does.
7. Put each VPC's CIDR in the **Z Port Label** of its attachment (`10.10.0.0/16`), the TGW's no-route drops in its node tooltip, and the NAT gateway's active connections and port allocation errors in its own.
8. **Value Display Mode** = `Last`, and turn on the **Timeline Slider** to replay a failover.

The Prometheus queries, each with its **Legend** so the link and node fields can pick the series by name:

| Query | Legend | Bound to |
|---|---|---|
| `wm_cloud_link_bps` | `{{link}} {{direction}}` | A/Z Side Query (`tx` = A to Z, `rx` = Z to A) |
| `wm_cloud_link_status` | `LINK {{link}}` | Status Query |
| `wm_cloud_path_latency_ms` | `LAT {{link}}` | Tooltip: Latency (tunnels, Direct Connect); internet node tooltip (`LAT internet`) |
| `wm_cloud_path_loss_pct` | `LOSS {{link}}` | Tooltip: Packet loss; internet node Status Query and tooltip (`LOSS internet`) |
| `wm_cloud_path_jitter_ms` | `JITTER {{link}}` | Tooltip: Jitter; internet node tooltip (`JITTER internet`) |
| `wm_cloud_bgp_prefixes` | `PFX {{link}}` | Tooltip: BGP prefixes from AWS |
| `wm_cloud_tgw_noroute_drops_pps` | `NOROUTE {{device}}` | TGW node tooltip |
| `wm_cloud_nat_active_connections` | `CONN {{device}}` | NAT gateway node tooltip |
| `wm_cloud_nat_port_alloc_errors` | `PORTERR {{device}}` | NAT gateway node tooltip |

In production these come from the firewall and the colocation router over SNMP (interface rates, the tunnel interfaces' state, BGP), from a probe such as `blackbox_exporter` for latency and loss, and from CloudWatch through the CloudWatch data source or `yet-another-cloudwatch-exporter`: `TunnelState`, `TunnelDataIn` and `TunnelDataOut` (AWS/VPN), `ConnectionState` and `ConnectionBpsEgress` (AWS/DX), `BytesIn`, `BytesOut` and `PacketDropCountNoRoute` per attachment (AWS/TransitGateway), and `ActiveConnectionCount` and `ErrorPortAllocation` (AWS/NATGateway). The byte counts (`TunnelDataIn`, `BytesIn` and the rest) are per period: divide the period's sum by its length in seconds and multiply by 8 for bits per second.

**Demo:** *Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs*, and the same map with animation off, *Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs (static)*. The prod and data VPCs reach on-prem over the 10G Direct Connect (about 9 ms), staging and shared services over the VPN on tunnel 1 (about 27 ms), with tunnel 2 idle apart from BGP keepalives. Every flow follows the compressed day, with a 30-second burst per VPC every 9 minutes. Every hour:

- Minutes 5 to 13: tunnel 1 goes down (dead peer detection). It reads **DOWN**, its latency, loss and jitter stop, and BGP moves its traffic to tunnel 2, whose label jumps from a few kb/s to several hundred Mb/s.
- Minutes 20 to 32: the internet path to AWS browns out. Loss climbs to about 4.5% and latency from about 24 to 105 ms at minute 26, then recovers. The internet node turns orange, then red, and back. TCP backs off, so the tunnel's throughput sags by up to a third. The Direct Connect is unaffected.
- Minutes 40 to 46: the data VPC's attachment is deleted and re-created in a change. It reads **DOWN** and carries nothing. The Direct Connect gateway still advertises the VPC's CIDR, since its allowed prefixes are set by hand, so on-prem keeps sending to the VPC: the Direct Connect still carries that traffic toward AWS, the TGW drops it, and its no-route drops climb into the hundreds of thousands of packets a second. Nothing comes back, so only the Direct Connect's traffic toward on-prem falls, by the data VPC's share. The tunnels' BGP prefixes fall from 18 to 13 and the Direct Connect's stay at 18.

The map can't show that a tunnel rides the internet beyond drawing it past the internet node: the brownout colors the node, not the tunnels. Nor does it mark which tunnel is the backup, so the failover shows only as the traffic moving from one tunnel to the other.

---

## Tips that apply everywhere

- **Template variables** (`$var`, `${var}`) are resolved at draw time in labels (node, port, direction, legend and status legend), queries, status queries, dashboard links, bandwidth queries, link units, second readings (query, unit and label) and tooltip metrics — build one panel that serves many sites.
- **Export SVG/JSON** from the Export section to share diagrams or move a map between panels.
- Keep series **display names unique and readable** — that's how weathermap matches queries to links/nodes.
