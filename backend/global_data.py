from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Optional

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_GLOBAL_DATA_PATH = BASE_DIR / "data" / "global_hpi.json"


def get_global_data_path() -> Path:
    env_path = os.getenv("HPI_GLOBAL_DATA_PATH")
    if env_path:
        return Path(env_path).expanduser().resolve()
    return DEFAULT_GLOBAL_DATA_PATH


@lru_cache(maxsize=4)
def _load_global_payload(path_str: str) -> dict:
    path = Path(path_str)
    if not path.exists():
        return {"updated_at": "", "cities": []}
    return json.loads(path.read_text(encoding="utf-8"))


def get_global_cities(data_path: Optional[Path] = None) -> list[dict]:
    path = (data_path or get_global_data_path()).resolve()
    payload = _load_global_payload(str(path))
    return payload.get("cities", [])


def get_global_updated_at(data_path: Optional[Path] = None) -> str:
    path = (data_path or get_global_data_path()).resolve()
    payload = _load_global_payload(str(path))
    return str(payload.get("updated_at", ""))


def find_global_city(
    city_id: Optional[int] = None,
    city: Optional[str] = None,
    data_path: Optional[Path] = None,
) -> Optional[dict]:
    cities = get_global_cities(data_path)
    if city_id is not None:
        for item in cities:
            if int(item["city_id"]) == int(city_id):
                return item
        return None
    if city is not None and city.strip():
        target = city.strip()
        for item in cities:
            if item["city_name"] == target:
                return item
    return None


def to_city_option(item: dict) -> dict:
    return {
        "city_id": int(item["city_id"]),
        "city_name": item["city_name"],
        "tier": 0,
        "tier_label": item.get("country", "海外"),
        "population_wan": None,
        "population_rank": None,
        "province": item.get("country", ""),
        "pinyin": item.get("pinyin", ""),
        "initials": item.get("initials", ""),
        "region": "overseas",
        "country": item.get("country", ""),
        "frequency": item.get("frequency", "monthly"),
        "supports_filters": False,
        "source_name": item.get("source_name", ""),
        "source_short": item.get("source_short", ""),
        "index_name": item.get("index_name", ""),
        "index_short": item.get("index_short", "综合住宅"),
    }


def _calc_delta_and_direction(value: Optional[float]) -> tuple[Optional[float], str]:
    if value is None:
        return None, "flat"
    delta = round(value - 100.0, 1)
    if delta > 0:
        return delta, "up"
    if delta < 0:
        return delta, "down"
    return 0.0, "flat"


def build_global_series(
    city_item: dict,
    year: Optional[int] = None,
    updated_at: str = "",
) -> dict:
    records = city_item.get("records", [])
    freq = city_item.get("frequency", "monthly")
    is_quarterly = freq == "quarterly"
    slot_count = 4 if is_quarterly else 12

    available_years = sorted({int(r["year"]) for r in records})
    if year is None:
        target_year = available_years[-1] if available_years else 2026
    else:
        target_year = int(year)

    mom_vals: list[Optional[float]] = [None] * slot_count
    yoy_vals: list[Optional[float]] = [None] * slot_count
    ytd_vals: list[Optional[float]] = [None] * slot_count

    # Index lookup for YoY calculation when prior year same period exists
    idx_map = {(int(r["year"]), int(r["period"])): float(r["index"]) for r in records if r.get("index") is not None}

    latest_period = 0
    for r in records:
        if int(r["year"]) != target_year:
            continue
        p = int(r["period"])
        if 1 <= p <= slot_count:
            mom_vals[p - 1] = float(r["mom"])
            if p > latest_period:
                latest_period = p
            cur_idx = idx_map.get((target_year, p))
            prev_yr_idx = idx_map.get((target_year - 1, p))
            if cur_idx is not None and prev_yr_idx:
                yoy_vals[p - 1] = round((cur_idx / prev_yr_idx) * 100.0, 2)

    latest_idx = latest_period - 1 if latest_period > 0 else 0
    mom_val = mom_vals[latest_idx] if latest_period > 0 else None
    yoy_val = yoy_vals[latest_idx] if latest_period > 0 else None

    period_label = f"Q{latest_period}" if is_quarterly else f"{latest_period}月"
    mom_label = f"{period_label}季环比" if is_quarterly else f"{period_label}环比"
    yoy_label = f"{period_label}同比"

    kpi_list = []
    for m_code, m_label, val in [
        ("mom", mom_label, mom_val),
        ("yoy", yoy_label, yoy_val),
        ("ytd", "累计", None),
    ]:
        delta, direction = _calc_delta_and_direction(val)
        kpi_list.append(
            {
                "code": m_code,
                "label": m_label,
                "value": val,
                "delta": delta,
                "direction": direction,
            }
        )

    index_short = city_item.get("index_short", "综合住宅")
    source_short = city_item.get("source_short", "")
    country = city_item.get("country", "")

    return {
        "query": {
            "city_id": int(city_item["city_id"]),
            "city_name": city_item["city_name"],
            "tier": 0,
            "tier_label": country,
            "population_wan": None,
            "dwelling": "all",
            "dwelling_name": city_item.get("index_name", "综合住宅"),
            "dwelling_short": index_short,
            "area": "all",
            "area_name": "全部面积",
            "area_label": "全部面积",
            "year": target_year,
            "region": "overseas",
            "country": country,
            "frequency": freq,
            "source_name": city_item.get("source_name", ""),
            "source_short": source_short,
            "index_name": city_item.get("index_name", ""),
        },
        "latest_month": latest_period,
        "latest_publish_date": updated_at,
        "kpi": kpi_list,
        "series": {
            "months": list(range(1, slot_count + 1)),
            "periods": [f"Q{i}" for i in range(1, 5)] if is_quarterly else [f"{i:02d}" for i in range(1, 13)],
            "frequency": freq,
            "year": target_year,
            "mom": mom_vals,
            "yoy": yoy_vals,
            "ytd": ytd_vals,
            "has_mom": any(v is not None for v in mom_vals),
            "has_yoy": any(v is not None for v in yoy_vals),
            "has_ytd": False,
        },
    }
