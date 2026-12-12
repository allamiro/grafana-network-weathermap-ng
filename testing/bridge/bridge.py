#!/usr/bin/env python3
"""Forward the simulator's Prometheus metrics to every demo datasource.

Scrapes the exporter's /metrics every INTERVAL seconds, computes the same
series display names the Prometheus demo dashboards use in their legends,
and writes identical values to:
  - InfluxDB 2.x  (line protocol, measurement "wm", tag "series")
  - Elasticsearch (bulk index wm-metrics: @timestamp, series, value)
  - Zabbix        (trapper items on host wm-sim, named by series)
  - PostgreSQL / MySQL (table wm_metrics: time, series, value)
  - Graphite      (carbon plaintext, tagged series wm;series=<name>)
  - Loki          (one logfmt line per sample, stream {job="wm-bridge", scenario="wan"})
  - InfluxDB 3    (the InfluxDB 2 line protocol, database "wm", read with SQL)
and serves them itself, as JSON and CSV, for the Infinity data source (see
"Infinity" below). VictoriaMetrics and Mimir read the exporter directly.

One source of truth -> every datasource in sync, so the per-datasource demo
dashboards render the same map from the same numbers.

The optical demos' series (#468), and the network scenarios' (#557: the
leaf-spine fabric, the SD-WAN overlay, the MPLS core, the internet exchange
and the hybrid cloud), go to a sink of their own in every backend, tagged with
their scenario, so the WAN dashboards' "every series" queries read exactly
what they did before:
  - InfluxDB      measurement "wm_optical", tags "scenario" and "series"
  - Elasticsearch index wm-optical (@timestamp, scenario, series, value)
                  and one document per SFP transceiver or DWDM span direction and
                  poll, holding its readings as fields (DOC_FIELDS)
  - Zabbix        one host per scenario: wm-pon, wm-dwdm, wm-sfp, wm-wireless,
                  wm-leafspine, wm-sdwan, wm-mpls, wm-ix, wm-cloud
                  (wm-sfp also has calculated items, ZBX_CALCULATED)
  - PostgreSQL / MySQL table wm_optical (time, scenario, series, value)
  - Graphite      wm_optical;scenario=<scenario>;series=<name>
  - Loki          stream {job="wm-bridge", scenario="<scenario>"}
  - InfluxDB 3    measurement "wm_optical", as on InfluxDB 2
  - Infinity      ?scenario=<scenario>
"""
import json
import os
import re
import time
import urllib.request

EXPORTER = os.environ.get("EXPORTER_URL", "http://exporter:8080/metrics")
INFLUX = os.environ.get("INFLUX_URL", "http://influxdb:8086")
INFLUX_TOKEN = os.environ.get("INFLUX_TOKEN", "wm-token")
ES = os.environ.get("ES_URL", "http://elasticsearch:9200")
ZABBIX_API = os.environ.get("ZABBIX_API", "http://zabbix-web:8080/api_jsonrpc.php")
ZABBIX_SERVER = os.environ.get("ZABBIX_SERVER", "zabbix-server")
ZABBIX_PORT = int(os.environ.get("ZABBIX_PORT", "10051"))
ZABBIX_HOST = "wm-sim"
# SQL sinks (#297): the same samples land in a wm_metrics(time, series, value)
# table in both PostgreSQL and MySQL so their Grafana datasources render the
# identical map. Pure-Python drivers (pg8000 / pymysql) keep the image simple.
PG_HOST = os.environ.get("PG_HOST", "postgres-wm")
PG_PORT = int(os.environ.get("PG_PORT", "5432"))
PG_DB = os.environ.get("PG_DB", "wm")
PG_USER = os.environ.get("PG_USER", "wm")
PG_PASSWORD = os.environ.get("PG_PASSWORD", "wm")
MYSQL_HOST = os.environ.get("MYSQL_HOST", "mysql-wm")
MYSQL_PORT = int(os.environ.get("MYSQL_PORT", "3306"))
MYSQL_DB = os.environ.get("MYSQL_DB", "wm")
MYSQL_USER = os.environ.get("MYSQL_USER", "wm")
MYSQL_PASSWORD = os.environ.get("MYSQL_PASSWORD", "wm")
# Keep the demo tables bounded (rolling window, like Influx/ES retention).
SQL_RETENTION_MIN = int(os.environ.get("SQL_RETENTION_MIN", "180"))
INTERVAL = float(os.environ.get("INTERVAL", "5"))

LINE = re.compile(r'^(\w+)\{([^}]*)\}\s+([-0-9.e+]+)$')
LABEL = re.compile(r'(\w+)="([^"]*)"')

# metric family -> display-name formula (must mirror the Prometheus
# dashboards' legendFormat strings).
SERIES = {
    "wm_link_bps": lambda l: f"{l.get('link','')} {l.get('direction','')}",
    "wm_device_status": lambda l: f"STATUS {l.get('device','')}",
    "wm_latency_ms": lambda l: f"LAT {l.get('device','')}",
    "wm_packet_loss_pct": lambda l: f"LOSS {l.get('device','')}",
    "wm_link_errors": lambda l: f"ERR {l.get('link','')}",
    "wm_link_discards": lambda l: f"DISC {l.get('link','')}",
    "wm_link_status": lambda l: f"LINK {l.get('link','')}",
    "wm_bandwidth_data": lambda l: f"BW {l.get('link','')} {l.get('type','')}".rstrip(),
}

