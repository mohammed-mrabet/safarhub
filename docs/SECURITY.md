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
- Les routes `/api/internal/**` (lecture d'une réservation par le service de paiement) exigent un **jeton de service** (OAuth2 *client credentials*, 5 minutes, rôle `SERVICE_PAYMENTS`) et ne sont jamais relayées par la passerelle.

## Paiement

- Le **montant** vient toujours du service de réservation, jamais du navigateur (un champ `amount` envoyé est refusé).
- **Idempotence** : l'en-tête `Idempotency-Key` est obligatoire ; la même clé renvoie le même résultat sans nouveau débit. Un index unique empêche deux paiements simultanés pour une même réservation.
- Le **numéro de carte n'est jamais stocké ni journalisé** : seuls la marque et les 4 derniers chiffres. Le prestataire simulé n'accepte que des numéros de test : un vrai numéro saisi par erreur est refusé.
- **Test de cartes** : au-delà de 5 refus en une heure pour une réservation, les paiements sont bloqués ; la passerelle limite aussi `/api/payments` à 10 requêtes par minute.
- Avec un vrai prestataire, la carte serait saisie dans un champ du prestataire (tokenisation) et ne passerait plus par nos serveurs.

## Abus d'inventaire

- Une réservation non payée bloque de vraies chambres : un voyageur peut avoir au plus **3 blocages** en cours et en créer **10 par heure**. Les blocages expirent après 15 minutes.
- La recherche publique est limitée par adresse IP. Ces limites par IP s'appuient sur `X-Forwarded-For` : en production, le proxy d'entrée doit écraser cet en-tête. Les limites qui comptent vraiment (connexion, blocages, paiements) sont par compte ou par réservation, donc indépendantes de l'IP.

## Navigateur

- Site des voyageurs : **CSP stricte avec nonce** par requête (`script-src 'nonce-…' 'strict-dynamic'`), `connect-src 'self'` (le site relaie l'API sur sa propre origine), `frame-ancestors 'none'`, HSTS, `nosniff`.
- Redirection après connexion limitée aux chemins du site (pas de redirection ouverte via `?next=`).
- E-mails : toutes les valeurs sont échappées (le nom du voyageur est une saisie libre) et les sauts de ligne retirés des sujets (pas d'injection d'en-têtes).

## Correspondance OWASP Top 10 (2021)

| Risque | Mesures |
|---|---|
| A01 Contrôle d'accès | Rôles vérifiés par la passerelle et par chaque service, cloisonnement par organisation, 404 pour les ressources d'autrui, routes internes non exposées |
| A02 Cryptographie | RS256, Argon2id, secrets générés aléatoirement, aucune donnée de carte conservée |
| A03 Injection | Requêtes paramétrées (Doctrine, TypeORM), validation stricte des entrées (Symfony Validator, class-validator), échappement HTML des e-mails |
| A04 Conception | Inventaire atomique (pas de surréservation), montants côté serveur, idempotence, limites anti-abus |
| A05 Configuration | Conteneurs non root, `read_only`, `cap_drop: ALL`, réseau interne, refus de démarrer en production avec une configuration faible |
| A06 Composants | `npm audit` et `composer audit` dans la CI, scan des images (Trivy) dans Jenkins |
| A07 Authentification | Verrouillage, limitation des connexions, refresh tokens à usage unique avec détection de vol |
| A08 Intégrité | Outbox transactionnelle, événements validés à la réception, recherche de secrets (gitleaks) |
| A09 Journalisation | Identifiant de requête propagé, jetons et cookies masqués dans les journaux |
| A10 SSRF | Aucun appel sortant construit à partir d'une saisie utilisateur ; les adresses des services viennent de la configuration |
