<?php

declare(strict_types=1);

namespace App\Tests\Functional;

final class PartnerTest extends ApiTestCase
{
    /** @return array<string, mixed> */
    private function propertyPayload(array $override = []): array
    {
        return $override + [
            'name' => 'Riad Al Bahia', 'type' => 'riad', 'city' => 'Marrakech', 'address' => 'Derb 5',
            'description' => ['fr' => 'Un riad calme au cœur de la médina, avec patio.', 'ar' => 'رياض هادئ في قلب المدينة العتيقة.'],
            'amenities' => ['wifi', 'pool'], 'cancellationPolicy' => 'moderate', 'touristTaxPerAdultNight' => 2500,
        ];
    }

    public function testAPartnerCreatesAPropertyAndARoomThenPublishes(): void
    {
        $property = $this->api('POST', '/api/partner/properties', $this->propertyPayload(), 'partner');
        self::assertSame(201, $this->httpStatus());
        self::assertSame(self::ORG, $property['orgId']);
        self::assertSame('draft', $property['status']);

        $this->api('POST', '/api/partner/properties/'.$property['id'].'/status', ['status' => 'published'], 'partner');
        self::assertSame(409, $this->httpStatus(), 'No room yet');

        $room = $this->api('POST', '/api/partner/properties/'.$property['id'].'/room-types', [
            'name' => ['fr' => 'Chambre Jasmin'], 'maxGuests' => 2, 'totalUnits' => 3, 'basePrice' => 70000,
        ], 'partner');
        self::assertSame(201, $this->httpStatus());
        self::assertSame(366, (int) $this->em->getConnection()->fetchOne('SELECT COUNT(*) FROM room_night'), 'One year of inventory opened');

        $this->api('POST', '/api/partner/properties/'.$property['id'].'/status', ['status' => 'published'], 'partner');
        self::assertSame(200, $this->httpStatus());
        self::assertSame(1, $this->api('GET', '/api/public/properties?city=marrakech', null, null)['total']);

        $calendar = $this->api('GET', '/api/partner/room-types/'.$room['id'].'/calendar?from=2027-02-01&to=2027-02-08', null, 'partner');
        self::assertCount(7, $calendar['nights']);
        self::assertSame(['date' => '2027-02-01', 'price' => 70000, 'allotment' => 3, 'sold' => 0, 'closed' => false, 'available' => 3], $calendar['nights'][0]);
    }

    public function testInputIsValidated(): void
    {
        $errors = $this->api('POST', '/api/partner/properties', $this->propertyPayload(['type' => 'castle', 'description' => ['fr' => 'court'], 'amenities' => ['jacuzzi'], 'checkInTime' => '25:00']), 'partner')['errors'];
        self::assertSame(422, $this->httpStatus());
        self::assertArrayHasKey('type', $errors);
        self::assertArrayHasKey('description[fr]', $errors);
        self::assertArrayHasKey('amenities[0]', $errors);
        self::assertArrayHasKey('checkInTime', $errors);

        $this->api('POST', '/api/partner/properties', $this->propertyPayload(), 'admin');
        self::assertSame(422, $this->httpStatus(), 'An admin must say which organisation');
        self::assertSame('org-x', $this->api('POST', '/api/partner/properties', $this->propertyPayload(['orgId' => 'org-x']), 'admin')['orgId']);
    }

    public function testWeekendPricesAndAllotmentCannotDropBelowWhatIsSold(): void
    {
        $type = $this->property(units: 2, price: 80000);
        $this->bookStay($type, '2027-02-12', '2027-02-14'); // Friday + Saturday

        $result = $this->api('PUT', '/api/partner/room-types/'.$type->getId().'/calendar', [
            'from' => '2027-02-08', 'to' => '2027-02-15', 'weekdays' => [5, 6], 'price' => 99000, 'allotment' => 0,
        ], 'partner');
        self::assertSame(200, $this->httpStatus());
        self::assertSame(['updated' => 0, 'conflicts' => ['2027-02-12', '2027-02-13']], $result);

        $result = $this->api('PUT', '/api/partner/room-types/'.$type->getId().'/calendar', [
            'from' => '2027-02-08', 'to' => '2027-02-15', 'weekdays' => [5, 6], 'price' => 99000,
        ], 'partner');
        self::assertSame(2, $result['updated']);
        $nights = $this->api('GET', '/api/partner/room-types/'.$type->getId().'/calendar?from=2027-02-11&to=2027-02-14', null, 'partner')['nights'];
        self::assertSame([80000, 99000, 99000], array_column($nights, 'price'));
        self::assertSame([0, 1, 1], array_column($nights, 'sold'));

        $this->api('PUT', '/api/partner/room-types/'.$type->getId().'/calendar', ['from' => '2027-01-20', 'to' => '2027-01-25', 'price' => 1000], 'partner');
        self::assertSame(422, $this->httpStatus(), 'The past is frozen');
    }

