<?php

declare(strict_types=1);

namespace App\Controller\Customer;

use App\Booking\BookingService;
use App\Dto\CancelInput;
use App\Dto\ExcursionBookingInput;
use App\Dto\StayBookingInput;
use App\Entity\Booking;
use App\Entity\Departure;
use App\Entity\RoomType;
use App\Http\ApiException;
use App\Http\Presenter;
use App\Http\Query;
use App\Repository\BookingRepository;
use App\Review\ReviewService;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Uid\Uuid;

/** The traveller's own bookings. */
#[Route('/api/bookings')]
final class BookingController
{
    public function __construct(
        private readonly BookingService $service,
        private readonly BookingRepository $bookings,
        private readonly EntityManagerInterface $em,
        private readonly ReviewService $reviews,
        #[Autowire(service: 'limiter.booking_holds_per_customer')]
        private readonly RateLimiterFactoryInterface $holdLimiter,
    ) {
    }

    #[Route('/stays', methods: ['POST'])]
    public function bookStay(#[CurrentUser] ApiUser $user, #[MapRequestPayload] StayBookingInput $in): JsonResponse
    {
        $this->limit($user);
        $type = $this->em->find(RoomType::class, $in->roomTypeId);
        if (null === $type) {
            throw new ApiException(404, 'This room is not available.');
        }
        $booking = $this->service->holdStay(
            $user, $type, new \DateTimeImmutable($in->checkIn), new \DateTimeImmutable($in->checkOut),
            $in->units, $in->adults, $in->children, $in->guest($user), $in->requests(), $in->locale, $in->promoCode ?: null,
        );

        return new JsonResponse(Presenter::booking($booking, $in->locale), 201);
    }

    #[Route('/excursions', methods: ['POST'])]
    public function bookExcursion(#[CurrentUser] ApiUser $user, #[MapRequestPayload] ExcursionBookingInput $in): JsonResponse
    {
        $this->limit($user);
        $departure = $this->em->find(Departure::class, $in->departureId);
        if (null === $departure) {
            throw new ApiException(404, 'This departure is not available.');
        }
        $booking = $this->service->holdExcursion($user, $departure, $in->adults, $in->children, $in->guest($user), $in->requests(), $in->locale, $in->promoCode ?: null);

        return new JsonResponse(Presenter::booking($booking, $in->locale), 201);
    }

    #[Route('', methods: ['GET'])]
    public function mine(Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $locale = Query::locale($request);
        $reviews = $this->reviews->byBookingFor($user->getId());

        return new JsonResponse(['items' => array_map(
            fn (Booking $b) => Presenter::booking($b, $locale) + [
                'review' => isset($reviews[$b->getId()->toRfc4122()]) ? Presenter::review($reviews[$b->getId()->toRfc4122()]) : null,
                'canReview' => !isset($reviews[$b->getId()->toRfc4122()]) && $this->reviews->isOpenForReview($b),
            ],
            $this->bookings->forCustomer($user->getId()),
        )]);
    }

    #[Route('/{id}', methods: ['GET'])]
    public function show(Request $request, string $id, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $booking = $this->own($id, $user);

        return new JsonResponse(Presenter::booking($booking, Query::locale($request)) + [
            'refundIfCancelledNow' => $this->service->refundQuote($booking, $user),
        ]);
    }

    #[Route('/{id}/cancel', methods: ['POST'])]
    public function cancel(Request $request, string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] ?CancelInput $in = null): JsonResponse
    {
        $booking = $this->service->cancel($this->own($id, $user), $user, $in?->reason ?: 'Cancelled by the traveller');

        return new JsonResponse(Presenter::booking($booking, Query::locale($request)));
    }

    /** Another traveller's booking answers 404, exactly like a missing one: ids reveal nothing. */
    private function own(string $id, ApiUser $user): Booking
    {
        $booking = Uuid::isValid($id) ? $this->bookings->find($id) : null;
        if (null === $booking || $booking->getCustomerId() !== $user->getId()) {
            throw new ApiException(404, 'Booking not found.');
        }

        return $booking;
    }

    private function limit(ApiUser $user): void
    {
        $limit = $this->holdLimiter->create($user->getId())->consume();
        if (!$limit->isAccepted()) {
            throw new ApiException(429, 'Too many booking attempts, try again later.', [], ['Retry-After' => (string) max(1, $limit->getRetryAfter()->getTimestamp() - time())]);
        }
    }
}