# Optical demo families (#468): metric family -> (scenario, display-name
# formula). The formulas mirror the legendFormat strings of the scenario's
# Prometheus dashboards; the FTTx and optical-levels demos share "pon".
OPTICAL = {
    "wm_pon_bps": ("pon", lambda l: f"{l.get('link','')} {l.get('direction','')}"),
    "wm_pon_link_status": ("pon", lambda l: f"LINK {l.get('link','')}"),
    "wm_pon_rx_dbm": ("pon", lambda l: f"RX {l.get('onu','')}"),
    "wm_pon_onu_status": ("pon", lambda l: f"STATUS {l.get('onu','')}"),
    "wm_dwdm_tx_dbm": ("dwdm", lambda l: f"TX {l.get('span','')} {l.get('direction','')}"),
    "wm_dwdm_rx_dbm": ("dwdm", lambda l: f"RX {l.get('span','')} {l.get('direction','')}"),
    "wm_dwdm_span_loss_db": ("dwdm", lambda l: f"LOSS {l.get('span','')} {l.get('direction','')}"),
    "wm_dwdm_osnr_db": ("dwdm", lambda l: f"OSNR {l.get('span','')} {l.get('direction','')}"),
    "wm_dwdm_prefec_ber": ("dwdm", lambda l: f"BER {l.get('span','')} {l.get('direction','')}"),
    "wm_dwdm_q_db": ("dwdm", lambda l: f"Q {l.get('span','')} {l.get('direction','')}"),
    "wm_dwdm_span_status": ("dwdm", lambda l: f"LOS {l.get('span','')}"),
    # SFP DOM demo: each transceiver's readings and its own DOM thresholds.
    # The receive margin (RX - WARN) and the out-of-DOM status (RX against
    # ALARM) are computed by each data source's own query, as the Prometheus
    # dashboard computes them in PromQL; on Zabbix, by calculated items (see
    # ZBX_CALCULATED).
    "wm_sfp_rx_dbm": ("sfp", lambda l: f"RX {l.get('link','')} {l.get('device','')}"),
    "wm_sfp_tx_dbm": ("sfp", lambda l: f"TX {l.get('link','')} {l.get('device','')}"),
    "wm_sfp_bias_ma": ("sfp", lambda l: f"BIAS {l.get('link','')} {l.get('device','')}"),
    "wm_sfp_temp_c": ("sfp", lambda l: f"TEMP {l.get('link','')} {l.get('device','')}"),
    "wm_sfp_rx_low_warn_dbm": ("sfp", lambda l: f"WARN {l.get('link','')} {l.get('device','')}"),
    "wm_sfp_rx_low_alarm_dbm": ("sfp", lambda l: f"ALARM {l.get('link','')} {l.get('device','')}"),
    # Wireless backhaul demo.
    "wm_mw_rsl_dbm": ("wireless", lambda l: f"RSL {l.get('link','')} {l.get('device','')}"),
    "wm_mw_link_status": ("wireless", lambda l: f"SYNC {l.get('link','')}"),
    "wm_mw_snr_db": ("wireless", lambda l: f"SNR {l.get('link','')} {l.get('device','')}"),
    "wm_mw_modulation_qam": ("wireless", lambda l: f"MOD {l.get('link','')} {l.get('device','')}"),
    "wm_mw_capacity_mbps": ("wireless", lambda l: f"CAP {l.get('link','')} {l.get('device','')}"),
    "wm_mw_tx_dbm": ("wireless", lambda l: f"TX {l.get('link','')} {l.get('device','')}"),
    # The leaf-spine fabric (#557) shares the scenario sinks.
    "wm_ls_link_bps": ("leafspine", lambda l: f"{l.get('link','')} {l.get('direction','')}"),
    "wm_ls_link_status": ("leafspine", lambda l: f"LINK {l.get('link','')}"),
    "wm_ls_link_errors": ("leafspine", lambda l: f"ERR {l.get('link','')}"),
    "wm_ls_link_discards": ("leafspine", lambda l: f"DISC {l.get('link','')} {l.get('direction','')}"),
    "wm_ls_lag_capacity_bps": ("leafspine", lambda l: f"CAP {l.get('link','')}"),
    "wm_ls_lag_members_up": ("leafspine", lambda l: f"MEMBERS {l.get('link','')}"),
    "wm_ls_lag_status": ("leafspine", lambda l: f"BUNDLE {l.get('link','')}"),
    "wm_ls_lag_member_bps": ("leafspine", lambda l: f"MEMBER {l.get('link','')} {l.get('member','')} {l.get('direction','')}"),
    "wm_ls_device_status": ("leafspine", lambda l: f"STATUS {l.get('device','')}"),
    "wm_ls_bgp_peers_up": ("leafspine", lambda l: f"BGP {l.get('device','')}"),
    # SD-WAN overlay demo (#557).
    "wm_sdwan_tunnel_bps": ("sdwan", lambda l: f"{l.get('tunnel','')} {l.get('direction','')}"),
    "wm_sdwan_tunnel_latency_ms": ("sdwan", lambda l: f"LAT {l.get('tunnel','')} {l.get('direction','')}"),
    "wm_sdwan_tunnel_loss_pct": ("sdwan", lambda l: f"LOSS {l.get('tunnel','')} {l.get('direction','')}"),
    "wm_sdwan_tunnel_jitter_ms": ("sdwan", lambda l: f"JIT {l.get('tunnel','')} {l.get('direction','')}"),
    "wm_sdwan_tunnel_sla_class": ("sdwan", lambda l: f"SLA {l.get('tunnel','')} {l.get('direction','')}"),
    "wm_sdwan_tunnel_up": ("sdwan", lambda l: f"BFD {l.get('tunnel','')}"),
    "wm_sdwan_link_bps": ("sdwan", lambda l: f"{l.get('link','')} {l.get('direction','')}"),
    "wm_sdwan_link_up": ("sdwan", lambda l: f"LINK {l.get('link','')}"),
    "wm_sdwan_tunnels_up": ("sdwan", lambda l: f"TUNNELS {l.get('device','')}"),
    # MPLS core demo (#557).
    "wm_mpls_link_bps": ("mpls", lambda l: f"{l.get('link','')} {l.get('direction','')}"),
    "wm_mpls_link_up": ("mpls", lambda l: f"LINK {l.get('link','')}"),
    "wm_mpls_link_discards_pps": ("mpls", lambda l: f"DISC {l.get('link','')} {l.get('direction','')}"),
    "wm_mpls_link_lsps": ("mpls", lambda l: f"LSPS {l.get('link','')} {l.get('direction','')}"),
    "wm_mpls_lsp_bps": ("mpls", lambda l: f"LSP {l.get('lsp','')} {l.get('path','')}"),
    "wm_mpls_device_up": ("mpls", lambda l: f"STATUS {l.get('device','')}"),
    # Internet exchange demo (#557).
    "wm_ix_link_bps": ("ix", lambda l: f"{l.get('link','')} {l.get('direction','')}"),
    "wm_ix_link_up": ("ix", lambda l: f"LINK {l.get('link','')}"),
    "wm_ix_link_discards_pps": ("ix", lambda l: f"DISC {l.get('link','')} {l.get('direction','')}"),
    "wm_ix_bgp_prefixes": ("ix", lambda l: f"PFX {l.get('session','')} {l.get('direction','')}"),
    "wm_ix_bgp_up": ("ix", lambda l: f"BGP {l.get('session','')}"),
    "wm_ix_bgp_state": ("ix", lambda l: f"STATE {l.get('session','')}"),
    # The hybrid cloud (#557) shares the scenario sinks.
    "wm_cloud_link_bps": ("cloud", lambda l: f"{l.get('link','')} {l.get('direction','')}"),
    "wm_cloud_link_status": ("cloud", lambda l: f"LINK {l.get('link','')}"),
    "wm_cloud_path_latency_ms": ("cloud", lambda l: f"LAT {l.get('link','')}"),
    "wm_cloud_path_loss_pct": ("cloud", lambda l: f"LOSS {l.get('link','')}"),
    "wm_cloud_path_jitter_ms": ("cloud", lambda l: f"JITTER {l.get('link','')}"),
    "wm_cloud_path_sla_status": ("cloud", lambda l: f"PATH {l.get('link','')}"),
    "wm_cloud_bgp_prefixes": ("cloud", lambda l: f"PFX {l.get('link','')}"),
    "wm_cloud_tgw_noroute_drops_pps": ("cloud", lambda l: f"NOROUTE {l.get('device','')}"),
    "wm_cloud_nat_active_connections": ("cloud", lambda l: f"CONN {l.get('device','')}"),
    "wm_cloud_nat_port_alloc_errors": ("cloud", lambda l: f"PORTERR {l.get('device','')}"),
}
OPTICAL_MEASUREMENT = "wm_optical"  # InfluxDB measurement, SQL table, Graphite name
OPTICAL_INDEX = "wm-optical"  # Elasticsearch index

