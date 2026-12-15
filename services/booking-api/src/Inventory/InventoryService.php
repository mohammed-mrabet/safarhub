<?php

declare(strict_types=1);

namespace App\Inventory;

use App\Entity\Departure;
use App\Entity\RoomNight;
use App\Entity\RoomType;
use Doctrine\DBAL\ParameterType;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;

/**
 * The only place where `sold` counters change.
 *
 * Every reservation is ONE conditional UPDATE: "add N to sold where at least N
 * units are still free". The database applies it atomically and, under
 * concurrency, the second transaction waits for the first one's row locks and
 * re-checks the condition. If fewer rows than expected were updated, a night
 * was not available: the caller's transaction is rolled back, so nothing is
 * half-reserved. No "read, check in PHP, then write" race is possible.
 *
 * Callers must run these methods inside a transaction.
 */
final class InventoryService
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly LoggerInterface $logger,
    ) {
    }

    /**
     * Reserves $units rooms for every night in [$from, $to).
     *
     * @return array<string, int> night (Y-m-d) => price per unit, in centimes
     *
     * @throws Unavailable
     */
    public function holdRooms(RoomType $type, \DateTimeImmutable $from, \DateTimeImmutable $to, int $units): array
    {
        $nights = (int) $from->diff($to)->days;
        $updated = $this->em->getConnection()->executeStatement(
            'UPDATE room_night SET sold = sold + :units
              WHERE room_type_id = :type AND night >= :from AND night < :to
                AND closed = :closed AND allotment - sold >= :units',
            ['units' => $units, 'type' => $type->getId(), 'from' => $from, 'to' => $to, 'closed' => false],
            ['units' => ParameterType::INTEGER, 'type' => 'uuid', 'from' => Types::DATE_IMMUTABLE, 'to' => Types::DATE_IMMUTABLE, 'closed' => ParameterType::BOOLEAN],
        );
        if ($updated !== $nights) {
            throw new Unavailable(\sprintf('Only %d of %d nights available', $updated, $nights));
        }

        // Read the prices of the rows we now hold locked: they cannot change under us.
        $rows = $this->em->createQuery(
            'SELECT n.night, n.price FROM App\Entity\RoomNight n
              WHERE n.roomType = :type AND n.night >= :from AND n.night < :to ORDER BY n.night ASC'
        )->setParameters(\App\Doctrine\Params::of(['type' => $type, 'from' => $from, 'to' => $to], ['from', 'to']))->getArrayResult();

        $prices = [];
        foreach ($rows as $row) {
            $prices[$row['night']->format('Y-m-d')] = (int) $row['price'];
        }

        return $prices;
    }

    public function releaseRooms(RoomType $type, \DateTimeImmutable $from, \DateTimeImmutable $to, int $units): void
    {
        $nights = (int) $from->diff($to)->days;
        $updated = $this->em->getConnection()->executeStatement(
            'UPDATE room_night SET sold = sold - :units
              WHERE room_type_id = :type AND night >= :from AND night < :to AND sold >= :units',
            ['units' => $units, 'type' => $type->getId(), 'from' => $from, 'to' => $to],
            ['units' => ParameterType::INTEGER, 'type' => 'uuid', 'from' => Types::DATE_IMMUTABLE, 'to' => Types::DATE_IMMUTABLE],
        );
        if ($updated !== $nights) {
            // Never block a cancellation for this, but make it visible.
            $this->logger->error('Inventory release mismatch', ['roomType' => $type->getId()->toRfc4122(), 'expected' => $nights, 'updated' => $updated]);
        }
    }

    /** @throws Unavailable */
    public function holdSeats(Departure $departure, int $seats, \DateTimeImmutable $bookableUntil): void
    {
        $updated = $this->em->getConnection()->executeStatement(
            'UPDATE departure SET sold = sold + :seats
              WHERE id = :id AND status = :open AND starts_at > :until AND capacity - sold >= :seats',
            ['seats' => $seats, 'id' => $departure->getId(), 'open' => Departure::OPEN, 'until' => $bookableUntil],
            ['seats' => ParameterType::INTEGER, 'id' => 'uuid', 'until' => Types::DATETIME_IMMUTABLE],
        );
        if (1 !== $updated) {
            throw new Unavailable('Not enough seats left on this departure');
        }
    }

    public function releaseSeats(Departure $departure, int $seats): void
    {
        $updated = $this->em->getConnection()->executeStatement(
            'UPDATE departure SET sold = sold - :seats WHERE id = :id AND sold >= :seats',
            ['seats' => $seats, 'id' => $departure->getId()],
            ['seats' => ParameterType::INTEGER, 'id' => 'uuid'],
        );
        if (1 !== $updated) {
            $this->logger->error('Seat release mismatch', ['departure' => $departure->getId()->toRfc4122()]);
        }
    }

    /**
     * Makes sure every night of [$from, $to) has an inventory row, created with
     * the room type's defaults (all units for sale at the base price).
     */
    public function ensureNights(RoomType $type, \DateTimeImmutable $from, \DateTimeImmutable $to): int
    {
        $existing = $this->em->createQuery(
            'SELECT n.night FROM App\Entity\RoomNight n WHERE n.roomType = :type AND n.night >= :from AND n.night < :to'
        )->setParameters(\App\Doctrine\Params::of(['type' => $type, 'from' => $from, 'to' => $to], ['from', 'to']))->getArrayResult();
        $have = array_flip(array_map(static fn (array $r) => $r['night']->format('Y-m-d'), $existing));

        $created = 0;
        for ($d = $from; $d < $to; $d = $d->modify('+1 day')) {
            if (!isset($have[$d->format('Y-m-d')])) {
                $this->em->persist(new RoomNight($type, $d, $type->getTotalUnits(), $type->getBasePrice()));
                ++$created;
            }
        }
        $this->em->flush();

        return $created;
    }

    /**
     * Partner calendar update for the nights of [$from, $to) whose weekday is in
     * $weekdays (1 = Monday … 7 = Sunday). Null fields are left unchanged.
     * The allotment can never go below what is already sold.
     *
     * @param list<int> $weekdays
     *
     * @return array{updated: int, conflicts: list<string>} conflicts: nights whose allotment could not be lowered
     */
    public function updateCalendar(RoomType $type, \DateTimeImmutable $from, \DateTimeImmutable $to, array $weekdays, ?int $price, ?int $allotment, ?bool $closed): array
    {
        $this->ensureNights($type, $from, $to);
        $nights = $this->em->createQuery(
            'SELECT n FROM App\Entity\RoomNight n WHERE n.roomType = :type AND n.night >= :from AND n.night < :to ORDER BY n.night ASC'
        )->setParameters(\App\Doctrine\Params::of(['type' => $type, 'from' => $from, 'to' => $to], ['from', 'to']))->getResult();

        $conn = $this->em->getConnection();
        $updated = 0;
        $conflicts = [];
        /** @var RoomNight $n */
        foreach ($nights as $n) {
            if (!\in_array((int) $n->getNight()->format('N'), $weekdays, true)) {
                continue;
            }
            $sets = [];
            $params = ['type' => $type->getId(), 'night' => $n->getNight()];
            $types = ['type' => 'uuid', 'night' => Types::DATE_IMMUTABLE];
            if (null !== $price) {
                $sets[] = 'price = :price';
                [$params['price'], $types['price']] = [$price, ParameterType::INTEGER];
            }
            if (null !== $closed) {
                $sets[] = 'closed = :closed';
                [$params['closed'], $types['closed']] = [$closed, ParameterType::BOOLEAN];
            }
            $guard = '';
            if (null !== $allotment) {
                $sets[] = 'allotment = :allotment';
                $guard = ' AND sold <= :allotment';
                [$params['allotment'], $types['allotment']] = [$allotment, ParameterType::INTEGER];
            }
            if ([] === $sets) {
                break;
            }
            $count = $conn->executeStatement(
                'UPDATE room_night SET '.implode(', ', $sets).' WHERE room_type_id = :type AND night = :night'.$guard,
                $params,
                $types,
            );
            if (0 === $count) {
                $conflicts[] = $n->getNight()->format('Y-m-d');
            } else {
                ++$updated;
            }
        }
        // The SQL updates bypassed these managed objects: forget them so the next read is fresh.
        foreach ($nights as $n) {
            $this->em->detach($n);
        }

        return ['updated' => $updated, 'conflicts' => $conflicts];
    }
}
