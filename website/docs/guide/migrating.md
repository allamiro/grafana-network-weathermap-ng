# Migrating from `knightss27-weathermap-panel`

Maps built with the archived
[knightss27/grafana-network-weathermap](https://github.com/knightss27/grafana-network-weathermap)
plugin (archived in 2023) move across to Network Weathermap NG without being redrawn —
nodes, links, colours, scales, and layout are all read from the same saved structure.

This page is the complete migration path. There are two ways to switch a panel: pick
Network Weathermap NG in the panel editor's visualization picker, or change the panel's
`type` in the dashboard JSON. Both keep the map.

---

## Switching in the visualization picker

Since **v1.8.3**, picking **Network Weathermap NG** for a knightss27 weathermap panel in the
panel editor's visualization picker carries the map across: every node, link and setting.
Grafana resets a panel's options when its visualization changes; Network Weathermap NG
takes the map from the old panel's options before they are dropped.

It works whether or not the knightss27 plugin is still installed. Without it, the panel
shows **Panel plugin not found**; open its panel editor (**Edit** in the panel's menu, or
add `editPanel=<panel id>` to the dashboard's URL) and pick Network Weathermap NG there.

| Grafana | knightss27 plugin installed | knightss27 plugin uninstalled |
|---|---|---|
| 11.0.0 | Map kept | Map kept |
| 12.4.0 | Map kept | Map kept |
| 13.4.0 | Map kept | Map kept |

These are the versions it was checked on, each with a map the knightss27 plugin v0.4.3
saved. Versions in between were not checked one by one.

!!! danger "Where the picker still loses the map"
    - **Switch straight to Network Weathermap NG.** Picking any other visualization first
      (Time series, say) resets the options there, and the map is gone before Network
      Weathermap NG sees it. If that happens, leave the editor with **Discard** and start
      again.
    - **Network Weathermap NG 1.8.2 and older** don't carry the map across: on those,
      edit the JSON as described below.
    - **Library panels, provisioned dashboard files and many dashboards at once** are
      changed outside the picker: see the sections below.

    Nothing is final until the dashboard is saved. Check the map, then save.

!!! tip "Work on a copy"
    Use **Save as** (or import the dashboard JSON under a new name and UID) and switch
    the copy first. Retire the original once the copy renders as it should.

---

## Editing the dashboard JSON

The other way, for any version of Network Weathermap NG.

### 1. Export the dashboard

From the dashboard, use **Dashboard settings → JSON Model** (or **Share → Export**) and
save the JSON.

!!! tip "Work on a copy"
    Import the migrated JSON under a new name/UID first and confirm it renders before
    retiring the original dashboard.

---

### 2. Change the panel type in the JSON

Find each weathermap panel and change its `type`:

```json
{
  "type": "tamirsuliman-weathermap-panel",
  "options": {
    "weathermap": { "nodes": [], "links": [] }
  }
}
```

| Old value | New value |
|---|---|
| `knightss27-weathermap-panel` | `tamirsuliman-weathermap-panel` |

Leave `options.weathermap` exactly as it is — that object is the map, and this plugin
reads the original format directly.

---

### 3. Import

Use **Dashboards → New → Import** and paste the edited JSON. Nodes, links, positioning,
colour scales, and visual settings all come across.

**Icons.** The original plugin saved each built-in node icon as a path into its own
folder, `public/plugins/knightss27-weathermap-panel/icons/…`. Since v1.8.3 they load from
this plugin's copy of the same icon, so they keep working once the old plugin is
uninstalled. There is nothing to do: the map draws them this way as soon as it loads, and
the new paths are saved the next time someone opens the panel editor and saves the
dashboard. Custom icon URLs are left as they are.

---

## Library panels

A library panel's type is stored in the library panel itself, not in the dashboards that
use it, so changing `type` in a dashboard's JSON doesn't switch it. Change it in the
library panel's model, through Grafana's
[library elements API](https://grafana.com/docs/grafana/latest/developers/http_api/library_element/).
With `G` your Grafana's URL and `AUTH` an `Authorization: Bearer <token>` header for a
service account that can edit the library panels:

```bash
for lib in $(curl -s -H "$AUTH" "$G/api/library-elements?typeFilter=knightss27-weathermap-panel&perPage=500" |
             jq -r '.result.elements[].uid'); do
  curl -s -H "$AUTH" "$G/api/library-elements/$lib" |
    jq '.result | {name, kind, folderUid, version,
                   model: (.model | .type = "tamirsuliman-weathermap-panel")}' |
    curl -s -X PATCH -H "$AUTH" -H 'Content-Type: application/json' \
      "$G/api/library-elements/$lib" --data @-
done
```

Each library panel keeps its map, its name, its folder and the dashboards that use it;
they all show Network Weathermap NG on their next load. Try it on one library panel
first: drop the loop and set `lib` to its UID.

---

## Provisioned dashboard files

A dashboard provisioned from a file can't be saved from Grafana, so a switch made in the
picker is lost on reload. Change the files instead. This `jq` filter changes the `type` of
every knightss27 weathermap panel in a dashboard JSON file, panels inside rows (collapsed
or not) included, and nothing else:

```bash
jq '(.. | objects | select(.type? == "knightss27-weathermap-panel") | .type) = "tamirsuliman-weathermap-panel"' \
  dashboard.json > dashboard.migrated.json
```

Run it over each file in the provisioned folder, check the result
(`diff dashboard.json dashboard.migrated.json` shows only the `type` lines), and move it
into place. Grafana picks the files up on its next provisioning scan. The same filter
works on any dashboard JSON exported from Grafana.

---

## Many dashboards at once

For dashboards stored in Grafana, the [dashboard API](https://grafana.com/docs/grafana/latest/developers/http_api/dashboard/)
does the same for every dashboard that has a knightss27 weathermap panel, with `G` and
`AUTH` as above:

```bash
for dash in $(curl -s -H "$AUTH" "$G/api/search?type=dash-db&limit=5000" | jq -r '.[].uid'); do
  curl -s -H "$AUTH" "$G/api/dashboards/uid/$dash" |
    jq -e '[.. | objects | select(.type? == "knightss27-weathermap-panel")] | length > 0' >/dev/null || continue
  curl -s -H "$AUTH" "$G/api/dashboards/uid/$dash" |
    jq '{dashboard, folderUid: .meta.folderUid, overwrite: false,
         message: "knightss27 weathermap panels to Network Weathermap NG"}
        | (.dashboard | .. | objects | select(.type? == "knightss27-weathermap-panel") | .type)
          = "tamirsuliman-weathermap-panel"' |
    curl -s -X POST -H "$AUTH" -H 'Content-Type: application/json' "$G/api/dashboards/db" --data @-
done
```

Each dashboard is saved as a new version with that message, so **Dashboard settings →
Versions** can restore one. `overwrite: false` makes Grafana refuse a dashboard that
someone saved since it was read. Library panels are changed as described above, and
provisioned dashboards in their files.

---

## Check your link queries

This is the only part that may need attention, and since **v1.6.7** it usually resolves
itself.

**Why it happens.** Weathermap doesn't store a query's `refId` — it stores the query's
**display name**, the label you pick from the dropdown in the link editor. NG computes
that display name slightly differently from the original plugin in some setups, most
commonly when several queries return a same-named column (very typical with the Infinity
data source, where every query returns a field called `Value`). NG disambiguates those
with the query's `refId`/labels; the original didn't. The saved string then matches
nothing, and the dropdown looks empty — but nothing was deleted, and the underlying
queries are untouched.

**What NG does about it.** On the first data load after import, the panel re-binds
old-style names automatically. The rewrite is deliberately conservative — it only acts on
bindings that currently resolve to **nothing**, only when a legacy name maps to exactly
**one** current series and doesn't collide with a live name, and only once every query has
loaded without error. Working bindings and template-variable queries are never touched.

The map draws with the re-bound names straight away, on the dashboard too. They are
written into the dashboard only from the panel editor, so open the panel's editor once
and save the dashboard to keep them. Viewing the dashboard never changes it.

Automatic re-binding covers every place a query name is stored:

| Location | Fields |
|---|---|
| Link sides | `sides.A` / `sides.Z` — query and bandwidth query |
| Link second readings | `sides.A` / `sides.Z` — `secondaryQuery` |
| Link status | `statusQuery` |
| Link tooltips | `tooltipMetrics[].queryA` / `.queryZ` |
| Node status | `statusQuery` |
| Node tooltips | `tooltipMetrics[].query` |

**When it can't decide.** If two of your queries produce genuinely indistinguishable
names, NG leaves those dropdowns empty rather than guessing. Open the link editor,
re-select the query, and save once — the name is then stored in NG's format and stays
stable.

!!! tip "Many links to fix by hand?"
    Open one link editor to see what NG now calls each query, then find-and-replace the
    old name with the new one throughout the dashboard JSON. The mapping is identical for
    every link using that query.

---

## What to expect afterwards

| Area | Result |
|---|---|
| Nodes, links, layout, colours, scales | Carried over unchanged |
| Link width and arrow size of maps saved before the original plugin's schema 7, which set them once for the whole map | Applied to every link that doesn't set its own, since v1.8.0 |
| Link query bindings | Automatic since v1.6.7; ambiguous cases need one manual re-select |
| Built-in node icons | Load from this plugin since v1.8.3, whether or not the old plugin is still installed |
| Minimum Grafana version | **11.0.0+** — see the [FAQ](../faq.md) |
| Plugin signature | Releases from the Grafana catalog are signed |

Features the knightss27 plugin never had are all opt-in and off on a migrated map, so it
looks the same as it did before until you turn them on:

- traffic animation, BGP neighbour status and polyline links;
- [scale profiles](panel-options.md#scale-profiles-mixed-traffic-and-optical-maps), more
  than one color scale on a map;
- [zones](zones.md);
- [second readings](links.md#second-reading-two-values-per-side), two values per link side;
- the [Unknown state](panel-options.md#missing-data-shows-as) for missing data: a migrated
  map keeps showing missing data as Down while its queries return data, as the knightss27
  plugin did, and as Unknown when they return none at all, until you pick a choice;
- the [minimum label size](panel-options.md#minimum-label-size): off on a migrated map, so
  its labels shrink with it as they did.

---

## Still stuck?

[Open an issue](https://github.com/allamiro/grafana-network-weathermap-ng/issues) with a
sanitized copy of your dashboard JSON (redact any internal URLs and credentials). Real
exported dashboards become regression fixtures, so a report with one attached tends to get
fixed and stay fixed.

See also: [Getting Started](getting-started.md) · [Links](links.md) ·
[Data Sources](datasources.md) · [FAQ](../faq.md)
