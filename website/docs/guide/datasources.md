# Data Sources

The weathermap is **datasource-agnostic**: it reads whatever time series Grafana hands it. Any datasource that returns a time field and a numeric value field works — Prometheus, InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL, Graphite, and most others.

!!! tip "The one rule that matters everywhere"
    The panel binds link sides to series by **display name** — the name you see in the link editor's *A/B Side Query* dropdown. Keep your legends/aliases **stable**: renaming a series later breaks the binding, and duplicate display names resolve to the **first** matching series. Always pick series from the dropdown rather than typing names by hand.

## The universal process

Whatever the datasource, building a weathermap dashboard is the same five steps:

1. **Provision the datasource** in Grafana (Connections → Data sources).
2. **Add the panel queries** — typically one series per link side (A = transmit, Z = receive), one per link.
3. **Name each series stably** with the datasource's legend/alias feature (examples per source below).
4. **Bind the series**: in the panel editor open **Links**, select a link, and pick the series in the **A Side Query** and **Z Side Query** dropdowns.
5. **Set bandwidth and thresholds** so the color scale means something.

The demo stack (`cd testing && docker compose up --build`) runs the same simulated WAN metrics through **Prometheus, InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL, and Graphite simultaneously** — a bridge forwards the exporter's values to every backend, tagged with identical series names. Each provisioned dashboard renders the **same map from the same numbers**:

- *WAN Demo — Utilization* (Prometheus)
- *WAN Demo — Utilization (InfluxDB)* — one Flux query + a rename-by-regex transformation
- *WAN Demo — Utilization (Elasticsearch)* — one terms + date-histogram query, no transformation needed
- *WAN Demo — Utilization (Zabbix)* — one group/host/item wildcard query; item names are the series names, no transformation needed
- *WAN Demo — Utilization (PostgreSQL)* / *(MySQL)* — one SQL query in Time series format; the `metric` column names the series, no transformation needed
- *WAN Demo — Utilization (Graphite)* — one `seriesByTag` query; `aliasByTags` names each series after its tag, no transformation needed

Open them side by side to see that the weathermap options are byte-identical — only the queries differ. `testing/scripts/generate-datasource-dashboards.py` regenerates the variants from the Prometheus original.

---

## Prometheus

The canonical setup — all bundled demo dashboards use it.

**Query** (link utilization in bits/s, one direction):

```promql
wm_link_bps{device="core-a", peer="core-b", direction="tx"}
```

**Legend:** set the query's *Legend* field so the display name is stable and readable:

```text
{{device}}→{{peer}} {{iface}} {{direction}}
```

If your source exposes counters instead of gauges, wrap with `rate()`:

```promql
rate(ifHCOutOctets{ifName="ge-0/0/1"}[5m]) * 8
```

**Binding:** the legend text is exactly what appears in the A/B Side Query dropdowns.

**Deviations:** none — Prometheus is the baseline; legends map 1:1 to display names.

**Link status (for the `down` state and [traffic animation](animation.md)):** bind a link's **Status Query** to an operational-status series — `0`/absent renders the link *down* (dashed, `DOWN` and static ✕ badges):

```promql
wm_link_status{link="core-a<->edge-1"}     # demo simulator (1 = up, 0 = down)
ifOperStatus{instance="core-switch", ifName="Gi1/0/1"}   # real SNMP equivalent
```

