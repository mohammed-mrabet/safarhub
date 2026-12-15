<?php

declare(strict_types=1);

namespace App\Controller\Internal;

use App\Http\ApiException;
use App\Repository\BookingRepository;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Uid\Uuid;

/**
 * Machine-to-machine: the payments service checks what it is about to charge.
 * The amount always comes from here, never from the browser.
 */
#[Route('/api/internal/bookings')]
final class PaymentsController
{
    public function __construct(private readonly BookingRepository $bookings)
    {
    }

    #[Route('/{id}', methods: ['GET'])]
    public function show(string $id): JsonResponse
    {
        $b = Uuid::isValid($id) ? $this->bookings->find($id) : null;
        if (null === $b) {
            throw new ApiException(404, 'Booking not found.');
        }

        return new JsonResponse([
            'id' => $b->getId()->toRfc4122(),
            'reference' => $b->getReference(),
            'status' => $b->getStatus(),
            'customerId' => $b->getCustomerId(),
            'total' => $b->getTotal(),
            'currency' => 'MAD',
            'holdExpiresAt' => $b->getHoldExpiresAt()->format(\DATE_ATOM),
            'title' => $b->itemTitle($b->getLocale()),
            'locale' => $b->getLocale(),
        ]);
    }
}
