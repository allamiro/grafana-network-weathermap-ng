#!/usr/bin/env python3
"""Generate the per-datasource variants of the WAN Utilization demo dashboard
(#253): InfluxDB, Elasticsearch, Zabbix, PostgreSQL, MySQL and Graphite.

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
}


def ref(uid):
    return {"type": DS_TYPES[uid], "uid": uid}


def make(uid: str, title: str, ds_uid: str, targets, transformations=None, max_data_points=None):
    d = copy.deepcopy(base)
    d["uid"] = uid
    d["title"] = title
    for p in d["panels"]:
        if "weathermap" not in p.get("type", ""):
            continue
        p["datasource"] = ref(ds_uid)
        p["targets"] = targets
        if transformations:
            p["transformations"] = transformations
        if max_data_points:
            p["maxDataPoints"] = max_data_points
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

for name, d in (
    ("wm-wan-influx.json", influx), ("wm-wan-elastic.json", elastic),
    ("wm-wan-zabbix.json", zabbix), ("wm-wan-postgres.json", postgres),
    ("wm-wan-mysql.json", mysql), ("wm-wan-graphite.json", graphite),
):
    json.dump(d, open(f"grafana/dashboards/{name}", "w"), indent=2)
    print("wrote", name)
