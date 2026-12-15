# Contrat des événements

Échange RabbitMQ `safarhub.events` (type *topic*), messages persistants. Enveloppe commune :

```json
{ "eventId": "uuid", "type": "booking.confirmed", "version": 1, "occurredAt": "2027-02-10T13:00:00+00:00", "payload": { } }
```

Livraison **au moins une fois** : chaque consommateur est idempotent (`eventId`, `paymentId`). Un message invalide part dans la file *dead-letter* du consommateur ; une erreur passagère est réessayée jusqu'à 5 fois avec un délai croissant.

| Événement | Émis par | Contenu (en plus de la réservation\*) | Consommé par |
|---|---|---|---|
| `booking.confirmed` | Réservations | — | Notifications : e-mail de confirmation au voyageur, temps réel au partenaire |
| `booking.cancelled` | Réservations | `refundAmount`, `reason`, `cancelledBy` (`traveller` ou `partner`) | Paiement : remboursement ; Notifications : e-mail |
| `booking.expired` | Réservations | — | Notifications : temps réel au voyageur ; Paiement : annulation du *PaymentIntent* Stripe non payé |
| `booking.status_changed` | Réservations | `from`, `to`, `changedBy` | Notifications : temps réel au partenaire |
| `booking.payment_rejected` | Réservations | `bookingId`, `paymentId`, `amount`, `reason` (seulement ces champs) | Paiement : remboursement intégral |
| `payment.succeeded` | Paiement | `paymentId`, `bookingId`, `bookingReference`, `amount`, `currency` | Réservations : confirmation (saga) |
| `review.submitted` | Réservations | `reviewId`, `orgId`, `propertyId`, `excursionId`, `rating`, `comment`, `locale` (ni nom ni e-mail) | Analyse des avis : sentiment et thèmes, renvoyés par `PUT /api/internal/reviews/{id}/analysis` |
| `payment.refunded` | Paiement | `paymentId`, `bookingId`, `bookingReference`, `amount`, `currency`, `reason`, `customerEmail`, `locale` | Notifications : e-mail si le remboursement ne fait pas suite à une annulation |

\* Champs de la réservation : `bookingId`, `reference`, `kind` (`stay` ou `excursion`), `status`, `orgId`, `customerId`, `guestName`, `guestEmail`, `locale` (`fr`, `en`, `ar`), `title`, `city`, `checkIn`, `checkOut`, `startsAt`, `adults`, `children`, `total` (centimes de MAD), `currency`, `paymentId`.

Files : `booking.payments` (Réservations), `payments.booking-events` (Paiement), `notifications.booking-events` (Notifications), `reviews.events` (Analyse des avis), chacune avec sa file `.dlq` ou `.dead`.

Exception : `review.submitted` ne contient que les champs indiqués dans sa ligne, pas ceux de la réservation.
