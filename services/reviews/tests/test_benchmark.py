import json

from fastapi.testclient import TestClient

from reviews.app import app
from reviews.benchmark import DATASET, MIN_ASPECT_F1, MIN_LABEL_ACCURACY, evaluate


def test_quality_stays_above_the_thresholds():
    report = evaluate(json.loads(DATASET.read_text(encoding="utf-8"))["items"])
    assert report["all"]["label_accuracy"] >= MIN_LABEL_ACCURACY
    assert report["all"]["aspect_f1"] >= MIN_ASPECT_F1
    for lang in ("fr", "en", "ar"):
        assert report[lang]["aspect_f1"] >= 0.7, lang


def test_http_endpoints():
    client = TestClient(app)
    assert client.get("/health").json()["model"].startswith("lexicon")
    res = client.post("/analyze", json={"text": "الفطور لذيذ"})
    assert res.status_code == 200 and res.json()["language"] == "ar"
    assert client.post("/analyze", json={"text": ""}).status_code == 422
    assert "reviews_events_total" in client.get("/metrics").text
