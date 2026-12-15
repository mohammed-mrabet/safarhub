<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Domain\PublicationStatus;
use App\Entity\Property;

final class CatalogTest extends ApiTestCase
{
    public function testSearchWithDatesReturnsTheCheapestAvailableStayPerProperty(): void
    {
        $this->property(price: 90000, city: 'Marrakech');
        $this->property(price: 60000, city: 'Marrakech');
        $this->property(price: 50000, city: 'Fès');

        $result = $this->api('GET', '/api/public/properties?city=Marrakech&checkIn=2027-02-10&checkOut=2027-02-13&guests=2', null, null);
        self::assertSame(200, $this->httpStatus());
        self::assertSame(2, $result['total']);
        self::assertSame([180000, 270000], array_column($result['items'], 'totalPrice'), 'Cheapest first, 3 nights');
        self::assertSame(60000, $result['items'][0]['fromPrice']);
        self::assertSame('max-age=30, public', $this->client->getResponse()->headers->get('Cache-Control'));
    }

    public function testRoomsTooSmallOrClosedAreNotOffered(): void
    {
        $type = $this->property(maxGuests: 2);
        $search = fn (int $guests) => $this->api('GET', "/api/public/properties?checkIn=2027-02-10&checkOut=2027-02-12&guests=$guests", null, null)['total'];
        self::assertSame(1, $search(2));
        self::assertSame(0, $search(3));

        $this->api('PUT', '/api/partner/room-types/'.$type->getId().'/calendar', ['from' => '2027-02-11', 'to' => '2027-02-12', 'closed' => true], 'partner');
        self::assertSame(200, $this->httpStatus());
        self::assertSame(0, $search(2), 'One closed night is enough to hide the stay');
    }

    public function testDraftPropertiesAreInvisible(): void
    {
        $type = $this->property();
        $type->getProperty()->setStatus(PublicationStatus::Draft, new \DateTimeImmutable(self::NOW));
        $this->em->flush();

        self::assertSame(0, $this->api('GET', '/api/public/properties', null, null)['total']);
        $this->api('GET', '/api/public/properties/'.$type->getProperty()->getSlug(), null, null);
        self::assertSame(404, $this->httpStatus());
    }

    public function testPropertyPageShowsEachRoomWithItsPriceForTheDatesInTheRequestedLanguage(): void
    {
        $type = $this->property(price: 80000);
        $page = $this->api('GET', '/api/public/properties/'.$type->getProperty()->getSlug().'?checkIn=2027-02-10&checkOut=2027-02-12&locale=en', null, null);
        self::assertSame('Double Room', $page['roomTypes'][0]['name']);
        self::assertSame('Vue patio', $page['roomTypes'][0]['description'], 'Falls back to French');
        self::assertSame(160000, $page['roomTypes'][0]['totalPrice']);
        self::assertSame(2, $page['roomTypes'][0]['available']);
        self::assertSame(2500, $page['touristTaxPerAdultNight']);
        self::assertArrayNotHasKey('orgId', $page);

        $arabic = $this->api('GET', '/api/public/properties/'.$type->getProperty()->getSlug(), null, null);
        self::assertNull($arabic['roomTypes'][0]['totalPrice'], 'Without dates, no total');
    }

    public function testDatesAreChecked(): void
    {
        foreach (['checkIn=2027-02-10', 'checkIn=2027-02-12&checkOut=2027-02-10', 'checkIn=2027-01-10&checkOut=2027-01-12', 'checkIn=10/02/2027&checkOut=2027-02-12', 'checkIn=2027-02-01&checkOut=2027-04-01'] as $query) {
            $this->api('GET', '/api/public/properties?'.$query, null, null);
            self::assertSame(400, $this->httpStatus(), $query);
        }
        $this->api('GET', '/api/public/properties?type=castle', null, null);
        self::assertSame(400, $this->httpStatus());
    }

    public function testDestinationsAndExcursions(): void
    {
        $this->property(city: 'Marrakech');
        $departure = $this->departure('2027-02-10 08:00:00');
        $this->departure('2027-02-01 11:00:00'); // starts in an hour: closed for booking

        $destinations = $this->api('GET', '/api/public/destinations', null, null)['items'];
        self::assertSame([['city' => 'Marrakech', 'properties' => 1, 'excursions' => 2]], $destinations);

        $slug = $departure->getExcursion()->getSlug();
        $page = $this->api('GET', '/api/public/excursions/'.$slug, null, null);
        self::assertSame('Vallée de l\'Ourika', $page['title']);
        self::assertCount(1, $page['departures']);
        self::assertSame(4, $page['departures'][0]['seatsLeft']);
    }

    public function testSlugsCarryNoAccentsOrSpaces(): void
    {
        $p = new Property('o', 'Kasbah Dunes d\'Or', \App\Domain\PropertyType::Kasbah, 'Fès', 'x', [], null, [], \App\Domain\CancellationPolicy::Flexible, 0, '14:00', '12:00', new \DateTimeImmutable());
        self::assertMatchesRegularExpression('/^kasbah-dunes-d-or-fes-[0-9a-z]{6}$/', $p->getSlug());
    }
}
