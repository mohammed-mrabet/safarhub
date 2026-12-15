import json

from reviews.booking_client import NotFound
from reviews.worker import Outcome, Worker

REVIEW = "0190a2b0-0000-7000-8000-000000000001"


class FakeBooking:
    def __init__(self, fail: Exception | None = None):
        self.saved: list[tuple[str, dict]] = []
        self.fail = fail

    async def save_analysis(self, review_id, payload):
        if self.fail:
            raise self.fail
        self.saved.append((review_id, payload))


def event(comment="Chambre très propre", event_id="e1", **override):
    body = {"eventId": event_id, "type": "review.submitted", "version": 1, "payload": {"reviewId": REVIEW, "comment": comment, "rating": 5}}
    body.update(override)
    return json.dumps(body).encode()


async def test_analyses_and_stores_once():
    booking = FakeBooking()
    worker = Worker(booking)
    assert await worker.handle(event(), 0, 5) is Outcome.ACK
    assert await worker.handle(event(), 0, 5) is Outcome.ACK  # redelivered
    assert len(booking.saved) == 1
    review_id, payload = booking.saved[0]
    assert review_id == REVIEW and payload["label"] == "positive" and payload["aspects"]["cleanliness"] > 0


async def test_malformed_events_go_to_the_dead_letter_queue():
    worker = Worker(FakeBooking())
    assert await worker.handle(b"{oops", 0, 5) is Outcome.DEAD_LETTER
    assert await worker.handle(event(type="review.deleted"), 0, 5) is Outcome.DEAD_LETTER
    assert await worker.handle(event(comment=""), 0, 5) is Outcome.DEAD_LETTER
    assert await worker.handle(event(comment="x" * 2001), 0, 5) is Outcome.DEAD_LETTER
    bad_id = json.dumps({"eventId": "e", "type": "review.submitted", "version": 1, "payload": {"reviewId": "1", "comment": "ok"}}).encode()
    assert await worker.handle(bad_id, 0, 5) is Outcome.DEAD_LETTER


async def test_transient_errors_are_retried_then_parked():
    worker = Worker(FakeBooking(fail=ConnectionError("down")))
    assert await worker.handle(event(), 0, 5) is Outcome.RETRY
    assert await worker.handle(event(), 5, 5) is Outcome.DEAD_LETTER


async def test_a_deleted_review_is_acknowledged():
    assert await Worker(FakeBooking(fail=NotFound(REVIEW))).handle(event(), 0, 5) is Outcome.ACK
