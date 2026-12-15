<?php

declare(strict_types=1);

namespace App\Outbox;

use App\Repository\OutboxMessageRepository;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;
use Symfony\Component\Clock\ClockInterface;

/**
 * Moves outbox rows to RabbitMQ. Delivery is at-least-once: if the process dies
 * between "published" and "marked published", the message goes out twice, which
 * is why consumers deduplicate on eventId.
 */
class OutboxRelay
{
    public const MAX_ATTEMPTS = 10;

    public function __construct(
        private readonly OutboxMessageRepository $outbox,
        private readonly Publisher $publisher,
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
        private readonly LoggerInterface $logger,
    ) {
    }

    /** @return array{published: int, failed: int} */
    public function relayBatch(int $limit = 100): array
    {
        $published = 0;
        $failed = 0;
        $this->em->wrapInTransaction(function () use ($limit, &$published, &$failed): void {
            foreach ($this->outbox->lockPending($limit, self::MAX_ATTEMPTS) as $message) {
                try {
                    $this->publisher->publish($message->getType(), $message->envelope(), $message->getId()->toRfc4122());
                    $message->markPublished($this->clock->now());
                    ++$published;
                } catch (\Throwable $e) {
                    $message->markFailed($e->getMessage());
                    ++$failed;
                    $this->logger->warning('Outbox publish failed', ['id' => $message->getId()->toRfc4122(), 'error' => $e->getMessage()]);
                    // Keep order: stop at the first failure, the rest waits for the next run.
                    break;
                }
            }
        });

        return ['published' => $published, 'failed' => $failed];
    }
}
