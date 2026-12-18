from __future__ import annotations

import json
import shutil
import sqlite3
import sys
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))
from backend.db import CITY_ORDER_RANK  # noqa: E402
from backend.global_data import get_global_cities  # noqa: E402

DB_PATH = BASE_DIR / "stats_2026.sqlite"
SRC_DIR = BASE_DIR / "minitool"
DIST_DIR = BASE_DIR / "minitool_dist"
ZIP_PATH = BASE_DIR / "dist" / "70city-hpi-minitool.zip"

ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"
OFFSET = 850  # encodes 85.0 ~ 214.5 into 2 base36 chars
MIN_YEAR = 2020

# Hand-verified pinyin and initials for all 70 NBS cities (accurate for polyphones like 重庆/长沙/长春/厦门/蚌埠)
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


def encode_value(val: float | None) -> str:
    if val is None:
        return "__"
    scaled = round(val * 10) - OFFSET
    if scaled < 0 or scaled >= 36 * 36:
        raise ValueError(f"Value out of encodable range: {val}")
    hi, lo = divmod(scaled, 36)
    return ALPHABET[hi] + ALPHABET[lo]


def decode_value(token: str) -> float | None:
    if token == "__":
        return None
    val = (ALPHABET.index(token[0]) * 36 + ALPHABET.index(token[1]) + OFFSET) / 10.0
    return val


def build() -> None:
    conn = sqlite3.connect(f"{DB_PATH.resolve().as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        releases = conn.execute(
            "SELECT release_id, year, month, publish_date FROM release WHERE year >= ? ORDER BY year ASC, month ASC",
            (MIN_YEAR,),
        ).fetchall()
        latest = releases[-1]
        latest_year = int(latest["year"])
        latest_month = int(latest["month"])
        publish_date = str(latest["publish_date"])
        periods = [f"{int(r['year']):04d}-{int(r['month']):02d}" for r in releases]
        release_idx_map = {int(r["release_id"]): i for i, r in enumerate(releases)}

        city_rows = conn.execute(
            """
            SELECT c.city_id, c.city_name, c.tier_label, p.province
            FROM dim_city c
            LEFT JOIN city_population p ON p.city_name = c.city_name
            """
        ).fetchall()
        city_rows.sort(
            key=lambda r: (CITY_ORDER_RANK.get(r["city_name"], len(CITY_ORDER_RANK)), int(r["city_id"]))
        )

        city_index = {int(r["city_id"]): i for i, r in enumerate(city_rows)}
        cities_meta = []
        for r in city_rows:
            name = r["city_name"]
            if name not in CITY_PINYIN:
                raise KeyError(f"Missing pinyin mapping for city: {name}")
            py, ini = CITY_PINYIN[name]
            cities_meta.append(
                {
                    "n": name,
                    "p": r["province"] or "",
                    "t": r["tier_label"],
                    "py": py,
                    "ini": ini,
                    "r": "d",
                }
            )

        overseas_cities = get_global_cities()
        for gc in overseas_cities:
            is_q = gc.get("frequency") == "quarterly"
            pts = []
            for rec in gc.get("records", []):
                y = int(rec["year"])
                p = int(rec["period"])
                lbl = f"{y:04d}-Q{p}" if is_q else f"{y:04d}-{p:02d}"
                pts.append([lbl, round(float(rec["mom"]), 2)])
            cities_meta.append(
                {
                    "n": gc["city_name"],
                    "p": gc.get("country", ""),
                    "t": gc.get("country", ""),
                    "py": gc.get("pinyin", ""),
                    "ini": gc.get("initials", ""),
                    "r": "o",
                    "f": "q" if is_q else "m",
                    "src": gc.get("source_name", ""),
                    "srcs": gc.get("source_short", ""),
                    "idx": gc.get("index_short", "综合住宅"),
                    "pts": pts,
                }
            )

        dwellings = [
            {"code": "new", "short": "新房", "full": "新房"},
            {"code": "second", "short": "二手房", "full": "二手房"},
        ]
        areas = [
            {"code": "all", "optionLabel": "不限面积", "label": "全部面积"},
            {"code": "le90", "optionLabel": "90㎡及以下", "label": "90㎡及以下"},
            {"code": "90to144", "optionLabel": "90-144㎡", "label": "90-144㎡"},
            {"code": "gt144", "optionLabel": "144㎡以上", "label": "144㎡以上"},
        ]

        dwelling_idx_map = {d["code"]: i for i, d in enumerate(dwellings)}
        area_idx_map = {a["code"]: i for i, a in enumerate(areas)}

        num_periods = len(periods)
        total_slots = len(city_rows) * 2 * 4 * num_periods
        slots: list[float | None] = [None] * total_slots

        rows = conn.execute(
            """
            SELECT p.release_id, p.city_id, p.dwelling_code, p.area_code, p.value
            FROM price_index p
            WHERE p.metric_code = 'mom'
            """
        ).fetchall()

        filled = 0
        for row in rows:
            rid = int(row["release_id"])
            if rid not in release_idx_map:
                continue
            ci = city_index[int(row["city_id"])]
            di = dwelling_idx_map[row["dwelling_code"]]
            ai = area_idx_map[row["area_code"]]
            pi = release_idx_map[rid]
            pos = ((ci * 2 + di) * 4 + ai) * num_periods + pi
            slots[pos] = float(row["value"])
            filled += 1

        tokens = [encode_value(v) for v in slots]
        packed = "".join(tokens)

        # Verify 100% lossless round-trip across every single record
        for idx, orig in enumerate(slots):
            decoded = decode_value(packed[idx * 2 : idx * 2 + 2])
            if orig is None:
                assert decoded is None
            else:
                assert abs(decoded - orig) < 1e-9, f"Mismatch at {idx}: {orig} != {decoded}"

        payload = {
            "year": latest_year,
            "month": latest_month,
            "publishDate": publish_date,
            "offset": OFFSET,
            "periods": periods,
            "dwellings": dwellings,
            "areas": areas,
            "cities": cities_meta,
            "packed": packed,
        }
    finally:
        conn.close()

    # Clean output dir and populate files
    if DIST_DIR.exists():
        shutil.rmtree(DIST_DIR)
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    for fname in ("index.html", "app.js"):
        shutil.copy2(SRC_DIR / fname, DIST_DIR / fname)

    css_text = (SRC_DIR / "styles.css").read_text(encoding="utf-8")
    css_text = css_text.replace("https://tailwindcss.com", "tailwindcss")
    (DIST_DIR / "styles.css").write_text(css_text, encoding="utf-8")

    data_js = (
        "/* Generated from stats_2026.sqlite (NBS 70-city housing price index) */\n"
        "window.HPI_DATA = "
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        + ";\n"
    )
    (DIST_DIR / "data.js").write_text(data_js, encoding="utf-8")

    # Build clean zip with index.html directly at root
    ZIP_PATH.parent.mkdir(parents=True, exist_ok=True)
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()

    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for file_path in sorted(DIST_DIR.rglob("*")):
            if file_path.is_file():
                arcname = file_path.relative_to(DIST_DIR).as_posix()
                zf.write(file_path, arcname=arcname)

    print(f"Built offline minitool: {filled}/{total_slots} records encoded losslessly")
    print(f"Dist dir: {DIST_DIR}")
    for p in sorted(DIST_DIR.iterdir()):
        print(f"  {p.name:12s} {p.stat().st_size:8d} bytes")
    print(f"Zip path: {ZIP_PATH} ({ZIP_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    build()
