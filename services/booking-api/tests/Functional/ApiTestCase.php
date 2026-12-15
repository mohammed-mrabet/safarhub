<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Domain\CancellationPolicy;
use App\Domain\PropertyType;
use App\Domain\PublicationStatus;
use App\Entity\Departure;
use App\Entity\Excursion;
use App\Entity\OutboxMessage;
use App\Entity\Property;
use App\Entity\RoomType;
use App\Inventory\InventoryService;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Tools\SchemaTool;
use Firebase\JWT\JWT;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

abstract class ApiTestCase extends WebTestCase
{
    use ClockSensitiveTrait;

    /** A Monday, 11:00 in Morocco. */
    public const NOW = '2027-02-01 10:00:00';
    public const ORG = 'org-riad';

    protected KernelBrowser $client;
    protected EntityManagerInterface $em;

    protected function setUp(): void
    {
        static::mockTime(new \DateTimeImmutable(self::NOW));
        $this->client = static::createClient();
        $this->client->disableReboot();
        $this->em = static::getContainer()->get(EntityManagerInterface::class);
        $tool = new SchemaTool($this->em);
        $meta = $this->em->getMetadataFactory()->getAllMetadata();
        $tool->dropSchema($meta);
        $tool->createSchema($meta);
        static::getContainer()->get('cache.rate_limiter')->clear();
    }

    /**
     * @param list<string>         $roles
     * @param array<string, mixed> $override
     */
    protected static function token(string $sub, array $roles, ?string $org = null, array $override = []): string
    {
        $now = time();
        $claims = $override + [
            'sub' => $sub,
            'email' => $sub.'@safarhub.test',
            'name' => ucfirst($sub),
            'roles' => $roles,
            'iss' => 'safarhub-gateway',
            'aud' => 'safarhub',
            'iat' => $now,
            'exp' => $now + 900,
        ];
        if (null !== $org) {
            $claims['org'] = $org;
        }

        return JWT::encode($claims, (string) file_get_contents(__DIR__.'/../../var/test-keys/private.pem'), 'RS256');
    }

    /**
     * Calls the API as someone: "alice"/"bob" (travellers), "partner" (ORG), "rival" (another
     * partner organisation), "admin", "payments" (service account), or null (anonymous).
     *
     * @return array<string, mixed>|null
     */
    protected function api(string $method, string $uri, ?array $body = null, ?string $as = 'alice'): ?array
    {
        $headers = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'];
        if (null !== $as) {
            $headers['HTTP_AUTHORIZATION'] = 'Bearer '.match ($as) {
                'partner' => self::token('partner-1', ['PARTNER'], self::ORG),
                'rival' => self::token('partner-2', ['PARTNER'], 'org-rival'),
                'admin' => self::token('admin-1', ['ADMIN']),
                'payments' => self::token('svc:payments', ['SERVICE_PAYMENTS']),
                default => self::token($as, ['CUSTOMER']),
            };
        }
        $this->client->request($method, $uri, [], [], $headers, null === $body ? null : json_encode($body, \JSON_THROW_ON_ERROR));
        $content = $this->client->getResponse()->getContent();

        return '' === $content || false === $content ? null : json_decode($content, true);
    }

    protected function httpStatus(): int
    {
        return $this->client->getResponse()->getStatusCode();
    }

    /** A published riad with one room type ($units rooms at $price centimes), inventory for 90 days. */
    protected function property(int $units = 2, int $price = 80000, CancellationPolicy $policy = CancellationPolicy::Flexible, string $city = 'Marrakech', int $maxGuests = 2, string $org = self::ORG): RoomType
    {
        $now = new \DateTimeImmutable(self::NOW);
        $property = new Property($org, 'Riad Test '.$city, PropertyType::Riad, $city, 'Derb 1', ['fr' => 'Un riad de test, calme et lumineux.'], null, ['wifi'], $policy, 2500, '14:00', '12:00', $now);
        $property->setStatus(PublicationStatus::Published, $now);
        $type = new RoomType($property, ['fr' => 'Chambre Double', 'en' => 'Double Room'], ['fr' => 'Vue patio'], $maxGuests, $units, $price);
        $property->getRoomTypes()->add($type);
        $this->em->persist($property);
        $this->em->persist($type);
        $this->em->flush();
        static::getContainer()->get(InventoryService::class)->ensureNights($type, new \DateTimeImmutable('2027-02-01'), new \DateTimeImmutable('2027-05-01'));

        return $type;
    }

    protected function departure(string $startsAt = '2027-02-10 08:00:00', int $capacity = 4, CancellationPolicy $policy = CancellationPolicy::Flexible, string $org = self::ORG): Departure
    {
        $excursion = new Excursion($org, ['fr' => 'Vallée de l\'Ourika'], ['fr' => 'Une belle journée dans l\'Atlas.'], 'Marrakech', 'Place', 8, ['guide'], 40000, 20000, $policy);
        $excursion->setStatus(PublicationStatus::Published);
        $departure = new Departure($excursion, new \DateTimeImmutable($startsAt), $capacity);
        $this->em->persist($excursion);
        $this->em->persist($departure);
        $this->em->flush();

        return $departure;
    }

    /** @return array<string, mixed> */
    protected function bookStay(RoomType $type, string $checkIn = '2027-02-10', string $checkOut = '2027-02-12', string $as = 'alice', int $units = 1, int $adults = 2): array
    {
        return (array) $this->api('POST', '/api/bookings/stays', [
            'roomTypeId' => $type->getId()->toRfc4122(),
            'checkIn' => $checkIn,
            'checkOut' => $checkOut,
            'units' => $units,
            'adults' => $adults,
            'guestName' => 'Alice Traveller',
            'guestEmail' => 'alice@example.com',
            'locale' => 'en',
        ], $as);
    }

    /** Simulates the payments service's event arriving through RabbitMQ. */
    protected function paymentSucceeded(string $bookingId, int $amount, string $paymentId = 'pay_1'): void
    {
        static::getContainer()->get(\App\Messaging\PaymentEventHandler::class)->handle([
            'eventId' => 'evt-'.$paymentId,
            'type' => 'payment.succeeded',
            'payload' => ['bookingId' => $bookingId, 'paymentId' => $paymentId, 'amount' => $amount],
        ]);
        $this->em->clear();
    }

    protected function sold(RoomType $type, string $night): int
    {
        return (int) $this->em->getConnection()->fetchOne(
            'SELECT sold FROM room_night WHERE room_type_id = ? AND night = ?',
            [$type->getId(), $night],
            ['uuid', 'string'],
        );
    }

    /** @return list<string> event types in order */
    protected function events(): array
    {
        $this->em->clear();

        return array_map(
            static fn (OutboxMessage $m) => $m->getType(),
            $this->em->getRepository(OutboxMessage::class)->findBy([], ['occurredAt' => 'ASC', 'id' => 'ASC']),
        );
    }

    /** @return array<string, mixed> payload of the last event of this type */
    protected function lastEvent(string $type): array
    {
        $this->em->clear();
        $messages = $this->em->getRepository(OutboxMessage::class)->findBy(['type' => $type], ['id' => 'DESC'], 1);
        self::assertNotEmpty($messages, "No $type event");

        return $messages[0]->getPayload();
    }

    protected function travel(string $to): void
    {
        static::mockTime(new \DateTimeImmutable($to));
    }
}
