from reviews.text import clauses, detect_language, normalize, tokens


def test_language_detection():
    assert detect_language("الغرفة نظيفة جدا") == "ar"
    assert detect_language("The room was very clean and the staff friendly") == "en"
    assert detect_language("La chambre était très propre et le personnel adorable") == "fr"


def test_normalisation_removes_accents_and_arabic_variants():
    assert normalize("Délicieux", "fr") == "delicieux"
    assert normalize("نظيفةٌ", "ar") == "نظيفه"
    assert normalize("أكل", "ar") == "اكل"


def test_clauses_split_on_punctuation_and_contrast_words():
    assert clauses("Super accueil, mais chambre bruyante. Bon petit-déjeuner") == ["Super accueil", "chambre bruyante", "Bon petit-déjeuner"]
    assert clauses("Nice staff but noisy room") == ["Nice staff", "noisy room"]
    assert clauses("الموظفون لطفاء لكن الغرفة صغيرة") == ["الموظفون لطفاء", "الغرفة صغيرة"]


def test_tokens_keep_compound_words():
    assert "petit-dejeuner" in tokens("Le petit-déjeuner était bon", "fr")
