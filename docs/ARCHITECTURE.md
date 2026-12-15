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
  MQ -- "booking.cancelled, booking.payment_rejected" --> PAY
  MQ -- "booking.*, payment.refunded" --> N
  N --> M
```

| Service | Rôle | Données |
|---|---|---|
| **Réservations** (Symfony) | Catalogue, inventaire par nuit (chambres) et par départ (excursions), réservations et leur cycle de vie, extranet | base `booking` |
| **Passerelle** (NestJS) | Comptes, inscription des voyageurs, jetons, rôles, limitation du débit, routage | base `gateway` |
| **Paiement** (NestJS) | Paiement par carte (prestataire simulé derrière une interface), idempotence, remboursements | base `payments` |
| **Notifications** (NestJS) | E-mails au voyageur dans sa langue, notifications en temps réel aux partenaires | aucune |
| **Site** (Next.js) | Recherche, fiches, tunnel de réservation et de paiement, compte voyageur | — |
| **Extranet** (Vue 3) | Tarifs et disponibilités, réservations, arrivées et départs, excursions | — |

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

## Ce qui viendrait ensuite

- **Phase 2** : analyse des avis par IA (Python), Kubernetes, Prometheus et Grafana.
- Brancher un vrai prestataire (Stripe, CMI) : la carte serait alors saisie dans un champ du prestataire et ne transiterait plus par nos serveurs.
- Cache de la recherche (Redis) avec invalidation à chaque changement d'inventaire.
