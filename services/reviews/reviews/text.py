"""Language detection, normalisation and splitting of a review into clauses."""

from __future__ import annotations

import re
import unicodedata

ARABIC = re.compile(r"[؀-ۿ]")
# Arabic diacritics (harakat) and the tatweel stretching character.
AR_MARKS = re.compile(r"[ً-ٰٟـ]")
WORD = re.compile(r"[\w'’-]+", re.UNICODE)

FR_HINTS = {"le", "la", "les", "et", "est", "très", "trop", "chambre", "nous", "avec", "pas", "un", "une", "des", "du", "mais", "bien", "était"}
EN_HINTS = {"the", "and", "is", "was", "very", "room", "we", "with", "not", "a", "but", "great", "were", "too", "of"}

# Words that start a new clause: what follows usually changes topic or tone.
CONTRAST = {"mais", "cependant", "pourtant", "par contre", "but", "however", "although", "though", "لكن", "ولكن", "لكنّ", "غير أن"}


def detect_language(text: str) -> str:
    if len(ARABIC.findall(text)) >= 3:
        return "ar"
    words = {w.lower() for w in WORD.findall(text)}
    return "en" if len(words & EN_HINTS) > len(words & FR_HINTS) else "fr"


def strip_accents(word: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", word) if unicodedata.category(c) != "Mn")


def normalize_arabic(word: str) -> str:
    """Spelling variants mapped to one form: أ/إ/آ → ا, ة → ه, ى → ي, no diacritics."""
    word = AR_MARKS.sub("", word)
    word = re.sub("[أإآ]", "ا", word)
    return word.replace("ة", "ه").replace("ى", "ي")


def normalize(word: str, language: str) -> str:
    word = word.lower().strip("'’-")
    if language == "ar":
        return normalize_arabic(word)
    return strip_accents(word).replace("’", "'")


def clauses(text: str) -> list[str]:
    """Splits on sentence punctuation, commas and contrast words ("mais", "but", "لكن")."""
    parts = re.split(r"[.!?;:\n،؛؟]+|,", text)
    out: list[str] = []
    for part in parts:
        pieces = [part]
        for word in sorted(CONTRAST, key=len, reverse=True):
            pieces = [p for chunk in pieces for p in re.split(rf"(?<!\w){re.escape(word)}(?!\w)", chunk, flags=re.I)]
        out.extend(p.strip() for p in pieces if p.strip())
    return out


def tokens(clause: str, language: str) -> list[str]:
    return [normalize(w, language) for w in WORD.findall(clause)]
