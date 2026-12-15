<?php

declare(strict_types=1);

namespace App\Domain;

/**
 * How much of the price is refunded when the traveller cancels, depending on
 * how long before the start of the stay or excursion they do it.
 */
enum CancellationPolicy: string
{
    /** Free cancellation up to 48 hours before, nothing refunded after. */
    case Flexible = 'flexible';
    /** Free up to 7 days before, 50 % refunded up to 48 hours before, nothing after. */
    case Moderate = 'moderate';
    /** Cheaper rate, never refunded. */
    case NonRefundable = 'non_refundable';

    /** Share of the amount paid that is refunded, between 0 and 1. */
    public function refundRatio(\DateTimeImmutable $cancelledAt, \DateTimeImmutable $startsAt): float
    {
        $hoursBefore = ($startsAt->getTimestamp() - $cancelledAt->getTimestamp()) / 3600;

        return match ($this) {
            self::Flexible => $hoursBefore >= 48 ? 1.0 : 0.0,
            self::Moderate => $hoursBefore >= 168 ? 1.0 : ($hoursBefore >= 48 ? 0.5 : 0.0),
            self::NonRefundable => 0.0,
        };
    }
}
