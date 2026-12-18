from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, Optional

from . import global_data

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "stats_2026.sqlite"

DWELLING_SHORT_MAP = {
    "new": "新房",
    "second": "二手房",
}

AREA_OPTION_LABEL_MAP = {
    "all": "不限面积",
    "le90": "90㎡及以下",
    "90to144": "90-144㎡",
    "gt144": "144㎡以上",
}

AREA_LABEL_MAP = {
    "all": "全部面积",
    "le90": "90㎡及以下",
    "90to144": "90-144㎡",
    "gt144": "144㎡以上",
}

METRIC_SHORT_MAP = {
    "mom": "环比",
    "yoy": "同比",
    "ytd": "累计",
}

CITY_PINYIN: dict[str, tuple[str, str]] = {
    "重庆": ("chongqing", "cq"),
    "上海": ("shanghai", "sh"),
    "北京": ("beijing", "bj"),
    "成都": ("chengdu", "cd"),
    "广州": ("guangzhou", "gz"),
    "深圳": ("shenzhen", "sz"),
    "武汉": ("wuhan", "wh"),
    "天津": ("tianjin", "tj"),
    "西安": ("xian", "xa"),
    "郑州": ("zhengzhou", "zz"),
    "杭州": ("hangzhou", "hz"),
    "石家庄": ("shijiazhuang", "sjz"),
    "长沙": ("changsha", "cs"),
    "青岛": ("qingdao", "qd"),
    "合肥": ("hefei", "hf"),
    "温州": ("wenzhou", "wz"),
    "哈尔滨": ("haerbin", "heb"),
    "宁波": ("ningbo", "nb"),
    "南京": ("nanjing", "nj"),
    "济南": ("jinan", "jn"),
    "沈阳": ("shenyang", "sy"),
    "长春": ("changchun", "cc"),
    "南宁": ("nanning", "nn"),
    "徐州": ("xuzhou", "xz"),
    "赣州": ("ganzhou", "gz"),
    "泉州": ("quanzhou", "qz"),
    "昆明": ("kunming", "km"),
    "福州": ("fuzhou", "fz"),
    "济宁": ("jining", "jn"),
    "唐山": ("tangshan", "ts"),
    "大连": ("dalian", "dl"),
    "无锡": ("wuxi", "wx"),
    "金华": ("jinhua", "jh"),
    "湛江": ("zhanjiang", "zj"),
    "洛阳": ("luoyang", "ly"),
    "烟台": ("yantai", "yt"),
    "南昌": ("nanchang", "nc"),
    "贵阳": ("guiyang", "gy"),
    "遵义": ("zunyi", "zy"),
    "惠州": ("huizhou", "hz"),
    "太原": ("taiyuan", "ty"),
    "南充": ("nanchong", "nc"),
    "厦门": ("xiamen", "xm"),
    "襄阳": ("xiangyang", "xy"),
    "常德": ("changde", "cd"),
    "岳阳": ("yueyang", "yy"),
    "桂林": ("guilin", "gl"),
    "平顶山": ("pingdingshan", "pds"),
    "扬州": ("yangzhou", "yz"),
    "九江": ("jiujiang", "jj"),
    "兰州": ("lanzhou", "lz"),
    "泸州": ("luzhou", "lz"),
    "乌鲁木齐": ("wulumuqi", "wlmq"),
    "安庆": ("anqing", "aq"),
    "宜昌": ("yichang", "yc"),
    "呼和浩特": ("huhehaote", "hhht"),
    "吉林": ("jilin", "jl"),
    "大理": ("dali", "dl"),
    "蚌埠": ("bengbu", "bb"),
    "秦皇岛": ("qinhuangdao", "qhd"),
    "海口": ("haikou", "hk"),
    "银川": ("yinchuan", "yc"),
    "韶关": ("shaoguan", "sg"),
    "包头": ("baotou", "bt"),
    "锦州": ("jinzhou", "jz"),
    "西宁": ("xining", "xn"),
    "牡丹江": ("mudanjiang", "mdj"),
    "丹东": ("dandong", "dd"),
    "北海": ("beihai", "bh"),
    "三亚": ("sanya", "sy"),
}

