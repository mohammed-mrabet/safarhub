# syntax=docker/dockerfile:1.7
FROM python:3.13-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-compile -r requirements.txt \
 && useradd --system --uid 10001 --no-create-home reviews
COPY reviews ./reviews
USER 10001
EXPOSE 8002
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8002/health', timeout=2)" || exit 1
CMD ["uvicorn", "reviews.app:app", "--host", "0.0.0.0", "--port", "8002", "--no-server-header"]
