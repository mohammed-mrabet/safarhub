<?php

declare(strict_types=1);

namespace App\Security;

use Firebase\JWT\JWK;
use Firebase\JWT\Key;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\Cache\CacheInterface;
use Symfony\Contracts\Cache\ItemInterface;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * Public keys used to verify access tokens signed by the gateway.
 * Source: a PEM given in JWT_PUBLIC_KEY, or the gateway JWKS endpoint (cached 5 min).
 */
class JwtKeyProvider
{
    public function __construct(
        private readonly HttpClientInterface $httpClient,
        private readonly CacheInterface $cache,
        #[Autowire('%env(default::JWT_PUBLIC_KEY)%')]
        private readonly ?string $publicKeyPem,
        #[Autowire('%env(default::JWKS_URL)%')]
        private readonly ?string $jwksUrl,
    ) {
    }

    /** @return array<string, Key>|Key */
    public function keys(): array|Key
    {
        if (null !== $this->publicKeyPem && '' !== $this->publicKeyPem) {
            return new Key(str_replace('\n', "\n", $this->publicKeyPem), 'RS256');
        }
        if (null === $this->jwksUrl || '' === $this->jwksUrl) {
            throw new \RuntimeException('Neither JWT_PUBLIC_KEY nor JWKS_URL is configured.');
        }
        $jwks = $this->cache->get('gateway_jwks', function (ItemInterface $item): array {
            $item->expiresAfter(300);

            return $this->httpClient->request('GET', (string) $this->jwksUrl, ['timeout' => 5])->toArray();
        });

        return JWK::parseKeySet($jwks, 'RS256');
    }
}
