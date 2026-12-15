# Architecture

```mermaid
flowchart LR
  subgraph Clients
    T["Voyageur<br/>navigateur"]
    P["Partenaire<br/>navigateur"]
  end
  subgraph Edge["Réseau edge"]
    SITE["Site des voyageurs<br/>Next.js"]
    X["Extranet<br/>Vue 3 + nginx"]
    G["Passerelle<br/>NestJS"]
    N["Notifications<br/>NestJS + Socket.IO"]
  end
  subgraph Internal["Réseau interne (sans accès extérieur)"]
    B["Réservations<br/>Symfony"]
    W["Workers Symfony<br/>outbox · paiements · expiration"]
    PAY["Paiement<br/>NestJS"]
    R["Analyse des avis<br/>Python"]
    MQ[("RabbitMQ<br/>safarhub.events")]
    DB[("PostgreSQL<br/>gateway · booking · payments")]
    M["SMTP<br/>(Mailpit en local)"]
  end
  T --> SITE
  P --> X
  SITE -- "/api, /auth (même origine)" --> G
  X -- "/api, /auth, /ws" --> G & N
  G -- "/api/**" --> B
  G -- "/api/payments/**" --> PAY
  PAY -. "jeton de service, montant à payer" .-> B
  B --> DB
  PAY --> DB
  G --> DB
  W -- "booking.*" --> MQ
  PAY -- "payment.*" --> MQ
  MQ -- "payment.succeeded" --> W
  MQ -- "booking.cancelled, booking.payment_rejected, booking.expired" --> PAY
  MQ -- "booking.*, payment.refunded" --> N
  MQ -- "review.submitted" --> R
  R -. "jeton de service, analyse" .-> B
  N --> M
  ST["Stripe<br/>(mode test, optionnel)"]
  PAY -. "PaymentIntent, remboursements" .-> ST
  ST -. "webhook signé" .-> G
```

| Service | Rôle | Données |
|---|---|---|
| **Réservations** (Symfony) | Catalogue, inventaire par nuit (chambres) et par départ (excursions), réservations et leur cycle de vie, codes promo, avis, favoris, factures PDF, RGPD, extranet | base `booking` |
| **Passerelle** (NestJS) | Comptes, inscription des voyageurs, jetons, rôles, limitation du débit, routage | base `gateway` |
| **Paiement** (NestJS) | Paiement par carte (prestataire simulé ou Stripe en mode test, derrière une interface), idempotence, remboursements, webhooks | base `payments` |
| **Analyse des avis** (Python) | Tonalité et thèmes de chaque avis, en FR/EN/AR ([REVIEWS.md](REVIEWS.md)) | aucune (résultat stocké par le service de réservation) |
| **Notifications** (NestJS) | E-mails au voyageur dans sa langue, notifications en temps réel aux partenaires | aucune |
| **Site** (Next.js) | Recherche, fiches et avis, tunnel de réservation et de paiement (code promo, Stripe), compte voyageur (factures, avis, favoris, mes données) | — |
| **Extranet** (Vue 3) | Tarifs et disponibilités, réservations, arrivées et départs, excursions, avis analysés, codes promo | — |

## Cycle de vie d'une réservation

```mermaid
stateDiagram-v2
  [*] --> held: le voyageur réserve<br/>(chambres bloquées 15 min)
  held --> confirmed: payment.succeeded
  held --> expired: délai dépassé<br/>(chambres remises en vente)
  held --> cancelled: abandon
  confirmed --> cancelled: annulation<br/>(remboursement selon conditions)
  confirmed --> checked_in: arrivée (séjour)
  checked_in --> completed: départ
  confirmed --> completed: excursion effectuée
  confirmed --> no_show: non présenté
```

