from __future__ import annotations

import os
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import db
from .schemas import (
    HealthResponse,
    MetaResponse,
    RankingResponse,
    ReleasesResponse,
    SeriesResponse,
)

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
VERSION_FILE = BASE_DIR / "VERSION"


def read_version() -> str:
    """版本号唯一来源：仓库根目录 VERSION（容器内由 Dockerfile 复制）。"""
    try:
        return VERSION_FILE.read_text(encoding="utf-8").strip().lstrip("vV")
    except FileNotFoundError:
        return "0.0.0"


APP_VERSION = read_version()

app = FastAPI(
    title="70城住宅价格指数 API",
    description="基于国家统计局 70 个大中城市商品住宅销售价格指数（stats_2026.sqlite）的查询接口",
    version=APP_VERSION,
)

cors_origins_env = os.getenv("HPI_CORS_ORIGINS", "*").strip()
cors_origins = (
    ["*"]
    if cors_origins_env == "*"
    else [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse, tags=["System"])
def api_health() -> dict:
    return {**db.get_health(), "version": APP_VERSION}


@app.get("/api/meta", response_model=MetaResponse, tags=["Dashboard"])
def api_meta() -> dict:
    try:
        return db.get_meta()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except db.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/series", response_model=SeriesResponse, tags=["Dashboard"])
def api_series(
    city_id: Optional[int] = Query(default=None, description="城市 ID（优先于 city）"),
    city: Optional[str] = Query(default=None, description="城市名称，如 重庆、上海、北京"),
    dwelling: str = Query(default="new", description="住宅类型: new | second"),
    area: str = Query(default="all", description="面积分类: all | le90 | 90to144 | gt144"),
    year: Optional[int] = Query(default=None, description="查询年份，默认最新年份"),
) -> dict:
    try:
        return db.get_series(
            city_id=city_id,
            city=city,
            dwelling=dwelling,
            area=area,
            year=year,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except db.BadRequestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except db.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/ranking", response_model=RankingResponse, tags=["Analytics"])
def api_ranking(
    dwelling: str = Query(default="new", description="住宅类型: new | second"),
    area: str = Query(default="all", description="面积分类: all | le90 | 90to144 | gt144"),
    metric: str = Query(default="mom", description="指标类型: mom | yoy | ytd"),
    year: Optional[int] = Query(default=None, description="查询年份，默认最新年份"),
    month: Optional[int] = Query(default=None, ge=1, le=12, description="查询月份，默认该年最新月份"),
    tier: Optional[int] = Query(default=None, ge=1, le=3, description="城市能级: 1 一线 | 2 二线 | 3 三线"),
    order: Literal["desc", "asc"] = Query(default="desc", description="排序方向: desc | asc"),
) -> dict:
    try:
        return db.get_ranking(
            dwelling=dwelling,
            area=area,
            metric=metric,
            year=year,
            month=month,
            tier=tier,
            order=order,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except db.BadRequestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except db.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/releases", response_model=ReleasesResponse, tags=["Analytics"])
def api_releases() -> dict:
    try:
        return db.get_releases()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

    @app.get("/", include_in_schema=False)
    def serve_index() -> FileResponse:
        return FileResponse(FRONTEND_DIR / "index.html")