# 城市选择列表展示顺序：按 70 城常规口径分组（一线 → 二线 → 三线），
# 组内按传统行政区划顺序，一线城市固定为“北上广深”。
CITY_DISPLAY_ORDER: tuple[str, ...] = (
    # 一线城市
    "北京", "上海", "广州", "深圳",
    # 二线城市
    "天津", "石家庄", "太原", "呼和浩特", "沈阳", "大连", "长春", "哈尔滨",
    "南京", "杭州", "宁波", "合肥", "福州", "厦门", "南昌", "济南",
    "青岛", "郑州", "武汉", "长沙", "南宁", "海口", "重庆", "成都",
    "贵阳", "昆明", "西安", "兰州", "西宁", "银川", "乌鲁木齐",
    # 三线城市
    "唐山", "秦皇岛", "包头", "丹东", "锦州", "吉林", "牡丹江",
    "无锡", "徐州", "扬州", "温州", "金华", "蚌埠", "安庆",
    "泉州", "九江", "赣州", "济宁", "烟台", "洛阳", "平顶山",
    "宜昌", "襄阳", "岳阳", "常德", "惠州", "湛江", "韶关",
    "桂林", "北海", "三亚", "泸州", "南充", "遵义", "大理",
)
CITY_ORDER_RANK = {name: idx for idx, name in enumerate(CITY_DISPLAY_ORDER)}


class NotFoundError(Exception):
    """Raised when a requested resource does not exist."""


class BadRequestError(Exception):
    """Raised when query parameters are invalid."""


def get_db_path() -> Path:
    env_path = os.getenv("HPI_DB_PATH")
    if env_path:
        return Path(env_path).expanduser().resolve()
    return DEFAULT_DB_PATH


@contextmanager
def get_connection(db_path: Optional[Path] = None) -> Iterator[sqlite3.Connection]:
    path = (db_path or get_db_path()).resolve()
    if not path.exists():
        raise FileNotFoundError(f"SQLite database not found: {path}")
    uri = f"{path.as_uri()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def _calc_delta_and_direction(value: Optional[float]) -> tuple[Optional[float], str]:
    if value is None:
        return None, "flat"
    delta = round(value - 100.0, 1)
    if delta > 0:
        return delta, "up"
    if delta < 0:
        return delta, "down"
    return 0.0, "flat"


def get_health(db_path: Optional[Path] = None) -> dict:
    path = (db_path or get_db_path()).resolve()
    if not path.exists():
        return {
            "status": "error",
            "db_exists": False,
            "release_count": 0,
            "city_count": 0,
            "record_count": 0,
        }
    with get_connection(path) as conn:
        release_count = conn.execute("SELECT COUNT(*) FROM release").fetchone()[0]
        city_count = conn.execute("SELECT COUNT(*) FROM dim_city").fetchone()[0]
        record_count = conn.execute("SELECT COUNT(*) FROM price_index").fetchone()[0]
    return {
        "status": "ok",
        "db_exists": True,
        "release_count": release_count,
        "city_count": city_count,
        "record_count": record_count,
    }


