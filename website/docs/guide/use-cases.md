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

1. Add nodes `SW-CORE` and `BKB-CARPINA`.
2. Add a link A=`SW-CORE`, Z=`BKB-CARPINA`.
   - **A Side Query** = the outbound direction A→Z — `SW-CORE`'s interface *bits sent*; **A Bandwidth #** = link capacity (e.g. `20000000000`).
   - **Z Side Query** = the reverse direction Z→A. Use either `BKB-CARPINA`'s *bits sent* **or** `SW-CORE`'s *bits received* (both represent Z→A) — not `BKB-CARPINA`'s *bits received*, which is the same A→Z direction as the A side; **Z Bandwidth #** = same capacity.
3. Set **A Direction Label** = `Outbound`, **Z Direction Label** = `Inbound`.
4. Add **Port Labels** (e.g. `Eth-Trunk12`) so the physical interface is visible.
5. Give each node an **Icon** — the plugin bundles 1084 icons in 13 sets, including Cisco, networking, **optical** (ROADM, amplifier, transponder, OLT, ONU, splitter and more), vendors, cloud, database, computer, **country flags** (ISO 3166, circle and square) and **rack parts** (faceplates, PSU, fans, PDU, ports), plus custom icon URLs. See the [Icon Reference](../icons.md).
6. Color scale: `0→green, 50→yellow, 80→orange, 95→red` with **Color Scale Mode = percent**.

Hovering the link shows usage, bandwidth, throughput %, and a mini graph.

**Demo:** *WAN Demo — Utilization* — 8 devices, parallel core links, a VIA-curved long-haul, and click-through from the SITE nodes to the floor-plan dashboard.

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
4. Use the timestamp label to correlate with alerts/logs. Press **Live** to return to now.

**Demo:** *WAN Demo — Incident Replay (timeline)* — `SITE-DFW` goes down for ~2 minutes every 10; scrub back to watch its link collapse and recover.

---

## 4. Data-center floor plan (background follows the map)

**Goal:** overlay devices on a floor plan or rack layout that zooms/pans with the map.

![Building floor plan demo](../img/use-cases/wm-floorplan.png)

