#!/usr/bin/env python3
"""Generate the per-datasource copies of the optical demo dashboards (#468):
FTTx/PON, optical receive power levels, the DWDM ring, SFP DOM and wireless
backhaul, each on InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and
Graphite. The data sources added in #556 (Infinity JSON and CSV, Loki,
VictoriaMetrics, Mimir and InfluxDB 3) get a copy of the optical levels demo.
The network scenarios (#557) get the optical demos' six copies, of the
animated map only: the static one reads the same series.

The same trick as the WAN copies (generate-datasource-dashboards.py): the
bridge writes every optical sample under the display name the Prometheus
dashboard's legend gives it, so the weathermap options copy over verbatim and
only the panel's query changes. The optical series live in a sink of their own
in each backend, tagged with their scenario (see testing/bridge/bridge.py), so
each copy reads its scenario's series only.

A Prometheus target that is an instant max_over_time/min_over_time query
(the worst reading over the range) has no counterpart in the other backends'
single range query. Its tooltip metrics get the matching per-metric Value
Display Mode instead, which gives the same reading.

The SFP DOM dashboard's margin and out-of-DOM status are not exporter series
but PromQL arithmetic over them: Rx power minus the DOM low-warning threshold,
and Rx power against the low-alarm threshold. Each copy computes them in its
own query language (DERIVED below), with the queries use case 17 of the guide
shows; on Zabbix they are calculated items the bridge creates (bridge.py,
ZBX_CALCULATED), so the copy's every-item query already returns them.

Node status reads the last sample of its series by default, and a null last
sample as down. Elasticsearch's date histogram and Graphite usually end in an
interval with no sample yet (null), so every node with a status would flash
red there. The copies set each such node's status Value Display Mode to Last,
which reads the last sample that has a value.

Run after the Prometheus generators, from testing/:
    python3 scripts/generate-optical-datasource-dashboards.py
"""
import copy
import json
import re

# Prometheus dashboard -> the scenario the bridge tags its series with.
SOURCES = [
    ("wm-fttx-pon.json", "pon"),
    ("wm-optical-levels.json", "pon"),
    ("wm-dwdm-ring.json", "dwdm"),
    ("wm-sfp-dom.json", "sfp"),
    ("wm-wireless-backhaul.json", "wireless"),
    ("wm-leaf-spine.json", "leafspine"),
    ("wm-sdwan-overlay.json", "sdwan"),
    ("wm-mpls-core.json", "mpls"),
    ("wm-ix-peering.json", "ix"),
    ("wm-cloud-hybrid.json", "cloud"),
]

# Panel settings for one dashboard's copy on one data source, over the data
# source's own (DATASOURCES below). Elasticsearch: series x histogram buckets
# must stay under its 65536-bucket search limit, series x (2 x maxDataPoints + 1).
OVERRIDES = {
    ("wm-leaf-spine.json", "elastic"): {"maxDataPoints": 120},  # 210 series: ~51k buckets
    ("wm-sdwan-overlay.json", "elastic"): {"maxDataPoints": 120},  # 212 series: ~51k buckets
}

OVER_TIME = re.compile(r"^\s*(max|min)_over_time\(")

# Each panel and query names its data source by the uid it is provisioned
# with (testing/grafana/provisioning/datasources/), with its type. A public
# dashboard runs its queries on the server from the saved JSON, which can't
# look a data source up by name (#578).
DS_TYPES = {
    "influxdb-wm": "influxdb",
    "elastic-wm-optical": "elasticsearch",
    "zabbix-wm": "alexanderzobnin-zabbix-datasource",
    "postgres-wm": "grafana-postgresql-datasource",
    "mysql-wm": "mysql",
    "graphite-wm": "graphite",
    "infinity-wm": "yesoreyeram-infinity-datasource",
    "loki-wm": "loki",
    "victoria-wm": "prometheus",
    "mimir-wm": "prometheus",
    "influxdb3-wm": "influxdb",
}


def ref(uid):
    return {"type": DS_TYPES[uid], "uid": uid}


def flux(scenario):
    # Dropping the scenario tag leaves one label per frame, the series, which
    # Grafana displays as `value <series>`; the transformation below strips
    # the prefix, as on the WAN copy.
    return (
        'from(bucket: "wm")\n'
        "  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)\n"
        f'  |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "{scenario}")\n'
        '  |> drop(columns: ["scenario"])\n'
        "  |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)"
    )


