<?php

declare(strict_types=1);

namespace App\Controller;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;

final class HealthController
{
    #[Route('/health', methods: ['GET'])]
    public function __invoke(Connection $db): JsonResponse
    {
        $db->executeQuery('SELECT 1');

        return new JsonResponse(['status' => 'ok']);
    }
}
