# Interactions & Editing

How to navigate and edit the map with mouse, trackpad, and keyboard — on **Linux, Windows, and macOS**.

---

## Moving things around the map

**Dragging nodes needs no setting — but it only works in the panel editor.** On a saved dashboard the map is deliberately inert, so a viewer can never nudge the topology by accident. There is no "enable dragging" option to look for; opening the editor *is* the switch.

1. Open the dashboard and **hover the panel**.
2. Press **`e`**, or open the panel menu (**⋮**) → **Edit**.

    ![The panel menu open, showing Edit and its keyboard shortcut e](../img/getting-started/edit-mode-panel-menu.png)

    *The panel menu lists **Edit** with its shortcut. This is the only "switch" there is — there is no drag setting in Panel Options.*

3. Drag nodes (and VIAs, and any other handle) directly on the canvas.

    ![The map in edit mode with grid guides visible behind the nodes](../img/getting-started/drag-arrange-canvas.png)

    *The same map in the editor. Grid guides are drawn behind the nodes here because **Grid Guides** is on, so you can see what a drag is snapping to — they appear only while editing, never on the saved dashboard.*

4. Click **Back to dashboard**, then **Save dashboard** — positions are stored in the panel options, so nothing is kept until you save.

If dragging does nothing, you are almost certainly still in view mode — check for the panel-editor toolbar at the top of the screen.

