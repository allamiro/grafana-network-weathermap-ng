# Port Grids and Racks

Placing 48 port nodes one at a time takes a long time and rarely lines up. The generators in **Panel options → Nodes** place a whole block of nodes in one step: **Generate Port Grid** the ports of one device, **Generate Rack Elevation** the devices of one rack.

They only add plain nodes to the map (and, for a rack, an optional [zone](zones.md) round it). Each one is edited, linked, moved, saved and deleted like a node you added yourself, and nothing marks it as generated. A dashboard with generated nodes needs no newer plugin to load than any other map.

!!! note "A drawing aid, not an inventory"
    A generator draws what you type into it. It does not read your devices, ports or racks from anywhere, keep a record of them, or check them against a DCIM or IPAM system such as NetBox. Rack and port boards in Network Weathermap NG show the live state of the ports and devices you bind them to; the system of record for what is installed where stays where it is.

---

## Generate a port grid

**Generate Port Grid** adds the ports of one device: a switch faceplate, a patch panel, a PDU strip or a blade chassis.

1. Open **Panel options → Nodes → Generate Port Grid**.
2. Pick a starting point under **Start from**, or fill the fields yourself. A preset only fills the fields; it leaves the position, status query and icon as they are.
3. Click **Generate 24 ports** (the button counts the ports). The ports are added after the map's other nodes, in one change.

![Generate Port Grid in the node editor, with a 24-port switch generated under the map](../img/getting-started/port-grid-generator.png)

