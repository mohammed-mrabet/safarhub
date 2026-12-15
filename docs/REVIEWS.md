# Analyse des avis clients

Le service `services/reviews` (Python, FastAPI) lit chaque avis publié par un voyageur et en extrait :
- la **tonalité** globale : `positive`, `negative`, `mixed` (des thèmes positifs **et** négatifs) ou `neutral` ;
- les **thèmes** abordés, chacun avec un score de -1 à 1 : propreté, accueil, petit-déjeuner, emplacement, calme / bruit, rapport qualité-prix, confort, guide ;
- les **mots qui justifient** chaque thème (au plus 5), affichés à l'hôtelier au survol.

Il fonctionne en **français, anglais et arabe**, la langue étant détectée automatiquement.

## Fonctionnement

```mermaid
sequenceDiagram
  participant V as Voyageur
  participant B as Réservations
  participant Q as RabbitMQ
  participant R as Analyse des avis
  participant G as Passerelle
  V->>B: POST /api/bookings/{id}/review (séjour terminé, 60 jours max.)
  B->>Q: review.submitted (outbox)
  Q->>R: review.submitted
  R->>R: langue, propositions, négations, intensifs, thèmes
  R->>G: jeton de service (client credentials, rôle SERVICE_REVIEWS)
  R->>B: PUT /api/internal/reviews/{id}/analysis
  B->>B: validation (thèmes connus, scores bornés) puis enregistrement
```

L'analyse est **lexicale**, sans modèle à télécharger ni appel à une API externe : aucun avis ne quitte la plateforme. Elle repose sur :
1. le **découpage en propositions** (ponctuation, « mais », « but », « لكن ») : dans « Personnel adorable mais chambre bruyante », chaque moitié garde sa tonalité ;
2. des **lexiques** de sentiment et de thèmes par langue ; en arabe, la normalisation de l'écriture (أ إ آ → ا, ة → ه, voyelles retirées) et des préfixes (و، ف، ب، ال) ;
3. les **négations** (« pas », « not », « n't », « غير », « ليس ») dans une fenêtre de deux mots, arrêtée par une conjonction : « pas cher et propre » reste positif sur la propreté ;
4. les **intensifs et atténuateurs** (« très », « un peu », « very », « جدا ») ;
5. le **rattachement** d'un adjectif au thème le plus proche dans la proposition ; les mots qui décrivent le lieu en général (« riad », « hôtel », « séjour ») ne créent pas de thème.

Le service rejette les messages mal formés (file *dead-letter*), réessaie les erreurs passagères (5 fois), ignore les doublons (`eventId`) et ne reçoit **ni e-mail ni nom** du voyageur : seulement l'identifiant de l'avis, la note, le texte et la langue.

## Qualité mesurée

`python -m reviews.benchmark` évalue l'analyse sur 36 avis **fictifs** étiquetés à la main (12 par langue, `benchmark/dataset.json`). Un thème compte comme trouvé seulement avec la bonne polarité.

| Langue | Tonalité exacte | Précision thèmes | Rappel thèmes | F1 |
|---|---|---|---|---|
| Français | 1,00 | 1,00 | 1,00 | 1,00 |
| Anglais | 1,00 | 1,00 | 1,00 | 1,00 |
| Arabe | 0,92 | 1,00 | 0,94 | 0,97 |

**Ces chiffres sont optimistes** : le jeu de test est petit et a été écrit par l'auteur des lexiques. Ils servent à détecter une régression (la CI échoue sous 0,80 de tonalité exacte ou 0,75 de F1), pas à promettre une précision en conditions réelles. Les limites connues : ironie, fautes d'orthographe, darija écrite en lettres latines, comparaisons (« moins bien que l'an dernier »).

## Ce que voient les utilisateurs

- **Voyageurs** (fiche d'un établissement ou d'une excursion) : note moyenne, nombre d'avis, thèmes cités en positif et en négatif, derniers avis avec la réponse de l'établissement. Le nom affiché est le prénom et l'initiale (« Claire D. »).
- **Partenaires** (extranet, page *Avis clients*) : tableau des thèmes, **thèmes à améliorer en priorité** (le plus de mentions négatives d'abord), filtre par tonalité, réponse publique à chaque avis.
- **Équipe SafarHub** : modération (masquer ou republier un avis). Un partenaire ne peut pas masquer un avis négatif.

## Pour aller plus loin

Remplacer `analyzer.analyze` par un modèle multilingue (par exemple un modèle d'*aspect-based sentiment analysis* fine-tuné sur des avis d'hôtels) ne change que ce module : le contrat (`language`, `sentiment`, `label`, `aspects`, `evidence`, `model`) et le jeu d'évaluation restent les mêmes, ce qui permet de comparer les deux approches sur les mêmes avis.
