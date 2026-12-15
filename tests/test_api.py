from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import APP_VERSION, app

client = TestClient(app)
DB_PATH = Path(__file__).resolve().parent.parent / "stats_2026.sqlite"


def test_health():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["version"] == APP_VERSION
    assert data["db_exists"] is True
    assert data["city_count"] == 70
    assert data["release_count"] == 23
    assert data["record_count"] == 37520


def test_meta():
    resp = client.get("/api/meta")
    assert resp.status_code == 200
    data = resp.json()

    assert data["dataset"]["latest_year"] == 2026
    assert data["dataset"]["latest_month"] == 11
    assert data["years"] == [2026, 2025]
    assert [d["code"] for d in data["dwellings"]] == ["new", "second"]
    assert [d["short_name"] for d in data["dwellings"]] == ["新房", "二手房"]
    assert [a["code"] for a in data["areas"]] == ["all", "le90", "90to144", "gt144"]
    assert data["areas"][0]["label"] == "选择面积"
    assert [m["code"] for m in data["metrics"]] == ["mom", "yoy", "ytd"]
    assert len(data["cities"]) == 70
    assert [c["city_name"] for c in data["cities"][:4]] == ["北京", "上海", "广州", "深圳"]
    assert data["cities"][0]["city_name"] == "北京"
    assert data["cities"][0]["pinyin"] == "beijing"
    assert data["cities"][0]["initials"] == "bj"
    assert data["cities"][-1]["city_name"] == "大理"


def test_series_default_chongqing_dual_lines():
    resp = client.get("/api/series")
    assert resp.status_code == 200
    data = resp.json()

    assert data["query"]["city_name"] == "重庆"
    assert data["query"]["dwelling"] == "new"
    assert data["query"]["area"] == "all"
    assert data["query"]["year"] == 2026
    assert data["latest_month"] == 11

    kpi = {item["code"]: item for item in data["kpi"]}
    assert kpi["mom"]["value"] == 99.7
    assert kpi["mom"]["delta"] == -0.3
    assert kpi["mom"]["direction"] == "down"
    assert kpi["yoy"]["value"] == 97.8
    assert kpi["ytd"]["value"] == 96.5

    mom = data["series"]["mom"]
    yoy = data["series"]["yoy"]
    ytd = data["series"]["ytd"]
    assert len(mom) == 12
    assert len(yoy) == 12
    assert all(v is not None for v in mom[:11])
    assert all(v is not None for v in yoy[:11])
    assert mom[0] == 99.8
    assert mom[10] == 99.7
    assert mom[11] is None
    assert yoy[0] == 96.5
    assert yoy[10] == 97.8
    assert yoy[11] is None
    assert ytd[0] is None
    assert all(v is not None for v in ytd[1:11])
    assert data["series"]["has_mom"] is True
    assert data["series"]["has_yoy"] is True
    assert data["series"]["has_ytd"] is True


def test_series_2025_full_year():
    resp = client.get(
        "/api/series",
        params={"city": "北京", "dwelling": "new", "area": "all", "year": 2025},
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["query"]["year"] == 2025
    assert data["latest_month"] == 12
    kpi = {item["code"]: item for item in data["kpi"]}
    assert kpi["mom"]["value"] == 99.6
    assert kpi["yoy"]["value"] == 97.6
    assert kpi["ytd"]["value"] == 96.1

    mom = data["series"]["mom"]
    yoy = data["series"]["yoy"]
    ytd = data["series"]["ytd"]
    assert all(v is not None for v in mom)
    assert all(v is not None for v in yoy)
    assert mom[0] == 99.6
    assert yoy[0] == 94.3
    assert ytd[0] is None
    assert all(v is not None for v in ytd[1:])
    assert ytd[11] == 96.1


def test_series_shanghai_matches_sqlite():
    resp = client.get("/api/series", params={"city": "上海", "dwelling": "second", "area": "le90"})
    assert resp.status_code == 200
    data = resp.json()

    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute(
        """
        SELECT p.metric_code, p.value
        FROM price_index p
        JOIN release r ON r.release_id = p.release_id
        JOIN dim_city c ON c.city_id = p.city_id
        WHERE r.year = 2026 AND r.month = 11
          AND c.city_name = '上海'
          AND p.dwelling_code = 'second'
          AND p.area_code = 'le90'
        """
    ).fetchall()
    conn.close()
    expected = {m: v for m, v in rows}

    assert data["series"]["mom"][10] == expected["mom"]
    assert data["series"]["yoy"][10] == expected["yoy"]
    assert data["series"]["ytd"][10] == expected["ytd"]


def test_series_validation_errors():
    assert client.get("/api/series", params={"dwelling": "invalid"}).status_code == 400
    assert client.get("/api/series", params={"area": "invalid"}).status_code == 400
    assert client.get("/api/series", params={"city": "不存在城市"}).status_code == 404
    assert client.get("/api/series", params={"year": 2020}).status_code == 404


def test_ranking():
    resp = client.get("/api/ranking", params={"dwelling": "new", "area": "all", "metric": "mom", "tier": 1})
    assert resp.status_code == 200
    data = resp.json()
    assert data["year"] == 2026
    assert data["month"] == 11
    assert len(data["items"]) == 4
    vals = [item["value"] for item in data["items"]]
    assert vals == sorted(vals, reverse=True)
    assert {item["city_name"] for item in data["items"]} == {"北京", "上海", "广州", "深圳"}


def test_releases():
    resp = client.get("/api/releases")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] == 23
    oct_release = next(r for r in data["releases"] if r["year"] == 2026 and r["month"] == 10)
    assert len(oct_release["articles"]) >= 1


def test_frontend_static_routes():
    index_resp = client.get("/")
    assert index_resp.status_code == 200
    assert 'id="hpi"' in index_resp.text
    assert 'id="cityBtn"' in index_resp.text
    assert 'id="citySearch"' in index_resp.text
    assert 'id="sM"' not in index_resp.text
    assert 'id="kp"' not in index_resp.text
    assert 'id="tu"' not in index_resp.text

    css_resp = client.get("/static/styles.css")
    assert css_resp.status_code == 200
    assert "--mom" in css_resp.text
    assert "--yoy" in css_resp.text

    js_resp = client.get("/static/app.js")
    assert js_resp.status_code == 200
    assert "/api/series" in js_resp.text
