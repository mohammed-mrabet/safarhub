// SafarHub CI/CD pipeline (declarative).
// Needs a Jenkins agent with Docker (see jenkins/README.md to run Jenkins locally).
pipeline {
  agent any

  options {
    timestamps()
    timeout(time: 45, unit: 'MINUTES')
    disableConcurrentBuilds(abortPrevious: true)
    buildDiscarder(logRotator(numToKeepStr: '20'))
  }

  environment {
    REGISTRY   = "${env.DOCKER_REGISTRY ?: 'localhost:5000'}"
    IMAGE_TAG  = "${env.GIT_COMMIT?.take(12) ?: 'dev'}"
    NODE_IMAGE = 'node:22-alpine'
    PHP_IMAGE  = 'composer:2'
  }

  stages {
    stage('Secrets scan') {
      // Fails the build if a key, password or token was committed.
      steps {
        sh 'docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:v8.21.2 detect --source /repo --config /repo/.gitleaks.toml --no-banner --redact'
      }
    }

    stage('Build & test') {
      parallel {
        stage('Gateway (NestJS)') {
          agent { docker { image "${NODE_IMAGE}"; reuseNode true } }
          steps {
            dir('services/gateway') {
              sh 'npm ci'
              sh 'npm run lint'
              sh 'npm run test:cov -- --ci --reporters=default --reporters=jest-junit'
              sh 'npm audit --omit=dev --audit-level=high'
            }
          }
          post { always { junit allowEmptyResults: true, testResults: 'services/gateway/junit.xml' } }
        }
        stage('Payments (NestJS)') {
          agent { docker { image "${NODE_IMAGE}"; reuseNode true } }
          steps {
            dir('services/payments') {
              sh 'npm ci'
              sh 'npm run lint'
              sh 'npm run test:cov -- --ci --reporters=default --reporters=jest-junit'
              sh 'npm audit --omit=dev --audit-level=high'
            }
          }
          post { always { junit allowEmptyResults: true, testResults: 'services/payments/junit.xml' } }
        }
        stage('Notifications (NestJS)') {
          agent { docker { image "${NODE_IMAGE}"; reuseNode true } }
          steps {
            dir('services/notifications') {
              sh 'npm ci'
              sh 'npm run lint'
              sh 'npm run test:cov -- --ci --reporters=default --reporters=jest-junit'
              sh 'npm audit --omit=dev --audit-level=high'
            }
          }
          post { always { junit allowEmptyResults: true, testResults: 'services/notifications/junit.xml' } }
        }
        stage('Booking API (Symfony)') {
          agent { docker { image "${PHP_IMAGE}"; reuseNode true } }
          steps {
            dir('services/booking-api') {
              sh 'composer install --no-interaction --prefer-dist --ignore-platform-req=ext-sockets'
              sh 'composer audit'
              sh 'composer install -d tools/phpstan --no-interaction'
              sh 'php bin/console cache:warmup --env=dev'
              sh 'tools/phpstan/vendor/bin/phpstan analyse --no-progress'
              sh 'php bin/phpunit --log-junit phpunit.xml'
            }
          }
          post { always { junit allowEmptyResults: true, testResults: 'services/booking-api/phpunit.xml' } }
        }
        stage('Reviews analysis (Python)') {
          agent { docker { image 'python:3.13-slim'; reuseNode true } }
          steps {
            dir('services/reviews') {
              sh 'pip install --no-cache-dir -r requirements-dev.txt pip-audit'
              sh 'python -m pytest -q --junitxml=pytest.xml'
              sh 'python -m reviews.benchmark'
              sh 'pip-audit -r requirements.txt'
            }
          }
          post { always { junit allowEmptyResults: true, testResults: 'services/reviews/pytest.xml' } }
        }
        stage('Partner extranet (Vue.js)') {
          agent { docker { image "${NODE_IMAGE}"; reuseNode true } }
          steps {
            dir('apps/extranet') {
              sh 'npm ci'
              sh 'npm test'
              sh 'npm run build'
            }
          }
        }
        stage('Travellers site (Next.js)') {
          agent { docker { image "${NODE_IMAGE}"; reuseNode true } }
          steps {
            dir('apps/site') {
              sh 'npm ci'
              sh 'npm test'
              sh 'NEXT_TELEMETRY_DISABLED=1 npm run build'
            }
          }
        }
      }
    }

    stage('SonarQube') {
      // Runs when a SonarQube server is configured (see jenkins/README.md); skipped otherwise.
      when { expression { env.SONAR_HOST_URL?.trim() } }
      steps {
        withCredentials([string(credentialsId: 'sonar-token', variable: 'SONAR_TOKEN')]) {
          sh '''
            docker run --rm --network host -v "$PWD:/usr/src" -e SONAR_HOST_URL="$SONAR_HOST_URL" -e SONAR_TOKEN="$SONAR_TOKEN" \
              sonarsource/sonar-scanner-cli:11 -Dsonar.qualitygate.wait=true
          '''
        }
      }
    }

    stage('Docker images') {
      steps {
        sh 'docker compose build --pull'
      }
    }

    stage('Image scan') {
      // Known vulnerabilities in OS packages and dependencies of every image.
      steps {
        sh '''
          for image in $(docker compose config --images | sort -u | grep '^safarhub-'); do
            docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:0.57.1 \
              image --quiet --exit-code 1 --severity CRITICAL --ignore-unfixed "$image"
          done
        '''
      }
    }

    stage('End-to-end') {
      // The real stack: Postgres, RabbitMQ, all services, then a full booking scenario.
      steps {
        sh 'bash ./scripts/generate-secrets.sh'
        sh 'docker compose up -d --wait'
        sh 'docker compose exec -T booking-api php bin/console app:demo:seed'
        sh '''
          docker run --rm --network safarhub_edge -v "$PWD/e2e:/e2e" -w /e2e \
            --user "$(id -u):$(id -g)" -e HOME=/tmp \
            -e GATEWAY_URL=http://gateway:3000 -e NOTIFICATIONS_URL=http://notifications:3002 \
            -e BOOKING_API_URL=http://booking-api:8000 -e EXPECT_BOOKING_UNREACHABLE=1 \
            -e MAILPIT_URL=http://mailpit:8025 \
            -e ADMIN_EMAIL="$(grep ^SEED_ADMIN_EMAIL .env | cut -d= -f2)" \
            -e ADMIN_PASSWORD="$(grep ^SEED_ADMIN_PASSWORD .env | cut -d= -f2)" \
            -e DEMO_PASSWORD="$(grep ^SEED_DEMO_PASSWORD .env | cut -d= -f2)" \
            ${NODE_IMAGE} sh -c 'npm ci && node smoke.mjs'
        '''
        // Real browser on the running stack (official Playwright image, Chromium included).
        sh '''
          docker run --rm --network host -v "$PWD/e2e:/e2e" -w /e2e \
            --user "$(id -u):$(id -g)" -e HOME=/tmp \
            -e EXTRANET_URL=http://localhost:8080 -e SITE_URL=http://localhost:3001 \
            -e DEMO_PASSWORD="$(grep ^SEED_DEMO_PASSWORD .env | cut -d= -f2)" \
            mcr.microsoft.com/playwright:v1.63.0-noble sh -c 'npm ci && npx playwright test'
        '''
      }
      post {
        always {
          sh 'docker compose logs --no-color > compose.log || true'
          archiveArtifacts artifacts: 'compose.log, e2e/playwright-report/**', allowEmptyArchive: true
          junit allowEmptyResults: true, testResults: 'e2e/playwright-junit.xml'
          sh 'docker compose down -v --remove-orphans || true'
          sh 'rm -f .env'
        }
      }
    }

    stage('Publish') {
      when { branch 'main' }
      steps {
        withCredentials([usernamePassword(credentialsId: 'docker-registry', usernameVariable: 'REG_USER', passwordVariable: 'REG_PASS')]) {
          sh 'echo "$REG_PASS" | docker login "$REGISTRY" -u "$REG_USER" --password-stdin'
          sh '''
            for svc in gateway booking-api payments notifications extranet site; do
              docker tag "safarhub-$svc" "$REGISTRY/safarhub/$svc:$IMAGE_TAG"
              docker push "$REGISTRY/safarhub/$svc:$IMAGE_TAG"
            done
          '''
        }
      }
    }
  }

  post {
    always { cleanWs(deleteDirs: true, notFailBuild: true) }
  }
}