def sql_pg(scenario):
    return (
        'SELECT "time", value, series AS metric\n'
        "FROM wm_optical\n"
        f"WHERE $__timeFilter(\"time\") AND scenario = '{scenario}'\n"
        'ORDER BY "time"'
    )


def sql_my(scenario):
    return (
        "SELECT `time`, value, series AS metric\n"
        "FROM wm_optical\n"
        f"WHERE $__timeFilter(`time`) AND scenario = '{scenario}'\n"
        "ORDER BY `time`"
    )


def graphite(scenario):
    return f"aliasSub(aliasByTags(seriesByTag('name=wm_optical', 'scenario={scenario}'), 'series'), '__', ' ')"


def infinity(kind, scenario):
    # The bridge's controller-style API (#556). Typed columns turn the epoch-ms
    # number into the time field; the Time series format makes one wide frame
    # with a `Value` field per series, which Grafana names by its label alone.
    target = {
        "refId": "A",
        "datasource": ref("infinity-wm"),
        "type": kind,
        "source": "url",
        "parser": "backend",
        "format": "timeseries",
        "url": "http://bridge:8090/api/v1/history" + (".csv" if kind == "csv" else ""),
        "url_options": {
            "method": "GET",
            "params": [
                {"key": "scenario", "value": scenario},
                {"key": "from", "value": "${__from}"},
                {"key": "to", "value": "${__to}"},
            ],
        },
        "columns": [
            {"selector": "entry_time", "text": "time", "type": "timestamp_epoch"},
            {"selector": "series", "text": "series", "type": "string"},
            {"selector": "value", "text": "Value", "type": "number"},
        ],
    }
    if kind == "json":
        target["root_selector"] = "data"
    return [target]


def logql(scenario):
    return (
        f'avg_over_time({{job="wm-bridge", scenario="{scenario}"}} | logfmt | unwrap value'
        ' | __error__="" [$__auto]) by (series)'
    )


def sql_influxdb3(scenario):
    return (
        'SELECT $__dateBin(time) AS time, series, avg(value) AS "Value"\n'
        "FROM wm_optical\n"
        f"WHERE $__timeFilter(time) AND scenario = '{scenario}'\n"
        "GROUP BY 1, series\n"
        "ORDER BY 1"
    )


def prometheus_compatible(ds_uid):
    # VictoriaMetrics and Mimir answer PromQL through Grafana's Prometheus data
    # source: the copy keeps the Prometheus queries and legends.
    return lambda sc, panel: [{**t, "datasource": ref(ds_uid)} for t in panel["targets"]]


# The demos the #556 data sources are copied to.
OPTICAL_LEVELS = {"wm-optical-levels.json"}

