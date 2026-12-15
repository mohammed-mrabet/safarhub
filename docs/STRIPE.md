# Paiement avec Stripe (mode test)

Par défaut, SafarHub utilise un **prestataire simulé** : aucun compte n'est nécessaire et la CI tourne sans réseau. Le service de paiement sait aussi utiliser **Stripe en mode test** (aucun argent réel), en changeant une variable.

## Ce qui change avec Stripe

| | Prestataire simulé | Stripe |
|---|---|---|
| Saisie de la carte | formulaire du site, envoyé au service de paiement | **Payment Element** de Stripe (iframe) : le numéro ne passe jamais par SafarHub |
| Création | `POST /api/payments` (carte + `Idempotency-Key`) | `POST /api/payments/intents` → *PaymentIntent* créé par le serveur, au montant lu dans le service de réservation |
| Résultat | réponse immédiate (201 ou 402) | **webhook signé** `payment_intent.succeeded` / `payment_failed` / `canceled` |
| Remboursement | simulé | `refunds.create` avec une clé d'idempotence par événement |

Dans les deux cas, la suite est identique : `payment.succeeded` part par l'outbox, le service de réservation confirme (saga), une annulation déclenche le remboursement.

```mermaid
sequenceDiagram
  participant S as Site (navigateur)
  participant P as Paiement
  participant St as Stripe
  participant B as Réservations
  S->>P: POST /api/payments/intents (bookingId)
  P->>B: montant et statut de la réservation (jeton de service)
  P->>St: PaymentIntent (montant, MAD, métadonnées)
  P-->>S: client_secret + clé publique
  S->>St: confirmPayment (carte saisie dans l'iframe Stripe)
  St->>P: webhook payment_intent.succeeded (signé)
  P->>St: relecture du PaymentIntent (statut, montant, carte)
  P->>P: paiement "succeeded" + payment.succeeded dans l'outbox
```

## Sécurité

- **Signature du webhook** : vérifiée sur le corps brut (HMAC avec `STRIPE_WEBHOOK_SECRET`), refusée si elle a plus de 5 minutes (rejeu). La passerelle relaie le corps **sans le modifier** ; c'est la seule route de paiement publique.
- **L'événement n'est qu'une notification** : le service relit le *PaymentIntent* chez Stripe avant d'agir, et refuse un montant ou une devise différents de la réservation.
- **Idempotence** : chaque événement Stripe n'est traité qu'une fois (table `webhook_events`) ; recharger la page de paiement reprend le même *PaymentIntent* au lieu d'en créer un second.
- **Blocage expiré** : si le voyageur n'a pas payé dans les 15 minutes, le *PaymentIntent* est annulé (`booking.expired`). S'il a payé à la dernière seconde, la saga existante rembourse.
- **Clés de test uniquement** : le service refuse de démarrer avec une clé `sk_live_` ou `pk_live_`.
- **CSP du site** : `js.stripe.com` (script et iframes), `api.stripe.com` (connexions). Stripe.js n'est téléchargé que si la plateforme est configurée avec Stripe.

## L'essayer

Il faut un compte Stripe (gratuit) et la [Stripe CLI](https://docs.stripe.com/stripe-cli).

```bash
# 1. Clés de test (https://dashboard.stripe.com/test/apikeys) dans .env
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...

# 2. Relayer les webhooks vers le site local ; copier le whsec_... affiché dans .env
stripe listen --forward-to localhost:3001/api/payments/webhooks/stripe
STRIPE_WEBHOOK_SECRET=whsec_...

# 3. Démarrer avec la surcharge Stripe (le service de paiement obtient un accès sortant)
docker compose -f docker-compose.yml -f docker-compose.stripe.yml up -d --build
```

Cartes de test Stripe : `4242 4242 4242 4242` (acceptée), `4000 0000 0000 9995` (fonds insuffisants), `4000 0025 0000 3155` (authentification 3-D Secure). Le compte Stripe doit accepter les paiements en dirhams (MAD) ; sinon, les montants sont refusés par Stripe et le site affiche l'erreur.

## Tests

`services/payments/test/stripe.e2e-spec.ts` utilise le **vrai SDK Stripe** contre un faux serveur d'API Stripe local (aucun accès réseau ni compte) et des **signatures de webhook réelles** (générées avec le secret de test). Il vérifie : création et reprise du *PaymentIntent*, refus des webhooks non signés, mal signés ou trop vieux, traitement unique de chaque événement, refus d'une carte puis nouvel essai, annulation à l'expiration du blocage, remboursement idempotent.

Ce qui n'est **pas** testé automatiquement : l'appel aux vrais serveurs de Stripe et le formulaire Payment Element dans un navigateur (il faut des clés de test personnelles).