# Elasticsearch also gets the readings that derived values are computed from
# as one document per transceiver (SFP) or span direction (DWDM) and poll, the
# way a collector such as Metricbeat or Logstash indexes them: for example
# {"scenario": "sfp", "link": ..., "device": ..., "rx_dbm": ..., ...}. A
# bucket script subtracts two metrics of the same bucket, so both readings
# must be in the same document: the SFP copy's margin and out-of-DOM status
# are bucket scripts over these, and use case 16's span loss recipe reads the
# DWDM ones. They have no "series" field, so the copies' every-series queries
# skip them. Metric family -> (scenario, the labels that name a document,
# field).
_SFP_DOC = ("sfp", ("link", "device"))
_DWDM_DOC = ("dwdm", ("span", "direction"))
DOC_FIELDS = {
    "wm_sfp_rx_dbm": (*_SFP_DOC, "rx_dbm"),
    "wm_sfp_tx_dbm": (*_SFP_DOC, "tx_dbm"),
    "wm_sfp_bias_ma": (*_SFP_DOC, "bias_ma"),
    "wm_sfp_temp_c": (*_SFP_DOC, "temp_c"),
    "wm_sfp_rx_low_warn_dbm": (*_SFP_DOC, "rx_low_warn_dbm"),
    "wm_sfp_rx_low_alarm_dbm": (*_SFP_DOC, "rx_low_alarm_dbm"),
    "wm_dwdm_tx_dbm": (*_DWDM_DOC, "tx_dbm"),
    "wm_dwdm_rx_dbm": (*_DWDM_DOC, "rx_dbm"),
}


