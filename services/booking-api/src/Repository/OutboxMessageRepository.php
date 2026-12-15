<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\OutboxMessage;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<OutboxMessage>
 */
class OutboxMessageRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, OutboxMessage::class);
    }

    /**
     * Oldest unpublished messages. On PostgreSQL the rows are locked with
     * SKIP LOCKED so several relay workers never publish the same message twice.
     *
     * @return list<OutboxMessage>
     */
    public function lockPending(int $limit, int $maxAttempts): array
    {
        $conn = $this->getEntityManager()->getConnection();
        $qb = $this->createQueryBuilder('o')
            ->where('o.publishedAt IS NULL')
            ->andWhere('o.attempts < :max')
            ->setParameter('max', $maxAttempts)
            ->orderBy('o.occurredAt', 'ASC')
            ->addOrderBy('o.id', 'ASC')
            ->setMaxResults(max(1, $limit));

        if ($conn->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\PostgreSQLPlatform) {
            // Lock the rows, skipping those another relay worker already holds.
            $ids = $conn->fetchFirstColumn(
                'SELECT id FROM outbox_message WHERE published_at IS NULL AND attempts < :max ORDER BY occurred_at ASC, id ASC LIMIT '.max(1, $limit).' FOR UPDATE SKIP LOCKED',
                ['max' => $maxAttempts],
            );
            if ([] === $ids) {
                return [];
            }
            $qb->andWhere('o.id IN (:ids)')->setParameter('ids', $ids, \Doctrine\DBAL\ArrayParameterType::STRING);
        }
        /** @var list<OutboxMessage> $r */
        $r = $qb->getQuery()->getResult();

        return $r;
    }

    public function countPending(): int
    {
        return (int) $this->createQueryBuilder('o')->select('COUNT(o.id)')
            ->where('o.publishedAt IS NULL')->getQuery()->getSingleScalarResult();
    }
}
