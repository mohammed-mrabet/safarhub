<?php

declare(strict_types=1);

namespace App\Repository;

use App\Domain\BookingStatus;
use App\Entity\Booking;
use App\Security\ApiUser;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/** @extends ServiceEntityRepository<Booking> */
class BookingRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Booking::class);
    }

    public function countActiveHolds(string $customerId, \DateTimeImmutable $now): int
    {
        return (int) $this->createQueryBuilder('b')->select('COUNT(b.id)')
            ->where('b.customerId = :c AND b.status = :held AND b.holdExpiresAt > :now')
            ->setParameters(\App\Doctrine\Params::of(['c' => $customerId, 'held' => BookingStatus::HELD, 'now' => $now]))
            ->getQuery()->getSingleScalarResult();
    }

    /** @return list<string> */
    public function expiredHoldIds(\DateTimeImmutable $now, int $limit): array
    {
        $rows = $this->createQueryBuilder('b')->select('b.id')
            ->where('b.status = :held AND b.holdExpiresAt <= :now')
            ->setParameters(\App\Doctrine\Params::of(['held' => BookingStatus::HELD, 'now' => $now]))
            ->orderBy('b.holdExpiresAt', 'ASC')->setMaxResults($limit)
            ->getQuery()->getResult();

        $ids = [];
        foreach ($rows as $row) {
            $ids[] = $row['id'] instanceof \Symfony\Component\Uid\Uuid ? $row['id']->toRfc4122() : (string) $row['id'];
        }

        return $ids;
    }

    /** @return list<Booking> */
    public function forCustomer(string $customerId): array
    {
        return $this->createQueryBuilder('b')
            ->leftJoin('b.property', 'p')->addSelect('p')
            ->leftJoin('b.roomType', 'rt')->addSelect('rt')
            ->leftJoin('b.departure', 'd')->addSelect('d')
            ->leftJoin('d.excursion', 'e')->addSelect('e')
            ->where('b.customerId = :c')->setParameter('c', $customerId)
            ->orderBy('b.createdAt', 'DESC')->setMaxResults(100)
            ->getQuery()->getResult();
    }

    /**
     * Partner list, scoped to the caller's organisation (admins see all).
     *
     * @param array{status?: ?string, from?: ?\DateTimeImmutable, to?: ?\DateTimeImmutable, propertyId?: ?string, q?: ?string} $filters
     *
     * @return array{items: list<Booking>, total: int}
     */
    public function searchForPartner(ApiUser $user, array $filters, int $page, int $size): array
    {
        $qb = $this->createQueryBuilder('b')
            ->leftJoin('b.property', 'p')->addSelect('p')
            ->leftJoin('b.roomType', 'rt')->addSelect('rt')
            ->leftJoin('b.departure', 'd')->addSelect('d')
            ->leftJoin('d.excursion', 'e')->addSelect('e')
            // Abandoned payment attempts are noise for a hotel.
            ->where('b.status <> :expired')->setParameter('expired', BookingStatus::EXPIRED);
        if (!$user->isAdmin()) {
            $qb->andWhere('b.orgId = :org')->setParameter('org', (string) $user->getOrg());
        }
        if (!empty($filters['status'])) {
            $qb->andWhere('b.status = :status')->setParameter('status', $filters['status']);
        }
        if (!empty($filters['from'])) {
            $qb->andWhere('b.startsAt >= :from')->setParameter('from', $filters['from']);
        }
        if (!empty($filters['to'])) {
            $qb->andWhere('b.startsAt < :to')->setParameter('to', $filters['to']);
        }
        if (!empty($filters['propertyId']) && \Symfony\Component\Uid\Uuid::isValid($filters['propertyId'])) {
            $qb->andWhere('p.id = :pid')->setParameter('pid', $filters['propertyId'], 'uuid');
        }
        if (!empty($filters['q'])) {
            $qb->andWhere('LOWER(b.guestName) LIKE :q OR LOWER(b.reference) LIKE :q')
                ->setParameter('q', '%'.mb_strtolower(addcslashes($filters['q'], '%_')).'%');
        }
        $total = (int) (clone $qb)->select('COUNT(b.id)')->resetDQLPart('orderBy')->getQuery()->getSingleScalarResult();
        /** @var list<Booking> $items */
        $items = $qb->orderBy('b.startsAt', 'ASC')
            ->setFirstResult(($page - 1) * $size)->setMaxResults($size)
            ->getQuery()->getResult();

        return ['items' => $items, 'total' => $total];
    }
}