def esc_tag(v: str) -> str:
    return v.replace("\\", "\\\\").replace(",", "\\,").replace(" ", "\\ ").replace("=", "\\=")


def post(url: str, data: bytes, headers: dict) -> int:
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=10) as r:
        return r.status


def scrape():
    """Return (WAN samples [(series, value)], optical samples [(scenario, series, value)],
    Elasticsearch documents [{"scenario", <labels>, <fields>}] (DOC_FIELDS))."""
    with urllib.request.urlopen(EXPORTER, timeout=10) as r:
        text = r.read().decode()
    out = []
    optical = []
    docs = {}
    for line in text.splitlines():
        if line.startswith("#"):
            continue
        m = LINE.match(line.strip())
        if not m:
            continue
        name, labelstr, value = m.groups()
        if name in SERIES:
            labels = dict(LABEL.findall(labelstr))
            out.append((SERIES[name](labels), float(value)))
        elif name in OPTICAL:
            scenario, formula = OPTICAL[name]
            labels = dict(LABEL.findall(labelstr))
            optical.append((scenario, formula(labels), float(value)))
            if name in DOC_FIELDS:
                doc_scenario, names, field = DOC_FIELDS[name]
                key = (doc_scenario, *(labels.get(n, "") for n in names))
                doc = docs.setdefault(key, {"scenario": doc_scenario, **{n: labels.get(n, "") for n in names}})
                doc[field] = float(value)
    return out, optical, list(docs.values())



# ---------------------------------------------------------------------------
# Zabbix (#256): seed a trapper host whose item NAMES are the exact series
# display names (the Zabbix datasource shows item names as series names, so
# the verbatim-map binding trick keeps working), then push values with the
# zabbix_sender wire protocol.

import socket
import struct


def zbx_api(method, params, token=None):
    body = {"jsonrpc": "2.0", "method": method, "params": params, "id": 1}
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(ZABBIX_API, data=json.dumps(body).encode(), headers=headers)
    with urllib.request.urlopen(req, timeout=30) as r:
        out = json.load(r)
    if "error" in out:
        raise RuntimeError(f"zabbix api {method}: {out['error']}")
    return out["result"]


def zbx_seed(series_names, host=ZABBIX_HOST):
    """Idempotently create hostgroup/host/trapper items; return series->key map."""
    token = zbx_api("user.login", {"username": "Admin", "password": "zabbix"})
    groups = zbx_api("hostgroup.get", {"filter": {"name": ["WM"]}}, token)
    gid = groups[0]["groupid"] if groups else zbx_api("hostgroup.create", {"name": "WM"}, token)["groupids"][0]
    hosts = zbx_api("host.get", {"filter": {"host": [host]}}, token)
    hid = hosts[0]["hostid"] if hosts else zbx_api(
        "host.create", {"host": host, "groups": [{"groupid": gid}]}, token
    )["hostids"][0]

    existing = {
        i["name"]: i["key_"]
        for i in zbx_api("item.get", {"hostids": hid, "output": ["name", "key_"]}, token)
    }
    used = set(existing.values())
    keys = {}
    to_create = []
    for n, name in enumerate(sorted(series_names)):
        if name in existing:
            keys[name] = existing[name]
            continue
        # A series that appears later (one absent at the first seed, e.g. a
        # DWDM reading during loss of signal) must not take a key in use.
        while f"wm.metric[{n:03d}]" in used:
            n += 1000
        key = f"wm.metric[{n:03d}]"
        used.add(key)
        keys[name] = key
        # type 2 = trapper, value_type 0 = float
        to_create.append({"name": name, "key_": key, "hostid": hid, "type": 2, "value_type": 0})
    if to_create:
        zbx_api("item.create", to_create, token)
        print(f"zabbix: created {len(to_create)} trapper items on {host}", flush=True)
    return keys


def zbx_send(keys, samples, host=ZABBIX_HOST):
    data = [
        {"host": host, "key": keys[name], "value": str(value)}
        for name, value in samples
        if name in keys
    ]
    payload = json.dumps({"request": "sender data", "data": data}).encode()
    packet = b"ZBXD\x01" + struct.pack("<Q", len(payload)) + payload
    with socket.create_connection((ZABBIX_SERVER, ZABBIX_PORT), timeout=10) as sock:
        sock.sendall(packet)
        header = sock.recv(13)
        (length,) = struct.unpack("<Q", header[5:13])
        resp = json.loads(sock.recv(length).decode())
    if "processed" not in resp.get("info", ""):
        raise RuntimeError(f"zabbix sender: {resp}")


