<?php

declare(strict_types=1);

namespace App\Domain;

/** Places of the `booking` state machine (config/packages/workflow.yaml). */
final class BookingStatus
{
    /** Inventory reserved for a few minutes while the traveller pays. */
    public const HELD = 'held';
    public const CONFIRMED = 'confirmed';
    public const CHECKED_IN = 'checked_in';
    public const COMPLETED = 'completed';
    public const CANCELLED = 'cancelled';
    /** The hold ran out before payment: inventory released. */
    public const EXPIRED = 'expired';
    public const NO_SHOW = 'no_show';

    /** Statuses that still occupy inventory. */
    public const OCCUPYING = [self::HELD, self::CONFIRMED, self::CHECKED_IN];
}
