<?php

declare(strict_types=1);

namespace App\Tests\Functional;

final class ExcursionBookingTest extends ApiTestCase
{
    /** @return array<string, mixed> */
    private function book(string $departureId, int $adults = 2, int $children = 0, string $as = 'alice'): array
    {
        return (array) $this->api('POST', '/api/bookings/excursions', [
            'departureId' => $departureId, 'adults' => $adults, 'children' => $children,
            'guestName' => 'Alice', 'guestEmail' => 'alice@example.com', 'guestPhone' => '+212 6 00 00 00 00',
        ], $as);
    }

    public function testSeatsArePricedPerTravellerAndCannotBeOversold(): void
    {
        $departure = $this->departure(capacity: 4);
        $id = $departure->getId()->toRfc4122();

        $booking = $this->book($id, 2, 1);
        self::assertSame(201, $this->httpStatus());
        self::assertSame(100000, $booking['total'], '2 x 400 MAD + 1 x 200 MAD, no tourist tax');
        self::assertSame(3, $booking['units']);

        $this->book($id, 2, 0, 'bob');
        self::assertSame(409, $this->httpStatus(), 'Only one seat left');
        $this->book($id, 1, 0, 'bob');
        self::assertSame(201, $this->httpStatus());
    }

    public function testBookingClosesTwoHoursBeforeDeparture(): void
    {
        $departure = $this->departure('2027-02-01 11:30:00');
        $this->book($departure->getId()->toRfc4122());
        self::assertSame(409, $this->httpStatus());
    }

    public function testCancellingADepartureRefundsEveryTravellerInFull(): void
    {
        $departure = $this->departure(capacity: 10);
        $paid = $this->book($departure->getId()->toRfc4122());
        $this->paymentSucceeded($paid['id'], $paid['total']);
        $held = $this->book($departure->getId()->toRfc4122(), 1, 0, 'bob');

        $result = $this->api('POST', '/api/partner/departures/'.$departure->getId().'/cancel', ['reason' => 'Vent de sable'], 'partner');
        self::assertSame(200, $this->httpStatus());
        self::assertSame(2, $result['cancelledBookings']);
        self::assertSame('cancelled', $result['status']);

        $alice = $this->api('GET', '/api/bookings/'.$paid['id']);
        self::assertSame('cancelled', $alice['status']);
        self::assertSame(80000, $alice['refundAmount'], 'Full refund even inside the policy window');
        self::assertSame(0, $this->api('GET', '/api/bookings/'.$held['id'], null, 'bob')['refundAmount'], 'Nothing was paid');
        self::assertSame('partner', $this->lastEvent('booking.cancelled')['cancelledBy']);

        $this->api('POST', '/api/partner/departures/'.$departure->getId().'/cancel', [], 'partner');
        self::assertSame(409, $this->httpStatus());
    }
}