Le cycle est une machine à états **Symfony Workflow** : une transition impossible (« arrivée » d'une réservation annulée…) est refusée par construction.

## La saga paiement → confirmation

```mermaid
sequenceDiagram
  participant V as Voyageur
  participant B as Réservations
  participant P as Paiement
  participant Q as RabbitMQ
  V->>B: POST /api/bookings/stays
  B->>B: UPDATE conditionnel de l'inventaire + réservation "held" (1 transaction)
  B-->>V: 201 (référence, total, fin du blocage)
  V->>P: POST /api/payments (Idempotency-Key)
  P->>B: GET /api/internal/bookings/{id} (jeton de service)
  B-->>P: statut "held", montant
  P->>P: débit + payment.succeeded dans l'outbox (1 transaction)
  P->>Q: payment.succeeded
  Q->>B: payment.succeeded
  alt réservation encore "held"
    B->>Q: booking.confirmed
  else réservation expirée ou annulée
    B->>Q: booking.payment_rejected
    Q->>P: booking.payment_rejected
    P->>Q: payment.refunded (remboursement intégral)
  end
```

## Choix techniques

**1. Aucune surréservation, sans verrou applicatif.**
Une réservation est une seule requête : `UPDATE room_night SET sold = sold + :n WHERE … AND allotment - sold >= :n`. PostgreSQL l'applique atomiquement ; sous concurrence, la seconde transaction attend la première puis réévalue la condition. Si une seule nuit manque, la transaction entière est annulée : rien n'est réservé à moitié. C'est plus simple et plus sûr qu'un « lire, vérifier en PHP, écrire ».

**2. Un inventaire par nuit.**
Chaque type de chambre a une ligne par nuit (prix, chambres en vente, vendues, fermeture). Les prix du week-end, les fermetures et les changements d'allotement se font nuit par nuit ; la recherche est une seule requête groupée, quel que soit le nombre d'établissements.

**3. Un blocage limité dans le temps.**
Pendant le paiement, les chambres sont réservées 15 minutes, puis libérées par un worker. Un paiement arrivé juste après le délai confirme quand même si les chambres sont encore bloquées ; une fois libérées, le paiement est remboursé automatiquement. Le voyageur ne perd jamais d'argent, et l'hôtel ne vend jamais deux fois.

**4. Une saga par événements plutôt qu'un appel synchrone.**
Le paiement n'appelle pas le service de réservation pour confirmer : il publie `payment.succeeded`. Si le service de réservation est indisponible un moment, la confirmation arrive dès son retour ; si la réservation n'est plus confirmable, la compensation (remboursement) est déclenchée par un autre événement.

**5. Outbox transactionnelle des deux côtés.**
Réservations et paiements écrivent leurs événements dans leur propre base, dans la même transaction que le changement, puis un relais les publie. Un débit ou une confirmation n'est jamais « perdu » parce que RabbitMQ était indisponible.

**6. Montants en centimes, en dirhams.**
Tous les montants sont des entiers (centimes de MAD) : aucun calcul d'argent en virgule flottante. Les prix sont figés dans la réservation au moment où elle est faite. EUR et USD ne sont que des conversions d'affichage.

**7. Le partenaire est une organisation.**
Le jeton d'un partenaire porte son organisation (`org`) ; chaque requête de l'extranet est filtrée par organisation dans le service de réservation. Une ressource d'une autre organisation répond 404, comme si elle n'existait pas.

**8. Un site rendu côté serveur, une même origine.**
Le site Next.js rend les pages côté serveur (référencement) et relaie `/api` et `/auth` vers la passerelle : le navigateur ne parle qu'à une seule origine (CSP `connect-src 'self'`), et le cookie de session reste `HttpOnly` et `SameSite=Strict`.

**9. Codes promo sans course possible.**
Un code s'applique par une mise à jour conditionnelle (`redemptions < max_redemptions`), comme l'inventaire, et une contrainte unique (code, voyageur) empêche un second usage. La réduction ne porte que sur l'hébergement, jamais sur la taxe de séjour. Si la réservation expire ou est annulée avant paiement, le code est rendu. Tous les codes invalides reçoivent la même réponse (on ne peut pas deviner lesquels existent).

**10. L'IA dans un service à part.**
L'analyse des avis tourne dans son propre service Python, alimenté par un événement. Elle peut être lente, tomber ou être remplacée par un modèle plus lourd sans toucher au parcours de réservation ; l'avis est publié tout de suite et l'analyse arrive ensuite. Le service de réservation valide ce qu'il reçoit (thèmes connus, scores bornés) : il fait confiance au service, pas aveuglément à son contenu.

**11. RGPD par conception.**
L'export réunit les données des deux services qui en détiennent (compte dans la passerelle, réservations, avis et favoris dans le service de réservation). La suppression demande le mot de passe, est refusée tant qu'un séjour est à venir, **anonymise** les réservations passées (les montants restent, pour la comptabilité) et signe les avis « Voyageur », puis supprime le compte et ses sessions.

## Ce qui viendrait ensuite

- Cache de la recherche (Redis) avec invalidation à chaque changement d'inventaire, et limites de débit partagées pour plusieurs réplicas du service de réservation.
- Un modèle entraîné pour les avis, comparé au modèle lexical sur le même jeu d'évaluation.
- CMI (paiement marocain) derrière la même interface que Stripe.