| Field | What it does |
|---|---|
| **Ports** | How many ports to add, 1 to 1000. |
| **First port number** | The number the first port gets. `49` numbers a second block `49`, `50`, … |
| **Numbering** | **Odd / even**: two rows, odd ports on top and each even port under the odd one before it, as on most switches. **Row by row**: left to right, then the next row, as on a patch panel. **Column by column**: top to bottom, then the next column, as on a PDU strip. |
| **Rows / Columns** | The grid the ports fill. It must hold at least as many ports as you ask for. Odd / even doesn't use them: it always has two rows. |
| **Label pattern** | Each port's label. `{n}` is the port number: `Gi1/0/{n}` gives `Gi1/0/1`, `Gi1/0/2`, … With more than one port, the pattern needs `{n}`. Breakout ports work the same way: `Et1/1/{n}`. |
| **Spacing across / down** | From one port's center to the next, in px. |
| **Block size / Block gap** | An extra gap (px) after every few columns, so a 48-port faceplate breaks into blocks of 6 like the hardware. `0` makes one even strip. |
| **Port padding** | Space around each port's label inside its box, in px. |
| **First port X / Y** | Where the first port's center goes, in map coordinates. Left blank, the block goes under the map's lowest node, lined up with its leftmost node, so it never covers them. The boxes show where that is. |
| **Icon** | Optional. A bundled icon drawn with every port, such as **Rack Parts → rj45-port**. |
| **Status query** | Optional. The series each port's status reads. `{n}` is the port number and `{label}` the port's label: `ifOperStatus {label}` binds `Gi1/0/5` to the series `ifOperStatus Gi1/0/5`. Under the box, the editor counts how many of the queries are series in the panel's data, so a typo shows before you generate. |
| **Status colors** | On by default. Fills each port green when its status is 1 or more and red when it is 0, as [Threshold Mappings](nodes.md#status-coloring-node-health) on the background. Change or add mappings on any port afterwards. |

!!! tip "Snap to a grid"
    With **Panel Options → Grid → Enable Node Grid Snapping** on, the first port snaps as a dragged node does, and both spacings round to whole grid steps, so every port lands on the grid and the gaps stay even.

### The presets

The presets are sets of field values; the generator has no device-specific code.

| Preset | Ports | Numbering | Label |
|---|---|---|---|
| 24-port switch | 24 | Odd / even, blocks of 6 | `Gi1/0/{n}` |
| 48-port switch | 48 | Odd / even, blocks of 6 | `Gi1/0/{n}` |
| 24-port patch panel | 24 | Row by row, one row | `{n}` |
| PDU strip (24 outlets) | 24 | Column by column, one column | `Outlet {n}` |
| Blade chassis (16 bays) | 16 | Row by row, 2 × 8 | `Blade {n}` |

Other devices are the same fields with other values: a router's interface bank, a console server's serial ports, a storage controller's FC ports, or one line card of a modular chassis (generate one block per card, with **First port number** and **Label pattern** set per card).

### Change your mind

Generate only ever adds nodes. Clicking it again adds a second block.

After a Generate, two more buttons act on the block it made:

- **Replace last port grid** takes that block away and generates a new one from the form as it is now, in one change.
- **Remove last port grid** takes that block away.

Both ask first, and say how many nodes, and links to them, go: the block may have been edited or linked since. They only reach the last block generated while the panel editor is open; once you close it, the block is ordinary nodes, which you delete with **Delete Node** or **Clear All**.

Every Generate, Replace and Remove is a single change to the panel, so **Discard panel changes** takes it back along with your other unsaved edits.

### Over a faceplate picture

Generate the grid, then set the faceplate drawing as the [Background](panel-options.md#background) image and adjust **First port X / Y** and the spacings, with **Replace last port grid**, until the ports sit on the jacks. [Use case 10](use-cases.md#10-rack-switch-port-status-board) shows a finished board.

---

## Generate a rack elevation

**Generate Rack Elevation** adds the devices of one rack, each placed by its rack unit (U) and drawn as tall as it is, with each device's ports beside it. The ports come from the same engine as **Generate Port Grid**.

1. Open **Panel options → Nodes → Generate Rack Elevation**. The form starts with a small example rack.
2. Set the rack's size, then list its devices: a name, the lowest U it takes, its height in U, and how many ports to draw.
3. Click **Generate rack (6 devices)**. The rack is added after the map's other nodes, in one change, and the line under the button says what was added.

![Generate Rack Elevation in the node editor, with a 12U rack generated under the map](../img/getting-started/rack-elevation-generator.png)

| Rack field | What it does |
|---|---|
| **Rack size (U)** | How many U the rack has, 1 to 100. |
| **Height of 1U (px)** | How tall one U is drawn. It must leave room for a label: at least the map's node font size plus 2. |
| **Rack width (px)** | How wide every device is drawn, whatever its name. |
| **Numbering** | **Bottom-up** puts U1 at the bottom, as most racks are labelled. **Top-down** puts U1 at the top. |

| Device field | What it does |
|---|---|
| **Name** | The device's label. |
| **Lowest U** | The lowest U it takes. A 2U server at U5 takes U5 and U6. |
| **Height (U)** | How many U it takes; it is drawn that tall. **0** is a 0U device, such as a vertical PDU: it goes on the side rail, beside the rack, the rack's full height, and needs no U. |
| **Ports** | How many ports to draw. A device's ports run in a row beside the rack, on the device's row; more than 12 ports on a device at least two port rows tall go in two rows, odd over even. A 0U device's ports run down beside it. |
| **Port label** | Each port's label: `{n}` is the port number and `{device}` the device's name. Default `{n}`. |
| **Status query** | Without ports, the device's status series: `up{instance="{device}"}`. With ports, the **Port status query** binds each port instead: `{n}`, `{label}` and `{device}` are filled in, as in `ifOperStatus {device} Gi0/{n}`. |

| Layout field | What it does |
|---|---|
| **Port spacing across / down** | From one port's center to the next, in px. |
| **Rack X / Y** | The top-left corner of the top U. Left blank, the rack goes under the map's nodes with room for its U numbers and outline, so it covers none of them. With grid snapping on, the corner snaps to the grid; inside, the rack keeps its exact U height. |
| **Outline** and **Outline label** | A solid [fixed zone](zones.md) round the rack and its side rail, labelled with the rack's name. Edit or delete it under **Zones**. |
| **U numbers** and **Number every** | `U1`, `U2`, … down the left side, every U or every few. They are small text nodes in a grey that reads on the map's background. |
| **Status colors** | On by default. Fills each device or port that has a status query green at 1 or more and red at 0. |

The editor checks the rack before adding anything. A device that runs past the top of the rack, or shares a U with another (*Router overlaps Switch at U11*), is reported under its **Lowest U**, focus goes there, and nothing is added.

The rack is drawn from the U slots you type in. It does not read them from NetBox or any other DCIM, keep them, or check them against what is installed: it is a picture of the rack you describe, colored by live status.

Generate, **Replace last rack** and **Remove last rack** work as for port grids: [Change your mind](#change-your-mind). Replace and Remove take the rack's outline too.

!!! tip "A rack, then a closer look"
    Generate the rack for an overview, then a full **Generate Port Grid** board on another dashboard for one switch's faceplate, and set the switch node's [Dashboard Link](nodes.md#dashboard-link) to it.
