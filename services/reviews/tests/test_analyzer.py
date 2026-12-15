import pytest

from reviews.analyzer import analyze


def test_positive_review_with_themes_and_evidence():
    a = analyze("Chambre impeccable, personnel adorable et petit-déjeuner délicieux.")
    assert a.label == "positive"
    assert a.aspects["cleanliness"] > 0.5 and a.aspects["staff"] > 0.5 and a.aspects["breakfast"] > 0.5
    assert a.evidence["cleanliness"] == ["impeccable"]


@pytest.mark.parametrize(
    "text, aspect",
    [
        ("La chambre n'était pas propre.", "cleanliness"),
        ("The room was not clean.", "cleanliness"),
        ("The room wasn't clean.", "cleanliness"),
        ("الغرفة غير نظيفة", "cleanliness"),
    ],
)
def test_negation_flips_the_sentiment(text, aspect):
    assert analyze(text).aspects[aspect] < 0


def test_negation_does_not_cross_and():
    a = analyze("Pas cher et propre.")
    assert a.aspects["value"] > 0 and a.aspects["cleanliness"] > 0


def test_modifiers_strengthen_or_soften():
    assert analyze("Very clean room").aspects["cleanliness"] > analyze("Clean room").aspects["cleanliness"]
    assert analyze("A bit noisy").aspects["noise"] > analyze("Noisy").aspects["noise"]
    assert analyze("نظيفة جدا").aspects["cleanliness"] > analyze("نظيفة").aspects["cleanliness"]


def test_mixed_review():
    a = analyze("Personnel adorable mais la chambre était bruyante.")
    assert a.label == "mixed"
    assert a.aspects["staff"] > 0 > a.aspects["noise"]


def test_praise_of_the_place_is_not_attributed_to_a_theme():
    a = analyze("Riad magnifique et très propre.")
    assert a.evidence["cleanliness"] == ["propre"]


def test_neutral_and_payload_shape():
    a = analyze("Nous sommes arrivés mardi.")
    assert a.label == "neutral" and a.aspects == {}
    payload = analyze("Great breakfast").to_payload()
    assert set(payload) == {"language", "sentiment", "label", "aspects", "evidence", "model"}
    assert -1 <= payload["sentiment"] <= 1