# suffix, title, datasource uid, targets(scenario, source panel), extra panel
# settings, and the source dashboards to copy (None: every one).
DATASOURCES = [
    (
        "influx",
        "InfluxDB",
        "influxdb-wm",
        lambda sc, panel: [{"refId": "A", "query": flux(sc), "datasource": ref("influxdb-wm")}],
        {"transformations": [{"id": "renameByRegex", "options": {"regex": "^value (.*)$", "renamePattern": "$1"}}]},
        None,
    ),
    (
        "elastic",
        "Elasticsearch",
        "elastic-wm-optical",
        lambda sc, panel: [
            {
                "refId": "A",
                "query": f"scenario:{sc}",
                "timeField": "@timestamp",
                "datasource": ref("elastic-wm-optical"),
                "metrics": [{"id": "1", "type": "avg", "field": "value"}],
                "bucketAggs": [
                    {
                        "id": "2",
                        "type": "terms",
                        "field": "series.keyword",
                        "settings": {"size": "300", "order": "asc", "orderBy": "_term", "min_doc_count": "1"},
                    },
                    {"id": "3", "type": "date_histogram", "field": "@timestamp", "settings": {"interval": "auto"}},
                ],
            }
        ],
        # Series x histogram buckets must stay under ES's 65536-bucket search
        # limit. Grafana rounds the interval (range / maxDataPoints) down to a
        # round step, which can almost double the bucket count: the DWDM ring
        # writes 117 series, and 117 x (2 x 250 + 1) ~= 59k.
        {"maxDataPoints": 250},
        None,
    ),
    (
        "zabbix",
        "Zabbix",
        "zabbix-wm",
        lambda sc, panel: [
            {
                "refId": "A",
                "datasource": ref("zabbix-wm"),
                "queryType": "0",
                "group": {"filter": "WM"},
                "host": {"filter": f"wm-{sc}"},
                "application": {"filter": ""},
                "itemTag": {"filter": ""},
                "item": {"filter": "/.*/"},
                "functions": [],
                "options": {
                    "showDisabledItems": False,
                    "skipEmptyValues": False,
                    "disableDataAlignment": True,
                    "useZabbixValueMapping": False,
                },
            }
        ],
        {},
        None,
    ),
    (
        "postgres",
        "PostgreSQL",
        "postgres-wm",
        lambda sc, panel: [
            {"refId": "A", "rawSql": sql_pg(sc), "format": "time_series", "datasource": ref("postgres-wm")}
        ],
        {},
        None,
    ),
    (
        "mysql",
        "MySQL",
        "mysql-wm",
        lambda sc, panel: [
            {"refId": "A", "rawSql": sql_my(sc), "format": "time_series", "datasource": ref("mysql-wm")}
        ],
        {},
        None,
    ),
    (
        "graphite",
        "Graphite",
        "graphite-wm",
        lambda sc, panel: [
            {"refId": "A", "target": graphite(sc), "textEditor": True, "datasource": ref("graphite-wm")}
        ],
        {},
        None,
    ),
    # #556: the bridge's JSON and CSV API, read by the Infinity data source.
    (
        "infinity",
        "Infinity JSON",
        "infinity-wm",
        lambda sc, panel: infinity("json", sc),
        {},
        OPTICAL_LEVELS,
    ),
    (
        "infinity-csv",
        "Infinity CSV",
        "infinity-wm",
        lambda sc, panel: infinity("csv", sc),
        {},
        OPTICAL_LEVELS,
    ),
    # Loki: the bridge's log lines, turned back into series by a metric query;
    # the legend names each series, as Prometheus' does.
    (
        "loki",
        "Loki",
        "loki-wm",
        lambda sc, panel: [
            {
                "refId": "A",
                "datasource": ref("loki-wm"),
                "queryType": "range",
                "expr": logql(sc),
                "legendFormat": "{{series}}",
            }
        ],
        {},
        OPTICAL_LEVELS,
    ),
    ("victoriametrics", "VictoriaMetrics", "victoria-wm", prometheus_compatible("victoria-wm"), {}, OPTICAL_LEVELS),
    ("mimir", "Mimir", "mimir-wm", prometheus_compatible("mimir-wm"), {}, OPTICAL_LEVELS),
    # InfluxDB 3: SQL averaged into $__dateBin intervals. Below a 1 s interval
    # Grafana writes `interval '0 second'` and the query returns nothing, so the
    # panel's minimum interval is the bridge's 5 s; Max data points bounds the
    # rows on long ranges.
    (
        "influxdb3",
        "InfluxDB 3",
        "influxdb3-wm",
        lambda sc, panel: [
            {
                "refId": "A",
                "datasource": ref("influxdb3-wm"),
                "editorMode": "code",
                "format": "time_series",
                "rawQuery": True,
                "rawSql": sql_influxdb3(sc),
            }
        ],
        {"maxDataPoints": 300, "interval": "5s"},
        OPTICAL_LEVELS,
    ),
]


# Derived series, by scenario and data source: extra targets that compute,
# under the Prometheus legend's name, what the Prometheus dashboard computes
# in PromQL. Use case 17 in website/docs/guide/use-cases.md shows them; keep
# the two in step.
def flux_sfp(other, value, name, window_fn, combine=""):
    # RX and one DOM threshold per transceiver, pivoted side by side; a row
    # with only one of the two has no value. combine: steps that merge the
    # resulting rows per series and time, ahead of the final grouping.
    return (
        'import "strings"\n\n'
        'from(bucket: "wm")\n'
        "  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)\n"
        '  |> filter(fn: (r) => r._measurement == "wm_optical" and r.scenario == "sfp")\n'
        f'  |> filter(fn: (r) => strings.hasPrefix(v: r.series, prefix: "RX ") or strings.hasPrefix(v: r.series, prefix: "{other} "))\n'
        f"  |> aggregateWindow(every: v.windowPeriod, fn: {window_fn}, createEmpty: false)\n"
        '  |> map(fn: (r) => ({_time: r._time, _value: r._value, reading: strings.split(v: r.series, t: " ")[0],\n'
        f'      transceiver: strings.trimPrefix(v: strings.trimPrefix(v: r.series, prefix: "RX "), prefix: "{other} ")}}))\n'
        '  |> group(columns: ["transceiver"])\n'
        '  |> pivot(rowKey: ["_time"], columnKey: ["reading"], valueColumn: "_value")\n'
        f"  |> filter(fn: (r) => exists r.RX and exists r.{other})\n"
        f'  |> map(fn: (r) => ({{_time: r._time, _field: "value", _value: {value}, series: {name}}}))\n'
        f"{combine}"
        '  |> group(columns: ["_field", "series"])'
    )


