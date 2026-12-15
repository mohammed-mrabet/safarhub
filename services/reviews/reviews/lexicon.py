"""Hand-written lexicons (normalised forms: lower case, no accents, Arabic normalised).

Small on purpose: every word is here because it is frequent in hotel and tour
reviews, and anyone can read why a review got its score.
"""

from __future__ import annotations

from .text import normalize

ASPECTS = ("cleanliness", "staff", "breakfast", "location", "noise", "value", "comfort", "guide")

_SENTIMENT_RAW: dict[str, dict[str, float]] = {
    "fr": {
        # positive
        "propre": 1.0, "propres": 1.0, "impeccable": 1.2, "impeccables": 1.2, "magnifique": 1.2, "superbe": 1.2, "excellent": 1.2,
        "excellente": 1.2, "délicieux": 1.0, "délicieuse": 1.0, "adorable": 1.0, "adorables": 1.0, "chaleureux": 1.0,
        "chaleureuse": 1.0, "accueillant": 1.0, "accueillante": 1.0, "agréable": 0.8, "confortable": 0.9, "confortables": 0.9,
        "calme": 0.8, "parfait": 1.2, "parfaite": 1.2, "idéal": 1.0, "idéale": 1.0, "génial": 1.0, "top": 0.8, "bon": 0.6,
        "bonne": 0.6, "bien": 0.5, "beau": 0.8, "belle": 0.8, "rêve": 1.0, "soins": 0.8, "serviable": 1.0, "serviables": 1.0,
        "sympathique": 0.9, "gentil": 0.9, "gentille": 0.9, "gentils": 0.9, "spacieux": 0.8, "spacieuse": 0.8, "recommande": 1.0,
        "ravi": 1.0, "ravis": 1.0, "excellents": 1.2, "merveilleux": 1.2, "propreté": 0.3, "correct": 0.4, "correcte": 0.4,
        # negative
        "sale": -1.2, "sales": -1.2, "bruyant": -1.0, "bruyante": -1.0, "bruyants": -1.0, "bruit": -0.8, "cher": -0.8,
        "chère": -0.8, "chers": -0.8, "décevant": -1.0, "décevante": -1.0, "déçu": -1.0, "déçue": -1.0, "déçus": -1.0,
        "mauvais": -1.0, "mauvaise": -1.0, "horrible": -1.4, "désagréable": -1.0, "froid": -0.5, "étroit": -0.6,
        "étroite": -0.6, "vétuste": -0.8, "impoli": -1.2, "impolie": -1.2, "lent": -0.6, "poussiéreux": -1.0,
        "poussiéreuse": -1.0, "odeur": -0.6, "médiocre": -1.0, "moyen": -0.4, "moyenne": -0.4, "insuffisant": -0.8,
        "problème": -0.6, "panne": -0.8, "bémol": -0.4, "minuscule": -0.7,
    },
    "en": {
        "clean": 1.0, "spotless": 1.2, "beautiful": 1.1, "stunning": 1.2, "lovely": 1.0, "great": 1.0, "excellent": 1.2,
        "delicious": 1.0, "friendly": 1.0, "helpful": 1.0, "welcoming": 1.0, "comfortable": 0.9, "quiet": 0.8, "perfect": 1.2,
        "ideal": 1.0, "amazing": 1.2, "wonderful": 1.2, "nice": 0.7, "good": 0.6, "recommend": 1.0, "spacious": 0.8,
        "cozy": 0.8, "cosy": 0.8, "kind": 0.9, "fantastic": 1.2, "superb": 1.2,
        "dirty": -1.2, "noisy": -1.0, "noise": -0.8, "expensive": -0.8, "overpriced": -1.1, "disappointing": -1.0,
        "disappointed": -1.0, "bad": -1.0, "terrible": -1.4, "awful": -1.4, "rude": -1.2, "small": -0.4, "cramped": -0.8,
        "old": -0.4, "slow": -0.6, "smell": -0.7, "smelly": -1.0, "average": -0.4, "decent": 0.4, "poor": -1.0, "broken": -0.8, "cold": -0.5,
        "loud": -0.8, "tiny": -0.7,
    },
    "ar": {
        "نظيف": 1.0, "نظيفة": 1.0, "رائع": 1.2, "رائعة": 1.2, "ممتاز": 1.2, "ممتازة": 1.2, "لذيذ": 1.0, "لذيذة": 1.0,
        "لطيف": 1.0, "لطيفة": 1.0, "لطفاء": 1.0, "جميل": 1.0, "جميلة": 1.0, "مريح": 0.9, "مريحة": 0.9, "هادئ": 0.8,
        "هادئة": 0.8, "مثالي": 1.1, "مثالية": 1.1, "مناسب": 0.8, "مناسبة": 0.8, "معقول": 0.6, "ودود": 1.0, "ودودون": 1.0, "أنصح": 1.0, "شكرا": 0.4, "رائعون": 1.2,
        "متسخ": -1.2, "متسخة": -1.2, "وسخ": -1.2, "قذر": -1.3, "قذرة": -1.3, "ضجيج": -0.9, "ضوضاء": -0.9, "مزعج": -1.0,
        "مزعجة": -1.0, "غالي": -0.8, "غالية": -0.8, "مرتفع": -0.5, "سيء": -1.1, "سيئ": -1.1, "سيئة": -1.1, "مخيب": -1.0,
        "صغير": -0.3, "صغيرة": -0.3, "بطيء": -0.6, "رائحة": -0.6,
    },
}

