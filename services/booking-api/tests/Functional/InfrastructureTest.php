<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Command\DemoSeedCommand;
use App\Outbox\OutboxRelay;
use App\Outbox\Publisher;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\Console\Tester\CommandTester;

final class InMemoryPublisher implements Publisher
{
    /** @var list<array{key: string, body: array<string, mixed>, id: string}> */
    public array $sent = [];
    public int $failAfter = \PHP_INT_MAX;

    public function publish(string $routingKey, string $body, string $messageId): void
    {
        if (\count($this->sent) >= $this->failAfter) {
            throw new \RuntimeException('broker down');
        }
        $this->sent[] = ['key' => $routingKey, 'body' => json_decode($body, true), 'id' => $messageId];
    }
}

final class InfrastructureTest extends ApiTestCase
{
    public function testEventsArePublishedOnceInOrderWithTheDocumentedEnvelope(): void
    {
        $publisher = new InMemoryPublisher();
        static::getContainer()->set(Publisher::class, $publisher);
        $booking = $this->bookStay($this->property());
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel');

        $publisher->failAfter = 1;
        $relay = static::getContainer()->get(OutboxRelay::class);
        self::assertSame(['published' => 1, 'failed' => 1], $relay->relayBatch());
        $publisher->failAfter = \PHP_INT_MAX;
        self::assertSame(['published' => 1, 'failed' => 0], $relay->relayBatch());
        self::assertSame(['published' => 0, 'failed' => 0], $relay->relayBatch(), 'Nothing is published twice');

        self::assertSame(['booking.confirmed', 'booking.cancelled'], array_column($publisher->sent, 'key'));
        $first = $publisher->sent[0];
        self::assertSame($first['id'], $first['body']['eventId']);
        self::assertSame(1, $first['body']['version']);
        // Exactly the fields the other services rely on (docs/EVENTS.md).
        self::assertSame(
            ['bookingId', 'reference', 'kind', 'status', 'orgId', 'customerId', 'guestName', 'guestEmail', 'locale', 'title', 'city', 'checkIn', 'checkOut', 'startsAt', 'adults', 'children', 'total', 'currency', 'paymentId'],
            array_keys($first['body']['payload']),
        );
    }

    public function testBusinessMetricsAreExposedForPrometheus(): void
    {
        $this->bookStay($this->property());
        $this->client->request('GET', '/metrics');
        $body = (string) $this->client->getResponse()->getContent();
        self::assertSame(200, $this->httpStatus());
        self::assertStringContainsString('safarhub_bookings{status="held"} 1', $body);
        self::assertStringContainsString('safarhub_holds_active 1', $body);
        self::assertStringContainsString('safarhub_properties_published 1', $body);
        self::assertMatchesRegularExpression('/safarhub_outbox_lag_seconds \d+/', $body);
    }

    public function testTheDemoCatalogueLoadsAndIsSearchable(): void
    {
        $tester = new CommandTester((new Application(static::$kernel))->find('app:demo:seed'));
        self::assertSame(0, $tester->execute([]));
        self::assertStringContainsString('fictitious', $tester->getDisplay());
        self::assertSame(0, $tester->execute([]), 'Idempotent: refuses to seed twice');

        $destinations = array_column($this->api('GET', '/api/public/destinations', null, null)['items'], 'city');
        self::assertContains('Merzouga', $destinations);
        $search = $this->api('GET', '/api/public/properties?city=Marrakech&checkIn=2027-02-20&checkOut=2027-02-22&guests=2&locale=ar', null, null);
        self::assertSame(2, $search['total']);
        $dash = $this->api('GET', '/api/partner/dashboard', null, 'admin');
        self::assertNotEmpty($dash['arrivals']);
        self::assertGreaterThan(0, $dash['revenueThisMonth']);
        self::assertSame(DemoSeedCommand::ORG_RIADS, 'org-demo-riads');
    }
}
