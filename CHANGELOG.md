# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [1.8.12](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.12) (2026-12-15)

The panel holds less memory after it is removed and while it is shown. Nothing on a map changes: every label is drawn where 1.8.11 drew it. No dashboard migration or new setting is needed.

### Fixed

* **A removed panel no longer leaves its whole map in memory** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #758](https://github.com/allamiro/grafana-network-weathermap-ng/pull/758)). Opening and closing the panel editor, or leaving a dashboard while one of Grafana's own buttons was still animating, could leave a complete detached map in memory each time. Grafana's transition bookkeeping keeps a removed page whose CSS transition was still running, and the map hung on that page. The panel now empties its wrapper when it is really unmounted, as Grafana's Time series panel does, so a page Grafana keeps holds no part of a map. Measured after a forced collection on the incident replay demo: on Grafana 13.4, five editor cycles and five trips away from the dashboard each kept one whole map per round before and no part of a map now; the same for editor cycles on Grafana 11.0, and no part of a map on 12.4. The page elements Grafana's editor keeps by itself (about 2,300 a cycle on 13.4) are not the panel's and remain.
* **A shown panel lets go of the data it was first drawn with** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #758](https://github.com/allamiro/grafana-network-weathermap-ng/pull/758)). A panel kept the first data update it was drawn with until it was unmounted: one extra copy of the data, which did not grow. Functions the panel keeps for longer than one render (the wheel and legend scroll listeners, the keyboard handlers, touch and drag listeners, some cleanups, and the Timeline Slider's change handler) were made inside a render and so kept that render's data. They now run the latest handler through a reference and hold nothing else, and the "No data since" times no longer keep the update they were read from. On Grafana 13 (React 19) the copy is freed. On Grafana 11 and 12 (React 18) memory use is unchanged, because React 18 itself keeps the first render's values on the page's elements.

## [1.8.11](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.11) (2026-12-15)

Port labels beside parallel links now read in the order of their lines. No dashboard migration or new setting is needed. A map whose stacked port labels are already in order is drawn as in 1.8.10; on a map with two or more links between the same two nodes, a port label that was out of order moves.

### Fixed

* **Port labels beside parallel links read in the order of their lines** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #756](https://github.com/allamiro/grafana-network-weathermap-ng/pull/756)). On the WAN demos "Eth-Trunk2" was drawn above "Eth-Trunk1" at CORE-A while trunk 2 is the lower line. A port label that sits on a value label is lifted off it, away from its own line first ([#480](https://github.com/allamiro/grafana-network-weathermap-ng/issues/480)); for one of two links side by side that is toward the other link, so the label went over that link's line, value label and port label and came to rest beyond them. Of the links that join the same two nodes, a port label is no longer lifted past another one's line, and labels stacked at a node are in the order of their lines: "Eth-Trunk1" above trunk 1, "Eth-Trunk2" below trunk 2. A label that comes out of order takes a move that leaves it in order and by its own line: to the other side of its line, along it, or both. Being clear still comes first: where no such move is clear, where the lines are too close for a label between them, or where another label would be left worse off, the map is drawn as before. While a node is dragged the rule applies to the links that move and waits for the drop where it would put a label on a value label, a node or another label. What it costs: a map whose re-placed port labels have no problem around them is laid out once, as before, and a map with no parallel links is unaffected. Where a label placed in order would be worse off, the map is laid out a second time without the rule, reusing what the first layout found: a map of 200 pairs of parallel links with lines 14 px apart takes about 470 ms on first render against about 185 ms on 1.8.10, and a dense map with one such pair takes 10 to 25 % longer. This is on the tracker to bring down.
* **The label clearance step no longer reuses a spot it found two passes earlier** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #756](https://github.com/allamiro/grafana-network-weathermap-ng/pull/756)). Since 1.8.9 a label that one pass did not look at kept what an earlier pass had found for it, and could get that spot back after what was in its way had changed and changed back; the spot could be on a node. It showed only when the step was called directly, not on any map in 300,000 passes inside real renders. The step now reuses only what the pass just before found.

### Tests

* New tests for the WAN demo at both nodes, pairs and three links at every angle, links drawn either way, drags, a sweep over every saved map and the cost on a 500-node, 1,000-link map; with the 1.8.10 panel source, 74 of the 553 tests in the affected files fail. The three BGP maps of the upgrade corpus change as the corpus draws them and are declared there.

## [1.8.10](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.10) (2026-12-15)

A small release: one fix to where a full-size legend settles after a waypoint is dragged, and a more exact check of link labels in the tests. No dashboard migration or new setting is needed, and saved maps are drawn as in 1.8.9.

### Fixed

* **A legend is placed for the labels as drawn after a waypoint is released** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #755](https://github.com/allamiro/grafana-network-weathermap-ng/pull/755)). Since 1.8.8 a full-size legend moves clear of nodes, links and labels, and since 1.8.9 link labels hold still while a waypoint is dragged and move to a clear spot when it is released. What a legend keeps clear of was remembered without the drag, so where the host does not hand the saved options back in the same render, the legend stayed placed for the labels as they were held during the drag until the map or its data next changed. The drag is now part of what the legend's placement is remembered by, as it already was for the labels. In Grafana's own panel editor (checked on 12.4) the saved options come back in the render that ends the drag, so nothing wrong was seen there. A legend still follows the map while a node or a waypoint is dragged, and a hover or a tooltip still measures nothing again.

### Tests

* **The label check takes a label's own link as the panel does** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #755](https://github.com/allamiro/grafana-network-weathermap-ng/pull/755)). The check that records every link label lying on another link's line took a value label's own link to be the nearest one, joined the pieces of a link at a VIA point only where their ends met, and so could blame or excuse the wrong link. It now reads a label's own link from the order the panel draws labels in, joins pieces at the VIA point they are drawn to whatever anchors they use, counts two links drawn on one and the same line as one, and uses the panel's own angle for "runs along the same line". Compared with the panel's own count on 10,122 value labels of the saved maps it agrees on every one. The recorded label problems go from 851 to 392: 477 entries were the label's own link or its twin, and 18 are real problems the old check hid (13 on the 400-node generated map, 5 on the rack and BGP saved maps), now recorded. Test code only.

## [1.8.9](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.9) (2026-12-15)

A link's value label or port label that is hidden under a node, sits on another label, or is crossed by another link's line now moves the least distance to a clear spot, on every map; and a node whose status is mapped to a color is named for screen readers the way its tooltip names it. No dashboard migration or new setting is needed.

### Fixed

* **Link labels move clear of nodes, other labels and other links' lines** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #753](https://github.com/allamiro/grafana-network-weathermap-ng/pull/753)). Where nodes sit close together, value labels were drawn under a node's box or icon or on top of each other, and port labels between parallel links were crossed by the other link's line: on the drag-arrange demo the second INET to CORE-B value could not be read at all, and on the BGP demo the AS numbers between the transit pairs had a line through them. A label with something in its way now moves the least distance to a spot where nothing is: along its own link first, then beside it. What counts as in the way is a node's box or icon, another label, another link's arrowhead, and another link's line (for a value label, only a line running along its own link; a line that merely crosses it hides nothing, because the label is drawn over lines). A label that is clear is drawn exactly where it was, and no label is left worse off than before: a move that would push another label under a node or onto a line is not made. A moved port label stays beside its own link, nearer to it than to any other. Value labels go first in link order, then port labels, so the same map always gives the same spots, and a refresh that only changes digits moves nothing. While a node or a waypoint is dragged in the editor the labels hold still and are cleared when it is dropped. There is no new setting. Saved maps whose labels overlapped change: labels move on 24 of the saved maps we test with, and the label problems the check finds go from 240 to 6 on the demos and from 2,758 to 845 on the others (807 of those on a 400-node generated map with no room, down from 2,485). Three demo port labels still lie on a line, as before, because no spot beside their own link is free. On very large maps the step costs time: on a 500-node test map, loading took 1.37 to 1.42 s where it took 1.19 to 1.33 s, and the longest task of a 5-second data refresh 200 to 228 ms where it took 150 to 155 ms; dragging and hovering are unchanged.
* **A node's mapped status is read out in words** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #754](https://github.com/allamiro/grafana-network-weathermap-ng/pull/754)). A node whose status is colored by Threshold Mappings was named for screen readers with the raw number its query returned, while its tooltip gave the Status Legend's words, "Status: loss < 1%". The name now reads as the tooltip does: the Status Legend's label for the node's color, for example "status loss < 1%" or "status admin-disabled", or with no such label the value to a sensible number of decimals. Up, down and unknown nodes are named as before.

### Tests

* **No label is worse off, on any saved map** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #753](https://github.com/allamiro/grafana-network-weathermap-ng/pull/753)). A new check draws every demo and saved test map with and without the label step and fails if any label has a problem it did not have, or if a moved port label is nearer another link than its own. The label check now also reports another link's line or arrowhead through a label, and a label under a node.

## [1.8.8](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.8) (2026-12-15)

A color scale, status legend or animation legend saved over the map now moves clear of its nodes, links and labels; a color scale with no thresholds and no title is no longer drawn as an empty box; and the demos say more of what they show: every WAN link reads its status, so the link to a down site reads DOWN, and the demos that color nodes by status have a legend for those colors. No dashboard migration or new setting is needed.

### Features

* **Full-size legends keep clear of the map** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #751](https://github.com/allamiro/grafana-network-weathermap-ng/pull/751)). A color scale, status legend or animation legend saved over the map's nodes, links, value labels, port labels, down badges or arrowheads covered them: most often on a panel narrower than the one the map was laid out on, where the map is drawn smaller and slides under a legend that keeps its place. Such a legend now moves the least distance to a spot that covers none of them, keeps the 4 px legend gap, and stays inside the panel, above the timeline bar and off the timestamp, the data notice and the other legends. A legend that covers nothing is placed exactly as before; one with no clear spot stays where it was saved; the saved position is never changed. A color scale with no background color counts only what it paints, not its padding. There is no new setting. The compact legend and the stack of scale-profile blocks are not moved. On the saved maps we test with, six move, all on a 900 px panel and one also at 1440 px; the check for legends over the map, new in 1.8.6, goes from 161 known overlaps on 13 maps to 132 on 7, which are a 400-node map with no clear spot and text inside background pictures.

### Fixed

* **A color scale with nothing to show takes no room** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #752](https://github.com/allamiro/grafana-network-weathermap-ng/pull/752)). A map with no thresholds and no Scale Title, the state **Color Scale → Clear All** leaves, still drew its color scale: an empty box of padding, about 20 × 30 px, that the status legend, the animation legend, the timestamp and zone labels were kept clear of. The status legend sat 10 to 15 px from its saved spot for no visible reason, on a narrow panel the box was a strip in the panel's background color over the map, and with scale profiles an empty block took a row of the stack. A legend block with no thresholds and no title is now not drawn at all: the full legend, a block of the stack, and the compact bar. A scale with a title alone or thresholds alone is drawn exactly as before, and typing a title or adding a threshold in the editor brings the legend back. So Clear All with an empty Scale Title is how a map without link colors hides its color scale. Only maps with such an empty scale change.

### Documentation

* **Every WAN demo link reads its status** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #752](https://github.com/allamiro/grafana-network-weathermap-ng/pull/752)). The simulator takes SITE-DFW down for 2 minutes of every 10, and its link with it. The demos colored the site red, but its link to EDGE-1 had no status query, so it stayed a healthy green link carrying "0.0 b/s". Every link of the shared WAN topology now binds `wm_link_status`, as 1.8.7 did for the failed trunk: during an outage the link is drawn dashed red with ✕ badges and DOWN labels, and it reads its traffic again when the site recovers, in step with the node on the incident replay timeline. This covers the utilization, device health, capacity planning, incident replay, drag-arrange, polyline and port label offset demos and every data source copy. With no data at all, these links now read DOWN where they read "n/a" or "0.0 b/s".
* **The demos that color nodes by status name those colors** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #752](https://github.com/allamiro/grafana-network-weathermap-ng/pull/752)). Device health (packet loss under 1%, 1 to 50%, 50% and over), rack cabling and layer visibility (up / powered, down / off, admin-disabled) and the hybrid cloud demos (internet loss) colored their nodes by Threshold Mappings with no legend for them; the color scale beside them is for link load. Each now has a status legend, placed clear of its map, and a node's tooltip reads the legend's words ("Status: loss < 1%") where it read the raw number.

### Tests

* **Demos keep their link statuses and status legends** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #752](https://github.com/allamiro/grafana-network-weathermap-ng/pull/752)). The demo checks now fail when a link of the shared WAN topology has no status query on any demo that draws it, and when a demo that colors nodes by Threshold Mappings has no status legend row for one of its colors. The upgrade corpus gains a map with a cleared color scale.

## [1.8.7](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.7) (2026-12-15)

The link tooltip chart's day ticks stay on midnight when the clocks change inside its range; the panel no longer keeps a "last seen" time for every series name it was ever sent; and two demos now explain what they show: the WAN demos' failed trunk reads DOWN, and the rack port board has a legend for its port colors. No dashboard migration or new setting is needed.

### Fixed

* **The link tooltip chart's day ticks stay on midnight across a daylight saving change** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #747](https://github.com/allamiro/grafana-network-weathermap-ng/pull/747)). The chart's time axis, new in 1.8.6, counted its ticks in fixed steps from the start of the range, with the clock offset of the start for every tick. In a range that crosses a clock change, ticks more than an hour apart landed an hour off: in America/New_York, 1 to 3 November 2026 was labelled 11/01, 11/01, 11/02, with the last two ticks at 23:00 of the day before. Those ticks are now counted on the clock of the dashboard's time zone, so each is its midnight or its round hour on both sides of the change. Ticks an hour or less apart, and ranges with no clock change, are as before. This was the known issue of 1.8.6.
* **The panel no longer keeps a "last seen" time for every series name it was ever sent** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #749](https://github.com/allamiro/grafana-network-weathermap-ng/pull/749)). For a map that shows missing data as Unknown, the panel remembers when each series last had a real sample, so a link whose series stops reporting still says "No data since 14:32". It kept a time for every series name in every response and never dropped one, so on a dashboard whose series names change (a variable that switches devices, short-lived interfaces) the list grew for as long as the tab stayed open. A time is now kept only for a series that is in the current data, that the map is bound to, or that the open tooltip is about. A bound series that disappears and comes back reads as before. One case reads differently: a series that was neither bound nor in the data, and is bound again while it still has no data, says "No data in the selected range" where it said "No data since" with a time.

### Documentation

* **The WAN demos' second core trunk reads DOWN** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #749](https://github.com/allamiro/grafana-network-weathermap-ng/pull/749)). The simulator keeps `core-a <> core-b/2` (Eth-Trunk2) down for good, but the WAN demos had no status query for it, so it was drawn as a healthy green link carrying "0.0 b/s". It now binds `wm_link_status` and is drawn dashed red with ✕ badges and DOWN labels, on the utilization, device health, capacity planning and incident replay demos, the demos made from them, and every data source copy.
* **The rack port board explains its port colors** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #749](https://github.com/allamiro/grafana-network-weathermap-ng/pull/749)). Its "Load" color scale was drawn with no swatches, and it colored nothing: the board has no links, and the ports take their colors from Threshold Mappings. The demo now shows a status legend (up, down, admin-disabled) in place of the scale, and a port's tooltip says "Status: down" where it said "Status: 0".

### Tests

* **Demos keep their down links and legends** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #749](https://github.com/allamiro/grafana-network-weathermap-ng/pull/749)). A new check fails when a demo draws the simulator's permanently down link without a status query, when a color scale has no swatches, or when a board of status-colored nodes has no status legend that names every color. The last-seen list is checked through 50 data updates.

### Chores

* **Dependabot updates merge only when every check has passed** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #748](https://github.com/allamiro/grafana-network-weathermap-ng/pull/748)). GitHub's auto-merge waits only for the checks the `main` ruleset requires, so a dependency update merged while the plugin validator was red ([PR #739](https://github.com/allamiro/grafana-network-weathermap-ng/pull/739)). The auto-merge job now waits for every check on the pull request and stops with a comment if one failed or was cancelled.

## [1.8.6](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.6) (2026-12-15)

The link tooltip's chart is drawn by Grafana's own time series panel, and you can now move onto it to read each series at a point in time; a link's live value shows the latest sample when a query returns its rows newest first; a new link's arrowheads read as arrows; and the demo legends are kept clear of their maps by a CI check. No dashboard migration or new setting is needed.

### Features