FLUX_MARGIN = flux_sfp("WARN", "r.RX - r.WARN", '"MARGIN " + r.transceiver', "mean")
# The worse end of each link: the lowest of its two transceivers' 1 or 0 at
# each time. Both ends already share the windows' times; a second
# aggregateWindow would stamp each window's minimum one window later.
FLUX_DOM = (
    flux_sfp(
        "ALARM",
        "if r.RX > r.ALARM then 1.0 else 0.0",
        '"DOM " + strings.split(v: r.transceiver, t: " ")[0]',
        "min",
        '  |> group(columns: ["_field", "series", "_time"])\n  |> min()\n',
    )
    + '\n  |> sort(columns: ["_time"])'
)

# The SQL table has one row per reading, all of a bridge cycle's rows at the
# same time, so the margin is a self-join of each RX row with its threshold.
PG_MARGIN = (
    "SELECT rx.\"time\", rx.value - warn.value AS value, 'MARGIN ' || substr(rx.series, 4) AS metric\n"
    "FROM wm_optical rx\n"
    "JOIN wm_optical warn ON warn.\"time\" = rx.\"time\" AND warn.scenario = rx.scenario\n"
    "  AND warn.series = 'WARN ' || substr(rx.series, 4)\n"
    "WHERE $__timeFilter(rx.\"time\") AND rx.scenario = 'sfp' AND rx.series LIKE 'RX %'\n"
    "ORDER BY 1"
)
PG_DOM = (
    "SELECT rx.\"time\", min(CASE WHEN rx.value > alarm.value THEN 1 ELSE 0 END) AS value,\n"
    "  'DOM ' || split_part(rx.series, ' ', 2) AS metric\n"
    "FROM wm_optical rx\n"
    "JOIN wm_optical alarm ON alarm.\"time\" = rx.\"time\" AND alarm.scenario = rx.scenario\n"
    "  AND alarm.series = 'ALARM ' || substr(rx.series, 4)\n"
    "WHERE $__timeFilter(rx.\"time\") AND rx.scenario = 'sfp' AND rx.series LIKE 'RX %'\n"
    "GROUP BY 1, 3\n"
    "ORDER BY 1"
)
MY_MARGIN = (
    "SELECT rx.`time`, rx.value - warn.value AS value, CONCAT('MARGIN ', SUBSTRING(rx.series, 4)) AS metric\n"
    "FROM wm_optical rx\n"
    "JOIN wm_optical warn ON warn.`time` = rx.`time` AND warn.scenario = rx.scenario\n"
    "  AND warn.series = CONCAT('WARN ', SUBSTRING(rx.series, 4))\n"
    "WHERE $__timeFilter(rx.`time`) AND rx.scenario = 'sfp' AND rx.series LIKE 'RX %'\n"
    "ORDER BY 1"
)
MY_DOM = (
    "SELECT rx.`time`, MIN(CASE WHEN rx.value > alarm.value THEN 1 ELSE 0 END) AS value,\n"
    "  CONCAT('DOM ', SUBSTRING_INDEX(SUBSTRING_INDEX(rx.series, ' ', 2), ' ', -1)) AS metric\n"
    "FROM wm_optical rx\n"
    "JOIN wm_optical alarm ON alarm.`time` = rx.`time` AND alarm.scenario = rx.scenario\n"
    "  AND alarm.series = CONCAT('ALARM ', SUBSTRING(rx.series, 4))\n"
    "WHERE $__timeFilter(rx.`time`) AND rx.scenario = 'sfp' AND rx.series LIKE 'RX %'\n"
    "GROUP BY 1, 3\n"
    "ORDER BY 1"
)


