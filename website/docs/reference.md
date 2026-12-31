# Reference

This page lists editing fields and the [saved map JSON format](#saved-map-json), including types, defaults and optional features. For task-based instructions, see the guides.

## Node

---

| Field | Type | Description |
|-------|------|-------------|
| X | `number` | X position |
| Y | `number` | Y position |
| Label | `string` | Text displayed on the node, when set to an empty string the node's outline is not drawn |
| Dashboard Link | `string` | URL which clicking on this node will direct you to |
| **Icon:** |
| - Icon | `Icon` | SVG icon drawn with the node, or a custom image |
| - Width | `number` | Bounding width (icon will maintain its original aspect ratio) |
| - Height | `number` | Bounding height (icon will maintain its original aspect ratio) |
| - Padding Horizontal | `number` | Padding in pixels to the left and right of the icon |
| - Padding Vertical | `number` | Padding in pixels above and below the icon |
| - Draw Inside | `boolean` | Draw the icon within the outline of the node |
| **Padding:** |
| - Horizontal | `number` | Padding to the left and right of the label |
| - Vertical | `number` | Padding above and below the label |
| **Status** |
| - Query | `Query` | Query for the Node's status. Below 1 is DOWN, 1 or above is UP; no reading follows Missing Data Shows As |
| - Missing Data Shows As | `select` | Panel default, Unknown, Down or Lowest threshold, for a status with no reading |
| - Down Color | `picker` | The color to outline the node with when DOWN |
| **Advanced:** |
| - Constant Spacing | `boolean` | Use global link spacing values for this node |
| - Compact Vertical Links | `boolean` | Do not allow the node to grow vertically |
| - Use As Connection | `boolean` | Draw this node as a connection for use with two links |
| **Colors:** |
| - Background Color | `picker` |
| - Border Color | `picker` |
| - Font Color | `picker` |

## Link

---

| Field | Type | Description |
|-------|------|-------------|
| Link Name | `string` | Optional name, e.g. `VPN tunnel 1`, for the tooltip header, the screen-reader name and the link list; empty names the link by its ends (`A → Z`) |
| **A/Z Side:** |
| - Side | `Node ` |
| - Query | `Query` | Query for link throughput |
| - Second reading | `Query` | Optional second value shown after the first on this side's label, e.g. traffic next to Rx power. Text only: the color follows Query. The field is named by the side's Direction Label, else its node ("Second reading at CORE-A") |
| - Bandwidth # | `number` | Manual entry for link bandwidth |
| - Bandwidth Query | `Query` | Query for link bandwidth |
| - Label Offset % | `number` | Distance along this link at which to draw the throughput information |
| - Anchor Point | `Anchor` |
| - Dashboard Link | `string` | URL which clicking on this link will take you to |
| **Options:** |
| - Link Type | `select` | None, Network, Fiber, Copper, Power, Management, Storage, Logical or Custom. Visual only: lends defaults for Line Style, Single Direction and Value Labels, a marker and a legend row. See [Link types](guide/links.md#link-types) |
| - Type Name | `string` | What a Custom type is called, for the tooltip, the legend, the marker's letter and screen readers. Shown for Custom only |
| - Line Style | `select` | Type default, Solid, Dashed, Dotted or Dash-dot. The link's own wins over its type's; a down or Unknown link keeps its status dash |
| - Value Labels | `select` | Type default, Shown or Hidden. The link's own wins over its type's |
| - Color Scale | `Scale profile` | The color scale this link uses: Default (panel scale), or one of the map's scale profiles. Shown once the map has a profile |
| - Units | `Unit` | The units for this link's throughput and bandwidth queries, defaults to `bits/sec (IEC)` |
| - Capacity Label | `string` | What the sides' Bandwidth is when it isn't bandwidth, e.g. `Max-prefix limit`: the tooltip names its Bandwidth row with it and its Throughput (%) row reads `Used (%)`; empty keeps Bandwidth and Throughput (%) |
| - Bandwidth Decimals | `number` | Decimal places of this link's tooltip Bandwidth row and bandwidth hint, 0 to 10; empty follows the panel's Link Value Decimal Places |
| - Second reading units | `Unit` | The units of both sides' second reading; empty uses the link's own unit (Units, or its scale profile's unit). Shown once a side has a second reading |
| - Second reading label | `string` | What the second reading is, e.g. `Traffic`, for the tooltip and screen readers; empty says "Second reading". Shown once a side has a second reading |
| - Show Throughput as Percentage | `boolean` | Whether or not to show the throughput labels as percentages of bandwidth |
| **Link Status:** |
| - Status Query | `Query` | Below 1 is DOWN; no reading follows Missing Data Shows As |
| - Missing Data Shows As | `select` | Panel default, Unknown, Down or Lowest threshold, for this link's values and status |
| **Stroke and Arrow** |
| - Stroke Width | `number` | Width of each link |
| - Arrow Width | `number` | Distance from left vertex to right vertex of the arrow |
| - Arrow Height | `number` | Distance from base to tip vertiex of the arrow |
| - Arrow Offset | `number` | Distance between arrow tips in links |

## Zone

---

A labelled box around a group of nodes. See [Zones](guide/zones.md).

| Field | Type | Description |
|-------|------|-------------|
| Label | `string` | Text in the zone's corner |
| Fixed Area | `boolean` | Off: the zone fits its nodes. On: it's drawn at X, Y, Width and Height |
| Nodes in this zone | `Node[]` | The nodes the zone is drawn around (fit zones). A node can be in several zones |
| Padding | `number` | Space between the nodes and the outline, default `24` |
| X / Y / Width / Height | `number` | The area of a fixed zone, in map coordinates |
| **Style:** |
| - Line | `Dashed`, `Dotted`, `Solid` | Default dashed |
| - Color | `picker` | Outline and label color. Default: a grey that reads on the map background |
| - Fill | `picker` | Optional tint inside the zone |
| - Label Position | `Top left`, `Top right`, `Bottom left`, `Bottom right` | Default top left |
| **Status:** (fit zones) |
| - Show Status | `boolean` | Turn the outline to the down color, with a ✕, when a node in the zone or a link between two of its nodes is down |
| - Down Color | `picker` | Default `#d32f2f` |
| **Link:** |
| - Dashboard Link | `string` | Page opened by clicking the zone's label |
| - Open in Same Tab | `boolean` | Open it in this tab instead of a new one |

## Generate Port Grid

---

Adds a block of plain port nodes; nothing it sets is saved apart from the nodes. See [Port Grids and Racks](guide/generators.md#generate-a-port-grid).

| Field | Type | Description |
|-------|------|-------------|
| Start from | buttons | Fills the fields for a 24- or 48-port switch, a 24-port patch panel, a 24-outlet PDU strip or a 16-bay blade chassis |
| Ports | `number` | 1 to 1000 |
| First port number | `number` | The first port's `{n}`, default `1` |
| Numbering | `Odd / even`, `Row by row`, `Column by column` | Default odd / even (two rows) |
| Rows / Columns | `number` | The grid the ports fill; not used by odd / even |
| Label pattern | `string` | `{n}` is the port number, e.g. `Gi1/0/{n}` |
| Spacing across / down (px) | `number` | Center to center |
| Block size (columns) / Block gap (px) | `number` | A gap after every N columns; `0` for none |
| Port padding (px) | `number` | Saved as each port's padding |
| First port X / Y | `number` | Blank: under the map's nodes |
| Icon | `select` | Optional bundled icon on every port |
| Status query | `string` | Optional; `{n}` the number, `{label}` the label. Saved as each port's Status Query |
| Status colors | `boolean` | Saves Threshold Mappings `0` red (`#F2495C`), `1` green (`#73BF69`) and Color Target Background on each port |
| Generate *N* ports | button | Adds the ports after the map's nodes, in one change |
| Replace / Remove last port grid | button | After asking: replaces or removes the block generated last while the editor is open |

## Generate Rack Elevation

---

Adds one rack of plain nodes and, with Outline on, a fixed zone; nothing else is saved. See [Port Grids and Racks](guide/generators.md#generate-a-rack-elevation).

| Field | Type | Description |
|-------|------|-------------|
| Rack size (U) | `number` | 1 to 100 |
| Height of 1U (px) | `number` | At least the node font size plus 2 |
| Rack width (px) | `number` | Every device's width |
| Numbering | `Bottom-up`, `Top-down` | Default bottom-up (U1 at the bottom) |
| **Devices:** | | One row each; **Add device** adds one |
| - Name | `string` | The device node's label |
| - Lowest U | `number` | Not used at height 0 |
| - Height (U) | `number` | `0` puts it on the 0U side rail, full height |
| - Ports | `number` | Port nodes beside it |
| - Port label | `string` | `{n}` the number, `{device}` the name; default `{n}` |
| - Status query / Port status query | `string` | The device's (`{device}`), or each port's (`{n}`, `{label}`, `{device}`) |
| Port spacing across / down (px) | `number` | Center to center |
| Rack X / Y | `number` | Top-left of the top U. Blank: under the map's nodes |
| Outline / Outline label | `boolean` / `string` | A solid fixed zone round the rack, labelled; default on, `Rack A1` |
| U numbers / Number every (U) | `boolean` / `number` | `U1`, `U2`, … on the left; default on, every U |
| Status colors | `boolean` | As for a port grid, on every node with a status query |
| Generate rack (*N* devices) | button | Adds the rack after the map's nodes, in one change |
| Replace / Remove last rack | button | After asking: replaces or removes the rack generated last, its outline too |

## Global

---

### Panel Options

| Field | Type | Description |
|-------|------|-------------|
| Background Color | `picker` |
| Background Image | `url` |
| Viewbox Width (px) | `number` | SVG viewbox width, allows for drawing larger maps |
| Viewbox Height (px) | `number` | SVG viewbox height, allows for drawing larger maps |
| Zoom Scale | `number` | The viewport zoom, negative is zoomed in, positive zoomed out |
| View Offset X | `number` | The viewport center X position as an offset from (0,0) |
| View Offset Y | `number` | The viewport center Y position as an offset from (0,0) |
| Display Timestamp | `boolean` | Turn the timestamp on or off |

### Link Options

| Field | Type | Description |
|-------|------|-------------|
| Toggle all as Percentage Throughput | `boolean` | Shows all link labels as percentages (but does not override individual link settings when turned off) |
| Missing Data Shows As | `select` | Unknown, Down or Lowest threshold: how a failed query, no series or an all-null series is drawn. New maps: Unknown; maps saved before 1.8.0: Down while the panel's queries return data, Unknown when they return none at all |
| Port Labels Outside Parallel Links | `boolean` | Puts the port labels of a link with a Link Offset on the side the offset moved it to, the outer side of a parallel pair. New maps: on; maps saved before the option: off |
| Default Link Units | `Unit` | The default units used when no specific unit has yet been set on a link |
| Base Color | `picker` | Link color displayed when no data is available |
| Link Spacing Horizontal | `number` | Constant spacing used between links on `Top` or `Bottom` anchors |
| Link Spacing Vertical | `number` | Constant spacing used between links on `Left` or `Right` anchors |
| Label Background Color | `picker` | Fill of the value labels |
| Label Border Color | `picker` | Outline of the value labels |
| Label Font Color | `picker` | Text of the value labels |

### Layers

Show or hide a whole category of map content. All default to **on**; an absent setting means visible, so maps saved before this option keep every label.

| Field | Type | Description |
|-------|------|-------------|
| Show Node Labels | `boolean` | Node names. A node's own `Show Label` still applies when this is on |
| Show Value Labels | `boolean` | The throughput value on each link. Still hidden past the Hide Labels When Zoomed Out threshold |
| Show Port Labels | `boolean` | Per-side interface names alongside each link |
| Show Zones | `boolean` | Zone outlines and their labels |
| Show Link Type Markers | `boolean` | The letter marker on each link that has a link type |

### Grid Options

| Field | Type | Description |
|-------|------|-------------|
| Enable Node Grid Snapping | `boolean` |
| Grid Size (px) | `number` |
| Grid Guides | `boolean` | Enables visual guides for grid snapping |

### Font Options

| Field | Type | Description |
|-------|------|-------------|
| Node Font Size | `number` |
| Link Font Size | `number` |
| Minimum Label Size (px) | `number` | The smallest size node, value and port labels are drawn at on screen when the map is drawn small. `0` is off. New maps: `9`; maps saved before 1.8.3: off. See [Minimum label size](guide/panel-options.md#minimum-label-size) |

### Tooltip Options

| Field | Type | Description |
|-------|------|-------------|
| Tooltip Background Color | `picker` |
| Text Color | `picker` |
| Tooltip Font Size | `number` |
| A Side Graph Color | `picker` |
| Z Side Graph Color | `picker` |

### Color Scale

| Field | Type | Description |
|-------|------|-------------|
| Show Scale Legend | `boolean` | Shows the color legend on the map. On by default; off hides it, scale profile blocks included, and links keep their colors. |
| Scale Mode | `radio` | Percentage or Absolute Value |
| Scale Unit | `unit` | Unit of the legend's labels. Shown in Absolute Value mode only |
| Thresholds | `list` | A value and a color each. **Add Scale Value** adds one, **Clear All** removes them all |

### Scale Options

| Field | Type | Description |
|-------|------|-------------|
| Title | `string` |
| Width | `number` | Width of the scale's color box |
| Height | `number` | Height of the scale's color box, equal to a 100% threshold |
| Position X | `number` |
| Position Y | `number` |
| Title Font Size | `number` |
| Threshold Font Size | `number` |

## Saved map JSON

The editor's **Export JSON** downloads the `Weathermap` object itself. Inside a
Grafana dashboard, that same object lives at
`panels[].options.weathermap`; the panel's `type` is
`tamirsuliman-weathermap-panel`. It is separate from Grafana's dashboard
`schemaVersion`, queries (`targets`), data-source configuration and time range.
Import an exported map through the weathermap editor, or put it in that panel
option when provisioning a dashboard. Keep a copy before editing exported JSON.

This reference describes schema **14**, the `CURRENT_VERSION` in `src/utils.ts`,
and the saved interfaces in `src/types.ts`. The defaults below come from
`generateBasicNode`, `generateBasicLink`, `handleVersionedStateUpdates`, the
new-map editor and renderer fallbacks. They describe the current format, not a
promise that any incomplete object will be repaired. Optional features can be
omitted; required nested objects should be retained from an export.

JSON cannot contain `undefined`, `NaN` or `Infinity`. Omit optional properties
instead of writing `undefined`; use finite numbers for sizes, coordinates and
thresholds. Saved colors are CSS color strings: hex (3, 4, 6 or 8 digits),
`rgb()`/`rgba()`, `hsl()` or a name such as `white` or `transparent`. Units are
Grafana unit IDs such as `bps`, `ms`, `percent` or `dBm`, not display labels.

### Envelope and shared shapes

Paths in the following tables are relative to the object named in the heading.
`?` means the field is optional. Defaults are creation or fallback values, not
values the renderer necessarily writes into a saved dashboard.

| Field      | Type               | Meaning / default                                                                                       |
| ---------- | ------------------ | ------------------------------------------------------------------------------------------------------- |
| `version`  | number             | Map schema version, currently `14`; use a number, not a string. This is not the plugin release version. |
| `id`       | string             | Map ID; a new map receives a UUID. Retain it when editing an export.                                    |
| `nodes`    | Node[]             | Node objects described below; defaults to `[]` during normalization.                                    |
| `links`    | Link[]             | Link objects described below; defaults to `[]`.                                                         |
| `scale`    | Threshold[]        | Color stops; defaults to `[]`. Each entry has `percent` (number) and `color` (CSS color string).        |
| `scaleProfiles?` | ScaleProfile[] | Extra named color scales that links can use; absent or empty means every link uses the default scale. See below. |
| `settings` | WeathermapSettings | The panel, link, tooltip, legend and display settings below.                                            |
| `zones?`   | Zone[]             | Labelled boxes around groups of nodes, described below. Absent means no zones.                          |

A `Position` is `{ "x": number, "y": number }`. An `AreaSize` is
`{ "width": number, "height": number }`. Node `position` is instead the tuple
`[x, y]`. Node positions, link waypoints, dimensions and offsets use map/SVG
coordinates unless a table explicitly says percent. Scale and status-legend
positions use percentages of the panel. Where a legend doesn't fit at its saved
position (a narrow panel, the edit preview), the panel draws it the least
distance away that keeps it inside the panel and above the timeline bar, and
moves the status legend clear of the color scale. The saved position doesn't
change, so the legend goes back to it once the panel is big enough.

The numeric `Anchor` enum is serialized as `0` = Center, `1` = Top,
`2` = Bottom, `3` = Left, `4` = Right. JSON object keys for anchors are strings
`"0"` through `"4"`.

### Node objects: `nodes[]`

| Field                      | Type                     | Meaning / default                                                                                                                                                           |
| -------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | string                   | Unique node ID; generated UUID for a new node. Links resolve their endpoints by this ID.                                                                                    |
| `position`                 | [number, number]         | Node center `[x, y]` in map coordinates.                                                                                                                                    |
| `label?`                   | string                   | Device text. An empty string removes the normal label box. An absent label can hide the node on a complete current map; a map that goes through migration gets the default label "Node A" instead.                                                                               |
| `showLabel?`               | boolean                  | Show text unless `false`; also subject to the node-label layer switch.                                                                                                      |
| `dashboardLink?`           | string                   | Click destination; absent/empty means no drill-down. Relative paths and HTTP(S) URLs pass through URL validation and variable interpolation.                                |
| `openInSameTab?`           | boolean                  | `true` opens that destination in the current tab; default `false`.                                                                                                          |
| `tooltipMetrics?`          | NodeTooltipMetric[]      | Extra tooltip rows; absent means none. Each row has `label` (string), `query?` (series display name), `units?` (Grafana unit ID; unset uses `none`), `valueMappingMode?`, `decimals?` (whole number 0–10; unset follows `settings.link.linkDecimals`) and `valueMappings?` (`{ value, text }[]`, as for link metrics).                     |
| `zIndex?`                  | number                   | Paint order, default `0`; larger values render above lower ones, ties retain creation order.                                                                                |
| `anchors`                  | object                   | All five anchor entries, each with numeric `numLinks` and `numFilledLinks` counters, initially `0`. Preserve these editor-maintained link-slot counts.                      |
| `useConstantSpacing`       | boolean                  | Use global link spacing when sizing the node; default `false`.                                                                                                              |
| `compactVerticalLinks`     | boolean                  | Avoid vertical node growth for link spacing; default `false`.                                                                                                               |
| `padding`                  | object                   | `horizontal` (number, default `10`) and `vertical` (number, default `4`), around the label.                                                                                 |
| `colors`                   | object                   | `font`, `background`, `border` and `statusDown`, all CSS color strings. The first three start from Grafana's secondary theme colors; `statusDown` defaults to `#ff0000`.    |
| `nodeIcon`                 | Icon or null             | Icon object below; `null` or an empty `src` means no icon.                                                                                                                  |
| `useIconBoundaryForLinks?` | boolean                  | Anchor links to an outside icon's boundary; default `false`, relevant when `nodeIcon.drawInside` is false.                                                                  |
| `isConnection`             | boolean                  | A VIA connection/bend node rather than a normal device; default `false`. VIA chains should have one incoming and one outgoing segment.                                      |
| `statusQuery?`             | string                   | Status series display name. Without it there is no query-driven node coloring. Live node status uses the latest sample; timeline mode uses the sample at the selected time. |
| `statusValueMappings?`     | NodeStatusValueMapping[] | Each row has `value` (number) and `color` (CSS color string). The highest threshold at or below the status sample wins; below every threshold there is no mapped override.  |
| `nodeStatusColorTarget?`   | string                   | `border` (default), `background` or `both`: where the resolved status color is applied.                                                                                     |
| `missingData?`             | string                   | `unknown`, `down` or `lowestThreshold`: how this node's status shows no reading. Absent follows `settings.missingData`.                                                      |
| `fontSize?`                | number                   | Node font size in pixels, falling back to `settings.fontSizing.node`. VIA labels use their connection-specific size.                                                        |
| `fontBold?`                | boolean                  | Bold device text; absent/false keeps normal weight.                                                                                                                         |

Without status mappings, a node status below `1` uses `colors.statusDown`; a
value of `1` or more keeps normal colors. A status with no reading (a failed
query, no series, or no real sample) follows `missingData`, with or without
mappings: `down` uses `colors.statusDown` and the ✕ badge, `unknown` draws a
grey dashed outline and a `?` badge, and `lowestThreshold` reads up.

The `Icon` object has these saved fields:

| Field        | Type     | Meaning / default                                                                                                        |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src`        | string   | Built-in or custom image URL; default `""`. Built-in paths use `public/plugins/tamirsuliman-weathermap-panel/icons/...`. |
| `name`       | string   | Icon selection name; default `""`.                                                                                       |
| `size`       | AreaSize | `width` and `height`, both numbers in pixels; both default to `0`.                                                       |
| `padding`    | object   | Numeric `horizontal` and `vertical` icon padding; both default to `0`.                                                   |
| `drawInside` | boolean  | Draw inside the node box; default `false` places the icon outside it.                                                    |

### Link objects: `links[]`

| Field                      | Type                     | Meaning / default                                                                                                                                                                                |
| -------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                       | string                   | Unique link ID; generated UUID for a new link.                                                                                                                                                   |
| `name?`                    | string                   | The link's name, e.g. `VPN tunnel 1`: the tooltip header, the start of the screen-reader name and the editor's link list. Absent or blank names the link by its ends (`A → Z`). |
| `nodes`                    | [Node, Node]             | Endpoint node objects, first A/source then Z/target. Exported JSON includes node objects, not just ID strings. The renderer matches their `id` against `nodes[]`; missing endpoints are skipped. |
| `sides`                    | object                   | Required `A` and `Z` LinkSide objects, described below.                                                                                                                                          |
| `units`                    | string, omitted if unset | Overrides `settings.link.defaultUnits`; final fallback `bps`. On a link whose scale profile is in `value` mode, the profile's `unit` comes before `defaultUnits`. Values and bandwidth must be in the same base unit. |
| `arrows`                   | ArrowOptions             | Numeric `width` (`8`), `height` (`10`) and `offset` (`2`), in map coordinates. Offset separates arrow tips.                                                                                      |
| `stroke`                   | number                   | Fixed stroke width, default `8`; dynamic stroke can override it.                                                                                                                                 |
| `showThroughputPercentage` | boolean                  | Show this link's value labels as utilization percentages; default `false`.                                                                                                                       |
| `linkOffset?`              | number                   | Perpendicular shift of the entire link, default `0`, useful for parallel links.                                                                                                                  |
| `arrowMeetPercent?`        | number                   | Arrow meeting point along A→Z; default `50`, clamped to `5`–`95` for drawing.                                                                                                                    |
| `tooltipMetrics?`          | LinkTooltipMetric[]      | Extra tooltip rows. Each has `label` (string), `queryA?`, `queryZ?` (series display names), `units?` (Grafana unit ID; unset inherits the link units), `valueMappingMode?` (unset follows `settings.link.valueMappingMode`), `decimals?` (whole number 0–10; unset follows `settings.link.linkDecimals`), `valueMappings?` (`{ value, text }[]`: a reading equal to `value` shows `text`; the first match wins; absent shows the number) and `scope?` (`side`, the default, one reading per side; `link`, one row with no side, read from `queryA`, else `queryZ`). |
| `statusQuery?`             | string                   | Link status series. A resolved value below `1` means down, unless `statusMappings` says otherwise; no reading follows `missingData`; absent query means no status-driven down state.                                                    |
| `statusDownColor?`         | string                   | Down-link color, default `#d32f2f`.                                                                                                                                                              |
| `statusMappings?`          | object[]                 | Status Mappings: each `{ value: number, state: 'up' \| 'degraded' \| 'down' }`. The highest `value` at or below the status reading gives the state; a reading below every `value` is down. Absent or empty keeps the rule above (under `1` is down). Entries without a finite `value` or a known `state` are ignored. |
| `statusDegradedColor?`     | string                   | Outline and badge-ring color of a degraded link, default `#FF9830`. Drawn with at least 3:1 contrast against the map background; an outline too close to the line's own color uses the map's contrast color instead. |
| `role?`                    | string                   | `primary` or `backup`. Absent (or anything else) means no role. A backup is drawn at 40 % opacity while idle and with a blue (`#5794F2`) halo while it carries traffic (the map's contrast color on a blue line); both roles show in the tooltip and the accessible name. |
| `backupActiveAbove?`       | number                   | A backup carries traffic while either side's value, in the link's units, is greater than this. Absent or not a finite number means `0`. |
| `statusBlink?`             | boolean                  | When true, a down link blinks, whether or not traffic animation is on, and the blink replaces the flow dash. Absent/false means no blink. Viewers who prefer reduced motion see a steady down state.                                                 |
| `missingData?`             | string                   | `unknown`, `down` or `lowestThreshold`: how this link shows a value or status with no reading. Absent follows `settings.missingData`.                                                            |
| `singleDirection?`         | boolean                  | Draw one full A→Z direction, its arrow and A-side value; default `false`, or `true` for a `power` link without one of its own. A saved boolean always wins over the type. |
| `animation?`               | string                   | `inherit` (default), `enabled` or `disabled`; overrides the panel's traffic-particle switch for this link.                                                                                       |
| `waypoints?`               | Position[]               | Ordered bends from A to Z; absent/empty gives a straight link. Store unshifted `{x,y}` coordinates: `linkOffset` is applied only when drawing.                                                   |
| `cornerRadius?`            | number                   | Waypoint bend radius, default `0` (sharp). Clamped per bend to half each adjacent segment; irrelevant without waypoints.                                                                         |
| `scaleProfile?`            | string                   | The `id` of one of the map's `scaleProfiles`. Absent, or an id that matches no profile, means the default scale. |
| `secondaryUnits?`          | string                   | Grafana unit ID for both sides' `secondaryQuery`; absent uses the link's own unit: `units`, then a `value`-mode profile's `unit`, then `settings.link.defaultUnits`, then `bps`. |
| `bandwidthDecimals?`       | number                   | Decimal places of the tooltip's Bandwidth row and the editor's bandwidth hint, a whole number 0–10; absent (or any other value) follows `settings.link.linkDecimals`. |
| `capacityLabel?`           | string                   | Name of the sides' capacity when it isn't bandwidth, e.g. `Max-prefix limit`: the tooltip's Bandwidth row uses it and its Throughput (%) row reads `Used (%)`. Absent or blank keeps `Bandwidth` and `Throughput (%)`. Wording only; coloring is unchanged. |
| `secondaryLabel?`          | string                   | Name of both sides' second reading, e.g. `Traffic`, used by the tooltip row and screen readers; absent or blank says "Second reading". |
| `type?`                    | string                   | Link type: `network`, `fiber`, `copper`, `power`, `management`, `storage`, `logical` or `custom`. Visual only. Absent, or any other value, draws the link as before types. Never written by a type's defaults. |
| `typeLabel?`               | string                   | A `custom` type's name; its first letter is the marker. Absent or blank says "Custom". Ignored for the built-in types. |
| `lineStyle?`               | string                   | The link's own line style: `solid`, `dashed`, `dotted` or `dash-dot`. Wins over its type's; absent uses the type's, else solid. A down or Unknown link keeps its status dash. |
| `valueLabels?`             | boolean                  | The link's own value-label visibility. Wins over its type's; absent uses the type's (`management` hides them), else shown. |

Each `sides.A` / `sides.Z` object is a `LinkSide`:

| Field                | Type                     | Meaning / default                                                                                                                    |
| -------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `bandwidth`          | number                   | Manual capacity in the value's base unit; default `0` (no usable capacity).                                                          |
| `bandwidthQuery`     | string, omitted if unset | Series display name supplying capacity instead of the manual number; default absent.                                                 |
| `query`              | string, omitted if unset | Series display name supplying the side's value; default absent.                                                                      |
| `labelOffset`        | number                   | This side's value-label placement percentage; default `55`.                                                                          |
| `anchor`             | Anchor                   | Numeric anchor enum; defaults to Right (`4`) for A and Left (`3`) for Z.                                                             |
| `dashboardLink`      | string                   | Side-specific click destination; default `""`.                                                                                       |
| `portLabel?`         | string                   | Interface/port text near this endpoint; absent means none.                                                                           |
| `portLabelOffset?`   | number                   | Signed percentage of link length added to port-label placement: positive toward the midpoint, negative toward the node; default `0`. |
| `portLabelDistance?` | number                   | Signed pixels perpendicular to the line, in the label's natural direction; positive moves away, negative closer/across; default `0`. |
| `directionLabel?`    | string                   | Tooltip wording for this direction, such as `To WAN`; empty/unset names the side's end node, such as `at CORE-A`.                    |
| `secondaryQuery?`    | string                   | Series display name of a second reading shown after the first on this side's label (`-23.1 dBm, 4.20 Gb/s`). Text only; absent or empty means one reading. |

Query bindings use the display names shown by the editor, not Prometheus
expressions or Grafana query ref IDs. `$var` and `${var}` substitutions apply to
supported text/query/link fields. Keep the dashboard's query definitions in
`targets`; the map only stores the selected bindings. A VIA chain derives its
end-to-end values from its endpoint segments; its connection segments are not
independent circuits.

### Zone objects: `zones[]`

Zones draw under the links and nodes, in list order: a later zone draws on top
of an earlier one, so a building can sit inside a campus. A map without
`zones` has none, and needs no migration.

| Field              | Type     | Meaning / default                                                                                                                                                                                              |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | string   | Unique zone ID; generated UUID for a new zone. Entries without a string `id` are ignored.                                                                                                                       |
| `label`            | string   | Text inside the chosen corner; `$var` substitutions apply.                                                                                                                                                     |
| `nodes?`           | string[] | Node IDs. A non-empty list makes a **fit** zone: the box around those nodes' drawn boxes plus `padding`, which follows them when they move. Unknown IDs and VIA points are ignored; with none left, the zone isn't drawn. |
| `area?`            | object   | `x`, `y`, `width`, `height` (finite numbers, size above 0) in map coordinates. Used only when `nodes` is absent or empty: a **fixed** zone. Without a usable area such a zone isn't drawn.                     |
| `padding?`         | number   | Space between a fit zone's nodes and its outline, default `24`. On the label's side it is at least the label's line (30 px with the default sizes), so the label never covers a node.                          |
| `style?`           | object   | `line?` (`dashed` default, `dotted`, `solid`), `color?` (outline and label; default a grey that contrasts with `settings.panel.backgroundColor`), `fill?` (default none) and `labelPosition?` (`top-left` default, `top-right`, `bottom-left`, `bottom-right`). |
| `showStatus?`      | boolean  | Status roll-up for fit zones, default off. On: the outline takes `statusDownColor` and a ✕ shows by the label when a member node is down, or a link with both ends among the members is down (a VIA chain counts by its real ends). |
| `statusDownColor?` | string   | Default `#d32f2f`, the same as a link's.                                                                                                                                                                       |
| `dashboardLink?`   | string   | Opened by a click on the zone's label, or Enter on the zone from the keyboard; validated and interpolated like a node's link.                                                                                                |
| `openInSameTab?`   | boolean  | `true` opens the link in the current tab; default `false`.                                                                                                                                                      |

The label is drawn at `max(12, settings.fontSizing.node + 2)` px, medium weight, over the links on a chip of the map's background color. A label that would meet an earlier zone's label, a node, a value label or a legend drawn over the map moves to the zone's next free corner, or is stacked a line further out (further in on a fixed area, as far as the area has room); a label wider than its zone is cut short with an ellipsis. A label never covers an earlier zone's label: on a fixed area with no clear spot left, it goes in the widest free gap on its line, cut short, or is not drawn when the gap can't hold two letters and the ellipsis.
`settings.layers.zones = false` hides every zone without removing it.

### Global settings: `settings`

| Field             | Type                 | Meaning / default                                                                                                                                                                                                                                                     |
| ----------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `link`            | object               | Global link display and value settings below.                                                                                                                                                                                                                         |
| `fontSizing`      | object               | Numeric `node` (`10`) and `link` (`7`) font sizes in pixels, and `minOnScreen?`: the smallest size in screen pixels that node and link labels are drawn at when the map is drawn small. Absent, `0` or not a number means off, so maps saved before 1.8.3 render unchanged; the new-map editor saves `9`. |
| `colorScaleMode?` | string               | `percent` (default) compares utilization to capacity; `value` compares the raw link value.                                                                                                                                                                            |
| `panel`           | PanelOptions         | Canvas, viewport, background and grid settings below.                                                                                                                                                                                                                 |
| `tooltip`         | TooltipOptions       | Tooltip text/background and graph settings below.                                                                                                                                                                                                                     |
| `scale`           | TrafficPanelSettings | Color legend placement and formatting below; distinct from the top-level `scale` color-stop array.                                                                                                                                                                    |
| `animation?`      | object               | Traffic-particle defaults and pause/legend policy below; absent means disabled unless a link explicitly enables it.                                                                                                                                                   |
| `layers?`         | LayerVisibility      | Optional `nodeLabels`, `valueLabels`, `portLabels`, `zones`, `typeMarkers` booleans. Each defaults to visible; hiding a layer does not remove its data or query bindings.                                                                                                                     |
| `statusLegend?`   | object               | Optional status-color legend: `enabled` (boolean), `position` (Position in panel percent) and `items` (array). Each item has `color` and `label` strings and optional string `id`. Absent/disabled hides it. The editor starts one at `{x:1,y:1}` with up/down items. An enabled legend adds an Unknown row while something on the map is unknown, and a Degraded row while a link is degraded. Optional `linkTypes: true` lists the link types the map uses under the status rows; absent is off. |
| `missingData?`    | string               | How a reading that isn't there is drawn: `unknown` (grey, `4 4` dash, "no data", `?` on nodes), `down` (a missing status is down, a missing value takes the color of 0) or `lowestThreshold` (the lowest threshold's color in the link's color scale, status up). Absent means `down` while the panel's queries return any data, so maps saved before 1.8.0 render unchanged then; absent means `unknown` when the queries return no data at all (every query failed or came back with no frames, or only empty ones). A saved `down` is down either way. The new-map editor saves `unknown`. Links and nodes can override it. |

#### Global link settings: `settings.link`

| Field                   | Type             | Meaning / default                                                                                                                                                                                                                                               |
| ----------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spacing`               | object           | Numeric `horizontal` (`10`) and `vertical` (`5`) spacing between link slots.                                                                                                                                                                                    |
| `stroke`                | object           | `color` (CSS color string), the plain link color, drawn where no threshold applies: a side with no bandwidth in Percentage mode, a value below the lowest threshold, or, with Signed Values, a side with no reading. A new map starts with Grafana's disabled-text grey, which keeps 3:1 contrast against the map background in both themes; the migration default is the secondary theme color. |
| `label`                 | object           | CSS `background`, `border`, `font` strings for value pills, initially secondary theme colors.                                                                                                                                                                   |
| `showAllWithPercentage` | boolean          | Global percentage-value-label switch; default `false`.                                                                                                                                                                                                          |
| `signedValues?`         | boolean          | Default `false` keeps throughput behavior, clamping negative values to zero. `true` preserves signed readings in live/timeline modes; missing data is `n/a` with the plain link color, distinct from a genuine zero.                                            |
| `defaultUnits?`         | string           | Default Grafana unit ID for links without `units`; fallback `bps`.                                                                                                                                                                                              |
| `linkDecimals?`         | number           | Nonnegative integer precision override; omitted uses the formatter's default and two decimals for percentage labels.                                                                                                                                            |
| `valueMappingMode?`     | ValueMappingMode | `last` (default), `avg`, `min`, `max`, `p95`: how applicable metric bindings aggregate over the selected range. Live node status separately uses its last sample.                                                                                               |
| `timeline?`             | object           | `enabled` (boolean, default `false`); enables the time scrubber. The scrub position itself is local state, not saved here.                                                                                                                                      |
| `dynamicStroke?`        | object           | `enabled` (boolean), `minWidth` and `maxWidth` (numbers). New-map/editor defaults: `{enabled:false,minWidth:1,maxWidth:10}`. When enabled with nonzero bandwidth, interpolates width over utilization clamped to 0–100%; zero bandwidth retains fixed `stroke`. |
| `flowAnimation?`        | object           | Legacy dashed-flow animation: `enabled` (boolean) and `speed` (number, seconds per animation cycle). New-map/editor defaults: `{enabled:false,speed:2}`. Separate from traffic particles in `settings.animation`.                                               |
| `gradientColor?`        | boolean          | Blend A/Z colors along the link; default `false`.                                                                                                                                                                                                               |
| `hoverHighlight?`       | boolean          | Highlight a hovered link's whole VIA chain and fade unrelated links; default `false`.                                                                                                                                                                           |
| `labelHideZoom?`        | number           | Hide value labels at or beyond this positive zoom step; `0`/absent means no zoom-based hiding.                                                                                                                                                                  |
| `labelCollision?`       | boolean          | **Label Collision Avoidance**: nudges overlapping value labels apart along their own links; default `false`. Separate from the move every map's labels make off a node, another label or another link's arrowhead or line, which has no setting: see [Labels that move clear on their own](guide/links.md#labels-that-move-clear-on-their-own). |
| `portLabelsOutside?`    | boolean          | `true` draws each port label of a link with a `linkOffset` on the side the offset moved the link to (the outer side of a parallel pair); `portLabelDistance` still applies from there. Absent/`false` keeps every port label on its usual side, as on maps saved before the option. New maps save `true`. |

In percentage color mode, stops in top-level `scale[].percent` are utilization
percentages; without bandwidth, the link retains its plain color. In absolute
mode (`colorScaleMode: "value"`), the same `percent` field stores the raw numeric
threshold, including negative values. For dBm or other signed readings, combine
`colorScaleMode: "value"` with `settings.link.signedValues: true`.

Keep threshold stops in ascending order. Throughput maps use the last saved stop
at or below the reading; signed maps sort a copy before lookup. Do not rename
`percent` to `value` in JSON. For example, an absolute stop is
`{ "percent": -28, "color": "#ff9830" }`.

#### Scale profiles: `scaleProfiles[]`

The default scale is not stored in this list: it is the top-level `scale`,
`settings.colorScaleMode`, `settings.scale.scaleUnit` and
`settings.link.signedValues` above. `scaleProfiles` holds only the extra
scales, and a link uses one by setting `scaleProfile` to its `id`.

| Field            | Type        | Meaning / default                                                                                                      |
| ---------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| `id`             | string      | Unique, non-empty profile ID; the editor generates a UUID. Links refer to it. On duplicate ids the first entry wins.   |
| `name`           | string      | Shown in the editor and the link's Color Scale select.                                                                 |
| `mode?`          | string      | `percent` (default) or `value`, as `settings.colorScaleMode`.                                                          |
| `thresholds`     | Threshold[] | Color stops, same shape as top-level `scale`. Always applied low to high, whatever order they are saved in.            |
| `unit?`          | string      | Grafana unit ID for the profile's legend labels in `value` mode, as `settings.scale.scaleUnit`, and for the value labels of its links that have no `units` of their own. |
| `signedValues?`  | boolean     | As `settings.link.signedValues`, for the links on this profile; default `false`.                                       |
| `legend?`        | object      | `title?` (string; absent or blank uses `name`) and `show?` (boolean; `false` hides the profile's legend block). No block shows while `settings.scale.showLegend` is `false`.        |

An optical receive-power profile:

```json
{
  "id": "6f1c2b9e-0d4a-4c1e-9b7a-2f3d5e8a1c40",
  "name": "Optical Rx",
  "mode": "value",
  "unit": "dBm",
  "signedValues": true,
  "thresholds": [
    { "percent": -100, "color": "#F2495C" },
    { "percent": -41, "color": "#FF9830" },
    { "percent": -36, "color": "#73BF69" },
    { "percent": 0, "color": "#B877D9" }
  ],
  "legend": { "title": "Rx power" }
}
```

Entries that are not objects or have no string `id` are ignored, and a link
whose `scaleProfile` names no profile uses the default scale. Adding profiles
doesn't change the schema `version`. The editor saves only the profiles it can
use, so the first change in **Scale Profiles** drops ignored entries (including
later entries with a duplicate `id`) from the saved list.

#### Traffic animation: `settings.animation`

| Field                   | Type    | Meaning / default                                                                     |
| ----------------------- | ------- | ------------------------------------------------------------------------------------- |
| `enabled`               | boolean | Panel's default traffic-particle switch, `false`; per-link `animation` overrides it.  |
| `respectReducedMotion?` | boolean | No longer read: the viewer's OS reduced-motion setting always applies. Kept on maps saved with it. |
| `maxAnimatedLinks?`     | number  | Cap concurrently animated links, default `100`; `0` allows none.                      |
| `pauseInEditMode?`      | boolean | Pause traffic animation while editing; default `true`.                                |
| `showLegend?`           | boolean | Show the built-in animation legend on a panel with traffic animation on; while animation is paused it keeps only the ✕ row; default `true`. |

Timeline scrubbing pauses traffic particles. These settings do not save live
particle positions, the current OS preference or timeline selection. See
[Traffic Animation](guide/animation.md) for the interaction rules.

#### Panel settings: `settings.panel`

| Field              | Type           | Meaning / default                                                                                                                                                                                                                                                    |
| ------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backgroundColor`  | string         | Canvas CSS color; initially the active Grafana primary background.                                                                                                                                                                                                   |
| `backgroundImage?` | BGImageOptions | Optional `url` (string), `fit` (string: `contain`, `cover` or `auto`) and `attachToCanvas?` (boolean). Editor creates `url:""`, `fit:"contain"`; absent means no image. `attachToCanvas` defaults to `false` (static background); `true` pans/zooms it with the map. |
| `panelSize`        | AreaSize       | Map viewbox `width` and `height`, independent of Grafana's grid dimensions. A new map starts at `450` × `220`, the shape of a new 12 × 8 panel, so it is drawn at full size; a map saved without one gets `600` × `600`.                                             |
| `zoomScale`        | number         | Saved wheel-zoom step, default `0`; positive zooms out, negative zooms in.                                                                                                                                                                                           |
| `offset`           | Position       | Saved map offset, default `{x:0,y:0}`.                                                                                                                                                                                                                               |
| `viewZoomPan?`     | boolean        | Opt into ordinary wheel zoom/drag pan in view mode, and touch pan, pinch zoom and double-tap reset; default `false`. This is the interaction option, not a place to store a transient drag.                                                                          |
| `showTimestamp`    | boolean        | Show the corner timestamp in the dashboard time zone; default `true`.                                                                                                                                                                                                |
| `grid`             | object         | `enabled` (boolean, `false`), `size` (number, `10`) and `guidesEnabled` (boolean, `false`), for editing snap/guides.                                                                                                                                                 |

Background URLs pass image-source validation. Background uploads may be embedded
base64 data URLs for allowed image types; arbitrary data URL content is not
accepted. Node-icon and dashboard URLs have their own URL validation. Exporting
JSON retains configured URLs; it does not fetch and embed all remote resources.

#### Tooltip settings: `settings.tooltip`

| Field              | Type    | Meaning / default                                                                                                                                                  |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fontSize`         | number  | Pixels. New maps: `12`; a saved map without one gets `9`.                                                                                                          |
| `textColor`        | string  | CSS text/graph-axis color. New maps choose contrast text against the tooltip background; saved explicit colors are retained. Legacy migration defaults can differ. |
| `backgroundColor`  | string  | Tooltip CSS background; defaults to Grafana's canvas background when created/migrated.                                                                             |
| `inboundColor`     | string  | Z side graph line and legend color (**Z Side Graph Color**), default `#00cf00`.                                                                                                                     |
| `outboundColor`    | string  | A side graph line and legend color (**A Side Graph Color**), default `#fade2a`.                                                                                                                    |
| `scaleToBandwidth` | boolean | Include capacity when scaling the tooltip graph; default `false`.                                                                                                  |

#### Color legend: `settings.scale`

| Field              | Type     | Meaning / default                                                                                          |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `position`         | Position | Panel-percent `x` and `y`, both default `0`. On a narrow panel the compact legend docks nearest here.     |
| `size`             | AreaSize | Color-box `width` (`50`) and `height` (`200`) in pixels.                                                   |
| `title`            | string   | Legend title, default `Traffic Load`.                                                                      |
| `fontSizing`       | object   | Numeric `title` (`16`) and `threshold` (`12`) text sizes in pixels.                                        |
| `fontColor?`       | string   | Explicit CSS legend text color; absent uses automatic contrast against the panel background.               |
| `backgroundColor?` | string   | Optional CSS color for a box behind the legend; absent is transparent.                                     |
| `scaleUnit?`       | string   | Grafana unit ID for absolute-value threshold labels; absent shows raw numbers, ignored in percentage mode. |
| `showLegend?`      | boolean  | `false` hides the color legend, scale profile blocks included; links keep their colors. Absent is shown.   |

A new map starts with a smaller legend, `size` `30` × `120` and `fontSizing` `14`
and `12`, and with five color stops in the top-level `scale`, the ones the demo
dashboards use: `0` `#73BF69`, `40` `#FADE2A`, `60` `#FF9830`, `80` `#F2495C` and
`95` `#C4162A`. A saved or migrated map without stops keeps none.

### A complete empty map in a panel fragment

This is a panel fragment, not an entire provisioning dashboard. Give the dashboard
its normal Grafana metadata, panel ID, title, grid position and queries separately.
The explicit colors below are example saved colors, not dynamic theme bindings.
Add device and link objects from an export to populate the empty map.

```json
{
  "type": "tamirsuliman-weathermap-panel",
  "options": {
    "weathermap": {
      "version": 14,
      "id": "example-map",
      "nodes": [],
      "links": [],
      "scale": [],
      "settings": {
        "link": {
          "spacing": { "horizontal": 10, "vertical": 5 },
          "stroke": { "color": "#5794f2" },
          "label": { "background": "#181b1f", "border": "#8e8e8e", "font": "#ffffff" },
          "showAllWithPercentage": false,
          "valueMappingMode": "last"
        },
        "missingData": "unknown",
        "fontSizing": { "node": 10, "link": 7 },
        "panel": {
          "backgroundColor": "#181b1f",
          "panelSize": { "width": 600, "height": 600 },
          "zoomScale": 0,
          "offset": { "x": 0, "y": 0 },
          "showTimestamp": true,
          "grid": { "enabled": false, "size": 10, "guidesEnabled": false }
        },
        "tooltip": {
          "fontSize": 9,
          "textColor": "#ffffff",
          "backgroundColor": "#181b1f",
          "inboundColor": "#00cf00",
          "outboundColor": "#fade2a",
          "scaleToBandwidth": false
        },
        "scale": {
          "position": { "x": 0, "y": 0 },
          "size": { "width": 50, "height": 200 },
          "title": "Traffic Load",
          "fontSizing": { "title": 16, "threshold": 12 }
        }
      }
    }
  }
}
```

### Compatibility and fields that are not saved

Older maps are normalized/migrated by the plugin. Legacy `scale` objects mapping
numeric strings to colors become the `Threshold[]` array. Missing required settings
may be supplied from migration defaults; this does not mean every optional feature
is added to the file. A saved `null` counts as missing (Grafana 11 hands `null`
properties to the panel; Grafana 12 drops them). A required setting of the wrong
type gets its default, except a number saved as a string, such as `"12"`, which
becomes that number. A map saved before schema 7 of the original plugin set one
link width (`settings.link.stroke.width`) and one arrow size (`settings.linkArrow`)
for the whole map; each link that doesn't set its own `stroke` or `arrows` gets them.

The panel draws a migrated map straight away, on the dashboard too, but writes it
back into the dashboard only while the panel editor is open, and only once. Viewing
a dashboard never changes it; save the dashboard from the editor to keep the
migrated form.

A map at the current version is drawn and edited even when it has a `null` entry
in `nodes` or `links`, no `nodes`, `links` or `scale` array, a `scale` still in the
legacy object form, or a node with `nodeIcon` missing or `null`. The panel and the
editor read it as if those were repaired, and write nothing: the map keeps its saved
form until the first edit in the editor saves it in the current form. A node with no
icon keeps none until one of its icon fields is changed.

A numeric schema version newer than the schema this plugin understands is
kept rather than lowered, and automatic migration is not written back for that
newer map. Use a compatible plugin to edit it. Do not change the marker to force
an older plugin to treat an unfamiliar format as current.

Drawn geometry and readings are runtime state, not provisioning fields:
`DrawnNode`'s `index`, `x`, `y`, `width`, `height`, `labelWidth`, `filledLinks`;
`DrawnLink`'s `source`, `target`, `lineStartA/Z`, `lineEndA/Z`, `arrowCenterA/Z`,
`arrowPolygonA/Z`, `isDown`, `statusUnknown`, `pathPoints`, `pathPointsA/Z`,
`pathOffset`; and `DrawnLinkSide`'s `currentValue`, `hasValue`, `missingAs`,
`currentText`, `currentBandwidthText`, `currentValueText`, `currentPercentageText`, `scale`, `secondaryValue`, `secondaryText`. Hover coordinates, frame IDs, tooltip
visibility and timeline scrub position are also not part of the saved model.
Do not copy them into the map or use them to bind a query.
