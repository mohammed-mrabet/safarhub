"""One 'review.submitted' event -> one analysis stored in the booking API."""

from __future__ import annotations

import json
import logging
import re
from collections import OrderedDict
from enum import Enum

from prometheus_client import Counter, Histogram

from .analyzer import analyze
from .booking_client import BookingClient, NotFound

log = logging.getLogger("reviews")

PROCESSED = Counter("reviews_events_total", "Review events handled", ["outcome"])
SENTIMENT = Counter("reviews_sentiment_total", "Analysed reviews by label and language", ["label", "language"])
DURATION = Histogram("reviews_analysis_seconds", "Time to analyse and store one review")

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
MAX_COMMENT = 2000


class Outcome(str, Enum):
    ACK = "ack"
    RETRY = "retry"
    DEAD_LETTER = "dead-letter"


class RecentIds:
    """Bounded memory of processed event ids (RabbitMQ delivers at least once)."""

    def __init__(self, capacity: int = 10_000) -> None:
        self._ids: OrderedDict[str, None] = OrderedDict()
        self._capacity = capacity

    def __contains__(self, key: str) -> bool:
        return key in self._ids

    def add(self, key: str) -> None:
        self._ids[key] = None
        if len(self._ids) > self._capacity:
            self._ids.popitem(last=False)


class Worker:
    def __init__(self, booking: BookingClient) -> None:
        self._booking = booking
        self._seen = RecentIds()

    async def handle(self, body: bytes, retries: int, max_retries: int) -> Outcome:
        try:
            event = json.loads(body)
            event_id = event["eventId"]
            payload = event["payload"]
            review_id = payload["reviewId"]
            comment = payload["comment"]
            if event.get("type") != "review.submitted" or event.get("version") != 1:
                raise ValueError("unexpected event")
            if not UUID.match(str(review_id)) or not isinstance(comment, str) or not 0 < len(comment) <= MAX_COMMENT:
                raise ValueError("bad payload")
        except (ValueError, KeyError, TypeError):
            PROCESSED.labels("malformed").inc()
            return Outcome.DEAD_LETTER

        if event_id in self._seen:
            PROCESSED.labels("duplicate").inc()
            return Outcome.ACK

        try:
            with DURATION.time():
                result = analyze(comment)
                await self._booking.save_analysis(review_id, result.to_payload())
        except NotFound:
            PROCESSED.labels("gone").inc()
            self._seen.add(event_id)
            return Outcome.ACK
        except Exception as exc:  # network, 5xx...: transient
            log.warning("Analysis of %s failed (%s), retry %d/%d", review_id, type(exc).__name__, retries, max_retries)
            PROCESSED.labels("error").inc()
            return Outcome.RETRY if retries < max_retries else Outcome.DEAD_LETTER

        self._seen.add(event_id)
        SENTIMENT.labels(result.label, result.language).inc()
        PROCESSED.labels("analysed").inc()
        log.info("Review %s analysed: %s (%s)", review_id, result.label, result.language)
        return Outcome.ACK
