<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Booking\BookingService;
use App\Domain\CancellationPolicy;

final class StayBookingTest extends ApiTestCase
{
    public function testAHoldReservesTheRoomsAndThePriceIsComputedByTheServer(): void
    {
        $type = $this->property(units: 2, price: 80000);
        $booking = $this->bookStay($type, '2027-02-10', '2027-02-12');

        self::assertSame(201, $this->httpStatus());
        self::assertSame('held', $booking['status']);
        self::assertMatchesRegularExpression('/^SH-[2-9A-HJKMNP-Z]{8}$/', $booking['reference']);
        self::assertSame(2, $booking['nights']);
        self::assertSame(160000, $booking['subtotal']);
        self::assertSame(10000, $booking['touristTax'], '25 MAD x 2 adults x 2 nights');
        self::assertSame(170000, $booking['total']);
        self::assertSame('2027-02-01T10:15:00+00:00', $booking['holdExpiresAt']);
        self::assertSame(1, $this->sold($type, '2027-02-10'));
        self::assertSame(1, $this->sold($type, '2027-02-11'));
        self::assertSame(0, $this->sold($type, '2027-02-12'), 'The departure night is not occupied');
    }

    public function testTheLastRoomCannotBeSoldTwice(): void
    {
        $type = $this->property(units: 1);
        $this->bookStay($type, as: 'alice');
        self::assertSame(201, $this->httpStatus());

        $second = $this->bookStay($type, '2027-02-11', '2027-02-13', as: 'bob');
        self::assertSame(409, $this->httpStatus());
        self::assertStringContainsString('no longer available', $second['detail']);
        // Nothing half-reserved: the night of the 12th, which was free, is still free.
        self::assertSame(0, $this->sold($type, '2027-02-12'));
    }

    public function testSearchNoLongerOffersASoldOutRoom(): void
    {
        $type = $this->property(units: 1);
        $search = fn () => $this->api('GET', '/api/public/properties?city=marrakech&checkIn=2027-02-10&checkOut=2027-02-12&guests=2', null, null);
        self::assertSame(1, $search()['total']);
        $this->bookStay($type);
        self::assertSame(0, $search()['total']);
    }

    public function testRequestsAreValidated(): void
    {
        $type = $this->property(maxGuests: 2);
        $past = $this->bookStay($type, '2027-01-20', '2027-01-22');
        self::assertSame(422, $this->httpStatus());
        self::assertArrayHasKey('checkIn', $past['errors']);

        $crowded = $this->bookStay($type, adults: 3);
        self::assertSame(422, $this->httpStatus());
        self::assertArrayHasKey('adults', $crowded['errors']);

        $this->bookStay($type, '2027-02-10', '2027-03-20');
        self::assertSame(422, $this->httpStatus(), 'More than 30 nights');

        $this->bookStay($type, '2027-02-10', '2027-02-10');
        self::assertSame(422, $this->httpStatus(), 'Zero nights');

        $this->api('POST', '/api/bookings/stays', ['roomTypeId' => 'nope', 'checkIn' => 'tomorrow'], 'alice');
        self::assertSame(422, $this->httpStatus());
    }

    public function testATravellerCannotSquatInventoryWithUnpaidHolds(): void
    {
        $type = $this->property(units: 10);
        for ($i = 0; $i < BookingService::MAX_ACTIVE_HOLDS; ++$i) {
            $this->bookStay($type, '2027-02-1'.$i, '2027-02-1'.($i + 1));
            self::assertSame(201, $this->httpStatus());
        }
        $this->bookStay($type, '2027-02-20', '2027-02-21');
        self::assertSame(429, $this->httpStatus());
    }

    public function testATravellerOnlySeesTheirOwnBookings(): void
    {
        $booking = $this->bookStay($this->property());
        self::assertSame(200, ($this->api('GET', '/api/bookings/'.$booking['id']) ?? []) ? $this->httpStatus() : 0);

        $this->api('GET', '/api/bookings/'.$booking['id'], null, 'bob');
        self::assertSame(404, $this->httpStatus());
        $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel', [], 'bob');
        self::assertSame(404, $this->httpStatus());
        self::assertSame([], $this->api('GET', '/api/bookings', null, 'bob')['items']);
    }

    public function testThePaymentEventConfirmsTheBookingOnce(): void
    {
        $booking = $this->bookStay($this->property());
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $this->paymentSucceeded($booking['id'], $booking['total']); // redelivered by RabbitMQ

        $shown = $this->api('GET', '/api/bookings/'.$booking['id']);
        self::assertSame('confirmed', $shown['status']);
        self::assertNull($shown['holdExpiresAt']);
        self::assertSame(['booking.confirmed'], $this->events());
        $event = $this->lastEvent('booking.confirmed');
        self::assertSame('en', $event['locale']);
        self::assertSame('Riad Test Marrakech — Double Room', $event['title']);
        self::assertSame(170000, $event['total']);
    }

