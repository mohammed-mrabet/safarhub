<?php

declare(strict_types=1);

namespace App\Security;

use Firebase\JWT\JWT;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAuthenticationException;
use Symfony\Component\Security\Http\Authenticator\AbstractAuthenticator;
use Symfony\Component\Security\Http\Authenticator\Passport\Badge\UserBadge;
use Symfony\Component\Security\Http\Authenticator\Passport\SelfValidatingPassport;
use Symfony\Component\Security\Http\EntryPoint\AuthenticationEntryPointInterface;

/**
 * Stateless authentication of API calls.
 *
 * The gateway already checked the token, but this service checks it again
 * (signature, algorithm, issuer, audience, expiry): if someone reaches the core
 * API directly inside the network, it still refuses them. Defence in depth.
 */
final class JwtAuthenticator extends AbstractAuthenticator implements AuthenticationEntryPointInterface
{
    public function __construct(
        private readonly JwtKeyProvider $keys,
        #[Autowire('%env(default:jwt_issuer_default:JWT_ISSUER)%')]
        private readonly string $issuer,
        #[Autowire('%env(default:jwt_audience_default:JWT_AUDIENCE)%')]
        private readonly string $audience,
    ) {
    }

    public function supports(Request $request): ?bool
    {
        return true;
    }

    public function authenticate(Request $request): SelfValidatingPassport
    {
        $header = (string) $request->headers->get('Authorization', '');
        if (!preg_match('/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/', $header, $m)) {
            throw new CustomUserMessageAuthenticationException('Missing bearer token');
        }
        try {
            JWT::$leeway = 5;
            // The key set pins the algorithm to RS256: "alg: none" or HS256 tricks are rejected.
            $claims = (array) JWT::decode($m[1], $this->keys->keys());
        } catch (\Throwable) {
            throw new CustomUserMessageAuthenticationException('Invalid or expired token');
        }

        $aud = $claims['aud'] ?? null;
        $audiences = \is_array($aud) ? $aud : [$aud];
        if (($claims['iss'] ?? null) !== $this->issuer || !\in_array($this->audience, $audiences, true)) {
            throw new CustomUserMessageAuthenticationException('Invalid or expired token');
        }
        if (!\is_string($claims['sub'] ?? null) || !\is_array($claims['roles'] ?? null)) {
            throw new CustomUserMessageAuthenticationException('Invalid or expired token');
        }

        $user = new ApiUser(
            $claims['sub'],
            \is_string($claims['email'] ?? null) ? $claims['email'] : '',
            array_values(array_filter($claims['roles'], 'is_string')),
            \is_string($claims['org'] ?? null) && '' !== $claims['org'] ? $claims['org'] : null,
            \is_string($claims['name'] ?? null) ? $claims['name'] : '',
        );

        return new SelfValidatingPassport(new UserBadge($user->getUserIdentifier(), static fn () => $user));
    }

    public function onAuthenticationSuccess(Request $request, TokenInterface $token, string $firewallName): ?Response
    {
        return null;
    }

    public function onAuthenticationFailure(Request $request, AuthenticationException $exception): Response
    {
        return self::problem($exception->getMessageKey());
    }

    public function start(Request $request, ?AuthenticationException $authException = null): Response
    {
        return self::problem('Authentication required');
    }

    private static function problem(string $detail): JsonResponse
    {
        return new JsonResponse(
            ['type' => 'about:blank', 'title' => 'Unauthorized', 'status' => 401, 'detail' => $detail],
            401,
            ['Content-Type' => 'application/problem+json', 'WWW-Authenticate' => 'Bearer'],
        );
    }
}