def sfp_calculated(names):
    """The SFP host's calculated items: name -> formula over series names, each
    written {series} and replaced by last(//<its item key>) when created.
    MARGIN <link> <device> is the receive margin over the DOM low warning;
    DOM <link> is 1 while both ends receive more than their DOM low alarm,
    0 once either does not, as the Prometheus dashboard's
    min by (link) (wm_sfp_rx_dbm > bool wm_sfp_rx_low_alarm_dbm)."""
    out = {}
    ends = {}
    for n in sorted(names):
        if not n.startswith("RX "):
            continue
        rest = n[3:]
        if f"WARN {rest}" in names:
            out[f"MARGIN {rest}"] = f"{{RX {rest}}}-{{WARN {rest}}}"
        if f"ALARM {rest}" in names:
            ends.setdefault(rest.split(" ")[0], []).append(f"{{RX {rest}}}>{{ALARM {rest}}}")
    for link, terms in ends.items():
        out[f"DOM {link}"] = terms[0] if len(terms) == 1 else f"min({','.join(terms)})"
    return out


# Calculated items per optical host: what Zabbix computes itself from the
# trapper items, as a Zabbix user would (#468).
ZBX_CALCULATED = {"wm-sfp": sfp_calculated}


def zbx_seed_calculated(host, keys, formulas):
    """Idempotently create the host's calculated items (type 15) from
    {name: formula over {series}}, given the trapper items' series->key map."""
    token = zbx_api("user.login", {"username": "Admin", "password": "zabbix"})
    hid = zbx_api("host.get", {"filter": {"host": [host]}}, token)[0]["hostid"]
    existing = {
        i["name"]: i["key_"]
        for i in zbx_api("item.get", {"hostids": hid, "output": ["name", "key_"]}, token)
    }
    used = set(existing.values())
    to_create = []
    for n, (name, formula) in enumerate(sorted(formulas.items())):
        if name in existing:
            continue
        # As in zbx_seed: an item that appears later must not take a key in use.
        while f"wm.calc[{n:03d}]" in used:
            n += 1000
        key = f"wm.calc[{n:03d}]"
        used.add(key)
        params = re.sub(r"\{([^}]*)\}", lambda m: f"last(//{keys[m.group(1)]})", formula)
        to_create.append({
            "name": name, "key_": key, "hostid": hid,
            "type": 15, "value_type": 0, "delay": "5s", "params": params,
        })
    if to_create:
        zbx_api("item.create", to_create, token)
        print(f"zabbix: created {len(to_create)} calculated items on {host}", flush=True)


ZBX_KEYS = None  # populated once the API is reachable
# The scenarios' hosts (wm-pon, wm-dwdm, wm-sfp, ...), seeded again whenever a
# series shows up that has no item yet.
ZBX_OPTICAL_KEYS = {}
# Host -> the names of its calculated items known to exist. Kept apart from
# the trapper keys so that a failed item.create is retried the next cycle.
ZBX_CALCULATED_DONE = {}


def zbx_optical_write(host, host_samples):
    """Seed the host's trapper items (and calculated items, if it has any) as
    needed, then send its samples. A failure to create the calculated items
    does not hold up the samples: they are sent, and the creation retried the
    next cycle."""
    keys = ZBX_OPTICAL_KEYS.get(host)
    if keys is None or any(name not in keys for name, _ in host_samples):
        seeded = zbx_seed([name for name, _ in host_samples], host)
        keys = ZBX_OPTICAL_KEYS[host] = {**(keys or {}), **seeded}
    calc_error = None
    if host in ZBX_CALCULATED:
        formulas = ZBX_CALCULATED[host](set(keys))
        if not set(formulas) <= ZBX_CALCULATED_DONE.get(host, set()):
            try:
                zbx_seed_calculated(host, keys, formulas)
                ZBX_CALCULATED_DONE[host] = set(formulas)
            except Exception as e:
                calc_error = e
    zbx_send(keys, host_samples, host)
    if calc_error is not None:
        raise RuntimeError(f"calculated items on {host}: {calc_error}")


# ---------------------------------------------------------------------------
# SQL sinks (#297). One row per (time, series, value); Grafana queries it in
# "Time series" format with the series column as the metric label, so the
# copied weathermap bindings match by display name — same trick as the others.

import datetime

_pg_conn = None
_my_conn = None


def _reset_pg():
    global _pg_conn
    try:
        if _pg_conn is not None:
            _pg_conn.close()
    except Exception:
        pass
    _pg_conn = None


def _reset_my():
    global _my_conn
    try:
        if _my_conn is not None:
            _my_conn.close()
    except Exception:
        pass
    _my_conn = None


