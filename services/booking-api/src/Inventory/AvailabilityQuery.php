<?php

declare(strict_types=1);

namespace App\Inventory;

use App\Domain\PublicationStatus;
use App\Entity\Property;
use App\Entity\RoomType;
use Doctrine\ORM\EntityManagerInterface;

/**
 * Read side of the inventory: which room types can host the traveller for
 * every night of the requested dates, and at what total price. One grouped
 * query, whatever the number of properties.
 */
final class AvailabilityQuery
{
    public function __construct(private readonly EntityManagerInterface $em)
    {
    }

    /**
     * @param array{city?: ?string, type?: ?string, property?: ?Property, guests?: int} $filters
     *
     * @return list<array{roomType: RoomType, free: int, total: int}>
     */
    public function find(\DateTimeImmutable $from, \DateTimeImmutable $to, array $filters = []): array
    {
        $nights = (int) $from->diff($to)->days;
        $qb = $this->em->createQueryBuilder()
            ->select('rt', 'p', 'MIN(n.allotment - n.sold) AS free', 'SUM(n.price) AS total')
            ->from('App\Entity\RoomType', 'rt')
            ->join('rt.property', 'p')
            ->join('App\Entity\RoomNight', 'n', 'WITH', 'n.roomType = rt')
            ->where('p.status = :published AND rt.active = true')
            ->andWhere('n.night >= :from AND n.night < :to AND n.closed = false')
            ->groupBy('rt.id')->addGroupBy('p.id')
            ->having('COUNT(n.id) = :nights AND MIN(n.allotment - n.sold) > 0')
            ->setParameter('published', PublicationStatus::Published->value)
            ->setParameter('from', $from, \Doctrine\DBAL\Types\Types::DATE_IMMUTABLE)
            ->setParameter('to', $to, \Doctrine\DBAL\Types\Types::DATE_IMMUTABLE)
            ->setParameter('nights', $nights);
        if (!empty($filters['city'])) {
            $qb->andWhere('LOWER(p.city) = :city')->setParameter('city', mb_strtolower($filters['city']));
        }
        if (!empty($filters['type'])) {
            $qb->andWhere('p.type = :type')->setParameter('type', $filters['type']);
        }
        if (!empty($filters['property'])) {
            $qb->andWhere('p = :property')->setParameter('property', $filters['property']->getId(), 'uuid');
        }
        if (!empty($filters['guests'])) {
            $qb->andWhere('rt.maxGuests >= :guests')->setParameter('guests', $filters['guests']);
        }

        $results = [];
        foreach ($qb->getQuery()->getResult() as $row) {
            if ($row[0] instanceof RoomType) {
                $results[] = ['roomType' => $row[0], 'free' => (int) $row['free'], 'total' => (int) $row['total']];
            }
        }

        return $results;
    }
}