!!! tip "Somewhere to practise"
    The [testing environment](https://github.com/allamiro/grafana-network-weathermap-ng/tree/main/testing) ships **`WAN Demo — Drag & Arrange (editing playground)`**: a deliberately badly-arranged copy of the WAN map, with three nodes parked where they crowd their neighbours and drag their links across each other. Nothing is wrong with its data — only the layout — so it is a safe place to try the gesture and watch it commit. Grid snapping and guides are already on.

!!! tip "Untangling a crowded map"
    Dragging a node is only one of the tools. When two links overlap, moving a node often just moves the problem; see [Links](links.md) for the two options aimed at it — **Link Offset** for links that share both endpoints, and **waypoints** for routing one link around an obstacle.

---

## Edit mode vs. view mode

- **Edit mode** — the panel edit screen. You can add/move/delete nodes and links, drag VIAs, and zoom freely.
- **View mode** — a saved dashboard. Hover for tooltips; click nodes/links that have dashboard links. Nothing on the map can be moved.

Gestures that change the map are **edit-mode only**, so they cannot interfere with normal dashboard use.

A panel that has no map saved yet (one added through the API or by provisioning, for example) shows *No map yet. Edit the panel to add nodes and links.* Anyone who can edit the dashboard gets an **Edit panel** button under it, which opens this panel in the editor. Viewers, and editors without permission on that dashboard, see the message only.

---

## Hover tooltips

Hover a link to see its usage, bandwidth, throughput percentage, and a history graph of both sides. In the graph the A side's line is dashed and the Z side's solid, so they differ by more than colour. Each value and the graph legend are named after your [direction labels](links.md#direction-labels) when configured, otherwise after the end they were measured at (`at CORE-A`). A node shows a tooltip when it has extra tooltip metrics configured, or when its status is mapped to a colour by Status Value Mappings. That tooltip says the status in words ("Status: Degraded"): the **Status Legend** label for the node's colour, or the status value when no legend row has that colour. A link with [Status Mappings](links.md#degraded-links-status-mappings) says its state the same way, with the value it was mapped from ("Status: Degraded (0.75)"). A link with a [role](links.md#primary-and-backup-links-link-role) says it too ("Role: Backup, carrying traffic").

Starting with **v1.6.16**, moving the pointer within the same link keeps the history chart steady while the tooltip follows the cursor. Incoming query data and dashboard time-range changes still update the graph; hovering another link shows that link's history. This improvement applies automatically to existing dashboards. A tooltip opens beside the pointer. When it would cross an edge of the panel, it opens on the other side of the pointer. If it doesn't fit there either, it opens above or below the pointer, and with no room anywhere, where most of it shows. It never opens under the pointer, so you can move on to the next link.

Use [Tooltip settings](panel-options.md#tooltip-settings) to customize fonts, text/background colors, A and Z side line colors, and bandwidth scaling. Links without a usable time axis still show their text tooltip and omit the graph.

---

## Gesture reference

**Edit mode** below means the gesture works only in the panel editor.

| Action | Linux / Windows | macOS | Mode |
|---|---|---|---|
| **Move a node** | Click-drag the node | Click-drag the node | Edit mode |
| **Multi-select nodes** | **Ctrl**+click each node, then drag any of them. A selected node has a dashed ring around it | **⌘ Cmd**+click each node, then drag any of them. A selected node has a dashed ring around it | Edit mode |
| **Add a VIA** | **Double-click** a link | **Double-click** a link | Edit mode |
| **Move a VIA** | Drag the VIA | Drag the VIA | Edit mode |
| **Delete a VIA** | **Right-click** the VIA | **Right-click** (or Ctrl-click) the VIA | Edit mode |
| **Pan the map** | **Ctrl**+drag, **Shift**+drag, or middle-mouse drag | **⌘ Cmd**+drag or **Shift**+drag | Both (saved only in edit mode) |
| **Zoom** | Scroll (edit mode); **Shift**+scroll (view mode) | Scroll (edit mode); **Shift**+scroll (view mode) | Both (saved only in edit mode) |
| **Zoom & pan in view mode** | Plain scroll / plain drag, when **View Mode Zoom & Pan** is enabled (Panel Options → Interaction & Labels); double-click resets | Same; a trackpad pinch also zooms, in Safari too | View mode |
| **Zoom & pan on a touch screen** | One-finger drag pans, two-finger pinch zooms, double-tap resets, when **View Mode Zoom & Pan** is enabled | Same | View mode |

Dragging snaps to the grid when one is enabled (Panel Options → **Grid**), and a drag keeps tracking even if the cursor leaves the panel — release anywhere to commit it.

Pan and zoom in **edit mode** set the map's default view, which is saved with the dashboard. In **view mode** they move the map for you only: nothing is written to the dashboard, and the map goes back to the saved view when the dashboard reloads or an editor saves a new one.

!!! tip "macOS"
    **View Mode Zoom & Pan** is off by default because plain scrolling over the
    panel would otherwise stop the dashboard page from scrolling. When enabled,
    each viewer's zoom/pan is local to their browser — it is never saved into
    the dashboard — and a double-click returns to the saved view.

    macOS uses **⌘ Cmd** where Linux/Windows use **Ctrl** (Ctrl-click is a right-click on a Mac). Zoom uses the dominant scroll axis, so a Mac's Shift+scroll (which the OS remaps to horizontal) still zooms.

### Enabling View Mode Zoom & Pan

1. **Edit** the panel → in the options, open **Interaction & Labels** and turn on **View Mode Zoom & Pan**.

    ![The View Mode Zoom & Pan toggle under Interaction & Labels](../img/getting-started/view-mode-zoom-option.png)

2. **Save** the dashboard.
3. Back in **view mode** (not editing), over the panel: **mouse wheel = zoom**, **left-drag = pan**, **double-click = reset** to the saved view. On a phone or tablet: **one-finger drag = pan**, **pinch = zoom** around your fingers, **double-tap = reset**.

Each viewer's zoom/pan is local to their browser and is never written back to the dashboard. With the toggle **off**, viewers still zoom with **Shift**+wheel and pan with **Shift**/**Ctrl**/**⌘**-drag, also only for themselves, and plain scrolling passes through to the dashboard page. On a touch screen, a drag or pinch over the map then scrolls or zooms the page, as it does over the rest of the dashboard.

With the toggle **on**, a drag that starts on the map pans the map rather than scrolling the page. On a phone, scroll the dashboard from outside the map, for example from the panel's title bar.

---

## Editing VIAs on the canvas

VIAs (waypoints) let a link bend through intermediate points.

1. **Double-click** anywhere on a link to insert a VIA at its midpoint. The link splits into two segments, and the A-side and Z-side query data are preserved on the correct halves.
2. **Drag** the VIA handle to route the link where you want.
3. **Right-click** a VIA to remove it — the two segments merge back into a single link.

Under the hood a VIA is a lightweight *connection node*; you can also toggle a node into a VIA with **Use As Connection** in the node's Advanced options.

---

## Selecting and aligning multiple nodes

- Hold **Ctrl** (Linux/Windows) or **⌘ Cmd** (macOS) and click nodes to build a selection.
- Drag any selected node to move the whole group.
- Enable the **Grid** (Panel Options) to snap positions for clean alignment.

---

## Exporting a map

Open **Panel options → Export**:

- **Export SVG** — download the current map as an SVG image, as a viewer sees it (icons are inlined). The editor's drag handles, grid guides and selection are left out, VIA nodes have no box or name, and down links keep their ✕ badges, as on the dashboard. The file is a still picture: no move or link cursors. Useful for documentation and diagrams.
- **Export JSON** — download the full weathermap configuration as JSON. You can version-control it or import it into another panel.

---

## Timeline scrubbing

If the [Timeline Slider](panel-options.md#timeline-slider) is enabled, drag the slider at the bottom of the panel to move through history; press **Live** to return to the latest state. For a time range that ended in the past, the button reads **Latest** and the label *Latest in range*.

The *WAN Demo — Incident Replay* dashboard from the [testing stack](https://github.com/allamiro/grafana-network-weathermap-ng/tree/main/testing#readme) shows the difference. **Live** — the slider label reads *Live (latest)* and the map shows current values. This capture caught `SITE-DFW` in one of its outages: the node is red and its link reads **DOWN**:

![Timeline in Live state](../img/use-cases/wm-incident-live.png)

**Scrubbed** — the label shows the selected historical timestamp, and the map replays that moment: `SITE-DFW` is red and its link reads **DOWN** during its outage window. Press **Live** to snap back:

![Timeline scrubbed into an outage](../img/use-cases/wm-incident-replay.png)

While scrubbing, link values, node status and tooltip metrics all show that moment.