def pg_write(samples, optical, now):
    global _pg_conn
    import pg8000.native
    if _pg_conn is None:
        _pg_conn = pg8000.native.Connection(
            user=PG_USER, password=PG_PASSWORD, host=PG_HOST, port=PG_PORT, database=PG_DB
        )
        _pg_conn.run(
            "CREATE TABLE IF NOT EXISTS wm_metrics "
            "(time timestamptz NOT NULL, series text NOT NULL, value double precision)"
        )
        _pg_conn.run("CREATE INDEX IF NOT EXISTS wm_metrics_time_series ON wm_metrics (time, series)")
        _pg_conn.run(
            f"CREATE TABLE IF NOT EXISTS {OPTICAL_MEASUREMENT} "
            "(time timestamptz NOT NULL, scenario text NOT NULL, series text NOT NULL, value double precision)"
        )
        _pg_conn.run(f"CREATE INDEX IF NOT EXISTS {OPTICAL_MEASUREMENT}_scenario_time "
                     f"ON {OPTICAL_MEASUREMENT} (scenario, time)")
        # The retention DELETE filters on time alone.
        _pg_conn.run(f"CREATE INDEX IF NOT EXISTS {OPTICAL_MEASUREMENT}_time ON {OPTICAL_MEASUREMENT} (time)")
    for s, v in samples:
        _pg_conn.run("INSERT INTO wm_metrics (time, series, value) VALUES (:t, :s, :v)", t=now, s=s, v=v)
    for sc, s, v in optical:
        _pg_conn.run(f"INSERT INTO {OPTICAL_MEASUREMENT} (time, scenario, series, value) VALUES (:t, :c, :s, :v)",
                     t=now, c=sc, s=s, v=v)
    cut = now - datetime.timedelta(minutes=SQL_RETENTION_MIN)
    _pg_conn.run("DELETE FROM wm_metrics WHERE time < :cut", cut=cut)
    _pg_conn.run(f"DELETE FROM {OPTICAL_MEASUREMENT} WHERE time < :cut", cut=cut)


def my_write(samples, optical, now):
    global _my_conn
    import pymysql
    if _my_conn is None or not _my_conn.open:
        _my_conn = pymysql.connect(
            host=MYSQL_HOST, port=MYSQL_PORT, user=MYSQL_USER,
            password=MYSQL_PASSWORD, database=MYSQL_DB, autocommit=True
        )
        with _my_conn.cursor() as cur:
            cur.execute(
                "CREATE TABLE IF NOT EXISTS wm_metrics "
                "(time DATETIME(3) NOT NULL, series VARCHAR(255) NOT NULL, value DOUBLE, "
                "INDEX wm_time_series (time, series))"
            )
            cur.execute(
                f"CREATE TABLE IF NOT EXISTS {OPTICAL_MEASUREMENT} "
                "(time DATETIME(3) NOT NULL, scenario VARCHAR(32) NOT NULL, series VARCHAR(255) NOT NULL, "
                # (time) serves the retention DELETE, which filters on time alone.
                "value DOUBLE, INDEX wm_optical_scenario_time (scenario, time), INDEX wm_optical_time (time))"
            )
    cut = now - datetime.timedelta(minutes=SQL_RETENTION_MIN)
    with _my_conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO wm_metrics (time, series, value) VALUES (%s, %s, %s)",
            [(now, s, v) for s, v in samples],
        )
        if optical:
            cur.executemany(
                f"INSERT INTO {OPTICAL_MEASUREMENT} (time, scenario, series, value) VALUES (%s, %s, %s, %s)",
                [(now, sc, s, v) for sc, s, v in optical],
            )
        cur.execute("DELETE FROM wm_metrics WHERE time < %s", (cut,))
        cur.execute(f"DELETE FROM {OPTICAL_MEASUREMENT} WHERE time < %s", (cut,))


# ---------------------------------------------------------------------------
# Graphite (#462): carbon's plaintext protocol, one tagged series per display
# name: `wm;series=<name> <value> <unix-seconds>`. A plaintext line is split on
# whitespace, so spaces in the display name are sent as GRAPHITE_SPACE and the
# dashboard query turns them back:
#   aliasSub(aliasByTags(seriesByTag('name=wm'), 'series'), '__', ' ')
# Tagged series are stored under a hash, so `/`, `<` and `>` in link names are
# safe here, unlike in a dotted metric path. No series name contains `__`.
GRAPHITE_HOST = os.environ.get("GRAPHITE_HOST", "graphite")
GRAPHITE_PORT = int(os.environ.get("GRAPHITE_PORT", "2003"))
GRAPHITE_SPACE = "__"


def graphite_write(samples, optical, ts):
    lines = "".join(
        f"wm;series={s.replace(' ', GRAPHITE_SPACE)} {v} {ts}\n" for s, v in samples
    ) + "".join(
        f"{OPTICAL_MEASUREMENT};scenario={sc};series={s.replace(' ', GRAPHITE_SPACE)} {v} {ts}\n"
        for sc, s, v in optical
    )
    with socket.create_connection((GRAPHITE_HOST, GRAPHITE_PORT), timeout=10) as sock:
        sock.sendall(lines.encode())


# ---------------------------------------------------------------------------
# Sinks added in #556 (Loki, InfluxDB 3) run in an optional Compose profile,
# so they are often absent. Their errors are logged when they change, not on
# every cycle.
_sink_errors = {}


def sink_result(name, error=None):
    previous = _sink_errors.get(name)
    if error is None:
        if previous:
            print(f"{name}: writing again", flush=True)
        _sink_errors[name] = ""
        return
    message = str(error)
    if message != previous:
        print(f"{name} write error (will retry, logged again only if it changes): {message}", flush=True)
    _sink_errors[name] = message


