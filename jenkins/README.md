# Jenkins local pour SafarHub

Jenkins tourne dans Docker. Il est entièrement configuré par du code (*Configuration as Code*) : aucun clic dans l'assistant d'installation.

```bash
export JENKINS_ADMIN_PASSWORD='un-mot-de-passe-solide'
export DOCKER_GID=$(getent group docker | cut -d: -f3)   # Linux ; sur macOS / Windows laisser vide
sudo mkdir -p /var/jenkins_home && sudo chown 1000:1000 /var/jenkins_home   # Linux uniquement
docker compose -f jenkins/docker-compose.yml up -d --build
```

Ouvrir ensuite http://localhost:8081 et se connecter avec l'utilisateur `admin`. Le job **safarhub** existe déjà : cliquer sur *Build Now*.

## Ce que fait le pipeline (`Jenkinsfile`)

| Étape | Contenu | Échoue si… |
|---|---|---|
| Secrets scan | gitleaks sur tout le dépôt | une clé, un mot de passe ou un jeton a été commité |
| Build & test (en parallèle) | NestJS ×2 : compilation stricte, Jest + couverture, `npm audit` · Symfony : PHPUnit, PHPStan niveau 8, `composer audit` · Python : pytest, jeu d'évaluation du tri, `pip-audit` · Vue.js / Next.js : tests + build |
| SonarQube (si configuré) | analyse de la qualité et de la couverture, *Quality Gate* | la Quality Gate est rouge | un test, l'analyse statique ou une dépendance vulnérable (gravité haute) |
| Docker images | `docker compose build` | une image ne se construit pas |
| Image scan | Trivy sur chaque image | une vulnérabilité CRITIQUE corrigeable |
| End-to-end | toute la pile démarre (PostgreSQL, RabbitMQ, services, IA), puis le scénario `e2e/smoke.mjs` et les tests navigateur Playwright | un seul contrôle du parcours ou un test navigateur échoue |
| Publish (branche `main`) | push des images taguées avec le commit | — |

Les rapports JUnit des tests apparaissent dans l'onglet *Tests* de chaque build. Les logs de la pile sont archivés avec le build (`compose.log`).

## Pour un registre d'images

Créer dans Jenkins un identifiant de type *Username with password* nommé `docker-registry`. Définir aussi la variable d'environnement `DOCKER_REGISTRY` (par exemple `ghcr.io/mohammed-mrabet`).

## Analyse SonarQube (facultative)

```bash
docker compose -f jenkins/docker-compose.yml --profile sonar up -d   # SonarQube sur http://localhost:9000
```

1. Dans SonarQube (premier mot de passe : `admin`), créer un jeton.
2. Dans Jenkins, ajouter un identifiant de type *Secret text* nommé `sonar-token`.
3. Toujours dans Jenkins, définir la variable globale `SONAR_HOST_URL=http://localhost:9000`.

L'étape **SonarQube** s'active alors automatiquement : elle fait échouer le build si la *Quality Gate* n'est pas respectée. La configuration est dans `sonar-project.properties`.