def get_meta(db_path: Optional[Path] = None) -> dict:
    with get_connection(db_path) as conn:
        info = {
            row["key"]: row["value"]
            for row in conn.execute("SELECT key, value FROM dataset_info").fetchall()
        }
        latest_rel = conn.execute(
            "SELECT year, month, publish_date FROM release ORDER BY year DESC, month DESC LIMIT 1"
        ).fetchone()
        if not latest_rel:
            raise NotFoundError("数据库中暂无发布月份数据")

        years = [
            row["year"]
            for row in conn.execute(
                "SELECT DISTINCT year FROM release ORDER BY year DESC"
            ).fetchall()
        ]
        release_count = conn.execute("SELECT COUNT(*) FROM release").fetchone()[0]
        city_count = conn.execute("SELECT COUNT(*) FROM dim_city").fetchone()[0]
        record_count = conn.execute("SELECT COUNT(*) FROM price_index").fetchone()[0]

        dwellings = [
            {
                "code": row["code"],
                "name": row["name"],
                "short_name": DWELLING_SHORT_MAP.get(row["code"], row["name"]),
                "sort_order": row["sort_order"],
            }
            for row in conn.execute(
                "SELECT code, name, sort_order FROM dim_dwelling ORDER BY sort_order"
            ).fetchall()
        ]

        areas = [
            {
                "code": row["code"],
                "name": row["name"],
                "label": AREA_OPTION_LABEL_MAP.get(row["code"], row["name"]),
                "sort_order": row["sort_order"],
            }
            for row in conn.execute(
                "SELECT code, name, sort_order FROM dim_area ORDER BY sort_order"
            ).fetchall()
        ]

        metrics = [
            {
                "code": row["code"],
                "name": row["name"],
                "short_name": METRIC_SHORT_MAP.get(row["code"], row["name"]),
                "base": row["base"],
                "sort_order": row["sort_order"],
            }
            for row in conn.execute(
                "SELECT code, name, base, sort_order FROM dim_metric ORDER BY sort_order"
            ).fetchall()
        ]

        city_rows = conn.execute(
            """
            SELECT c.city_id,
                   c.city_name,
                   c.tier,
                   c.tier_label,
                   p.population_wan,
                   p.population_rank,
                   p.province
            FROM dim_city c
            LEFT JOIN city_population p ON p.city_name = c.city_name
            """
        ).fetchall()
        city_rows.sort(
            key=lambda row: (
                CITY_ORDER_RANK.get(row["city_name"], len(CITY_DISPLAY_ORDER)),
                row["city_id"],
            )
        )
        cities = [
            {
                "city_id": row["city_id"],
                "city_name": row["city_name"],
                "tier": row["tier"],
                "tier_label": row["tier_label"],
                "population_wan": row["population_wan"],
                "population_rank": row["population_rank"],
                "province": row["province"],
                "pinyin": CITY_PINYIN.get(row["city_name"], ("", ""))[0],
                "initials": CITY_PINYIN.get(row["city_name"], ("", ""))[1],
                "region": "domestic",
                "country": "中国",
                "frequency": "monthly",
                "supports_filters": True,
                "source_name": "国家统计局",
                "source_short": "统计局",
                "index_name": "70个大中城市商品住宅销售价格指数",
                "index_short": "",
            }
            for row in city_rows
        ]
        for g_city in global_data.get_global_cities():
            cities.append(global_data.to_city_option(g_city))

    return {
        "dataset": {
            "title": info.get("dataset_title", "70个大中城市商品住宅销售价格指数"),
            "source": info.get("source", "国家统计局"),
            "period": info.get("period", f"{latest_rel['year']}-01 ~ {latest_rel['year']}-{latest_rel['month']:02d}"),
            "latest_year": latest_rel["year"],
            "latest_month": latest_rel["month"],
            "latest_publish_date": latest_rel["publish_date"],
            "release_count": release_count,
            "city_count": city_count,
            "price_record_count": record_count,
            "methodology_note": info.get("methodology_note", ""),
        },
        "years": years,
        "dwellings": dwellings,
        "areas": areas,
        "metrics": metrics,
        "cities": cities,
    }


