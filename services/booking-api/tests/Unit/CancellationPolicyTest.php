<?php

declare(strict_types=1);

namespace App\Tests\Unit;

use App\Domain\CancellationPolicy;
use PHPUnit\Framework\TestCase;

final class CancellationPolicyTest extends TestCase
{
    public function testBoundariesAreInclusive(): void
    {
        $start = new \DateTimeImmutable('2027-03-10 14:00:00');
        $at = static fn (string $modifier) => $start->modify($modifier);

        self::assertSame(1.0, CancellationPolicy::Flexible->refundRatio($at('-48 hours'), $start));
        self::assertSame(0.0, CancellationPolicy::Flexible->refundRatio($at('-47 hours'), $start));
        self::assertSame(1.0, CancellationPolicy::Moderate->refundRatio($at('-7 days'), $start));
        self::assertSame(0.5, CancellationPolicy::Moderate->refundRatio($at('-6 days'), $start));
        self::assertSame(0.5, CancellationPolicy::Moderate->refundRatio($at('-48 hours'), $start));
        self::assertSame(0.0, CancellationPolicy::Moderate->refundRatio($at('-1 hour'), $start));
        self::assertSame(0.0, CancellationPolicy::NonRefundable->refundRatio($at('-300 days'), $start));
        self::assertSame(0.0, CancellationPolicy::Flexible->refundRatio($at('+1 hour'), $start), 'After the start');
    }
}
