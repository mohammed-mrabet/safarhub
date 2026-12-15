# Kubernetes et observabilité

## Déploiement

Les manifestes sont dans `deploy/k8s` (Kustomize) :

```
deploy/k8s/
  base/                 tous les services, PostgreSQL, RabbitMQ, Mailpit, NetworkPolicies
  overlays/ci/          cluster local ou CI (kind) : secrets générés depuis .env, données de démo autorisées
  overlays/production/  exemple : images d'un registre, Ingress TLS, flux sortants fermés, services gérés
  make-secrets.sh       .env → secrets.env pour l'overlay ci (jamais commité)
```

Sur un cluster local ([kind](https://kind.sigs.k8s.io/)) :

```bash
./scripts/generate-secrets.sh
docker compose build gateway booking-api payments reviews notifications extranet site
kind create cluster --name safarhub
for i in gateway booking-api payments reviews notifications extranet site; do kind load docker-image safarhub-$i:latest --name safarhub; done
./deploy/k8s/make-secrets.sh && kubectl apply -k deploy/k8s/overlays/ci
kubectl -n safarhub get pods -w                      # attendre que tout soit prêt
kubectl -n safarhub exec deploy/booking-api -- php bin/console app:demo:seed
kubectl -n safarhub port-forward svc/site 3001:3001 & kubectl -n safarhub port-forward svc/extranet 8080:8080 &
```

La CI (job `kubernetes`) fait exactement cela sur un cluster kind, lance le scénario de bout en bout (47 contrôles) contre le cluster, puis **vérifie que les NetworkPolicies bloquent réellement** : depuis un pod étiqueté `site`, PostgreSQL et le service de réservation sont injoignables ; depuis `reviews`, le service de réservation répond.

| Ressource | Pourquoi |
|---|---|
| **Namespace en Pod Security `restricted`** | Kubernetes refuse tout conteneur root, privilégié ou sans profil seccomp. |
| Chaque conteneur | utilisateur non root explicite, `allowPrivilegeEscalation: false`, `capabilities: drop ALL`, système de fichiers en lecture seule quand l'image le permet, requêtes et limites CPU / mémoire, sondes de disponibilité et de vie. |
| **Secrets au plus juste** | chaque Deployment ne monte que les clés dont il a besoin (le site n'en a aucune, l'analyse des avis seulement son secret client et RabbitMQ). Pas de jeton d'API Kubernetes monté (`automountServiceAccountToken: false`). |
| **NetworkPolicies** | tout est fermé par défaut ; seules les deux interfaces sont publiques. La base n'accepte que les services qui y ont des données, RabbitMQ que les producteurs et consommateurs, le service de réservation que la passerelle et les deux comptes de service (paiement, avis). Le namespace `monitoring` peut lire les métriques. |
| Passerelle : 2 réplicas, **HPA** (CPU 70 %), **PodDisruptionBudget** | toujours une passerelle pendant une mise à jour ou la maintenance d'un nœud. |
| **CronJob** `booking-inventory-extend` | chaque nuit, garde un an d'inventaire réservable. |
| Workers (`booking-relay`, `booking-payments-consumer`, `booking-hold-expirer`) | un Deployment chacun, même image que l'API : ils redémarrent et se mettent à l'échelle indépendamment. |

### Limites assumées

- Le service de réservation tourne en **un seul réplica** : ses limites de débit (blocages par voyageur, recherche par IP) sont stockées dans le cache du pod. Passer à plusieurs réplicas demande un stockage partagé (Redis), ainsi qu'un Job dédié aux migrations.
- Les notifications temps réel gardent leurs « salles » Socket.IO en mémoire : un seul réplica, ou un adaptateur Redis.
- Les limites de connexion de la passerelle sont comptées par pod.
- PostgreSQL et RabbitMQ en StatefulSet servent au développement et à la CI ; l'overlay de production les retire au profit de services gérés.
- Pour la production, les secrets viennent du cluster (External Secrets, Sealed Secrets ou le gestionnaire du cloud), jamais du dépôt.

## Observabilité

Chaque service expose des métriques Prometheus sur un port interne, jamais relayé par la passerelle :

| Service | Point | Exemples de métriques |
|---|---|---|
| Passerelle | `:9464/metrics` | `http_requests_total`, `http_request_duration_seconds`, `auth_logins_total`, `auth_refresh_token_reuse_total` |
| Réservations | `:8000/metrics` | `safarhub_bookings{status}`, `safarhub_holds_active`, `safarhub_outbox_pending`, `safarhub_outbox_lag_seconds` |
| Paiement | `:9464/metrics` | `payments_total{outcome}`, `payments_refunds_total{reason}`, `payments_webhooks_total{outcome}` |
| Analyse des avis | `:8002/metrics` | `reviews_events_total{outcome}`, `reviews_sentiment_total{label,language}`, `reviews_analysis_seconds` |
| Notifications | `:9464/metrics` | `notifications_events_total`, `notifications_emails_total{template}`, `notifications_websocket_connections` |

Avec Docker Compose : `docker compose --profile observability up -d`, puis Prometheus sur http://localhost:9090 et Grafana sur http://localhost:3003 (`admin` / `GRAFANA_PASSWORD`). Le tableau de bord **« SafarHub — vue d'ensemble »** est provisionné automatiquement : réservations par statut, blocages en cours, paiements et refus, remboursements, webhooks Stripe, retard de l'outbox, trafic et latence de la passerelle, connexions, avis par tonalité et langue, e-mails envoyés.

Sur Kubernetes, les pods portent les annotations `prometheus.io/scrape|port|path` pour un Prometheus installé dans le namespace `monitoring`.

**Alertes** (`infra/observability/alerts.yml`) :

| Alerte | Déclencheur | Ce que ça veut dire |
|---|---|---|
| `ServiceDown` | une cible ne répond plus depuis 2 min | un service est tombé |
| `OutboxStuck` | événement le plus ancien en attente > 2 min | confirmations et remboursements bloqués (RabbitMQ ?) |
| `OutboxFailing` | événements en échec depuis 5 min | un événement n'arrive pas à partir |
| `GatewayErrorRate` / `GatewaySlow` | > 5 % de 5xx, ou p95 > 1 s | dégradation visible par les utilisateurs |
| `ReviewAnalysisFailing` | erreurs du service d'avis pendant 10 min | les avis ne sont plus analysés (ils restent publiés) |
| `NotificationsFailing` | nouvelles tentatives ou *dead-letter* | e-mails non envoyés |
| `RefreshTokenReuse` | un refresh token rejoué | vol de session probable (la session est révoquée) |
| `LoginBruteForce` | > 20 connexions échouées par minute | attaque par mots de passe |
| `CardTesting` | > 10 paiements refusés par minute | test de cartes volées |
| `ForgedStripeWebhooks` | webhooks à la signature invalide | mauvais secret, ou requêtes forgées |
