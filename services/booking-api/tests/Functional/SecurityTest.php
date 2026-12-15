<?php

declare(strict_types=1);

namespace App\Tests\Functional;

final class SecurityTest extends ApiTestCase
{
    public function testEveryPrivateRouteNeedsAValidToken(): void
    {
        $this->api('GET', '/api/bookings', null, null);
        self::assertSame(401, $this->httpStatus());
        $this->api('GET', '/api/partner/dashboard', null, null);
        self::assertSame(401, $this->httpStatus());

        foreach ([['aud' => 'other-app'], ['iss' => 'evil'], ['exp' => time() - 60]] as $override) {
            $this->client->request('GET', '/api/bookings', [], [], ['HTTP_AUTHORIZATION' => 'Bearer '.self::token('alice', ['CUSTOMER'], null, $override)]);
            self::assertSame(401, $this->httpStatus(), json_encode($override));
        }
    }

    public function testRolesAreEnforced(): void
    {
        $this->api('GET', '/api/partner/properties', null, 'alice');
        self::assertSame(403, $this->httpStatus(), 'A traveller is not a partner');
        $this->api('GET', '/api/bookings', null, 'partner');
        self::assertSame(403, $this->httpStatus(), 'The booking API is for travellers');
        $this->api('GET', '/api/internal/bookings/00000000-0000-0000-0000-000000000000', null, 'admin');
        self::assertSame(403, $this->httpStatus(), 'Internal routes are for the payments service only');

        $this->client->request('GET', '/api/partner/properties', [], [], ['HTTP_AUTHORIZATION' => 'Bearer '.self::token('p', ['PARTNER'])]);
        self::assertSame(200, $this->httpStatus());
        self::assertSame([], json_decode((string) $this->client->getResponse()->getContent(), true)['items'], 'A partner without organisation sees nothing');
    }

    public function testThePaymentsServiceReadsTheAmountToChargeFromTheServer(): void
    {
        $booking = $this->bookStay($this->property());
        $seen = $this->api('GET', '/api/internal/bookings/'.$booking['id'], null, 'payments');
        self::assertSame(200, $this->httpStatus());
        self::assertSame(['id', 'reference', 'status', 'customerId', 'total', 'currency', 'holdExpiresAt', 'title', 'locale'], array_keys($seen));
        self::assertSame(170000, $seen['total']);
        self::assertSame('alice', $seen['customerId']);
    }

    public function testBookingHoldsAreRateLimitedPerAccount(): void
    {
        $type = $this->property(units: 50);
        $statuses = [];
        for ($i = 0; $i < 11; ++$i) {
            $b = $this->bookStay($type, '2027-03-01', '2027-03-02');
            $statuses[] = $this->httpStatus();
            if (isset($b['id'])) {
                $this->api('POST', '/api/bookings/'.$b['id'].'/cancel');
            }
        }
        self::assertSame(array_fill(0, 10, 201), \array_slice($statuses, 0, 10));
        self::assertSame(429, $statuses[10]);
        self::assertNotNull($this->client->getResponse()->headers->get('Retry-After'));
    }

    public function testErrorsAreProblemDetailsWithoutInternals(): void
    {
        $body = $this->api('GET', '/api/bookings/not-a-uuid');
        self::assertSame(404, $this->httpStatus());
        self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
        self::assertSame(['type', 'title', 'status', 'detail'], array_slice(array_keys($body), 0, 4));
        self::assertSame('nosniff', $this->client->getResponse()->headers->get('X-Content-Type-Options'));
    }
}
