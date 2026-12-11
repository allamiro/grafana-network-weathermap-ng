#!/usr/bin/env python3
"""Generate the per-datasource copies of the optical demo dashboards (#468),
FTTx/PON, optical receive power levels and the DWDM ring, and of the SD-WAN overlay
network scenario (#557), each on InfluxDB, Elasticsearch, Zabbix, PostgreSQL,
MySQL and Graphite. A scenario's static dashboard gets no copies: it differs
from the animated one only in the animation switch, which doesn't touch how a
data source's series are read.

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
    ("wm-sdwan-overlay.json", "sdwan"),
]

# Panel settings for one dashboard's copy on one data source, over the data
# source's own (DATASOURCES below). Elasticsearch: series x histogram buckets
# must stay under its 65536-bucket search limit, and the SD-WAN overlay demo writes
# 212 series (212 x (2 x 120 + 1) ~= 51k).
OVERRIDES = {
    ("wm-sdwan-overlay.json", "elastic"): {"maxDataPoints": 120},
}

OVER_TIME = re.compile(r"^\s*(max|min)_over_time\(")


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


# suffix, title, datasource uid, targets(scenario), extra panel settings
DATASOURCES = [
    (
        "influx",
        "InfluxDB",
        "influxdb-wm",
        lambda sc: [{"refId": "A", "query": flux(sc), "datasource": {"uid": "influxdb-wm"}}],
        {"transformations": [{"id": "renameByRegex", "options": {"regex": "^value (.*)$", "renamePattern": "$1"}}]},
    ),
    (
        "elastic",
        "Elasticsearch",
        "elastic-wm-optical",
        lambda sc: [
            {
                "refId": "A",
                "query": f"scenario:{sc}",
                "timeField": "@timestamp",
                "datasource": {"uid": "elastic-wm-optical"},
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
    ),
    (
        "zabbix",
        "Zabbix",
        "zabbix-wm",
        lambda sc: [
            {
                "refId": "A",
                "datasource": {"uid": "zabbix-wm"},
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
    ),
    (
        "postgres",
        "PostgreSQL",
        "postgres-wm",
        lambda sc: [
            {"refId": "A", "rawSql": sql_pg(sc), "format": "time_series", "datasource": {"uid": "postgres-wm"}}
        ],
        {},
    ),
    (
        "mysql",
        "MySQL",
        "mysql-wm",
        lambda sc: [{"refId": "A", "rawSql": sql_my(sc), "format": "time_series", "datasource": {"uid": "mysql-wm"}}],
        {},
    ),
    (
        "graphite",
        "Graphite",
        "graphite-wm",
        lambda sc: [
            {"refId": "A", "target": graphite(sc), "textEditor": True, "datasource": {"uid": "graphite-wm"}}
        ],
        {},
    ),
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
    for suffix, ds_title, ds_uid, targets, extra in DATASOURCES:
        d = copy.deepcopy(base)
        d["uid"] = f"{base['uid']}-{suffix}"
        # The data source first: the breadcrumb and the dashboard list cut long
        # titles at the end, where a trailing "(InfluxDB)" would disappear.
        d["title"] = f"{ds_title} · {base['title']}"
        d["tags"] = [*base.get("tags", []), ds_title.lower()]
        for p in d["panels"]:
            if "weathermap" not in p.get("type", ""):
                continue
            apply_modes(p["options"]["weathermap"], over_time_modes(p))
            p["datasource"] = {"uid": ds_uid}
            p["targets"] = targets(scenario)
            p.update(copy.deepcopy(extra))
            p.update(copy.deepcopy(OVERRIDES.get((src, suffix), {})))
        name = f"{d['uid']}.json"
        with open(f"grafana/dashboards/{name}", "w") as f:
            json.dump(d, f, indent=2)
            f.write("\n")
        print("wrote", name)
