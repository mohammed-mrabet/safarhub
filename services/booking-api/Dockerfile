# syntax=docker/dockerfile:1.7
# FrankenPHP: PHP 8.3 + Caddy in one production-grade image (HTTP/2, worker mode ready).
FROM dunglas/frankenphp:1-php8.3-alpine AS base
# The official frankenphp binary carries CAP_NET_BIND_SERVICE (to bind ports 80/443).
# We listen on 8000 and the container drops every capability, so remove it: with
# cap_drop ALL the kernel would otherwise refuse to execute the binary at all.
RUN install-php-extensions pdo_pgsql intl opcache zip sockets \
 && apk add --no-cache libcap \
 && setcap -r /usr/local/bin/frankenphp \
 && apk del libcap
WORKDIR /app
ENV APP_ENV=prod APP_DEBUG=0 SERVER_NAME=":8000" \
    XDG_CONFIG_HOME=/tmp/caddy/config XDG_DATA_HOME=/tmp/caddy/data
COPY docker/php.ini $PHP_INI_DIR/conf.d/zz-safarhub.ini

FROM composer:2 AS vendor
WORKDIR /app
COPY composer.json composer.lock symfony.lock ./
# This stage only downloads code: the PHP extensions are checked in the runtime image below.
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --ignore-platform-reqs

FROM base AS runtime
COPY --from=vendor /app/vendor ./vendor
COPY . .
COPY --from=vendor /usr/bin/composer /usr/bin/composer
RUN export COMPOSER_ALLOW_SUPERUSER=1 \
 && composer check-platform-reqs --no-dev \
 && composer dump-autoload --no-dev --classmap-authoritative \
 && composer dump-env prod \
 && php bin/console cache:warmup \
 && rm /usr/bin/composer \
 && chown -R www-data:www-data var
USER www-data
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:8000/health || exit 1
CMD ["frankenphp", "php-server", "--listen", ":8000", "--root", "public/"]