* **The link tooltip's chart is Grafana's time series panel, with a readout over the data** ([#450](https://github.com/allamiro/grafana-network-weathermap-ng/issues/450), [PR #742](https://github.com/allamiro/grafana-network-weathermap-ng/pull/742)). Thanks [@fastfrwrd](https://github.com/fastfrwrd). The chart was built on `TimeSeries` and `TooltipPlugin` from `@grafana/ui`, legacy exports that Grafana may remove in version 14. It is now Grafana's native time series panel, drawn through `PanelRenderer`, on Grafana 11.0.0 and later. A tooltip that has a chart now takes the pointer: move from the link onto the chart to see each side's value at a time. The tooltip stays open while the pointer is on it and for a quarter of a second after the pointer leaves the link, and holding Shift still keeps it open. The line colors, units, bandwidth soft limits, legend and time axis are as before; the time axis is now drawn by the plugin, with round ticks in the panel's time zone. A tooltip without a chart behaves as it did. Known issue: in a time range that crosses a daylight saving change, the chart's day ticks can sit an hour off and repeat a date ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722)); it will be fixed in the next release.
* **A new link's arrowheads are twice as wide as its line** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #745](https://github.com/allamiro/grafana-network-weathermap-ng/pull/745)). A link made in the editor (the starter map's link, and **Add Link**) had arrowheads 8 wide on a line 8 wide, so each head looked like a pointed line end and a new map did not show its direction. New links now start with **Arrow Width** 16. Saved links keep the arrows they have.

### Fixed

* **A link shows its latest value when the query returns rows newest first** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #744](https://github.com/allamiro/grafana-network-weathermap-ng/pull/744)). With **Value Display Mode** set to **Last**, a link's value label, a node's status and a tooltip metric took the last row of the series. When rows arrive newest first (SQL `ORDER BY time DESC`, an Infinity or JSON API that lists the latest sample first), the last row is the oldest sample in the window: a label read "10 b/s" while the tooltip chart ended at 70. A live read now takes the series in time order, as the chart and the timeline already did. Series already in time order, tables with no time column, and Min, Max, Average and 95th percentile are unchanged. A map whose data comes newest first will now show its latest reading.

### Documentation

* **Demo legends no longer cover their maps** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #743](https://github.com/allamiro/grafana-network-weathermap-ng/pull/743)). On the floor plan demo the legend covered the MDF room box, and on the polyline offset demo it covered AGG-A. Both are shortened and moved clear, together with the rack cabling, layer visibility, interactive rack, MPLS, IX and SFP DOM legends.

### Tests

* **CI fails when a legend covers nodes, links or labels** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #743](https://github.com/allamiro/grafana-network-weathermap-ng/pull/743)). A new check draws every demo panel and every upgrade-corpus map at laptop and desktop widths. A demo legend may cover nothing. Saved corpus maps keep their legends where they are, and a new overlap fails.

## [1.8.5](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.5) (2026-12-13)

One-way arrowheads stay visible with Minimum Label Size on; label widths no longer borrow another label's measurement; readable text on filled nodes and on idle backup links; editor query fields named for screen readers; a clearer starter map; and demo dashboards with legends and labels kept clear. No dashboard migration or new setting is needed.

### Fixed

* **A one-way link keeps its arrowhead when Minimum Label Size grows the node it points at** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). The known issue of 1.8.3: on a map drawn small, the target node grew over the link's only arrowhead, so the link lost its direction. Links are laid out from each node at its own size, and growth then enlarged the opaque node box over the tip. The arrowhead and the end of the line now move back along the link, only as far as it takes for the grown node to cover no more of the arrowhead than the node at its own size does. Node growth, two-way links, centre-anchored arrows and type markers are as before, and with the option off nothing changes.
* **A label no longer takes the width measured for a different label** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). Text widths were cached under the text and the font run together, so "1" at 19.25 px and "11" at 9.25 px shared one entry ("119.25px sans-serif"), and a value pill or node box could be sized for another text measured earlier on the page. The cache key now separates the font and the text.
* **Node labels are readable on a status fill** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). With **Color Target** set to **Background** or **Both**, a node's label kept its font color on the status fill, such as white on green (2.2:1) or on red (3.2:1). When the saved font color doesn't reach 4.5:1 against the fill, the label is now drawn in black or white, whichever contrasts more. A font color that already reads well is kept, Border and nodes without a status are unchanged. Saved maps that use a light font on these fills, including several demos, now show black labels on green and red nodes.
* **An idle backup link's values are readable** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). An idle **Backup** link was drawn at 40 % opacity including its value pills, so their text was faint. The line, arrows, dots and type marker stay muted; the value pills are drawn at full strength. Hover Highlight still fades them like any other link.
* **The editor's query pickers are named for screen readers** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). The link and node query fields (A/Z Side Query, Bandwidth Query, Metric N Query, Status Query) had labels not tied to their pickers, so a screen reader announced an unnamed combo box. Each picker now carries its label.
* **The starter map's link is visible between its value pills** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). With labels at 9 px, the two `n/a` pills of a new panel's Node A → Node B link covered most of it and touched the arrowheads. The starter nodes are placed further apart (x 130 and 360 in the 450 × 220 Viewbox). Existing maps are not affected.

### Documentation

* **Demo dashboards keep their legends and labels clear** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). The rack, leaf-spine, BGP and IX demos had legends covering links, nodes and rack units at laptop widths; the BGP clouds were cut off at the top; a line crossed the leaf-spine Po10 label; and the two parallel WAN trunk pills overlapped. Legends and labels are moved. The demos keep Minimum Label Size off for now: on core and edge maps drawn small, grown value labels still stack over arrowheads ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722)).

### Tests

* **The test that could time out on a busy machine is fast again** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). "clearing every node also empties the link picker" rendered the whole editor and hit Jest's 5 s limit under load; it now renders only the node and link forms.

### Chores

* **The lockfile matches package.json again** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #740](https://github.com/allamiro/grafana-network-weathermap-ng/pull/740)). A dependency update ([PR #739](https://github.com/allamiro/grafana-network-weathermap-ng/pull/739)) left minimatch at 11.0.11 in the lockfile, which `npm ci` on newer npm rejects; it is now 11.0.13.

## [1.8.4](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.4) (2026-12-12)

The repository no longer contains Go code, so the Grafana catalog validator has nothing to report from govulncheck. The plugin itself is unchanged from 1.8.3. No dashboard migration or new setting is needed.

### Security

* **The catalog validator's govulncheck warning is gone: the demo data exporter is now written in Node** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #738](https://github.com/allamiro/grafana-network-weathermap-ng/pull/738)). Submissions of 1.8.1 to 1.8.3 showed "govulncheck source scan reports 2 reachable vulnerabilities" (GO-2026-7038, GO-2026-7052). Both are in Go's standard library and were fixed in Go 1.27.5, which the exporter already pinned. The validator scans the source with its own Go, 1.27.4, whatever the module pins, so the warning stayed. The only Go code was the demo exporter under `testing/exporter`, which feeds the test stack's demo dashboards and was never part of the plugin zip. It is rewritten in Node with the same routes, metric names, labels and values over time. A side-by-side check of the old and new exporters compared 640 snapshots (over a million lines, across an hour every 10 s, four more hours, a day, and dates up to 2030) and found every metric byte-identical on linux/amd64, the platform of the test stack and CI. The only metrics dropped are Go's own runtime metrics (`go_*`, `process_*`), which no dashboard uses. The Go-only checks (`scripts/check-go-vulns.sh` and the govulncheck CI job) are removed, and the plugin validator check in CI fails again on any govulncheck finding.

## [1.8.3](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.3) (2026-12-12)

A minimum label size that keeps labels readable on a map drawn small; port grid and rack elevation generators in the node editor; optional link and cable types; a Degraded link status and Primary and Backup link roles; six link and tooltip options (a name for a link, decimal places per tooltip metric, value mappings in tooltip metrics, a name for a capacity that isn't bandwidth, port labels on the outer side of parallel links, and tooltip metrics that belong to the whole link); and a map that survives switching from knightss27 in the visualization picker. Bug fixes: port labels and ✕ badges on large maps are placed about twice as fast, icons on maps made with the knightss27 plugin keep working after it is uninstalled, down-link ✕ badges keep off port labels, tooltip values stay on one line, and three editor fixes (one row per node status mapping, a "Down Color" label, and one remove button on every mapping list). Render budgets for large maps run in CI, and every use case in the guide was walked through in a fresh Grafana. No dashboard migration is needed and every new setting is optional. Saved maps draw as before, except for the two fixes above: a ✕ badge that covered a port label moves off it, and a knightss27 icon path loads this plugin's icon. New maps start with Minimum Label Size 9 px and Port Labels Outside Parallel Links on.

### Fixed

* **Each node status mapping stays on one row in the editor** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). In a node's **Status** section, every **Threshold Mappings** row took three lines: the threshold, then the color, then the remove button, which stretched into a full-width red bar. The rows used the section's style, which stacks its parts in a column, and Grafana's options pane grows any input that follows a label, with a more specific selector than the row's. Each row now has a style of its own: the threshold, the color and the remove button keep their own size and sit on one line, and wrap only when the pane is too narrow for all of them. The threshold is a plain label and input, still labelled **Threshold (≥)** for screen readers. Only the editor changes; saved mappings are read and drawn as before.
* **The node Status color is labelled "Down Color", like links and zones** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). The node editor labelled it "StatusDown Color:", two words run together. The label, the reference and the nodes guide now say **Down Color**. Nothing else changes.
* **Icons on maps made with the knightss27 plugin keep working after that plugin is uninstalled** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). The original plugin, v0.0.3 to v0.4.3, saved each built-in icon as a path into its own folder (`public/plugins/knightss27-weathermap-panel/icons/cisco/router.svg`), and this plugin drew the path as saved, so the icons loaded only while the old plugin was still installed. All 421 of those icons ship in this plugin under the same names, so such a path now loads this plugin's copy, for node icons and for a background image that points there. Custom URLs and any other path are left alone. Viewing a dashboard writes nothing back; the panel editor saves the new paths once. The upgrade corpus gains a map drawn in knightss27 v0.4.3 itself.
* **Port labels and ✕ badges on large maps are placed without checking every node and label on the map** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). Placing each port label and each ✕ badge checked it against every node and value label on the map, so the time grew with the square of the map's size: on a 500-node, 1,000-link map with port labels, a refresh took about 0.85 s in the test environment. The boxes are now looked up in a grid, so each label is only checked against its neighbours: 0.42 s on the same map. Every saved and demo map draws byte for byte as before, and a test checks that on each one. With Minimum Label Size also on, a 500-node map drawn small still spends about 1.5 s per refresh growing its labels; the **Performance** page has sizing advice.
* **Down-link ✕ badges no longer sit on port labels** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A down link's three ✕ badges kept clear of value labels, nodes and other badges, but not of port labels, so a badge could cover a port name. Each badge now moves along its third of the link to a spot clear of the port labels too. Where no such spot exists, on a very crowded short link, it keeps the spot it had, so a short link still shows all three badges and a ✕ can still sit on a port label there. On saved maps, only badges that covered a port label move: two of them in the upgrade corpus, by 5 to 7 px.

* **A value in a link tooltip no longer breaks across two lines** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). In a narrow tooltip, such as one sized by its graph at 272 px, a value could wrap between its number and its unit, for example "200.0" at the end of one line and "Mb/s" on the next. This has been so since at least 1.8.2. Each value and its unit now stay together on the Usage, second-reading, Bandwidth, Throughput and tooltip metric rows; a row may still wrap between its label and its values, or between the two sides. The text is unchanged.
* **Every mapping list in the editor removes a row with the same button** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). Node Threshold Mappings used a filled red button, tooltip-metric value mappings an outlined one, and link Status Mappings a plain bin. All three now use the plain bin that the scale's value list uses, named for the row it removes, such as "Remove threshold mapping 2".

### Features