The *WAN Demo — Animated Traffic Flow* dashboard is driven entirely from these Prometheus series — see the [animation use case](use-cases.md#13-animated-traffic-flow-moving-dots) for the full data path.

![WAN Utilization demo on Prometheus](../img/datasources/wm-prometheus.png)

---

## InfluxDB

Works with both query languages. The demo stack provisions InfluxDB 2.x (bucket `wm`, org `wm`) on `:8086`, fed by the same simulator.

**Flux:**

```flux
from(bucket: "wm")
  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "wm_link_bps")
  |> filter(fn: (r) => r.device == "core-a" and r.direction == "tx")
  |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
```

Flux names series from the tag set (e.g. `wm_link_bps {device="core-a", direction="tx", ...}`). To control the display name, add:

```flux
  |> map(fn: (r) => ({ r with _field: "core-a→core-b tx" }))
```

**InfluxQL** (v1 compatibility):

```sql
SELECT mean("value") FROM "wm_link_bps"
WHERE ("device" = 'core-a' AND "direction" = 'tx') AND $timeFilter
GROUP BY time($__interval) fill(null)
```

Use **Alias by** to fix the display name: `core-a→core-b tx`.

**Frame shape note:** Influx value fields arrive named `_value` (Flux) or `mean` (InfluxQL) rather than `Value` — the panel resolves the value field by *numeric type*, not by name, so both bind cleanly. This behavior is locked by unit tests.

!!! warning "Deviation: single-label Flux frames display as `value <series>`"
    When a Flux query returns frames with one label, Grafana computes the display name as `value <label value>` — **not** the bare series name. Add a **Rename by regex** transformation (`^value (.*)$` → `$1`) so the display names match your bindings. The demo dashboard ships exactly this transformation.

![WAN Utilization demo on InfluxDB](../img/datasources/wm-influxdb.png)

---

## Elasticsearch

For metrics stored as documents (e.g. from Beats/Logstash or the demo bridge writing to the `wm-metrics` index on `:9200`).

**Query setup:**

- **Query:** Lucene filter, e.g. `device:core-a AND direction:tx`
- **Metric:** `Average` of your value field, e.g. `bps`
- **Group by:** `Date Histogram` on `@timestamp` (interval `auto`)
- Optional second group: `Terms` on `link.keyword` to fan out one query into per-link series

**Alias:** set the query *Alias* to stabilize the display name, e.g. `{{term link.keyword}} tx` or a literal `core-a→core-b tx`.

**Frame shape note:** ES frames often carry names like `Average bps` combined with the term value; whatever ends up as the display name in Grafana's legend is what the link editor's dropdown shows — pick from the dropdown and it binds.

!!! warning "Deviation: cap the panel's Max data points"
    A terms × date-histogram query multiplies buckets: many series at panel-width resolution exceeds Elasticsearch's **65,536-bucket** search limit and the whole query errors. Set the panel's **Max data points** (Query options) so `series × buckets` stays under the limit. Grafana rounds the interval (range ÷ Max data points) down to a round step such as 2s, 15s or 5m, which can almost double the bucket count, so allow for twice as many buckets as points. The WAN demo uses 120 for its 243 series (at most about 241 buckets each, about 58,000 in all); at 250 it failed at every range from 5 minutes to 24 hours.

![WAN Utilization demo on Elasticsearch](../img/datasources/wm-elasticsearch.png)

---

## Zabbix

The [Zabbix datasource plugin](https://grafana.com/grafana/plugins/alexanderzobnin-zabbix-datasource/) works with the weathermap — and the demo stack runs a **full Zabbix 7.0 server** (UI/API on `:8081`, Admin / zabbix) whose `wm-sim` host receives every simulated series as a trapper item, pushed by the bridge with the zabbix_sender protocol. The pattern:

1. Install and configure the Zabbix plugin datasource (the demo Grafana ships it pre-installed and provisioned).
2. Query per link side using the Group/Host/Item selectors, e.g.:
   - **Group:** `Routers` · **Host:** `core-a` · **Item:** `Interface ge-0/0/1(): Bits sent`
   - Z side: the matching `Bits received` item on the peer, or the same host's receive item — match your monitoring convention.
3. Zabbix's item name becomes the series display name — item names are stable by nature, which suits the binding rule well.
4. Use *Functions → Alias* (`setAlias`) in the Zabbix query editor if you want shorter dropdown names.

!!! note "Data alignment: either setting works from 1.5.15"
    The Zabbix datasource's **Data alignment** option (on by default) merges all returned series into a single *wide* frame. Before 1.5.15 the panel bound only a wide frame's first value field, so every other link showed `n/a`. Since 1.5.15 ([#260](https://github.com/allamiro/grafana-network-weathermap-ng/issues/260), [PR #263](https://github.com/allamiro/grafana-network-weathermap-ng/pull/263)) every value field of a wide frame is a bindable series, so aligned queries bind too: pick each field from the link dropdown. The demo dashboard keeps alignment **disabled**, which returns one frame per item; that is the shape the demo stack checks live.

!!! warning "Deviation: API payload size on dense history"
    Pulling many items at fine granularity through the Zabbix JSON-RPC API can exhaust the web frontend's PHP `memory_limit` (default 128M → HTTP 500). For dense setups raise it (the demo compose sets `ZBX_MEMORYLIMIT=1024M` on the web container) and enable **trends** in the datasource (the demo uses `trendsFrom: 4h`) so long ranges read hourly aggregates instead of raw history.

!!! note "Counters vs gauges"
    Zabbix network items are usually already rate-calculated (`Bits sent/received` deltas). If yours are raw counters, add the `delta`/`rate` processing on the Zabbix side or via the query editor functions, the same way you'd `rate()` in Prometheus.

![WAN Utilization demo on Zabbix](../img/datasources/wm-zabbix.png)

---

## PostgreSQL / MySQL

SQL datasources work with the weathermap like any other — the panel reads standard Grafana data frames — but SQL has two extra things to get right: **the result must be time-series-shaped**, and **each series needs a clean display name**. The demo stack provisions **PostgreSQL** and **MySQL** on `:5432` / `:3306`, fed the same simulated series by the bridge into a `wm_metrics(time, series, value)` table.

**Format as Time series (not Table).** In the query editor set **Format → Time series**. Return a time column, the numeric value, and a column **aliased `metric`** — Grafana uses the `metric` column's value as the series name, so the weathermap binds by it verbatim (no rename transform needed, unlike InfluxDB).

**PostgreSQL:**

```sql
SELECT "time", value, series AS metric
FROM wm_metrics
WHERE $__timeFilter("time")
ORDER BY "time"
```

**MySQL / MariaDB** (backtick identifiers):

```sql
SELECT `time`, value, series AS metric
FROM wm_metrics
WHERE $__timeFilter(`time`)
ORDER BY `time`
```

If your table stores one row per interval already (like the demo), that's all you need. If you're aggregating raw samples, group by a time bucket with the datasource macro:

```sql
SELECT $__timeGroupAlias("time", '$__interval'), avg(value) AS value, series AS metric
FROM wm_metrics
WHERE $__timeFilter("time")
GROUP BY 1, series
ORDER BY 1
```

**Frame shape note:** in Time series format Grafana pivots the long result (time, metric, value) into one frame per `metric` value, named by it, with a single numeric `value` field. The panel resolves the value field by *numeric type*, and the frame name is the display name your links bind to — so the copied WAN map's bindings match with no transformation. Wide **Table** results (see below) bind each numeric column by its column name instead.

!!! warning "Deviation: Format as Time series, or alias every column"
    SQL queries default to **Format as → Table**, which returns one *wide* frame. That still works — each numeric column becomes a bindable series keyed by its column name — but you must **alias every value column** to the display name you want (`SELECT ts, out_bps AS "core-a→core-b tx", …`). The simpler path for many series is **Format as → Time series** with a `metric` column, as above. Pick from the link dropdown either way.

!!! warning "Deviation: value and bandwidth must share a unit"
    The panel computes utilization as a plain `value ÷ bandwidth` with no unit conversion. If your query returns a **percentage**, set the link's **Bandwidth # to `100`**; if it returns bits/sec, use a bits/sec bandwidth. See [Links → Queries and bandwidth](links.md#queries-and-bandwidth).

!!! tip "Display names come from the `metric` alias"
    Whatever the `metric` column contains becomes the series display name the link editor binds to — keep it stable and unique (e.g. `SITE-A→SITE-B tx`). Without a `metric` column, Grafana names the series after the value column, and your bindings won't match.

![WAN Utilization demo on PostgreSQL](../img/datasources/wm-postgresql.png)

*The same map, every value resolved from a PostgreSQL `wm_metrics` table in Time series format.*

![WAN Utilization demo on MySQL](../img/datasources/wm-mysql.png)

*MySQL renders the identical map from the identical numbers — the bridge writes both from one source of truth.*

---

## Graphite

Graphite works with Grafana's built-in Graphite datasource. The demo stack runs `graphiteapp/graphite-statsd` (graphite-web on `:8180`, carbon plaintext on `:2003` inside the stack). The bridge sends every simulated series to carbon as a **tagged** metric, and the provisioned datasource (`uid: graphite-wm`) reads graphite-web.

**Datasource settings:** URL `http://<graphite-web>:80`, **Version** `1.1.x` (tag support needs 1.1 or later), **Type** `Default`.

**What you bind to is the alias.** Grafana's display name for a Graphite series is its target name after the alias functions run. Whatever the last `alias*` function in the query returns is the name the link dropdown shows.

**Tagged series (the demo's setup).** The bridge writes one series per link side as `wm;series=<name>`. One query returns all of them, named after the `series` tag:

```text
aliasSub(aliasByTags(seriesByTag('name=wm'), 'series'), '__', ' ')
```

- `seriesByTag('name=wm')` selects every series whose metric name is `wm`.
- `aliasByTags(…, 'series')` names each one after its `series` tag value.
- `aliasSub(…, '__', ' ')` turns the `__` the bridge wrote for each space back into a space, so the names match the other demo backends (`LAT CORE-A`, `core-a<->core-b/1 tx`).

**Classic dotted paths.** If your collectors write untagged paths such as `net.core-a.ge-0_0_1.tx_bps`, name each series with `aliasByNode` or a literal `alias`:

```text
aliasByNode(net.*.*.tx_bps, 1, 2)
alias(net.core-a.ge-0_0_1.tx_bps, 'core-a<->core-b/1 tx')
```

`aliasByNode` names a series after the path parts at the given positions (counted from 0), joined with `.`: the first query above gives `core-a.ge-0_0_1`. Use `alias` when you want a literal name that matches an existing map's bindings.

!!! warning "Deviation: Graphite metric names can't carry spaces"
    The carbon plaintext protocol is `<path> <value> <timestamp>`, split on whitespace, so a space in the path or a tag value breaks the line. In untagged paths `.` also starts a new path level. Write names without spaces (the demo uses `__`) and restore them with `aliasSub` in the query, or bind to the space-free names directly.

!!! note "New series appear gradually"
    Carbon limits how fast it creates new series (`MAX_CREATES_PER_MINUTE`, 50 in the default `carbon.conf`). Points that arrive for a series it hasn't created yet are dropped, and the series is created from a later point once there's room under the limit. On a fresh install with hundreds of series, links therefore show `n/a` at first and fill in over several minutes; the demo's 657 series (the WAN, optical and leaf-spine demos) take about fifteen. Raise the limit in `carbon.conf` if you onboard many devices at once, and lower `TAG_BATCH_SIZE` with it, for example to `10`. Carbon registers each new series' tags with graphite-web in batches of 100 by default, a batch that takes longer than carbon's 5-second timeout is dropped, and its series can stay out of `seriesByTag()` for a long time, reading `n/a`. Smaller batches stay inside it.

**Use cases:** Graphite suits sites that already collect interface counters with collectd, Diamond or a StatsD pipeline into carbon. Point the weathermap at the same series the existing dashboards use and give each one a stable alias. You don't need to move the data to another store.

![WAN Utilization demo on Graphite](../img/datasources/wm-graphite.png)

*The same map, every value resolved from tagged Graphite series.*

---

## Optical demos on every data source

The FTTx (PON), optical levels and DWDM ring demos (use cases [14](use-cases.md#14-optical-level-maps-dbm) to [16](use-cases.md#16-dwdm-transport-ring-span-loss-osnr-los)) have the same six copies as the WAN demo, titled with the data source first, such as *InfluxDB · DWDM Demo — Transport ring (span loss, OSNR, LOS)*, and tagged with it (`influxdb`). The SFP DOM and wireless backhaul demos (use cases [17](use-cases.md#17-data-center-and-campus-optics-sfp-dom) and [18](use-cases.md#18-wireless-backhaul-rsl-snr-rain-fade)) run on Prometheus only for now. The copies work the same way as the WAN ones: the bridge writes each optical series under the name its Prometheus legend gives it, so the weathermap options are copied verbatim and only the panel's query changes. Every value the copies show is an exporter series forwarded as it is, span loss included (`wm_dwdm_span_loss_db`), so no data source has to compute anything. Computing such a value yourself is covered in [Derived values](#derived-values-span-loss-and-margin) below.

The optical series go to a store of their own in each backend, tagged with their scenario (`pon` or `dwdm`). Each copy reads its own scenario, and the WAN copies' "every series" queries read exactly what they did before.

| Data source | Where the optical series are | DWDM copy's query |
|---|---|---|
| InfluxDB (Flux) | Measurement `wm_optical`, tags `scenario` and `series` | Below, plus the *Rename by regex* transformation (`^value (.*)$` → `$1`) |
| Elasticsearch | Index `wm-optical`, read by a second data source, *Elasticsearch (optical)* | Lucene `scenario:dwdm`; **Average** of `value`, **Terms** on `series.keyword` (size 300), **Date Histogram** on `@timestamp`; **Max data points** 250 |
| Zabbix | One host per scenario, `wm-dwdm` | Group `WM`, host `wm-dwdm`, item `/.*/`, data alignment off |
| PostgreSQL / MySQL | Table `wm_optical(time, scenario, series, value)` | Below, in Time series format (MySQL quotes with backticks) |
| Graphite | `wm_optical;scenario=dwdm;series=<name>` | `aliasSub(aliasByTags(seriesByTag('name=wm_optical', 'scenario=dwdm'), 'series'), '__', ' ')` |

```flux
from(bucket: "wm")
  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "dwdm")
  |> drop(columns: ["scenario"])
  |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
```

Dropping the `scenario` tag leaves the series name as the frame's only label, so the same rename as on the WAN copy applies.

```sql
SELECT "time", value, series AS metric
FROM wm_optical
WHERE $__timeFilter("time") AND scenario = 'dwdm'
ORDER BY "time"
```

For the PON demos, use `pon` in place of `dwdm` (Zabbix host `wm-pon`).

The leaf-spine fabric demo ([use case 19](use-cases.md#19-data-centre-leaf-spine-fabric-ecmp-mlag-lacp)) has the same six copies, made from its animated dashboard; the static one reads the same series. Its series share the optical store under the scenario `leafspine` (Zabbix host `wm-leafspine`). Its Elasticsearch copy sets **Max data points** to 120: with about 210 series, 250 points would pass Elasticsearch's limit of 65,536 buckets per search, since each series takes up to twice the points plus one.

Notes from running them side by side:

- **Signed values are stored as they are.** Every backend keeps negative readings, so `-18.6 dBm` and a pre-FEC BER of `1.6e-3` read the same everywhere.
- **The worst over the window works the same everywhere.** The DWDM demo takes the worst span loss and BER with each tooltip metric's own **Value Display Mode** = `Max`, which the panel applies to whatever the data source returns. The generator also handles a Prometheus demo that still uses an instant `max_over_time(…[$__range])` or `min_over_time(…)` query for a link's tooltip metric: the copies' single range query has no counterpart, so that tooltip metric gets the matching **Value Display Mode** instead. It converts tooltip metrics only, not side queries or status queries.
- **A reading that stops has no points.** During the DWDM fiber cut the exporter stops publishing span loss, OSNR, BER and Q, and the bridge writes nothing for them, so every backend has a gap there, as Prometheus does. The tooltip shows the worst value from the rest of the window, or **n/a** if the whole window is inside the gap, and the span reads **DOWN** from its status series. The bridge creates a Zabbix item for such a series when it first appears, so one that was missing when the bridge started gets its item later. Grafana's Zabbix data source caches the item list, for an hour by default, so the demo sets its **Cache TTL** to `1m`; with the default, a late item stays invisible for up to an hour.
- **Node status reads the last sample with a value.** By default a node's status is the last sample of its series, and a null last sample reads as down. Elasticsearch's date histogram and Graphite usually end the range in an interval that has no sample yet, so every node with a status would flash red. The optical copies set each such node's **Status Value Display Mode** to `Last`, which skips the empty interval. Do the same on your own maps on those data sources.
- **Values are averaged into display intervals.** InfluxDB (`aggregateWindow(fn: mean)`), Elasticsearch (the date histogram) and Graphite (when there are more points than the panel's width) average the samples in each interval, and Zabbix does too past 4 hours, where it reads trends. With **Value Display Mode = Min** a 3-minute loss of signal still reads **DOWN**, but a reading that lasts a few seconds can be smoothed into its neighbors. The SQL copies return every sample.


### Derived values: span loss and margin

The optical guide's use cases compute two values from two readings each:

- **Span loss** = the power sent at **A** minus the power received at **Z**. In Prometheus: `wm_dwdm_tx_dbm - on(span, direction) wm_dwdm_rx_dbm`.
- **Receive margin** = the receive power minus the optic's rated sensitivity (its DOM low-warning threshold). In Prometheus: `wm_sfp_rx_dbm - wm_sfp_rx_low_warn_dbm`.

The demo copies don't need either: the exporter publishes span loss, and the SFP demo has no copies yet. When your own data has only the two readings, each data source subtracts them its own way. The recipes below compute DWDM span loss from the bridge's `TX <span> <direction>` and `RX <span> <direction>` series; each was run against the demo stack. Margin is the same subtraction with other names, for example `RX <link> <device>` minus `WARN <link> <device>`.

**InfluxDB (Flux).** Split each name into the reading (`TX`, `RX`) and the rest, pivot the two readings into one row per time, and subtract. Add the same *Rename by regex* transformation as on the copies.

```flux
import "strings"

from(bucket: "wm")
  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "dwdm")
  |> filter(fn: (r) => strings.hasPrefix(v: r.series, prefix: "TX ") or strings.hasPrefix(v: r.series, prefix: "RX "))
  |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)
  |> map(fn: (r) => {
      parts = strings.splitN(v: r.series, t: " ", i: 2)
      return {r with reading: parts[0], key: parts[1]}
  })
  |> group(columns: ["key"])
  |> pivot(rowKey: ["_time"], columnKey: ["reading"], valueColumn: "_value")
  |> filter(fn: (r) => exists r.TX and exists r.RX)
  |> map(fn: (r) => ({_time: r._time, _value: r.TX - r.RX, _field: "value", series: "LOSS " + r.key}))
  |> group(columns: ["series"])
```

**InfluxDB (InfluxQL).** InfluxQL has no joins, so it can't subtract two series, which is how the demo stores the readings. It works when both readings are fields of the same series, as a collector that writes one point per port with `tx` and `rx` fields stores them: `SELECT mean("tx") - mean("rx") FROM "dom" WHERE $timeFilter GROUP BY time($__interval), "port"`.

**PostgreSQL / MySQL.** A self-join on the time and the rest of the name. The bridge writes both readings of a cycle with the same timestamp; with a collector that stamps each reading separately, join on a time bucket (`$__timeGroup`) instead.

```sql
SELECT tx."time", tx.value - rx.value AS value, 'LOSS ' || substring(tx.series from 4) AS metric
FROM wm_optical tx
JOIN wm_optical rx ON rx."time" = tx."time" AND rx.scenario = tx.scenario
  AND rx.series = 'RX ' || substring(tx.series from 4)
WHERE $__timeFilter(tx."time") AND tx.scenario = 'dwdm' AND tx.series LIKE 'TX %'
ORDER BY 1
```

For MySQL, write `CONCAT('LOSS ', SUBSTRING(tx.series, 4))` and `CONCAT('RX ', SUBSTRING(tx.series, 4))`, and quote identifiers with backticks.

**Graphite.** `diffSeries` subtracts the second series from the first, one link side at a time, so this is one target per side: 18 for the DWDM ring. Graphite has no way to pair the two series by name in a single target.

```text
alias(diffSeries(seriesByTag('name=wm_optical', 'series=TX__roadm-1<->ila-1__a-z'), seriesByTag('name=wm_optical', 'series=RX__roadm-1<->ila-1__a-z')), 'LOSS roadm-1<->ila-1 a-z')
```

If one of the two series doesn't exist (yet), `diffSeries` returns the other unchanged, so a missing Rx reads as the bare Tx power rather than `n/a`.

**Elasticsearch.** A **Bucket Script** metric subtracts two metrics of the same bucket, so both readings must be in the same document. With the demo's one document per series, it can't. Index one document per span and poll with both readings, as Metricbeat or Logstash would per interface, for example `{"@timestamp": …, "span": "roadm-1<->ila-1 a-z", "tx": 2.5, "rx": -18.5}`. Then use **Average** of `tx`, **Average** of `rx` (both hidden), and **Bucket Script** `params.tx - params.rx` with the variables `tx` and `rx` pointing at them. Group by **Terms** on `span.keyword` and a **Date Histogram**.

**Zabbix.** A **calculated item** on the host, which the Zabbix server evaluates on its own schedule; Grafana reads it like any other item. The formula refers to the two items by key:

```text
last(/wm-dwdm/wm.metric[105])-last(/wm-dwdm/wm.metric[087])
```

(Here `wm.metric[105]` is `TX roadm-1<->ila-1 a-z` and `wm.metric[087]` its `RX`; the demo's keys are opaque, so look them up in the host's item list.) The Grafana Zabbix data source has no function that subtracts one item from another.

---

## Troubleshooting bindings

- **Dropdown shows the series but the link stays `n/a`** — the display name changed after binding (legend edited, label values changed). Re-pick from the dropdown.
- **Two series share a name** — the panel deterministically uses the **first**; give them distinct aliases.
- **No value resolves** — confirm the query returns a numeric field; string-only frames are skipped (the panel logs a console warning).
