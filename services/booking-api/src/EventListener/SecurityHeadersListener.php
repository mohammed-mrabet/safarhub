<?php

declare(strict_types=1);

namespace App\EventListener;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\ResponseEvent;

/** Defensive headers on every response, even though the gateway sets them too. */
final class SecurityHeadersListener
{
    #[AsEventListener]
    public function __invoke(ResponseEvent $event): void
    {
        $headers = $event->getResponse()->headers;
        $headers->set('X-Content-Type-Options', 'nosniff');
        $headers->set('X-Frame-Options', 'DENY');
        $headers->set('Referrer-Policy', 'no-referrer');
        $headers->set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
        $headers->remove('X-Powered-By');
        if (!$headers->has('Cache-Control') || str_starts_with($event->getRequest()->getPathInfo(), '/api/applications')) {
            // Personal data must not stay in shared or browser caches.
            $headers->set('Cache-Control', 'no-store');
        }
    }
}