# The place itself ("Riad magnifique", "beautiful hotel"): praise of the whole, not of a theme.
_GENERAL_RAW = {
    "fr": {"riad", "hôtel", "hotel", "kasbah", "séjour", "maison", "endroit", "lieu", "établissement", "expérience", "tout"},
    "en": {"riad", "hotel", "kasbah", "stay", "place", "house", "experience", "everything", "trip"},
    "ar": {"رياض", "الرياض", "فندق", "الفندق", "قصبة", "إقامة", "الإقامة", "تجربة", "المكان"},
}

# A negation does not cross "and": "pas cher et propre" → cheap AND clean.
_CONJUNCTIONS_RAW = {"fr": {"et", "ou", "puis"}, "en": {"and", "or", "then"}, "ar": {"و", "أو", "ثم"}}

_NEGATIONS_RAW = {
    "fr": {"pas", "jamais", "aucun", "aucune", "sans", "ni", "guère"},
    "en": {"not", "no", "never", "without", "nor"},
    "ar": {"غير", "لا", "ليس", "ليست", "لم", "ما"},
}

# Multipliers; below 1 they soften ("un peu", "a bit").
_MODIFIERS_RAW = {
    "fr": {"très": 1.5, "trop": 1.3, "vraiment": 1.4, "super": 1.4, "tellement": 1.4, "si": 1.2, "peu": 0.6, "assez": 0.9, "extrêmement": 1.6},
    "en": {"very": 1.5, "really": 1.4, "so": 1.3, "extremely": 1.6, "too": 1.3, "bit": 0.6, "quite": 1.1, "little": 0.7, "super": 1.4},
    "ar": {"جدا": 1.5, "كثير": 1.3, "كثيرا": 1.3, "للغاية": 1.5, "قليلا": 0.6, "جداً": 1.5},
}