    public function testAPaymentForAnExpiredBookingIsRejectedSoThatItGetsRefunded(): void
    {
        $type = $this->property(units: 1);
        $booking = $this->bookStay($type);
        $this->travel('2027-02-01 10:16:00');
        self::assertSame(1, static::getContainer()->get(BookingService::class)->expireHolds());
        self::assertSame(0, $this->sold($type, '2027-02-10'), 'Expired hold released the room');

        $this->paymentSucceeded($booking['id'], $booking['total'], 'pay_late');
        self::assertSame('expired', $this->api('GET', '/api/bookings/'.$booking['id'])['status']);
        self::assertSame(['booking.expired', 'booking.payment_rejected'], $this->events());
        self::assertSame(['bookingId' => $booking['id'], 'paymentId' => 'pay_late', 'amount' => 170000, 'reason' => 'booking_expired'], $this->lastEvent('booking.payment_rejected'));
    }

    public function testAPaymentJustAfterTheHoldTimeStillConfirmsWhileTheRoomsAreHeld(): void
    {
        $booking = $this->bookStay($this->property());
        $this->travel('2027-02-01 10:15:30'); // expiry job has not run yet: rooms still reserved
        $this->paymentSucceeded($booking['id'], $booking['total']);
        self::assertSame('confirmed', $this->api('GET', '/api/bookings/'.$booking['id'])['status']);
        self::assertSame(0, static::getContainer()->get(BookingService::class)->expireHolds());
    }

    public function testAWrongAmountIsRejected(): void
    {
        $booking = $this->bookStay($this->property());
        $this->paymentSucceeded($booking['id'], 100);
        self::assertSame('held', $this->api('GET', '/api/bookings/'.$booking['id'])['status']);
        self::assertSame('amount_mismatch', $this->lastEvent('booking.payment_rejected')['reason']);
    }

    /** @return iterable<string, array{CancellationPolicy, string, int}> */
    public static function refunds(): iterable
    {
        // Arrival 2027-02-10 at 14:00 in Morocco.
        yield 'flexible, 9 days before' => [CancellationPolicy::Flexible, '2027-02-01 10:00:00', 170000];
        yield 'flexible, 1 day before' => [CancellationPolicy::Flexible, '2027-02-09 10:00:00', 0];
        yield 'moderate, 9 days before' => [CancellationPolicy::Moderate, '2027-02-01 10:00:00', 170000];
        yield 'moderate, 3 days before' => [CancellationPolicy::Moderate, '2027-02-07 10:00:00', 85000];
        yield 'non refundable' => [CancellationPolicy::NonRefundable, '2027-02-01 10:00:00', 0];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('refunds')]
    public function testCancellationRefundsFollowThePolicy(CancellationPolicy $policy, string $when, int $refund): void
    {
        $type = $this->property(policy: $policy);
        $booking = $this->bookStay($type);
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $this->travel($when);

        self::assertSame($refund, $this->api('GET', '/api/bookings/'.$booking['id'])['refundIfCancelledNow']);
        $cancelled = $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel', ['reason' => 'Change of plans']);
        self::assertSame(200, $this->httpStatus());
        self::assertSame('cancelled', $cancelled['status']);
        self::assertSame($refund, $cancelled['refundAmount']);
        self::assertSame(0, $this->sold($type, '2027-02-10'), 'Room back on sale');
        $event = $this->lastEvent('booking.cancelled');
        self::assertSame($refund, $event['refundAmount']);
        self::assertSame('pay_1', $event['paymentId']);
        self::assertSame('traveller', $event['cancelledBy']);
    }

    public function testAnUnpaidHoldCanBeAbandonedWithoutRefund(): void
    {
        $type = $this->property();
        $booking = $this->bookStay($type);
        $cancelled = $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel');
        self::assertSame('cancelled', $cancelled['status']);
        self::assertSame(0, $cancelled['refundAmount']);
        self::assertSame(0, $this->sold($type, '2027-02-10'));
        self::assertNull($this->lastEvent('booking.cancelled')['paymentId']);
    }

    public function testAStayThatStartedCanNoLongerBeCancelledByTheTraveller(): void
    {
        $booking = $this->bookStay($this->property());
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $this->travel('2027-02-10 15:00:00');
        $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel');
        self::assertSame(409, $this->httpStatus());

        $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel'); // and twice is still refused
        self::assertSame(409, $this->httpStatus());
    }
}