def es_terms(id_, field, size):
    return {
        "id": id_,
        "type": "terms",
        "field": field,
        "settings": {"size": size, "order": "asc", "orderBy": "_term", "min_doc_count": "1"},
    }


ES_HISTOGRAM = {"id": "9", "type": "date_histogram", "field": "@timestamp", "settings": {"interval": "auto"}}
# Over the bridge's per-transceiver documents (bridge.py, DOC_FIELDS): bucket
# scripts on each transceiver's (margin) and each link's (status) buckets.
ES_MARGIN = {
    "query": "scenario:sfp AND _exists_:rx_dbm",
    "alias": "MARGIN {{term link.keyword}} {{term device.keyword}}",
    "metrics": [
        {"id": "1", "type": "avg", "field": "rx_dbm", "hide": True},
        {"id": "2", "type": "avg", "field": "rx_low_warn_dbm", "hide": True},
        {
            "id": "3",
            "type": "bucket_script",
            "pipelineVariables": [{"name": "rx", "pipelineAgg": "1"}, {"name": "warn", "pipelineAgg": "2"}],
            "settings": {"script": "params.rx - params.warn"},
        },
    ],
    "bucketAggs": [es_terms("4", "link.keyword", "50"), es_terms("5", "device.keyword", "10"), ES_HISTOGRAM],
}
ES_DOM = {
    "query": "scenario:sfp AND _exists_:rx_dbm",
    "alias": "DOM {{term link.keyword}}",
    "metrics": [
        # The lowest of Rx minus the low alarm, over both ends of the link.
        {
            "id": "1",
            "type": "min",
            "field": "rx_dbm",
            "hide": True,
            "settings": {"script": "doc['rx_dbm'].value - doc['rx_low_alarm_dbm'].value"},
        },
        {
            "id": "3",
            "type": "bucket_script",
            "pipelineVariables": [{"name": "over", "pipelineAgg": "1"}],
            "settings": {"script": "params.over > 0 ? 1 : 0"},
        },
    ],
    "bucketAggs": [es_terms("4", "link.keyword", "50"), ES_HISTOGRAM],
}



def graphite_sfp(reading):
    return f"seriesByTag('name=wm_optical', 'scenario=sfp', 'series=~^{reading}__')"


def graphite_minus(threshold, alias):
    """Each transceiver's Rx minus one of its DOM thresholds, renamed by
    alias from <link> (\\1) and <device> (\\2). groupByNodes adds each Rx and
    negated threshold pair by name. A second groupByNodes counts the readings
    in each point, 2 where both are in; removeBelowValue and offset make that
    1, and empty where it is less, and the sum is divided by it. So a point is
    empty unless both readings are in it, also when one series is missing
    altogether, which an xFilesFactor doesn't catch: that would read as the
    bare Rx."""
    pairs = (
        "group("
        f"aliasSub({graphite_sfp('RX')}, '^.*series=RX__(.*)__(.*)$', '\\1.\\2'), "
        f"aliasSub(scale({graphite_sfp(threshold)}, -1), '^.*series={threshold}__([^,]*)__([^,]*),.*$', '\\1.\\2'))"
    )
    return (
        f"aliasSub(divideSeriesLists(groupByNodes({pairs}, 'sum', 0, 1), "
        f"offset(removeBelowValue(groupByNodes({pairs}, 'count', 0, 1), 2), -1)), "
        f"'^divideSeries\\(([^.]*)\\.([^,]*),.*$', '{alias}')"
    )


GRAPHITE_MARGIN = graphite_minus("WARN", "MARGIN \\1 \\2")
# Hidden: per link, the lower of its two ends' Rx minus the low alarm.
GRAPHITE_LINK = "groupByNode(setXFilesFactor(" + graphite_minus("ALARM", "\\1.\\2") + ", 1), 0, 'min')"


def graphite_dom(link):
    """1 where the per-link query (#<its refId>) is above 0, 0 where it is
    not, and empty where it is empty: isNonNull(removeAboveValue(x, 0)) is 1
    at or below 0 and 0 elsewhere, empty points included, so it is turned
    round, and dividing by isNonNull(x) empties the points x has no value at
    (Graphite divides by zero as empty)."""
    return (
        f"aliasSub(divideSeriesLists(offset(scale(isNonNull(removeAboveValue({link}, 0)), -1), 1), isNonNull({link})), "
        "'^.*isNonNull\\(([^)]*)\\)\\)$', 'DOM \\1')"
    )