* **Labels stay readable when the map is drawn small: Minimum Label Size** ([#545](https://github.com/allamiro/grafana-network-weathermap-ng/issues/545), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). The map is an SVG fitted to the panel, so on a small panel or with a large Viewbox its labels shrink with it: a 600 × 600 map in a panel of Grafana's default size (12 × 8 grid units) is drawn at 0.4, its node labels 4 px high ([#720](https://github.com/allamiro/grafana-network-weathermap-ng/issues/720)). **Panel Options → Font Options → Minimum Label Size (px)** sets the size a label should reach on screen.
  * **How labels grow:** the map is laid out exactly as with the option off, every label at its own size. Then node labels, value labels and port labels grow toward the minimum, with their node boxes and pills, only where they have room. A label that grows or moves stays a screen pixel clear of every other label, node and ✕ badge, and wholly inside the part of the map the panel shows. A value label may move along its half of its link, and a port label along its link by up to its own length. A label with no room for the full size takes the largest size that fits; one with no room at all keeps its own size and spot, as with the option off.
  * **Labels of one kind stay even:** none is drawn larger than 1.25 times the smallest of its kind that grew, so a label with room isn't drawn beside one half its size. In Grafana 12.4 at 1440 px, in a default 12 × 8 panel, node labels go from 3.97 px to 7.74 px, value labels from 2.78 px to 4.36–5.26 px and port labels from 2.78 px to 3.77–4.46 px; in a narrower panel drawn at 0.65, node labels reach the minimum. In crowded spots some labels stay below it, because the drawing with the option off has no free spot for them at a larger size.
  * **What stays:** a label the map's scale already draws at the minimum is left alone, so a map drawn large enough is drawn exactly as with the option off. Label Collision Avoidance spots and ✕ badge spots are kept. The compact legend, and zones and their labels, use the grown sizes. The labels are worked out once per view of the map (scale, panel size, map, data, a drag), not on every hover.
  * **Known issue:** on a map drawn small, a one-way link's target node can grow over the link's only arrowhead, which then hides under the node. Two-way links are not affected, and with Minimum Label Size off the arrowhead draws as before. Tracked on [#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722) for the next release.
  * **Saved maps are unchanged:** a map without the setting, 0 or anything that isn't a number means off, and nothing writes it into a saved map. New maps save 9 px, and the editor offers a saved map a **Use 9 px** button, as it does for **Missing Data Shows As**. A test over every map in the upgrade corpus checks that, with the option on at 150 × 120 and 400 × 240, no map gains an overlap or a cut-off label that it doesn't have with the option off.
* **The node editor can generate a block of port nodes: Generate Port Grid** ([#267](https://github.com/allamiro/grafana-network-weathermap-ng/issues/267), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A switch faceplate, patch panel, PDU strip or blade chassis had to be drawn one port node at a time. **Panel Options → Nodes → Generate Port Grid** adds the whole block in one step: count, first number, numbering (odd/even faceplate, row by row, column by column), rows and columns, a `{n}` label pattern, spacing, faceplate blocks, padding, position, an optional icon, and an optional status query template (`{n}`, `{label}`) with green-up and red-down status colors. Presets fill the form for common devices, and the editor counts how many generated queries match a series in the panel. Generated ports are plain nodes, in the colors **Add Node** gives, and nothing marks them as generated. **Generate** only ever appends, in one change, so **Discard panel changes** takes it back. Left blank, the position is under the map's nodes, so the block never covers them. With grid snapping on, the block's corner snaps like a dragged node and the spacings round to whole grid steps, so every port lands on the grid. **Replace last port grid** and **Remove last port grid** act on the last block, and both ask first, saying how many nodes and links go. Settings that can't be used are reported under their field, focus goes to the first one, and nothing is added. A new guide page, **Port Grids and Racks**, and the reference describe it as a drawing aid, not an inventory ([#272](https://github.com/allamiro/grafana-network-weathermap-ng/issues/272)). There is no new panel setting, and saved maps are unchanged.
* **The node editor can generate a rack elevation: Generate Rack Elevation** ([#319](https://github.com/allamiro/grafana-network-weathermap-ng/issues/319), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). **Panel Options → Nodes → Generate Rack Elevation** draws one rack from a list of devices: the rack's size in U, the height of 1U in pixels, the rack's width, bottom-up or top-down numbering, and for each device a name, its lowest U, its height in U, and optional ports with a `{n}`/`{device}` label pattern and a status query. Each device is a node exactly as tall as its U span. A height of 0 makes a 0U device, such as a vertical PDU, drawn full height on a side rail beside the rack. A device's ports are laid out beside the rack on its row, with the port grid's engine: one row up to 12 ports, odd over even above that when the device is tall enough. U numbers run down the left side, and the rack gets an outline: a fixed zone labelled with the rack's name. As with the port grid, everything generated is a plain node (and the outline a plain zone), in Add Node's colors, added in one change. Left blank, the rack goes under the map's nodes with room for its U numbers and outline. With grid snapping on, only the rack's corner snaps, so the U pitch stays exact. The editor checks the rack first: a device past the top of the rack, or sharing a U with another, is reported under its **Lowest U**, focus goes there and nothing is added. **Replace last rack** and **Remove last rack** ask first, and removing gives back the map exactly as it was, zones included. Per-device icons are left out, because an icon's fixed size would break the U heights. There is no new panel setting, and saved maps are unchanged.
* **A link can say what kind of connection it is: Link Type** ([#268](https://github.com/allamiro/grafana-network-weathermap-ng/issues/268), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A map of fiber trunks, copper runs and power cords drew them all alike. **Link Options → Link Type** can be Network, Fiber, Copper, Power, Management, Storage, Logical, or Custom with a **Type Name** of its own.
  * **What a type gives:** defaults only. Fiber draws dashed, Logical dotted and Storage dash-dot; Power runs one way, A → Z; Management hides its value labels. Each typed link gets a small letter marker on its line (`N`, `F`, `Cu`, `P`, `M`, `S`, `L`, or a custom type's first letter), a **Type** row in its tooltip, and its type in its screen-reader name ("PDU-A to SRV-1, type Power, 310 W").
  * **What wins:** the link's own **Line Style** (Solid, Dashed, Dotted, Dash-dot), **Value Labels** (Shown, Hidden) and **Single Direction**, which are new per-link settings that also work without a type. A type's defaults are never copied into the link. Color, width, units and flow animation are never the type's, and a down or Unknown link keeps its status dash. On a Power link turned two-way, the editor offers **Use type default**.
  * **Panel options:** **Layers → Show Link Type Markers** (on by default) hides the markers, and **Status Legend → List Link Types** (off by default) adds a row for each type the map uses, with its line sample and name. A marker with no clear spot on its link is left out; the type still shows in the line style, tooltip, legend and screen-reader name.
  * **With Minimum Label Size on:** labels grow first, and type markers then keep clear of them as drawn. A hidden value label is never grown.
  * **Scope:** a visual label only. Nothing checks cabling and nothing is kept as an inventory ([#272](https://github.com/allamiro/grafana-network-weathermap-ng/issues/272)).
  * **Saved maps draw exactly as before:** the new fields (`type`, `typeLabel`, `lineStyle`, `valueLabels`) are optional, and a link without them, or with a value the plugin doesn't know, draws as it did. The Interactive Rack View demo now uses Fiber, Copper and Power.
* **Two links between the same nodes can be told apart by name** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). Two links that join the same nodes, such as a VPN's two tunnels, both read "FW → TGW". A link's optional **Link Name** now leads its tooltip header instead of "A → Z", starts its screen-reader name ("VPN tunnel 1, FW to TGW, …"), and names it in the editor's link list ("VPN tunnel 1 (FW <> TGW)"). Template variables are resolved in it, and a link through VIA nodes takes its first segment's name. A link without a name reads by its ends, as before. The cloud demo names its two tunnels.
* **Each tooltip metric, and a link's Bandwidth row, can set its own decimal places** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). Tooltip metrics and the Bandwidth row used the panel's **Link Value Decimal Places**, so at one decimal place a prefix count read `18.0` and a 1.25 Gb/s tunnel `1.3 Gb/s`. Each link and node tooltip metric now has **Decimals**, and each link **Bandwidth Decimals** for its Bandwidth row and the editor's bandwidth hint. A whole number from 0 to 10 is used; empty, or any other value, follows the panel's setting, so saved maps read as before. The scenario demos use 0 on their counts and codes and 2 on the cloud demo's 1.25 Gb/s tunnels.
* **Tooltip metrics can show text for coded values** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A tooltip metric showed only a number, so a coded reading needed its code table in the label, such as "BGP state (6 = Established)". Each link and node tooltip metric can now have **value mappings**: a value and the text it shows (`6 → Established`). A reading equal to a mapped value, after the metric's **Value Display Mode**, shows the text, and the first match wins. Any other reading shows the number, and a missing reading still shows `n/a`. Template variables are resolved in the text. Each mapping is one row in the editor. A metric without mappings reads exactly as before. The SD-WAN demo maps its SLA classes and the IX demo its BGP states.
* **A link's capacity can be named for what it is, such as a max-prefix limit** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A link colored by a count against a limit, such as a BGP session's prefixes against its max-prefix limits, has to put the limit in **Bandwidth**, so its tooltip called the limit "Bandwidth" and the share "Throughput (%)". A link's optional **Capacity Label** now names that row ("Max-prefix limit - advertised: 5 K, received: 200 K"), and the share reads "Used (%)". Only the wording changes: the coloring is the same. Template variables are resolved in it. Without it, the rows read as before.
* **Port labels can sit on the outer side of parallel links: Port Labels Outside Parallel Links** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A port label sat on the same side of its line whatever the link's **Link Offset**, so on a parallel pair (-13 / 13) the second link's label landed on the first link's line. The IX and cloud demos moved it across by hand with a negative **Port Label Distance**. The new panel option puts each port label of an offset link on the side the offset moved the link to, the outer side of the pair, at its usual distance from its line; **Port Label Distance** still moves it from there. On a bent link, the outer side is taken on the piece of the path the label is on. Links without an offset are unchanged. It is an option rather than an automatic rule, because an automatic rule would put labels already moved with a negative **Port Label Distance** back on the inner side. Saved maps don't have it and don't move; new maps start with it on. The IX, MPLS and cloud demos turn it on and drop their manual distances.
* **A link tooltip metric can belong to the whole link** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). Every link tooltip metric row named a side, so a reading of the whole link still read like a direction: "LACP members up (of 4) - To FW-2: 3". A metric's new **Scope** can be **Whole link**: it shows one row with no side ("Latency: 27 ms"), read from its query (the A side's, else the Z side's), and the editor then shows one query field. **Per side** is the default and reads exactly as before. The cloud demo's path metrics, the IX demo's session state, the leaf-spine bundles' members up and capacity, and the BGP neighbor map's state, uptime and flaps are whole-link metrics.
* **A link can be Degraded, between up and down: Status Mappings** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A link's **Status Query** could only say up or down: any value under 1 read DOWN, so a bundle with 3 of 4 members up, or a tunnel over its loss SLA, read either fine or failed. A link's **Status Mappings** map thresholds to **Up**, **Degraded** or **Down**; the highest threshold at or below the reading wins, and below every threshold is down. A degraded link keeps its utilization color, values and animation, and gets three **!** badges where a down link's ✕ badges go, placed by the same rules, plus an outline along both edges in its **Degraded Color** (default `#FF9830`), adjusted to 3:1 contrast with the map background, or in the map's contrast color where it would be too close to the line's own color. The state reads without color. The tooltip says `Status: Degraded (0.75)`, the screen-reader name says `degraded`, and the status legend gains a Degraded row while a link is degraded. The ! badges are obstacles for Minimum Label Size and link type markers, as ✕ badges are. A link without mappings reads as before, and a status with no reading still follows **Missing Data Shows As**. The leaf-spine demo's firewall bundles and the cloud demo's tunnels use it.
* **A link can be Primary or Backup: Link Role** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). An idle backup path drew like a busy one. **Link Role** can be **Primary** or **Backup**. A backup is drawn at 40 % opacity while idle (line, arrows, labels, dots and type marker) and at full opacity with a blue halo while it carries traffic, that is while either side's reading is above its **Active Above** (default 0). A backup that is down or Unknown draws as such. The tooltip and screen-reader name say `Role: Primary`, `Role: Backup, idle` or `Role: Backup, carrying traffic`. A link without a role draws as before. The cloud demo's two tunnels are Primary and Backup.
* **Switching a panel from knightss27 in the visualization picker keeps its map** ([#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). Picking Network Weathermap NG for a knightss27 panel started a new, empty map. It now carries the whole map across, with the old plugin installed or not, checked on Grafana 11.0, 12.4 and 13.4. The map is lost only when switching through another visualization first. The migration guide also covers library panels, provisioned files, bulk changes with jq and the API, and which newer features stay off on migrated maps.

### Tests

* **Large maps have render budgets that fail the tests when a change makes them slower** ([#561](https://github.com/allamiro/grafana-network-weathermap-ng/issues/561), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). A 500-node, 1,000-link map with 24 zones is drawn on first render, refresh, hover and drag, and the number of renders, link and node rebuilds, zone layouts and series-name lookups is held to a budget, as are the label box checks per update and the label growth passes. A second budget map turns on every 1.8.3 label option: link types, link names, port labels on every end and Minimum Label Size. After six more refreshes the page holds the same number of elements and none of the earlier data. A 75-minute soak on 500-node dashboards refreshing every 5 s kept the browser's memory flat (157 MB to 159 MB). The **Performance** page gives the measurements and sizing advice for the label options.

### Documentation

* **Every use case in the guide works as written in a fresh Grafana** ([#560](https://github.com/allamiro/grafana-network-weathermap-ng/issues/560), [PR #737](https://github.com/allamiro/grafana-network-weathermap-ng/pull/737)). All 23 use cases in **Use Cases** were followed step by step in a fresh Grafana 12.4 with the plugin built from main: each map built in the editor on Prometheus, and on InfluxDB and PostgreSQL where the demo stack has data for them. Steps that didn't work as written, missing steps and labels that didn't match the editor are fixed: **Upload Image**, **Grid Options**, **Font Color**, **Duplicate**, **Single Direction**, **Scale Title** and **Scale Unit**, **Show Status Legend**, and unit names as the unit picker lists them. Use case 8 now puts the template variable in the data source query, since the query pickers don't take a typed variable. Use cases 15 to 18 now say that DOWN, its dash and its ✕ badges come from the status query alone, not from the animation. The data sources page notes the demo stack's InfluxDB schema. Eleven screenshots and both animated GIFs that no longer matched the editor are retaken from the demo dashboards.

## [1.8.2](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.2) (2026-12-12)

Bug fixes: memory on a refreshing dashboard no longer keeps growing, large maps render and hover faster, and keyboard users reach both drill-downs of a link. New demos: SFP DOM and wireless backhaul on every data source. No dashboard migration or new setting is needed, and saved maps draw as before.

### Fixed

* **Memory no longer keeps growing on a dashboard that refreshes** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #735](https://github.com/allamiro/grafana-network-weathermap-ng/pull/735)). Since at least 1.8.1, the panel kept every data update it had drawn. The browser's memory grew by about one data update per refresh and never came down: on a 500-node map refreshing every 5 s it went from 96 MB to 670 MB in a minute, until a wall display's tab ran out of memory. A Time series panel on the same queries levels off. The drawn links kept the inputs they were built from, and one of those inputs was a function made during the render. That function kept the whole render alive, including the previous render's inputs, so each refresh held on to every earlier one. The panel now keeps only plain values, and links are redrawn exactly when they were before. Measured after the fix: 500 nodes level off at 162 MB and 1,000 nodes at 287 MB on TestData, and on Grafana 13.4 with Prometheus at 55 MB and 65 MB. A new test checks that the data from earlier refreshes is freed.
* **Large maps render and hover faster** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #735](https://github.com/allamiro/grafana-network-weathermap-ng/pull/735)). On a 500-node, 1,000-link map a refresh took about 2 s and each mouse move over a link about 0.8 s, and both grew with the size of the map. Each node looked for its status series by working out the name of every series on the dashboard, and placing each link end or sizing each node box went through every link on the map. The series are now indexed by name, and the widest link at each node anchor is found once per data update: link reads per link dropped from 9,267 to 16 on a 100-node map. Nothing is drawn differently.
* **Keyboard users reach both drill-downs of a link whose halves open different pages** ([#656](https://github.com/allamiro/grafana-network-weathermap-ng/issues/656), [PR #735](https://github.com/allamiro/grafana-network-weathermap-ng/pull/735)). Such a link was one Tab stop, and Enter opened side A's page only. It is now two stops, one per half: each is named after its own direction, opens its own side's page, shows its own side's tooltip and outlines its own half. A link with one page, or the same page on both halves, stays one stop.
* **The keyboard focus ring and tooltip no longer stay on screen after the focused link or node is redrawn or removed** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #735](https://github.com/allamiro/grafana-network-weathermap-ng/pull/735)). For example, a variable change that makes a link's two halves open the same page turns its two stops into one, or the focused link leaves the map. Focus moved to the page, but the ring and the tooltip stayed, because no blur event reached the map. They now close as a blur would.

### Features

* **The SFP DOM and wireless backhaul demos on every data source** ([#468](https://github.com/allamiro/grafana-network-weathermap-ng/issues/468), [PR #735](https://github.com/allamiro/grafana-network-weathermap-ng/pull/735)). Both demos now have copies on InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, like the PON and DWDM demos. The SFP margin (receive power minus the transceiver's low warning) and the out-of-range status (receive power against the low alarm, the lower end of the link) were PromQL arithmetic, so each copy computes them in its own query language: Flux, SQL, Elasticsearch bucket scripts, Zabbix calculated items and Graphite functions. Use cases 15 to 18 in the guide show the queries for every data source, each run against the demo stack. The live data-source check now opens 94 demo dashboards.

### Security

* **The demo exporter builds with a patched Go, and every release is checked for Go and npm advisories before it is signed** ([#722](https://github.com/allamiro/grafana-network-weathermap-ng/issues/722), [PR #735](https://github.com/allamiro/grafana-network-weathermap-ng/pull/735)). Grafana's catalog check warned on 1.8.1 about two Go vulnerabilities (GO-2026-7038, GO-2026-7052). They were in the demo data exporter of the test stack, not in the panel, which has no Go code: the check scans the whole source tree. The exporter now builds with Go 1.27.5, and govulncheck finds nothing. A new check fails when any Go module in the repository isn't on the newest Go release or govulncheck reports anything; it runs with `npm audit` before a release is signed, on every release pull request, and weekly.

## [1.8.1](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.1) (2026-12-12)

Bug fix: a new map is readable at the panel's default size. No dashboard migration or new setting is needed, and saved maps keep their Viewbox.

### Fixed

* **A new map starts readable in a default-size panel** ([#720](https://github.com/allamiro/grafana-network-weathermap-ng/issues/720), [PR #721](https://github.com/allamiro/grafana-network-weathermap-ng/pull/721)). This has been so in every release since the original plugin. The starter map, Node A and Node B with a link between them, was drawn at 0.4 in a panel of Grafana's default size (12 × 8 grid units), and at about 0.5 in the panel editor at 1440 px: node labels 4 to 6 px high and link labels 3 to 4 px, beside a full-size color scale, so the panel looked broken rather than small. A new map started with a square 600 × 600 Viewbox, and a wide, short panel fits it by its height: the 238 px or so that a default panel leaves for the map gave 0.4. A new map now starts at 450 × 220, with its nodes at (150, 110) and (300, 110), so a default panel draws it at 1.0 to 1.1 (1.08 to 1.1 at 1440 px with Grafana's menu docked, as it is by default, and 1.08 at 1920 px). The size is fixed rather than read from the panel, since the editor preview a map is made in is larger than the dashboard panel it is then shown in. **Add Node** keeps new nodes in view: in a short view, a step up, down or diagonally left it, so from the fourth node on every new node went to the middle of the view, onto the starter link. A step that would leave the view now stops at its edge, as long as that keeps the 60-unit gap from the node it starts from; away from the edges, placement is unchanged. Saved maps keep their Viewbox and nothing is migrated; a map saved without a Viewbox is still given 600 × 600.

### Documentation

* **The Getting Started and home page screenshots show the readable starter map** ([#720](https://github.com/allamiro/grafana-network-weathermap-ng/issues/720), [PR #721](https://github.com/allamiro/grafana-network-weathermap-ng/pull/721)). Getting Started's screenshots 02 to 08 and the home page's **On Startup** screenshot are retaken with the new starter map. Step 3 of Getting Started now gives a new map's size, 450 × 220, so the X and Y a reader types stay in view (X from 0 to 450, Y from 0 to 220), and the coordinates the screenshots use, (100, 110) and (350, 110). The home page's **Adding Nodes** section gives the same width and height beside its X and Y fields, and both pages say **Add Node** places a new node in view. The panel options guide, the nodes guide and the reference give the new starting Viewbox and say where **Add Node** places a node near the edge of the view.
* **The 1.8.0 entry below names the second-reading fields as the editor shows them:** **Second reading** (named after the side, such as *Second reading at CORE-A*), **Second reading units** and **Second reading label**.

## [1.8.0](https://github.com/allamiro/grafana-network-weathermap-ng/releases/tag/v1.8.0) (2026-12-12)

Per-link scale profiles, zones that roll up the status of the nodes inside them, a second reading per link side, an Unknown state for missing data, a compact legend on narrow panels, an editor that fits its pane, starts new maps with usable defaults and asks before deleting, and new demos: five network scenarios, and demo copies on Infinity, Loki, VictoriaMetrics, Mimir and InfluxDB 3. Bug fixes: saved maps that crashed, hung the browser or lost their link widths now load as saved; template variables resolve in every text field and follow a change; a node and the link on it read the same status from `NaN`, `Infinity` and status words such as `down`; tooltips list both ends in the same order and stay inside the panel; legends, the timestamp and the in-panel notice stay inside the panel and off each other; touch pans and zooms the map; drags, tooltips and right-click waypoints land under the pointer on a scaled, panned or zoomed panel; and Export SVG writes the map as a viewer sees it.

No dashboard migration is needed, and the new settings are opt-in. A saved map keeps drawing missing data as Down until you choose Unknown (new maps start with Unknown), and a map without scale profiles, zones or second readings draws its legend and links as before, apart from the changes listed below. Viewing a dashboard writes nothing back. Opening the panel editor on a map saved in an older format writes its migration. The first edit after upgrading saves a few repairs along with that edit, such as each link's refreshed copy of its end nodes: nothing changes on screen, but for dashboards kept in git that first diff is bigger than the edit. Some saved maps look or behave differently where they were drawn wrong before, and each change is described below:

* **Drawn differently:** pre-v7 link widths and arrow sizes; numbers saved as strings; translucent colours over a transparent panel; text status words (a node on `down` reads DOWN, a link status on `up` reads up); a node status that ends in `NaN` or `Infinity`; a link status query with a template variable reads its series instead of DOWN; template variables in port labels, direction labels, units, tooltip metrics and legend titles are resolved; a percentage with no reading reads `n/a`, not `n/a%`; a DOWN link with Flow Animation on no longer flows; while animation is paused (reduced motion, a scrubbed timeline, links past Max Animated Links) down links keep their ✕ badges and the animation legend stays; traffic dots run under the value and port labels; the no-data notice also shows when the queries return series with no readings, as Prometheus does for a query that matches nothing; the timeline bar no longer shows the slider's step number.
* **Placed differently:** with the Timeline Slider on, the map is drawn above the bar instead of under it; a legend that ran off the panel, into the timeline bar, onto the other legend or onto the corner timestamp is moved until it fits, and its saved position is kept; on small panels the animation legend and the timestamp move off the other overlays; on narrow panels the in-panel notice moves beside the color scale's title, and the compact legend replaces the full one; value and port labels on bent links move off their own node; a hover tooltip that would cross a panel edge moves inside it, and one near the right edge keeps its full width.
* **Read differently:** link tooltips list the A side before the Z side in every row, name a side without a direction label after its end node, and name a VIA chain's real ends in the header; a node with Status Value Mappings gets a tooltip naming its status, and a node tooltip metric on a one-column frame shows its value; the tooltip graph's Out line is dashed; the corner timestamp is in Grafana's date format; a time range that ended in the past reads "Latest in range"; a table led by a number column such as `ifIndex` is no longer scrubbed or graphed against that column, and while the timeline is scrubbed a table with no time column, or with its newest row first, reads the right value.
* **Behaves differently:** a click on a link's value label opens that side's drill-down; hovers and clicks pass through the corner timestamp and the color scale to the map under them; with **View Mode Zoom & Pan** on, a one-finger drag on a touch screen pans the map instead of scrolling the dashboard, and a pinch zooms the map instead of the page.
* **Moving differently:** viewers whose system asks for reduced motion see no movement, even on maps saved with **Respect Reduced Motion** off. That switch is gone from the editor.

### Features

**On the map**

* **One map can colour traffic links by utilization and optical links by receive power, each on its own scale** ([#469](https://github.com/allamiro/grafana-network-weathermap-ng/issues/469), [#588](https://github.com/allamiro/grafana-network-weathermap-ng/issues/588), [PR #528](https://github.com/allamiro/grafana-network-weathermap-ng/pull/528)). The color scale, its mode, its thresholds and Signed Values were panel-wide. So an optical link on a traffic map showed `-23 dBm` coloured by the traffic thresholds, and LR and ZR optics (or PON class B+ and C+) couldn't have thresholds of their own. A link can now use a **scale profile**: a named color scale of its own.
  * **Scale Profiles** (a new section under Color Scale): **Add Scale Profile**, or **Duplicate Default** to start from the panel scale. Each profile has a **Name**, a **Legend Title** (its name if blank), **Show in Legend**, **Scale Mode** (Percentage or Absolute Value), **Scale Unit**, **Signed Values** and its own thresholds, always applied low to high. A collapsed profile says how many links use it and what it is, such as *2 links, Absolute Value in dBm, signed*. Two profiles with the same name get a warning.
  * **Links → Link Options → Color Scale:** pick **Default (panel scale)** or a profile. The select appears once the map has a profile. A link whose profile no longer exists reads **Missing profile** and uses the default scale until you pick another one.
  * **What a profile decides:** the link's side colours, whether its values keep their sign, and how a side with no data looks (`n/a` in the plain link colour on a signed profile). Gradients, arrow heads, animation dots and the tooltip border follow it. Bandwidth, link status (DOWN), the number and speed of the animation dots, and dynamic stroke work as before. **Value Display Mode** stays panel-wide.
  * **Units:** a link on an Absolute Value profile with no **Link Units** of its own reads in the profile's Scale Unit, in its labels, tooltip rows and tooltip graph. So an optical link on a dBm profile reads `-26.4 dBm` without setting its units, and the link editor says *From profile (dBm)*. Such a link always shows its value, even with **Toggle all as Percentage** on, so its **Show Throughput as Percentage** switch is greyed out.
  * **Legend:** each profile that a link uses gets its own compact block, with its own title and unit, below the default block in one column. The default block is left out when every link is on a profile, since its colours would match no link. The column stays inside the panel and clear of the timeline bar, the animation legend and the corner timestamp, also under a scaled or zoomed panel. When it doesn't fit, it scrolls, and its top or bottom edge fades while blocks are hidden past it; while it scrolls, Tab reaches it and the arrow keys scroll it. **Export SVG** doesn't include the legend, as before.
  * **Deleting a profile** that links use asks first (*Delete "Optical Rx"? 2 links go back to the Default scale.*) and puts those links back on the default scale. A profile no link uses is deleted at once. Deleting the last one removes the profiles from the saved map.
  * **VIA chains:** each segment has its own Color Scale. Adding or removing a VIA keeps the profile on every segment; to change it later, set it on each segment.
  * **Saved maps:** the default scale is today's Color Scale, Color Scale Mode, Scale Unit and Signed Values, read exactly as before, and every link without a profile uses it. Nothing is migrated or written back, and a map without profiles looks the same.
* **Zones: labelled boxes around groups of nodes that move with them and show when something inside is down** ([#530](https://github.com/allamiro/grafana-network-weathermap-ng/issues/530), [PR #534](https://github.com/allamiro/grafana-network-weathermap-ng/pull/534)). Sites, buildings, rooms and network segments could only be drawn as boxes in an SVG background image. Those boxes stayed behind when a node moved, couldn't show status or be clicked, and weren't in the editor. The panel now draws zones itself.
  * **Zones** (a new editor section after Links): **Add Zone**, give it a **Label** (template variables work) and pick **Nodes in this zone**. The box fits around those nodes plus **Padding** (24 px by default) and follows them when they move, also while you drag one in the editor. A node can be in several zones, and zones can nest: a zone later in the list draws on top. Nodes that share a name are told apart by a neighbour (*ONT (next to Splitter)*) or numbered in map order.
  * **Fixed Area** draws the zone at **X**, **Y**, **Width** and **Height** instead, for an outline with no nodes in it, such as a campus boundary. Turning it on keeps the box where it was drawn; turning it off without changing the area gives the zone its nodes back.
  * **Style:** **Line** (Dashed by default, Dotted or Solid), **Color** (by default a grey that reads on the map's background colour, light on dark maps and dark on light ones), **Fill** (none by default) and **Label Position** (Top left by default). Labels sit on a small chip of the map background, over the links and under the nodes. A label that would land on another label, a node, a value label, a port label, a down link's ✕ badge or a legend moves to a free corner, or a line further out. A label too long for its zone is cut with an ellipsis, with the full name on hover.
  * **Status → Show Status** (off by default) and **Down Color** (`#d32f2f` by default): with it on, the outline turns the down colour and a ✕ appears after the label when a node in the zone is down, or a link with both ends in the zone is down. A link that leaves the zone doesn't count. While the timeline is scrubbed, the zone shows the state at that time. A fixed area has no member nodes, so it has no status. A member node with no data counts as **Missing Data Shows As** says: down under **Down**, not down under **Unknown** or **Lowest threshold**.
  * **Link → Dashboard Link** and **Open in Same Tab:** in view mode, a click on the zone's label opens the link. The rest of the zone takes no clicks, so its nodes and links, and a double-click to reset the view, work as before.
  * **Keyboard and screen readers:** Tab reaches a linked zone before the nodes and links, and Enter or Space opens it. Each zone is announced by name, such as *Zone FTTH, 4 nodes, down*.
  * **Also:** **Layers → Show Zones** (on by default) hides every zone, and **Export SVG** includes them. **Duplicate Zone** copies a zone. **Delete Zone** asks first; its nodes stay on the map. The FTTx demo now draws its five access scenarios as zones instead of a background picture, and its FTTH zone turns red during the ONT fault.
  * **Saved maps:** a map without zones renders exactly as before, with no migration and nothing written back. Maps that draw their boxes as a background image keep working.
* **A link side can show a second reading, such as receive power and traffic** ([#470](https://github.com/allamiro/grafana-network-weathermap-ng/issues/470), [PR #532](https://github.com/allamiro/grafana-network-weathermap-ng/pull/532)). Each side showed one value, so a map couldn't show Rx power next to traffic, Tx next to Rx power, or RSSI next to SNR on a radio link. A side's label can now read `-23.1 dBm, 4.2 Gb/s`.
  * **Second reading** (under **A Side Options** / **Z Side Options**, just below the side's query, named after the side, such as *Second reading at CORE-A*): the series shown after the first reading. A saved series the data no longer returns shows with `(no data)` in front of its name, so it can be cleared.
  * **Second reading units** (under **Link Options**, once a side has a second reading): its unit, for example `bits/sec` on a dBm link. Left empty, it uses the link's own unit (Link Units, or its scale profile's unit), and the editor names it: *Same as the link (dBm)*.
  * **Second reading label** (optional, for example `Traffic`): names the reading in its tooltip row and for screen readers. Empty reads *Second reading*.
  * **How it reads:** the second reading is text only, a little dimmer than the first, but never below 4.5:1 contrast against its label. The side's colour, sign rule and `n/a` look still come from the first reading, through the link's color scale. The second reading always keeps its sign, is never shown as a percentage, and shows `n/a` on its own when its series has no data (`-23.1 dBm, n/a`). A down link still reads DOWN. The tooltip adds a row worded like the Usage row (`Traffic - at CORE-A: 4.2 Gb/s, at CORE-B: 1.5 Gb/s`). Both readings follow the timeline when it's scrubbed, and template variables work in the new query. Through a VIA, the segment out of the VIA shows the incoming side's second reading, as it does the first. The no-data notice counts second readings among the map's bound series, so a map bound only through them gets the notice when nothing comes back.
  * **Span loss and other worked-out readings** stay a query: the links guide shows how to build one with a Grafana Expression (`$A - $B`) or an **Add field from calculation** transformation and pick it as the second reading.
  * **Clearing** a second reading removes it. Clearing the last one on a link also clears its units and label, so the link is saved as it was.
  * **Saved maps:** a link without a second reading draws exactly as before. Nothing is migrated or written back.
* **Missing data no longer looks like an outage: an Unknown state** ([#568](https://github.com/allamiro/grafana-network-weathermap-ng/issues/568), [PR #592](https://github.com/allamiro/grafana-network-weathermap-ng/pull/592)). A failed query, a query that returned no series, or a bound series with no real sample in the time range was drawn as a real reading: every node with a status query turned DOWN, and every link took the colour of 0 with `n/a` (`0 b/s` for an all-null series). A Prometheus restart or a typo in a query read as a network outage.
  * **New setting: Missing Data Shows As** (Panel Options → Link Options). **Unknown** draws a missing reading grey with a short `4 4` dash: links get a **no data** label, no ✕ badges and no blink or animation; nodes get a grey dashed outline and a **?** badge where the ✕ goes. **Down** draws it exactly as before. **Lowest threshold** gives a missing value the lowest threshold's colour of the link's own scale, with `n/a`, and a missing status reads up.
  * **Per link and per node:** the link's **Link Status** section and the node's **Status** section each have their own **Missing Data Shows As**. **Panel default** saves nothing and follows the panel's choice.
  * **Not colour alone:** next to DOWN, Unknown has a shorter dash (`4 4` against `8 4`), **?** instead of ✕ on nodes, no ✕ badges on links and **no data** instead of **DOWN**. Screen readers hear "Edge, unknown" and "Core to Edge, status unknown, no data". The grey keeps at least 3:1 contrast against the map background, a named background colour such as `gray` included.
  * **Tooltip and legend:** an unknown link or node gets a row for each reading that is missing, named after it: **Status: No data since 14:32**, or **at Edge: No data since 14:32** for a link side. The time is the binding's last real sample, including the last one received before the data source went down; with none, the row says **No data in the selected range**. A status series that holds text that is no status word says so: **Status: unrecognized value "weird"**. An unknown node gets a tooltip even without tooltip metrics. An enabled status legend gains an **Unknown** row while something on the map is unknown, and only then.
  * **What counts as a reading** under Unknown and Lowest threshold: a number, a numeric string, a boolean or a status word. A status series of only `NaN`, `±Infinity` or other text, and the frames a failed query still returned, count as none. Scrubbed to before a series' first sample, Unknown reads no data there (**No data before 14:24**).
  * **What stays as it was:** a status that reports `0` is DOWN in every choice. A link whose status query fails but whose traffic query works keeps its values, drawn unknown. A series that stops reporting part-way through the range is not missing: the map shows its last real sample, as before. A side with no query keeps `n/a`. **Down** and **Lowest threshold** read a series' first sample before it starts, as before, and **Down** reads failed frames as before; `NaN`, `Infinity` and status words read as described under **Status and data reading** below.
  * **Saved maps:** no migration and nothing written. A map saved before this option reads as **Down** and renders exactly as before. The editor shows such a map a **Use Unknown** button under the option; nothing changes until you press it or pick a choice. New maps start with **Unknown**.
* **A compact color-scale legend on narrow panels** ([PR #597](https://github.com/allamiro/grafana-network-weathermap-ng/pull/597), part of [#545](https://github.com/allamiro/grafana-network-weathermap-ng/issues/545)). On a narrow panel the legend kept its full size while the map shrank, so it covered much of the map, and with scale profiles the stacked legend was taller still.
  * **When:** the panel is narrower than 700 px and narrower than the map's designed width (the editor's **Viewbox Width**), so the map is drawn shrunk. Edit mode follows the same rule, so a narrow editor preview shows the compact legend. There is no new setting.
  * **What it shows:** each legend block becomes one horizontal bar, with the title on one line, the bands sized as in the full legend, and each band's start value under the bar (a unit every label shares is written once: `-100  -41  -36  0 dBm`). A label that would touch another is left out, never the first or last. Hovering a band, or a screen reader, gives its full range (`25% - 50%`, `-41 dBm to -36 dBm`). With scale profiles, each profile's bar stacks under the default one, and a stack taller than its room scrolls.
  * **Where:** the bar docks 4 px in from a corner or the middle of an edge. It takes the spot that covers no node, counting the nodes it would push another overlay onto, then the one that leaves the other overlays (animation legend, status legend, timestamp, in-panel notice) clear of it and of each other, then the least of the drawn map, nearest where **Scale Position** placed the legend. A stack with no clear spot at its full height ends above the overlay under it, as long as its first block still fits. The legend stays clear of the timeline bar, stays inside the panel, and doesn't move while a viewer pans or zooms.
  * **What doesn't change:** panels 700 px or wider, and maps shown at or wider than their designed width, keep the full legend exactly as before. Only width counts, so a map at its designed width in a short panel keeps the full legend. A minimum on-screen size for node and link labels, also asked for in [#545](https://github.com/allamiro/grafana-network-weathermap-ng/issues/545), is not in this release.

**In the editor**

* **An Edit panel button on the empty map** ([#550](https://github.com/allamiro/grafana-network-weathermap-ng/issues/550), [PR #583](https://github.com/allamiro/grafana-network-weathermap-ng/pull/583)). A panel with no map says "No map yet. Edit the panel to add nodes and links." but gave no way to do that from the dashboard. It now has an **Edit panel** button that opens this panel in the panel editor, for people who can edit this dashboard. The panel asks Grafana once, when the message appears, so folder and dashboard permissions count: an Editor with View-only permission gets no button, a Viewer granted Edit gets one, and nobody gets one on a dashboard saved with `editable: false`. Only for a dashboard not saved yet, or when that request fails, does the org role (Admin or Editor) decide. Viewers keep the plain message. Nothing shows while the answer is pending, a failed request shows no error, and there is no button inside the panel editor.
* **New maps, nodes and links start out usable** ([PR #538](https://github.com/allamiro/grafana-network-weathermap-ng/pull/538)). A new map's first minutes looked broken. The legend read "Traffic Load" with no bands, links were drawn at about 1.2:1 contrast and were nearly invisible, **Add Node** always made a node called "Test Label" in the middle of the view, on top of the default Node A–Node B link, and **Add Link** made a self-link, "Node A <> Node A", which isn't drawn. For new maps, nodes and links:
  * **Scale and legend:** a new map starts with the demos' five-step scale (0 / 40 / 60 / 80 / 95 %) and a 30 × 120 px legend with a 14 px title and 12 px band labels (it was 50 × 200 px).
  * **Link colour:** a new map draws a link with no reading in the theme's disabled text colour, 4.7:1 (dark) and 4.6:1 (light) against the map background.
  * **Add Node** names the node "Node 3", "Node 4" and so on, skipping names in use. It places it 100 px from the selected node, or else from the last node that isn't a connection (VIA) node, on the side with the most room, in view and at least 60 px from every node. More clicks spread round the same node. With no clear spot it goes to the middle of the view, as before.
  * **Add Link** joins the selected node (or that same last node) to the nearest node it isn't linked to yet, on a line that passes no other node. It is never a self-link, and a connection (VIA) node keeps to one link in and one out.
  * Both work from where the panel draws each node, so a node saved without a position doesn't break them.

  Saved maps are unchanged: they keep their scale, link colour and legend size, and opening one writes nothing.

* **Clear All and Delete ask first** ([#552](https://github.com/allamiro/grafana-network-weathermap-ng/issues/552), [#702](https://github.com/allamiro/grafana-network-weathermap-ng/issues/702), [PR #533](https://github.com/allamiro/grafana-network-weathermap-ng/pull/533), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). **Clear All** under Nodes deleted every node and every link on one click, from a button the size of **Add Node** and right next to it. Clear All under Links and Color Scale, and Remove Node and Remove Link, acted on one click too, and the only way back was Discard panel changes, which drops every other edit as well.
  * **A confirmation that counts:** Clear All (nodes, links, color scale), **Delete Node** and **Delete Link** (renamed from Remove Node and Remove Link) ask first and say what goes, such as "Delete CORE-A and its 3 links?" or "Clear 9 nodes and 9 links?". The dialog names the way back: Discard panel changes, which also drops your other edits. Cancel or Escape returns focus to the button; after a delete, focus moves to the section's Add button, also when a busy page closes the dialog late.
  * **Away from Add:** the Add buttons are full width, and the delete buttons are small outline buttons set apart on the right. Clear All is disabled when there is nothing to clear. The **Add Scale Value** label is no longer clipped.
  * **Add Link needs two nodes:** it is disabled until the map has two, with "A link needs two nodes" beside it. Before, it threw an error that nothing on screen showed.
  * **No stale pickers:** after a delete, the node and link pickers no longer show the deleted node or link. That includes links removed by Clear All under Nodes and a VIA node removed on the map.

  A confirmed delete writes the same map as before. Removing the background image still uses the browser's own confirm.

* **Editor controls no longer run past the options pane, and their labels say what they do** ([PR #536](https://github.com/allamiro/grafana-network-weathermap-ng/pull/536)). On Grafana 12.4 at 1440 and 1728 px, 34 controls in 19 fields ran past the edge of the options pane, cutting off their values and clear buttons, and a long series name ran 507 px past it. Grafana's inline fields keep a control at its natural width next to a label that never shrinks.
  * **Fit:** a select or slider now moves under its label when it doesn't fit beside it; a text or number input stays beside its label down to 140 px; switches stay where they are. No control runs past the pane. Browsers without CSS `:has()` keep the old layout.
  * **Long series names:** a selected query too long for its line is cut in the middle, so its end (`…ection="tx"}`) stays visible, with the full name as the hover title.
  * **Renamed:** a tooltip metric's **Inbound Query** and **Outbound Query** are now **Metric N A Side Query** and **Metric N Z Side Query**. The tooltip prints them under the A and Z sides' direction labels, so on the WAN demo an "Errors" query set as Inbound showed as "Errors - Out". Their help now names the label they are shown under.
  * **Bandwidth #:** a suffix says what the typed number means (`bps`, the unit's own symbol, or "fraction (0–1)" for Percent (0.0-1.0)), and a hint shows it as the tooltip will, such as "= 10 Gb/s". There is no hint while a Bandwidth Query sets the bandwidth.
  * **Scale Font Color:** on Auto, the swatch shows the colour the scale actually draws with; it always showed `#ffffff`, even for dark text on a light background. A chosen colour gets a **Reset to Auto** button.
  * **Copy:** "Tootlip Options" reads "Tooltip Options", an empty "Arrow Options" heading is gone, and removing the background image asks "Are you sure you want to remove the background image?".

  Saved maps are unchanged: this is labels, help, hints and layout only, and nothing new is saved.

**Demos and testing**

* **The demo stack runs on Infinity, Loki, VictoriaMetrics, Mimir and InfluxDB 3** ([#556](https://github.com/allamiro/grafana-network-weathermap-ng/issues/556), [PR #590](https://github.com/allamiro/grafana-network-weathermap-ng/pull/590)). The WAN and optical levels demos now have copies that read from Infinity (JSON and CSV from a REST API), Loki (metric queries over log lines), VictoriaMetrics, Mimir and InfluxDB 3 (SQL): 12 new dashboards, each binding every link and node that the Prometheus original does. The Data Sources guide has a section for each, with the query to use and the gotchas found while building them:
  * **Infinity:** title the value column `Value` and give every column a type. Untyped CSV columns arrive as text, and a second Infinity query prefixes every series name with its frame name.
  * **Loki:** set the legend to `{{series}}`, or the series are named after their label set.
  * **VictoriaMetrics:** range queries leave out the newest 30 seconds, so the map runs about 30 seconds behind Prometheus.
  * **InfluxDB 3:** select the value `AS "Value"`, and set a Min interval such as 5s. Below one second, `$__dateBin` returns no rows and no error.
  * **Wide frames (Infinity, InfluxDB 3):** a node status bound to a series that stops reads the empty last sample as down, so set its Status Value Display Mode to Last, as on Elasticsearch and Graphite.

  Infinity runs in the default stack. Loki, VictoriaMetrics, Mimir and InfluxDB 3 are in the optional `extra` Compose profile (`--profile extra`), which needs about 0.5 to 0.8 GB more memory. The live data-source check now opens all 12 new dashboards. Nothing in the plugin changes.

* **Five network scenario demos with scheduled faults** ([PR #606](https://github.com/allamiro/grafana-network-weathermap-ng/pull/606), [PR #607](https://github.com/allamiro/grafana-network-weathermap-ng/pull/607), [PR #608](https://github.com/allamiro/grafana-network-weathermap-ng/pull/608), [PR #609](https://github.com/allamiro/grafana-network-weathermap-ng/pull/609), [PR #610](https://github.com/allamiro/grafana-network-weathermap-ng/pull/610), part of [#557](https://github.com/allamiro/grafana-network-weathermap-ng/issues/557)). Each scenario simulates a realistic network: one wall-clock hour is one day of traffic, with bursts and noise, and the same faults come back at fixed minutes every hour, so you can watch how the map shows each failure. Each comes as an animated and a static dashboard, copies of the animated one on InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, and a use case in the docs with its queries and what each fault looks like:
  * **Data-centre leaf-spine** ([PR #606](https://github.com/allamiro/grafana-network-weathermap-ng/pull/606), `wm-leaf-spine`, use case 19): four spines, eight leaves and two firewalls, with 32 ECMP uplinks and LACP bundles. A firewall bundle loses a member and runs on 300G, SPINE-3 reloads and the leaves move its share to the other spines, a leaf uplink flaps with CRC errors, and a backup job fills a 100G transit link until it discards.
  * **SD-WAN overlay** ([PR #608](https://github.com/allamiro/grafana-network-weathermap-ng/pull/608), `wm-sdwan-overlay`, use case 20): a hub and eight branches over MPLS, broadband and LTE, with latency, jitter, loss, SLA class and BFD state per tunnel. A broadband tunnel fails its IPsec rekey, an MPLS brownout is steered onto broadband by app-aware routing, and a fiber cut leaves a branch on LTE alone.
  * **MPLS core** ([PR #609](https://github.com/allamiro/grafana-network-weathermap-ng/pull/609), `wm-mpls-core`, use case 21): four P routers, four PEs and three L3VPN customers on RSVP-TE LSPs with hot-standby backups. A core fiber is cut (fast reroute carries the traffic for a minute, then the backup LSPs), a PE reloads and drops its single-homed site, and a P link congests at the evening peak.
  * **Internet exchange** ([PR #610](https://github.com/allamiro/grafana-network-weathermap-ng/pull/610), `wm-ix-peering`, use case 22): an ISP's peering edge with two route servers, PNIs, transit and ten member networks. A member's port goes down, a route leak trips max-prefix and tears down all four route-server sessions so the traffic moves to transit, and a member's port congests at the evening peak.
  * **Hybrid cloud** ([PR #607](https://github.com/allamiro/grafana-network-weathermap-ng/pull/607), `wm-cloud-hybrid`, use case 23): on-premises to an AWS transit gateway over Direct Connect and a two-tunnel IPsec VPN, with four VPCs and an egress VPC. VPN tunnel 1 goes down and BGP moves its traffic to tunnel 2, the internet path to AWS browns out while Direct Connect is unaffected, and a VPC attachment goes down.

  The demos run in the `testing/` Compose stack, and the live data-source check opens every one. Nothing in the plugin changes.

* **Tested in Firefox and Safari's engine as well as Chromium** ([#558](https://github.com/allamiro/grafana-network-weathermap-ng/issues/558), [PR #598](https://github.com/allamiro/grafana-network-weathermap-ng/pull/598)). The end-to-end tests ran only in Chromium, so a bug that shows only in Firefox or Safari could reach a release unseen. Every end-to-end test now runs in Chromium, Firefox and WebKit (Safari's engine), on Grafana 11.0.0 and the latest Grafana, and the required "E2E result" check passes only when all six runs pass. Two tests that relied on Chromium-only behaviour were fixed. The cross-browser review found two plugin bugs, fixed separately in this release: touch pan and zoom ([#573](https://github.com/allamiro/grafana-network-weathermap-ng/issues/573)) and tooltips on a phone ([#572](https://github.com/allamiro/grafana-network-weathermap-ng/issues/572)). This change itself touches no plugin code.

### Fixed

**Saved maps and upgrades**

* **Maps with a named or see-through background colour no longer crash, and translucent colours over a transparent panel are no longer drawn dark** ([#574](https://github.com/allamiro/grafana-network-weathermap-ng/issues/574), [#615](https://github.com/allamiro/grafana-network-weathermap-ng/issues/615), [PR #587](https://github.com/allamiro/grafana-network-weathermap-ng/pull/587)). A map whose saved panel background was a named colour such as `transparent` or `white`, or an image background with one (`image|transparent|…`), showed "An unexpected error happened": the corner timestamp and the legend handed the colour to Grafana's contrast helper, which rejects named colours. The colour picker always saves hex, so these maps come from hand-edited or provisioned JSON. Separately, a translucent `rgba()` node, link or label colour over a transparent panel was drawn dark, because the blend counted a see-through background as black: `rgba(255, 0, 0, 0.5)` over `rgba(0, 0, 0, 0)` became dark maroon, and over `#00000000` it became `rgb(NaN,NaN,NaN)`. Now:
  * every saved background colour is read the way the browser reads it: named colours, `transparent`, `hsl()`, 4- and 8-digit hex and space-separated `rgb()`. One that isn't a colour at all counts as the panel colour instead of crashing;
  * over a background that isn't opaque, a translucent `rgba()` colour is drawn as saved, and the browser blends it over what really shows through, as it already did for 8-digit hex;
  * the timestamp and legend text keep the colour Grafana gives them for every background it could already read, translucent ones included.

  Saved colours are never rewritten, and every colour that drew before draws exactly as before. The one visible change is the case in [#615](https://github.com/allamiro/grafana-network-weathermap-ng/issues/615): on a light dashboard, a node saved as `rgba(255, 0, 0, 0.5)` over a transparent panel is now light translucent red, not dark maroon.

* **A current-version map that still has the old object color scale draws and opens in the editor** ([#580](https://github.com/allamiro/grafana-network-weathermap-ng/issues/580), [PR #663](https://github.com/allamiro/grafana-network-weathermap-ng/pull/663)). A map saved at the current schema (`"version": 14`) whose `scale` was still the pre-v4 object form, such as `{"0": "#37872D", "60": "#FF9830"}`, showed "An unexpected error happened" in place of the map (`scaleThresholds.forEach is not a function`), and opening its panel editor errored the whole Grafana page (`editedPercents.map is not a function`). Such maps come from hand-edited or provisioned JSON, or from a tool that bumped `version` without converting the scale: the migration converted the object form only for maps below version 14. The panel and the editor now read an object scale exactly as the migration converts it. Opening the map or its editor saves nothing; the saved map keeps its object scale until the first edit, which saves it as an array along with that edit. Maps with an array scale, and older maps that the migration converts, draw and save exactly as before.
* **A saved map with a `null` entry in its links or nodes draws and opens in the editor** ([#581](https://github.com/allamiro/grafana-network-weathermap-ng/issues/581), [PR #664](https://github.com/allamiro/grafana-network-weathermap-ng/pull/664)). A `null` in a saved map's `links` array, left by hand-edited or merged JSON or by a template that writes `null` for a skipped link, crashed the panel with "An unexpected error happened" (`Cannot read properties of null (reading 'animation')`), and opening the panel editor errored the whole page (`reading 'nodes'`). A `null` in `nodes` crashed both the same way. Grafana keeps null entries inside arrays when it loads a dashboard, so they reached the panel as saved. The panel and the editor now leave out entries of `nodes` and `links` that aren't objects: the map draws exactly as it does without the `null`, and the editor's pickers list the real nodes and links. Opening the map or its editor saves nothing; the first edit saves the map without the null entries, along with that edit. Maps without a null entry are drawn exactly as before.
* **The panel editor opens on maps saved without nodes, links or a color scale, or with a node that has no icon or no position** ([#582](https://github.com/allamiro/grafana-network-weathermap-ng/issues/582), [#701](https://github.com/allamiro/grafana-network-weathermap-ng/issues/701), [PR #667](https://github.com/allamiro/grafana-network-weathermap-ng/pull/667), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Opening the panel editor on a current-version map with no `nodes` or `links` array (provisioned JSON that sets only `settings`, leaving the nodes to be added in the UI) or no top-level `scale` array (removed by hand to turn the legend off) errored the whole page: "Page error — An unexpected error happened" (`Cannot read properties of undefined (reading 'map')`). The panel itself drew these maps, so they looked healthy until someone tried to edit them. Picking a node saved without an icon (`"nodeIcon": null`, or no `nodeIcon` at all) in the node editor crashed the page the same way. So did picking a node saved with a `null` or missing `position`, which the panel draws at 0, 0, or editing its label or z-index, or pressing Duplicate on it (`Cannot read properties of null (reading '0')`). The editor now reads the same copy of the map the panel draws, with an empty list for each missing array, and shows a node without an icon as "no icon", like a new node. A node without a position shows where it is drawn in its X and Y fields; setting one saves that position, any other edit leaves it as saved, and Duplicate places the copy 20 px from where the node is drawn. Opening the editor saves nothing; the first edit saves the map with that edit, and a changed icon field starts from "no icon". The panel draws all of these maps exactly as before.
* **On Grafana 11, a map with a saved `null` colour or number draws instead of staying empty** ([#589](https://github.com/allamiro/grafana-network-weathermap-ng/issues/589), [PR #654](https://github.com/allamiro/grafana-network-weathermap-ng/pull/654)). On Grafana 11.0, a map with `null` where a colour or size belongs, for example `"stroke": {"color": null}` under `settings.link`, left the panel empty with Grafana's red error marker (`Cannot read properties of null (reading 'toUpperCase')`), and the panel editor failed the same way. Such nulls come from hand-edited or generated JSON and survive in Grafana 11 exports. Grafana 12 drops `null` properties when it loads a dashboard, so the same map drew there; Grafana 11 hands them to the panel, and the migration let a saved `null` win over its default. The migration now drops `null` properties first, exactly as Grafana 12 does, so on Grafana 11 the map draws exactly as it already drew on Grafana 12, and the migrated map it writes back has the defaults in place of the nulls. Nulls inside arrays are kept, as Grafana 12 keeps them, and a `null` node position stays `null` (the node is still drawn at a fallback position, with no guess saved over it). Maps without a saved `null` load exactly as before.
* **The bundled sample dashboard no longer hangs the browser tab, and maps with wrong-typed settings are no longer rewritten on every load** ([#584](https://github.com/allamiro/grafana-network-weathermap-ng/issues/584), [PR #662](https://github.com/allamiro/grafana-network-weathermap-ng/pull/662)). Opening the **Sample Network Weathermap** dashboard that `npm run server` provisions, unchanged since v1.0.0, made the tab stop responding after tens of thousands of `<rect> attribute height: Expected length, "NaN"` console errors, and its panel editor crashed with `String.prototype.link called on null or undefined`. Its settings held shapes the plugin never saved (`"fontSizing": "fixed"`, `"link": {"stroke": 5}`), and the migration let a saved string or number win over a default settings block. So the migrated map still needed migrating, and the panel wrote it back every time Grafana handed it over, without end. A map that saves numbers as strings (`"width": "600"`, as some provisioning templates write them) was rewritten on every load the same way, and drew every node box 128 px tall (`"12" + 8`). Now:
  * the migration gives every setting it checks the type it needs. A settings block of the wrong type gets its defaults while its siblings keep their saved values, a number saved as a string becomes that number, any other wrong-typed value gets its default, and a grid saved as `false`, `0` or `""` gets the default grid;
  * the panel and the editor write the same saved map back at most once;
  * the sample dashboard is a real current-version map, with the same three nodes and two links.

  Deliberate change: a map with numbers saved as strings now draws exactly as the same map with numbers, so its node boxes shrink from 128 px to their real height. Other saved maps load exactly as before.

* **Maps saved by the original plugin before its schema v7 keep their link width and arrow size** ([#585](https://github.com/allamiro/grafana-network-weathermap-ng/issues/585), [PR #658](https://github.com/allamiro/grafana-network-weathermap-ng/pull/658)). A map saved by the original knightss27 plugin at 0.3.1 or earlier (map `version` 0 to 6, or none) set one link width and one arrow size for the whole map. Loaded here, every link was drawn 8 px wide with 8x10 arrows, the defaults, whatever the map set, and the migration written back made that permanent. The original plugin's schema v7 moved both settings into each link, and no migration, the original plugin's included, ever carried them over. The migration now gives each link of such a map the map-wide width (`settings.link.stroke.width`) and arrow size (`settings.linkArrow`) when the link has none of its own. A link's own width and arrows are kept, and only real numbers are carried over. Deliberate change: a pre-v7 map whose map-wide sizes differ from the defaults now draws its links at the saved width and arrow size, not at 8 px. Maps at v7 or later, including old maps that an earlier release already migrated and saved, never read the old settings and are unchanged; a pre-v7 map whose sizes equal the defaults, as in the original plugin's own demo maps, is written back exactly as before. The two old settings are left in the saved map.
* **On Grafana 11.0, viewing a dashboard with an older map no longer asks to save changes** ([#575](https://github.com/allamiro/grafana-network-weathermap-ng/issues/575), [PR #666](https://github.com/allamiro/grafana-network-weathermap-ng/pull/666)). An Editor or Admin who only viewed a dashboard whose map was saved in an older format (by an older release or by the original knightss27 plugin, or with settings missing) was asked "Unsaved changes — Do you want to save your changes?" on leaving, on every visit until someone saved it. A provisioned dashboard can't be saved from the UI, so the prompt never went away. The panel wrote its migrated copy of the map back to the panel options in view mode, and Grafana 11.0's dashboards (and probably 11.1 and 11.2, which use the same older dashboard architecture by default) count that as an edit. The panel now writes the migration, and the legacy query-name rebind, back only in the panel editor, where saving is your choice; opening the panel editor writes it then. Viewers see exactly the same map as before, because the panel still draws the migrated copy. On Grafana 12 and 13, which never showed the prompt, nothing visible changes. An older map now keeps its saved format until someone opens its panel editor and saves the dashboard; it draws the same either way.

**Status and data reading**

* **A node whose status ends in `NaN` or `Infinity` reads as the link on it does** ([#632](https://github.com/allamiro/grafana-network-weathermap-ng/issues/632), [PR #655](https://github.com/allamiro/grafana-network-weathermap-ng/pull/655)). A node whose status series ended in `NaN` or `+Infinity` read up, even when its last real sample was 0, while a link bound to the same series read down. So a broken status query, such as a PromQL division by zero, turned a down node green. Node status compared that last sample with 1 without checking that it was a number. A node now skips `NaN`, `+Infinity` and `-Infinity` samples, as a link does, and reads the last real number before them:
  * `0, NaN` and `0, Infinity` read down (they read up);
  * `1, -Infinity` reads up (it read down);
  * a series of only `NaN` reads down (it read up), as an all-empty series does;
  * a node with Status Value Mappings is named after the number it read: `1, NaN` is "status 1", not "status NaN".

  Text, blank and boolean samples read as in 1.7.3, apart from the status words below. None of the 94 saved maps in the upgrade corpus draws differently. Under **Missing Data Shows As** Unknown or Lowest threshold, a series of only `NaN` or `±Infinity` has no reading.

* **Status words in a text status series read as up or down, for nodes and links alike** ([#669](https://github.com/allamiro/grafana-network-weathermap-ng/issues/669), [PR #681](https://github.com/allamiro/grafana-network-weathermap-ng/pull/681)). A node whose status query returned text always read up, whatever the text said: `down` read up, the same as `up` or `OK`. A link bound to the same series read DOWN, `up` included, and a node with Status Value Mappings got no colour. SQL in Table format with a text status column, InfluxDB string fields, untyped Infinity JSON or CSV columns, Zabbix Text mode and Elasticsearch keyword fields all return such text. Node status compared the text with 1, and link status counted every text as no reading. Nodes and links now share one rule, trimmed and in any case:
  * `up`, `ok`, `online`, `true` and `yes` read 1 (up);
  * `down`, `offline`, `false`, `no`, `fail`, `failed`, `failure`, `error` and `critical` read 0 (down);
  * only whole words count: `upstream`, `okay`, `not ok`, `down!` and `errors` are other text, which reads as in 1.7.3.

  Deliberate changes, only on maps that bind a status to one of these words: a node on a down word reads DOWN (it read up); a link status on an up word reads up (it read DOWN); a node with mappings takes the mapping for 1 or 0 and is named "status 1" or "status 0"; and a node on an up word stays up while the timeline is scrubbed or with a Value Display Mode override (it read down there). Any other binding to such a series, such as a link side or a tooltip metric, now reads 1 or 0 where it read `0 b/s` or `n/a`. The node and link guides list the words.

* **A link status query with a template variable no longer always reads DOWN** ([#612](https://github.com/allamiro/grafana-network-weathermap-ng/issues/612), [PR #640](https://github.com/allamiro/grafana-network-weathermap-ng/pull/640)). With `$dev` set to `core` and a series `core status` reporting 1, a node with the status query `$dev status` read "Core, up", while a link with the same status query read DOWN, on every Grafana version. The link resolved the variable for drawing but looked its status up by the unresolved name `$dev status`, which matches no series. It now reads the resolved name, as its side queries and node status already did. That includes a link status with its own Value Display Mode, and each panel of a repeated row. A link status query whose variable resolves to nothing now counts as no status query, as it already did for nodes, instead of reading DOWN. Link status queries without a variable read as before.
* **Tooltip metrics, port labels, direction labels, units and legend titles resolve template variables** ([#565](https://github.com/allamiro/grafana-network-weathermap-ng/issues/565), [PR #604](https://github.com/allamiro/grafana-network-weathermap-ng/pull/604)). A node tooltip metric labelled `Latency of $edge` and bound to `LAT $edge` showed "Latency of $edge: n/a", although the series `LAT EDGE-1` existed and the node label on the same map resolved `$edge`. A port label drew `to-$edge`, and a direction label read `Towards $edge` in the tooltip. Only node labels, queries, status queries, drill-down links and bandwidth queries went through Grafana's variable substitution. Now these resolve too: node and link tooltip metrics (label, queries and units), port labels, direction labels, link units, the legend title and the status legend labels. A repeated panel can use its repeat variable in all of them. A field without a variable is shown as saved, so maps without variables render exactly as before. The FAQ and the use-case guide list every field that resolves variables.
* **Map labels and drill-down links follow a variable change on Grafana 12.4** ([#566](https://github.com/allamiro/grafana-network-weathermap-ng/issues/566), [PR #605](https://github.com/allamiro/grafana-network-weathermap-ng/pull/605)). On Grafana 12.4, changing a variable that the map used but no query used left the map on the old value. A node labelled `CORE-A ($env)` still read "CORE-A (prod)" after `env` was switched to `lab`, and its drill-down still opened with `var-env=prod`, until a refresh or a time range change. The panel rebuilt its nodes and links only when its options or data changed, and 12.4 redraws the panel with neither changing. The panel now resolves the map's templated text again whenever Grafana redraws it, and rebuilds the nodes and links when the result changes. Hover, drag and pan don't trigger it, and a map without variables does no extra work. Grafana 11.0 and 13.x, which already updated, behave as before. Nothing saved changes.
* **A node tooltip metric bound to a one-column frame shows its value, also while the timeline is scrubbed** ([#626](https://github.com/allamiro/grafana-network-weathermap-ng/issues/626), [#665](https://github.com/allamiro/grafana-network-weathermap-ng/issues/665), [PR #647](https://github.com/allamiro/grafana-network-weathermap-ng/pull/647)). A tooltip metric bound to a frame with one numeric field and no time column showed `n/a`, though the node editor offered that frame and the node's status read it. A Reduce transformation ("Reduce fields"), a Table-format SQL query returning one value column and an Infinity table with one numeric column all give such a frame. Tooltip metrics skipped every frame with fewer than two fields; now they skip only frames with no value, a query that matched nothing or a time column alone. A link side bound by hand to such a frame reads it too; the link pickers still don't offer these frames. While the timeline was scrubbed, node status read such a frame's values as their own timestamps, so `1e12, 3e12` read `1e12` where it reads `3e12` live. A frame like this has no time axis, so it now reads as it does live at every moment, and a tooltip metric keeps its own Value Display Mode.
* **Tables without a time column read the right value while the timeline is scrubbed** ([#676](https://github.com/allamiro/grafana-network-weathermap-ng/issues/676), [#707](https://github.com/allamiro/grafana-network-weathermap-ng/issues/707), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Two kinds of table read right live but wrong once the timeline slider moved:
  * **No time column at all**, such as a label and a value column (a Table-format SQL `SELECT host, up`, or an Infinity table with one text and one number column): it had no reading at any moment, so a node bound to it went DOWN, a node tooltip metric read `n/a` and a link side read 0. It now reads its live value at every moment, its Value Display Mode included.
  * **A number column first**, such as `SELECT ifIndex, up` or an SNMP table indexed by `ifIndex`: the panel took `ifIndex` for the time axis. Every series in the table read its last row at every moment, whatever its Value Display Mode said, so a node whose status reads Min of `5, 0, 7` was DOWN live and up scrubbed. The link tooltip graph plotted the table against `ifIndex`, a few milliseconds into 1970. A first number column now counts as time only when it reads as epoch milliseconds: two or more whole numbers in that range, oldest or newest first, the same rule the query pickers use.

  A time column sorted newest first (`ORDER BY time DESC`, or an API that lists its latest sample first) read its newest sample at almost every scrubbed time, and a signed link value read `n/a`. It is now read in time order. Deliberate change: a table with a single epoch-millisecond row has no time axis, so it reads its value at every moment, and its link tooltip draws no graph where it drew one point. The time axis is worked out once per frame and data update, not on every read, so dragging the slider over a large table doesn't stutter. Tables with a time-typed column, and epoch-millisecond tables of two or more rows, scrub by time as before.

* **The no-data notice appears when the map's series have no data** ([#569](https://github.com/allamiro/grafana-network-weathermap-ng/issues/569), [PR #602](https://github.com/allamiro/grafana-network-weathermap-ng/pull/602)). With Prometheus, a query that matched nothing (such as `wm_nonexistent_metric`, or a time range before the exporter started) showed every node DOWN and every link `n/a` with no explanation, on Grafana 11.0, 12.4 and 13.4. The notice appeared only when the panel received no frames at all, and Prometheus returns one empty frame per query. It now appears whenever none of the series the map is bound to has a reading. That covers link sides, bandwidth queries, link and node status and tooltip metrics, with template variables resolved. A reading is a finite number, a numeric string, a boolean or a status word such as `up` or `down`: `0` counts, and null, `NaN`, `±Infinity` and other text such as `n/a` don't. The notice is shorter, so it fits on one line on a wide panel: "No data returned by the panel’s queries.", or "Data returned, but none for this map’s series." when the queries returned data but none of it for the map. What to check for each is in a new FAQ entry. One empty query on an otherwise healthy map raises nothing, and a map with no query bindings, a loading panel and query errors behave as before. How missing data is drawn doesn't change here: that is **Missing Data Shows As** above.
* **No more "No value field found" console warnings for queries that return nothing** ([#570](https://github.com/allamiro/grafana-network-weathermap-ng/issues/570), [#622](https://github.com/allamiro/grafana-network-weathermap-ng/issues/622), [PR #599](https://github.com/allamiro/grafana-network-weathermap-ng/pull/599), [PR #639](https://github.com/allamiro/grafana-network-weathermap-ng/pull/639)). Prometheus answers a query that matches nothing (a variable that filters it down to nothing, a time range before the data starts, a metric not scraped yet) with an empty frame. Hovering a link on a map with such a query logged `Network Weathermap: Error while attempting to access query data. Error: No value field found in frame "undefined"` on every redraw of the tooltip. With the node editor open, every click or keystroke logged it again for each empty query. The link tooltip graph and the node editor now skip frames with no series, as the rest of the panel already did. A frame that fails to read for another reason is reported once per query, and the warning names it: `Network Weathermap: Error while attempting to access query data (query B).` The map, the tooltip graph and the series the editors offer are unchanged.

**Tooltips**

* **A link tooltip orders and names the two ends the same way in every row, in its header and in the editor** ([#571](https://github.com/allamiro/grafana-network-weathermap-ng/issues/571), [#596](https://github.com/allamiro/grafana-network-weathermap-ng/issues/596), [#627](https://github.com/allamiro/grafana-network-weathermap-ng/issues/627), [#697](https://github.com/allamiro/grafana-network-weathermap-ng/issues/697), [PR #591](https://github.com/allamiro/grafana-network-weathermap-ng/pull/591), [PR #638](https://github.com/allamiro/grafana-network-weathermap-ng/pull/638), [PR #689](https://github.com/allamiro/grafana-network-weathermap-ng/pull/689), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)):
  * **Order:** the Usage, Bandwidth and Throughput rows listed the side that wasn't hovered first, while the extra metric rows listed A then Z and the graph legend Z then A. On the wireless demo, hovering the TOWER-1 half of TOWER-1 → SITE-B gave Usage "at TOWER-1, at SITE-B" but the metric rows "at SITE-B, at TOWER-1". Every row and the graph legend now list the A side, then the Z side, whichever half is hovered.
  * **Names:** on a link without direction labels, "Inbound" and "Outbound" meant different sides in different rows. Usage called the hovered side "Outbound", the metric rows called the A side "Inbound", and the legend called the A side "Outbound". Each side is now named after the end node it was measured at, in every row and in the legend: "Usage - at CORE-A: 1.2 Gb/s, at CORE-B: 3.4 Gb/s".
  * **Header through a VIA:** on a link through VIA nodes, the header named the hovered segment's own ends, so one side was the hidden VIA: "EDGE-2 →" on the device-health demo, whose VIA has no label, or "EDGE-2 → C0" for a VIA added on the canvas. It now names the chain's real ends, the ones its rows read.
  * **In the editor:** the editor still said Inbound and Outbound. An empty A Direction Label showed "e.g. Outbound", the help on a tooltip metric's A Side Query said it shows as "Inbound", and "Outbound Graph Color" coloured the A side's line. The editor now uses the tooltip's own names: an empty Direction Label shows the name the tooltip will use ("at Node A") as its placeholder, the metric help gives that name (on a VIA chain, the chain's end), and the graph colour pickers are **A Side Graph Color** and **Z Side Graph Color**, A first. The option keys are unchanged, so saved colours stay.
  * **What changes on saved maps:** links without direction labels no longer say "Inbound" or "Outbound" in their tooltips. A side with a direction label keeps it, so a link with one label reads "To WAN: …, at CORE-B: …". A link through VIA nodes names its real end nodes, where its readings come from. A node without a label reads "A side" or "Z side". Links with both direction labels keep their wording; on the A half only the row order changes. Each value stays under its own end. The plugin names a side after the node on that side; it can't tell which device a counter came from. The links guide describes how each side is named.
* **Hover tooltips stay inside the panel, at their full width** ([#572](https://github.com/allamiro/grafana-network-weathermap-ng/issues/572), [#631](https://github.com/allamiro/grafana-network-weathermap-ng/issues/631), [#706](https://github.com/allamiro/grafana-network-weathermap-ng/issues/706), [PR #593](https://github.com/allamiro/grafana-network-weathermap-ng/pull/593), [PR #653](https://github.com/allamiro/grafana-network-weathermap-ng/pull/653), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)):
  * **Cut off at the top:** a tall link tooltip, one with the graph and extra rows, could open upwards past the panel's top edge and lose its header, the row naming the link. On the wireless demo, hovering TOWER-1 → SITE-B about a quarter of the way down the panel cut it off. Tooltips were placed by a fixed rule (flip left in the right third, flip up below 120 px) that never measured them. Link and node tooltips are now measured once drawn. Only if one would cross an edge is it moved, and only as far as needed: to the other side of the cursor if it fits there, otherwise against the edge, keeping the header in view.
  * **Squeezed near the right edge:** a tooltip opened near the panel's right edge wrapped into a column about 70 px wide, one or two words per line, and its graph didn't fit. With the WAN demo panel 420 px wide, the EDGE-2 → SITE-NYC tooltip was 75 × 303 px. Its width was limited to the room between the cursor and the panel edge, even when it opened to the left. A tooltip is now as wide as its content, up to the panel's width.
  * **Unchanged:** a tooltip that already fits opens exactly where it did, at the same size, and measuring a tooltip doesn't render the panel a second time on every mouse move.
* **The tooltip graph draws its lines when the In or Out colour is a colour name** ([#683](https://github.com/allamiro/grafana-network-weathermap-ng/issues/683), [PR #684](https://github.com/allamiro/grafana-network-weathermap-ng/pull/684)). A saved In or Out colour such as `orange`, `white` or `transparent` left the link tooltip's graph empty: the axes and key showed, but no lines, and the console logged `Unsupported 'orange' color` on every redraw. Grafana's colour helpers throw on colour names, and the graph handed them the colour as saved. The editor's colour picker saves hex, so this needs hand-edited or provisioned JSON. A colour Grafana reads is still drawn exactly as saved; any other is handed over as the browser reads it, with the same reader the background colours use, and a value that isn't a colour draws in the default colour. The key under the graph shows the same colours.
* **The tooltip graph keeps its last time label whole** ([#698](https://github.com/allamiro/grafana-network-weathermap-ng/issues/698), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). The link tooltip's graph cut its last time label in half when the range ended on a tick: "20:0" for a range ending at 20:00, or "01/01 00:" for a two-day range ending at midnight. uPlot centres a label on its tick, and Grafana leaves only 8 px on the graph's right side, which has no axis. The right padding now fits the last label's overhang, and never drops below Grafana's. This was so in 1.7.3 too.

**Links and animation**

* **Clicking a link's value label opens its drill-down** ([#567](https://github.com/allamiro/grafana-network-weathermap-ng/issues/567), [PR #594](https://github.com/allamiro/grafana-network-weathermap-ng/pull/594)). Hovering a link's value label (the pill with the reading, such as `4.9 Gb/s`) showed a tooltip ending "Click to see more.", but clicking the label did nothing and the cursor didn't change. Only the thin line around the label opened the drill-down. Each value label now opens its own side's dashboard link in a new tab, exactly as a click on that side of the line does, and shows a pointer cursor while that side has a link. On a link through a VIA, each label opens the link of the segment under it. In edit mode a click on a label still does nothing; double-click still adds a VIA and right-click a waypoint. Keyboard access is unchanged.
* **A DOWN link no longer shows flowing traffic** ([#613](https://github.com/allamiro/grafana-network-weathermap-ng/issues/613), [PR #645](https://github.com/allamiro/grafana-network-weathermap-ng/pull/645)). With **Flow Animation** on and Blink off, a DOWN link kept the moving traffic dash, so an outage looked like flowing traffic. The flow checked reduced motion and the Flow Animation setting, but not whether the link was down, and its moving dash replaced the down dash. A DOWN link now shows the static down dash, as the links guide says ("While down, status rendering overrides gradient/flow-animation"). A DOWN link that blinks still blinks, up links keep their flow, and reduced motion still stops both.
* **Traffic dots no longer run over value and port labels** ([#617](https://github.com/allamiro/grafana-network-weathermap-ng/issues/617), [PR #646](https://github.com/allamiro/grafana-network-weathermap-ng/pull/646)). On animated maps the moving traffic dots, and the ✕ badges of down links, were drawn on top of the value labels and port labels, so the digits flickered under them. The animation layer is now drawn right after the link lines and before the labels. It is still over the lines and under the nodes. Only the drawing order changes: nothing moves, and no colour or text changes.
* **Down links keep their ✕ badges, and the animation legend stays, when animation pauses** ([#671](https://github.com/allamiro/grafana-network-weathermap-ng/issues/671), [PR #672](https://github.com/allamiro/grafana-network-weathermap-ng/pull/672)). On a map with traffic animation on, a down link lost its ✕ badges, and the legend that explains ✕ disappeared, whenever its animation paused:
  * for every viewer whose system asks for reduced motion;
  * while the timeline was scrubbed back from live;
  * for down links past the **Max Animated Links** cap.

  The link still read DOWN and was dashed, but its down mark was gone. Those badges were drawn only by the animation, and the static badges skipped any link that could be animated. Now every down link that isn't being animated gets the static ✕ badges. In view mode the legend shows whenever traffic animation is turned on, even while paused; its "moving dots" row shows only while dots are drawn. Running animation, and edit mode, look exactly as before; edit mode still draws no static badges. The **Show Animation Legend** hint and the docs say when the legend shows.

* **Port and value labels on bent links clear their own node** ([#618](https://github.com/allamiro/grafana-network-weathermap-ng/issues/618), [#625](https://github.com/allamiro/grafana-network-weathermap-ng/issues/625), [PR #642](https://github.com/allamiro/grafana-network-weathermap-ng/pull/642), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). On a link with waypoints, a port label leaving its node upwards was drawn under the node's icon, and one leaving downwards under the node's box. On the internet exchange demo, the PNI labels at NW-BR1 and NW-BR2 sat under the nodes; on the polyline links demo, Hu0/0/9 touched CORE-B's router icon. A value label near its node could sit under the node's icon the same way, and with Label Collision on, the solver didn't keep it off the node either. Straight links already slid their labels along the line until they cleared their node; bent links never made that check. Now:
  * a port label slides along the straight piece of the path it is on, never round a bend. A label with no room on its piece stays where it was;
  * a value label moves along the drawn path, round a bend if it has to, only as far as it takes to clear its node, and never past the middle of the path, as on a straight link.

  Labels already clear don't move: across every demo with port labels, only labels touching or under their own node moved, by about 9 px, and the value labels on bent links in the demos are drawn where they were.

* **Each VIA segment keeps its own settings** ([#636](https://github.com/allamiro/grafana-network-weathermap-ng/issues/636), [#679](https://github.com/allamiro/grafana-network-weathermap-ng/issues/679), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)):
  * **Removing a VIA** kept the incoming segment and dropped every setting of the outgoing one. If the VIA → B segment had its own **Link Units** (or scale profile) and the A → VIA segment didn't, B's side changed after the merge: `-23.1 dBm` read `-23.1 b/s`. The merged link now keeps the incoming segment's settings and takes the outgoing segment's where the incoming one has none. It keeps the arrows, Single Direction and Arrow Meeting Point of the chain's last segment, the one that draws them.
  * **Adding a VIA** gave both segments one shared tooltip metrics list and one arrows object, so editing one segment's metric or arrow size edited the other's too, and saving wrote the edit into both. Each segment now gets its own copies.
* **A percentage with no reading reads `n/a`, not `n/a%`** ([#695](https://github.com/allamiro/grafana-network-weathermap-ng/issues/695), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). A link shown as a percentage read `n/a%`, a percent sign on no number, when its side had no reading or no bandwidth: in its label, its screen-reader name and Export SVG. Tooltips and value labels elsewhere already said `n/a`. Such labels now read `n/a`, under every **Missing Data Shows As** choice; 1.7.3 had kept `n/a%` on map labels. The editor's image upload messages also wrote 1024-based sizes as MB; they now say MiB, as Grafana's own `bytes` unit does (`5.29 MiB`, limit `4 MiB`).

**Layout and viewing**

* **Legends, the animation legend and the corner timestamp stay inside the panel and off each other** ([#544](https://github.com/allamiro/grafana-network-weathermap-ng/issues/544), [#620](https://github.com/allamiro/grafana-network-weathermap-ng/issues/620), [#677](https://github.com/allamiro/grafana-network-weathermap-ng/issues/677), [#711](https://github.com/allamiro/grafana-network-weathermap-ng/issues/711), [PR #611](https://github.com/allamiro/grafana-network-weathermap-ng/pull/611), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). On small panels, such as an edit preview or a half-width dashboard, the overlays laid over the map ran into each other and out of the panel. On the FTTx, BGP Neighbors and Animated Traffic demos at 600 px the animation legend ran under the corner timestamp. On FTTx at 1200 px a legend ran 38 px past the panel's right edge, the wireless backhaul demo's edit preview had its color scale over the timeline bar, and Rack Interactive's preview had the status legend over the color scale. A color scale saved near the bottom-right corner covered the timestamp, and with the Timeline Slider on, the animation legend covered the bar's time label. Each overlay was placed on its own, at a saved percentage or a fixed corner and a fixed pixel size, and nothing kept them apart. The panel now measures them after each render, before paint, and places them in one pass:
  * **Color scale and status legend:** a legend that fits where it was put stays exactly there. One that doesn't moves the least distance that puts it inside the panel, above the timeline bar and off the timestamp. The status legend then keeps clear of the color scale, or of a stack of scale profile blocks. The saved position is kept, so the legend goes back when the panel has room.
  * **Animation legend:** with the timeline bar showing, it sits above the bar. It moves only when it covers another overlay (the timestamp, a legend, the in-panel notice), the least distance clear of them, and never onto the notice.
  * **Timestamp:** it moves only as a last resort, when something with no room to move still covers its text.
  * **Scaled panels:** under a CSS `transform: scale()` or `zoom` on the panel or the page, as kiosk and TV setups use, every spot is worked out in the panel's own pixels.

  Overlays that already fit and clear each other render exactly as before, and where there is no free spot, nothing moves.

* **The timeline bar no longer hides the bottom of the map** ([#616](https://github.com/allamiro/grafana-network-weathermap-ng/issues/616), [#717](https://github.com/allamiro/grafana-network-weathermap-ng/issues/717), [PR #661](https://github.com/allamiro/grafana-network-weathermap-ng/pull/661), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). With the Timeline Slider on, the bottom 45 px or so of the map sat under the timeline bar, where nodes and links couldn't be seen, hovered or clicked. On the DWDM ring at 1728 px, ROADM-4 and ROADM-5 and their link vanished when the timeline was turned on. The map was sized to the whole panel, and the bar was laid over its bottom edge. The map is now drawn in the space above the bar, and dragging to pan still follows the pointer exactly. The bar's height is measured in the panel's own pixels, so under a scaled or zoomed panel the map meets the bar with no seam and no overlap. Without the timeline, the map fills the panel and renders exactly as before. The corner timestamp keeps its place just above the bar.
* **The corner timestamp and the color scale let the pointer through to the map** ([#657](https://github.com/allamiro/grafana-network-weathermap-ng/issues/657), [#710](https://github.com/allamiro/grafana-network-weathermap-ng/issues/710), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Both are laid over the map and took the pointer, so a node or link under them couldn't be hovered or clicked. In the Incident Replay demo's edit preview, SITE-NYC opened no tooltip where the timestamp covered it. A link running under the color scale opened none along that stretch, even where the scale's background is transparent. They are labels only, as the status and animation legends already were, so the pointer now goes through them. Nothing moves.
* **The corner timestamp uses Grafana's date format** ([#696](https://github.com/allamiro/grafana-network-weathermap-ng/issues/696), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). With **Show Timestamp** on (the default), the corner showed the end of the time range as `Wed Dec 31 2025 20:00:00 GMT-0500`, JavaScript's own date form, while the time picker and the timeline label beside it read `2025-12-31 20:00:00`. It ignored the date format set in Grafana, and its length crowded the corner on narrow panels. It now uses Grafana's date format (by default `YYYY-MM-DD HH:mm:ss`) in the dashboard's time zone, on every map that shows it.
* **A long in-panel notice no longer covers the color scale's title on a narrow panel** ([#668](https://github.com/allamiro/grafana-network-weathermap-ng/issues/668), [PR #674](https://github.com/allamiro/grafana-network-weathermap-ng/pull/674)). On a 420 px panel, the query error for an unreachable Prometheus covered the end of the scale title "Utilization", and the narrower the panel, the more it covered: half the title at 360 px. The notice (a query error, a background image error, the newer-version notice or the no-data notice) is centred at the top of the map, and nothing kept it off the scale, which sits at the top left by default. When the two meet, the notice now moves beside the title, starting 8 px past it (or ending 8 px before a title on the right), and keeps its width or widens into the room, up to 8 px from the panel's far edge. Only a notice wider than that room is narrowed, never below 160 px, with a long word such as a URL broken to fit. The move is undone, leaving the notice where it was, if it would cover a scale label it didn't cover or make the notice more than about a line taller. Under a scaled or zoomed panel it keeps the same gap. Moved aside, the notice can cover a node at the top right instead, as the wider notice already does on wide panels. Where the notice already clears the title, as on any wide panel, nothing changes.
* **The timeline says "Latest in range" for a time range that has ended** ([#619](https://github.com/allamiro/grafana-network-weathermap-ng/issues/619), [PR #641](https://github.com/allamiro/grafana-network-weathermap-ng/pull/641)). With a time range that ended in the past, such as an absolute range ending an hour ago or `now-2h` to `now-1h`, the timeline bar read "Live (latest)" and its button "Live", although nothing on the map was live. The text was the same for every range. When the range ended before the data was requested, the label now reads "Latest in range" and the button "Latest". Ranges ending at `now`, `now/d` or later still read "Live (latest)", and a scrubbed timeline still shows the selected time. The panel options and interactions guides describe the new text.
* **The timeline bar no longer shows the slider's step number** ([#705](https://github.com/allamiro/grafana-network-weathermap-ng/issues/705), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Between the track and **Live**, the bar showed Grafana's number box with the slider's internal step, 0 to 500 ("499" one step back from live), clipped to "49" on a narrow panel. The time label at the start of the bar already says where the handle is, so the box is hidden. The handle keeps its arrow keys, and Live and Latest are unchanged.
* **Touch pans and pinch-zooms the map when View Mode Zoom & Pan is on** ([#573](https://github.com/allamiro/grafana-network-weathermap-ng/issues/573), [PR #652](https://github.com/allamiro/grafana-network-weathermap-ng/pull/652)). On a phone or tablet, a one-finger drag on the map scrolled the dashboard, a pinch zoomed the whole page, and a double tap did nothing, even with **View Mode Zoom & Pan** on. In Safari on a Mac, a trackpad pinch over the map zoomed the page. The map's pan and zoom listened only to mouse and wheel input. With the option on, in view mode:
  * one finger pans the map;
  * two fingers pinch-zoom around the point between them;
  * a double tap goes back to the saved view, like a double-click;
  * a Safari trackpad pinch zooms the map, not the page;
  * a tap still opens a link or node tooltip, and a pan or pinch closes a tooltip a tap opened.

  The map stays under the fingers, also under a scaled or zoomed panel. As with the mouse, the view stays with the viewer and is never written to the dashboard. With the option on, a drag that starts on the map no longer scrolls the page. With the option off, or in edit mode, touch scrolls and zooms the page exactly as before. Saved maps render the same.

* **Under a scaled or zoomed panel, drags and tooltips follow the pointer** ([#718](https://github.com/allamiro/grafana-network-weathermap-ng/issues/718), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). This bug is in 1.7.3 and earlier releases. Under an ancestor that scales the panel (a CSS `transform: scale()` or `zoom` on the panel or the page, as kiosk and TV setups use), what should follow the pointer didn't keep up with it. A mouse drag-pan moved the map 0.8 times as far as the pointer at scale 0.8, and 1.1 times as far at zoom 1.1. A node or waypoint dragged in the editor fell behind the pointer, or ran ahead of it, by the same factor. Link and node tooltips opened well left of the pointer, by more the further right it was: 124 px left of it at scale 0.8, instead of 14 px to its right. The pointer reports where it is and how far it moved in screen pixels, and the panel used those as its own CSS pixels, which under a scaled ancestor they aren't. They are now converted with the panel's scale on screen first. Unscaled panels behave exactly as before.

**Editor**

* **After removing a node, dragging a selection moves and saves the right nodes** ([#576](https://github.com/allamiro/grafana-network-weathermap-ng/issues/576), [PR #600](https://github.com/allamiro/grafana-network-weathermap-ng/pull/600)). In edit mode, with Node C Ctrl/Cmd-clicked into the selection, removing Node A in the node editor moved the selection highlight to Node D. Dragging Node B then moved C on screen, but C snapped back because its new position wasn't saved, and D's saved position was rewritten instead (snapped to the grid if the grid was on). The selection matched nodes by their place in the node list, which shifts when an earlier node is removed; the bug showed once 1.7.3 stopped node removal from crashing. The selection now follows the nodes themselves: the highlight, grid snapping, link ends while dragging and the positions saved on drop. A removed node leaves the selection, and isn't selected again if an undo or a reload brings it back.
* **A renamed node's new label shows in the link editor and the saved links** ([#714](https://github.com/allamiro/grafana-network-weathermap-ng/issues/714), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). This bug is in every release since 1.5.14. After a node was renamed, the link picker, the link's **A Side** and **Z Side** selects and the **Delete Link** dialog still used its old label, and so did the saved map's copy of the node in each of its links (`links[].nodes[]`). The map and its tooltips showed the new name. Each link keeps a copy of its end nodes, and since 1.5.14 a node edit left those copies behind. The panel and the editor now read each link end as the map's node with that id, and the node editor refreshes the copies on every edit. Upgrading changes nothing on screen, and opening a map writes nothing. The first edit after upgrading writes the refreshed copies into the saved JSON, so for dashboards kept in git that first diff is bigger than the edit.
* **Adding a VIA or a waypoint starts from where the link is drawn** ([#713](https://github.com/allamiro/grafana-network-weathermap-ng/issues/713), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Adding a VIA read the positions saved in the link's own copies of its end nodes, not where the panel draws the nodes:
  * after a node was dragged, a VIA added by double-clicking one of its links went in at the midpoint of where the link's ends had been, so the link bent away from where it was drawn. This bug is in 1.7.3 and earlier releases;
  * on a link from a node saved with no position, which the panel draws at 0, 0, a double-click threw an error and added nothing, and **Add Waypoint** silently did nothing.

  Both now place the VIA or waypoint midway between the ends as drawn. Saved node positions are not changed.

* **Right-click Add Waypoint puts the waypoint under the pointer after a pan or zoom** ([#719](https://github.com/allamiro/grafana-network-weathermap-ng/issues/719), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). This bug is in 1.7.3 and earlier releases, since right-click waypoints were added. In the panel editor, once the map was panned or zoomed (a saved Offset or Zoom Scale, a Shift, Ctrl or ⌘ drag, or the mouse wheel), a right-clicked waypoint landed as far from the click as the map had moved: 106 to 180 px away after a 120 × 70 px pan or two wheel steps, so the link bent through a point nobody clicked. In Firefox under a CSS `zoom` it was off even before any pan: 27 px at zoom 1.1. The click was mapped through the svg's screen matrix, which leaves out the shift that centres and pans the map, and which Firefox works out without an ancestor's CSS zoom. The click is now mapped from where the map is on screen. In Chromium, Firefox and WebKit, scaled or not, the waypoint lands within a pixel of the click.
* **The node editor's Status and tooltip-metric pickers list every series of a wide frame** ([#614](https://github.com/allamiro/grafana-network-weathermap-ng/issues/614), [PR #633](https://github.com/allamiro/grafana-network-weathermap-ng/pull/633)). On a frame that holds several series, one per value field, the node Status and tooltip-metric dropdowns offered only the frame's first series. A node already bound to a later series showed the empty "Select query" placeholder although the map read its binding, and on a table frame whose first numeric column is the time, the only option was the time column. Infinity and InfluxDB 3 in Time series format, Zabbix with data alignment, SQL in Table format and joins all return such frames. The node pickers now list every series, with the same names as the link pickers, and a bound node shows its binding. They still offer a single-field frame with no time column, such as a Reduce transformation's output, because node status reads it; the link pickers still leave those out. Saved maps are unchanged: only the editor's lists change.
* **Query pickers no longer offer a plain-number time column as a series** ([#670](https://github.com/allamiro/grafana-network-weathermap-ng/issues/670), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). A table whose time column is a plain number of epoch milliseconds (Infinity's JSONata and UQL parsers, SQL returning epoch-ms integers) had that column, `Time`, offered in every query picker next to the real series. Picking it made a link read the timestamp as its value, about 1.7e12 b/s. The panel already read that column as the frame's time axis. The pickers now leave it out by the same rule the timeline uses to find the time axis. It stays listed when it is the frame's only series or already bound, and a saved binding to it reads as before.
* **Export SVG writes the map as a viewer sees it** ([#700](https://github.com/allamiro/grafana-network-weathermap-ng/issues/700), [#709](https://github.com/allamiro/grafana-network-weathermap-ng/issues/709), [#712](https://github.com/allamiro/grafana-network-weathermap-ng/issues/712), [#715](https://github.com/allamiro/grafana-network-weathermap-ng/issues/715), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Export SVG copies the editor's drawing, the only mode it runs in, so the file held the editor's own aids and missed something viewers see:
  * the waypoint drag handles on every bent link, and the grid guides when they were on;
  * a box and a name (`C0`, `C1`, …) on every VIA node, and a selected node's border in its font colour;
  * `cursor="move"` on every node, so the nodes looked draggable when the file was opened in a browser, and the panel's test ids;
  * but not a down link's ✕ badges, which the editor leaves out so labels and nodes stay easy to grab.

  The exported file now leaves out what is drawn only for editing, gives each node box the border a viewer sees, and keeps the down link's ✕ badges. The live editor looks and works as before.

* **The Export options hold only their two buttons, with Export SVG as the main one** ([#648](https://github.com/allamiro/grafana-network-weathermap-ng/issues/648), [#703](https://github.com/allamiro/grafana-network-weathermap-ng/issues/703), [PR #649](https://github.com/allamiro/grafana-network-weathermap-ng/pull/649), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). The panel editor's **Export Weathermap** options always held a hidden `<a>` without an `href`, filled in only for the instant of an export. Nobody could click it, but accessibility audits and assistive-technology tree walkers reported it. Export JSON and Export SVG now download through a link created for the click and never added to the page. The two buttons were also both filled primary buttons, so neither read as the main action; Export JSON is now a secondary button. Both exports download the same files as before, checked in Chromium, Firefox and WebKit.
* **Upload Image is a Grafana button** ([#704](https://github.com/allamiro/grafana-network-weathermap-ng/issues/704), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Panel Options → Background → **Upload Image** was the browser's raw file input: in Grafana 12.4 a 301 × 4 px strip with no visible button, and elsewhere each browser's own "Choose File / No file chosen" among Grafana's controls. It is now Grafana's file picker, a **Choose image** button that Tab reaches. Uploading, the size limits and the notes are unchanged.

**Accessibility**

* **Reduced motion always wins** ([#694](https://github.com/allamiro/grafana-network-weathermap-ng/issues/694), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). With **Respect Reduced Motion** switched off, a map kept its traffic dots, flowing links and blinking down links moving for every viewer, including those whose system asks for reduced motion, and nothing let them stop it. The viewer's setting now always applies: no dots move and no link blinks or flows. The switch is gone from the editor. A map saved with it off keeps the setting, which is no longer read, so it loads and saves unchanged and stops moving only for viewers who asked for reduced motion. Nothing changes for anyone else.
* **Screen readers can tell the editor's sliders and the timeline apart** ([#635](https://github.com/allamiro/grafana-network-weathermap-ng/issues/635), [PR #637](https://github.com/allamiro/grafana-network-weathermap-ng/pull/637)). On Grafana 12.4 and later, a screen reader read all 34 slider handles in the editor, and the Timeline Slider's handle, as "Use arrow keys to change the value". On Grafana 11.x and 12.0 the handles had no name at all. Grafana's slider names its handle only when it's given a name, and the panel passed none. Each handle is now named after its field, such as "Scale Height". The node editor's two padding pairs name their section ("Icon Padding Horizontal", "Node Padding Horizontal"), and the timeline handle is "Timeline". Every name contains the visible label. The number box beside each slider is still unlabelled; that is left for a later change. Nothing changes on screen.
* **The timeline handle says the time** ([#716](https://github.com/allamiro/grafana-network-weathermap-ng/issues/716), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). The Timeline Slider runs on a 0 to 500 step, so a screen reader on its handle heard "499" one step back from live, not a time. The handle now says what the time label beside the track says: "Live (latest)", or the scrubbed time, such as "2026-03-01 11:59:52".
* **Unit pickers are named after their fields on Grafana 11 and 12** ([#691](https://github.com/allamiro/grafana-network-weathermap-ng/issues/691), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). On Grafana 11.x and 12.x, screen readers announced every unit picker in the editor as "Choose", its placeholder: Scale Unit, Default Link Units, Link Units and the link and node metric units. Up to 12.x, Grafana's unit picker passes no id or name to its input, so the label beside it doesn't reach it. Each picker now carries its field's name, also on the search box that replaces it while you type. On 13.x they were already named.
* **A mapped status, the tooltip graph's Out line and a selected node no longer rely on colour alone** ([#685](https://github.com/allamiro/grafana-network-weathermap-ng/issues/685), [PR #687](https://github.com/allamiro/grafana-network-weathermap-ng/pull/687)):
  * **Mapped status:** with Status Value Mappings, a node's status (such as "Degraded") showed only as the node's colour, and a node without tooltip metrics had no tooltip. Its tooltip now says the status in words: the Status Legend's label for that colour, or else the status value. A node with no tooltip metrics gets a tooltip for it, on hover and on keyboard focus.
  * **Tooltip graph:** In and Out differed only by line colour. Out's line is now dashed, and so is its key.
  * **Selected node:** in edit mode a selected node differed only by its border colour, and not at all when the border already was the font colour. It now also gets a dashed ring, in black or white, whichever reads on the map background. Export SVG leaves the ring out.
* **A scale value's delete control is a named button** ([#688](https://github.com/allamiro/grafana-network-weathermap-ng/issues/688), [PR #690](https://github.com/allamiro/grafana-network-weathermap-ng/pull/690)). In **Color Scale**, each value's delete control was a bare trash icon: Tab skipped it, a screen reader didn't list it, and it had no focus style, so keyboard and screen-reader users couldn't delete a scale value. It is now a real button with Grafana's focus ring, named after its value: "Delete scale value 50%", "Delete scale value 50" in Absolute Value mode, or "Delete scale value" while the box is blank. Scale profiles' values get the same button. Nothing changes in what is saved.
* **Waypoint handles are announced as handles** ([#699](https://github.com/allamiro/grafana-network-weathermap-ng/issues/699), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). In edit mode a focused waypoint handle was announced as a button, which promises that Enter or Space does something; neither did. It is now announced as a "waypoint handle", and its name still says the arrow keys move it and Delete removes it. Keyboard, drag and right-click work as before.

### Tests

* **Saved maps from every release are checked on every change** ([#559](https://github.com/allamiro/grafana-network-weathermap-ng/issues/559), [PR #601](https://github.com/allamiro/grafana-network-weathermap-ng/pull/601)). A new upgrade test loads 94 saved maps: the demo dashboards and fixtures of every release from v1.0.0 to v1.7.2, the original knightss27 plugin's maps, panel JSON from closed issues, and hand-made edge cases (schema v0 to v14, future versions, missing settings, old scale formats, nulls, templated queries, VIA chains, background images and a 400-node map, among others). For each map, the real panel must draw it in both themes, with and without data, open it in the editor, export it unchanged, settle any write-back it makes and leave the saved options alone, and what it draws must match a baseline recorded on the 1.8.0 code. `npm run test:corpus` runs it, as its own step of CI's Test job, and `npm run upgrade-corpus:record -- <ref>` records the baseline. An E2E spec also loads six of the maps in a real Grafana. Against a v1.7.3 baseline, every difference 1.8.0 makes was traced to its PR by recording the corpus at each commit. All nine maps the corpus found broken on v1.7.3 now load: they are the crashes and migration problems fixed under **Saved maps and upgrades** above ([#574](https://github.com/allamiro/grafana-network-weathermap-ng/issues/574), [#580](https://github.com/allamiro/grafana-network-weathermap-ng/issues/580), [#581](https://github.com/allamiro/grafana-network-weathermap-ng/issues/581), [#582](https://github.com/allamiro/grafana-network-weathermap-ng/issues/582), [#584](https://github.com/allamiro/grafana-network-weathermap-ng/issues/584), [#589](https://github.com/allamiro/grafana-network-weathermap-ng/issues/589)). The test maps are not shipped in the plugin zip ([#675](https://github.com/allamiro/grafana-network-weathermap-ng/issues/675)).
* **Test runs show every file's warnings, and fail on React `act()` warnings** ([#577](https://github.com/allamiro/grafana-network-weathermap-ng/issues/577), [PR #595](https://github.com/allamiro/grafana-network-weathermap-ng/pull/595)). When more than one test file ran on a machine where an AI agent's environment variables were set, `npm run test:ci` printed no console output from passing files. Jest 30 then picks a reporter that prints only failing files, so 16 `act()` warnings went unseen. CI sets none of these variables and always printed everything. The tests now always use Jest's default reporter. A new guard fails any test that logs an `act()` warning or an unexpected `console.error`, and its allow-list is empty. The 16 warnings, all in tests, are fixed. The guard is also the regression test for the node editor's Dashboard Link warning fixed in 1.7.3 ([#586](https://github.com/allamiro/grafana-network-weathermap-ng/issues/586)).
* **The editor's "every control" tests no longer time out on a busy machine** ([#621](https://github.com/allamiro/grafana-network-weathermap-ng/issues/621), [PR #644](https://github.com/allamiro/grafana-network-weathermap-ng/pull/644)). Each of these tests drives 55 to 72 of a form's controls in one go, and under load it could pass its 30 s limit. Jest then started the next test, but the timed-out one kept running and broke it: the next test failed on an empty page. Each sweep now runs as four parts that each mount the form afresh. A sweep that is still running when its test ends is stopped and cleaned up before the next test starts. The controls checked and the expected results are unchanged.
* **The `safeCssNumber` backtracking test no longer fails on a busy machine** ([#628](https://github.com/allamiro/grafana-network-weathermap-ng/issues/628), [PR #678](https://github.com/allamiro/grafana-network-weathermap-ng/pull/678)). The test timed one call on a 50,000-digit string against 100 ms. The linear pattern takes about 0.2 ms, but a loaded machine can pause a test for longer than that (seen at 108 ms and 322 ms). A pattern that backtracks takes about 5 s on that input, so the test now takes the fastest of up to three tries against a 1 s limit. Both kinds of regression still fail it.
* **Tests read `#rgba` colours as a browser does** ([#623](https://github.com/allamiro/grafana-network-weathermap-ng/issues/623), [PR #651](https://github.com/allamiro/grafana-network-weathermap-ng/pull/651)). The test canvas misread the alpha of 4-digit hex colours: `#0008` came back with alpha 0.03 instead of 0.533, and `#000f` came back translucent instead of opaque. So a test expected white text on a `#fffc` tooltip background on the dark theme, where a browser gives dark text. The test setup now hands `#rgba` to the canvas mock in its 8-digit form. Nothing in the plugin changes.
* **The import check accepts Grafana's built-in data sources** ([#693](https://github.com/allamiro/grafana-network-weathermap-ng/issues/693), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). The test that checks every dashboard in `tools/` asks for its data source at import ([PR #643](https://github.com/allamiro/grafana-network-weathermap-ng/pull/643)) rejected Grafana's built-in data sources. That includes the "Annotations & Alerts" annotation that Grafana's "Export for sharing externally" writes into every dashboard, and panels on `-- Mixed --`, `-- Dashboard --` or the Grafana data source. Every Grafana has those, so import never asks for them. The check now accepts them, with their own types, and a data source named `constructor` no longer passes as an input.
* **Every data source's demo dashboards are checked against the live demo stack** ([PR #535](https://github.com/allamiro/grafana-network-weathermap-ng/pull/535), part of [#468](https://github.com/allamiro/grafana-network-weathermap-ng/issues/468)). A new **Data-source demos** workflow starts the whole `testing/` stack with the built plugin: Prometheus, InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite. It then opens 29 demo dashboards: the WAN demo and its six copies, the FTTx, optical levels and DWDM demos with six copies each, and the SFP DOM demo. Each one must draw its links and show at least one non-zero value. No link may read `n/a`, except the SFP DOM demo's DAC link, which has no optics. No query may fail and no panel notice may show. The check runs nightly, on demand, and on pull requests that touch the demo stack or the code that reads values. It isn't a required check. The demo stack's images and its Zabbix plugin are now pinned to exact versions.

### Documentation

* **The guides describe 1.8.0** ([PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). Several pages still described the 1.7 editor and panel, and some 1.8.0 changes had no docs. The getting-started, nodes, links, interactions, panel options, data sources, use cases, BGP and animation pages, the FAQ, the migration guide and the reference now cover the new-map defaults, how Add Node and Add Link place things, the delete confirmations, where the legends go and where they move when they don't fit, the map above the timeline bar, what the panel writes back and when, the saved maps it repairs on read, touch pan and pinch zoom, and the status words. The contributing guide covers the test console guard and keeping test files out of the plugin.
* **Older errors in the docs are fixed** ([#682](https://github.com/allamiro/grafana-network-weathermap-ng/issues/682), [#708](https://github.com/allamiro/grafana-network-weathermap-ng/issues/708), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). The interactions guide said only link values replay while the timeline is scrubbed and node status follows the latest value; node status and tooltip metrics replay too, as the nodes guide and the reference already said. The FAQ said a background image must be hosted at a URL, but **Upload Image** embeds one; only a node icon needs a URL. The index called a link's sides A and B (they are A and Z), the README's quick start named a Map Editor the panel doesn't have (it is **Edit Weathermap**), the Incident Replay capture was described as all healthy though it shows an outage, and the reference misspelt "Bandwidth Query".
* **The demo dashboards work as public dashboards** ([#578](https://github.com/allamiro/grafana-network-weathermap-ng/issues/578), [PR #634](https://github.com/allamiro/grafana-network-weathermap-ng/pull/634)). Shared with **Share externally**, every Prometheus demo showed a query error, `n/a` on every link and every node DOWN, and the server logged `data source not found`. The demos named their data source (`"datasource": "Prometheus"`) and the provisioned Prometheus had no fixed uid. The normal dashboard page looks a name up in the browser, but a public dashboard runs its queries on the server, which finds data sources only by uid. Prometheus is now provisioned with the uid `prometheus-wm`, and every demo references its data source by type and uid; nothing else in the dashboards changes. A new FAQ entry explains that maps shared as public dashboards need their data sources referenced by uid, and how to find and set it. It also notes that public dashboards don't support template variables, so *BGP Session Detail*, which filters on `$node_name`, still shows no data when shared. The plugin itself is unchanged.
* **The BGP neighbor map example uses the data source picked at import** ([#629](https://github.com/allamiro/grafana-network-weathermap-ng/issues/629), [PR #643](https://github.com/allamiro/grafana-network-weathermap-ng/pull/643)). Imported into a Grafana with no data source named exactly `Prometheus`, `tools/bgp/bgp-neighbor-map.example.json` showed `Query error: Datasource Prometheus was not found` and every link read DOWN. With a different data source named `Prometheus`, it silently queried that one instead. The panel named its data source `Prometheus`, while its queries used the `${DS_PROMETHEUS}` import input, and import replaces only the input. The panel now uses `${DS_PROMETHEUS}` too, as the other two BGP dashboards in `tools/bgp/` already did. The import steps don't change.
* **The demo generators run from the repo root, as the testing README shows** ([#630](https://github.com/allamiro/grafana-network-weathermap-ng/issues/630), [PR #650](https://github.com/allamiro/grafana-network-weathermap-ng/pull/650)). Run as `testing/README.md` lists them, the port-label, drag, polyline and polyline-offset generators failed with `FileNotFoundError: … 'grafana/dashboards/wm-wan-utilization.json'` and wrote nothing. They opened their templates relative to the working directory, so they worked only from `testing/`. They now find the dashboards folder from their own location and run from anywhere; their output is unchanged. A new test runs every command in the README's regenerate block from the repo root, and fails if a command errors, a dashboard has no generator, or a regenerated dashboard differs from the committed one. The Test workflow now also runs for PRs that change only `testing/scripts/`.

### Chores

* **Each pull request's checks run once, and a newer push cancels the old runs** ([#660](https://github.com/allamiro/grafana-network-weathermap-ng/issues/660), [PR #673](https://github.com/allamiro/grafana-network-weathermap-ng/pull/673)). Every push to a pull request branch queued Test and the Grafana API checks twice, once for the push and once for the pull request. Nothing cancelled the runs for a commit that a newer push had replaced. The queue backed up to 251 runs, and the API checks of the 1.7.3 release PR ([PR #624](https://github.com/allamiro/grafana-network-weathermap-ng/pull/624)) waited over an hour. Test and the API checks now run on push only for `main`. A new push to a pull request cancels that pull request's older Test, API and E2E runs. Runs on `main` and scheduled or manual runs are never cancelled, a tag push runs only the release workflow, and the required check names are unchanged.
* **The Grafana API checks compare against fixed Grafana versions** ([#686](https://github.com/allamiro/grafana-network-weathermap-ng/issues/686), [PR #692](https://github.com/allamiro/grafana-network-weathermap-ng/pull/692)). The levitate step compared the plugin with npm's `latest` `@grafana/ui`, which is now 100.0.0. On an unchanged `main`, about one run in six reported all 12 `@grafana/ui` imports as removed and failed the blocking 13.1.0 leg, while the other runs passed. Each leg now compares against the same version it type-checks (11.0.0, 12.0.0 and 13.1.0), and the non-blocking "latest" job against the newest real 13.x, 13.4.0, pinned.
* **Test files can't reach the plugin archive** ([#675](https://github.com/allamiro/grafana-network-weathermap-ng/issues/675), [PR #680](https://github.com/allamiro/grafana-network-weathermap-ng/pull/680)). The build copied every JSON, SVG, PNG and HTML file under `src/` into the plugin, test fixtures included, and the dist check didn't look for them. Nothing like that was on `main` yet, but the saved-map fixtures and the upgrade corpus added in this release would have shipped in the zip. The build now leaves out test folders (`test/`, `tests/`, `__tests__/`, `__mocks__/`) and test files (`*.test.*`, `*.spec.*`, `*.jest.*`), and `scripts/verify-dist.js` fails the build, listing the files, if any reaches `dist/`. The plugin archive is unchanged.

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
