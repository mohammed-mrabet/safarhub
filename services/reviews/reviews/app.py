"""HTTP surface: health, Prometheus metrics and an internal /analyze endpoint; the consumer runs alongside."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pydantic import BaseModel, Field

from . import MODEL_VERSION
from .analyzer import analyze
from .booking_client import BookingClient, TokenProvider
from .config import Settings
from .consumer import consume
from .worker import Worker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = Settings.from_env()
    stop = asyncio.Event()
    async with httpx.AsyncClient(timeout=10) as http:
        worker = Worker(BookingClient(settings, http, TokenProvider(settings, http)))
        task = asyncio.create_task(consume(settings, worker, stop)) if settings.amqp_url else None
        yield
        stop.set()
        if task:
            task.cancel()


app = FastAPI(title="SafarHub reviews", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


class AnalyzeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "model": MODEL_VERSION}


@app.get("/metrics")
def metrics() -> Response:
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.post("/analyze")
def analyze_text(body: AnalyzeRequest) -> dict:
    """Internal only (never routed by the gateway): handy to try the model."""
    if not body.text.strip():
        raise HTTPException(422, "Empty text")
    return analyze(body.text).to_payload()