def graphite_dom_target(refs):
    # The status reads the hidden per-link query by its refId; Grafana saves
    # the query expanded as targetFull, which is what it runs.
    dom = graphite_dom(f"#{refs[1]}")
    return {"target": dom, "targetFull": dom.replace(f"#{refs[1]}", GRAPHITE_LINK), "textEditor": True}


DERIVED = {
    "sfp": {
        "influx": [{"query": FLUX_MARGIN}, {"query": FLUX_DOM}],
        "elastic": [{**ES_MARGIN, "timeField": "@timestamp"}, {**ES_DOM, "timeField": "@timestamp"}],
        "postgres": [{"rawSql": PG_MARGIN, "format": "time_series"}, {"rawSql": PG_DOM, "format": "time_series"}],
        "mysql": [{"rawSql": MY_MARGIN, "format": "time_series"}, {"rawSql": MY_DOM, "format": "time_series"}],
        "graphite": [
            {"target": GRAPHITE_MARGIN, "textEditor": True},
            {"target": GRAPHITE_LINK, "textEditor": True, "hide": True},
            graphite_dom_target,
        ],
    },
}


def derived_targets(scenario, suffix, ds_uid, first):
    """The DERIVED targets, lettered after the copy's first queries. An entry
    may be a function of the derived targets' refIds, for a target that
    refers to another (Graphite's #<refId>)."""
    extra = DERIVED.get(scenario, {}).get(suffix, [])
    refs = [chr(ord("A") + first + i) for i in range(len(extra))]
    return [
        {"refId": r, **(t(refs) if callable(t) else copy.deepcopy(t)), "datasource": ref(ds_uid)}
        for r, t in zip(refs, extra)
    ]


def over_time_modes(panel):
    """Legend prefix -> Value Display Mode, for the instant *_over_time targets."""
    modes = {}
    for t in panel.get("targets", []):
        m = OVER_TIME.match(t.get("expr", ""))
        if m and t.get("instant"):
            modes[t.get("legendFormat", "").split(" ")[0]] = m.group(1)
    return modes


def apply_modes(wm, modes):
    def mode_for(query):
        return modes.get((query or "").split(" ")[0])

    for link in wm.get("links", []):
        for metric in link.get("tooltipMetrics") or []:
            mode = mode_for(metric.get("queryA")) or mode_for(metric.get("queryZ"))
            if mode and "valueMappingMode" not in metric:
                metric["valueMappingMode"] = mode
    for node in wm.get("nodes", []):
        for metric in node.get("tooltipMetrics") or []:
            mode = mode_for(metric.get("query"))
            if mode and "valueMappingMode" not in metric:
                metric["valueMappingMode"] = mode
        if node.get("statusQuery") and "statusValueMappingMode" not in node:
            node["statusValueMappingMode"] = "last"


for src, scenario in SOURCES:
    base = json.load(open(f"grafana/dashboards/{src}"))
    for suffix, ds_title, ds_uid, targets, extra, only in DATASOURCES:
        if only is not None and src not in only:
            continue
        d = copy.deepcopy(base)
        d["uid"] = f"{base['uid']}-{suffix}"
        # The data source first: the breadcrumb and the dashboard list cut long
        # titles at the end, where a trailing "(InfluxDB)" would disappear.
        d["title"] = f"{ds_title} · {base['title']}"
        # One tag per data source: both Infinity copies share "infinity".
        tag = "infinity" if ds_title.startswith("Infinity") else ds_title.lower().replace(" ", "")
        d["tags"] = [*base.get("tags", []), tag]
        for p in d["panels"]:
            if "weathermap" not in p.get("type", ""):
                continue
            apply_modes(p["options"]["weathermap"], over_time_modes(p))
            p["datasource"] = ref(ds_uid)
            p["targets"] = targets(scenario, p)
            p["targets"] += derived_targets(scenario, suffix, ds_uid, len(p["targets"]))
            p.update(copy.deepcopy(extra))
            p.update(copy.deepcopy(OVERRIDES.get((src, suffix), {})))
        name = f"{d['uid']}.json"
        with open(f"grafana/dashboards/{name}", "w") as f:
            json.dump(d, f, indent=2)
            f.write("\n")
        print("wrote", name)