    public function testPartnersOnlySeeTheirOwnOrganisation(): void
    {
        $type = $this->property();
        $booking = $this->bookStay($type);
        $pid = $type->getProperty()->getId();

        foreach (['/api/partner/properties/'.$pid, '/api/partner/room-types/'.$type->getId().'/calendar', '/api/partner/bookings/'.$booking['id']] as $uri) {
            $this->api('GET', $uri, null, 'rival');
            self::assertSame(404, $this->httpStatus(), $uri);
        }
        $this->api('PUT', '/api/partner/room-types/'.$type->getId().'/calendar', ['from' => '2027-02-10', 'to' => '2027-02-11', 'closed' => true], 'rival');
        self::assertSame(404, $this->httpStatus());
        self::assertSame([], $this->api('GET', '/api/partner/properties', null, 'rival')['items']);
        self::assertSame(0, $this->api('GET', '/api/partner/bookings', null, 'rival')['total']);

        self::assertSame(1, $this->api('GET', '/api/partner/bookings', null, 'partner')['total']);
        self::assertSame(1, $this->api('GET', '/api/partner/bookings', null, 'admin')['total']);
    }

    public function testArrivalDepartureAndNoShow(): void
    {
        $type = $this->property();
        $booking = $this->bookStay($type, '2027-02-03', '2027-02-05');
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $uri = '/api/partner/bookings/'.$booking['id'];
        $transition = fn (string $name, int $version) => $this->api('POST', $uri.'/transitions', ['transition' => $name, 'expectedVersion' => $version], 'partner');

        $shown = $this->api('GET', $uri, null, 'partner');
        self::assertSame(['cancel', 'check_in', 'no_show'], $shown['allowedTransitions']);
        $transition('check_in', $shown['version']);
        self::assertSame(409, $this->httpStatus(), 'Not before the arrival date');

        $this->travel('2027-02-03 15:00:00');
        $transition('check_in', $shown['version'] + 5);
        self::assertSame(409, $this->httpStatus(), 'Stale version');
        $in = $transition('check_in', $shown['version']);
        self::assertSame('checked_in', $in['status']);
        self::assertSame(['check_out'], $in['allowedTransitions']);
        $out = $transition('check_out', $in['version']);
        self::assertSame('completed', $out['status']);
        self::assertSame(['from' => 'checked_in', 'to' => 'completed'], array_intersect_key($this->lastEvent('booking.status_changed'), ['from' => 1, 'to' => 1]));
    }

    public function testAPartnerCancellationRequiresAReasonAndRefundsInFull(): void
    {
        $booking = $this->bookStay($this->property());
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $this->travel('2027-02-09 20:00:00'); // inside the traveller's no-refund window
        $uri = '/api/partner/bookings/'.$booking['id'].'/transitions';
        $this->api('POST', $uri, ['transition' => 'cancel', 'expectedVersion' => 2], 'partner');
        self::assertSame(422, $this->httpStatus());
        $cancelled = $this->api('POST', $uri, ['transition' => 'cancel', 'expectedVersion' => 2, 'reason' => 'Dégât des eaux'], 'partner');
        self::assertSame('cancelled', $cancelled['status']);
        self::assertSame(170000, $cancelled['refundAmount']);
    }

    public function testDashboard(): void
    {
        $type = $this->property(units: 2);
        $today = $this->bookStay($type, '2027-02-01', '2027-02-03');
        $this->paymentSucceeded($today['id'], $today['total']);
        $this->bookStay($type, '2027-02-10', '2027-02-11', 'bob'); // unpaid hold

        $dash = $this->api('GET', '/api/partner/dashboard', null, 'partner');
        self::assertSame('2027-02-01', $dash['today']);
        self::assertSame([$today['reference']], array_column($dash['arrivals'], 'reference'));
        self::assertSame(170000 - 0, $dash['revenueThisMonth'] - 0);
        self::assertSame(['confirmed' => 1, 'held' => 1], $dash['bookingsLast30DaysByStatus']);
        self::assertEqualsWithDelta(3 / 60, $dash['occupancyNext30Days'], 0.001);
        self::assertSame(0, $this->api('GET', '/api/partner/dashboard', null, 'rival')['revenueThisMonth']);
    }

    public function testExcursionsAndDeparturesInBulk(): void
    {
        $excursion = $this->api('POST', '/api/partner/excursions', [
            'title' => ['fr' => 'Cascades d\'Ouzoud'], 'description' => ['fr' => 'Journée aux plus hautes cascades du pays.'],
            'city' => 'Marrakech', 'meetingPoint' => 'Bab Doukkala', 'durationHours' => 10, 'includes' => ['transport', 'guide'],
            'priceAdult' => 40000, 'priceChild' => 20000,
        ], 'partner');
        self::assertSame(201, $this->httpStatus());
        $created = $this->api('POST', '/api/partner/excursions/'.$excursion['id'].'/departures', [
            'from' => '2027-02-01', 'to' => '2027-02-14', 'weekdays' => [1, 3], 'time' => '08:00', 'capacity' => 15,
        ], 'partner');
        self::assertSame(['created' => 3], $created, 'Mondays and Wednesdays, today 08:00 already past');
        self::assertSame(['created' => 0], $this->api('POST', '/api/partner/excursions/'.$excursion['id'].'/departures', ['from' => '2027-02-01', 'to' => '2027-02-14', 'weekdays' => [1, 3], 'time' => '08:00'], 'partner'));
        $departures = $this->api('GET', '/api/partner/excursions/'.$excursion['id'].'/departures', null, 'partner')['items'];
        self::assertCount(3, $departures);
        self::assertSame(15, $departures[0]['capacity']);
    }
}