def _resolve_dwelling_and_area(
    conn: sqlite3.Connection,
    dwelling: str,
    area: str,
) -> tuple[sqlite3.Row, sqlite3.Row]:
    dwelling_row = conn.execute(
        "SELECT code, name FROM dim_dwelling WHERE code = ?", (dwelling,)
    ).fetchone()
    if not dwelling_row:
        raise BadRequestError(f"不支持的住宅类型: {dwelling}")

    area_row = conn.execute(
        "SELECT code, name FROM dim_area WHERE code = ?", (area,)
    ).fetchone()
    if not area_row:
        raise BadRequestError(f"不支持的面积分类: {area}")

    return dwelling_row, area_row


def _resolve_dimensions(
    conn: sqlite3.Connection,
    dwelling: str,
    area: str,
    metric: str,
) -> tuple[sqlite3.Row, sqlite3.Row, sqlite3.Row]:
    dwelling_row, area_row = _resolve_dwelling_and_area(conn, dwelling, area)

    metric_row = conn.execute(
        "SELECT code, name, base FROM dim_metric WHERE code = ?", (metric,)
    ).fetchone()
    if not metric_row:
        raise BadRequestError(f"不支持的指标类型: {metric}")

    return dwelling_row, area_row, metric_row


def _resolve_city(
    conn: sqlite3.Connection,
    city_id: Optional[int] = None,
    city: Optional[str] = None,
) -> sqlite3.Row:
    base_sql = """
        SELECT c.city_id,
               c.city_name,
               c.tier,
               c.tier_label,
               p.population_wan,
               p.population_rank
        FROM dim_city c
        LEFT JOIN city_population p ON p.city_name = c.city_name
    """
    if city_id is not None:
        row = conn.execute(f"{base_sql} WHERE c.city_id = ?", (city_id,)).fetchone()
        if not row:
            raise NotFoundError(f"未找到城市 ID: {city_id}")
        return row

    if city is not None and city.strip():
        row = conn.execute(
            f"{base_sql} WHERE c.city_name = ?", (city.strip(),)
        ).fetchone()
        if not row:
            raise NotFoundError(f"未找到城市: {city}")
        return row

    row = conn.execute(
        f"{base_sql} ORDER BY COALESCE(p.population_rank, 9999) ASC, c.city_id ASC LIMIT 1"
    ).fetchone()
    if not row:
        raise NotFoundError("城市维表为空")
    return row


