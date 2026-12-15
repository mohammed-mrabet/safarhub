<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

final class Pagination
{
    public const MAX_SIZE = 100;

    /** @return array{0: int, 1: int} page (>= 1), size (1..100) */
    public static function fromRequest(Request $request, int $defaultSize = 20): array
    {
        $page = max(1, $request->query->getInt('page', 1));
        $size = min(self::MAX_SIZE, max(1, $request->query->getInt('size', $defaultSize)));

        return [$page, $size];
    }

    /** @param list<array<string, mixed>> $items */
    public static function response(array $items, int $total, int $page, int $size): JsonResponse
    {
        return new JsonResponse(
            ['items' => $items, 'page' => $page, 'size' => $size, 'total' => $total],
            200,
            ['X-Total-Count' => (string) $total],
        );
    }
}