# ---------------------------------------------------------------------------
# Loki (#556): one logfmt line per sample, in a stream per scenario. The demo
# dashboards read them back with a metric query (LogQL), for example
#   avg_over_time({job="wm-bridge", scenario="wan"} | logfmt | unwrap value [$__auto]) by (series)
# with the legend {{series}}, so the display names match the bindings.
LOKI = os.environ.get("LOKI_URL", "http://loki:3100")


def logfmt_quote(v: str) -> str:
    return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'


def loki_write(samples, optical, ts_ns):
    def line(series, value):
        return f'level=info msg="interface sample" series={logfmt_quote(series)} value={value!r}'

    streams = {"wan": [[str(ts_ns), line(s, v)] for s, v in samples]}
    for sc, s, v in optical:
        streams.setdefault(sc, []).append([str(ts_ns), line(s, v)])
    body = {
        "streams": [
            {"stream": {"job": "wm-bridge", "scenario": sc}, "values": values}
            for sc, values in streams.items()
        ]
    }
    post(f"{LOKI}/loki/api/v1/push", json.dumps(body).encode(), {"Content-Type": "application/json"})


# ---------------------------------------------------------------------------
# InfluxDB 3 Core (#556): the same line protocol as InfluxDB 2, written to the
# database "wm" (created by the first write). Grafana reads it with SQL.
INFLUX3 = os.environ.get("INFLUX3_URL", "http://influxdb3:8181")


def influx3_write(lines):
    post(f"{INFLUX3}/api/v3/write_lp?db=wm&precision=nanosecond", lines.encode(), {"Content-Type": "text/plain"})


# ---------------------------------------------------------------------------
# Infinity (#556): the bridge keeps the last few hours of samples in memory and
# serves them the way a network controller's REST API would, for the Infinity
# data source:
#   GET /api/v1/history?scenario=wan&from=<epoch ms>&to=<epoch ms>
#     {"scenario": "wan", "step_ms": 5000,
#      "data": [{"entry_time": 1784835810000, "series": "core-a<->core-b/1 tx", "value": 1.2e9}, ...]}
#   GET /api/v1/history.csv?...   the same rows: entry_time,series,value
# entry_time is epoch milliseconds as a JSON number, as many controller APIs
# return it (#364). Each response holds about API_MAX_POINTS samples per
# series: longer ranges are averaged into steps (step_ms), like any data
# source's display interval.
import collections
import csv
import io
import threading
from array import array
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

API_PORT = int(os.environ.get("API_PORT", "8090"))
API_RETENTION_MIN = int(os.environ.get("API_RETENTION_MIN", str(SQL_RETENTION_MIN)))
API_MAX_POINTS = int(os.environ.get("API_MAX_POINTS", "100"))
_history = collections.deque()  # (ts_ms, {scenario: (names tuple, array of values)})
_history_lock = threading.Lock()
_names_cache = {}  # one names tuple per distinct series list, shared by every cycle


def api_record(samples, optical, ts_ms):
    by_scenario = {"wan": samples}
    for sc, s, v in optical:
        by_scenario.setdefault(sc, []).append((s, v))
    cycle = {}
    for sc, pairs in by_scenario.items():
        names = tuple(s for s, _ in pairs)
        names = _names_cache.setdefault(names, names)
        cycle[sc] = (names, array("d", (v for _, v in pairs)))
    cut = ts_ms - API_RETENTION_MIN * 60_000
    with _history_lock:
        _history.append((ts_ms, cycle))
        while _history and _history[0][0] < cut:
            _history.popleft()


