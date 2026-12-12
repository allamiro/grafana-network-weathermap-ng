# Zones

A **zone** is a labelled box around a group of nodes: a site, a building, a room, a network segment (core, DMZ, access), a customer, or an access scenario as in the FTTx demo. The panel draws it, so it knows which nodes are in it:

- it follows its nodes when you move them, also while you drag one in the editor;
- it can turn red, with a ✕, when something in it is down;
- it can open that location's dashboard when you click its label;
- it's in the editor, the **Layers** switches, **Export SVG**, and keyboard and screen-reader access.

Zones draw under the links and nodes, in the map's own coordinates, so they pan and zoom with the map.

---

## Add a zone

**Edit** the panel and scroll to **Zones** (after **Links**).

1. Click **Add Zone**. The new zone is open in the editor, named *Zone 1*.
2. Give it a **Label**.
3. In **Nodes in this zone**, pick the nodes it goes around. The zone appears around them as soon as it has one.
4. Click **Back to dashboard** and **Save dashboard**.

To edit a zone later, pick it in **Select a zone**. **Duplicate Zone** copies it (a copy of a fixed zone is moved 20 px down and right, so it isn't hidden under the original). **Delete Zone** asks first; the nodes stay on the map.

---

## Fit zones and fixed areas

| Kind | What it is | Use it for |
|---|---|---|
| **Fit** (the default) | A box around its nodes' boxes, plus **Padding** (default 24 px) on each side. It follows the nodes when they move. | Anything with nodes in it. |
| **Fixed Area** | A box at **X**, **Y**, **Width** and **Height**, in map coordinates (the same coordinates as a node's X and Y). It doesn't move. | An outline with no nodes in it: a campus boundary, a room, a cable route. |

Turn on **Fixed Area** and the zone keeps the place and size it had around its nodes, so you can fine-tune it. Turn it off again without changing the area and the zone gets its nodes back. After you change the area, turning it off fits the zone to the nodes whose centres are inside it. If none are, it keeps its area until you pick nodes for it, and turning **Fixed Area** back on gets the same area back.

**Labels** sit inside their chosen corner, one size up from the node labels. A zone leaves room for its label: on the label's side, the padding is at least the label's height plus a margin, so the label never covers its nodes. Labels are drawn over the links, on a small chip of the map's background color (the panel's, where the map's is transparent, with any zone fill under the label laid over it), so a link passing behind doesn't cut through them.

- When two labels would land in the same place (zones that share a corner), the later zone's label moves to its next free corner. With every corner taken, it is stacked a line further out, and a zone that fits its nodes grows to hold it; on a fixed area, which doesn't grow, it moves a line further in, as long as it stays inside the area. It is stacked at its own corner first, then at the others. A label also moves off a corner where a node, a link's value or port label, a down link's ✕ badge or a legend (the color scale, the status legend, the animation legend) sits. On a map too crowded for a clear spot, it takes the least covered one. While you pan the map, labels keep their places, and they move off a legend when the pan ends.
- A label wider than its zone (a narrow **Fixed Area**) is cut short with an ellipsis. Hover it for the full name; screen readers get the full name too.
- A label never covers an earlier zone's label. When fixed areas share a space too small for that (three zones in a strip one label high), the later label goes in the widest free space on its line, cut short with an ellipsis (*Rack…*); when that space can't hold two letters and the ellipsis, only the zone's outline is drawn. Screen readers still get the full name. To show every label in full, give each zone its own area, or a taller one.

**Several zones:** a node can be in more than one zone, and zones can nest, a building inside a campus. A zone listed later draws on top of an earlier one, so add the outer zone first. Give the inner one a **Fill** if it should stand out.

---

## Options

| Option | What it does |
|---|---|
| **Label** | The text in the zone's corner. Template variables (`$site`) work. |
| **Nodes in this zone** | The nodes a fit zone is drawn around. VIA points aren't offered: they have no box. Nodes that share a name are told apart by a neighbour only one of them has (*ONT (next to Splitter)*), or else numbered in map order (*Subscriber 1*, *Subscriber 2*), with each node's id under its name. |
| **Padding** | Space between the nodes and the outline, in px. Empty = 24. |
| **Fixed Area**, **X / Y / Width / Height** | See above. |
| **Style → Line** | **Dashed** (default), **Dotted** or **Solid**. |
| **Style → Color** | The outline and label color. By default a grey that reads on the map's background color: light on a dark map, dark on a light one. **Use Default** goes back to it. |
| **Style → Fill** | An optional tint inside the zone. Pick a color with some transparency so the map shows through. **No Fill** removes it. |
| **Style → Label Position** | **Top left** (default), **Top right**, **Bottom left** or **Bottom right**. |
| **Status → Show Status** | Status roll-up, off by default. See below. |
| **Status → Down Color** | The outline color while the zone is down. Default `#d32f2f`, the same as a down link. |
| **Link → Dashboard Link** | A page to open when the zone's label is clicked, like a node's link. Give a zone with a link a label: the label is what you click. |
| **Link → Open in Same Tab** | Open it in this tab instead of a new one. |

!!! note "Background images"
    The default color is worked out from the panel's background **color**. If the zones sit on a background image, the panel can't see the picture: set a **Color** that reads on it.

---

## Status roll-up

With **Show Status** on, a zone tells you where a problem is. Its outline turns to the **Down Color**, and a ✕ appears next to its label, when:

- a node in the zone is down: the same rule that puts a ✕ on the node itself (its **Status** query reads below 1, or has no data where [missing data shows as](panel-options.md#missing-data-shows-as) **Down**). A node shown as **unknown** doesn't make its zone down;
- or a link with **both ends** in the zone is down (its **Status Query** reads down). A link through VIA points counts by its real ends.

A link that leaves the zone isn't the zone's: an uplink from the zone to the core going down doesn't turn the zone red. Nodes and links without a status query never make a zone down.

The ✕ means the state doesn't depend on color alone. While the timeline is scrubbed, the zone shows the state at that time, as the nodes and links do.

Status roll-up applies to fit zones. A fixed area has no member nodes, so it has no status.

---

## Click-through, keyboard and screen readers

- **Mouse:** on a saved dashboard, click a zone's **label** to open its **Dashboard Link**; the pointer turns into a hand over it. The rest of the zone takes no clicks: clicks on its nodes and links open theirs, and a double-click on empty space inside it resets the view (with **View Mode Zoom & Pan** on), however slowly you click. Dragging to pan the map never opens a zone.
- **Keyboard:** a zone with a link is a link. **Tab** reaches it before the nodes and links (the focus ring goes round its label); **Enter** or **Space** opens it.
- **Screen readers:** each zone is announced by name, for example *Zone FTTH, 4 nodes, down*, as a graphic, or as a link when it has one.

In the editor, zones take no clicks, so they never get in the way of dragging nodes.

---

## Hiding zones, and exporting them

- **Panel Options → Layers → Show Zones** hides every zone without deleting any. See [Layers](panel-options.md#layers-hide-what-you-dont-need-right-now).
- **Export SVG** includes the zones.

---

## Saved maps

`zones` is a new, optional part of the saved map. A map without it has no zones and looks exactly as it did before; nothing is migrated or written back. For the saved format, see the [Reference](../reference.md#zone-objects-zones).

**Before zones**, the way to group nodes was to draw the boxes in an SVG and set it as the panel's background image, with **Move With Map** on (see [Panel Options → Zones: dashed boxes that group nodes](panel-options.md#zones-dashed-boxes-that-group-nodes)). That method is still useful for decoration with no nodes behind it. Those maps keep working unchanged. The difference: a picture doesn't know which nodes are in each box, so moving a node leaves its box behind, and a picture can't show status or be clicked.

The **FTTx Demo — PON access network** in the [testing environment](https://github.com/allamiro/grafana-network-weathermap-ng/tree/main/testing) draws its access scenarios (FTTO, base station access, FTTH, FTTB, FTTC) as zones with status roll-up. Every 9 minutes the home ONT loses signal for 90 seconds and the FTTH zone turns red. The exporter still serves the same boxes as a picture, `/pon.svg`, as an example of the background-image approach.