_ASPECTS_RAW: dict[str, dict[str, set[str]]] = {
    "cleanliness": {
        "fr": {"propre", "propres", "propreté", "sale", "sales", "poussiéreux", "poussiéreuse", "ménage", "odeur", "impeccable", "impeccables"},
        "en": {"clean", "spotless", "dirty", "cleanliness", "dusty", "smell", "smelly", "housekeeping"},
        "ar": {"نظيف", "نظيفة", "نظافة", "متسخ", "متسخة", "وسخ", "قذر", "قذرة", "رائحة"},
    },
    "staff": {
        "fr": {"personnel", "accueil", "équipe", "staff", "réception", "hôte", "hôtes", "hôtesse", "gérant", "serveur", "serviable",
               "serviables", "gentil", "gentille", "gentils", "chaleureux", "chaleureuse", "accueillant", "accueillante", "impoli", "soins"},
        "en": {"staff", "reception", "host", "hosts", "service", "friendly", "helpful", "welcoming", "rude", "team", "kind", "owner"},
        "ar": {"الموظفون", "موظف", "موظفين", "الموظفين", "الموظفون", "استقبال", "الاستقبال", "لطفاء", "ودود", "ودودون", "الخدمة", "خدمة"},
    },
    "breakfast": {
        "fr": {"petit-déjeuner", "petit-déj", "déjeuner", "dîner", "repas", "cuisine", "tajine"},
        "en": {"breakfast", "food", "dinner", "meal", "meals", "lunch"},
        "ar": {"فطور", "الفطور", "عشاء", "العشاء", "أكل", "الأكل", "طعام", "الطعام", "غداء"},
    },
    "location": {
        "fr": {"emplacement", "situé", "située", "quartier", "place", "médina", "vue", "plage", "centre"},
        "en": {"location", "located", "area", "view", "views", "beach", "medina", "central", "neighbourhood", "neighborhood"},
        "ar": {"موقع", "الموقع", "مكان", "المكان", "إطلالة", "الإطلالة"},
    },
    "noise": {
        "fr": {"bruit", "bruyant", "bruyante", "bruyants", "calme", "sonore", "silence"},
        "en": {"noise", "noisy", "quiet", "loud"},
        "ar": {"ضجيج", "الضجيج", "ضوضاء", "هادئ", "هادئة", "مزعج", "مزعجة"},
    },
    "value": {
        "fr": {"prix", "cher", "chère", "chers", "tarif", "rapport", "qualité-prix"},
        "en": {"price", "prices", "expensive", "value", "overpriced", "cheap", "money"},
        "ar": {"سعر", "السعر", "الأسعار", "غالي", "غالية", "مرتفع"},
    },
    "comfort": {
        "fr": {"chambre", "chambres", "lit", "lits", "literie", "confortable", "confortables", "spacieux", "spacieuse", "climatisation",
               "douche", "salle", "étroit", "étroite", "minuscule"},
        "en": {"room", "rooms", "bed", "beds", "comfortable", "spacious", "small", "cramped", "shower", "bathroom", "tiny"},
        "ar": {"غرفة", "الغرفة", "غرف", "الغرف", "سرير", "مريح", "مريحة", "صغيرة"},
    },
    "guide": {
        "fr": {"guide", "guides", "excursion", "visite", "chauffeur"},
        "en": {"guide", "guides", "tour", "driver"},
        "ar": {"مرشد", "المرشد", "جولة", "الجولة", "الرحلة", "السائق"},
    },
}

# Normalised once, in the same way the text is.
GENERAL = {lang: {normalize(w, lang) for w in words} for lang, words in _GENERAL_RAW.items()}
CONJUNCTIONS = {lang: {normalize(w, lang) for w in words} for lang, words in _CONJUNCTIONS_RAW.items()}
SENTIMENT = {lang: {normalize(w, lang): s for w, s in words.items()} for lang, words in _SENTIMENT_RAW.items()}
NEGATIONS = {lang: {normalize(w, lang) for w in words} for lang, words in _NEGATIONS_RAW.items()}
MODIFIERS = {lang: {normalize(w, lang): m for w, m in words.items()} for lang, words in _MODIFIERS_RAW.items()}
ASPECT_WORDS = {
    aspect: {lang: {normalize(w, lang) for w in words} for lang, words in by_lang.items()} for aspect, by_lang in _ASPECTS_RAW.items()
}


def arabic_variants(word: str) -> list[str]:
    """Arabic attaches "and" (و) and "the" (ال) to the word: try the forms without them."""
    out = [word]
    for prefix in ("و", "ف", "ب"):
        if len(word) > 3 and word.startswith(prefix):
            out.append(word[1:])
    for w in list(out):
        if len(w) > 4 and w.startswith("ال"):
            out.append(w[2:])
    return out


def forms(word: str, lang: str) -> list[str]:
    """The word, plus its forms without Arabic prefixes or a plural "s"."""
    if lang == "ar":
        return arabic_variants(word)
    return [word, word[:-1]] if word.endswith("s") and len(word) > 4 else [word]


def sentiment_of(word: str, lang: str) -> float | None:
    table = SENTIMENT[lang]
    return next((table[f] for f in forms(word, lang) if f in table), None)


def modifier_of(word: str, lang: str) -> float | None:
    table = MODIFIERS[lang]
    return next((table[f] for f in forms(word, lang) if f in table), None)


def is_negation(word: str, lang: str) -> bool:
    # English contractions: "wasn't", "isn't", "didn't".
    return word.endswith("n't") or any(f in NEGATIONS[lang] for f in forms(word, lang))


def is_general(word: str, lang: str) -> bool:
    return any(f in GENERAL[lang] for f in forms(word, lang))


def is_conjunction(word: str, lang: str) -> bool:
    return word in CONJUNCTIONS[lang]


def aspect_of(word: str, lang: str) -> str | None:
    for aspect in ASPECTS:
        if any(f in ASPECT_WORDS[aspect][lang] for f in forms(word, lang)):
            return aspect
    return None
