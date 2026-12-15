"""Explainable review analysis: overall sentiment and sentiment per theme.

For each clause of the review:
  1. every sentiment word gets its lexicon score, multiplied by the modifier
     next to it ("très", "very", "جدا") and flipped by a negation just before
     it ("pas", "not", "غير"), but never across "and" ("pas cher et propre");
  2. the score is attributed to the nearest theme word in the clause
     ("propre" → cleanliness, "staff" → staff, "الفطور" → breakfast);
     a sentiment word that is itself a theme word ("propre", "noisy") counts
     for its own theme.
The words that decided each theme are returned as evidence.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from . import MODEL_VERSION
from .lexicon import aspect_of, is_conjunction, is_general, is_negation, modifier_of, sentiment_of
from .text import clauses, detect_language, tokens

NEGATION_WINDOW = 2
ASPECT_WINDOW = 4
THRESHOLD = 0.2


@dataclass
class Analysis:
    language: str
    sentiment: float
    label: str
    aspects: dict[str, float]
    evidence: dict[str, list[str]] = field(default_factory=dict)

    def to_payload(self) -> dict:
        return {
            "language": self.language,
            "sentiment": round(self.sentiment, 3),
            "label": self.label,
            "aspects": {a: round(s, 3) for a, s in self.aspects.items()},
            "evidence": self.evidence,
            "model": MODEL_VERSION,
        }


def _squash(x: float) -> float:
    """Maps any sum to ]-1, 1[ (one strong word ≈ 0.6, three ≈ 0.95)."""
    return math.tanh(x / 1.5)


def _negated(words: list[str], i: int, lang: str) -> bool:
    # An Arabic word carrying the "and" prefix (و) starts a new conjunct.
    if lang == "ar" and words[i].startswith("و") and len(words[i]) > 3:
        return False
    for j in range(i - 1, max(-1, i - 1 - NEGATION_WINDOW), -1):
        if is_conjunction(words[j], lang):
            return False
        if is_negation(words[j], lang):
            return True
    return False


def _language(text: str) -> str:
    """Stop words first; when they do not decide (short reviews), the lexicon that knows more words wins."""
    lang = detect_language(text)
    if lang == "ar":
        return lang
    hits = {
        candidate: sum(1 for w in tokens(text, candidate) if sentiment_of(w, candidate) is not None or aspect_of(w, candidate))
        for candidate in ("fr", "en")
    }
    other = "en" if lang == "fr" else "fr"
    return other if hits[other] > hits[lang] else lang


def analyze(text: str) -> Analysis:
    lang = _language(text)
    total = 0.0
    sums: dict[str, float] = {}
    evidence: dict[str, list[str]] = {}

    for clause in clauses(text):
        words = tokens(clause, lang)
        # Theme words, and words about the place as a whole ("general": counted overall only).
        themes = [(i, a) for i, w in enumerate(words) if (a := aspect_of(w, lang) or ("general" if is_general(w, lang) else None))]
        for i, word in enumerate(words):
            score = sentiment_of(word, lang)
            if score is None:
                continue
            # Modifiers before ("très propre") or, in Arabic, after ("نظيفة جدا").
            for j in (i - 1, i + 1) if lang == "ar" else (i - 1,):
                if 0 <= j < len(words) and (m := modifier_of(words[j], lang)) is not None:
                    score *= m
            if _negated(words, i, lang):
                score = -score * 0.8  # "pas très propre" is negative, but less than "sale"
            total += score
            own = aspect_of(word, lang)
            target = own
            if target is None and themes:
                distance, nearest = min((abs(i - j), a) for j, a in themes)
                target = nearest if distance <= ASPECT_WINDOW else None
            if target is not None and target != "general":
                sums[target] = sums.get(target, 0.0) + score
                evidence.setdefault(target, [])
                if word not in evidence[target]:
                    evidence[target].append(word)

    aspects = {a: _squash(s) for a, s in sums.items()}
    sentiment = _squash(total)
    has_pos = any(s >= 0.3 for s in aspects.values())
    has_neg = any(s <= -0.3 for s in aspects.values())
    if has_pos and has_neg:
        label = "mixed"
    elif sentiment > THRESHOLD:
        label = "positive"
    elif sentiment < -THRESHOLD:
        label = "negative"
    else:
        label = "neutral"
    return Analysis(lang, sentiment, label, aspects, {a: w[:5] for a, w in evidence.items()})
