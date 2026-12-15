<?php

declare(strict_types=1);

namespace App\Booking;

use App\Domain\BookingStatus;
use App\Entity\Booking;
use App\Entity\Departure;
use App\Entity\Guest;
use App\Entity\RoomType;
use App\Http\ApiException;
use App\Inventory\InventoryService;
use App\Inventory\Unavailable;
use App\Outbox\EventRecorder;
use App\Promo\PromoService;
use App\Repository\BookingRepository;
use App\Security\ApiUser;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Workflow\WorkflowInterface;

/**
 * Booking life cycle: hold → (payment) → confirm, or expire / cancel, then
 * arrival and departure. Every change of status and of inventory happens in
 * one database transaction together with its outbox event.
 */
final class BookingService
{
    public const TIMEZONE = 'Africa/Casablanca';
    public const MAX_NIGHTS = 30;
    public const BOOKING_HORIZON_DAYS = 365;
    /** Unpaid holds a traveller may have at the same time (stops inventory squatting). */
    public const MAX_ACTIVE_HOLDS = 3;
    /** Excursion bookings close this long before departure. */
    public const EXCURSION_CUTOFF = '+2 hours';

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly InventoryService $inventory,
        private readonly EventRecorder $events,
        private readonly BookingRepository $bookings,
        private readonly PromoService $promos,
        private readonly ClockInterface $clock,
        #[Autowire(service: 'state_machine.booking')]
        private readonly WorkflowInterface $workflow,
        #[Autowire('%env(int:HOLD_MINUTES)%')]
        private readonly int $holdMinutes,
    ) {
    }

    public function holdStay(ApiUser $customer, RoomType $type, \DateTimeImmutable $checkIn, \DateTimeImmutable $checkOut, int $units, int $adults, int $children, Guest $guest, ?string $requests, string $locale, ?string $promoCode = null): Booking
    {
        $property = $type->getProperty();
        if (!$property->isPublished() || !$type->isActive()) {
            throw new ApiException(404, 'This room is not available.');
        }
        $today = $this->today();
        $nights = (int) $checkIn->diff($checkOut)->days;
        $errors = [];
        if ($checkIn < $today) {
            $errors['checkIn'][] = 'The arrival date is in the past.';
        }
        if ($checkOut <= $checkIn) {
            $errors['checkOut'][] = 'The departure must be after the arrival.';
        } elseif ($nights > self::MAX_NIGHTS) {
            $errors['checkOut'][] = \sprintf('A stay is limited to %d nights.', self::MAX_NIGHTS);
        }
        if ($checkIn > $today->modify('+'.self::BOOKING_HORIZON_DAYS.' days')) {
            $errors['checkIn'][] = 'Bookings open one year ahead.';
        }
        if ($adults < $units) {
            $errors['adults'][] = 'Each room needs at least one adult.';
        }
        if ($adults + $children > $type->getMaxGuests() * $units) {
            $errors['adults'][] = \sprintf('Up to %d guests per room.', $type->getMaxGuests());
        }
        if ([] !== $errors) {
            throw new ApiException(422, 'Invalid booking request.', $errors);
        }
        $this->checkHoldQuota($customer);

        $now = $this->clock->now();
        // Arrival time in Morocco, kept in UTC: the cancellation policy counts hours from it.
        $startsAt = new \DateTimeImmutable($checkIn->format('Y-m-d').' '.$property->getCheckInTime(), new \DateTimeZone(self::TIMEZONE));
        $startsAt = $startsAt->setTimezone(new \DateTimeZone('UTC'));

        return $this->em->wrapInTransaction(function () use ($type, $checkIn, $checkOut, $units, $adults, $children, $guest, $requests, $locale, $nights, $startsAt, $now, $property, $promoCode): Booking {
            try {
                $prices = $this->inventory->holdRooms($type, $checkIn, $checkOut, $units);
            } catch (Unavailable) {
                throw new ApiException(409, 'These dates are no longer available for this room.');
            }
            $subtotal = array_sum($prices) * $units;
            $tax = $property->getTouristTaxPerAdultNight() * $adults * $nights;
            $booking = Booking::stay(
                $type, $checkIn, $checkOut, $units, $adults, $children, $guest, $subtotal, $tax,
                ['nights' => $prices, 'units' => $units, 'touristTaxPerAdultNight' => $property->getTouristTaxPerAdultNight()],
                $startsAt, $now->modify(\sprintf('+%d minutes', $this->holdMinutes)), $requests, $now,
            );
            $booking->setLocale($locale);
            $this->em->persist($booking);
            if (null !== $promoCode) {
                $this->promos->redeem($booking, $promoCode, $nights, $this->today());
            }
            $this->em->flush();

            return $booking;
        });
    }

    public function holdExcursion(ApiUser $customer, Departure $departure, int $adults, int $children, Guest $guest, ?string $requests, string $locale, ?string $promoCode = null): Booking
    {
        $excursion = $departure->getExcursion();
        if (!$excursion->isPublished()) {
            throw new ApiException(404, 'This excursion is not available.');
        }
        if ($adults < 1 || $adults + $children > 20) {
            throw new ApiException(422, 'Invalid booking request.', ['adults' => ['Between 1 adult and 20 travellers per booking.']]);
        }
        $this->checkHoldQuota($customer);
        $now = $this->clock->now();

        return $this->em->wrapInTransaction(function () use ($departure, $excursion, $adults, $children, $guest, $requests, $locale, $now, $promoCode): Booking {
            try {
                $this->inventory->holdSeats($departure, $adults + $children, $now->modify(self::EXCURSION_CUTOFF));
            } catch (Unavailable) {
                throw new ApiException(409, 'Not enough seats left on this departure.');
            }
            $subtotal = $adults * $excursion->getPriceAdult() + $children * $excursion->getPriceChild();
            $booking = Booking::excursion(
                $departure, $adults, $children, $guest, $subtotal,
                ['priceAdult' => $excursion->getPriceAdult(), 'priceChild' => $excursion->getPriceChild()],
                $now->modify(\sprintf('+%d minutes', $this->holdMinutes)), $requests, $now,
            );
            $booking->setLocale($locale);
            $this->em->persist($booking);
            if (null !== $promoCode) {
                $this->promos->redeem($booking, $promoCode, 1, $this->today());
            }
            $this->em->flush();

            return $booking;
        });
    }

    /**
     * Saga step, on `payment.succeeded`. Idempotent: the same event delivered
     * twice changes nothing. A held booking is confirmed even if its hold time
     * just ran out, because its rooms are still reserved until the expiry job
     * releases them; once released (expired) or cancelled, the payment is
     * rejected and the payments service refunds it.
     */
    public function onPaymentSucceeded(string $bookingId, string $paymentId, int $amount): void
    {
        $this->em->wrapInTransaction(function () use ($bookingId, $paymentId, $amount): void {
            $booking = $this->bookings->find($bookingId, LockMode::PESSIMISTIC_WRITE);
            if (null === $booking) {
                $this->events->paymentRejected($bookingId, $paymentId, $amount, 'unknown_booking');
            } elseif ($booking->getPaymentId() === $paymentId) {
                return; // already processed
            } elseif (BookingStatus::HELD !== $booking->getStatus()) {
                $this->events->paymentRejected($bookingId, $paymentId, $amount, 'booking_'.$booking->getStatus());
            } elseif ($amount !== $booking->getTotal()) {
                $this->events->paymentRejected($bookingId, $paymentId, $amount, 'amount_mismatch');
            } else {
                $booking->markPaid($paymentId, $this->clock->now());
                $this->workflow->apply($booking, 'confirm');
                $this->events->bookingConfirmed($booking);
            }
            $this->em->flush();
        });
    }

    /** Refund the traveller would get if they cancelled now. */
    public function refundQuote(Booking $booking, ApiUser $actor): int
    {
        if (null === $booking->getPaidAt()) {
            return 0;
        }
        if (!$this->isTraveller($booking, $actor)) {
            return $booking->getTotal(); // cancelled by the partner or the platform: full refund
        }
        $ratio = $booking->getCancellationPolicy()->refundRatio($this->clock->now(), $booking->getStartsAt());

        return (int) round($booking->getTotal() * $ratio);
    }

    public function cancel(Booking $booking, ApiUser $actor, string $reason): Booking
    {
        if (!$this->workflow->can($booking, 'cancel')) {
            throw new ApiException(409, 'This booking can no longer be cancelled.');
        }
        if ($this->isTraveller($booking, $actor) && BookingStatus::CONFIRMED === $booking->getStatus() && $booking->getStartsAt() <= $this->clock->now()) {
            throw new ApiException(409, 'The stay or excursion has already started.');
        }

        return $this->em->wrapInTransaction(function () use ($booking, $actor, $reason): Booking {
            $this->em->lock($booking, LockMode::PESSIMISTIC_WRITE);
            $this->em->refresh($booking);
            if (!$this->workflow->can($booking, 'cancel')) {
                throw new ApiException(409, 'This booking can no longer be cancelled.');
            }
            $refund = $this->refundQuote($booking, $actor);
            $this->release($booking);
            if (null === $booking->getPaidAt()) {
                $this->promos->release($booking); // nothing was bought: the code can be used again
            }
            $this->workflow->apply($booking, 'cancel');
            $booking->markCancelled($this->clock->now(), $refund, $reason);
            $this->events->bookingCancelled($booking, $this->isTraveller($booking, $actor) ? 'traveller' : 'partner');
            $this->em->flush();

            return $booking;
        });
    }

    /** Releases holds whose time ran out. Returns how many expired. */
    public function expireHolds(int $limit = 100): int
    {
        $ids = $this->bookings->expiredHoldIds($this->clock->now(), $limit);
        $count = 0;
        foreach ($ids as $id) {
            $count += $this->em->wrapInTransaction(function () use ($id): int {
                $booking = $this->bookings->find($id, LockMode::PESSIMISTIC_WRITE);
                // Re-checked under the lock: a payment may have confirmed it meanwhile.
                if (null === $booking || BookingStatus::HELD !== $booking->getStatus() || $booking->getHoldExpiresAt() > $this->clock->now()) {
                    return 0;
                }
                $this->release($booking);
                $this->promos->release($booking);
                $this->workflow->apply($booking, 'expire');
                $booking->touch($this->clock->now());
                $this->events->bookingExpired($booking);
                $this->em->flush();

                return 1;
            });
        }

        return $count;
    }

    /** Arrival, departure, no-show (partner side). */
    public function applyPartnerTransition(Booking $booking, string $transition, ApiUser $actor): Booking
    {
        $now = $this->clock->now();
        $allowed = match ($transition) {
            'check_in' => $booking->isStay() && $this->today() >= $booking->getCheckIn(),
            'check_out' => $booking->isStay(),
            'no_show', 'complete' => $now >= $booking->getStartsAt() && ('complete' !== $transition || !$booking->isStay()),
            default => false,
        };
        if (!$allowed || !$this->workflow->can($booking, $transition)) {
            throw new ApiException(409, \sprintf('"%s" is not possible for this booking now.', $transition));
        }
        $from = $booking->getStatus();
        $this->workflow->apply($booking, $transition);
        $booking->touch($now);
        $this->events->statusChanged($booking, $from, $booking->getStatus(), $actor->getId());
        $this->em->flush();

        return $booking;
    }

    /** Partner cancels a departure (weather, too few travellers…): every traveller is refunded in full. */
    public function cancelDeparture(Departure $departure, ApiUser $actor, string $reason): int
    {
        $count = 0;
        foreach ($this->bookings->findBy(['departure' => $departure]) as $booking) {
            if (\in_array($booking->getStatus(), [BookingStatus::HELD, BookingStatus::CONFIRMED], true)) {
                $this->cancel($booking, $actor, $reason);
                ++$count;
            }
        }
        $departure->cancel();
        $this->em->flush();

        return $count;
    }

    public function today(): \DateTimeImmutable
    {
        return new \DateTimeImmutable($this->clock->now()->setTimezone(new \DateTimeZone(self::TIMEZONE))->format('Y-m-d'));
    }

    private function release(Booking $booking): void
    {
        if (null !== $booking->getRoomType() && null !== $booking->getCheckIn() && null !== $booking->getCheckOut()) {
            $this->inventory->releaseRooms($booking->getRoomType(), $booking->getCheckIn(), $booking->getCheckOut(), $booking->getUnits());
        } elseif (null !== $booking->getDeparture()) {
            $this->inventory->releaseSeats($booking->getDeparture(), $booking->getUnits());
        }
    }

    private function isTraveller(Booking $booking, ApiUser $actor): bool
    {
        return $actor->hasRole('CUSTOMER') && $booking->getCustomerId() === $actor->getId();
    }

    private function checkHoldQuota(ApiUser $customer): void
    {
        if ($this->bookings->countActiveHolds($customer->getId(), $this->clock->now()) >= self::MAX_ACTIVE_HOLDS) {
            throw new ApiException(429, 'Too many unpaid bookings in progress. Pay or cancel one first.');
        }
    }
}