!!! tip "Background image hosting"
    The background is a **URL** — any `http://` or `https://` link works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). `data:` URLs are rejected. Details: [Panel Options → Background](panel-options.md#background).

1. **Panel Options → Background → Image**: paste the floor-plan image URL; set **Image Fit** to `contain`.
2. Enable **Move With Map** so the image scales and pans with the nodes.
3. Place nodes on top of the plan at their physical locations; use the **Grid** for alignment.
4. Add links to show inter-rack or inter-room traffic.

**Demo:** *WAN Demo — Building Floor Plan* — firewall, core switch, top-of-rack switches, and storage placed over a server-room plan; clicking `RACK1-TOR` drills into its rack port diagram (scenario 10).

---

## 5. Multi-hop path with VIAs

**Goal:** draw a link that routes around other elements or represents a multi-hop path.

![Multi-hop VIA demo](../img/use-cases/wm-multihop.png)

1. Create the A and Z nodes and a direct link.
2. In edit mode, **double-click** the link to drop a VIA, then **drag** it to the bend point.
3. Repeat to add more bends. Use **Arrow Meeting Point (%)** to place the direction arrows on the most meaningful segment.
4. **Right-click** any VIA to remove it later.

**Demo:** *WAN Demo — Multi-hop Path (VIAs)* — one DC interconnect routed through three VIA points; the A-side value rides the first segment and the Z-side value the last, exactly as VIA editing produces.

---

## 6. Device health overview (status coloring)

**Goal:** at-a-glance device health without reading numbers.

![Device health demo](../img/use-cases/wm-device-health.png)

1. For each node, open **Status** and set a **Query** (e.g. `up`, CPU %, temperature).
2. Add **Threshold Mappings** (`value ≥ threshold → color`) and pick a **Color Target** (Border / Background / Both).
3. Optionally add **node Tooltip** metrics (latency, packet loss, CPU) so hovering shows the detail behind the color.

**Demo:** *WAN Demo — Device Health* — every device is colored by packet-loss mappings (green &lt;1%, orange 1–50%, red above); hover any node for its latency/loss tooltip.

---

## 7. Parallel links between the same nodes

**Goal:** show a LAG/port-channel or redundant paths as separate lines.

![Parallel LAG links demo](../img/use-cases/wm-parallel-lag.png)

1. Add multiple links between the same two nodes.
2. Give each a different **Link Offset (parallel links)** value (e.g. `-8`, `0`, `+8`) so they spread apart.
3. Set each link's own query so the members are individually visible.

**Demo:** *WAN Demo — Parallel Links (LAG members)* — a three-member LAG with per-member queries, port labels, and utilization percentages; unequal hashing shows one member running hot.

---

## 8. Clickable drill-down map

**Goal:** click a device to open its detailed dashboard.

1. Give each node a **Dashboard Link** (e.g. `/d/abc/switch-detail?var-host=$host`).
2. Use `${var}` template variables in labels, queries, and links for dynamic, reusable maps.
3. In view mode, clicking the node navigates to the target (safely, in a new tab by default).

**Demo:** the demo dashboards form a drill-down chain — *Global Backbone* → click `NYC` → *WAN Utilization* → click a `SITE` → *Building Floor Plan* → click `RACK1-TOR` → *Rack Port Status*.

---

## 9. Global backbone on a world map

**Goal:** intercontinental links (e.g. USA ↔ Europe ↔ Middle East) drawn over real geography.

![Global backbone demo](../img/use-cases/wm-global-backbone.png)

!!! tip "Background image hosting"
    The background is a **URL** — any `http://` or `https://` link works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). `data:` URLs are rejected. Details: [Panel Options → Background](panel-options.md#background).

1. Use a world-map image as the **Background** (public-domain equirectangular SVGs are available on [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:SVG_blank_maps_of_the_world)); set **Image Fit** to `contain` and enable **Move With Map**.
2. Place a node per PoP/city at its location on the map; the bundled **Country Flags** icon set (ISO two-letter codes) marks each PoP's country.
3. Add the submarine/backbone links between them with per-direction queries and capacities; use **Port Labels** for the cable/system names.

**Demo:** *WAN Demo — Global Backbone (map background)* — NYC, London, Frankfurt, and Dubai over a recolored public-domain world map; clicking `NYC` drills into the regional WAN. The London–Dubai cable (EIG-1) follows its sea route as a polyline, which keeps it and its labels apart from the overland Frankfurt–Dubai link. Cities that sit close together on a world map leave no room for a link's labels, so the demo links only distant PoPs.

---

## 10. Rack / switch port status board

**Goal:** a faceplate-style board showing every switch port's status at a glance.

![Rack port status demo](../img/use-cases/wm-rack-ports.png)

!!! tip "Background image hosting"
    The background is a **URL** — any `http://` or `https://` link works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). `data:` URLs are rejected. Details: [Panel Options → Background](panel-options.md#background).

1. Use a rack/faceplate drawing as the **Background** image.
2. Add one small node per port (label = port number) positioned over the faceplate; no links needed.
3. Set each node's **Status Query** to that port's status series and add **Threshold Mappings** — e.g. `0 → red` (down), `1 → green` (up), `2 → gray` (admin-disabled) — with **Color Target = Background**.

**Demo:** *WAN Demo — Rack Port Status* — 24 access ports plus two 10G uplinks; ports 7/19 are hard down, port 13 flaps every ~5 minutes, 23/24 are admin-disabled.

---

## 11. Rack cabling & power redundancy (multi-device rear view)

**Goal:** one rack's elevation drawn the way a company rack diagram is — patch panel, router, firewall, switches with cable managers, console server, 1U and 2U servers, KVM drawer, SAN and NAS storage, UPS — with the actual cable runs between ports **and** the A/B power feeds, so a failed feed or unpatched port is visible at a glance.

![Rack cabling demo](../img/use-cases/wm-rack-cabling.png)

!!! tip "Background image hosting"
    The background is a **URL** — any `http://` or `https://` link works, or drop the file in Grafana's `public/` folder and reference it as `public/img/<name>` (air-gap friendly). `data:` URLs are rejected. Details: [Panel Options → Background](panel-options.md#background).

1. Draw the rack elevation (U-numbered rails, device faceplates at their real heights, cable managers, a cable channel, vertical PDU strips) as the **Background** image with **Move With Map** enabled. Blank panels between the network, compute and storage groups keep the drawing readable.
2. Add one small node per port/NIC/PSU-inlet/PDU-outlet, placed over the drawn openings, each with a **Status Query** and threshold mappings (`0 → red`, `1 → green`, `2 → gray`).
3. Draw each network cable as a link between the two port nodes it patches and route it with **waypoints**: down into the cable manager under the device, along the channel, and along the server's row into the NIC, so it never crosses another port. Give each cable its live traffic query, and set each side's label offset so the value pills sit on the cable's last straight run.
4. Draw power cables from the PDU outlet at each device's height to its PSU inlet, with the PDU outlet as the **A side** and **Single Direction** on, so one arrow leads feed → server; set **Units** to `watt` and use each PSU's **per-feed** power-draw series on both sides of its cable (e.g. `power{feed="A"}` on the A-feed cable, `{feed="B"}` on the B-feed cable) — that way a dead outlet shows 0 W on its own cable while the surviving feed carries the full draw.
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

2. **Panel Options → Label Collision Avoidance** — overlapping value labels nudge themselves apart along their own links automatically, replacing hand-tuned label offsets.
3. **Panel Options → Hide Labels When Zoomed Out** — value labels disappear once you zoom out past the configured number of scroll steps and return as you zoom in, keeping the overview clean.
4. **Panel Options → Status Legend** — a built-in legend with your own color+label rows (visible top-left in the screenshots), positioned in panel percent coordinates.
5. **Per link: Single Direction (A → Z)** — flows that physically go one way (power feeds, one-way replication) render as one full-length line with a single arrow into the destination and one value label, instead of the two-sided default.
6. **Per node: Label Font Size / Bold** (under the node's Advanced section) — emphasize important labels (here the PSU inlet `A`/`B` markers) while structural labels stay muted.
7. **Panel Options → [Layers](panel-options.md#layers-hide-what-you-dont-need-right-now)** — when a map carries more text than any one question needs, switch a whole category off: node labels, value labels, or port labels. The configuration stays put; only the drawing changes, so the same dashboard can be a traffic view, a cabling view, and a status wall in turn.

    ![The same rack map with node and port labels hidden](../img/getting-started/layers-after.png)

**Demo:** *WAN Demo — Interactive Rack View* — the rack-cabling topology with the first six features enabled: hover any cable to trace it, note the one-way power feeds carrying live wattage into each PSU inlet, and zoom out two steps to watch the labels declutter. *WAN Demo — Layer Visibility* is the same rack deliberately over-labelled, for practising the layer switches.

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

    The legend reads `-100 dBm to -41 dBm` … `≥ 0 dBm`. Rename its title (e.g. *Rx power*).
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
5. On each ONU/ONT node, set the **Status → Query** to the unit's status series (`1` = up, `0` = loss of signal). A unit that loses its light turns red. Give its links a **Status Query** too, so they read **DOWN** and stop animating instead of showing `0 b/s`.
6. Add a node **Tooltip** metric for **Rx power** with **Units** = `dBm`. Hovering a unit shows its receive power (e.g. `-23.8 dBm`). Compare the units behind the splitter (SBU, CBU, the home ONT, MxU) with the GPON class B+ budget (about `-28 dBm`), and the VIP ONT and curb unit with the budget of their point-to-point GE optics.
7. Optional: group the access scenarios in dashed boxes, drawn as an SVG background image in the map's own coordinates with **Move With Map** on, so the boxes stay under their nodes when you pan or zoom. Step by step: [Panel Options → Zones](panel-options.md#zones-dashed-boxes-that-group-nodes).

**Demo:** *FTTx Demo — PON access network (animated)*. The traffic adds up the way a real PON does. Each branch carries its subscribers' traffic plus GEM framing overhead, and the OLT's PON port carries the sum of the branches. The voice trunks (PBX, BTS, Node B) go out over SDH, and the rest goes over the packet network. Every 9 minutes the home ONT's drop fiber is bent for 90 seconds: its receive power falls to about `-31.5 dBm`, below the class B+ sensitivity, so the ONT loses signal, turns red, and its links go **DOWN**.

---

## 16. DWDM transport ring (span loss, OSNR, LOS)

**Goal:** one map of a DWDM line system: ROADMs in a ring with in-line amplifiers between them, every fiber span colored by its worst receive power over the window. It shows which span is losing light and how fast, which one has lost it entirely, and each span's loss, OSNR, pre-FEC BER and Q-factor.

![DWDM ring demo](../img/use-cases/wm-dwdm-ring.png)

Each link is one span, the fiber pair between two amplifier sites (a ROADM or an in-line amplifier hut). Operators watch the span rather than the lightpath because that is where the fiber is: a bend, a dirty connector or a cut shows up first as a change in span loss, long before the channels running over it start to fail.

1. Use the **Optical** icons: `optical/roadm` for the add/drop sites and `optical/amplifier` for the in-line amplifier (ILA) huts. See the [Icon Reference](../icons.md).
2. Point every span the same way round the ring (**A** sends to **Z**). Bind **A Side Query** to the per-channel receive power at **Z** (the light A sent) and **Z Side Query** to the receive power at **A**. Name the sides after where the light is read: **Direction Label** = `Rx at ILA-1` on A and `Rx at ROADM-1` on Z. Bandwidth isn't used; leave it at `0`.
3. **Signed Values** = on, **Default Link Units** = `dBm`, **Link Value Decimal Places** = `1`, and **Color Scale Mode = Absolute Value** with thresholds for an amplifier's input: below `-25 dBm` red (out of OSNR margin), `-25` to `-22 dBm` orange (low margin), `-22` to `-8 dBm` green, `-8 dBm` and above purple (preamplifier overload). See [use case 14](#14-optical-level-maps-dbm) for how signed values and the thresholds behave.
4. **Value Display Mode** = `Min`. Each span then shows the lowest receive power it had in the window, not the last sample, so a span that sagged for a minute an hour ago is still orange when you look. The mode applies to every series on the panel that has no mode of its own, status included: a span that lost its light at any time in the window reads **DOWN** until the event leaves the window. Turn on the **Timeline Slider** to scrub to the moment it happened.
5. Give each span a **Status Query** on the line system's loss-of-signal state (`1` = light on both fibers, `0` = LOS). With **Enable Traffic Animation** on, a span in LOS reads **DOWN** with ✕ badges, which is not the same as **n/a** (no reading collected). The ✕ badges are hidden in edit mode and when the viewer's system asks for reduced motion; **DOWN** still shows. The spans have no bandwidth, so no dots move; turn **Show Animation Legend** off, since there is no traffic for it to explain.
6. Add four **Tooltip Extra Metrics** per span, one series per direction: span loss (Tx at A minus Rx at Z, **Units** = `dB`), OSNR (`dB`), pre-FEC BER (`sci`, scientific notation, so it reads `1.6e-3`) and Q-factor (`dB`). For OSNR and Q the worst is the lowest value, which the panel's **Value Display Mode = Min** already gives. For span loss and BER the worst is the highest, so set those two metrics' own **Metric N Value Display Mode** to `Max` in the link editor, and label them that way, e.g. *Span loss (max)*. All four are plain range queries, so they follow the timeline when you scrub it. A range query is sampled once per panel step, so a peak shorter than one step can be missed; if you need the exact worst value in the window, use an instant `max_over_time(…[$__range])` query instead, which doesn't follow the timeline.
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

---

## 17. Data-center and campus optics (SFP DOM)

**Goal:** one map of the switch-to-switch fiber in a data center and across a campus, colored by how much light each receiver has to spare. It shows which links are running out of margin, which one has lost its light, and each transceiver's own readings: receive and transmit power, laser bias and temperature.

![SFP DOM demo](../img/use-cases/wm-sfp-dom.png)

Every SFP, SFP+ and QSFP optic with digital optical monitoring (DOM, SFF-8472) reports these readings, and also carries its own alarm and warning thresholds. Switches expose both, over SNMP (vendor MIBs such as Cisco's `CISCO-ENTITY-SENSOR-MIB` or Juniper's `JUNIPER-DOM-MIB`; the standard `ENTITY-SENSOR-MIB` carries the readings but no thresholds), gNMI/OpenConfig (`/components/component/transceiver`) or the CLI (`show interfaces transceiver detail`). The thresholds differ by optic: a 10GBASE-SR receiver is in trouble at `-11 dBm`, a 10GBASE-ZR receiver is fine at `-20 dBm`. So color each receiver by its **margin**, the receive power minus the optic's own low-warning threshold, and one color scale fits every optic on the map.

1. Point every link from the core out (**A** = the core switch). Each side is one transceiver: bind **A Side Query** to the margin at the **Z** end (the light A sent) and **Z Side Query** to the margin at the **A** end. Name the sides after the transceiver: **Direction Label** = `at LEAF-1` on A and `at CORE-1` on Z. Bandwidth isn't used; leave it at `0`.
2. **Signed Values** = on, **Default Link Units** = `dB`, **Link Value Decimal Places** = `1`, and **Color Scale Mode = Absolute Value** with thresholds on the margin: below `0 dB` red (under the optic's rated sensitivity: DOM warning, errors likely), `0` to `3 dB` orange (no room for one more dirty connector or patch panel), `3 dB` and above green. Rename the legend title (e.g. *Rx margin*). The low-warning threshold is usually the optic's rated receiver sensitivity (`-11.1 dBm` for 10GBASE-SR, `-14.4` for LR, `-15.8` for ER, about `-24` for ZR).
3. **Value Display Mode** = `Min`, so each receiver shows the least margin it had in the window, and the **Timeline Slider** to scrub back to when it happened (see [use case 16](#16-dwdm-transport-ring-span-loss-osnr-los)).
4. Give each link a **Status Query** that compares the receive power at both ends with each optic's DOM **low-alarm** threshold: `1` while both are above it, `0` once either falls below. Loss of signal (the receiver reads its `-40 dBm` floor) is the extreme case. With **Enable Traffic Animation** on, the link then reads **DOWN**, dashed, with ✕ badges. A margin below `0 dB` is a warning; below the alarm threshold the link is down. Turn **Show Animation Legend** off, since there is no traffic for it to explain.
5. Add **Tooltip Extra Metrics**, one series per transceiver: **Rx power (min)** and **Tx power (min)** (`dBm`), the DOM **Rx low warning** and **Rx low alarm** thresholds (`dBm`), **Laser bias (max)** (`mamp`, *Milliampere*) and **Temperature (max)** (`celsius`). For bias and temperature the worst is the highest value, so, as for span loss in use case 16, set their **Metric N Value Display Mode** to `Max`.
6. A link without DOM, such as a passive copper DAC, has no readings: it shows **n/a** in the plain link color. Leave its **Status Query** empty, since no reading is not a fault. A **Status Query** whose series is missing reads **DOWN**.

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

---

## 18. Wireless backhaul (RSL, SNR, rain fade)

**Goal:** one map of a microwave backhaul network: a fiber hub feeding point-to-point radio hops to cell sites, every hop colored by its worst received signal level over the window. It shows which hops are fading and which have lost frame sync, and for each hop its SNR, the modulation adaptive modulation has stepped down to, the capacity left, and how hard the transmitters are working to hold it.

![Wireless backhaul demo](../img/use-cases/wm-wireless-backhaul.png)

Licensed microwave (6 to 42 GHz) and E-band (70/80 GHz) radios report the received signal level (RSL, the radio's RSSI) and the demodulator's SNR or MSE at each end. As rain attenuates the path, automatic transmit power control (ATPC) raises the far end's transmit power first. Once it runs out of headroom, adaptive modulation (ACM) steps down, for example from 4096QAM to 1024QAM to QPSK, trading capacity for a link that stays up. Below the lowest step the hop loses frame sync. The higher the band, the more rain it feels: an E-band hop fades many times deeper than an 11 GHz one in the same storm.

1. Point every hop away from the hub (**A** = the hub side). Bind **A Side Query** to the RSL at **Z** (what A sends) and **Z Side Query** to the RSL at **A**, with **Direction Label** = `at SITE-B` on A and `at TOWER-1` on Z. Put the band in the Z side's **Port Label** (`18 GHz`), with **Port Label Distance** = `10`. Bandwidth isn't used; leave it at `0`.
2. **Signed Values** = on, **Default Link Units** = `dBm`, **Link Value Decimal Places** = `0`, and **Color Scale Mode = Absolute Value** with thresholds on the RSL: below `-75 dBm` red (near the bottom of the modulation ladder, about to lose sync), `-75` to `-52.5 dBm` orange (stepped down from the top modulation), `-52.5` to `-30 dBm` green (4096QAM needs 38 dB SNR, and a 56 MHz channel's noise floor is about `-90.5 dBm`), `-30 dBm` and above purple (receiver overload: the hop needs less power). The bands depend on the radio and channel width; take them from the radio's threshold table (the RSL each modulation needs).
3. **Value Display Mode** = `Min`, so each hop shows the lowest RSL it had in the window, and turn on the **Timeline Slider** to scrub through a storm as it crosses the network.
4. Give each hop a **Status Query** on the radio's link state (`1` = frame sync both ways, `0` = unavailable). With **Enable Traffic Animation** on, a hop that lost sync reads **DOWN**, dashed, with ✕ badges, not its last RSL. Turn **Show Animation Legend** off, since there is no traffic for it to explain.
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

---

## 23. Hybrid cloud: Direct Connect, VPN and VPCs

**Goal:** one map from the on-prem data centre to the cloud: the Direct Connect and VPN paths into an AWS transit gateway, the VPCs behind it, and the way out to the internet and SaaS. It shows which path carries the traffic, when the VPN fails over to its backup tunnel, when the internet path to AWS degrades, and when a VPC drops off the transit gateway.

![Hybrid cloud demo](../img/use-cases/wm-cloud-hybrid.png)

A transit gateway (TGW) is the cloud side's router: on-prem reaches it over Direct Connect (a private circuit from a colocation facility, through a Direct Connect gateway) and over a site-to-site IPsec VPN across the internet, and every VPC joins it with an attachment. An AWS VPN connection has two tunnels, to two AWS endpoints, each good for up to 1.25 Gb/s. With BGP over both, one tunnel is usually preferred and the other is the backup. Traffic from the VPCs to the internet and to SaaS leaves through an egress VPC: its NAT gateway translates the private addresses and its internet gateway (IGW) sends the traffic out. Azure (ExpressRoute and a virtual WAN hub) and Google Cloud (Interconnect and Cloud Router) map the same way.

1. Icons: `cisco/layer-3-switch` for the on-prem core, `vendors/fortinet-firewall` for the firewall that terminates the VPN, `cisco/router` for the router in the colocation facility, `networking/cloud` for the internet, and from the **Cloud** set `cloud/aws-router` for the TGW, `cloud/aws-cloud` for the VPCs, `cloud/aws-firewall` for the NAT gateway and `cloud/aws-switch` for the IGW, with `networking/web-service` for SaaS. See the [Icon Reference](../icons.md). On-prem on the left, the cloud on the right.
2. Point every link away from on-prem (**A** = the on-prem end; the TGW for its attachments). **A Side Query** = what A sends, **Z Side Query** = what comes back. **Bandwidth**: `10000000000` for the on-prem links and Direct Connect, `1250000000` per VPN tunnel (AWS's per-tunnel maximum), and `100000000000` for each TGW attachment (its default per Availability Zone, each way). The labels show throughput, colored by utilization, so a tunnel near its 1.25 Gb/s turns red long before the 10G Direct Connect does.
3. Draw the two VPN tunnels as two links between the firewall and the TGW, with **Link Offset** = `-10` and `10` to put them side by side, and the same two **waypoints** to route both past the internet node: the tunnels run over the internet, and the map shows it. Put the tunnel's name in its **Port Label** (`tun1`, `tun2`) and in its **Direction Label**s (`tun1 (primary) to AWS`). The tooltip's header names only the two nodes, the same for both tunnels, so the direction labels are what tell them apart there. Push the lower tunnel's port label below its line with a negative **Port Label Distance**.
4. Give every link a **Status Query**: a tunnel's IPsec state, the Direct Connect's BGP state, an attachment's state (`1` = up, `0` = down). With **Enable Traffic Animation** on, a tunnel or attachment that goes down reads **DOWN**, dashed, with ✕ badges. The demo has a second dashboard with animation off, which shows the same down state without moving dots or blinking.
5. Add **Tooltip Extra Metrics** to the tunnels and the Direct Connect: latency (`ms`), packet loss (`percent`), jitter (`ms`) and the BGP prefixes received from AWS. These are measured on the path, not per direction, so bind only **Metric N Inbound Query**.
6. Color the internet node by the loss on the path to AWS: its **Status Query** on the loss, with **Threshold Mappings** `0 → green`, `1 → orange` (voice and interactive traffic suffer) and `2.5 → red` (TCP throughput collapses), and **Color Target** = *Border*. Its tooltip shows the loss, latency and jitter. The tunnels' own values don't change color when the path degrades; the node does.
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

**Demo:** *Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs*, and the same map with animation off, *Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs (static)*. The prod and data VPCs reach on-prem over the 10G Direct Connect (about 9 ms), staging and shared services over the VPN on tunnel 1 (about 25 ms), with tunnel 2 idle apart from BGP keepalives. Every flow follows the compressed day, with a 30-second burst per VPC every 9 minutes. Every hour:

- Minutes 5 to 13: tunnel 1 goes down (dead peer detection). It reads **DOWN**, its latency, loss and jitter stop, and BGP moves its traffic to tunnel 2, whose label jumps from a few kb/s to several hundred Mb/s.
- Minutes 20 to 32: the internet path to AWS browns out. Loss climbs to about 4.5% and latency from about 24 to 105 ms at minute 26, then recovers. The internet node turns orange, then red, and back. TCP backs off, so the tunnel's throughput sags by up to a third. The Direct Connect is unaffected.
- Minutes 40 to 46: the data VPC's attachment is deleted and re-created in a change. It reads **DOWN** and its traffic stops. What on-prem still sends to the VPC over Direct Connect is dropped at the TGW, so the TGW's no-route drops climb into the hundreds of thousands of packets a second, and the Direct Connect's traffic drops by the data VPC's share.

The map can't show that a tunnel rides the internet beyond drawing it past the internet node: the brownout colors the node, not the tunnels. Nor does it mark which tunnel is the backup, so the failover shows only as the traffic moving from one tunnel to the other.

---

## Tips that apply everywhere

- **Template variables** (`$var`, `${var}`) are resolved at draw time in labels, queries, status queries, dashboard links, and bandwidth queries — build one panel that serves many sites.
- **Export SVG/JSON** from the Export section to share diagrams or move a map between panels.
- Keep series **display names unique and readable** — that's how weathermap matches queries to links/nodes.
