# SafarHub — réservation d'hôtels, de riads et d'excursions au Maroc

![CI](https://github.com/mohammed-mrabet/safarhub/actions/workflows/ci.yml/badge.svg)

SafarHub est une plateforme de réservation pour le tourisme au Maroc :
- les **voyageurs** cherchent un riad, un hôtel ou une excursion, réservent et paient en ligne, en **français, anglais ou arabe** (affichage de droite à gauche), avec les prix en **MAD, EUR ou USD** ;
- les **partenaires** (hôtels, riads, organisateurs d'excursions) gèrent leurs tarifs, leurs disponibilités et leurs réservations dans un **extranet**.

| Couche | Technologies |
|---|---|
| Réservations (cœur métier) | **PHP 8.3, Symfony 7.4**, Doctrine ORM, Workflow, PostgreSQL 16, Dompdf (factures) |
| Passerelle d'API, paiement, notifications | **NestJS 11** (TypeScript), TypeORM, RabbitMQ, Socket.IO, **Stripe** (mode test) |
| Analyse des avis (IA) | **Python 3.13**, FastAPI, aio-pika : sentiment et thèmes en FR/EN/AR |
| Site des voyageurs | **Next.js 15** (rendu serveur), React 19, i18n FR/EN/AR |
| Extranet des partenaires | **Vue 3**, Pinia, Vue Router, Vite |
| Livraison | Docker Compose, **Kubernetes** (Kustomize, kind en CI), **Jenkins**, GitHub Actions, Trivy, gitleaks, SonarQube |
| Observabilité | **Prometheus**, **Grafana**, alertes |
| Tests | PHPUnit, Jest, Vitest, pytest, **Playwright** (navigateur), axe (accessibilité) |

> Projet personnel de démonstration, réalisé en décembre 2026. Les établissements, les excursions, les prix, les voyageurs et les avis sont **fictifs**, et le paiement est **simulé** (ou Stripe en **mode test**) : aucun argent ne circule. J'ai conçu et développé ce projet avec l'aide d'un assistant IA ; j'ai relu, exécuté et testé chaque partie, et je peux en expliquer les choix (voir `docs/`).

| Site des voyageurs | En arabe, de droite à gauche |
|---|---|
| ![Accueil](docs/screenshots/site-accueil.png) | ![Arabe](docs/screenshots/site-arabe.png) |
| **Fiche d'un riad, prix en dollars** | **Paiement (mode test)** |
| ![Riad](docs/screenshots/site-riad-usd.png) | ![Paiement](docs/screenshots/site-paiement.png) |
| **Extranet : tarifs et disponibilités** | **Extranet : une réservation** |
| ![Tarifs](docs/screenshots/extranet-tarifs.png) | ![Réservation](docs/screenshots/extranet-reservation.png) |
| **Extranet : avis analysés par thème** | **Avis sur la fiche d'un établissement** |
| ![Avis clients](docs/screenshots/extranet-avis.png) | ![Avis](docs/screenshots/site-avis.png) |

## Ce que le projet montre

**Pour le voyageur**
- Recherche par ville, dates et nombre de voyageurs ; seules les chambres disponibles **chaque nuit** du séjour sont proposées, au prix exact (tarifs du week-end, taxe de séjour).
- Réservation d'une chambre ou de places sur un départ d'excursion, puis paiement par carte. La chambre est **bloquée 15 minutes** pendant le paiement, puis remise en vente si le voyageur ne paie pas.
- E-mail de confirmation dans sa langue, suivi de ses réservations, annulation avec le **remboursement calculé selon les conditions** (flexible, modérée, non remboursable).
- Site en **français, anglais et arabe** ; prix en **MAD, EUR ou USD** (EUR et USD indicatifs, paiement en MAD).
- **Codes promo**, **facture PDF**, **favoris**, **avis** après le séjour (avec la réponse de l'établissement), et un espace **« Mes données »** : export de toutes ses données et suppression du compte (RGPD).

**Pour l'hôtelier ou l'organisateur d'excursions**
- **Calendrier des tarifs et disponibilités** : prix par nuit, chambres en vente, fermetures, par période et par jour de la semaine.
- Liste des réservations, arrivées et départs du jour, non-présentation, annulation avec remboursement intégral au voyageur.
- Départs d'excursions programmés en série ; annuler un départ annule et rembourse tous les voyageurs inscrits.
- Notification **en temps réel** de chaque nouvelle réservation.
- **Avis clients analysés par IA** : tonalité et thèmes (propreté, accueil, petit-déjeuner, bruit…) en français, anglais et arabe, avec les **thèmes à améliorer en priorité** ; réponse publique aux avis.
- **Codes promo** de l'établissement (pourcentage, période, nombre d'utilisations, durée minimale) et factures PDF.

**Pour l'équipe technique**
- **Aucune surréservation possible**, même quand plusieurs voyageurs réservent la dernière chambre au même instant : chaque réservation est une mise à jour SQL conditionnelle atomique. Le scénario de bout en bout le prouve avec 12 réservations simultanées : une seule réussit.
- **Saga** entre microservices : paiement → confirmation de la réservation ; annulation, ou paiement arrivé trop tard → remboursement automatique. Messages via RabbitMQ avec **outbox transactionnelle** (aucun événement perdu), consommateurs **idempotents**.
- **Paiement** : clés d'idempotence (jamais de double débit), montant toujours lu côté serveur, numéro de carte jamais stocké, protection contre le test de cartes en série. Deux prestataires derrière la même interface : simulé (par défaut) ou **Stripe en mode test**, avec Payment Element et **webhooks signés** ([docs/STRIPE.md](docs/STRIPE.md)).
- **Analyse des avis** : un service Python consomme `review.submitted`, renvoie l'analyse avec son propre compte de service, et sa qualité est **mesurée** sur un jeu d'avis étiquetés dans la CI ([docs/REVIEWS.md](docs/REVIEWS.md)).
- **Kubernetes** : manifestes Kustomize déployés sur un vrai cluster (kind) à chaque push, Pod Security `restricted`, NetworkPolicies vérifiées par la CI, HPA, CronJob ; **Prometheus et Grafana** avec un tableau de bord et des alertes métier et sécurité ([docs/KUBERNETES.md](docs/KUBERNETES.md)).
- **Sécurité** : jetons RS256 et JWKS, rotation des refresh tokens avec détection de vol, comptes de service OAuth2, rôles voyageur / partenaire / administrateur, **cloisonnement par organisation** (un hôtel ne voit jamais les réservations d'un autre), CSP stricte avec nonce. Détails et correspondance OWASP Top 10 : [docs/SECURITY.md](docs/SECURITY.md).
- **Qualité** : près de 200 tests automatisés, un scénario de bout en bout de 47 contrôles (sur Docker Compose **et** sur Kubernetes), des tests Playwright dans un vrai navigateur et un audit d'accessibilité WCAG AA ; PHPStan niveau 8, TypeScript strict.

## Démarrer

Prérequis : Docker et Docker Compose.

```bash
./scripts/generate-secrets.sh      # mots de passe aléatoires + paire de clés RS256 dans .env
docker compose up -d --build --wait
docker compose exec -T booking-api php bin/console app:demo:seed   # catalogue de démonstration (fictif)
grep SEED_ .env                                                    # identifiants des comptes
```

| Adresse | Contenu |
|---|---|
| http://localhost:3001 | Site des voyageurs (compte de démo : `voyageur@safarhub.local`, ou créez le vôtre) |
| http://localhost:8080 | Extranet partenaires (`riads@`, `hotels@` ou `tours@safarhub.local`, mot de passe `SEED_DEMO_PASSWORD`) |
| http://localhost:8025 | E-mails envoyés (Mailpit) |
| http://localhost:15672 | Console RabbitMQ |
| http://localhost:9090, http://localhost:3003 | Prometheus et Grafana, avec `docker compose --profile observability up -d` |

**Cartes de test** : `4242 4242 4242 4242` est acceptée, `4000 0000 0000 0002` est refusée, `4000 0000 0000 9995` signale des fonds insuffisants. Date d'expiration future et CVC quelconques. **Codes promo** de démonstration : `BIENVENUE10` (10 %, tous établissements) et `RIAD15` (15 % dès 2 nuits, riads de démo).

Paiement avec Stripe en mode test : [docs/STRIPE.md](docs/STRIPE.md). Déploiement sur Kubernetes : [docs/KUBERNETES.md](docs/KUBERNETES.md).

## Tests

| Partie | Commande | Contenu |
|---|---|---|
| Réservations (Symfony) | `cd services/booking-api && php bin/phpunit` | 56 tests, sur SQLite **et** PostgreSQL 16 (dont codes promo, avis, factures, RGPD) |
| Passerelle | `cd services/gateway && npm test` | 47 tests (inscription, rôles, organisations, routage, jetons, suppression de compte) |
| Paiement | `cd services/payments && npm test` | 27 tests (idempotence, refus, remboursements, outbox, **Stripe** : intents, webhooks signés) |
| Analyse des avis | `cd services/reviews && pytest && python -m reviews.benchmark` | 20 tests + mesure de qualité sur 36 avis étiquetés |
| Notifications | `cd services/notifications && npm test` | 32 tests (contrat des événements, e-mails FR/EN/AR, temps réel) |
| Site des voyageurs | `cd apps/site && npm test` | 6 tests (prix et devises, redirections sûres, langues) |
| Extranet | `cd apps/extranet && npm test` | 10 tests (client d'API, calendrier, formats, priorités des avis) |
| Pile complète | `cd e2e && npm ci && npm run smoke` | 47 contrôles : saga, remboursement, concurrence, cloisonnement, codes promo, factures, avis analysés, RGPD |
| Navigateur | `cd e2e && npx playwright test` | 12 scénarios, dont un audit d'accessibilité |

## Organisation du dépôt

```
services/
  booking-api/     Symfony — catalogue, inventaire par nuit et par départ, réservations, extranet
  gateway/         NestJS — authentification, inscription, rôles, limitation du débit, routage
  payments/        NestJS — paiements (simulé ou Stripe en mode test), idempotence, remboursements
  reviews/         Python — analyse des avis (sentiment et thèmes, FR/EN/AR) et jeu d'évaluation
  notifications/   NestJS — e-mails (FR/EN/AR) et temps réel, à partir des événements
apps/
  site/            Next.js — site des voyageurs
  extranet/        Vue 3 — extranet des partenaires
e2e/               scénario de bout en bout + tests navigateur Playwright
deploy/k8s/        Kubernetes (Kustomize) : base, overlays ci et production
infra/             PostgreSQL (une base par service), Prometheus, Grafana, alertes
jenkins/           Jenkins (et SonarQube) configurés par du code
docs/              architecture, sécurité, événements, avis, Stripe, Kubernetes
```

## Évolutions

- **Phase 1** : le cœur de la plateforme (recherche, inventaire, réservation, saga de paiement, extranet, trois langues).
- **Phase 2** (cette version) : analyse des avis par IA, Kubernetes et observabilité, codes promo, factures, favoris, RGPD, Stripe en mode test.
- Pistes : cache de la recherche (Redis) et stockage partagé des limites de débit pour plusieurs réplicas du service de réservation ; un modèle d'analyse des avis entraîné, comparé au modèle lexical sur le même jeu d'évaluation.

Pour aller plus loin : [Architecture](docs/ARCHITECTURE.md) · [Sécurité](docs/SECURITY.md) · [Événements](docs/EVENTS.md) · [Avis](docs/REVIEWS.md) · [Stripe](docs/STRIPE.md) · [Kubernetes et observabilité](docs/KUBERNETES.md) · [Jenkins](jenkins/README.md)
