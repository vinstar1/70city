from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


Direction = Literal["up", "down", "flat"]


class HealthResponse(BaseModel):
    status: str
    version: str
    db_exists: bool
    release_count: int
    city_count: int
    record_count: int


class DatasetMeta(BaseModel):
    title: str
    source: str
    period: str
    latest_year: int
    latest_month: int
    latest_publish_date: str
    release_count: int
    city_count: int
    price_record_count: int
    methodology_note: str = ""


class DwellingOption(BaseModel):
    code: str
    name: str
    short_name: str
    sort_order: int


class AreaOption(BaseModel):
    code: str
    name: str
    label: str
    sort_order: int


class MetricOption(BaseModel):
    code: str
    name: str
    short_name: str
    base: str
    sort_order: int


class CityOption(BaseModel):
    city_id: int
    city_name: str
    tier: int
    tier_label: str
    population_wan: Optional[float] = None
    population_rank: Optional[int] = None
    province: Optional[str] = None
    pinyin: str = ""
    initials: str = ""
    region: str = "domestic"
    country: str = "中国"
    frequency: str = "monthly"
    supports_filters: bool = True
    source_name: str = "国家统计局"
    source_short: str = "统计局"
    index_name: str = ""
    index_short: str = ""


class MetaResponse(BaseModel):
    dataset: DatasetMeta
    years: list[int]
    dwellings: list[DwellingOption]
    areas: list[AreaOption]
    metrics: list[MetricOption]
    cities: list[CityOption]


class SeriesQueryInfo(BaseModel):
    city_id: int
    city_name: str
    tier: int
    tier_label: str
    population_wan: Optional[float] = None
    dwelling: str
    dwelling_name: str
    dwelling_short: str
    area: str
    area_name: str
    area_label: str
    year: int
    region: str = "domestic"
    country: str = "中国"
    frequency: str = "monthly"
    source_name: str = "国家统计局"
    source_short: str = "统计局"
    index_name: str = ""


class KpiItem(BaseModel):
    code: str
    label: str
    value: Optional[float] = None
    delta: Optional[float] = None
    direction: Direction = "flat"


class DualSeriesData(BaseModel):
    months: list[int] = Field(default_factory=lambda: list(range(1, 13)))
    periods: list[str] = Field(default_factory=lambda: [f"{i:02d}" for i in range(1, 13)])
    frequency: str = "monthly"
    year: int
    mom: list[Optional[float]]
    yoy: list[Optional[float]]
    ytd: list[Optional[float]]
    has_mom: bool
    has_yoy: bool
    has_ytd: bool


class SeriesResponse(BaseModel):
    query: SeriesQueryInfo
    latest_month: int
    latest_publish_date: str
    kpi: list[KpiItem]
    series: DualSeriesData


class RankingItem(BaseModel):
    rank: int
    city_id: int
    city_name: str
    tier: int
    tier_label: str
    population_wan: Optional[float] = None
    value: float
    delta: float
    direction: Direction


class RankingResponse(BaseModel):
    year: int
    month: int
    publish_date: str
    dwelling: str
    dwelling_name: str
    area: str
    area_label: str
    metric: str
    metric_short: str
    tier: Optional[int] = None
    order: Literal["desc", "asc"]
    items: list[RankingItem]


class ArticleSummary(BaseModel):
    article_id: int
    kind: str
    title: str
    publish_date: str
    url: str


class ReleaseItem(BaseModel):
    release_id: int
    year: int
    month: int
    title: str
    publish_date: str
    data_url: str
    articles: list[ArticleSummary] = Field(default_factory=list)


class ReleasesResponse(BaseModel):
    total: int
    releases: list[ReleaseItem]