def get_series(
    city_id: Optional[int] = None,
    city: Optional[str] = None,
    dwelling: str = "new",
    area: str = "all",
    year: Optional[int] = None,
    db_path: Optional[Path] = None,
) -> dict:
    overseas_city = global_data.find_global_city(city_id=city_id, city=city)
    if overseas_city is not None:
        return global_data.build_global_series(
            overseas_city,
            year=year,
            updated_at=global_data.get_global_updated_at(),
        )

    with get_connection(db_path) as conn:
        dwelling_row, area_row = _resolve_dwelling_and_area(conn, dwelling, area)
        city_row = _resolve_city(conn, city_id=city_id, city=city)

        if year is None:
            year_row = conn.execute("SELECT MAX(year) AS max_year FROM release").fetchone()
            if not year_row or year_row["max_year"] is None:
                raise NotFoundError("数据库中暂无发布年份数据")
            target_year = int(year_row["max_year"])
        else:
            exists = conn.execute(
                "SELECT 1 FROM release WHERE year = ? LIMIT 1", (year,)
            ).fetchone()
            if not exists:
                raise NotFoundError(f"数据库中暂无 {year} 年数据")
            target_year = int(year)

        latest_rel = conn.execute(
            """
            SELECT r.release_id, r.month, r.publish_date
            FROM release r
            WHERE r.year = ?
              AND EXISTS (
                  SELECT 1 FROM price_index p
                  WHERE p.release_id = r.release_id
                    AND p.city_id = ?
                    AND p.dwelling_code = ?
                    AND p.area_code = ?
              )
            ORDER BY r.month DESC
            LIMIT 1
            """,
            (target_year, city_row["city_id"], dwelling, area),
        ).fetchone()
        if not latest_rel:
            latest_rel = conn.execute(
                "SELECT release_id, month, publish_date FROM release WHERE year = ? ORDER BY month DESC LIMIT 1",
                (target_year,),
            ).fetchone()
        if not latest_rel:
            raise NotFoundError(f"{target_year} 年暂无可用月份数据")

        latest_month = int(latest_rel["month"])
        latest_publish_date = latest_rel["publish_date"]

        # Query all metrics (mom, yoy, ytd) for target_year in one pass
        series_rows = conn.execute(
            """
            SELECT r.month, p.metric_code, p.value
            FROM price_index p
            JOIN release r ON r.release_id = p.release_id
            WHERE p.city_id = ?
              AND p.dwelling_code = ?
              AND p.area_code = ?
              AND r.year = ?
            ORDER BY r.month ASC
            """,
            (city_row["city_id"], dwelling, area, target_year),
        ).fetchall()

        metric_series: dict[str, list[Optional[float]]] = {
            "mom": [None] * 12,
            "yoy": [None] * 12,
            "ytd": [None] * 12,
        }
        for row in series_rows:
            code = row["metric_code"]
            idx = int(row["month"]) - 1
            if code in metric_series and 0 <= idx < 12:
                metric_series[code][idx] = float(row["value"])

        # KPI cards for the latest month of target_year
        latest_idx = latest_month - 1
        kpi_specs = [
            ("mom", f"{latest_month}月环比"),
            ("yoy", f"{latest_month}月同比"),
            ("ytd", f"1-{latest_month}月累计" if latest_month > 1 else "1月累计"),
        ]
        kpi_list = []
        for m_code, m_label in kpi_specs:
            val = metric_series[m_code][latest_idx] if 0 <= latest_idx < 12 else None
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

        mom_vals = metric_series["mom"]
        yoy_vals = metric_series["yoy"]
        ytd_vals = metric_series["ytd"]

        return {
            "query": {
                "city_id": city_row["city_id"],
                "city_name": city_row["city_name"],
                "tier": city_row["tier"],
                "tier_label": city_row["tier_label"],
                "population_wan": city_row["population_wan"],
                "dwelling": dwelling_row["code"],
                "dwelling_name": dwelling_row["name"],
                "dwelling_short": DWELLING_SHORT_MAP.get(
                    dwelling_row["code"], dwelling_row["name"]
                ),
                "area": area_row["code"],
                "area_name": area_row["name"],
                "area_label": AREA_LABEL_MAP.get(area_row["code"], area_row["name"]),
                "year": target_year,
                "region": "domestic",
                "country": "中国",
                "frequency": "monthly",
                "source_name": "国家统计局",
                "source_short": "统计局",
                "index_name": "70个大中城市商品住宅销售价格指数",
            },
            "latest_month": latest_month,
            "latest_publish_date": latest_publish_date,
            "kpi": kpi_list,
            "series": {
                "months": list(range(1, 13)),
                "periods": [f"{i:02d}" for i in range(1, 13)],
                "frequency": "monthly",
                "year": target_year,
                "mom": mom_vals,
                "yoy": yoy_vals,
                "ytd": ytd_vals,
                "has_mom": any(v is not None for v in mom_vals),
                "has_yoy": any(v is not None for v in yoy_vals),
                "has_ytd": any(v is not None for v in ytd_vals),
            },
        }


