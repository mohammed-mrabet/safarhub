"""Quality of the analysis on a labelled set (benchmark/dataset.json).

    python -m reviews.benchmark

Reports, per language: accuracy of the overall label, and precision / recall
of theme detection (a theme counts as found only with the right polarity).
The set is small and written by the author of the lexicons: the numbers are
optimistic and only meant to catch regressions.
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

from .analyzer import analyze

DATASET = Path(__file__).resolve().parent.parent / "benchmark" / "dataset.json"
MIN_LABEL_ACCURACY = 0.8
MIN_ASPECT_F1 = 0.75


def evaluate(items: list[dict]) -> dict[str, dict[str, float]]:
    stats: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for item in items:
        result = analyze(item["text"])
        for lang in (result.language, "all"):
            s = stats[lang]
            s["n"] += 1
            s["label_ok"] += result.label == item["label"]
            found = {a: "+" if v > 0 else "-" for a, v in result.aspects.items() if abs(v) >= 0.15}
            expected = item["aspects"]
            s["tp"] += sum(1 for a, p in found.items() if expected.get(a) == p)
            s["fp"] += sum(1 for a, p in found.items() if expected.get(a) != p)
            s["fn"] += sum(1 for a, p in expected.items() if found.get(a) != p)
    report = {}
    for lang, s in stats.items():
        precision = s["tp"] / max(1, s["tp"] + s["fp"])
        recall = s["tp"] / max(1, s["tp"] + s["fn"])
        report[lang] = {
            "reviews": int(s["n"]),
            "label_accuracy": round(s["label_ok"] / s["n"], 3),
            "aspect_precision": round(precision, 3),
            "aspect_recall": round(recall, 3),
            "aspect_f1": round(2 * precision * recall / max(1e-9, precision + recall), 3),
        }
    return report


def main() -> int:
    report = evaluate(json.loads(DATASET.read_text(encoding="utf-8"))["items"])
    print(f"{'lang':<5} {'n':>3} {'label':>7} {'P':>6} {'R':>6} {'F1':>6}")
    for lang in ("fr", "en", "ar", "all"):
        r = report.get(lang)
        if r:
            print(f"{lang:<5} {r['reviews']:>3} {r['label_accuracy']:>7.2f} {r['aspect_precision']:>6.2f} {r['aspect_recall']:>6.2f} {r['aspect_f1']:>6.2f}")
    ok = report["all"]["label_accuracy"] >= MIN_LABEL_ACCURACY and report["all"]["aspect_f1"] >= MIN_ASPECT_F1
    print("OK" if ok else "BELOW THRESHOLD")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
