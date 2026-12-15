FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY VERSION ./VERSION
COPY backend ./backend
COPY frontend ./frontend
COPY stats_2026.sqlite ./stats_2026.sqlite

ENV HPI_DB_PATH=/app/stats_2026.sqlite
EXPOSE 8000

CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
