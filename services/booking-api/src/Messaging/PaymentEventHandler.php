<?php

declare(strict_types=1);

namespace App\Messaging;

use App\Booking\BookingService;
use Psr\Log\LoggerInterface;

/**
 * Saga participant: reacts to the payments service's events.
 * Kept free of AMQP so it can be tested directly.
 */
final class PaymentEventHandler
{
    public function __construct(
        private readonly BookingService $bookings,
        private readonly LoggerInterface $logger,
    ) {
    }

    /**
     * @param array<string, mixed> $envelope {eventId, type, version, occurredAt, payload}
     *
     * @return bool false when the message is malformed (it goes to the dead-letter queue)
     */
    public function handle(array $envelope): bool
    {
        $type = $envelope['type'] ?? null;
        $p = \is_array($envelope['payload'] ?? null) ? $envelope['payload'] : [];
        if ('payment.succeeded' !== $type) {
            return true; // not for us: acknowledged and ignored
        }
        $bookingId = $p['bookingId'] ?? null;
        $paymentId = $p['paymentId'] ?? null;
        $amount = $p['amount'] ?? null;
        if (!\is_string($bookingId) || !\is_string($paymentId) || !\is_int($amount) || '' === $paymentId) {
            $this->logger->error('Malformed payment event', ['eventId' => $envelope['eventId'] ?? null]);

            return false;
        }
        $this->bookings->onPaymentSucceeded($bookingId, $paymentId, $amount);

        return true;
    }
}