def api_rows(scenario, start, end):
    """[(time ms, series, value)] between start and end, at most API_MAX_POINTS per series."""
    with _history_lock:
        cycles = [c for c in _history if start <= c[0] <= end and scenario in c[1]]
    step = max(int(INTERVAL * 1000), -(-(end - start) // API_MAX_POINTS))
    sums = {}
    for ts, cycle in cycles:
        bucket = ts - ts % step
        names, values = cycle[scenario]
        for name, value in zip(names, values):
            key = (bucket, name)
            total, count = sums.get(key, (0.0, 0))
            sums[key] = (total + value, count + 1)
    rows = [(bucket, name, total / count) for (bucket, name), (total, count) in sums.items()]
    rows.sort(key=lambda r: (r[0], r[1]))
    return step, rows


class ApiHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # quiet: Grafana polls every 10 s
        pass

    def do_GET(self):
        url = urlparse(self.path)
        q = {k: v[-1] for k, v in parse_qs(url.query).items()}
        if url.path not in ("/api/v1/history", "/api/v1/history.csv"):
            self.send_error(404, "unknown path")
            return
        now = int(time.time() * 1000)
        try:
            end = int(float(q.get("to", now)))
            start = int(float(q.get("from", end - 3_600_000)))
        except ValueError:
            self.send_error(400, "from and to are epoch milliseconds")
            return
        scenario = q.get("scenario", "wan")
        step, rows = api_rows(scenario, start, end)
        if url.path.endswith(".csv"):
            out = io.StringIO()
            writer = csv.writer(out, lineterminator="\n")
            writer.writerow(["entry_time", "series", "value"])
            writer.writerows((t, s, repr(v)) for t, s, v in rows)
            body, ctype = out.getvalue().encode(), "text/csv; charset=utf-8"
        else:
            doc = {
                "scenario": scenario,
                "step_ms": step,
                "data": [{"entry_time": t, "series": s, "value": v} for t, s, v in rows],
            }
            body, ctype = json.dumps(doc, separators=(",", ":")).encode(), "application/json"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def start_api():
    server = ThreadingHTTPServer(("0.0.0.0", API_PORT), ApiHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"bridge: Infinity API on :{API_PORT}", flush=True)


def zbx_write(samples, optical, ok):
    """One error boundary per Zabbix host: a failure on one host must not
    skip the sends to the others."""
    global ZBX_KEYS
    failed = False
    try:
        if ZBX_KEYS is None:
            ZBX_KEYS = zbx_seed([name for name, _ in samples])
        zbx_send(ZBX_KEYS, samples)
    except Exception as e:
        failed = True
        print(f"zabbix write error on {ZABBIX_HOST} (will retry): {e}", flush=True)
    by_host = {}
    for sc, s, v in optical:
        by_host.setdefault(f"wm-{sc}", []).append((s, v))
    for host, host_samples in by_host.items():
        try:
            zbx_optical_write(host, host_samples)
        except Exception as e:
            failed = True
            print(f"zabbix write error on {host} (will retry): {e}", flush=True)
    if not failed:
        ok.append("zabbix")


def main():
    print(f"bridge: {EXPORTER} -> {INFLUX} + {ES} + zabbix + postgres + mysql + graphite"
          f" + {LOKI} + {INFLUX3} every {INTERVAL}s", flush=True)
    start_api()
    while True:
        try:
            samples, optical, docs = scrape()
        except Exception as e:  # exporter not up yet — nothing to forward
            print(f"scrape error (will retry): {e}", flush=True)
            time.sleep(INTERVAL)
            continue

        ts_ns = time.time_ns()
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        ok = []

        # Independent error boundaries per sink: one backend being down must
        # not create a data gap in the other.
        lines = "\n".join(
            [f"wm,series={esc_tag(s)} value={v} {ts_ns}" for s, v in samples]
            + [
                f"{OPTICAL_MEASUREMENT},scenario={esc_tag(sc)},series={esc_tag(s)} value={v} {ts_ns}"
                for sc, s, v in optical
            ]
        )
        try:
            post(
                f"{INFLUX}/api/v2/write?org=wm&bucket=wm&precision=ns",
                lines.encode(),
                {"Authorization": f"Token {INFLUX_TOKEN}"},
            )
            ok.append("influx")
        except Exception as e:
            print(f"influx write error (will retry): {e}", flush=True)

        try:
            bulk = "".join(
                json.dumps({"index": {"_index": "wm-metrics"}}) + "\n"
                + json.dumps({"@timestamp": now_iso, "series": s, "value": v}) + "\n"
                for s, v in samples
            ) + "".join(
                json.dumps({"index": {"_index": OPTICAL_INDEX}}) + "\n"
                + json.dumps({"@timestamp": now_iso, "scenario": sc, "series": s, "value": v}) + "\n"
                for sc, s, v in optical
            ) + "".join(
                json.dumps({"index": {"_index": OPTICAL_INDEX}}) + "\n"
                + json.dumps({"@timestamp": now_iso, **doc}) + "\n"
                for doc in docs
            )
            post(f"{ES}/_bulk", bulk.encode(), {"Content-Type": "application/x-ndjson"})
            ok.append("es")
        except Exception as e:
            print(f"elasticsearch write error (will retry): {e}", flush=True)

        zbx_write(samples, optical, ok)

        sql_now = datetime.datetime.now(datetime.timezone.utc)
        try:
            pg_write(samples, optical, sql_now)
            ok.append("postgres")
        except Exception as e:
            _reset_pg()
            print(f"postgres write error (will retry): {e}", flush=True)

        try:
            my_write(samples, optical, sql_now.replace(tzinfo=None))
            ok.append("mysql")
        except Exception as e:
            _reset_my()
            print(f"mysql write error (will retry): {e}", flush=True)

        try:
            graphite_write(samples, optical, int(ts_ns // 1_000_000_000))
            ok.append("graphite")
        except Exception as e:
            print(f"graphite write error (will retry): {e}", flush=True)

        try:
            loki_write(samples, optical, ts_ns)
            sink_result("loki")
            ok.append("loki")
        except Exception as e:
            sink_result("loki", e)

        try:
            influx3_write(lines)
            sink_result("influxdb3")
            ok.append("influxdb3")
        except Exception as e:
            sink_result("influxdb3", e)

        api_record(samples, optical, ts_ns // 1_000_000)
        ok.append("api")

        print(f"forwarded {len(samples)} + {len(optical)} optical samples -> {'+'.join(ok) or 'none'}", flush=True)
        time.sleep(INTERVAL)


if __name__ == "__main__":
    main()
