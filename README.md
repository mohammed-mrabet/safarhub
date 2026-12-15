# SafarHub — réservation d'hôtels, de riads et d'excursions au Maroc

![CI](https://github.com/mohammed-mrabet/safarhub/actions/workflows/ci.yml/badge.svg)

SafarHub est une plateforme de réservation pour le tourisme au Maroc :
- les **voyageurs** cherchent un riad, un hôtel ou une excursion, réservent et paient en ligne, en **français, anglais ou arabe** (affichage de droite à gauche), avec les prix en **MAD, EUR ou USD** ;
- les **partenaires** (hôtels, riads, organisateurs d'excursions) gèrent leurs tarifs, leurs disponibilités et leurs réservations dans un **extranet**.

| Couche | Technologies |
|---|---|
| Réservations (cœur métier) | **PHP 8.3, Symfony 7.4**, Doctrine ORM, Workflow, PostgreSQL 16 |
| Passerelle d'API, paiement, notifications | **NestJS 11** (TypeScript), TypeORM, RabbitMQ, Socket.IO |
| Site des voyageurs | **Next.js 15** (rendu serveur), React 19, i18n FR/EN/AR |
| Extranet des partenaires | **Vue 3**, Pinia, Vue Router, Vite |
| Livraison | Docker Compose, **Jenkins**, GitHub Actions, Trivy, gitleaks, SonarQube |
| Tests | PHPUnit, Jest, Vitest, **Playwright** (navigateur), axe (accessibilité) |

> Projet personnel de démonstration, réalisé en décembre 2026. Les établissements, les excursions, les prix et les voyageurs sont **fictifs**, et le paiement est **simulé** : aucun argent ne circule. J'ai conçu et développé ce projet avec l'aide d'un assistant IA ; j'ai relu, exécuté et testé chaque partie, et je peux en expliquer les choix (voir `docs/`).

| Site des voyageurs | En arabe, de droite à gauche |
|---|---|
| ![Accueil](docs/screenshots/site-accueil.png) | ![Arabe](docs/screenshots/site-arabe.png) |
| **Fiche d'un riad, prix en dollars** | **Paiement (mode test)** |
| ![Riad](docs/screenshots/site-riad-usd.png) | ![Paiement](docs/screenshots/site-paiement.png) |
| **Extranet : tarifs et disponibilités** | **Extranet : une réservation** |
| ![Tarifs](docs/screenshots/extranet-tarifs.png) | ![Réservation](docs/screenshots/extranet-reservation.png) |

## Ce que le projet montre

**Pour le voyageur**
- Recherche par ville, dates et nombre de voyageurs ; seules les chambres disponibles **chaque nuit** du séjour sont proposées, au prix exact (tarifs du week-end, taxe de séjour).
- Réservation d'une chambre ou de places sur un départ d'excursion, puis paiement par carte. La chambre est **bloquée 15 minutes** pendant le paiement, puis remise en vente si le voyageur ne paie pas.
- E-mail de confirmation dans sa langue, suivi de ses réservations, annulation avec le **remboursement calculé selon les conditions** (flexible, modérée, non remboursable).
- Site en **français, anglais et arabe** ; prix en **MAD, EUR ou USD** (EUR et USD indicatifs, paiement en MAD).

**Pour l'hôtelier ou l'organisateur d'excursions**
- **Calendrier des tarifs et disponibilités** : prix par nuit, chambres en vente, fermetures, par période et par jour de la semaine.
- Liste des réservations, arrivées et départs du jour, non-présentation, annulation avec remboursement intégral au voyageur.
- Départs d'excursions programmés en série ; annuler un départ annule et rembourse tous les voyageurs inscrits.
- Notification **en temps réel** de chaque nouvelle réservation.

**Pour l'équipe technique**
- **Aucune surréservation possible**, même quand plusieurs voyageurs réservent la dernière chambre au même instant : chaque réservation est une mise à jour SQL conditionnelle atomique. Le scénario de bout en bout le prouve avec 12 réservations simultanées : une seule réussit.
- **Saga** entre microservices : paiement → confirmation de la réservation ; annulation, ou paiement arrivé trop tard → remboursement automatique. Messages via RabbitMQ avec **outbox transactionnelle** (aucun événement perdu), consommateurs **idempotents**.
- **Paiement** : clés d'idempotence (jamais de double débit), montant toujours lu côté serveur, numéro de carte jamais stocké, protection contre le test de cartes en série. Le prestataire est derrière une interface : brancher Stripe ou CMI ne touche qu'une classe.
- **Sécurité** : jetons RS256 et JWKS, rotation des refresh tokens avec détection de vol, comptes de service OAuth2, rôles voyageur / partenaire / administrateur, **cloisonnement par organisation** (un hôtel ne voit jamais les réservations d'un autre), CSP stricte avec nonce. Détails et correspondance OWASP Top 10 : [docs/SECURITY.md](docs/SECURITY.md).
- **Qualité** : près de 150 tests automatisés, un scénario de bout en bout de 30 contrôles, des tests Playwright dans un vrai navigateur et un audit d'accessibilité WCAG AA ; PHPStan niveau 8, TypeScript strict.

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

**Cartes de test** : `4242 4242 4242 4242` est acceptée, `4000 0000 0000 0002` est refusée, `4000 0000 0000 9995` signale des fonds insuffisants. Date d'expiration future et CVC quelconques.

## Tests

| Partie | Commande | Contenu |
|---|---|---|
| Réservations (Symfony) | `cd services/booking-api && php bin/phpunit` | 44 tests, sur SQLite **et** PostgreSQL 16 |
| Passerelle | `cd services/gateway && npm test` | 43 tests (inscription, rôles, organisations, routage, jetons) |
| Paiement | `cd services/payments && npm test` | 15 tests (idempotence, refus, remboursements, outbox) |
| Notifications | `cd services/notifications && npm test` | 32 tests (contrat des événements, e-mails FR/EN/AR, temps réel) |
| Site des voyageurs | `cd apps/site && npm test` | 6 tests (prix et devises, redirections sûres, langues) |
| Extranet | `cd apps/extranet && npm test` | 9 tests (client d'API, calendrier, formats) |
| Pile complète | `cd e2e && npm ci && npm run smoke` | 30 contrôles : saga, remboursement, concurrence, cloisonnement |
| Navigateur | `cd e2e && npx playwright test` | 9 scénarios, dont un audit d'accessibilité |

## Organisation du dépôt

```
services/
  booking-api/     Symfony — catalogue, inventaire par nuit et par départ, réservations, extranet
  gateway/         NestJS — authentification, inscription, rôles, limitation du débit, routage
  payments/        NestJS — paiements par carte (prestataire simulé), idempotence, remboursements
  notifications/   NestJS — e-mails (FR/EN/AR) et temps réel, à partir des événements
apps/
  site/            Next.js — site des voyageurs
  extranet/        Vue 3 — extranet des partenaires
e2e/               scénario de bout en bout + tests navigateur Playwright
jenkins/           Jenkins (et SonarQube) configurés par du code
docs/              architecture, sécurité, événements
```

## Feuille de route

La phase 1 (ce dépôt) pose le cœur de la plateforme. Prévu ensuite :
- **analyse des avis clients par IA** (service Python) : sentiment et thèmes (propreté, accueil, petit-déjeuner…), en français, anglais et arabe ;
- **Kubernetes et observabilité** (Prometheus, Grafana), comme dans mon projet [TalentPipe](https://github.com/mohammed-mrabet/talentpipe).

Pour aller plus loin : [Architecture](docs/ARCHITECTURE.md) · [Sécurité](docs/SECURITY.md) · [Événements](docs/EVENTS.md) · [Jenkins](jenkins/README.md)
