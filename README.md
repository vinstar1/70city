# 70城住宅价格指数看板（前后端分离对接版）

参考 `70城房价指数看板_精简版.html` 的移动端精简视觉风格与交互体验，接入 `stats_2026.sqlite`（国家统计局 2026 年 1–11 月 70 个大中城市商品住宅销售价格指数）构建的完整前后端项目。

## 目录结构

```text
.
├── stats_2026.sqlite      # 国家统计局 70 城房价指数数据库（只读访问）
├── backend/
│   ├── __init__.py
│   ├── db.py              # SQLite 只读连接与 SQL 查询层
│   ├── schemas.py         # Pydantic 响应模型
│   └── main.py            # FastAPI 路由、CORS 及静态前端托管
├── frontend/
│   ├── index.html         # 看板页面骨架
│   ├── styles.css         # 精简自适应样式（支持深/浅色模式）
│   └── app.js             # API 对接、缓存、取消竞态请求与 SVG 折线图
├── tests/
│   └── test_api.py        # 后端接口与数据一致性自动化测试
├── requirements.txt
├── Dockerfile
└── docker-compose.yml
```

## 快速启动

### 方式一：本地 Python 启动

```bash
pip install -r requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

启动后访问：
- 看板页面：http://127.0.0.1:8000/
- Swagger API 文档：http://127.0.0.1:8000/docs

### 方式二：Docker Compose 启动

```bash
docker compose up -d --build
```

## 后端 API 接口

| 接口 | 说明 |
| --- | --- |
| `GET /api/health` | 健康检查与数据库记录统计 |
| `GET /api/meta` | 获取维表元数据（70 城列表按人口排名、住宅类型、面积、指标、年份与数据说明） |
| `GET /api/series` | 查询指定条件下的最新月份 KPI（环比/同比/累计）及同年 1–12 月环比、同比双折线序列（同时附带累计序列） |
| `GET /api/ranking` | 查询指定期次与维度下的城市涨跌排行榜（支持按一二三线筛选） |
| `GET /api/releases` | 查询各月发布期次及关联统计解读文章 |

### `/api/series` 查询示例

```text
GET /api/series?city=上海&dwelling=second&area=le90&year=2026
```

## 运行测试

```bash
pytest -v
```
