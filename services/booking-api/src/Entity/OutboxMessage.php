<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\OutboxMessageRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * Transactional outbox. Domain events are written in the SAME database
 * transaction as the change that caused them, then relayed to RabbitMQ by
 * `app:outbox:relay`. Either both the change and its event exist, or neither:
 * no "candidate moved but nobody was notified" if the broker is down.
 */
#[ORM\Entity(repositoryClass: OutboxMessageRepository::class)]
#[ORM\Table(name: 'outbox_message')]
#[ORM\Index(name: 'idx_outbox_pending', columns: ['published_at', 'occurred_at'])]
class OutboxMessage
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $publishedAt = null;

    #[ORM\Column(type: Types::SMALLINT)]
    private int $attempts = 0;

    #[ORM\Column(length: 500, nullable: true)]
    private ?string $lastError = null;

    /**
     * @param array<string, mixed> $payload
     */
    public function __construct(
        #[ORM\Column(length: 64)]
        private string $type,
        #[ORM\Column(type: Types::JSON)]
        private array $payload,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $occurredAt,
    ) {
        // UUIDv7 is time-ordered: ties on occurredAt keep creation order.
        $this->id = Uuid::v7();
    }

    /** The envelope published on the wire (contract: docs/EVENTS.md). */
    public function envelope(): string
    {
        return json_encode([
            'eventId' => $this->id->toRfc4122(),
            'type' => $this->type,
            'version' => 1,
            'occurredAt' => $this->occurredAt->format(\DATE_ATOM),
            'payload' => $this->payload,
        ], \JSON_THROW_ON_ERROR | \JSON_UNESCAPED_UNICODE);
    }

    public function markPublished(\DateTimeImmutable $now): void
    {
        $this->publishedAt = $now;
        $this->lastError = null;
    }

    public function markFailed(string $error): void
    {
        ++$this->attempts;
        $this->lastError = mb_substr($error, 0, 500);
    }

    public function getId(): Uuid { return $this->id; }
    public function getType(): string { return $this->type; }
    /** @return array<string, mixed> */
    public function getPayload(): array { return $this->payload; }
    public function getOccurredAt(): \DateTimeImmutable { return $this->occurredAt; }
    public function getPublishedAt(): ?\DateTimeImmutable { return $this->publishedAt; }
    public function getAttempts(): int { return $this->attempts; }
    public function getLastError(): ?string { return $this->lastError; }
}
