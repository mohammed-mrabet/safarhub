# Sécurité

## Comptes et sessions

- **Trois rôles** : voyageur (`CUSTOMER`), partenaire (`PARTNER`, rattaché à une organisation) et administrateur (`ADMIN`). L'inscription publique crée **toujours** un compte voyageur : un champ `roles` ou `orgId` envoyé par le client est refusé (400).
- Mots de passe hachés en **Argon2id** (paramètres OWASP), 12 caractères minimum, mots de passe courants refusés, verrouillage du compte après plusieurs échecs, temps de réponse identique pour un e-mail inconnu.
- **Jetons d'accès RS256** de 15 minutes, signés par la seule passerelle ; les autres services vérifient avec la clé publique (JWKS). Le **refresh token** est dans un cookie `HttpOnly`, `SameSite=Strict`, à usage unique : un jeton réutilisé révoque toute la session (vol détecté). Les appels qui utilisent le cookie exigent un en-tête `X-SafarHub-CSRF`.
- Le jeton d'accès n'est jamais stocké dans le navigateur (mémoire uniquement).

## Autorisation, en profondeur

- La passerelle vérifie le jeton ; **chaque service le vérifie à nouveau** (signature, émetteur, audience, expiration). Le service de réservation n'est pas joignable depuis l'extérieur (réseau Docker interne).
- **Cloisonnement par organisation** : un partenaire ne voit et ne modifie que les établissements, excursions et réservations de son organisation. Ce qui appartient à une autre répond 404, comme une ressource inexistante.
- Un voyageur ne voit que ses réservations et ses paiements (404 pour les autres).
- Les routes `/api/internal/**` exigent un **jeton de service** (OAuth2 *client credentials*, 5 minutes) avec le bon rôle : `SERVICE_PAYMENTS` pour lire une réservation à payer, `SERVICE_REVIEWS` pour enregistrer l'analyse d'un avis. Chaque service a son propre secret ; aucun ne peut appeler la route de l'autre. Ces routes ne sont jamais relayées par la passerelle.
- **Avis** : seul le voyageur d'un séjour **terminé** peut le noter, une fois, dans les 60 jours. Le nom publié est réduit au prénom et à l'initiale. Un partenaire répond mais ne peut pas masquer un avis (modération réservée à l'équipe SafarHub). Le service d'analyse ne reçoit ni nom ni e-mail.

## Paiement

- Le **montant** vient toujours du service de réservation, jamais du navigateur (un champ `amount` envoyé est refusé).
- **Idempotence** : l'en-tête `Idempotency-Key` est obligatoire ; la même clé renvoie le même résultat sans nouveau débit. Un index unique empêche deux paiements simultanés pour une même réservation.
- Le **numéro de carte n'est jamais stocké ni journalisé** : seuls la marque et les 4 derniers chiffres. Le prestataire simulé n'accepte que des numéros de test : un vrai numéro saisi par erreur est refusé.
- **Test de cartes** : au-delà de 5 refus en une heure pour une réservation, les paiements sont bloqués ; la passerelle limite aussi `/api/payments` à 10 requêtes par minute.
- **Avec Stripe** ([STRIPE.md](STRIPE.md)) : la carte est saisie dans l'iframe de Stripe et ne passe jamais par SafarHub ; le résultat arrive par un **webhook signé** (HMAC sur le corps brut, 5 minutes maximum) ; l'intent est relu chez Stripe avant d'agir ; chaque événement n'est traité qu'une fois ; les clés `live` sont refusées au démarrage.

## Données personnelles (RGPD)

- **Accès** : « Mes données » télécharge en JSON le compte, les réservations, les avis et les favoris.
- **Effacement** : mot de passe redemandé (un jeton volé ne suffit pas), refusé tant qu'un séjour est à venir ; les réservations passées sont anonymisées (nom, e-mail, téléphone, demandes), les montants conservés pour la comptabilité ; les avis restent publiés sous « Voyageur » ; le compte et toutes ses sessions sont supprimés. Les comptes partenaires et administrateurs sont fermés par l'équipe.
- **Minimisation** : les événements ne transportent que ce dont le consommateur a besoin (`review.submitted` : ni nom ni e-mail ; `booking.payment_rejected` : identifiants et montant seulement).
- Les factures PDF sont générées sans accès réseau ni exécution de code (Dompdf : ressources distantes, PHP et JavaScript désactivés), avec toutes les saisies échappées.

## Abus d'inventaire

- Une réservation non payée bloque de vraies chambres : un voyageur peut avoir au plus **3 blocages** en cours et en créer **10 par heure**. Les blocages expirent après 15 minutes.
- La recherche publique est limitée par adresse IP. Ces limites par IP s'appuient sur `X-Forwarded-For` : en production, le proxy d'entrée doit écraser cet en-tête. Les limites qui comptent vraiment (connexion, blocages, paiements) sont par compte ou par réservation, donc indépendantes de l'IP.

## Navigateur

- Site des voyageurs : **CSP stricte avec nonce** par requête (`script-src 'nonce-…' 'strict-dynamic'`), `connect-src 'self'` (le site relaie l'API sur sa propre origine) plus `api.stripe.com`, iframes limitées à `js.stripe.com` et `hooks.stripe.com`, `frame-ancestors 'none'`, HSTS, `nosniff`. Stripe.js n'est chargé que si Stripe est activé.
- Redirection après connexion limitée aux chemins du site (pas de redirection ouverte via `?next=`).
- E-mails : toutes les valeurs sont échappées (le nom du voyageur est une saisie libre) et les sauts de ligne retirés des sujets (pas d'injection d'en-têtes).

## Correspondance OWASP Top 10 (2021)

| Risque | Mesures |
|---|---|
| A01 Contrôle d'accès | Rôles vérifiés par la passerelle et par chaque service, cloisonnement par organisation, 404 pour les ressources d'autrui, routes internes non exposées |
| A02 Cryptographie | RS256, Argon2id, secrets générés aléatoirement, aucune donnée de carte conservée |
| A03 Injection | Requêtes paramétrées (Doctrine, TypeORM), validation stricte des entrées (Symfony Validator, class-validator), échappement HTML des e-mails |
| A04 Conception | Inventaire atomique (pas de surréservation), montants côté serveur, idempotence, limites anti-abus |
| A05 Configuration | Conteneurs non root, `read_only`, `cap_drop: ALL`, réseau interne, refus de démarrer en production avec une configuration faible ; sur Kubernetes : Pod Security `restricted`, NetworkPolicies (vérifiées en CI), secrets au plus juste, pas de jeton d'API monté |
| A06 Composants | `npm audit`, `composer audit` et `pip-audit` dans la CI, scan des images (Trivy) dans Jenkins |
| A07 Authentification | Verrouillage, limitation des connexions, refresh tokens à usage unique avec détection de vol |
| A08 Intégrité | Outbox transactionnelle, événements validés à la réception, webhooks Stripe signés, recherche de secrets (gitleaks) |
| A09 Journalisation | Identifiant de requête propagé, jetons et cookies masqués dans les journaux ; métriques et alertes de sécurité (rejeu de refresh token, force brute, test de cartes, webhooks forgés) |
| A10 SSRF | Aucun appel sortant construit à partir d'une saisie utilisateur ; les adresses des services viennent de la configuration |
