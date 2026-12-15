<?php

declare(strict_types=1);

namespace App\Outbox;

use App\Entity\Booking;
use App\Entity\OutboxMessage;
use App\Entity\Review;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;

/**
 * Writes domain events to the outbox. Callers flush inside their own
 * transaction, so the event is committed together with the change
 * (contract: docs/EVENTS.md).
 */
class EventRecorder
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
    ) {
    }

    public function bookingConfirmed(Booking $b): void
    {
        $this->record('booking.confirmed', self::ref($b));
    }

    public function bookingCancelled(Booking $b, string $cancelledBy): void
    {
        $this->record('booking.cancelled', self::ref($b) + [
            'refundAmount' => $b->getRefundAmount() ?? 0,
            'reason' => $b->getCancelReason(),
            'cancelledBy' => $cancelledBy,
        ]);
    }

    public function bookingExpired(Booking $b): void
    {
        $this->record('booking.expired', self::ref($b));
    }

    /** A payment arrived for a booking that can no longer be confirmed: the payments service refunds it. */
    public function paymentRejected(string $bookingId, string $paymentId, int $amount, string $reason): void
    {
        $this->record('booking.payment_rejected', ['bookingId' => $bookingId, 'paymentId' => $paymentId, 'amount' => $amount, 'reason' => $reason]);
    }

    public function statusChanged(Booking $b, string $from, string $to, string $actorId): void
    {
        $this->record('booking.status_changed', self::ref($b) + ['from' => $from, 'to' => $to, 'changedBy' => $actorId]);
    }

    /** The text goes to the analysis service; the traveller's name and e-mail do not. */
    public function reviewSubmitted(Review $r): void
    {
        $this->record('review.submitted', [
            'reviewId' => $r->getId()->toRfc4122(),
            'orgId' => $r->getOrgId(),
            'propertyId' => $r->getProperty()?->getId()->toRfc4122(),
            'excursionId' => $r->getExcursion()?->getId()->toRfc4122(),
            'rating' => $r->getRating(),
            'comment' => $r->getComment(),
            'locale' => $r->getLocale(),
        ]);
    }

    /** @param array<string, mixed> $payload */
    private function record(string $type, array $payload): void
    {
        $this->em->persist(new OutboxMessage($type, $payload, $this->clock->now()));
    }

    /** @return array<string, mixed> */
    private static function ref(Booking $b): array
    {
        return [
            'bookingId' => $b->getId()->toRfc4122(),
            'reference' => $b->getReference(),
            'kind' => $b->getKind()->value,
            'status' => $b->getStatus(),
            'orgId' => $b->getOrgId(),
            'customerId' => $b->getCustomerId(),
            'guestName' => $b->getGuestName(),
            'guestEmail' => $b->getGuestEmail(),
            'locale' => $b->getLocale(),
            'title' => $b->itemTitle($b->getLocale()),
            'city' => $b->getProperty()?->getCity() ?? $b->getDeparture()?->getExcursion()->getCity(),
            'checkIn' => $b->getCheckIn()?->format('Y-m-d'),
            'checkOut' => $b->getCheckOut()?->format('Y-m-d'),
            'startsAt' => $b->getStartsAt()->format(\DATE_ATOM),
            'adults' => $b->getAdults(),
            'children' => $b->getChildren(),
            'total' => $b->getTotal(),
            'currency' => 'MAD',
            'paymentId' => $b->getPaymentId(),
        ];
    }
}
