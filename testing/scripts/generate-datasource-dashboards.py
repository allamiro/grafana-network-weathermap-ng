#!/usr/bin/env python3
"""Generate the per-datasource variants of the WAN Utilization demo dashboard
(#253): InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite, and
(#556) Infinity (JSON and CSV), Loki, VictoriaMetrics, Mimir and InfluxDB 3.

The weathermap binds series by display name, and the bridge tags every
sample with the exact display names the Prometheus dashboards use — so the
weathermap options copy over VERBATIM: same diagram, same bindings, only
the targets (and, for Influx, one rename transformation) differ.

Run from testing/:  python3 scripts/generate-datasource-dashboards.py
"""
import copy
import json

SRC = "grafana/dashboards/wm-wan-utilization.json"

base = json.load(open(SRC))


# Each panel and query names its data source by the uid it is provisioned
# with (testing/grafana/provisioning/datasources/), with its type. A public
# dashboard runs its queries on the server from the saved JSON, which can't
# look a data source up by name (#578).
DS_TYPES = {
    "influxdb-wm": "influxdb",
    "elastic-wm": "elasticsearch",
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


def make(uid: str, title: str, ds_uid: str, targets, transformations=None, max_data_points=None, interval=None):
    d = copy.deepcopy(base)
    d["uid"] = uid
    d["title"] = title
    for p in d["panels"]:
        if "weathermap" not in p.get("type", ""):
            continue
        p["datasource"] = ref(ds_uid)
        # A function of the source panel: the Prometheus-compatible copies keep
        # its queries.
        p["targets"] = targets(p) if callable(targets) else targets
        if transformations:
            p["transformations"] = transformations
        if max_data_points:
            p["maxDataPoints"] = max_data_points
        if interval:
            p["interval"] = interval
    return d


FLUX = (
    'from(bucket: "wm")\n'
    "  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)\n"
    '  |> filter(fn: (r) => r._measurement == "wm")\n'
    "  |> aggregateWindow(every: v.windowPeriod, fn: mean, createEmpty: false)"
)

influx = make(
    "wm-wan-influx",
    "WAN Demo — Utilization (InfluxDB)",
    "influxdb-wm",
    [{"refId": "A", "query": FLUX, "datasource": ref("influxdb-wm")}],
    # With a single label per frame Grafana displays `value <series>` —
    # strip the field-name prefix so the copied weathermap bindings match.
    [{"id": "renameByRegex", "options": {"regex": "^value (.*)$", "renamePattern": "$1"}}],
)

elastic = make(
    "wm-wan-elastic",
    "WAN Demo — Utilization (Elasticsearch)",
    "elastic-wm",
    [
        {
            "refId": "A",
            "query": "*",
            "timeField": "@timestamp",
            "datasource": ref("elastic-wm"),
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
    # ES frames are already named exactly by the series term. maxDataPoints
    # is capped: series x histogram buckets must stay under ES's 65536-bucket
    # search limit. Grafana rounds the interval (range / maxDataPoints) down
    # to a round step, which can almost double the bucket count: 120 points
    # give at most ~240 buckets, and 243 series x 241 ~= 58k. 250 points broke
    # at every range from 5m to 24h.
    max_data_points=120,
)

zabbix = make(
    "wm-wan-zabbix",
    "WAN Demo — Utilization (Zabbix)",
    "zabbix-wm",
    [
        {
            "refId": "A",
            "datasource": ref("zabbix-wm"),
            "queryType": "0",
            "group": {"filter": "WM"},
            "host": {"filter": "wm-sim"},
            "application": {"filter": ""},
            "itemTag": {"filter": ""},
            "item": {"filter": "/.*/"},
            "functions": [],
            "options": {
                "showDisabledItems": False,
                "skipEmptyValues": False,
                # Alignment merges all series into ONE wide frame, which binds
                # only its first field in the panel's per-frame mapping (#259).
                "disableDataAlignment": True,
                "useZabbixValueMapping": False,
            },
        }
    ],
    # Zabbix item names ARE the series display names — no transformation.
)

# SQL: one row per (time, series, value); Grafana's "Time series" format uses
# the column aliased `metric` as the series name, so the copied weathermap
# bindings match the series display names verbatim — no transformation needed.
SQL = (
    'SELECT "time", value, series AS metric\n'
    "FROM wm_metrics\n"
    "WHERE $__timeFilter(\"time\")\n"
    'ORDER BY "time"'
)
# MySQL/MariaDB quotes identifiers with backticks, not double quotes.
SQL_MY = (
    "SELECT `time`, value, series AS metric\n"
    "FROM wm_metrics\n"
    "WHERE $__timeFilter(`time`)\n"
    "ORDER BY `time`"
)

postgres = make(
    "wm-wan-postgres",
    "WAN Demo — Utilization (PostgreSQL)",
    "postgres-wm",
    [{"refId": "A", "rawSql": SQL, "format": "time_series",
      "datasource": ref("postgres-wm")}],
)

mysql = make(
    "wm-wan-mysql",
    "WAN Demo — Utilization (MySQL)",
    "mysql-wm",
    [{"refId": "A", "rawSql": SQL_MY, "format": "time_series",
      "datasource": ref("mysql-wm")}],
)

# Graphite (#462): the bridge writes tagged series `wm;series=<name>` with each
# space sent as `__` (the plaintext protocol splits on whitespace).
# aliasByTags names every series by its tag value and aliasSub turns `__` back
# into spaces, so the display names match the copied bindings verbatim.
GRAPHITE = "aliasSub(aliasByTags(seriesByTag('name=wm'), 'series'), '__', ' ')"

graphite = make(
    "wm-wan-graphite",
    "WAN Demo — Utilization (Graphite)",
    "graphite-wm",
    [{"refId": "A", "target": GRAPHITE, "textEditor": True,
      "datasource": ref("graphite-wm")}],
)

# Infinity (#556): the bridge serves the same samples as a controller-style
# REST API (testing/bridge/bridge.py), in JSON and in CSV. Typing the columns
# turns the epoch-ms number into the time field, and the Time series format
# makes one wide frame with a field per series, labelled by it. Grafana shows a
# field named `Value` by its label alone, so the value column is named that.
def infinity(kind, scenario):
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


infinity_json = make(
    "wm-wan-infinity",
    "WAN Demo — Utilization (Infinity JSON)",
    "infinity-wm",
    infinity("json", "wan"),
)

infinity_csv = make(
    "wm-wan-infinity-csv",
    "WAN Demo — Utilization (Infinity CSV)",
    "infinity-wm",
    infinity("csv", "wan"),
)

# Loki (#556): the bridge pushes one logfmt line per sample. A metric query
# turns the lines back into series, one per `series` value, and the legend
# names them; without it Grafana shows `{series="..."}`.
def loki(scenario):
    return [
        {
            "refId": "A",
            "datasource": ref("loki-wm"),
            "queryType": "range",
            "expr": (
                f'avg_over_time({{job="wm-bridge", scenario="{scenario}"}} | logfmt | unwrap value'
                ' | __error__="" [$__auto]) by (series)'
            ),
            "legendFormat": "{{series}}",
        }
    ]


loki_wan = make("wm-wan-loki", "WAN Demo — Utilization (Loki)", "loki-wm", loki("wan"))


# VictoriaMetrics and Mimir (#556) answer PromQL through Grafana's Prometheus
# data source, so their copies keep the Prometheus queries and legends.
def prometheus_compatible(ds_uid):
    return lambda panel: [{**t, "datasource": ref(ds_uid)} for t in panel["targets"]]


victoriametrics = make(
    "wm-wan-victoriametrics",
    "WAN Demo — Utilization (VictoriaMetrics)",
    "victoria-wm",
    prometheus_compatible("victoria-wm"),
)

mimir = make("wm-wan-mimir", "WAN Demo — Utilization (Mimir)", "mimir-wm", prometheus_compatible("mimir-wm"))


# InfluxDB 3 (#556): SQL over the same line protocol as InfluxDB 2, averaged
# into $__dateBin intervals. Time series format pivots the rows into one wide
# frame with a `Value` field per series. The panel's minimum interval keeps
# $__dateBin at 1 s or more: below that Grafana writes `interval '0 second'` and
# the query returns nothing. Max data points bounds the rows on long ranges.
def influxdb3(table, scenario=None):
    where = "$__timeFilter(time)" + (f" AND scenario = '{scenario}'" if scenario else "")
    return [
        {
            "refId": "A",
            "datasource": ref("influxdb3-wm"),
            "editorMode": "code",
            "format": "time_series",
            "rawQuery": True,
            "rawSql": (
                'SELECT $__dateBin(time) AS time, series, avg(value) AS "Value"\n'
                f"FROM {table}\n"
                f"WHERE {where}\n"
                "GROUP BY 1, series\n"
                "ORDER BY 1"
            ),
        }
    ]


influx3 = make(
    "wm-wan-influxdb3",
    "WAN Demo — Utilization (InfluxDB 3 SQL)",
    "influxdb3-wm",
    influxdb3("wm"),
    max_data_points=300,
    interval="5s",
)

for name, d in (
    ("wm-wan-influx.json", influx), ("wm-wan-elastic.json", elastic),
    ("wm-wan-zabbix.json", zabbix), ("wm-wan-postgres.json", postgres),
    ("wm-wan-mysql.json", mysql), ("wm-wan-graphite.json", graphite),
    ("wm-wan-infinity.json", infinity_json), ("wm-wan-infinity-csv.json", infinity_csv),
    ("wm-wan-loki.json", loki_wan), ("wm-wan-victoriametrics.json", victoriametrics),
    ("wm-wan-mimir.json", mimir), ("wm-wan-influxdb3.json", influx3),
):
    json.dump(d, open(f"grafana/dashboards/{name}", "w"), indent=2)
    print("wrote", name)
