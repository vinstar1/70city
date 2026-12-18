#!/usr/bin/env python3
"""Fetch and build data/global_hpi.json from official public data sources.

Sources:
- Seoul (Monthly): Korea Real Estate Board (REB) via BIS WS_DPP (M.KR.2.1.1.3.6.0)
- Tokyo (Monthly): Japan MLIT Property Price Index Excel (Tokyo Residential Property, SA)
- Singapore (Quarterly): Singapore URA Private Residential Property Price Index via data.gov.sg
- Sydney (Quarterly): CoreLogic Hedonic Home Value Index via BIS WS_DPP (Q.AU.2.1.0.2.6.0)
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
OUT_PATH = BASE_DIR / "data" / "global_hpi.json"
MIN_YEAR = 2020
USER_AGENT = "Mozilla/5.0 (compatible; 70city-hpi/1.1)"


def http_get(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def compute_mom_records(
    raw_points: list[tuple[int, int, float]],
    min_year: int = MIN_YEAR,
) -> list[dict]:
    """Convert ordered (year, period, index_value) tuples into MoM/QoQ index (base=100)."""
    raw_points = sorted(raw_points, key=lambda x: (x[0], x[1]))
    records: list[dict] = []
    prev_val: float | None = None
    for year, period, val in raw_points:
        if prev_val is not None and year >= min_year and prev_val > 0:
            mom = round((val / prev_val) * 100.0, 2)
            records.append(
                {
                    "year": year,
                    "period": period,
                    "index": round(val, 4),
                    "mom": mom,
                }
            )
        prev_val = val
    return records


def fetch_seoul() -> dict:
    url = "https://stats.bis.org/api/v1/data/WS_DPP/M.KR.2.1.1.3.6.0?startPeriod=2019-12&format=csv"
    txt = http_get(url).decode("utf-8")
    raw: list[tuple[int, int, float]] = []
    for row in csv.DictReader(io.StringIO(txt)):
        tp = (row.get("TIME_PERIOD") or "").strip()
        val_str = (row.get("OBS_VALUE") or "").strip()
        if not tp or not val_str or "-" not in tp:
            continue
        y_s, m_s = tp.split("-", 1)
        raw.append((int(y_s), int(m_s), float(val_str)))
    records = compute_mom_records(raw)
    return {
        "city_id": 1001,
        "city_name": "首尔",
        "country": "韩国",
        "region": "overseas",
        "pinyin": "shouer",
        "initials": "se",
        "frequency": "monthly",
        "source_name": "韩国房地产院 REB",
        "source_short": "REB",
        "index_name": "住宅综合买卖价格指数",
        "index_short": "综合住宅",
        "source_url": "https://data.bis.org/topics/SPP",
        "records": records,
    }


def fetch_tokyo() -> dict:
    url = "https://www.mlit.go.jp/totikensangyo/content/001473668.xlsx"
    blob = http_get(url)
    zf = zipfile.ZipFile(io.BytesIO(blob))
    ns = {
        "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    }
    ss: list[str] = []
    if "xl/sharedStrings.xml" in zf.namelist():
        root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
        for si in root.findall(".//m:si", ns):
            ss.append("".join(t.text or "" for t in si.findall(".//m:t", ns)))

    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    rel_map = {rel.attrib["Id"]: rel.attrib["Target"] for rel in rels}

    target = None
    for s in wb.findall(".//m:sheet", ns):
        if s.attrib.get("name") == "東京都Tokyo季節調整":
            rid = s.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            target = "xl/" + rel_map[rid].lstrip("/")
            break
    if not target:
        raise RuntimeError("未在 MLIT Excel 中找到 東京都Tokyo季節調整 工作表")

    sheet = ET.fromstring(zf.read(target))
    excel_epoch = dt.date(1899, 12, 30)
    raw: list[tuple[int, int, float]] = []
    for row in sheet.findall(".//m:sheetData/m:row", ns):
        vals: list[str] = []
        for c in row.findall("m:c", ns):
            t = c.attrib.get("t")
            v_el = c.find("m:v", ns)
            v = v_el.text if v_el is not None else ""
            if t == "s" and v != "":
                v = ss[int(v)]
            vals.append(v)
        if len(vals) < 2:
            continue
        try:
            serial = int(float(vals[0]))
            idx_val = float(vals[1])
        except ValueError:
            continue
        if serial < 30000:
            continue
        d = excel_epoch + dt.timedelta(days=serial)
        if (d.year, d.month) >= (MIN_YEAR - 1, 12):
            raw.append((d.year, d.month, idx_val))

    records = compute_mom_records(raw)
    return {
        "city_id": 1002,
        "city_name": "东京",
        "country": "日本",
        "region": "overseas",
        "pinyin": "dongjing",
        "initials": "dj",
        "frequency": "monthly",
        "source_name": "日本国土交通省 MLIT",
        "source_short": "MLIT",
        "index_name": "东京都住宅综合价格指数",
        "index_short": "综合住宅",
        "source_url": "https://www.mlit.go.jp/totikensangyo/totikensangyo_tk5_000085.html",
        "records": records,
    }


def fetch_singapore() -> dict:
    url = (
        "https://data.gov.sg/api/action/datastore_search"
        "?resource_id=d_97f8a2e995022d311c6c68cfda6d034c&limit=1000"
    )
    payload = json.loads(http_get(url).decode("utf-8"))
    raw: list[tuple[int, int, float]] = []
    for row in payload.get("result", {}).get("records", []):
        if row.get("property_type") != "All Residential":
            continue
        qtr = (row.get("quarter") or "").strip()
        idx_str = (row.get("index") or "").strip()
        if "-Q" not in qtr or not idx_str:
            continue
        y_s, q_s = qtr.split("-Q", 1)
        year, quarter = int(y_s), int(q_s)
        if (year, quarter) >= (MIN_YEAR - 1, 4):
            raw.append((year, quarter, float(idx_str)))

    records = compute_mom_records(raw)
    return {
        "city_id": 1003,
        "city_name": "新加坡",
        "country": "新加坡",
        "region": "overseas",
        "pinyin": "xinjiapo",
        "initials": "xjp",
        "frequency": "quarterly",
        "source_name": "新加坡市区重建局 URA",
        "source_short": "URA",
        "index_name": "私宅价格指数",
        "index_short": "私宅指数",
        "source_url": "https://data.gov.sg",
        "records": records,
    }


def fetch_sydney() -> dict:
    url = "https://stats.bis.org/api/v1/data/WS_DPP/Q.AU.2.1.0.2.6.0?startPeriod=2019-Q4&format=csv"
    txt = http_get(url).decode("utf-8")
    raw: list[tuple[int, int, float]] = []
    for row in csv.DictReader(io.StringIO(txt)):
        tp = (row.get("TIME_PERIOD") or "").strip()
        val_str = (row.get("OBS_VALUE") or "").strip()
        if "-Q" not in tp or not val_str:
            continue
        y_s, q_s = tp.split("-Q", 1)
        raw.append((int(y_s), int(q_s), float(val_str)))

    records = compute_mom_records(raw)
    return {
        "city_id": 1004,
        "city_name": "悉尼",
        "country": "澳大利亚",
        "region": "overseas",
        "pinyin": "xini",
        "initials": "xn",
        "frequency": "quarterly",
        "source_name": "CoreLogic (BIS)",
        "source_short": "CoreLogic",
        "index_name": "悉尼全部住宅价格指数",
        "index_short": "综合住宅",
        "source_url": "https://data.bis.org/topics/SPP",
        "records": records,
    }


def main() -> None:
    cities = [
        fetch_seoul(),
        fetch_tokyo(),
        fetch_singapore(),
        fetch_sydney(),
    ]
    out = {
        "updated_at": dt.date.today().isoformat(),
        "cities": cities,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for c in cities:
        recs = c["records"]
        first = recs[0]
        last = recs[-1]
        unit = "Q" if c["frequency"] == "quarterly" else "-"
        print(
            f"{c['city_name']} ({c['frequency']}): {len(recs)} records | "
            f"{first['year']}{unit}{first['period']:02d} -> {last['year']}{unit}{last['period']:02d} | "
            f"latest mom={last['mom']}"
        )


if __name__ == "__main__":
    main()