def get_ranking(
    dwelling: str = "new",
    area: str = "all",
    metric: str = "mom",
    year: Optional[int] = None,
    month: Optional[int] = None,
    tier: Optional[int] = None,
    order: str = "desc",
    db_path: Optional[Path] = None,
) -> dict:
    if order not in ("desc", "asc"):
        raise BadRequestError("order 仅支持 desc 或 asc")
    if tier is not None and tier not in (1, 2, 3):
        raise BadRequestError("tier 仅支持 1、2、3")

    with get_connection(db_path) as conn:
        dwelling_row, area_row, metric_row = _resolve_dimensions(
            conn, dwelling, area, metric
        )

        if year is not None and month is not None:
            rel = conn.execute(
                "SELECT release_id, year, month, publish_date FROM release WHERE year = ? AND month = ?",
                (year, month),
            ).fetchone()
        elif year is not None:
            rel = conn.execute(
                "SELECT release_id, year, month, publish_date FROM release WHERE year = ? ORDER BY month DESC LIMIT 1",
                (year,),
            ).fetchone()
        else:
            rel = conn.execute(
                "SELECT release_id, year, month, publish_date FROM release ORDER BY year DESC, month DESC LIMIT 1"
            ).fetchone()

        if not rel:
            raise NotFoundError("未找到指定年月的发布期次")

        direction_sql = "DESC" if order == "desc" else "ASC"
        params: list[object] = [rel["release_id"], dwelling, area, metric]
        tier_clause = ""
        if tier is not None:
            tier_clause = "AND c.tier = ?"
            params.append(tier)

        rows = conn.execute(
            f"""
            SELECT c.city_id,
                   c.city_name,
                   c.tier,
                   c.tier_label,
                   cp.population_wan,
                   p.value
            FROM price_index p
            JOIN dim_city c ON c.city_id = p.city_id
            LEFT JOIN city_population cp ON cp.city_name = c.city_name
            WHERE p.release_id = ?
              AND p.dwelling_code = ?
              AND p.area_code = ?
              AND p.metric_code = ?
              {tier_clause}
            ORDER BY p.value {direction_sql}, COALESCE(cp.population_rank, 9999) ASC
            """,
            params,
        ).fetchall()

        items = []
        for idx, row in enumerate(rows, start=1):
            val = float(row["value"])
            delta, direction = _calc_delta_and_direction(val)
            items.append(
                {
                    "rank": idx,
                    "city_id": row["city_id"],
                    "city_name": row["city_name"],
                    "tier": row["tier"],
                    "tier_label": row["tier_label"],
                    "population_wan": row["population_wan"],
                    "value": val,
                    "delta": delta,
                    "direction": direction,
                }
            )

        return {
            "year": rel["year"],
            "month": rel["month"],
            "publish_date": rel["publish_date"],
            "dwelling": dwelling_row["code"],
            "dwelling_name": dwelling_row["name"],
            "area": area_row["code"],
            "area_label": AREA_LABEL_MAP.get(area_row["code"], area_row["name"]),
            "metric": metric_row["code"],
            "metric_short": METRIC_SHORT_MAP.get(
                metric_row["code"], metric_row["name"]
            ),
            "tier": tier,
            "order": order,
            "items": items,
        }


def get_releases(db_path: Optional[Path] = None) -> dict:
    with get_connection(db_path) as conn:
        rels = conn.execute(
            """
            SELECT release_id, year, month, title, publish_date, data_url
            FROM release
            ORDER BY year DESC, month DESC
            """
        ).fetchall()
        articles = conn.execute(
            """
            SELECT article_id, release_id, kind, title, publish_date, url
            FROM article
            ORDER BY publish_date DESC, article_id DESC
            """
        ).fetchall()

        article_map: dict[int, list[dict]] = {}
        for art in articles:
            rid = art["release_id"]
            if rid is None:
                continue
            article_map.setdefault(int(rid), []).append(
                {
                    "article_id": art["article_id"],
                    "kind": art["kind"],
                    "title": art["title"],
                    "publish_date": art["publish_date"],
                    "url": art["url"],
                }
            )

        result = [
            {
                "release_id": r["release_id"],
                "year": r["year"],
                "month": r["month"],
                "title": r["title"],
                "publish_date": r["publish_date"],
                "data_url": r["data_url"],
                "articles": article_map.get(int(r["release_id"]), []),
            }
            for r in rels
        ]

    return {"total": len(result), "releases": result}
